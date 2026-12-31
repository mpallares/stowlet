import { useStowlet } from '@/store/context';
import type { AdapterStatus } from '@/store/stowletStore';
import type { ConversationUrl } from './ConversationRow';
import { ConsentScreen } from './ConsentScreen';
import { ConversationList } from './ConversationList';
import { FolderTree } from './FolderTree';
import { IconClose, IconDrawer, IconRefresh } from './icons';
import { SearchBox } from './SearchBox';
import { StatusBanner } from './StatusBanner';

/** States in which pressing Sync could do nothing. */
const NO_SYNC: ReadonlySet<AdapterStatus> = new Set([
  'syncing',
  'disabled',
  'disconnected',
  'needs-consent',
]);

interface Props {
  vendorName: string;
  /** Where a conversation opens on its own site; null when that site has no adapter. */
  conversationUrl: ConversationUrl;
  /** The sites Stowlet reads, named on the first-run screen. */
  sites: string[];
  privacyUrl: string;
}

export function Panel({ vendorName, conversationUrl, sites, privacyUrl }: Props) {
  const open = useStowlet((s) => s.panelOpen);
  const setPanelOpen = useStowlet((s) => s.setPanelOpen);
  const sync = useStowlet((s) => s.sync);
  const status = useStowlet((s) => s.status);

  if (!open) {
    return (
      <button
        type="button"
        data-testid="panel-toggle"
        data-stowlet-root
        aria-label="Open Stowlet"
        onClick={() => void setPanelOpen(true)}
        className="fixed top-1/2 right-0 z-[2147483000] flex -translate-y-1/2 items-center gap-1 rounded-l-md border border-r-0 border-(--g-border) bg-(--g-bg-elevated) px-2 py-3 text-[13px] text-(--g-fg) shadow-md"
      >
        <IconDrawer />
      </button>
    );
  }

  return (
    <aside
      data-testid="panel"
      data-stowlet-root
      aria-label="Stowlet"
      className="fixed top-0 right-0 z-[2147483000] flex h-screen w-(--g-panel-width) max-w-[90vw] flex-col border-l border-(--g-border) bg-(--g-bg) text-(--g-fg) shadow-xl"
    >
      <header className="flex items-center gap-2 border-b border-(--g-border) px-4 py-2.5">
        <IconDrawer />
        <h1 className="flex-1 text-[15px] font-semibold">Stowlet</h1>
        <span className="text-[11px] text-(--g-fg-muted)">{vendorName}</span>
        <button
          type="button"
          aria-label="Sync now"
          data-testid="sync-button"
          disabled={NO_SYNC.has(status)}
          onClick={() => void sync({ full: true })}
          className="rounded p-1 text-(--g-fg-muted) hover:bg-(--g-bg-hover) hover:text-(--g-fg) disabled:opacity-40"
        >
          <IconRefresh className={status === 'syncing' ? 'animate-spin' : ''} />
        </button>
        <button
          type="button"
          aria-label="Collapse Stowlet"
          data-testid="panel-collapse"
          onClick={() => void setPanelOpen(false)}
          className="rounded p-1 text-(--g-fg-muted) hover:bg-(--g-bg-hover) hover:text-(--g-fg)"
        >
          <IconClose />
        </button>
      </header>

      {status === 'needs-consent' ? (
        <>
          <div data-testid="status" data-status={status} hidden />
          <ConsentScreen sites={sites} privacyUrl={privacyUrl} />
        </>
      ) : (
        <>
          <div className="flex flex-col gap-2.5 px-4 py-3">
            <StatusBanner />
            <SearchBox />
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="max-h-[45%] overflow-y-auto border-b border-(--g-border) px-3 pb-3">
              <FolderTree />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
              <ConversationList conversationUrl={conversationUrl} />
            </div>
          </div>
        </>
      )}

      <footer className="border-t border-(--g-border) px-4 py-1.5 text-[11px] text-(--g-fg-muted)">
        Local-first. Your chats never leave this browser.
      </footer>
    </aside>
  );
}
