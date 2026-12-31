import { describe, expect, it } from 'vitest';
import {
  addToFolder,
  createFolder,
  deleteFolder,
  FolderLimitError,
  getDb,
  listFolders,
  listConversationMeta,
  listItems,
  commitIndex,
  listStale,
  pruneUnseen,
  removeFromFolder,
  renameFolder,
  setFolderColor,
  setPinned,
  upsertSummaries,
} from '@/db';

describe('folders', () => {
  it('creates, renames, recolours and lists folders in order', async () => {
    const a = await createFolder({ name: 'Work', limit: 5 });
    const b = await createFolder({ name: 'Home', limit: 5 });
    await renameFolder(a.id, 'Work stuff');
    await setFolderColor(b.id, '#ef4444');
    const folders = await listFolders();
    expect(folders.map((f) => f.name)).toEqual(['Work stuff', 'Home']);
    expect(folders[1]?.color).toBe('#ef4444');
  });

  it('nests sub-folders', async () => {
    const root = await createFolder({ name: 'Root', limit: 10 });
    const child = await createFolder({ name: 'Child', parentId: root.id, limit: 10 });
    expect(child.parentId).toBe(root.id);
    await expect(createFolder({ name: 'Orphan', parentId: 'nope', limit: 10 })).rejects.toThrow(
      /not found/,
    );
  });

  it('enforces the free-tier limit', async () => {
    for (let i = 0; i < 5; i += 1) await createFolder({ name: `F${i}`, limit: 5 });
    await expect(createFolder({ name: 'Sixth', limit: 5 })).rejects.toBeInstanceOf(
      FolderLimitError,
    );
    expect((await listFolders()).length).toBe(5);
  });

  it('rejects empty names and invalid colours', async () => {
    await expect(createFolder({ name: '   ', limit: 5 })).rejects.toThrow(/empty/);
    const f = await createFolder({ name: 'X', limit: 5 });
    await expect(setFolderColor(f.id, 'red')).rejects.toThrow(/colour/);
  });

  it('deleting a folder removes its subtree and unfiles the chats', async () => {
    const root = await createFolder({ name: 'Root', limit: 10 });
    const child = await createFolder({ name: 'Child', parentId: root.id, limit: 10 });
    await addToFolder('mock', 'c1', root.id);
    await addToFolder('mock', 'c2', child.id);
    await deleteFolder(root.id);
    expect(await listFolders()).toEqual([]);
    expect(await listItems()).toEqual([]);
  });
});

describe('folder items', () => {
  it('a conversation lives in one folder at a time', async () => {
    const a = await createFolder({ name: 'A', limit: 5 });
    const b = await createFolder({ name: 'B', limit: 5 });
    await addToFolder('mock', 'c1', a.id);
    await addToFolder('mock', 'c1', b.id);
    expect((await listItems()).map((i) => [i.conversationId, i.folderId])).toEqual([['c1', b.id]]);
    await removeFromFolder('mock:c1');
    expect(await listItems()).toEqual([]);
  });

  it('refuses unknown folders', async () => {
    await expect(addToFolder('mock', 'c1', 'nope')).rejects.toThrow(/not found/);
  });
});

describe('conversation metadata', () => {
  it('reports what is new, what is stale, and keeps pins across upserts', async () => {
    const list = [
      { id: 'c1', title: 'One', createdAt: 1, updatedAt: 10 },
      { id: 'c2', title: 'Two', createdAt: 2, updatedAt: 20 },
    ];
    expect((await upsertSummaries('mock', list)).fresh).toBe(2);
    // Most recently updated first.
    expect(await listStale('mock')).toEqual({ stale: ['mock:c2', 'mock:c1'], total: 2 });

    await commitIndex('{}', 2, [
      { key: 'mock:c1', updatedAt: 10, messageCount: 2, preview: 'hi' },
      { key: 'mock:c2', updatedAt: 20, messageCount: 4, preview: 'yo' },
    ]);
    await setPinned('mock:c2', true);
    expect((await upsertSummaries('mock', list)).fresh).toBe(0);
    expect((await listStale('mock')).stale).toEqual([]);

    // A new date is news and makes the chat stale; a new title alone is news only.
    const edited = [
      { id: 'c1', title: 'One (renamed)', createdAt: 1, updatedAt: 10 },
      { id: 'c2', title: 'Two', createdAt: 2, updatedAt: 25 },
    ];
    expect((await upsertSummaries('mock', edited)).fresh).toBe(2);
    expect(await listStale('mock')).toEqual({ stale: ['mock:c2'], total: 2 });
    expect(await listStale('claude')).toEqual({ stale: [], total: 0 });

    const pinned = (await listConversationMeta('mock')).filter((c) => c.pinned === 1);
    expect(pinned.map((p) => p.title)).toEqual(['Two']);
    expect(pinned[0]?.messageCount).toBe(4);
  });

  it('prunes conversations a whole listing did not come across, with their folder membership', async () => {
    const all = [
      { id: 'c1', title: 'One', createdAt: 1, updatedAt: 10 },
      { id: 'c2', title: 'Two', createdAt: 2, updatedAt: 20 },
      { id: 'c3', title: 'Three', createdAt: 3, updatedAt: 30 },
    ];
    await upsertSummaries('mock', all);
    await upsertSummaries('claude', [
      { id: 'other', title: 'Other site', createdAt: 1, updatedAt: 1 },
    ]);
    const folder = await createFolder({ name: 'Keep', limit: 5 });
    await addToFolder('mock', 'c1', folder.id);
    await addToFolder('mock', 'c2', folder.id);

    await new Promise((resolve) => setTimeout(resolve, 3));
    const { seenAt: since } = await upsertSummaries(
      'mock',
      all.filter((c) => c.id !== 'c2'),
    );
    expect(await pruneUnseen('mock', since)).toEqual(['mock:c2']);

    const remaining = await listConversationMeta('mock');
    expect(remaining.map((c) => c.id).sort()).toEqual(['mock:c1', 'mock:c3']);
    expect(await getDb().folder_items.get('mock:c2')).toBeUndefined();
    expect(await getDb().folder_items.get('mock:c1')).toBeDefined();
    expect(await pruneUnseen('mock', since)).toEqual([]);
    // Another site's conversations are never touched.
    expect(await listConversationMeta('claude')).toHaveLength(1);
  });
});
