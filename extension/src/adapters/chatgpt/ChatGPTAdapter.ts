import {
  adapterErr,
  adapterOk,
  type AdapterResult,
  type ColorScheme,
  type Conversation,
  type ConversationPage,
  type ConversationSummary,
  type VendorAdapter,
} from '@stowlet/shared';
import { log } from '@/lib/log';
import {
  conversationIdIn,
  failure,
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

  async listConversations(cursor?: string): Promise<AdapterResult<ConversationPage>> {
    const viaApi = await this.listViaApi(cursor);
    // The sidebar can stand in for the first page when the list cannot be read. Not when the
    // site says to slow down: then the answer is to wait.
    if (viaApi.ok || cursor !== undefined || viaApi.error.code === 'rate-limited') return viaApi;
    const viaDom = this.listViaDom();
    if (viaDom.length === 0) return viaApi;
    log.warn('chatgpt', 'list-fallback-dom', { code: viaApi.error.code, count: viaDom.length });
    return adapterOk({ items: viaDom, next: null, partial: true });
  }

  async getConversation(id: string): Promise<AdapterResult<Conversation>> {
    const res = await this.authedJson(cfg.endpoints.conversation(id));
    if (!res.ok) return res;
    const parsed = parseConversation(id, res.value);
    if (!parsed) return adapterErr('needs-update', 'Conversation payload has an unexpected shape');
    return adapterOk(parsed);
  }

  // ---- internals ------------------------------------------------------------

  private async listViaApi(cursor?: string): Promise<AdapterResult<ConversationPage>> {
    const offset = Number.parseInt(cursor ?? '0', 10) || 0;
    const res = await this.authedJson(cfg.endpoints.conversations(offset, cfg.pageSize));
    if (!res.ok) return res;
    const parsed = parseConversationsPage(res.value);
    if (!parsed) return adapterErr('needs-update', 'Conversation list has an unexpected shape');
    const end = offset + cfg.pageSize;
    const last =
      parsed.items.length < cfg.pageSize || (parsed.total !== null && end >= parsed.total);
    return adapterOk({ items: parsed.items, next: last ? null : String(end) });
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
    if (!res.ok) {
      const failed = failure(res, cfg.displayName);
      // Any other refusal of the session request means there is no usable session.
      return failed.ok || ['network', 'rate-limited', 'server-error'].includes(failed.error.code)
        ? failed
        : adapterErr('unauthenticated', 'Could not read session');
    }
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
    if (res.status === 401 || res.status === 403) this.token = null;
    return failure(res, cfg.displayName);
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
