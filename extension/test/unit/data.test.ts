import { describe, expect, it } from 'vitest';
import type { Conversation, ConversationSummary, DataCallResult, VendorId } from '@stowlet/shared';
import { MockAdapter } from '@/adapters/mock/MockAdapter';
import type { DataApi } from '@/data/api';
import { createLocalData } from '@/data/local';
import { createRemoteData, serveDataCall } from '@/data/rpc';
import { FolderLimitError, getDb, listConversationMeta, loadSerializedIndex } from '@/db';
import { syncVendor } from '@/lib/search/indexer';
import { SearchIndex } from '@/lib/search/SearchIndex';

const mock = (opts: ConstructorParameters<typeof MockAdapter>[0] = {}): MockAdapter =>
  new MockAdapter({ ...opts, win: undefined as unknown as Window });

const chat = (id: string, text: string, updatedAt = 1): Conversation => ({
  id,
  title: `Chat ${id}`,
  createdAt: 1,
  updatedAt,
  messages: [{ role: 'user', text, ts: 1 }],
});

const summary = ({ id, title, createdAt, updatedAt }: Conversation) => ({
  id,
  title,
  createdAt,
  updatedAt,
});

const sleep = (): Promise<void> => Promise.resolve();
/** Two listings in the same millisecond could not be told apart; real ones are seconds apart. */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 3));

/** What a sync does with a site's list: merge it, and when it is the whole list, prune. */
async function listed(
  data: DataApi,
  vendorId: VendorId,
  items: ConversationSummary[],
  complete = true,
): ReturnType<DataApi['syncBegin']> {
  await tick();
  const { seenAt } = await data.syncPage(vendorId, items);
  return data.syncBegin(vendorId, complete ? seenAt : null);
}

describe('syncVendor through the data layer', () => {
  it('indexes every conversation on first run and only changed ones afterwards', async () => {
    const adapter = mock();
    const data = createLocalData();

    const first = await syncVendor(adapter, data, { sleep });
    expect(first).toMatchObject({ error: null, listed: 5, indexed: 5, failed: 0 });
    expect(adapter.calls.get).toBe(5);
    expect(await data.search('acetone', 'mock')).toHaveLength(1);

    const second = await syncVendor(adapter, data, { sleep });
    expect(second).toMatchObject({ error: null, indexed: 0 });
    expect(adapter.calls.get).toBe(5);

    adapter.touch('mock-0002', [
      { role: 'assistant', text: 'xylophone lifetimes', ts: Date.now() },
    ]);
    const third = await syncVendor(adapter, data, { sleep });
    expect(third).toMatchObject({ error: null, indexed: 1 });
    expect(adapter.calls.get).toBe(6);
    expect((await data.search('xylophone', 'mock')).map((h) => h.id)).toEqual(['mock:mock-0002']);

    const stored = await loadSerializedIndex();
    expect(stored?.docCount).toBe(5);
    const metas = await listConversationMeta('mock');
    expect(metas.every((m) => m.indexedUpdatedAt !== null)).toBe(true);
  });

  it('removes conversations the vendor deleted, but only from a complete list', async () => {
    const adapter = mock();
    const data = createLocalData();
    await syncVendor(adapter, data, { sleep });
    const before = await listConversationMeta('mock');
    expect(before.length).toBeGreaterThan(1);
    const victim = before[0]?.conversationId ?? '';
    const key = `mock:${victim}` as const;
    const storedHas = async (): Promise<boolean | undefined> => {
      const stored = await loadSerializedIndex();
      return stored ? SearchIndex.fromJSON(stored.json)?.has(key) : undefined;
    };
    expect(await storedHas()).toBe(true);

    adapter.remove(victim);
    await tick();
    adapter.listPartial = true;
    const partial = await syncVendor(adapter, data, { sleep, full: true });
    expect(partial).toMatchObject({ complete: false, removed: 0 });
    expect(await storedHas()).toBe(true);
    expect((await listConversationMeta('mock')).length).toBe(before.length);

    await tick();
    adapter.listPartial = false;
    const full = await syncVendor(adapter, data, { sleep, full: true });
    expect(full).toMatchObject({ complete: true, removed: 1 });
    expect(await storedHas()).toBe(false);
    expect((await listConversationMeta('mock')).map((c) => c.id)).not.toContain(key);
    expect((await loadSerializedIndex())?.docCount).toBe(before.length - 1);
  });

  it('surfaces adapter failures instead of throwing', async () => {
    const result = await syncVendor(mock({ failWith: 'needs-update' }), createLocalData(), {
      sleep,
    });
    expect(result).toMatchObject({
      error: { code: 'needs-update', message: 'Mock failure' },
      indexed: 0,
    });
  });
});

describe('indexing survives an interrupted run', () => {
  it('fetches again whatever was indexed but never saved', async () => {
    const chats = [chat('a', 'alpha'), chat('b', 'beta'), chat('c', 'gamma')];
    const data = createLocalData();
    const begun = await listed(data, 'mock', chats.map(summary));
    expect(begun.stale).toHaveLength(3);
    for (const c of chats) await data.syncConversation('mock', c);
    // The tab closes here: `syncEnd` never runs, and later Chrome stops the idle worker.
    expect(await loadSerializedIndex()).toBeUndefined();
    expect((await listConversationMeta('mock')).every((m) => m.indexedUpdatedAt === null)).toBe(
      true,
    );

    const afterRestart = createLocalData();
    const again = await listed(afterRestart, 'mock', chats.map(summary));
    expect(again.stale).toHaveLength(3);
    for (const c of chats) await afterRestart.syncConversation('mock', c);
    await afterRestart.syncEnd();

    const fresh = createLocalData();
    expect(await fresh.search('gamma', 'mock')).toHaveLength(1);
    expect((await listed(fresh, 'mock', chats.map(summary))).stale).toEqual([]);
  });

  it('saves now and then during a long run, so an interruption loses little', async () => {
    const chats = Array.from({ length: 30 }, (_, i) => chat(`c${i}`, `word${i}`));
    let clock = 1_000_000;
    const data = createLocalData({ now: () => clock });
    await listed(data, 'mock', chats.map(summary));
    // Twenty chats in the first half minute: nothing is saved yet.
    for (const c of chats.slice(0, 20)) await data.syncConversation('mock', c);
    expect(await loadSerializedIndex()).toBeUndefined();
    // The next one comes after the half minute and takes the save with it.
    clock += 31_000;
    for (const c of chats.slice(20, 25)) await data.syncConversation('mock', c);
    for (const c of chats.slice(25)) await data.syncConversation('mock', c);
    // No `syncEnd`: the first 21 were saved together with their index, the last 9 were not.
    const metas = await listConversationMeta('mock');
    expect(metas.filter((m) => m.indexedUpdatedAt !== null)).toHaveLength(21);
    expect((await loadSerializedIndex())?.docCount).toBe(21);

    const afterRestart = createLocalData();
    expect((await listed(afterRestart, 'mock', chats.map(summary))).stale).toHaveLength(9);
    expect((await afterRestart.search('word3', 'mock')).map((h) => h.id)).toContain('mock:c3');
    expect((await afterRestart.search('word29', 'mock')).map((h) => h.id)).not.toContain(
      'mock:c29',
    );
  });

  it('treats every chat as unindexed when the stored index cannot be read', async () => {
    const chats = [chat('a', 'alpha'), chat('b', 'beta')];
    const data = createLocalData();
    await listed(data, 'mock', chats.map(summary));
    for (const c of chats) await data.syncConversation('mock', c);
    await data.syncEnd();

    await getDb().search_index.put({ id: 'main', json: 'garbage', docCount: 2, updatedAt: 1 });
    const afterRestart = createLocalData();
    expect((await listed(afterRestart, 'mock', chats.map(summary))).stale).toHaveLength(2);
  });
});

describe('one database for every site', () => {
  it('keeps search and conversations apart per site and shares folders', async () => {
    const data = createLocalData();
    const a = chat('a', 'shared word');
    const b = chat('b', 'shared word');
    await listed(data, 'mock', [summary(a)]);
    await data.syncConversation('mock', a);
    await listed(data, 'claude', [summary(b)]);
    await data.syncConversation('claude', b);
    await data.syncEnd();

    expect((await data.search('shared', 'mock')).map((h) => h.id)).toEqual(['mock:a']);
    expect((await data.search('shared', 'claude')).map((h) => h.id)).toEqual(['claude:b']);

    const folder = await data.createFolder({ name: 'Both', limit: 5 });
    await data.addToFolder('mock', 'a', folder.id);
    await data.addToFolder('claude', 'b', folder.id);
    const snapshot = await data.snapshot('claude');
    expect(snapshot.conversations.map((c) => c.id)).toEqual(['claude:b']);
    expect(snapshot.items.map((i) => i.id).sort()).toEqual(['claude:b', 'mock:a']);
    // The other site's chat in the shared folder comes along, so the folder can list it.
    expect(snapshot.elsewhere.map((c) => c.id)).toEqual(['mock:a']);

    // A complete list for one site never removes the other site's conversations.
    expect((await listed(data, 'mock', [])).removed).toBe(1);
    expect((await data.snapshot('claude')).conversations).toHaveLength(1);
  });
});

describe('chats kept from other sites', () => {
  it('lists the ones in a folder or with a tag, and nothing else', async () => {
    const data = createLocalData();
    const chats = ['filed', 'tagged', 'both', 'loose'].map((id) => chat(id, 'text'));
    await listed(data, 'mock', chats.map(summary));
    await listed(data, 'claude', [summary(chat('here', 'text'))]);
    expect((await data.snapshot('claude')).elsewhere).toEqual([]);

    const folder = await data.createFolder({ name: 'Mixed', limit: null });
    const tag = await data.createTag('later');
    await data.addToFolder('mock', 'filed', folder.id);
    await data.addToFolder('mock', 'both', folder.id);
    await data.toggleTag('mock:tagged', tag.id);
    await data.toggleTag('mock:both', tag.id);
    await data.addToFolder('claude', 'here', folder.id);

    const fromClaude = await data.snapshot('claude');
    expect(fromClaude.elsewhere.map((c) => c.id).sort()).toEqual([
      'mock:both',
      'mock:filed',
      'mock:tagged',
    ]);
    // Seen from the other site it is the mirror image.
    expect((await data.snapshot('mock')).elsewhere.map((c) => c.id)).toEqual(['claude:here']);

    // Once the other site no longer has a chat, it disappears here too.
    await listed(data, 'mock', [summary(chat('tagged', 'text'))]);
    expect((await data.snapshot('claude')).elsewhere.map((c) => c.id)).toEqual(['mock:tagged']);
  });
});

describe('data calls over messaging', () => {
  /** The transport a message gives: JSON there and back. */
  const wire = (api = createLocalData()) =>
    createRemoteData(async (op, args) => {
      const sent = JSON.parse(JSON.stringify(args)) as unknown[];
      return JSON.parse(JSON.stringify(await serveDataCall(api, op, sent))) as DataCallResult;
    });

  it('carries results and void answers', async () => {
    const data = wire();
    const folder = await data.createFolder({ name: 'Work', limit: 5 });
    expect(folder.name).toBe('Work');
    expect(await data.renameFolder(folder.id, 'Projects')).toBeUndefined();
    expect((await data.snapshot('mock')).folders.map((f) => f.name)).toEqual(['Projects']);
  });

  it('creates folders without a limit, which is how Pro asks', async () => {
    const data = wire();
    for (let i = 0; i < 7; i += 1) await data.createFolder({ name: `F${i}`, limit: null });
    expect((await data.snapshot('mock')).folders).toHaveLength(7);
  });

  it('rebuilds the folder limit error on the calling side', async () => {
    const data = wire();
    await data.createFolder({ name: 'One', limit: 1 });
    const error = await data.createFolder({ name: 'Two', limit: 1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FolderLimitError);
    expect((error as FolderLimitError).limit).toBe(1);
  });

  it("passes on the data layer's own messages", async () => {
    await expect(wire().renameFolder('missing', 'x')).rejects.toThrow('Folder not found');
  });

  it('hides the message of any other error, which could quote stored values', async () => {
    const api = createLocalData();
    api.setNote = () => {
      const e = new Error('Key already exists: my private note');
      e.name = 'ConstraintError';
      return Promise.reject(e);
    };
    const result = await serveDataCall(api, 'setNote', ['mock:a', 'x']);
    expect(result).toEqual({ ok: false, name: 'ConstraintError', message: 'Something went wrong' });
  });

  it('refuses a call that is not part of the data layer', async () => {
    const result = await serveDataCall(createLocalData(), 'constructor', []);
    expect(result).toMatchObject({ ok: false });
    expect((await serveDataCall(createLocalData(), 'toString', [])).ok).toBe(false);
  });
});
