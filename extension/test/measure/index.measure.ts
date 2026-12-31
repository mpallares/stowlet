import { conversationKey } from '@stowlet/shared';
import { expect, it } from 'vitest';
import { docFromConversation, SearchIndex } from '@/lib/search/SearchIndex';
import { createHistory } from './syntheticHistory';

/**
 * How the search index behaves as a history grows: time to add chats, size and time of one save,
 * time to load it again, time of one search. Run with `pnpm measure:index`.
 *
 * It measures MiniSearch and the JSON form Stowlet stores, in Node. It does not measure the
 * write to IndexedDB in Chrome, which comes on top.
 */
const SIZES = [1_000, 5_000, 10_000];
const ms = (from: number): number => Math.round(performance.now() - from);
const mb = (bytes: number): string => (bytes / 1_048_576).toFixed(1);
/** Present when Node runs with --expose-gc, which the measurement config asks for. */
const collect = (): void => (globalThis as { gc?: () => void }).gc?.();

it('measures the index on a large made-up history', () => {
  const next = createHistory();
  const index = SearchIndex.empty();
  const rows: Record<string, string | number>[] = [];
  let added = 0;
  let words = 0;
  let distinct = 0;
  let addMs = 0;

  for (const size of SIZES) {
    const start = performance.now();
    while (added < size) {
      const chat = next(added);
      const doc = docFromConversation('chatgpt', conversationKey('chatgpt', chat.id), chat);
      const tokens = doc.content.split(/\s+/);
      words += tokens.length;
      distinct += new Set(tokens).size;
      index.upsert(doc);
      added += 1;
    }
    addMs += ms(start);

    // What the index alone keeps in memory, with everything else collected first.
    collect();
    const heldMb = mb(process.memoryUsage().heapUsed);

    const saveStart = performance.now();
    let json = index.toJSON();
    const saveMs = ms(saveStart);
    const savedMb = mb(json.length);

    const loadStart = performance.now();
    const loadedSize = SearchIndex.fromJSON(json)?.size;
    const loadMs = ms(loadStart);
    expect(loadedSize).toBe(size);
    json = '';

    const searchStart = performance.now();
    const hits = index.search('kalo miter', 'chatgpt');
    const searchMs = ms(searchStart);

    rows.push({
      chats: size,
      'words per chat': Math.round(words / size),
      'distinct words per chat': Math.round(distinct / size),
      'add all (s)': (addMs / 1000).toFixed(1),
      'one save: build JSON (ms)': saveMs,
      'saved size (MB of text)': savedMb,
      'load (ms)': loadMs,
      'search (ms)': searchMs,
      hits: hits.length,
      'memory held by the index (MB)': heldMb,
    });
  }
  // eslint-disable-next-line no-console -- the table is the result of the measurement
  console.table(rows);
});
