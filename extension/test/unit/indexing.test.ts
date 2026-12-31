import {
  DEFAULT_LICENSE_STATE,
  DEFAULT_REMOTE_CONFIG,
  type AdapterError,
  type Conversation,
} from '@stowlet/shared';
import { describe, expect, it } from 'vitest';
import { retryAfterMs } from '@/adapters/common';
import { MockAdapter } from '@/adapters/mock/MockAdapter';
import { createLocalData } from '@/data/local';
import { listConversationMeta } from '@/db';
import { syncVendor, type SyncProgress } from '@/lib/search/indexer';
import { PACE } from '@/lib/search/pace';
import { createStowletStore } from '@/store/stowletStore';

const chats = (n: number): Conversation[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `c${String(i).padStart(4, '0')}`,
    title: `Chat ${i}`,
    createdAt: 1,
    // Higher numbers are newer, so the list starts at the end.
    updatedAt: 1_000 + i,
    messages: [{ role: 'user', text: `word${i}`, ts: 1 }],
  }));

const mock = (opts: ConstructorParameters<typeof MockAdapter>[0] = {}): MockAdapter =>
  new MockAdapter({ ...opts, win: undefined as unknown as Window });

/** A clock that only moves when something sleeps, and a record of every sleep. */
function fakeTime() {
  const waits: number[] = [];
  let t = 0;
  return {
    waits,
    now: () => t,
    sleep: (ms: number): Promise<void> => {
      waits.push(ms);
      t += ms;
      return Promise.resolve();
    },
  };
}

const LIMITED: AdapterError = { code: 'rate-limited', message: 'slow down' };
const FAILING: AdapterError = { code: 'server-error', message: '503' };
const OFFLINE: AdapterError = { code: 'network', message: 'offline' };
/** Two listings in the same millisecond could not be told apart; real ones are seconds apart. */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 3));

describe('a long history', () => {
  it('is listed and indexed to the end, however many pages it has', async () => {
    const adapter = mock({ conversations: chats(230), pageSize: 50 });
    const time = fakeTime();
    const out = await syncVendor(adapter, createLocalData(), { ...time, full: true });
    expect(out).toMatchObject({ error: null, listed: 230, complete: true, indexed: 230 });
    expect(adapter.calls).toEqual({ list: 5, get: 230 });
    expect((await listConversationMeta('mock')).every((m) => m.indexedUpdatedAt !== null)).toBe(
      true,
    );
  });

  it('reports progress over the whole history, not over one run', async () => {
    const adapter = mock({ conversations: chats(120), pageSize: 50 });
    const data = createLocalData();
    const seen: SyncProgress[] = [];
    await syncVendor(adapter, data, { ...fakeTime(), onProgress: (p) => seen.push(p) });
    expect(seen.filter((p) => p.phase === 'listing').map((p) => p.found)).toEqual([50, 100, 120]);
    expect(seen.find((p) => p.phase === 'indexing')).toEqual({
      phase: 'indexing',
      done: 0,
      total: 120,
    });
    expect(seen.at(-1)).toEqual({ phase: 'indexing', done: 120, total: 120 });

    adapter.touch('c0007', [{ role: 'assistant', text: 'more', ts: 2 }]);
    const again: SyncProgress[] = [];
    await syncVendor(adapter, data, { ...fakeTime(), onProgress: (p) => again.push(p) });
    expect(again.filter((p) => p.phase === 'indexing')).toEqual([
      { phase: 'indexing', done: 119, total: 120 },
      { phase: 'indexing', done: 120, total: 120 },
    ]);
  });

  it('asks for one thing at a time, with a pause after each', async () => {
    const adapter = mock({ conversations: chats(60), pageSize: 50 });
    let inFlight = 0;
    let most = 0;
    const watch = <A extends unknown[], R>(fn: (...args: A) => Promise<R>) => {
      return async (...args: A): Promise<R> => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await Promise.resolve();
        try {
          return await fn(...args);
        } finally {
          inFlight -= 1;
        }
      };
    };
    adapter.listConversations = watch(adapter.listConversations.bind(adapter));
    adapter.getConversation = watch(adapter.getConversation.bind(adapter));
    const time = fakeTime();
    await syncVendor(adapter, createLocalData(), time);
    expect(most).toBe(1);
    // Two list pages, then sixty conversations: a pause before every request but the first.
    expect(time.waits).toEqual([
      PACE.listGapMs,
      PACE.listGapMs,
      ...Array.from({ length: 59 }, () => PACE.conversationGapMs),
    ]);
  });
});

describe('a listing between two whole ones', () => {
  it('stops at the first page that brings nothing new', async () => {
    const adapter = mock({ conversations: chats(230), pageSize: 50 });
    const data = createLocalData();
    await syncVendor(adapter, data, { ...fakeTime(), full: true });
    adapter.calls = { list: 0, get: 0 };

    const quiet = await syncVendor(adapter, data, fakeTime());
    expect(quiet).toMatchObject({ error: null, complete: false, indexed: 0, removed: 0 });
    expect(adapter.calls).toEqual({ list: 1, get: 0 });

    // A chat that changed moves to the top of the list, so the first page shows it.
    adapter.touch('c0003', [{ role: 'assistant', text: 'xylophone', ts: 2 }]);
    adapter.calls = { list: 0, get: 0 };
    const changed = await syncVendor(adapter, data, fakeTime());
    expect(changed).toMatchObject({ indexed: 1 });
    expect(adapter.calls).toEqual({ list: 2, get: 1 });
    expect((await data.search('xylophone', 'mock')).map((h) => h.id)).toEqual(['mock:c0003']);
  });

  it('never removes anything, and a whole one removes what the site no longer has', async () => {
    const adapter = mock({ conversations: chats(120), pageSize: 50 });
    const data = createLocalData();
    await syncVendor(adapter, data, { ...fakeTime(), full: true });
    adapter.remove('c0002');

    await tick();
    expect(await syncVendor(adapter, data, fakeTime())).toMatchObject({ removed: 0 });
    expect(await listConversationMeta('mock')).toHaveLength(120);

    await tick();
    const whole = await syncVendor(adapter, data, { ...fakeTime(), full: true });
    expect(whole).toMatchObject({ complete: true, removed: 1 });
    expect(await listConversationMeta('mock')).toHaveLength(119);
  });

  it('finishes what an interrupted run left, wherever those chats are in the list', async () => {
    const adapter = mock({ conversations: chats(120), pageSize: 50 });
    const data = createLocalData();
    const stop = new AbortController();
    const first = await syncVendor(adapter, data, {
      ...fakeTime(),
      full: true,
      signal: stop.signal,
      onProgress: (p) => {
        if (p.phase === 'indexing' && p.done === 30) stop.abort();
      },
    });
    expect(first).toMatchObject({ indexed: 30 });
    expect(adapter.calls.get).toBe(30);

    // The next run lists one page only, and still reads the ninety chats that are missing.
    adapter.calls = { list: 0, get: 0 };
    const second = await syncVendor(adapter, data, fakeTime());
    expect(second).toMatchObject({ error: null, indexed: 90 });
    expect(adapter.calls).toEqual({ list: 1, get: 90 });
  });
});

describe('when the site says to slow down', () => {
  it('waits, tries the same conversation again, and goes on more slowly', async () => {
    const adapter = mock({ conversations: chats(4) });
    adapter.failNext.get = [LIMITED, LIMITED];
    const time = fakeTime();
    const waiting: boolean[] = [];
    const out = await syncVendor(adapter, createLocalData(), {
      ...time,
      onWaiting: (w) => waiting.push(w),
    });
    expect(out).toMatchObject({ error: null, indexed: 4, failed: 0 });
    expect(adapter.calls.get).toBe(6);
    expect(waiting).toEqual([true, false, true, false]);
    // The two waits, then pauses four times as long as before (doubled twice).
    expect(time.waits).toEqual([
      PACE.listGapMs,
      PACE.rateLimitWaitsMs[0],
      PACE.conversationGapMs * 2,
      PACE.rateLimitWaitsMs[1],
      PACE.conversationGapMs * 4,
      PACE.conversationGapMs * 4,
      PACE.conversationGapMs * 4,
      PACE.conversationGapMs * 4,
    ]);
  });

  it('waits as long as the site asks', async () => {
    const adapter = mock({ conversations: chats(1) });
    adapter.failNext.get = [{ ...LIMITED, retryAfterMs: 42_000 }];
    const time = fakeTime();
    const out = await syncVendor(adapter, createLocalData(), time);
    expect(out).toMatchObject({ error: null, indexed: 1 });
    expect(time.waits).toContain(42_000);
  });

  it('stops the run when the site keeps saying it, and keeps what was indexed', async () => {
    const adapter = mock({ conversations: chats(10) });
    const data = createLocalData();
    const time = fakeTime();
    let read = 0;
    const get = adapter.getConversation.bind(adapter);
    adapter.getConversation = (id) => {
      read += 1;
      return read > 3 ? Promise.resolve({ ok: false, error: LIMITED }) : get(id);
    };
    const out = await syncVendor(adapter, data, time);
    expect(out).toMatchObject({ error: { code: 'rate-limited' }, indexed: 3, failed: 0 });
    // The fourth conversation was tried once and again after each wait; none after it.
    expect(read).toBe(3 + 1 + PACE.rateLimitWaitsMs.length);
    expect(PACE.rateLimitWaitsMs.every((ms) => time.waits.includes(ms))).toBe(true);
    const metas = await listConversationMeta('mock');
    expect(metas.filter((m) => m.indexedUpdatedAt !== null)).toHaveLength(3);
  });

  it('stops at once when asked to wait longer than a run waits', async () => {
    const adapter = mock({ conversations: chats(3) });
    adapter.failNext.get = [{ ...LIMITED, retryAfterMs: PACE.maxRetryAfterMs + 1 }];
    const out = await syncVendor(adapter, createLocalData(), fakeTime());
    expect(out).toMatchObject({ error: { code: 'rate-limited' }, indexed: 0 });
    expect(adapter.calls.get).toBe(1);
  });

  it('reads no conversation when the list itself is refused', async () => {
    const adapter = mock({ conversations: chats(120), pageSize: 50 });
    adapter.failNext.list = Array.from({ length: PACE.rateLimitWaitsMs.length + 1 }, () => LIMITED);
    const out = await syncVendor(adapter, createLocalData(), fakeTime());
    expect(out).toMatchObject({ error: { code: 'rate-limited' }, listed: 0, indexed: 0 });
    expect(adapter.calls.get).toBe(0);
  });
});

describe('when requests fail', () => {
  it('gives one failing conversation a few tries, then reads the others', async () => {
    const adapter = mock({ conversations: chats(5) });
    adapter.broken.set('c0002', FAILING);
    const time = fakeTime();
    const out = await syncVendor(adapter, createLocalData(), time);
    expect(out).toMatchObject({ error: null, indexed: 4, failed: 1 });
    expect(adapter.calls.get).toBe(4 + 1 + PACE.serverErrorWaitsMs.length);
    expect(PACE.serverErrorWaitsMs.every((ms) => time.waits.includes(ms))).toBe(true);
  });

  it('counts a conversation the parser cannot read and moves on without waiting', async () => {
    const adapter = mock({ conversations: chats(3) });
    adapter.broken.set('c0001', { code: 'needs-update', message: 'shape' });
    const out = await syncVendor(adapter, createLocalData(), fakeTime());
    expect(out).toMatchObject({ error: null, indexed: 2, failed: 1 });
    expect(adapter.calls.get).toBe(3);
  });

  it('stops when several in a row get no answer at all', async () => {
    const adapter = mock({ conversations: chats(40) });
    const get = adapter.getConversation.bind(adapter);
    let read = 0;
    adapter.getConversation = (id) => {
      read += 1;
      return read > 2 ? Promise.resolve({ ok: false, error: OFFLINE }) : get(id);
    };
    const out = await syncVendor(adapter, createLocalData(), fakeTime());
    expect(out).toMatchObject({ error: { code: 'network' }, indexed: 2 });
    expect(read).toBe(2 + 5);
  });

  it('indexes what it knows when the list breaks off part-way, and says so', async () => {
    const adapter = mock({ conversations: chats(120), pageSize: 50 });
    const list = adapter.listConversations.bind(adapter);
    adapter.listConversations = (cursor) =>
      cursor === '50' ? Promise.resolve({ ok: false, error: OFFLINE }) : list(cursor);
    const out = await syncVendor(adapter, createLocalData(), { ...fakeTime(), full: true });
    expect(out).toMatchObject({
      error: { code: 'network' },
      listed: 50,
      complete: false,
      indexed: 50,
      removed: 0,
    });
  });

  it('makes no further request once it is told to stop', async () => {
    const adapter = mock({ conversations: chats(20) });
    const stop = new AbortController();
    adapter.failNext.get = [LIMITED];
    const out = await syncVendor(adapter, createLocalData(), {
      ...fakeTime(),
      signal: stop.signal,
      // Consent is withdrawn while the run waits for the site.
      onWaiting: (waiting) => {
        if (waiting) stop.abort();
      },
    });
    expect(out).toMatchObject({ indexed: 0 });
    expect(adapter.calls.get).toBe(1);
  });
});

describe('Retry-After', () => {
  it('reads seconds and dates, and nothing else', () => {
    expect(retryAfterMs('30', 0)).toBe(30_000);
    expect(retryAfterMs('0', 0)).toBe(0);
    expect(retryAfterMs('Wed, 21 Oct 2026 07:28:10 GMT', Date.UTC(2026, 9, 21, 7, 28, 0))).toBe(
      10_000,
    );
    expect(retryAfterMs('Wed, 21 Oct 2026 07:28:00 GMT', Date.UTC(2026, 9, 21, 8, 0, 0))).toBe(0);
    expect(retryAfterMs(null, 0)).toBeNull();
    expect(retryAfterMs('', 0)).toBeNull();
    expect(retryAfterMs('soon', 0)).toBeNull();
  });
});

describe('when the panel syncs', () => {
  const DAY = 24 * 60 * 60 * 1000;

  function setup(opts: { lastFull?: number | null; locked?: boolean; count?: number } = {}) {
    const adapter = mock({ conversations: chats(opts.count ?? 120), pageSize: 50 });
    const state = { fullListAt: opts.lastFull ?? null, now: 10 * DAY, open: null as string | null };
    adapter.getCurrentConversationId = () => state.open;
    const store = createStowletStore({
      adapter,
      data: createLocalData(),
      getLicense: () => Promise.resolve(DEFAULT_LICENSE_STATE),
      getRemoteConfig: () => Promise.resolve(DEFAULT_REMOTE_CONFIG),
      buildExport: () => Promise.reject(new Error('not used')),
      download: () => undefined,
      readPanelOpen: () => Promise.resolve(true),
      writePanelOpen: () => Promise.resolve(),
      readConsent: () => Promise.resolve(true),
      writeConsent: () => Promise.resolve(),
      sleep: () => Promise.resolve(),
      readFullListAt: () => Promise.resolve(state.fullListAt),
      writeFullListAt: (at) => {
        state.fullListAt = at;
        return Promise.resolve();
      },
      syncLock: (run) => (opts.locked ? Promise.resolve(null) : run()),
      now: () => state.now,
      reloadPage: () => undefined,
    });
    return { adapter, store, state };
  }
  /** Lets a sync that was started without being awaited run to its end. */
  const settle = async (store: ReturnType<typeof setup>['store']): Promise<void> => {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    await store.getState().sync();
  };

  it('reads the whole list the first time and remembers when', async () => {
    const { adapter, store, state } = setup();
    await store.getState().init();
    expect(adapter.calls.list).toBe(3);
    expect(state.fullListAt).toBe(state.now);
    expect(store.getState().status).toBe('ready');
    expect(store.getState().progress).toBeNull();
  });

  it('looks at the newest page only on later page loads, until a day has passed', async () => {
    const recent = setup({ lastFull: 10 * DAY - 60_000 });
    // The first page is all news to an empty database, so seed it with a whole run first.
    await recent.store.getState().init();
    recent.adapter.calls = { list: 0, get: 0 };
    await recent.store.getState().sync();
    expect(recent.adapter.calls.list).toBe(1);

    recent.state.now += DAY + 1;
    recent.adapter.calls = { list: 0, get: 0 };
    await recent.store.getState().sync();
    expect(recent.adapter.calls.list).toBe(3);
    expect(recent.state.fullListAt).toBe(recent.state.now);
  });

  it('reads the whole list when the Sync button asks for it', async () => {
    const { adapter, store } = setup();
    await store.getState().init();
    adapter.calls = { list: 0, get: 0 };
    await store.getState().sync({ full: true });
    expect(adapter.calls.list).toBe(3);
  });

  it('does not sync when another chat is opened, only notes which one is open', async () => {
    const { adapter, store, state } = setup();
    await store.getState().init();
    adapter.calls = { list: 0, get: 0 };
    state.open = 'c0005';
    store.getState().navigated();
    await settle(store);
    expect(store.getState().currentConversationId).toBe('c0005');
    expect(adapter.calls).toEqual({ list: 1, get: 0 }); // the one from `settle`
  });

  it('looks once for a chat it does not know, which is how a new chat shows up', async () => {
    const { adapter, store, state } = setup();
    await store.getState().init();
    const fresh: Conversation = {
      id: 'brand-new',
      title: 'New chat',
      createdAt: 9_000,
      updatedAt: 9_000,
      messages: [{ role: 'user', text: 'hello', ts: 1 }],
    };
    (adapter as unknown as { conversations: Map<string, Conversation> }).conversations.set(
      fresh.id,
      fresh,
    );
    adapter.calls = { list: 0, get: 0 };
    state.open = 'brand-new';
    store.getState().navigated();
    for (let i = 0; i < 50; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(adapter.calls).toEqual({ list: 2, get: 1 });
    expect(store.getState().conversations.map((c) => c.conversationId)).toContain('brand-new');

    // Opening it again, or a chat the site does not list, costs nothing more.
    adapter.calls = { list: 0, get: 0 };
    store.getState().navigated();
    state.open = 'not-in-any-list';
    store.getState().navigated();
    store.getState().navigated();
    for (let i = 0; i < 50; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(adapter.calls.list).toBe(1);
  });

  it('says so when the site keeps asking to slow down, and keeps the panel usable', async () => {
    const { adapter, store } = setup({ count: 8 });
    adapter.getConversation = () => Promise.resolve({ ok: false, error: LIMITED });
    await store.getState().init();
    expect(store.getState().status).toBe('rate-limited');
    expect(store.getState().conversations).toHaveLength(8);
  });

  it('counts the chats it could not read', async () => {
    const { adapter, store } = setup({ count: 6 });
    adapter.broken.set('c0001', { code: 'needs-update', message: 'shape' });
    adapter.broken.set('c0004', { code: 'needs-update', message: 'shape' });
    await store.getState().init();
    expect(store.getState()).toMatchObject({ status: 'ready', unread: 2 });
  });

  it('leaves the reading to another tab of the same site that is already at it', async () => {
    const { adapter, store } = setup({ locked: true });
    await store.getState().init();
    expect(adapter.calls).toEqual({ list: 0, get: 0 });
    expect(store.getState()).toMatchObject({ status: 'ready', syncElsewhere: true });
    await store.getState().changedElsewhere();
    expect(store.getState().syncElsewhere).toBe(false);
  });
});
