import {
  adapterErr,
  adapterOk,
  type AdapterResult,
  type ColorScheme,
  type Conversation,
  type ConversationList,
  type ConversationSummary,
  type VendorAdapter,
} from '@stowlet/shared';
import { log } from '@/lib/log';
import {
  conversationIdIn,
  getJson,
  pageColorScheme,
  sidebarConversations,
  watchUrl,
  type JsonResponse,
} from '../common';
import { chatgptConfig as cfg } from './config';
import { parseAccessToken, parseConversation, parseConversationsPage } from './parse';

/**
 * ChatGPT adapter. Reads the web app's own backend from the content script
 * (same-origin, cookies included) and falls back to the sidebar DOM for the
 * conversation list. Every call is wrapped; nothing here throws.
 */
export class ChatGPTAdapter implements VendorAdapter {
  readonly id = 'chatgpt' as const;
  readonly displayName = cfg.displayName;

  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly win: Window = window,
    private readonly fetchImpl: typeof fetch = (input, init) => window.fetch(input, init),
  ) {}

  matches(url: string): boolean {
    return cfg.urlPattern.test(url);
  }

  getSidebarMount(): Element | null {
    return this.win.document.querySelector(cfg.selectors.sidebar);
  }

  getCurrentConversationId(): string | null {
    return conversationIdIn(cfg.conversationPath, this.win.location.pathname);
  }

  conversationUrl(id: string): string {
    return cfg.conversationUrl(id);
  }

  getColorScheme(): ColorScheme | null {
    const cls = this.win.document.documentElement.classList;
    if (cls.contains(cfg.selectors.darkThemeClass)) return 'dark';
    if (cls.contains(cfg.selectors.lightThemeClass)) return 'light';
    return pageColorScheme(this.win);
  }

  observeNavigation(cb: (url: string) => void): () => void {
    return watchUrl(this.win, cfg.navigationPollMs, cb);
  }

  async listConversations(): Promise<AdapterResult<ConversationList>> {
    const viaApi = await this.listViaApi();
    if (viaApi.ok) return viaApi;
    const viaDom = this.listViaDom();
    if (viaDom.length > 0) {
      log.warn('chatgpt', 'list-fallback-dom', { code: viaApi.error.code, count: viaDom.length });
      return adapterOk({ items: viaDom, complete: false });
    }
    return viaApi;
  }

  async getConversation(id: string): Promise<AdapterResult<Conversation>> {
    const res = await this.authedJson(cfg.endpoints.conversation(id));
    if (!res.ok) return res;
    const parsed = parseConversation(id, res.value);
    if (!parsed) return adapterErr('needs-update', 'Conversation payload has an unexpected shape');
    return adapterOk(parsed);
  }

  // ---- internals ------------------------------------------------------------

  private async listViaApi(): Promise<AdapterResult<ConversationList>> {
    const all: ConversationSummary[] = [];
    for (let page = 0; page < cfg.maxPages; page += 1) {
      const offset = page * cfg.pageSize;
      const res = await this.authedJson(cfg.endpoints.conversations(offset, cfg.pageSize));
      if (!res.ok) return all.length > 0 ? adapterOk({ items: all, complete: false }) : res;
      const parsed = parseConversationsPage(res.value);
      if (!parsed) return adapterErr('needs-update', 'Conversation list has an unexpected shape');
      all.push(...parsed.items);
      if (parsed.items.length < cfg.pageSize || all.length >= parsed.total) {
        return adapterOk({ items: all, complete: true });
      }
    }
    // Ran out of pages before the vendor did.
    return adapterOk({ items: all, complete: false });
  }

  private listViaDom(): ConversationSummary[] {
    return sidebarConversations(
      this.win,
      cfg.selectors.sidebarConversationLinks,
      cfg.conversationPath,
    );
  }

  private async getToken(): Promise<AdapterResult<string>> {
    if (this.token && this.token.expiresAt > Date.now()) return adapterOk(this.token.value);
    const res = await this.json(cfg.endpoints.session);
    if (!res.ok)
      return adapterErr(res.status === 0 ? 'network' : 'unauthenticated', 'Could not read session');
    const token = parseAccessToken(res.body);
    if (!token) return adapterErr('unauthenticated', 'Not logged in to ChatGPT');
    this.token = { value: token, expiresAt: Date.now() + cfg.tokenTtlMs };
    return adapterOk(token);
  }

  private async authedJson(path: string): Promise<AdapterResult<unknown>> {
    const token = await this.getToken();
    if (!token.ok) return token;
    const res = await this.json(path, token.value);
    if (res.ok) return adapterOk(res.body);
    if (res.status === 401 || res.status === 403) {
      this.token = null;
      return adapterErr('unauthenticated', 'ChatGPT rejected the session');
    }
    if (res.status === 404) return adapterErr('not-found', 'Conversation not found');
    if (res.status === 0) return adapterErr('network', 'Network error');
    return adapterErr('needs-update', `ChatGPT API responded with ${res.status}`);
  }

  private json(path: string, bearer?: string): Promise<JsonResponse> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (bearer) headers['authorization'] = `Bearer ${bearer}`;
    return getJson(this.fetchImpl, `${cfg.origin}${path}`, {
      headers,
      timeoutMs: cfg.requestTimeoutMs,
      logScope: cfg.id,
    });
  }
}
