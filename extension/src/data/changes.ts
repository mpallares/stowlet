import { browser } from 'wxt/browser';

/**
 * How open panels learn that another one changed folders, tags, pins or notes: the background
 * writes a small marker to `chrome.storage.local` and every panel already listens for storage
 * changes. The marker holds no user data, only a counter and who caused it.
 */
export const DATA_CHANGED_KEY = 'dataChanged';

export async function announceDataChange(client: string): Promise<void> {
  await browser.storage.local.set({ [DATA_CHANGED_KEY]: { at: Date.now(), by: client } });
}

/** True when the marker changed and the change was not caused by `client` itself. */
export function changedByAnotherClient(
  change: { newValue?: unknown } | undefined,
  client: string,
): boolean {
  const value = change?.newValue;
  if (typeof value !== 'object' || value === null) return false;
  return (value as { by?: unknown }).by !== client;
}
