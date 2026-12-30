import { browser } from 'wxt/browser';

/**
 * The user's agreement to Stowlet reading their chats. Nothing is read from a chat site, and
 * nothing is indexed, until it is given on the first-run screen in the panel.
 *
 * It lives in `chrome.storage.local`, not `sync`: it is about the data in this browser, so a
 * second computer starts with an empty index and asks again.
 */
export const CONSENT_KEY = 'consent';

/**
 * Raise this when Stowlet starts reading something the first-run screen did not describe (a new
 * site, a new kind of data). Agreement to an older version no longer counts, so people are
 * asked again with the new text.
 */
export const CONSENT_VERSION = 1;

export interface Consent {
  version: number;
  /** Epoch ms of the click, kept so the popup can say since when. */
  grantedAt: number;
}

/** The stored agreement if it is valid for the current version, else null. */
export function parseConsent(raw: unknown): Consent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { version, grantedAt } = raw as Partial<Consent>;
  if (version !== CONSENT_VERSION || typeof grantedAt !== 'number') return null;
  return { version, grantedAt };
}

export async function readConsent(): Promise<Consent | null> {
  const stored = await browser.storage.local.get(CONSENT_KEY);
  return parseConsent(stored[CONSENT_KEY]);
}

/** Records the agreement, or withdraws it. Open panels follow through `storage.onChanged`. */
export async function writeConsent(granted: boolean, now = Date.now()): Promise<void> {
  if (granted) {
    const consent: Consent = { version: CONSENT_VERSION, grantedAt: now };
    await browser.storage.local.set({ [CONSENT_KEY]: consent });
  } else {
    await browser.storage.local.remove(CONSENT_KEY);
  }
}
