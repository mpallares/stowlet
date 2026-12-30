import { visibleConversations } from '@/store/stowletStore';
import { useStowlet } from '@/store/context';
import { can } from '@/entitlements';
import { ConversationRow, type ConversationUrl } from './ConversationRow';

export function ConversationList({ conversationUrl }: { conversationUrl: ConversationUrl }) {
  const query = useStowlet((s) => s.query);
  const hits = useStowlet((s) => s.hits);
  const hiddenMatches = useStowlet((s) => s.hiddenMatches);
  const requirePro = useStowlet((s) => s.requirePro);
  const contentSearch = useStowlet((s) => can(s.license.tier, 'content-search'));
  const conversations = useStowlet((s) => s.conversations);
  const elsewhere = useStowlet((s) => s.elsewhere);
  const view = useStowlet((s) => s.view);
  const items = useStowlet((s) => s.items);
  const folders = useStowlet((s) => s.folders);
  const tags = useStowlet((s) => s.tags);
  const status = useStowlet((s) => s.status);

  if (query.trim() !== '') {
    const byKey = new Map(conversations.map((c) => [c.id, c]));
    const rows = hits
      .map((h) => ({ hit: h, meta: byKey.get(h.id) }))
      .filter((r) => r.meta !== undefined);
    return (
      <section aria-label="Search results" data-testid="search-results">
        <p className="px-2 py-1 text-[11px] text-(--g-fg-muted)">
          {contentSearch
            ? `${rows.length} result${rows.length === 1 ? '' : 's'}`
            : `${rows.length} title match${rows.length === 1 ? '' : 'es'}`}
        </p>
        {rows.length === 0 && hiddenMatches === 0 ? (
          <p className="px-2 py-4 text-center text-[13px] text-(--g-fg-muted)">No matches.</p>
        ) : (
          <ul>
            {rows.map(({ hit, meta }) =>
              meta ? (
                <ConversationRow
                  key={hit.id}
                  meta={meta}
                  conversationUrl={conversationUrl}
                  subtitle={
                    contentSearch && hit.matchedFields.includes('content')
                      ? `matches in messages · ${meta.preview}`
                      : meta.preview
                  }
                />
              ) : null,
            )}
          </ul>
        )}
        {hiddenMatches > 0 && (
          <button
            type="button"
            data-testid="pro-matches"
            onClick={() => requirePro('content-search')}
            className="mx-2 my-1 block w-[calc(100%-1rem)] rounded border border-dashed border-(--g-accent) px-2 py-1.5 text-left text-xs text-(--g-fg-muted) hover:bg-(--g-bg-hover)"
          >
            {hiddenMatches} more match{hiddenMatches === 1 ? '' : 'es'} inside your chats
            <span className="ml-1 rounded bg-(--g-accent) px-1 text-[11px] font-semibold text-white">
              Pro
            </span>
          </button>
        )}
      </section>
    );
  }

  const rows = visibleConversations({ view, conversations, elsewhere, items, folders });
  const title =
    view.kind === 'all'
      ? 'All chats'
      : view.kind === 'pinned'
        ? 'Pinned'
        : view.kind === 'unfiled'
          ? 'Unfiled'
          : view.kind === 'tag'
            ? (tags.find((t) => t.id === view.id)?.name ?? 'Tag')
            : (folders.find((f) => f.id === view.id)?.name ?? 'Folder');

  return (
    <section aria-label={title} data-testid="conversation-list">
      <p className="px-2 py-1 text-[11px] font-semibold tracking-wide text-(--g-fg-muted) uppercase">
        {title}
      </p>
      {rows.length === 0 ? (
        <p className="px-2 py-4 text-center text-[13px] text-(--g-fg-muted)">
          {status === 'syncing' ? 'Loading…' : 'Nothing here yet.'}
        </p>
      ) : (
        <ul>
          {rows.map((meta) => (
            <ConversationRow key={meta.id} meta={meta} conversationUrl={conversationUrl} />
          ))}
        </ul>
      )}
    </section>
  );
}
