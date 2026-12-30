export const VENDOR_IDS = ['chatgpt', 'claude', 'gemini', 'grok', 'mock'] as const;
export type VendorId = (typeof VENDOR_IDS)[number];

/** Stable cross-vendor key used everywhere in storage: `${vendorId}:${conversationId}`. */
export type ConversationKey = `${VendorId}:${string}`;

export function conversationKey(vendorId: VendorId, conversationId: string): ConversationKey {
  return `${vendorId}:${conversationId}`;
}
