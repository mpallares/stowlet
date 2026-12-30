import type { VendorAdapter, VendorId } from '@stowlet/shared';
import { ChatGPTAdapter } from './chatgpt/ChatGPTAdapter';
import { ClaudeAdapter } from './claude/ClaudeAdapter';
import { MockAdapter } from './mock/MockAdapter';

/** The Mock adapter only exists in the e2e build, whose manifest is the only one matching localhost. */
function allAdapters(): VendorAdapter[] {
  if (!adapters) {
    adapters = [new ChatGPTAdapter(), new ClaudeAdapter()];
    if (__STOWLET_E2E__) adapters.push(new MockAdapter());
  }
  return adapters;
}

let adapters: VendorAdapter[] | null = null;

/** Picks the adapter for the current page. */
export function resolveAdapter(url: string): VendorAdapter | null {
  return allAdapters().find((a) => a.matches(url)) ?? null;
}

/**
 * Where a conversation opens on its own site, whichever site this page is. Null for a site
 * without an adapter. A folder can hold chats from several sites, so the panel needs this.
 */
export function conversationUrlFor(vendorId: VendorId, conversationId: string): string | null {
  return (
    allAdapters()
      .find((a) => a.id === vendorId)
      ?.conversationUrl(conversationId) ?? null
  );
}
