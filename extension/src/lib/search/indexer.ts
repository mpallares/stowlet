import { splitConversationKey, type AdapterError, type VendorAdapter } from '@stowlet/shared';
import type { DataApi } from '@/data/api';
import { log } from '@/lib/log';
import { createPacer } from './pace';

export type SyncProgress =
  /** Finding out which conversations exist. */
  | { phase: 'listing'; found: number }
  /** Reading conversations. Both numbers are over the whole history, not this run. */
  | { phase: 'indexing'; done: number; total: number };

export interface SyncOptions {
  /**
   * List the whole history even where nothing changed. Only a whole list shows which chats
   * were deleted on the site. Without it the listing stops at the first page that brings
   * nothing new, which is one request on most page loads.
   */
  full?: boolean;
  /** Resolves after `ms`, or sooner when `signal` aborts. Never rejects. */
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
  signal?: AbortSignal;
  onProgress?: (p: SyncProgress) => void;
  /** True while the run waits because the site asked to slow down. */
  onWaiting?: (waiting: boolean) => void;
  /** The stored list changed enough to be worth showing. */
  onListed?: () => void;
}

export interface SyncOutcome {
  /** What stopped the run early, or null when it did all there was to do. */
  error: AdapterError | null;
  listed: number;
  /** The site's whole list was read, so local records of deleted chats were removed. */
  complete: boolean;
  indexed: number;
  /** Conversations that could not be read, each for its own reason. They are tried again. */
  failed: number;
  removed: number;
}

/** A guard against a site that never ends its list, far above any real history. */
const MAX_LISTED = 100_000;
/** This many conversations in a row that got no answer: the site or the network is down. */
const MAX_UNREACHABLE = 5;

const gotNoAnswer = (e: AdapterError): boolean => e.code === 'network' || e.code === 'server-error';

/**
 * Runs in the page, because only there can the adapter reach the chat site. One request at a
 * time, paced by `pace.ts`.
 *
 * It first lists the conversations page by page and hands each page to the data layer, then
 * reads every conversation the stored index does not hold in its current version, newest
 * first, and hands each over for indexing. Nothing limits how many: a long history simply takes
 * longer, and a run that is cut short is continued by the next one.
 */
export async function syncVendor(
  adapter: VendorAdapter,
  data: DataApi,
  opts: SyncOptions,
): Promise<SyncOutcome> {
  const now = opts.now ?? Date.now;
  const pacer = createPacer({
    sleep: opts.sleep,
    now,
    ...(opts.signal ? { signal: opts.signal } : {}),
    ...(opts.onWaiting ? { onWaiting: opts.onWaiting } : {}),
  });
  const out: SyncOutcome = {
    error: null,
    listed: 0,
    complete: false,
    indexed: 0,
    failed: 0,
    removed: 0,
  };
  /** When the listing began, by the data layer's clock. */
  let listedSince: number | null = null;

  // 1. Which conversations exist.
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 1; ; page += 1) {
    const listed = await pacer.call('list', () => adapter.listConversations(cursor));
    if (listed === null) return out;
    if (!listed.ok) {
      out.error = listed.error;
      break;
    }
    const items = listed.value.items.filter((item) => !seen.has(item.id));
    for (const item of items) seen.add(item.id);
    const { fresh, seenAt } = await data.syncPage(adapter.id, items);
    listedSince ??= seenAt;
    out.listed = seen.size;
    opts.onProgress?.({ phase: 'listing', found: seen.size });
    if (page === 1 || page % 10 === 0) opts.onListed?.();

    if (listed.value.partial) break;
    // The last page, or a page of nothing but repeats (a site that ignores paging).
    if (listed.value.next === null || items.length === 0) {
      out.complete = true;
      break;
    }
    // Most recently updated come first, so a page with nothing new means the rest is known.
    if (!opts.full && fresh === 0) break;
    if (seen.size >= MAX_LISTED) break;
    cursor = listed.value.next;
  }
  if (out.error) {
    log.warn('indexer', 'list-failed', { vendor: adapter.id, code: out.error.code });
    // Go on with what is known only after a passing failure part-way through the list.
    if (seen.size === 0 || !gotNoAnswer(out.error)) return out;
  }

  // 2. Read what the index does not hold yet.
  const { stale, total, removed } = await data.syncBegin(
    adapter.id,
    out.complete ? listedSince : null,
  );
  out.removed = removed;
  opts.onListed?.();
  let done = total - stale.length;
  opts.onProgress?.({ phase: 'indexing', done, total });
  let unreachable = 0;
  try {
    for (const key of stale) {
      const { conversationId } = splitConversationKey(key);
      const result = await pacer.call('conversation', () =>
        adapter.getConversation(conversationId),
      );
      if (result === null) break;
      if (result.ok) {
        await data.syncConversation(adapter.id, result.value);
        out.indexed += 1;
        done += 1;
        unreachable = 0;
        opts.onProgress?.({ phase: 'indexing', done, total });
        continue;
      }
      const { error } = result;
      log.warn('indexer', 'fetch-failed', { vendor: adapter.id, code: error.code });
      unreachable = gotNoAnswer(error) ? unreachable + 1 : 0;
      // These are about the site or the session, not about this conversation: stop here.
      if (
        error.code === 'rate-limited' ||
        error.code === 'unauthenticated' ||
        unreachable >= MAX_UNREACHABLE
      ) {
        out.error = error;
        break;
      }
      // Deleted on the site since it was listed; the next whole listing removes it here.
      if (error.code !== 'not-found') out.failed += 1;
    }
  } finally {
    await data.syncEnd();
  }

  log.info('indexer', 'sync-complete', {
    vendor: adapter.id,
    listed: out.listed,
    complete: out.complete,
    indexed: out.indexed,
    failed: out.failed,
    removed: out.removed,
    stopped: out.error?.code ?? null,
  });
  return out;
}
