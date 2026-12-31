import {
  DEFAULT_LICENSE_STATE,
  DEFAULT_REMOTE_CONFIG,
  type Conversation,
  type LicenseTier,
} from '@stowlet/shared';
import { describe, expect, it } from 'vitest';
import { MockAdapter } from '@/adapters/mock/MockAdapter';
import { SEARCH_LIMIT } from '@/data/api';
import { createLocalData } from '@/data/local';
import { createStowletStore } from '@/store/stowletStore';

const chat = (id: string, title: string, text: string): Conversation => ({
  id,
  title,
  createdAt: 1,
  updatedAt: 1,
  messages: [{ role: 'user', text, ts: 1 }],
});

/** `inTitle` chats named after quinoa, and `inMessages` chats that only mention it. */
const history = (inTitle: number, inMessages: number): Conversation[] => [
  ...Array.from({ length: inTitle }, (_, i) => chat(`t${i}`, `Quinoa bowl ${i}`, 'lunch')),
  ...Array.from({ length: inMessages }, (_, i) => chat(`m${i}`, `Dinner ${i}`, 'add quinoa')),
  chat('other', 'Bread', 'flour and water'),
];

/** A synced store on that history, after searching for `query`. */
async function search(tier: LicenseTier, conversations: Conversation[], query: string) {
  const store = createStowletStore({
    adapter: new MockAdapter({ conversations, win: undefined as unknown as Window }),
    data: createLocalData(),
    getLicense: () => Promise.resolve({ ...DEFAULT_LICENSE_STATE, tier }),
    getRemoteConfig: () => Promise.resolve(DEFAULT_REMOTE_CONFIG),
    buildExport: () => Promise.reject(new Error('not used')),
    download: () => undefined,
    readPanelOpen: () => Promise.resolve(true),
    writePanelOpen: () => Promise.resolve(),
    readConsent: () => Promise.resolve(true),
    writeConsent: () => Promise.resolve(),
    sleep: () => Promise.resolve(),
    readFullListAt: () => Promise.resolve(null),
    writeFullListAt: () => Promise.resolve(),
    syncLock: (run) => run(),
    reloadPage: () => undefined,
  });
  await store.getState().init();
  store.getState().setQuery(query);
  await expect.poll(() => store.getState().hits.length).toBeGreaterThan(0);
  return store;
}

const fromMessages = (ids: string[]): number => ids.filter((id) => id.startsWith('mock:m')).length;

describe('search on the Free plan', () => {
  it('shows every title match and the first 5 matches from inside chats, and counts the rest', async () => {
    const store = await search('free', history(8, 12), 'quinoa');
    const ids = store.getState().hits.map((h) => h.id);
    expect(ids.filter((id) => id.startsWith('mock:t'))).toHaveLength(8);
    expect(fromMessages(ids)).toBe(5);
    expect(store.getState().hiddenMatches).toBe(7);
    expect(store.getState().searchCut).toBe(false);
  });

  it('hides nothing when few chats match', async () => {
    const store = await search('free', history(0, 3), 'quinoa');
    expect(fromMessages(store.getState().hits.map((h) => h.id))).toBe(3);
    expect(store.getState().hiddenMatches).toBe(0);
  });

  it('says so when a search returned as many results as it ever does', async () => {
    const store = await search('free', history(0, SEARCH_LIMIT + 10), 'quinoa');
    expect(store.getState().hits).toHaveLength(5);
    expect(store.getState().hiddenMatches).toBe(SEARCH_LIMIT - 5);
    expect(store.getState().searchCut).toBe(true);
  });

  it('explains the limit when the "more matches" row is pressed', async () => {
    const store = await search('free', history(0, 6), 'quinoa');
    store.getState().showSearchLimit();
    expect(store.getState().upgrade).toBe('search-results');
  });
});

describe('search on Pro', () => {
  it('shows every result the search returned', async () => {
    const store = await search('pro', history(8, 12), 'quinoa');
    expect(store.getState().hits).toHaveLength(20);
    expect(store.getState().hiddenMatches).toBe(0);
  });
});
