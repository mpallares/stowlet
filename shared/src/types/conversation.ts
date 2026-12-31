/** Role of a single message in a chat. `tool` covers tool/function outputs. */
export type MessageRole = 'user' | 'assistant' | 'system' | 'tool';

export interface Message {
  role: MessageRole;
  /** Plain text content. Never log this. */
  text: string;
  /** Epoch milliseconds, or null when the vendor does not expose it. */
  ts: number | null;
}

/** Lightweight description of a chat, enough to list and detect staleness. */
export interface ConversationSummary {
  /** Vendor-scoped id (the id the vendor itself uses). */
  id: string;
  title: string;
  /** Epoch milliseconds. 0 when unknown (e.g. DOM fallback). */
  createdAt: number;
  /** Epoch milliseconds. 0 when unknown. */
  updatedAt: number;
}

/** One page of a vendor's conversation list. */
export interface ConversationPage {
  items: ConversationSummary[];
  /** Cursor for the following page; null when this page is the last one. */
  next: string | null;
  /**
   * True when the items did not come from the vendor's list but from a partial source, such as
   * the links in the site's own sidebar. Such a page says nothing about what else exists, so it
   * must never be used to delete local records.
   */
  partial?: boolean;
}

export interface Conversation extends ConversationSummary {
  messages: Message[];
}
