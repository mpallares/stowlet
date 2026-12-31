import { conversationKey } from '@stowlet/shared';
import * as db from '@/db';
import type { IndexedEntry } from '@/db';
import { log } from '@/lib/log';
import { docFromConversation, previewOf, SearchIndex } from '@/lib/search/SearchIndex';
import { SEARCH_LIMIT, type DataApi } from './api';

/**
 * During a run the index is saved now and then, not only at the end, so that an interrupted
 * run loses little. A save writes the whole index, which takes seconds on a long history
 * (`pnpm measure:index`), so saves are at least this far apart, and further apart the longer
 * one takes: about a twentieth of the time goes to saving at most.
 */
const MIN_SAVE_GAP_MS = 30_000;
const SAVE_GAP_PER_SAVE_TIME = 20;

/**
 * The data layer itself: Dexie plus the in-memory search index. One instance lives in the
 * background worker, so every tab and both sites share one database and one index.
 *
 * Chrome stops an idle worker, which drops the in-memory index. Nothing is lost: the index is
 * reloaded from the database the next time a search or a sync needs it, and conversations are
 * only marked as indexed in the same transaction that saves the index holding them.
 */
export function createLocalData(opts: { now?: () => number } = {}): DataApi {
  const now = opts.now ?? Date.now;
  let lastSaveEnded = now();
  let lastSaveTook = 0;
  let loading: Promise<SearchIndex> | null = null;
  /** Indexed in memory, not yet saved. */
  let pending: IndexedEntry[] = [];
  let dirty = false;
  let saving: Promise<void> = Promise.resolve();

  const loadIndex = async (): Promise<SearchIndex> => {
    const stored = await db.loadSerializedIndex();
    const restored = stored ? SearchIndex.fromJSON(stored.json) : null;
    if (restored) return restored;
    // No usable index: whatever the markers say, nothing is indexed any more.
    if (stored) {
      log.warn('data', 'index-unreadable-rebuilding');
      await db.clearSerializedIndex();
    }
    await db.clearIndexedMarkers();
    return SearchIndex.empty();
  };

  const getIndex = (): Promise<SearchIndex> => {
    loading ??= loadIndex().catch((e: unknown) => {
      loading = null;
      throw e;
    });
    return loading;
  };

  /** Saves run one after another, each with the index and the entries as they are at its turn. */
  const flush = (): Promise<void> => {
    saving = saving
      .catch(() => undefined)
      .then(async () => {
        if (pending.length === 0 && !dirty) return;
        const index = await getIndex();
        const batch = pending;
        pending = [];
        dirty = false;
        const started = now();
        try {
          await db.commitIndex(index.toJSON(), index.size, batch);
          lastSaveEnded = now();
          lastSaveTook = lastSaveEnded - started;
        } catch (e) {
          // Not saved, so not indexed: keep the entries for the next attempt.
          pending = [...batch, ...pending];
          dirty = true;
          throw e;
        }
      });
    return saving;
  };

  return {
    async snapshot(vendorId) {
      const [folders, items, tags, conversations, elsewhere] = await Promise.all([
        db.listFolders(),
        db.listItems(),
        db.listTags(),
        db.listConversationMeta(vendorId),
        db.listKeptElsewhere(vendorId),
      ]);
      return { folders, items, tags, conversations, elsewhere };
    },

    createFolder: (input) => db.createFolder(input),
    renameFolder: (id, name) => db.renameFolder(id, name),
    setFolderColor: (id, color) => db.setFolderColor(id, color),
    deleteFolder: (id) => db.deleteFolder(id),
    async addToFolder(vendorId, conversationId, folderId) {
      await db.addToFolder(vendorId, conversationId, folderId);
    },
    removeFromFolder: (key) => db.removeFromFolder(key),

    setPinned: (key, pinned) => db.setPinned(key, pinned),
    setNote: (key, note) => db.setNote(key, note),

    createTag: (name) => db.createTag(name),
    renameTag: (id, name) => db.renameTag(id, name),
    deleteTag: (id) => db.deleteTag(id),
    async toggleTag(key, tagId) {
      await db.toggleTag(key, tagId);
    },

    async search(query, vendorId) {
      return (await getIndex()).search(query, vendorId, SEARCH_LIMIT);
    },

    syncPage: (vendorId, items) => db.upsertSummaries(vendorId, items),

    async syncBegin(vendorId, listedSince) {
      // Load the index first: if it turns out to be unusable, the markers are cleared, so
      // every chat comes back as stale.
      const index = await getIndex();
      let removed = 0;
      if (listedSince !== null) {
        const gone = await db.pruneUnseen(vendorId, listedSince);
        for (const key of gone) index.remove(key);
        removed = gone.length;
        if (removed > 0) {
          dirty = true;
          await flush();
        }
      }
      // The first save of a run comes one gap after its start, not with its first chat.
      if (pending.length === 0) lastSaveEnded = now();
      return { ...(await db.listStale(vendorId)), removed };
    },

    async syncConversation(vendorId, conversation) {
      const index = await getIndex();
      const key = conversationKey(vendorId, conversation.id);
      index.upsert(docFromConversation(vendorId, key, conversation));
      pending.push({
        key,
        updatedAt: conversation.updatedAt,
        messageCount: conversation.messages.length,
        preview: previewOf(conversation),
      });
      const gap = Math.max(MIN_SAVE_GAP_MS, lastSaveTook * SAVE_GAP_PER_SAVE_TIME);
      if (now() - lastSaveEnded >= gap) await flush();
    },

    syncEnd: () => flush(),

    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}
