import { createRoot, type Root } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { conversationUrlFor, resolveAdapter } from '@/adapters/registry';
import type { VendorAdapter } from '@stowlet/shared';
import { changedByAnotherClient, DATA_CHANGED_KEY } from '@/data/changes';
import { createRemoteData } from '@/data/rpc';
import { contentMatches, PROD_HOSTS } from '@/hosts';
import { CONSENT_KEY, parseConsent, readConsent, writeConsent } from '@/lib/consent';
import { downloadFile } from '@/lib/export/download';
import { log } from '@/lib/log';
import { sendToBackground } from '@/lib/messaging';
import { readPanelOpen, writePanelOpen } from '@/lib/panelState';
import { readFullListAt, writeFullListAt } from '@/lib/syncState';
import { createStowletStore } from '@/store/stowletStore';
import { StoreProvider } from '@/store/context';
import { Panel } from '@/ui/Panel';
import './style.css';

export default defineContentScript({
  matches: contentMatches(__STOWLET_E2E__),
  runAt: 'document_idle',
  cssInjectionMode: 'ui',

  async main(ctx) {
    const adapter = resolveAdapter(location.href);
    if (!adapter) {
      log.info('content', 'no-adapter');
      return;
    }

    // The database lives in the extension's own storage, which only the background worker
    // can open; every read and write is one message.
    const clientId = crypto.randomUUID();
    // When the extension is updated or reloaded, this page keeps running the old content script
    // with no way to reach the new background worker. Chrome clears `runtime.id` at that point.
    const extensionGone = (): boolean => !browser.runtime?.id;
    let onDisconnected = (): void => undefined;
    const data = createRemoteData(async (op, args) => {
      try {
        return await sendToBackground('data:call', { op, args, client: clientId });
      } catch {
        if (extensionGone()) {
          onDisconnected();
          throw new Error('Stowlet was updated. Reload this page to keep using it.');
        }
        throw new Error('Could not reach Stowlet in the background. Try again in a moment.');
      }
    });

    // The pauses of a sync are timed by the background worker: the browser slows a hidden tab's
    // own timers to one a minute, which would stretch a long first index to days. In pieces,
    // so that no single message keeps the worker waiting for long.
    const sleep = async (ms: number, signal?: AbortSignal): Promise<void> => {
      let wake = (): void => undefined;
      const aborted = new Promise<void>((resolve) => {
        wake = resolve;
      });
      signal?.addEventListener('abort', wake, { once: true });
      try {
        for (let left = ms; left > 0 && !signal?.aborted; left -= WAIT_PIECE_MS) {
          const piece = Math.min(left, WAIT_PIECE_MS);
          const timed = data.wait(piece).catch(
            // No background to ask (the extension was updated): the page's own timer will do.
            () => new Promise<void>((resolve) => setTimeout(resolve, piece)),
          );
          await Promise.race([timed, aborted]);
        }
      } finally {
        signal?.removeEventListener('abort', wake);
      }
    };

    // One tab per site syncs at a time. The lock belongs to the site's origin, so it is shared
    // by the tabs of one site and freed by the browser when the tab that holds it goes away.
    const syncLock = async <T,>(run: () => Promise<T>): Promise<T | null> => {
      if (!('locks' in navigator)) return run();
      return navigator.locks.request(SYNC_LOCK, { ifAvailable: true }, (lock) =>
        lock ? run() : null,
      );
    };

    const store = createStowletStore({
      adapter,
      data,
      getLicense: () => sendToBackground('license:get', {}),
      getRemoteConfig: () => sendToBackground('remoteConfig:get', {}),
      buildExport: (conversation, format, extras) =>
        sendToBackground('export:conversation', {
          vendorId: adapter.id,
          format,
          conversation,
          ...extras,
        }),
      download: downloadFile,
      readPanelOpen,
      writePanelOpen,
      readConsent: async () => (await readConsent()) !== null,
      writeConsent,
      sleep,
      readFullListAt: () => readFullListAt(adapter.id),
      writeFullListAt: (at) => writeFullListAt(adapter.id, at),
      syncLock,
      reloadPage: () => location.reload(),
    });
    onDisconnected = () => store.getState().markDisconnected();
    // Notice it when the person comes back to the tab, not only when they next click something.
    const checkConnection = (): void => {
      if (document.visibilityState === 'visible' && extensionGone()) onDisconnected();
    };
    document.addEventListener('visibilitychange', checkConnection);
    window.addEventListener('focus', checkConnection);

    const ui = await createShadowRootUi<Root>(ctx, {
      name: 'stowlet-panel',
      position: 'inline',
      anchor: 'body',
      append: 'last',
      isolateEvents: true,
      onMount(container, _shadow, host) {
        syncTheme(host, adapter);
        const root = createRoot(container);
        root.render(
          <StoreProvider value={store}>
            <Panel
              vendorName={adapter.displayName}
              conversationUrl={conversationUrlFor}
              sites={PROD_HOSTS.map((pattern) => new URL(pattern.replace('*', '')).hostname)}
              privacyUrl={PRIVACY_URL}
            />
          </StoreProvider>,
        );
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();

    // Follow the page's theme. Sites switch it by changing attributes on <html> or <body>,
    // or simply by following the OS, and some fade the colours in, hence the second look.
    let themeTimer: ReturnType<typeof setTimeout> | undefined;
    const followTheme = (): void => {
      syncTheme(ui.shadowHost, adapter);
      clearTimeout(themeTimer);
      themeTimer = setTimeout(() => syncTheme(ui.shadowHost, adapter), 500);
    };
    const themeObserver = new MutationObserver(followTheme);
    themeObserver.observe(document.documentElement, { attributes: true });
    themeObserver.observe(document.body, { attributes: true });
    const osTheme = window.matchMedia(OS_DARK);
    osTheme.addEventListener('change', followTheme);
    // A safety net for a switch that changes no attribute: look again on return to the tab.
    document.addEventListener('visibilitychange', followTheme);
    ctx.onInvalidated(() => {
      themeObserver.disconnect();
      osTheme.removeEventListener('change', followTheme);
      document.removeEventListener('visibilitychange', followTheme);
      clearTimeout(themeTimer);
    });

    // Everything below is set up before `init()`, which only returns once the first sync is over,
    // and on a long history that is many minutes: a withdrawn agreement must stop it at once.

    // The background writes the license to storage when a key is saved or re-checked.
    // Another panel (another tab, or the other site) changed folders, tags, pins or notes.
    const onStorage = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
      if (area === 'sync' && 'license' in changes) void store.getState().reloadLicense();
      // Agreement given or withdrawn in another tab or in the popup.
      if (area === 'local' && CONSENT_KEY in changes) {
        const granted = parseConsent(changes[CONSENT_KEY]?.newValue) !== null;
        void store.getState().consentChanged(granted);
      }
      if (area === 'local' && changedByAnotherClient(changes[DATA_CHANGED_KEY], clientId)) {
        void store.getState().changedElsewhere();
      }
    };
    browser.storage.onChanged.addListener(onStorage);
    ctx.onInvalidated(() => {
      // Once the extension is gone, touching its storage API throws; the listener went with it.
      if (!extensionGone()) browser.storage.onChanged.removeListener(onStorage);
    });

    // Watching the address is reading the page too, so it only runs while the user agrees.
    let stopWatching: (() => void) | null = null;
    const followConsent = (): void => {
      const { status } = store.getState();
      const agreed = status !== 'booting' && status !== 'needs-consent';
      if (agreed && !stopWatching) {
        stopWatching = adapter.observeNavigation(() => store.getState().navigated());
      } else if (!agreed && stopWatching) {
        stopWatching();
        stopWatching = null;
      }
    };
    followConsent();
    const unsubscribe = store.subscribe(followConsent);
    ctx.onInvalidated(() => {
      unsubscribe();
      stopWatching?.();
    });

    await store.getState().init();
  },
});

const OS_DARK = '(prefers-color-scheme: dark)';
const SYNC_LOCK = 'stowlet-sync';
/** Longest single wait asked of the background worker. */
const WAIT_PIECE_MS = 20_000;
const PRIVACY_URL = 'https://stowlet.app/privacy';

/**
 * Gives the panel the page's theme: what the adapter can tell, else the OS setting. The
 * attribute is always set, so the stylesheet has one switch and never guesses by itself.
 */
function syncTheme(host: HTMLElement, adapter: VendorAdapter): void {
  const theme = adapter.getColorScheme() ?? (window.matchMedia(OS_DARK).matches ? 'dark' : 'light');
  if (host.getAttribute('data-theme') !== theme) host.setAttribute('data-theme', theme);
}
