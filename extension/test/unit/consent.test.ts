import { DEFAULT_LICENSE_STATE, DEFAULT_REMOTE_CONFIG } from '@stowlet/shared';
import { describe, expect, it } from 'vitest';
import { MockAdapter } from '@/adapters/mock/MockAdapter';
import { createLocalData } from '@/data/local';
import { CONSENT_VERSION, parseConsent } from '@/lib/consent';
import { createStowletStore } from '@/store/stowletStore';

/** A store on the mock adapter, with the stored agreement held in a variable. */
function setup(agreed: boolean, opts: { failSave?: boolean } = {}) {
  const adapter = new MockAdapter({ win: undefined as unknown as Window });
  const stored = { agreed };
  const store = createStowletStore({
    adapter,
    data: createLocalData(),
    getLicense: () => Promise.resolve(DEFAULT_LICENSE_STATE),
    getRemoteConfig: () => Promise.resolve(DEFAULT_REMOTE_CONFIG),
    buildExport: () => Promise.reject(new Error('not used')),
    download: () => undefined,
    readPanelOpen: () => Promise.resolve(true),
    writePanelOpen: () => Promise.resolve(),
    readConsent: () => Promise.resolve(stored.agreed),
    writeConsent: (granted) => {
      if (opts.failSave) return Promise.reject(new Error('Could not save'));
      stored.agreed = granted;
      return Promise.resolve();
    },
    sleep: () => Promise.resolve(),
    readFullListAt: () => Promise.resolve(null),
    writeFullListAt: () => Promise.resolve(),
    syncLock: (run) => run(),
    reloadPage: () => undefined,
  });
  return { adapter, store, stored };
}

describe('consent gate', () => {
  it('reads nothing from the site before the user agrees', async () => {
    const { adapter, store } = setup(false);
    await store.getState().init();
    expect(store.getState().status).toBe('needs-consent');
    expect(adapter.calls).toEqual({ list: 0, get: 0 });

    // Everything that could start a read is a no-op: the Sync button, a navigation, a refresh.
    await store.getState().sync();
    await store.getState().refresh();
    expect(adapter.calls).toEqual({ list: 0, get: 0 });
    expect(store.getState().conversations).toEqual([]);
  });

  it('starts reading when the button is pressed, and records the agreement first', async () => {
    const { adapter, store, stored } = setup(false);
    await store.getState().init();
    await store.getState().giveConsent();
    expect(stored.agreed).toBe(true);
    expect(store.getState().status).toBe('ready');
    expect(adapter.calls).toEqual({ list: 1, get: 5 });
    expect(store.getState().conversations).toHaveLength(5);
  });

  it('reads straight away when the user agreed on an earlier visit', async () => {
    const { adapter, store } = setup(true);
    await store.getState().init();
    expect(store.getState().status).toBe('ready');
    expect(adapter.calls.list).toBe(1);
  });

  it('stops when the agreement is withdrawn and starts again when it is given back', async () => {
    const { adapter, store } = setup(true);
    await store.getState().init();
    await store.getState().consentChanged(false);
    expect(store.getState().status).toBe('needs-consent');
    await store.getState().sync();
    expect(adapter.calls.list).toBe(1);

    await store.getState().consentChanged(true);
    expect(store.getState().status).toBe('ready');
    expect(adapter.calls.list).toBe(2);
  });

  it('does not start reading if the agreement could not be saved', async () => {
    const { adapter, store } = setup(false, { failSave: true });
    await store.getState().init();
    await store.getState().giveConsent();
    expect(store.getState().status).toBe('needs-consent');
    expect(store.getState().lastError).not.toBeNull();
    expect(adapter.calls).toEqual({ list: 0, get: 0 });
  });
});

describe('stored agreement', () => {
  it('counts only for the current version of what Stowlet reads', () => {
    expect(parseConsent({ version: CONSENT_VERSION, grantedAt: 5 })).toEqual({
      version: CONSENT_VERSION,
      grantedAt: 5,
    });
    expect(parseConsent({ version: CONSENT_VERSION - 1, grantedAt: 5 })).toBeNull();
    expect(parseConsent({ version: CONSENT_VERSION })).toBeNull();
    expect(parseConsent(undefined)).toBeNull();
    expect(parseConsent(true)).toBeNull();
  });
});
