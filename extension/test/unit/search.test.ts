import { describe, expect, it } from 'vitest';
import type { Conversation } from '@stowlet/shared';
import { docFromConversation, previewOf, SearchIndex } from '@/lib/search/SearchIndex';

const conv = (id: string, title: string, text: string): Conversation => ({
  id,
  title,
  createdAt: 1,
  updatedAt: 1,
  messages: [{ role: 'user', text, ts: 1 }],
});

describe('SearchIndex', () => {
  it('finds by title and by content, boosting titles', () => {
    const idx = SearchIndex.empty();
    idx.upsert(
      docFromConversation('mock', 'mock:a', conv('a', 'Sourdough tips', 'rye flour feeding')),
    );
    idx.upsert(
      docFromConversation(
        'mock',
        'mock:b',
        conv('b', 'Rust lifetimes', 'sourdough mentioned once'),
      ),
    );
    const hits = idx.search('sourdough');
    expect(hits.map((h) => h.id)).toEqual(['mock:a', 'mock:b']);
    expect(hits[0]?.matchedFields).toContain('title');
    expect(hits[1]?.matchedFields).toEqual(['content']);
    expect(idx.search('rye')).toHaveLength(1);
    expect(idx.search('')).toEqual([]);
  });

  it('matches prefixes and small typos', () => {
    const idx = SearchIndex.empty();
    idx.upsert(
      docFromConversation(
        'mock',
        'mock:a',
        conv('a', 'Kubernetes networking', 'ingress controllers'),
      ),
    );
    expect(idx.search('kuber')).toHaveLength(1);
    expect(idx.search('ingres')).toHaveLength(1);
  });

  it('upserts replace older content', () => {
    const idx = SearchIndex.empty();
    idx.upsert(docFromConversation('mock', 'mock:a', conv('a', 'Old title', 'alpha')));
    idx.upsert(docFromConversation('mock', 'mock:a', conv('a', 'New title', 'beta')));
    expect(idx.search('alpha')).toHaveLength(0);
    expect(idx.search('beta')).toHaveLength(1);
    expect(idx.size).toBe(1);
    idx.remove('mock:a');
    expect(idx.size).toBe(0);
  });

  it('round-trips through JSON and rejects foreign payloads', () => {
    const idx = SearchIndex.empty();
    idx.upsert(docFromConversation('mock', 'mock:a', conv('a', 'Hello', 'world')));
    const restored = SearchIndex.fromJSON(idx.toJSON());
    expect(restored?.search('world')).toHaveLength(1);
    expect(SearchIndex.fromJSON('not json')).toBeNull();
    expect(SearchIndex.fromJSON('{"v":99,"index":"{}"}')).toBeNull();
  });

  it('builds a short preview from the first user message', () => {
    const c = conv('a', 'T', `  ${'x'.repeat(300)}  `);
    expect(previewOf(c)).toHaveLength(160);
    expect(previewOf(c).endsWith('…')).toBe(true);
  });
});

describe('SearchIndex across sites', () => {
  it('can limit a search to one site before the result limit applies', () => {
    const idx = SearchIndex.empty();
    idx.upsert(docFromConversation('mock', 'mock:a', conv('a', 'Sourdough tips', 'rye')));
    idx.upsert(docFromConversation('claude', 'claude:b', conv('b', 'Sourdough notes', 'rye')));
    expect(idx.search('sourdough')).toHaveLength(2);
    expect(idx.search('sourdough', 'claude').map((h) => h.id)).toEqual(['claude:b']);
    expect(idx.search('sourdough', 'mock', 1).map((h) => h.id)).toEqual(['mock:a']);
    expect(idx.search('sourdough', 'chatgpt')).toEqual([]);
  });
});
