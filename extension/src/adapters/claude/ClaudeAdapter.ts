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
import { claudeConfig as cfg } from './config';
import { parseConversation, parseConversationList, parseOrganizations } from './parse';

/**
 * Claude adapter. Claude's web app authenticates with cookies, so same-origin
 * fetches from the content script carry the session. Every call is wrapped;
 * nothing here throws.
 */
export class ClaudeAdapter implements VendorAdapter {
  readonly id = 'claude' as const;
  readonly displayName = cfg.displayName;

  private org: { id: string; expiresAt: number } | null = null;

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
    const mode = this.win.document.documentElement.getAttribute(cfg.selectors.themeAttribute);
    return mode === 'dark' || mode === 'light' ? mode : pageColorScheme(this.win);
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
    log.warn('claude', 'list-fallback-dom', { code: viaApi.error.code, count: viaDom.length });
    return adapterOk({ items: viaDom, next: null, partial: true });
  }

  async getConversation(id: string): Promise<AdapterResult<Conversation>> {
    const org = await this.getOrgId();
    if (!org.ok) return org;
    const res = await this.apiJson(cfg.endpoints.conversation(org.value, id));
    if (!res.ok) return res;
    const parsed = parseConversation(id, res.value);
    if (!parsed) return adapterErr('needs-update', 'Conversation payload has an unexpected shape');
    return adapterOk(parsed);
  }

  // ---- internals ------------------------------------------------------------

  /**
   * Older deployments ignore paging and answer every request with the whole list. The caller
   * ends a listing when a page brings nothing it has not seen, which covers that case.
   */
  private async listViaApi(cursor?: string): Promise<AdapterResult<ConversationPage>> {
    const org = await this.getOrgId();
    if (!org.ok) return org;
    const offset = Number.parseInt(cursor ?? '0', 10) || 0;
    const res = await this.apiJson(cfg.endpoints.conversations(org.value, offset, cfg.pageSize));
    if (!res.ok) return res;
    const items = parseConversationList(res.value);
    if (!items) return adapterErr('needs-update', 'Conversation list has an unexpected shape');
    const last = items.length < cfg.pageSize;
    return adapterOk({ items, next: last ? null : String(offset + cfg.pageSize) });
  }

  private listViaDom(): ConversationSummary[] {
    return sidebarConversations(
      this.win,
      cfg.selectors.sidebarConversationLinks,
      cfg.conversationPath,
    );
  }

  /** Organisation from the `lastActiveOrg` cookie when readable, else the first chat-capable one. */
  private async getOrgId(): Promise<AdapterResult<string>> {
    if (this.org && this.org.expiresAt > Date.now()) return adapterOk(this.org.id);
    const res = await this.json(cfg.endpoints.organizations);
    if (!res.ok) {
      const failed = failure(res, cfg.displayName);
      // The organisation list always exists for a signed-in user, so "not found" is a change.
      return failed.ok || failed.error.code !== 'not-found'
        ? failed
        : adapterErr('needs-update', 'Could not read organisations');
    }
    const orgs = parseOrganizations(res.body);
    if (!orgs) return adapterErr('needs-update', 'Organisation list has an unexpected shape');
    if (orgs.length === 0) return adapterErr('unauthenticated', 'Not logged in to Claude');
    const fromCookie = this.readCookie(cfg.activeOrgCookie);
    const chosen =
      orgs.find((o) => o.id === fromCookie) ??
      orgs.find((o) => o.capabilities.includes(cfg.chatCapability)) ??
      orgs[0];
    if (!chosen) return adapterErr('unauthenticated', 'Not logged in to Claude');
    this.org = { id: chosen.id, expiresAt: Date.now() + cfg.orgTtlMs };
    return adapterOk(chosen.id);
  }

  private readCookie(name: string): string | null {
    const prefix = `${name}=`;
    for (const part of this.win.document.cookie.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
    }
    return null;
  }

  private async apiJson(path: string): Promise<AdapterResult<unknown>> {
    const res = await this.json(path);
    if (res.ok) return adapterOk(res.body);
    if (res.status === 401 || res.status === 403) this.org = null;
    return failure(res, cfg.displayName);
  }

  private json(path: string): Promise<JsonResponse> {
    return getJson(this.fetchImpl, `${cfg.origin}${path}`, {
      headers: { ...cfg.headers },
      timeoutMs: cfg.requestTimeoutMs,
      logScope: cfg.id,
    });
  }
}
