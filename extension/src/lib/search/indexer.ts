import type { AdapterError, VendorAdapter } from '@stowlet/shared';
import type { DataApi } from '@/data/api';
import { log } from '@/lib/log';

export interface SyncProgress {
  done: number;
  total: number;
}

export interface SyncOptions {
  /** Max conversations to fetch per run, to stay polite with vendor APIs. */
  maxFetch?: number;
  concurrency?: number;
  onProgress?: (p: SyncProgress) => void;
  signal?: AbortSignal;
}

export type SyncOutcome =
  | { ok: true; listed: number; indexed: number; failed: number; removed: number }
  | { ok: false; error: AdapterError };

/**
 * Runs in the page, because only there can the adapter reach the chat site. It lists the
 * conversations, hands the list to the data layer, then fetches the ones whose `updatedAt`
 * moved since they were last indexed and hands each over for indexing. When the list is
 * complete, the data layer also removes what the vendor no longer has.
 */
export async function syncVendor(
  adapter: VendorAdapter,
  data: DataApi,
  opts: SyncOptions = {},
): Promise<SyncOutcome> {
  const listed = await adapter.listConversations();
  if (!listed.ok) return { ok: false, error: listed.error };

  const { items, complete } = listed.value;
  const { stale, removed } = await data.syncBegin(adapter.id, items, complete);
  const queue = stale.slice(0, opts.maxFetch ?? 200);
  const total = queue.length;
  let done = 0;
  let indexed = 0;
  let failed = 0;
  opts.onProgress?.({ done, total });

  const worker = async (): Promise<void> => {
    for (;;) {
      if (opts.signal?.aborted) return;
      const key = queue.shift();
      if (key === undefined) return;
      const result = await adapter.getConversation(key.slice(adapter.id.length + 1));
      if (result.ok) {
        await data.syncConversation(adapter.id, result.value);
        indexed += 1;
      } else {
        log.warn('indexer', 'fetch-failed', { vendor: adapter.id, code: result.error.code });
        failed += 1;
      }
      done += 1;
      opts.onProgress?.({ done, total });
    }
  };
  const workers = Array.from({ length: Math.max(1, opts.concurrency ?? 2) }, worker);
  try {
    await Promise.all(workers);
  } finally {
    await data.syncEnd();
  }

  log.info('indexer', 'sync-complete', {
    vendor: adapter.id,
    listed: items.length,
    indexed,
    failed,
    removed,
  });
  return { ok: true, listed: items.length, indexed, failed, removed };
}
