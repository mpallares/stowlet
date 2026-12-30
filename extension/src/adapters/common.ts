import type { ConversationSummary } from '@stowlet/shared';
import { errorKind, log } from '@/lib/log';

/**
 * Mechanics every site adapter needs. No selector, endpoint or URL pattern lives here: each
 * adapter passes its own from its `config.ts`.
 */

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** `status` is 0 when the request never got an answer (offline, timeout, bad JSON). */
export type JsonResponse =
  { ok: true; status: number; body: unknown } | { ok: false; status: number };

/** GET with the user's session cookies. Never throws. */
export async function getJson(
  fetchImpl: typeof fetch,
  url: string,
  opts: { headers: Record<string, string>; timeoutMs: number; logScope: string },
): Promise<JsonResponse> {
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      credentials: 'include',
      headers: opts.headers,
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    return { ok: true, status: response.status, body };
  } catch (e) {
    log.warn(opts.logScope, 'request-failed', { kind: errorKind(e) });
    return { ok: false, status: 0 };
  }
}

/**
 * Calls `cb` when the page URL changes. Polls, because a content script cannot hook the
 * page's `history.pushState`. Returns the function that stops watching.
 */
export function watchUrl(win: Window, intervalMs: number, cb: (url: string) => void): () => void {
  let last = win.location.href;
  const check = (): void => {
    const now = win.location.href;
    if (now !== last) {
      last = now;
      cb(now);
    }
  };
  const timer = win.setInterval(check, intervalMs);
  win.addEventListener('popstate', check);
  return () => {
    win.clearInterval(timer);
    win.removeEventListener('popstate', check);
  };
}

/** The first capture group of `pattern` in `path`: the conversation id, or null. */
export function conversationIdIn(pattern: RegExp, path: string): string | null {
  return pattern.exec(path)?.[1] ?? null;
}

/** Conversations read from the links in the site's own sidebar. Titles only, no dates. */
export function sidebarConversations(
  win: Window,
  linkSelector: string,
  pathPattern: RegExp,
): ConversationSummary[] {
  const out: ConversationSummary[] = [];
  const seen = new Set<string>();
  for (const a of win.document.querySelectorAll<HTMLAnchorElement>(linkSelector)) {
    const id = conversationIdIn(pathPattern, a.getAttribute('href') ?? '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title: a.textContent?.trim() || 'Untitled', createdAt: 0, updatedAt: 0 });
  }
  return out;
}
