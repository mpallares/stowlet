import {
  adapterErr,
  adapterOk,
  type AdapterError,
  type AdapterResult,
  type ColorScheme,
  type Conversation,
  type ConversationPage,
  type VendorAdapter,
} from '@stowlet/shared';
import { pageColorScheme } from '../common';
import fixtures from '../../../test/fixtures/mock-conversations.json';

interface MockFixtures {
  conversations: Conversation[];
}

export interface MockAdapterOptions {
  conversations?: Conversation[];
  /** Force every call to fail with this code (for UI states). */
  failWith?: 'needs-update' | 'unauthenticated' | 'network';
  /** Conversations per list page. Without it the whole list is one page. */
  pageSize?: number;
  win?: Window;
}

/** Fixture-backed adapter used by tests and the Playwright fixture page. */
export class MockAdapter implements VendorAdapter {
  readonly id = 'mock' as const;
  readonly displayName = 'Mock';

  private readonly conversations: Map<string, Conversation>;
  private readonly failWith: MockAdapterOptions['failWith'];
  private readonly win: Window | null;
  private readonly pageSize: number | null;
  calls = { list: 0, get: 0 };
  /** Test helper: answer like a DOM fallback, so sync must not prune. */
  listPartial = false;
  /** Test helper: each coming call of that kind fails with the next error here, then succeeds. */
  failNext: { list: AdapterError[]; get: AdapterError[] } = { list: [], get: [] };
  /** Test helper: these conversations always fail to load with this error. */
  broken = new Map<string, AdapterError>();

  constructor(opts: MockAdapterOptions = {}) {
    const source = opts.conversations ?? (fixtures as MockFixtures).conversations;
    this.conversations = new Map(source.map((c) => [c.id, c]));
    this.failWith = opts.failWith;
    this.pageSize = opts.pageSize ?? null;
    this.win = opts.win ?? (typeof window !== 'undefined' ? window : null);
  }

  matches(url: string): boolean {
    return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url) || url.startsWith('file:');
  }

  getSidebarMount(): Element | null {
    return this.win?.document.querySelector('[data-stowlet-mount]') ?? null;
  }

  getCurrentConversationId(): string | null {
    const hash = this.win?.location.hash ?? '';
    const m = /^#\/c\/(.+)$/.exec(hash);
    return m?.[1] ?? null;
  }

  conversationUrl(id: string): string {
    return `#/c/${encodeURIComponent(id)}`;
  }

  getColorScheme(): ColorScheme | null {
    return this.win ? pageColorScheme(this.win) : null;
  }

  observeNavigation(cb: (url: string) => void): () => void {
    if (!this.win) return () => undefined;
    const handler = (): void => cb(this.win?.location.href ?? '');
    this.win.addEventListener('hashchange', handler);
    return () => this.win?.removeEventListener('hashchange', handler);
  }

  async listConversations(cursor?: string): Promise<AdapterResult<ConversationPage>> {
    this.calls.list += 1;
    if (this.failWith) return adapterErr(this.failWith, 'Mock failure');
    const failure = this.failNext.list.shift();
    if (failure) return { ok: false, error: failure };
    const all = [...this.conversations.values()]
      .map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    if (this.listPartial) return adapterOk({ items: all, next: null, partial: true });
    const size = this.pageSize ?? Math.max(1, all.length);
    const offset = Number.parseInt(cursor ?? '0', 10) || 0;
    const end = offset + size;
    return adapterOk({
      items: all.slice(offset, end),
      next: end < all.length ? String(end) : null,
    });
  }

  async getConversation(id: string): Promise<AdapterResult<Conversation>> {
    this.calls.get += 1;
    if (this.failWith) return adapterErr(this.failWith, 'Mock failure');
    const failure = this.failNext.get.shift() ?? this.broken.get(id);
    if (failure) return { ok: false, error: failure };
    const c = this.conversations.get(id);
    return c ? adapterOk(structuredClone(c)) : adapterErr('not-found', 'No such conversation');
  }

  /** Test helper: simulate the vendor updating a chat. */
  touch(id: string, extra: Conversation['messages']): void {
    const c = this.conversations.get(id);
    if (!c) return;
    c.messages.push(...extra);
    c.updatedAt = Date.now();
  }

  /** Test helper: simulate the user deleting a chat on the vendor's site. */
  remove(id: string): void {
    this.conversations.delete(id);
  }
}
