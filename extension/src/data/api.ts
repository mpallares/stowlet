import type { Conversation, ConversationKey, ConversationSummary, VendorId } from '@stowlet/shared';
import type { ConversationMeta, CreateFolderInput, Folder, FolderItem, Tag } from '@/db';
import type { SearchHit } from '@/lib/search/SearchIndex';

/** Everything the panel shows, read in one round trip. */
export interface Snapshot {
  folders: Folder[];
  /** Folder membership for every site: a folder holds chats from any of them. */
  items: FolderItem[];
  tags: Tag[];
  /** Conversations of the requested site only. */
  conversations: ConversationMeta[];
  /** Conversations of the other sites that sit in a folder or carry a tag. */
  elsewhere: ConversationMeta[];
}

/**
 * The data layer as the panel sees it. The database and the search index live in the
 * extension's own storage and only the background worker opens them (`data/local.ts`); the
 * content script reaches this interface through messaging (`data/rpc.ts`).
 *
 * Every argument and result must survive JSON, because that is how messages travel.
 */
export interface DataApi {
  snapshot(vendorId: VendorId): Promise<Snapshot>;

  createFolder(input: CreateFolderInput): Promise<Folder>;
  renameFolder(id: string, name: string): Promise<void>;
  setFolderColor(id: string, color: string): Promise<void>;
  deleteFolder(id: string): Promise<void>;
  addToFolder(vendorId: VendorId, conversationId: string, folderId: string): Promise<void>;
  removeFromFolder(key: ConversationKey): Promise<void>;

  setPinned(key: ConversationKey, pinned: boolean): Promise<void>;
  setNote(key: ConversationKey, note: string): Promise<void>;

  createTag(name: string): Promise<Tag>;
  renameTag(id: string, name: string): Promise<void>;
  deleteTag(id: string): Promise<void>;
  toggleTag(key: ConversationKey, tagId: string): Promise<void>;

  /** Best matches among one site's conversations, at most `SEARCH_LIMIT`. */
  search(query: string, vendorId: VendorId): Promise<SearchHit[]>;

  /**
   * Merges one page of a site's conversation list. `fresh` is how many of its conversations
   * were not stored yet, or were stored with another date or title. `seenAt` is the time
   * recorded on them, by the data layer's clock.
   */
  syncPage(
    vendorId: VendorId,
    items: ConversationSummary[],
  ): Promise<{ fresh: number; seenAt: number }>;
  /**
   * Called once the listing is over. `listedSince` is the `seenAt` of the first page of a
   * listing that reached the end of the site's list (null when it did not): conversations not
   * seen since then are removed. Answers with every conversation of the site whose content
   * must be read, most recently updated first, and with how many the site has in all.
   */
  syncBegin(
    vendorId: VendorId,
    listedSince: number | null,
  ): Promise<{ stale: ConversationKey[]; total: number; removed: number }>;
  /** Indexes one fetched conversation. It counts as indexed once the index has been saved. */
  syncConversation(vendorId: VendorId, conversation: Conversation): Promise<void>;
  /** Saves whatever the run indexed and has not been saved yet. */
  syncEnd(): Promise<void>;

  /**
   * Resolves after `ms`. A hidden tab's own timers are slowed to one a minute by the browser,
   * which would stretch every pause of a long sync; the background worker's are not.
   */
  wait(ms: number): Promise<void>;
}

export type DataOp = keyof DataApi;

/** The most results one search returns, for any plan: the best matches first. */
export const SEARCH_LIMIT = 50;

/** Calls that change what other open panels show. They are told to re-read after one. */
export const ANNOUNCED: ReadonlySet<string> = new Set<DataOp>([
  'syncEnd',
  'createFolder',
  'renameFolder',
  'setFolderColor',
  'deleteFolder',
  'addToFolder',
  'removeFromFolder',
  'setPinned',
  'setNote',
  'createTag',
  'renameTag',
  'deleteTag',
  'toggleTag',
]);
