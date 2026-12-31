import type { Conversation, ConversationPage } from '../types/conversation';
import type { VendorId } from '../types/vendor';

/**
 * Why an adapter call failed. Messages MUST NOT contain chat content; they are
 * shown in the UI and may end up in bug reports.
 */
export type AdapterErrorCode =
  | 'needs-update' // endpoint or DOM shape changed; the adapter must be updated
  | 'unauthenticated' // user is not logged in to the vendor
  | 'network' // transient network failure
  | 'rate-limited' // the site answered "too many requests"; slow down and try later
  | 'server-error' // the site failed to answer (5xx); may pass, may be this one conversation
  | 'not-found' // conversation does not exist (any more)
  | 'disabled' // adapter disabled by remote config
  | 'unknown';

export interface AdapterError {
  code: AdapterErrorCode;
  message: string;
  /** How long the site asked to wait before the next request, when it said so. */
  retryAfterMs?: number;
}

export type ColorScheme = 'light' | 'dark';

export type AdapterResult<T> = { ok: true; value: T } | { ok: false; error: AdapterError };

export function adapterOk<T>(value: T): AdapterResult<T> {
  return { ok: true, value };
}

export function adapterErr<T = never>(
  code: AdapterErrorCode,
  message: string,
  retryAfterMs?: number,
): AdapterResult<T> {
  const error: AdapterError = { code, message };
  if (retryAfterMs !== undefined) error.retryAfterMs = retryAfterMs;
  return { ok: false, error };
}

/**
 * Contract every vendor integration implements. Adapters are the ONLY place
 * where vendor selectors and endpoints live.
 */
export interface VendorAdapter {
  readonly id: VendorId;
  readonly displayName: string;

  /** True when this adapter should drive the page at `url`. */
  matches(url: string): boolean;

  /**
   * One page of the user's conversations, most recently updated first when the vendor supports
   * ordering. Call it without a cursor for the first page, then with the `next` of the page
   * before. It makes one request to the list (plus, at most, the one that reads the session):
   * how fast pages are asked for, and what to do when the site says to slow down, is the
   * caller's business (`lib/search/pace.ts`), not the adapter's.
   */
  listConversations(cursor?: string): Promise<AdapterResult<ConversationPage>>;

  /** Full conversation with messages. */
  getConversation(id: string): Promise<AdapterResult<Conversation>>;

  /** Element the panel can anchor to, or null to fall back to a floating panel on `body`. */
  getSidebarMount(): Element | null;

  /**
   * Call `cb` whenever the in-app route changes (SPA navigation). Returns an
   * unsubscribe function.
   */
  observeNavigation(cb: (url: string) => void): () => void;

  /** Conversation id of the chat currently open, if any. */
  getCurrentConversationId(): string | null;

  /** Absolute URL that opens a conversation in the vendor's app. */
  conversationUrl(id: string): string;

  /**
   * The theme the page is showing: what the site says, else what its background looks like.
   * Null only when neither can be told, and then the panel follows the OS.
   */
  getColorScheme(): ColorScheme | null;
}
