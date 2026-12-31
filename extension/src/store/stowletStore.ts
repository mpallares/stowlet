import {
  conversationKey,
  splitConversationKey,
  DEFAULT_LICENSE_STATE,
  type AdapterErrorCode,
  type Conversation,
  type ConversationKey,
  type ExportFile,
  type ExportFormat,
  type LicenseState,
  type RemoteConfig,
  type VendorAdapter,
  type VendorId,
} from '@stowlet/shared';
import { can, limits, type Feature, type UpgradeReason } from '@/entitlements';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { SEARCH_LIMIT, type DataApi } from '@/data/api';
import type { ConversationMeta, Folder, FolderItem, Tag } from '@/db';
import { FolderLimitError } from '@/db/constants';
import type { Downloadable } from '@/lib/export/download';
import {
  buildZip,
  planFolderExport,
  uniquePath,
  zipFilename,
  type ExportExtras,
  type ZipEntry,
} from '@/lib/export';
import { errorKind, log } from '@/lib/log';
import { syncVendor, type SyncProgress } from '@/lib/search/indexer';
import { createPacer } from '@/lib/search/pace';
import type { SearchHit } from '@/lib/search/SearchIndex';

export type AdapterStatus =
  | 'booting'
  /** The user has not agreed to Stowlet reading their chats (yet, or any more). Nothing is read. */
  | 'needs-consent'
  | 'ready'
  | 'syncing'
  | 'needs-update'
  | 'unauthenticated'
  | 'network'
  /** The site answered "too many requests" for longer than a run waits. Indexing goes on later. */
  | 'rate-limited'
  | 'disabled'
  /** This page lost its link to the extension (it was updated or reloaded). Final until reload. */
  | 'disconnected';

export type View =
  | { kind: 'all' }
  | { kind: 'pinned' }
  | { kind: 'unfiled' }
  | { kind: 'folder'; id: string }
  | { kind: 'tag'; id: string };

export interface ExportProgress {
  done: number;
  total: number;
}

export interface StowletDeps {
  adapter: VendorAdapter;
  /** The database and search index, which live in the background worker. */
  data: DataApi;
  getLicense: () => Promise<LicenseState>;
  getRemoteConfig: () => Promise<RemoteConfig>;
  /** Builds the export file (normally in the background worker). */
  buildExport: (
    conversation: Conversation,
    format: ExportFormat,
    extras: ExportExtras,
  ) => Promise<ExportFile>;
  download: (file: Downloadable) => void;
  readPanelOpen: () => Promise<boolean>;
  writePanelOpen: (open: boolean) => Promise<void>;
  /** Whether the user has agreed to Stowlet reading their chats. */
  readConsent: () => Promise<boolean>;
  writeConsent: (granted: boolean) => Promise<void>;
  /** Resolves after `ms`, or sooner when `signal` aborts. Never rejects. */
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** When this site's whole list was last read to its end; null when never. */
  readFullListAt: () => Promise<number | null>;
  writeFullListAt: (at: number) => Promise<void>;
  /**
   * Runs `run` unless another tab of this site is already syncing, and then answers null. Two
   * tabs reading side by side would double the pace the site sees and fetch everything twice.
   */
  syncLock: <T>(run: () => Promise<T>) => Promise<T | null>;
  now?: () => number;
  reloadPage: () => void;
}

export interface StowletState {
  /** The site this panel is on. Folders and tags are shared; conversations are per site. */
  vendorId: VendorId;
  status: AdapterStatus;
  notice: string | null;
  license: LicenseState;
  folders: Folder[];
  items: FolderItem[];
  tags: Tag[];
  conversations: ConversationMeta[];
  /** Chats of the other sites that sit in a folder or carry a tag; shown in those views. */
  elsewhere: ConversationMeta[];
  view: View;
  expanded: Record<string, boolean>;
  query: string;
  hits: SearchHit[];
  /** Matches found only inside messages that the plan does not show (title matches always show). */
  hiddenMatches: number;
  /** The search returned as many results as it ever does, so there may be more than counted. */
  searchCut: boolean;
  panelOpen: boolean;
  currentConversationId: string | null;
  progress: SyncProgress | null;
  /** True while a sync waits because the site asked to slow down. */
  waiting: boolean;
  /** Conversations the last sync could not read; they are tried again by the next one. */
  unread: number;
  /** Another tab of this site is doing the syncing. */
  syncElsewhere: boolean;
  /** Set when the user tried something their plan does not include. */
  upgrade: UpgradeReason | null;
  /** Non-null while a folder export is fetching conversations. */
  exportProgress: ExportProgress | null;
  lastError: string | null;
  /** Conversation currently being dragged, so drop targets can light up. */
  dragging: ConversationKey | null;

  init: () => Promise<void>;
  /** The button on the first-run screen: records the agreement and starts reading. */
  giveConsent: () => Promise<void>;
  /** The stored agreement changed, here or in another tab or the popup. */
  consentChanged: (granted: boolean) => Promise<void>;
  /** Re-reads the license from the background, e.g. after a key was saved in the popup. */
  reloadLicense: () => Promise<void>;
  /**
   * Looks for new and changed conversations and indexes what is missing. `full` reads the
   * site's whole list, which is also done by itself once a day and notices deleted chats.
   */
  sync: (opts?: { full?: boolean }) => Promise<void>;
  /** The address changed. Updates which chat is open and looks for it when it is not known. */
  navigated: () => void;
  /** Another panel changed the stored data, or a sync in another tab finished. */
  changedElsewhere: () => Promise<void>;
  refresh: () => Promise<void>;
  setQuery: (q: string) => void;
  setView: (view: View) => void;
  toggleExpanded: (folderId: string) => void;
  setPanelOpen: (open: boolean) => Promise<void>;
  createFolder: (name: string, parentId?: string | null) => Promise<Folder | null>;
  renameFolder: (id: string, name: string) => Promise<void>;
  setFolderColor: (id: string, color: string) => Promise<void>;
  deleteFolder: (id: string) => Promise<void>;
  moveToFolder: (key: ConversationKey, folderId: string | null) => Promise<void>;
  togglePinned: (key: ConversationKey) => Promise<void>;
  exportConversation: (key: ConversationKey, format: ExportFormat) => Promise<void>;
  /** Downloads every chat in the folder (and its sub-folders) as one zip. Pro. */
  exportFolder: (folderId: string, format: ExportFormat) => Promise<void>;
  createTag: (name: string) => Promise<Tag | null>;
  renameTag: (id: string, name: string) => Promise<void>;
  deleteTag: (id: string) => Promise<void>;
  /** Attaches or detaches a tag on a conversation. Pro. */
  toggleTag: (key: ConversationKey, tagId: string) => Promise<void>;
  /** Sets the note on a conversation; empty clears it. Pro. */
  setNote: (key: ConversationKey, note: string) => Promise<void>;
  dismissUpgrade: () => void;
  /** The "N more matches" row: says what the plan shows and what Pro adds. */
  showSearchLimit: () => void;
  /** Returns true when allowed; otherwise shows the upgrade banner and returns false. */
  requirePro: (feature: Feature) => boolean;
  dismissError: () => void;
  /** The extension can no longer be reached from this page; only a reload reconnects it. */
  markDisconnected: () => void;
  reloadPage: () => void;
  setDragging: (key: ConversationKey | null) => void;
}

const STATUS_FOR_ERROR: Record<AdapterErrorCode, AdapterStatus> = {
  'needs-update': 'needs-update',
  unauthenticated: 'unauthenticated',
  network: 'network',
  'rate-limited': 'rate-limited',
  'server-error': 'network',
  'not-found': 'ready',
  disabled: 'disabled',
  unknown: 'needs-update',
};

/** Why a single conversation could not be fetched, in words. Shown after "Could not load…:". */
const LOAD_FAILURE: Record<AdapterErrorCode, string> = {
  'needs-update': 'Stowlet needs an update for this site',
  unauthenticated: 'you are not logged in to the chat app',
  network: 'there was a network problem',
  'rate-limited': 'the site is limiting requests right now, try again in a few minutes',
  'server-error': 'the site did not answer properly',
  'not-found': 'the chat no longer exists on the site',
  disabled: 'this site is temporarily disabled',
  unknown: 'something unexpected happened',
};

/** A whole listing at least this often, so chats deleted on the site disappear here too. */
const FULL_LIST_EVERY_MS = 24 * 60 * 60 * 1000;
/** A chat that was just started is looked for after this, to give the site time to list it. */
const NEW_CHAT_CHECK_DELAY_MS = 8_000;

export type StowletStore = StoreApi<StowletState>;

export function createStowletStore(deps: StowletDeps): StowletStore {
  const { adapter, data } = deps;
  /** Counts searches, so a slow answer never replaces the result of a newer query. */
  let searchSeq = 0;
  let syncing: Promise<void> | null = null;
  /**
   * False until the user agrees on the first-run screen. While it is false nothing is asked of
   * the adapter that reads the chat site: no listing, no conversation, not even the address.
   */
  let consented = false;
  let siteEnabled = true;
  let stopSync = new AbortController();
  const now = deps.now ?? Date.now;
  /** Unknown chats already looked for since the page loaded: one look each. */
  const lookedFor = new Set<string>();

  return createStore<StowletState>()((set, get) => {
    const runSearch = async (): Promise<void> => {
      const q = get().query;
      searchSeq += 1;
      const seq = searchSeq;
      if (q.trim() === '') {
        set({ hits: [], hiddenMatches: 0, searchCut: false });
        return;
      }
      let all: SearchHit[];
      try {
        all = await data.search(q, adapter.id);
      } catch (e) {
        log.error('store', 'search-failed', { kind: errorKind(e) });
        return;
      }
      if (seq !== searchSeq) return;
      // Every title match shows. Matches found only inside messages show up to the plan's
      // number, best first, and the rest are counted.
      const max = limits(get().license.tier).contentResults;
      const hits: SearchHit[] = [];
      let contentOnly = 0;
      for (const hit of all) {
        if (hit.matchedFields.includes('title')) hits.push(hit);
        else if ((contentOnly += 1) <= max) hits.push(hit);
      }
      set({
        hits,
        hiddenMatches: all.length - hits.length,
        searchCut: all.length >= SEARCH_LIMIT,
      });
    };

    /** Tag names and note for a conversation, written into its export. */
    const extrasFor = (key: ConversationKey): ExportExtras => {
      const { conversations, tags } = get();
      // Only this site's chats can be exported: fetching one needs that site's session.
      const meta = conversations.find((c) => c.id === key);
      if (!meta) return {};
      const names = meta.tagIds
        .map((id) => tags.find((t) => t.id === id)?.name)
        .filter((n): n is string => n !== undefined);
      return { tags: names, note: meta.note };
    };

    /** Shows a failure in the error banner. Once disconnected, the reload banner says it all. */
    const reportError = (e: unknown): void => {
      if (get().status === 'disconnected') return;
      set({ lastError: e instanceof Error ? e.message : 'Something went wrong' });
    };

    const guard = async (label: string, fn: () => Promise<void>): Promise<void> => {
      try {
        await fn();
      } catch (e) {
        log.error('store', `${label}-failed`, { kind: errorKind(e) });
        reportError(e);
      }
    };

    return {
      vendorId: adapter.id,
      status: 'booting',
      notice: null,
      license: DEFAULT_LICENSE_STATE,
      folders: [],
      items: [],
      tags: [],
      conversations: [],
      elsewhere: [],
      view: { kind: 'all' },
      expanded: {},
      query: '',
      hits: [],
      hiddenMatches: 0,
      searchCut: false,
      panelOpen: true,
      currentConversationId: null,
      progress: null,
      waiting: false,
      unread: 0,
      syncElsewhere: false,
      upgrade: null,
      exportProgress: null,
      lastError: null,
      dragging: null,

      async reloadLicense() {
        const license = await deps.getLicense().catch(() => null);
        if (!license) return;
        // Becoming Pro clears a pending upgrade prompt; the gated action can simply be retried.
        set(license.tier === 'pro' ? { license, upgrade: null } : { license });
        await get().refresh();
      },

      async init() {
        const [license, config, panelOpen] = await Promise.all([
          deps.getLicense().catch(() => DEFAULT_LICENSE_STATE),
          deps.getRemoteConfig(),
          deps.readPanelOpen().catch(() => true),
        ]);
        siteEnabled = config.adapters[adapter.id]?.enabled ?? false;
        set({ license, notice: config.notice ?? null, panelOpen });
        await get().consentChanged(await deps.readConsent().catch(() => false));
      },

      async giveConsent() {
        try {
          await deps.writeConsent(true);
        } catch (e) {
          log.error('store', 'consent-save-failed', { kind: errorKind(e) });
          reportError(e);
          return;
        }
        await get().consentChanged(true);
      },

      async consentChanged(granted) {
        if (get().status === 'disconnected') return;
        if (!granted) {
          // Stop at once: no further request to the chat site, and the first-run screen is back.
          consented = false;
          stopSync.abort();
          set({
            status: 'needs-consent',
            progress: null,
            waiting: false,
            currentConversationId: null,
          });
          return;
        }
        if (consented) return;
        consented = true;
        // A run stopped by an earlier withdrawal may still be finishing its last request.
        await syncing?.catch(() => undefined);
        stopSync = new AbortController();
        await get().refresh();
        if (!siteEnabled) {
          set({ status: 'disabled' });
          return;
        }
        set({ status: 'ready' });
        await get().sync();
      },

      async sync(opts = {}) {
        if (syncing) return syncing;
        if (!consented || get().status === 'disconnected' || get().status === 'disabled') return;
        const { signal } = stopSync;
        syncing = (async () => {
          set({ status: 'syncing', progress: null, waiting: false, syncElsewhere: false });
          let status: AdapterStatus = 'ready';
          try {
            const last = await deps.readFullListAt().catch(() => null);
            const full = opts.full === true || last === null || now() - last > FULL_LIST_EVERY_MS;
            const outcome = await deps.syncLock(() =>
              syncVendor(adapter, data, {
                full,
                sleep: deps.sleep,
                now,
                signal,
                onProgress: (progress) => set({ progress }),
                onWaiting: (waiting) => set({ waiting }),
                onListed: () =>
                  void get()
                    .refresh()
                    .catch(() => undefined),
              }),
            );
            if (outcome === null) {
              set({ syncElsewhere: true });
            } else {
              if (outcome.error) status = STATUS_FOR_ERROR[outcome.error.code];
              if (outcome.complete) await deps.writeFullListAt(now()).catch(() => undefined);
              set({ unread: outcome.failed });
            }
            await get().refresh();
          } catch (e) {
            // The data layer could not be reached or could not save. What is already stored
            // stays usable, and the next sync picks up where this one stopped.
            log.error('store', 'sync-failed', { kind: errorKind(e) });
            reportError(e);
          }
          // Disconnected, or consent withdrawn while it ran: that state stays.
          if (get().status !== 'syncing') return;
          set({ status, progress: null, waiting: false });
          await runSearch();
        })().finally(() => {
          syncing = null;
        });
        return syncing;
      },

      navigated() {
        if (!consented) return;
        const id = adapter.getCurrentConversationId();
        set({ currentConversationId: id });
        if (id === null || lookedFor.has(id)) return;
        if (get().conversations.some((c) => c.conversationId === id)) return;
        // Most likely a chat that was just started. One look for it, a little later; the next
        // page load would find it anyway.
        lookedFor.add(id);
        const { signal } = stopSync;
        void deps.sleep(NEW_CHAT_CHECK_DELAY_MS, signal).then(() => {
          if (!signal.aborted) void get().sync();
        });
      },

      async changedElsewhere() {
        set({ syncElsewhere: false });
        await get().refresh();
      },

      async refresh() {
        const { folders, items, tags, conversations, elsewhere } = await data.snapshot(adapter.id);
        set({
          elsewhere,
          folders,
          items,
          tags,
          conversations,
          currentConversationId: consented ? adapter.getCurrentConversationId() : null,
        });
      },

      setQuery(query) {
        set({ query });
        void runSearch();
      },

      setView(view) {
        set({ view });
      },

      toggleExpanded(folderId) {
        const expanded = { ...get().expanded };
        expanded[folderId] = !(expanded[folderId] ?? true);
        set({ expanded });
      },

      async setPanelOpen(open) {
        set({ panelOpen: open });
        await deps.writePanelOpen(open).catch(() => undefined);
      },

      async createFolder(name, parentId = null) {
        if (parentId && !get().requirePro('subfolders')) return null;
        const max = limits(get().license.tier).folders;
        const limit = Number.isFinite(max) ? max : null;
        try {
          const folder = await data.createFolder({ name, parentId, limit });
          await get().refresh();
          if (parentId) set({ expanded: { ...get().expanded, [parentId]: true } });
          return folder;
        } catch (e) {
          if (e instanceof FolderLimitError) {
            set({ upgrade: 'folders' });
            return null;
          }
          reportError(e);
          return null;
        }
      },

      renameFolder: (id, name) =>
        guard('rename-folder', async () => {
          await data.renameFolder(id, name);
          await get().refresh();
        }),

      setFolderColor: (id, color) =>
        guard('set-folder-color', async () => {
          await data.setFolderColor(id, color);
          await get().refresh();
        }),

      deleteFolder: (id) =>
        guard('delete-folder', async () => {
          await data.deleteFolder(id);
          const { view } = get();
          if (view.kind === 'folder' && view.id === id) set({ view: { kind: 'all' } });
          await get().refresh();
        }),

      moveToFolder: (key, folderId) =>
        guard('move-to-folder', async () => {
          if (folderId === null) {
            await data.removeFromFolder(key);
          } else {
            // The chat may belong to another site: a folder holds chats from any of them.
            const { vendorId, conversationId } = splitConversationKey(key);
            await data.addToFolder(vendorId, conversationId, folderId);
          }
          await get().refresh();
        }),

      togglePinned: (key) =>
        guard('toggle-pinned', async () => {
          const meta = get().conversations.find((c) => c.id === key);
          if (!meta) return;
          await data.setPinned(key, meta.pinned === 0);
          await get().refresh();
        }),

      exportConversation: (key, format) =>
        guard('export', async () => {
          if (format === 'json' && !get().requirePro('json-export')) return;
          const result = await adapter.getConversation(splitConversationKey(key).conversationId);
          if (!result.ok) {
            set({
              lastError: `Could not load the conversation: ${LOAD_FAILURE[result.error.code]}.`,
            });
            return;
          }
          const file = await deps.buildExport(result.value, format, extrasFor(key));
          deps.download(file);
        }),

      exportFolder: (folderId, format) =>
        guard('export-folder', async () => {
          if (!get().requirePro('bulk-export')) return;
          const { folders, items, conversations } = get();
          const folder = folders.find((f) => f.id === folderId);
          if (!folder) return;
          const known = new Set(conversations.map((c) => c.id));
          const plan = planFolderExport(folders, items, folderId);
          const mine = plan.filter((e) => e.vendorId === adapter.id && known.has(e.key));
          const foreign = plan.length - mine.length;
          if (mine.length === 0) {
            set({
              lastError:
                foreign > 0
                  ? 'The chats in this folder belong to another app; open it there to export them.'
                  : 'This folder has no chats to export.',
            });
            return;
          }
          set({ exportProgress: { done: 0, total: mine.length } });
          const entries: ZipEntry[] = [];
          const used = new Set<string>();
          let failed = 0;
          // The same pauses as indexing, and the same patience when the site says to slow down.
          const pacer = createPacer({ sleep: deps.sleep, now });
          try {
            for (const entry of mine) {
              const result = await pacer.call('conversation', () =>
                adapter.getConversation(entry.conversationId),
              );
              if (result === null) break;
              if (result.ok) {
                const file = await deps.buildExport(result.value, format, extrasFor(entry.key));
                entries.push({
                  path: uniquePath(used, entry.dir + file.filename),
                  content: file.content,
                });
              } else if (result.error.code === 'rate-limited') {
                // Still refused after every wait: the rest would only wait as long, one by one.
                failed = mine.length - entries.length;
                break;
              } else {
                failed += 1;
              }
              set({ exportProgress: { done: entries.length + failed, total: mine.length } });
            }
          } finally {
            set({ exportProgress: null });
          }
          if (entries.length === 0) {
            set({ lastError: 'Could not load any chat in this folder. Try again in a moment.' });
            return;
          }
          deps.download({
            filename: zipFilename(folder.name),
            mime: 'application/zip',
            content: buildZip(entries),
          });
          const notes: string[] = [];
          if (failed > 0) notes.push(`${failed} could not be loaded`);
          if (foreign > 0) notes.push(`${foreign} from another app skipped`);
          if (notes.length > 0) {
            set({
              lastError: `Exported ${entries.length} of ${plan.length} chats (${notes.join(', ')}).`,
            });
          }
        }),

      async createTag(name) {
        if (!get().requirePro('tags')) return null;
        try {
          const tag = await data.createTag(name);
          await get().refresh();
          return tag;
        } catch (e) {
          log.error('store', 'create-tag-failed', { kind: errorKind(e) });
          reportError(e);
          return null;
        }
      },

      renameTag: (id, name) =>
        guard('rename-tag', async () => {
          await data.renameTag(id, name);
          await get().refresh();
        }),

      deleteTag: (id) =>
        guard('delete-tag', async () => {
          await data.deleteTag(id);
          const { view } = get();
          if (view.kind === 'tag' && view.id === id) set({ view: { kind: 'all' } });
          await get().refresh();
        }),

      toggleTag: (key, tagId) =>
        guard('toggle-tag', async () => {
          if (!get().requirePro('tags')) return;
          await data.toggleTag(key, tagId);
          await get().refresh();
        }),

      setNote: (key, note) =>
        guard('set-note', async () => {
          if (!get().requirePro('notes')) return;
          await data.setNote(key, note);
          await get().refresh();
        }),

      dismissUpgrade() {
        set({ upgrade: null });
      },

      showSearchLimit() {
        set({ upgrade: 'search-results' });
      },

      requirePro(feature) {
        if (can(get().license.tier, feature)) return true;
        set({ upgrade: feature });
        return false;
      },
      dismissError() {
        set({ lastError: null });
      },

      markDisconnected() {
        if (get().status === 'disconnected') return;
        log.warn('store', 'disconnected');
        set({ status: 'disconnected', progress: null, exportProgress: null, lastError: null });
      },

      reloadPage() {
        deps.reloadPage();
      },

      setDragging(key) {
        if (get().dragging !== key) set({ dragging: key });
      },
    };
  });
}

/** Helpers used by the UI. */
export function keyOf(meta: ConversationMeta): ConversationKey {
  return conversationKey(meta.vendorId, meta.conversationId);
}

export function childrenOf(folders: Folder[], parentId: string | null): Folder[] {
  return folders.filter((f) => f.parentId === parentId);
}

export function descendantIds(folders: Folder[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}

/**
 * Conversations visible under the current view, newest first. All chats, Pinned and Unfiled are
 * this site's. A folder or a tag also lists what it holds from other sites, after this site's.
 */
export function visibleConversations(
  state: Pick<StowletState, 'view' | 'conversations' | 'elsewhere' | 'items' | 'folders'>,
): ConversationMeta[] {
  const { view, conversations, elsewhere, items, folders } = state;
  const folderOf = new Map(items.map((i) => [i.id, i.folderId]));
  switch (view.kind) {
    case 'all':
      return conversations;
    case 'pinned':
      return conversations.filter((c) => c.pinned === 1);
    case 'unfiled':
      return conversations.filter((c) => !folderOf.has(c.id));
    case 'folder': {
      const ids = descendantIds(folders, view.id);
      return [...conversations, ...elsewhere].filter((c) => {
        const fid = folderOf.get(c.id);
        return fid !== undefined && ids.has(fid);
      });
    }
    case 'tag':
      return [...conversations, ...elsewhere].filter((c) => c.tagIds.includes(view.id));
  }
}
