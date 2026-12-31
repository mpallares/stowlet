import {
  conversationKey,
  type ConversationKey,
  type ConversationSummary,
  type VendorId,
} from '@stowlet/shared';
import { getDb, type ConversationMeta } from './schema';

export async function listConversationMeta(vendorId: VendorId): Promise<ConversationMeta[]> {
  const rows = await getDb().conversations_meta.where('vendorId').equals(vendorId).toArray();
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Conversations of the other sites that the user has put in a folder or tagged. Folders and
 * tags are shared between sites, so a panel lists these next to its own site's conversations.
 */
export async function listKeptElsewhere(vendorId: VendorId): Promise<ConversationMeta[]> {
  const db = getDb();
  const filed = await db.folder_items.where('vendorId').notEqual(vendorId).primaryKeys();
  const tagIds = await db.tags.toCollection().primaryKeys();
  const tagged =
    tagIds.length === 0
      ? []
      : await db.conversations_meta
          .where('tagIds')
          .anyOf(tagIds)
          .distinct()
          .filter((row) => row.vendorId !== vendorId)
          .primaryKeys();
  const rows = await db.conversations_meta.bulkGet([...new Set([...filed, ...tagged])]);
  return rows
    .filter((row): row is ConversationMeta => row !== undefined)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Merges freshly listed summaries into the table. Keeps pins, tags, notes and index markers.
 * `fresh` is how many of them were news: not stored yet, or stored with another date or title.
 * `seenAt` is the time written to each as the moment it was last seen in the site's list.
 */
export async function upsertSummaries(
  vendorId: VendorId,
  summaries: ConversationSummary[],
): Promise<{ fresh: number; seenAt: number }> {
  const db = getDb();
  const now = Date.now();
  let fresh = 0;
  await db.transaction('rw', db.conversations_meta, async () => {
    const keys = summaries.map((s) => conversationKey(vendorId, s.id));
    const existing = await db.conversations_meta.bulkGet(keys);
    const rows: ConversationMeta[] = summaries.map((s, i) => {
      const key = keys[i] as ConversationKey;
      const prev = existing[i];
      const row: ConversationMeta = {
        id: key,
        vendorId,
        conversationId: s.id,
        title: s.title,
        createdAt: s.createdAt || prev?.createdAt || now,
        updatedAt: s.updatedAt || prev?.updatedAt || now,
        indexedUpdatedAt: prev?.indexedUpdatedAt ?? null,
        messageCount: prev?.messageCount ?? 0,
        pinned: prev?.pinned ?? 0,
        pinnedAt: prev?.pinnedAt ?? null,
        tagIds: prev?.tagIds ?? [],
        note: prev?.note ?? '',
        preview: prev?.preview ?? '',
        lastSeenAt: now,
      };
      if (!prev || prev.updatedAt !== row.updatedAt || prev.title !== row.title) fresh += 1;
      return row;
    });
    await db.conversations_meta.bulkPut(rows);
  });
  return { fresh, seenAt: now };
}

/**
 * One site's conversations whose content the index does not hold in its current version, most
 * recently updated first, and how many conversations of that site are stored in all.
 */
export async function listStale(
  vendorId: VendorId,
): Promise<{ stale: ConversationKey[]; total: number }> {
  const rows = await getDb().conversations_meta.where('vendorId').equals(vendorId).toArray();
  const stale = rows
    .filter((row) => row.indexedUpdatedAt === null || row.updatedAt > row.indexedUpdatedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((row) => row.id);
  return { stale, total: rows.length };
}

/**
 * Deletes local records of this vendor's conversations that a listing begun at `since` did not
 * come across, including their folder membership. Call it only after a complete listing.
 * Returns the removed keys so the caller can drop them from the search index.
 */
export async function pruneUnseen(vendorId: VendorId, since: number): Promise<ConversationKey[]> {
  const db = getDb();
  return db.transaction('rw', db.conversations_meta, db.folder_items, async () => {
    const rows = await db.conversations_meta.where('vendorId').equals(vendorId).toArray();
    const gone = rows.filter((row) => row.lastSeenAt < since).map((row) => row.id);
    if (gone.length === 0) return [];
    await db.conversations_meta.bulkDelete(gone);
    await db.folder_items.bulkDelete(gone);
    return gone;
  });
}

/**
 * Forgets that anything was indexed, so the next sync fetches every chat again. Used when the
 * stored search index is missing or unreadable: the markers must never claim more than it holds.
 */
export async function clearIndexedMarkers(): Promise<void> {
  await getDb()
    .conversations_meta.filter((row) => row.indexedUpdatedAt !== null)
    .modify({ indexedUpdatedAt: null });
}

/** Stores the user's note; an empty or whitespace-only note clears it. */
export async function setNote(key: ConversationKey, note: string): Promise<void> {
  const updated = await getDb().conversations_meta.update(key, { note: note.trim() });
  if (updated === 0) throw new Error('Conversation not found');
}

export async function setPinned(key: ConversationKey, pinned: boolean): Promise<void> {
  await getDb().conversations_meta.update(key, {
    pinned: pinned ? 1 : 0,
    pinnedAt: pinned ? Date.now() : null,
  });
}
