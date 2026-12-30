export const VENDOR_IDS = ['chatgpt', 'claude', 'gemini', 'grok', 'mock'] as const;
export type VendorId = (typeof VENDOR_IDS)[number];

/** Stable cross-vendor key used everywhere in storage: `${vendorId}:${conversationId}`. */
export type ConversationKey = `${VendorId}:${string}`;

export function conversationKey(vendorId: VendorId, conversationId: string): ConversationKey {
  return `${vendorId}:${conversationId}`;
}

export function splitConversationKey(key: ConversationKey): {
  vendorId: VendorId;
  conversationId: string;
} {
  const at = key.indexOf(':');
  return { vendorId: key.slice(0, at) as VendorId, conversationId: key.slice(at + 1) };
}

/** What each site is called in the panel and in exports. */
export const VENDOR_NAMES: Record<VendorId, string> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
  grok: 'Grok',
  mock: 'Mock',
};
