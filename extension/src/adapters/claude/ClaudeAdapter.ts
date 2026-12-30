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

  async listConversations(): Promise<AdapterResult<ConversationList>> {
    const viaApi = await this.listViaApi();
    if (viaApi.ok) return viaApi;
    const viaDom = this.listViaDom();
    if (viaDom.length > 0) {
      log.warn('claude', 'list-fallback-dom', { code: viaApi.error.code, count: viaDom.length });
      return adapterOk({ items: viaDom, complete: false });
    }
    return viaApi;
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

  private async listViaApi(): Promise<AdapterResult<ConversationList>> {
    const org = await this.getOrgId();
    if (!org.ok) return org;
    const all: ConversationSummary[] = [];
    const seen = new Set<string>();
    let complete = false;
    for (let page = 0; page < cfg.maxPages; page += 1) {
      const res = await this.apiJson(
        cfg.endpoints.conversations(org.value, page * cfg.pageSize, cfg.pageSize),
      );
      if (!res.ok) return all.length > 0 ? adapterOk({ items: all, complete: false }) : res;
      const items = parseConversationList(res.value);
      if (!items) return adapterErr('needs-update', 'Conversation list has an unexpected shape');
      let added = 0;
      for (const item of items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        all.push(item);
        added += 1;
      }
      // Older deployments ignore paging and return everything at once.
      if (items.length < cfg.pageSize || added === 0) {
        complete = true;
        break;
      }
    }
    return adapterOk({ items: all.sort((a, b) => b.updatedAt - a.updatedAt), complete });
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
      if (res.status === 0) return adapterErr('network', 'Network error');
      return adapterErr(
        res.status === 401 || res.status === 403 ? 'unauthenticated' : 'needs-update',
        'Could not read organisations',
      );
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
    if (res.status === 401 || res.status === 403) {
      this.org = null;
      return adapterErr('unauthenticated', 'Claude rejected the session');
    }
    if (res.status === 404) return adapterErr('not-found', 'Conversation not found');
    if (res.status === 0) return adapterErr('network', 'Network error');
    return adapterErr('needs-update', `Claude API responded with ${res.status}`);
  }

  private json(path: string): Promise<JsonResponse> {
    return getJson(this.fetchImpl, `${cfg.origin}${path}`, {
      headers: { ...cfg.headers },
      timeoutMs: cfg.requestTimeoutMs,
      logScope: cfg.id,
    });
  }
}
