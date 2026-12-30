import type { ConversationKey } from '@stowlet/shared';
import { getDb, type SearchIndexRow } from './schema';

export async function loadSerializedIndex(): Promise<SearchIndexRow | undefined> {
  return getDb().search_index.get('main');
}

/** What indexing one conversation learned about it. */
export interface IndexedEntry {
  key: ConversationKey;
  updatedAt: number;
  messageCount: number;
  preview: string;
}

/**
 * Saves the serialised index and marks the conversations it now holds as indexed, in one
 * transaction. A conversation is only ever marked once the index containing it is on disk, so
 * an interrupted run leaves its chats stale (fetched again next time), never silently missing.
 */
export async function commitIndex(
  json: string,
  docCount: number,
  entries: IndexedEntry[],
): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.search_index, db.conversations_meta, async () => {
    await db.search_index.put({ id: 'main', json, docCount, updatedAt: Date.now() });
    for (const e of entries) {
      await db.conversations_meta.update(e.key, {
        indexedUpdatedAt: e.updatedAt,
        messageCount: e.messageCount,
        preview: e.preview,
      });
    }
  });
}

export async function clearSerializedIndex(): Promise<void> {
  await getDb().search_index.delete('main');
}
