import {
  adapterErr,
  type AdapterResult,
  type ColorScheme,
  type ConversationSummary,
} from '@stowlet/shared';
import { errorKind, log } from '@/lib/log';

/**
 * Mechanics every site adapter needs. No selector, endpoint or URL pattern lives here: each
 * adapter passes its own from its `config.ts`.
 */

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** `status` is 0 when the request never got an answer (offline, timeout, bad JSON). */
export interface JsonFailure {
  ok: false;
  status: number;
  /** The wait the site asked for in its `Retry-After` header, when it sent one. */
  retryAfterMs?: number;
}
export type JsonResponse = { ok: true; status: number; body: unknown } | JsonFailure;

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
    if (!response.ok) {
      const failed: JsonFailure = { ok: false, status: response.status };
      const wait = retryAfterMs(response.headers.get('retry-after'), Date.now());
      if (wait !== null) failed.retryAfterMs = wait;
      return failed;
    }
    const body: unknown = await response.json();
    return { ok: true, status: response.status, body };
  } catch (e) {
    log.warn(opts.logScope, 'request-failed', { kind: errorKind(e) });
    return { ok: false, status: 0 };
  }
}

/** `Retry-After` is either a number of seconds or a date. Null when absent or unreadable. */
export function retryAfterMs(header: string | null, now: number): number | null {
  if (header === null || header.trim() === '') return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1000));
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

/**
 * What a failed request means, the same for every site. "Too many requests" and a server
 * failure get their own codes so the caller can wait and try again instead of reporting that
 * the site changed.
 */
export function failure(res: JsonFailure, site: string): AdapterResult<never> {
  const { status } = res;
  if (status === 0) return adapterErr('network', 'Network error');
  if (status === 401 || status === 403) {
    return adapterErr('unauthenticated', `${site} rejected the session`);
  }
  if (status === 404) return adapterErr('not-found', 'Not found');
  if (status === 429) {
    return adapterErr('rate-limited', `${site} asked to slow down`, res.retryAfterMs);
  }
  if (status >= 500) {
    return adapterErr('server-error', `${site} responded with ${status}`, res.retryAfterMs);
  }
  return adapterErr('needs-update', `${site} responded with ${status}`);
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

/**
 * Light or dark, judged from what the page actually paints. This is the fallback when a site
 * does not say which theme it is in, and it keeps working when a site changes how it says so.
 */
export function pageColorScheme(win: Window): ColorScheme {
  const doc = win.document;
  for (const el of [doc.body, doc.documentElement]) {
    const rgba = el ? toRgba(doc, win.getComputedStyle(el).backgroundColor) : null;
    if (!rgba || rgba[3] < 128) continue;
    // Perceived brightness, 0 to 255.
    const brightness = 0.2126 * rgba[0] + 0.7152 * rgba[1] + 0.0722 * rgba[2];
    return brightness < 128 ? 'dark' : 'light';
  }
  // No background of its own: the browser paints white, unless the page opted into dark
  // rendering and the OS is in dark mode.
  const optsIntoDark = win.getComputedStyle(doc.documentElement).colorScheme.includes('dark');
  return optsIntoDark && win.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Any CSS colour as red, green, blue, alpha (0 to 255). Painting it is the one way to read every notation. */
function toRgba(doc: Document, color: string): [number, number, number, number] | null {
  const canvas = doc.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a];
}
