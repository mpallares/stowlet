import { useStowlet } from '@/store/context';
import type { SyncProgress } from '@/lib/search/indexer';
import type { AdapterStatus } from '@/store/stowletStore';
import { PRICING_URL, UPGRADE_COPY } from '@/entitlements';

const TEXT: Partial<Record<AdapterStatus, string>> = {
  'needs-update':
    'Stowlet needs an update for this site. Folders and search still work on what is already indexed.',
  unauthenticated: 'Log in to the chat app so Stowlet can read your conversations.',
  network:
    'The site could not be reached while syncing. Stowlet will try again the next time you open this page.',
  'rate-limited':
    'The site is limiting how fast Stowlet can read your chats, so indexing has paused. It continues the next time you open this page, or press Sync in a few minutes.',
  disabled: 'This site is temporarily disabled by the Stowlet team.',
  disconnected: 'Stowlet was updated. Reload this page to keep using it.',
};

const count = (n: number): string => n.toLocaleString('en-US');

/** What a running sync is doing, in the whole history's numbers. Nothing when there is nothing to read. */
function progressText(progress: SyncProgress): string | null {
  if (progress.phase === 'listing') return `Finding your chats… ${count(progress.found)} so far`;
  if (progress.done >= progress.total) return null;
  return `Indexing ${count(progress.done)} of ${count(progress.total)} chats. You can keep using the site.`;
}

export function StatusBanner() {
  const status = useStowlet((s) => s.status);
  const notice = useStowlet((s) => s.notice);
  const progress = useStowlet((s) => s.progress);
  const waiting = useStowlet((s) => s.waiting);
  const unread = useStowlet((s) => s.unread);
  const syncElsewhere = useStowlet((s) => s.syncElsewhere);
  const exportProgress = useStowlet((s) => s.exportProgress);
  const upgrade = useStowlet((s) => s.upgrade);
  const dismissUpgrade = useStowlet((s) => s.dismissUpgrade);
  const lastError = useStowlet((s) => s.lastError);
  const dismissError = useStowlet((s) => s.dismissError);
  const reloadPage = useStowlet((s) => s.reloadPage);

  const text = TEXT[status];
  return (
    <div className="flex flex-col gap-1" data-testid="status" data-status={status}>
      {notice && <p className="rounded bg-(--g-bg-hover) px-2 py-1 text-xs">{notice}</p>}
      {text && (
        <div
          className="rounded bg-amber-500/15 px-2 py-1 text-xs text-amber-700 dark:text-amber-300"
          role="status"
        >
          {text}
          {status === 'disconnected' && (
            <button
              type="button"
              data-testid="reload-page"
              onClick={reloadPage}
              className="mt-1.5 block rounded-md bg-(--g-accent) px-2 py-1 font-semibold text-white hover:opacity-90"
            >
              Reload page
            </button>
          )}
        </div>
      )}
      {status === 'syncing' && progress && (
        <p
          className="px-2 text-[11px] text-(--g-fg-muted)"
          role="status"
          data-testid="sync-progress"
        >
          {waiting
            ? 'The site asked Stowlet to slow down. Waiting a moment…'
            : progressText(progress)}
        </p>
      )}
      {status !== 'syncing' && syncElsewhere && (
        <p
          className="px-2 text-[11px] text-(--g-fg-muted)"
          role="status"
          data-testid="sync-elsewhere"
        >
          Another tab is indexing this site. This panel updates when it is done.
        </p>
      )}
      {status === 'ready' && unread > 0 && (
        <p className="px-2 text-[11px] text-(--g-fg-muted)" role="status" data-testid="unread">
          {unread === 1 ? '1 chat' : `${count(unread)} chats`} could not be read and cannot be
          searched by content yet. Stowlet tries again at the next sync.
        </p>
      )}
      {exportProgress && (
        <p
          className="px-2 text-[11px] text-(--g-fg-muted)"
          role="status"
          data-testid="export-progress"
        >
          Exporting {exportProgress.done}/{exportProgress.total}…
        </p>
      )}
      {upgrade && (
        <div
          className="rounded-lg border border-(--g-accent) bg-(--g-accent-soft) px-3 py-2.5 text-xs"
          role="alert"
          data-testid="upgrade-state"
          data-reason={upgrade}
        >
          <p className="font-semibold">{UPGRADE_COPY[upgrade].title}</p>
          <p className="mt-0.5 text-(--g-fg-muted)">{UPGRADE_COPY[upgrade].body}</p>
          <div className="mt-2 flex items-center gap-2">
            <a
              href={PRICING_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md bg-(--g-accent) px-2 py-1 font-semibold text-white hover:opacity-90"
            >
              See plans
            </a>
            <button
              type="button"
              onClick={dismissUpgrade}
              className="rounded-md px-2 py-1 text-(--g-fg-muted) hover:bg-(--g-bg-hover)"
            >
              Not now
            </button>
          </div>
        </div>
      )}
      {lastError && (
        <p
          className="flex items-start gap-2 rounded bg-red-500/10 px-2 py-1 text-xs text-red-600"
          role="alert"
        >
          <span className="flex-1">{lastError}</span>
          <button type="button" onClick={dismissError} aria-label="Dismiss">
            ×
          </button>
        </p>
      )}
    </div>
  );
}
