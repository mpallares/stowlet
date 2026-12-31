import type { VendorId } from '@stowlet/shared';
import { browser } from 'wxt/browser';

/**
 * When each site's whole conversation list was last read to its end. Between two such
 * listings a sync only looks at the newest pages, so this decides when the next whole one is
 * due. A time per site and nothing else, kept in `chrome.storage.local`.
 */
const KEY = 'fullListAt';

function parse(raw: unknown): Partial<Record<VendorId, number>> {
  return typeof raw === 'object' && raw !== null ? (raw as Partial<Record<VendorId, number>>) : {};
}

export async function readFullListAt(vendorId: VendorId): Promise<number | null> {
  const at = parse((await browser.storage.local.get(KEY))[KEY])[vendorId];
  return typeof at === 'number' ? at : null;
}

export async function writeFullListAt(vendorId: VendorId, at: number): Promise<void> {
  const all = parse((await browser.storage.local.get(KEY))[KEY]);
  await browser.storage.local.set({ [KEY]: { ...all, [vendorId]: at } });
}
