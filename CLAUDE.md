# CLAUDE.md

Guidance for AI assistants and humans working in this repo.

## What this is

Stowlet: a Manifest V3 Chrome extension that adds folders, full-text search and
export to AI chat apps (ChatGPT and Claude now, Gemini and Grok later).
Local-first. No chat content ever leaves the browser. No analytics, no
telemetry, no remotely hosted code.

## The one rule

**Adapters are the only place selectors and endpoints live.**
Every vendor URL pattern, API path, DOM selector and response parser belongs in
`extension/src/adapters/<vendor>/`, with the constants in that vendor's
`config.ts`. UI, store, db and search code must never know a vendor's URL or
DOM. If you need something from the page, add it to the `VendorAdapter`
contract in `shared/src/adapters/VendorAdapter.ts` and implement it per vendor.

## Stack (fixed)

- pnpm workspace: `extension/` (WXT + React 19 + TypeScript + Tailwind 4),
  `shared/` (types + adapter contract), `web/` (Next.js site: landing with Paddle checkout, license service under `/api`, privacy,
  terms, support; serves the remote config at `/config/v1/config.json`; external
  values live in `web/src/config.ts`).
- UI mounted with WXT `createShadowRootUi`; styles stay inside the shadow root.
- State: Zustand (vanilla store + `useStowlet` selector hook).
- Persistence: Dexie (IndexedDB) in the extension's own storage, opened only by the background
  worker. Search: MiniSearch serialised into Dexie.
- Settings only in `chrome.storage.sync` (license), small caches in `chrome.storage.local`.
- Tests: Vitest (unit, `fake-indexeddb`), Playwright (unpacked extension in Chromium).
- Host permissions: `https://chatgpt.com/*`, `https://claude.ai/*`. Never `<all_urls>`.

## Architecture

```
shared/src/adapters/VendorAdapter.ts   contract: id, matches, listConversations,
                                       getConversation, getSidebarMount, observeNavigation,
                                       getCurrentConversationId, conversationUrl, getColorScheme
extension/src/adapters/registry.ts     picks the adapter for the current URL
extension/src/adapters/common.ts       mechanics shared by adapters (JSON request, URL watcher, sidebar reader);
                                       never a selector or endpoint
extension/src/adapters/chatgpt/        config.ts (all constants), parse.ts (pure), ChatGPTAdapter.ts
extension/src/adapters/claude/         same layout; cookie auth, organisation lookup, message tree
extension/src/adapters/mock/           MockAdapter fed by test/fixtures/mock-conversations.json
extension/src/db/                      Dexie schema + small, pure-ish data access modules (background only)
extension/src/data/                    DataApi (api.ts), its Dexie + index implementation (local.ts),
                                       the messaging client and server (rpc.ts), change notices (changes.ts)
extension/src/lib/search/              SearchIndex (MiniSearch wrapper, background), indexer (sync loop, runs in the page)
extension/src/lib/export/              markdown/json formatting, filenames, download helper
extension/src/store/stowletStore.ts     Zustand store; all side effects go through it
extension/src/ui/                      React components, no vendor knowledge
extension/src/entrypoints/             background.ts, stowlet.content/ (panel), popup/
```

Data flow: content script resolves an adapter → store `init()` reads a snapshot from the
background → `sync()` runs `syncVendor` (`lib/search/indexer.ts`): it lists conversations page by
page through the adapter and hands each page to the data layer (`syncPage`), then asks which
conversations the saved index does not hold in their current version (`syncBegin`), fetches each
one and hands it over (`syncConversation`); the background indexes it and saves. A sync runs on
page load and on the Sync button. A navigation does not start one, except a single look for a
chat that is not known yet (a new chat).

Where data lives: the database and the search index are in the extension's own storage
(`chrome-extension://<id>`), never in the chat site's. A content script cannot open that
storage, so the panel reaches it only through `DataApi` over the `data:call` message. Never
import `@/db` or `SearchIndex` as a value from the content script or the UI (types and
`@/db/constants` are fine); the production content bundle must contain neither Dexie nor
MiniSearch. Everything that crosses a message must survive JSON (no `Infinity`, `undefined`
members, `Date`, `Map`). Reasons: `docs/technical-decisions.md`, section 9.1.

Messaging: typed request/response pairs in `shared/src/types/messages.ts`;
`lib/messaging.ts` wraps `runtime.sendMessage`. Background owns the database, the search
index, license state, remote-config cache and export jobs (formatting). The content script triggers
the actual file download with an anchor element, so no `downloads` permission.

## Conventions

- TypeScript strict. No `any`. No non-null assertions. Small modules.
- **Never put chat text (titles, messages, previews) in logs or error messages.**
  Use `lib/log.ts` with codes and counts only. Error messages shown in the UI
  describe the failure, never the content.
- Every adapter call returns `AdapterResult`, never throws. Unexpected payload
  shape → `needs-update`. 401/403 → `unauthenticated`. The panel shows a banner
  for these states and keeps working on already indexed data.
- `listConversations(cursor?)` returns one page: `{ items, next, partial? }`. An adapter makes
  one list request per call and never waits or retries; pacing, retrying and deciding when to
  stop belong to `lib/search/indexer.ts` and `lib/search/pace.ts`, which every loop over
  conversations must go through (indexing and folder export do). A DOM fallback is
  `partial: true`. The indexer deletes local records (metadata, folder membership, search index)
  only after a listing that reached the end of the vendor's list; never after a partial one or
  one that stopped early.
- HTTP 429 → `rate-limited`, 5xx → `server-error`, both with the site's `Retry-After` when
  sent. They mean "wait", never `needs-update`. There is no limit on the size of a history, and
  one tab per site syncs at a time (`syncLock`). The pauses of a sync are timed by the background
  worker (`data.wait`), because a hidden tab's own timers fire once a minute. Reasons and
  measurements: `docs/technical-decisions.md`, section 17.
- A conversation is marked as indexed (`indexedUpdatedAt`) only in the transaction that saves
  the index holding it (`commitIndex`). If the stored index is missing or unreadable, all
  markers are cleared. A marker must never claim more than the saved index contains.
- Only error messages the data layer raises itself cross from the background to the panel
  (`data/rpc.ts`); a database error's own message can quote stored values.
- A tab left open across an extension update cannot reach the new background worker. The
  panel detects it (`runtime.id` is gone) and enters the final `disconnected` state: one
  message with a Reload page button, no syncing, no per-action errors. Do not add the
  `scripting` permission to re-inject instead (`docs/technical-decisions.md`, section 9.4).
- **Nothing is read from a chat site before the user agrees.** The first-run screen
  (`ui/ConsentScreen.tsx`) is the only place agreement is given; it is stored by
  `lib/consent.ts` in `chrome.storage.local`. Until then the store stays in `needs-consent` and
  must not call the adapter's `listConversations`, `getConversation`, `getCurrentConversationId`
  or `observeNavigation`. Reading the page's theme and fetching the config file are allowed
  before it. If a change makes Stowlet read something the screen does not describe, update the
  screen and the privacy policy together and raise `CONSENT_VERSION` so people are asked again
  (`docs/technical-decisions.md`, section 16).
- Conversation keys are `${vendorId}:${conversationId}` everywhere in storage.
- Plan rules live only in `extension/src/entitlements.ts` (`can()`, `limits()`). Every
  gated feature calls it; the store's `requirePro()` shows the upgrade banner. Free:
  5 folders (no sub-folders), title search plus 5 results from inside chats, single-chat
  Markdown export. Pro:
  unlimited folders + sub-folders, full-text content search, tags/notes, bulk export
  (Markdown + JSON). Content is indexed for everyone. A search returns at most
  `SEARCH_LIMIT` (50) results for any plan; Free sees every title match among them, the first
  5 found only inside messages (`limits().contentResults`), and a count of the rest.
- Folders and tags are shared between sites. A folder or tag view lists what it holds from every
  site: this site's chats first, then the others (`elsewhere` in the snapshot) with the site's
  name, opening on that site in a new tab. All chats, Pinned, Unfiled and search stay this
  site's. A chat from another site can be moved, tagged and noted from here, but not pinned or
  exported, which need that site's page. The link comes from `conversationUrlFor` in the
  adapter registry, never from a URL written in the UI.
- A conversation lives in at most one folder (move semantics). Tags are many-to-many
  through `conversations_meta.tagIds`; the note is `conversations_meta.note` (personal
  text, never logged). Both survive re-sync and are written into exports.
- Folder export runs in the content script: it fetches each chat through the adapter,
  has the background format it, and bundles the files with the dependency-free zip
  writer in `lib/export/zip.ts` (stored entries, sub-folders become directories).
- `data-testid` attributes on interactive elements; e2e tests rely on them.
- Prettier formats everything; ESLint flat config at the root.
- Commit messages: imperative mood, short subject.

## Decisions made in Phase 1

- Theme detection goes through `VendorAdapter.getColorScheme()` so the content
  script never reads a vendor's `html` class or attribute itself. An adapter answers with what
  the site says and, failing that, with `pageColorScheme()`, which judges the page's painted
  background. The content script always sets `data-theme` on the panel's host; the stylesheet
  has that one switch, and Tailwind's `dark:` is bound to it, not to the OS.
- Panel is a fixed overlay on the right edge mounted on `body`, not injected into
  ChatGPT's sidebar DOM (which changes often). `getSidebarMount()` stays in the
  contract for a future "docked" mode.
- Free tier: 5 folders total (sub-folders count). The cap is enforced in
  `db/folders.ts` (`FolderLimitError`); the store flips `limitHit` and the UI
  shows an upgrade state. No payment flow.
- Search results store only title and vendor in MiniSearch (`storeFields`); the
  preview shown in results comes from `conversations_meta.preview`.
- SPA navigation on chatgpt.com is detected by polling `location.href` every
  500 ms plus `popstate` (content scripts cannot hook `history.pushState`).
- Remote config is fetched from the background worker with a 5 s timeout and a
  6 h cache; the static host must send CORS headers so no extra host permission
  is needed. Config is data only, never code.
- The e2e build (`STOWLET_E2E=1`) adds a localhost match and the MockAdapter;
  the production manifest never contains it (asserted in CI).
- WXT `experimental.escapeUnicode` is on: Chrome otherwise refuses the built
  content script with "isn't UTF-8 encoded" and silently skips the extension.
- TypeScript is pinned to 5.9 because typescript-eslint does not support 7.x yet.
- Playwright uses `channel: 'chromium'` (Chrome for Testing); branded Chrome
  removed `--load-extension`.

## Payments (web only)

- Paddle is the merchant of record. The landing page's pricing section (`web/src/components/Pricing.tsx`)
  shows Paddle's localized totals (`PricePreview`, `formattedTotals` used verbatim, no price math)
  and opens an overlay checkout that redirects to `/welcome`.
- `NEXT_PUBLIC_PADDLE_ENV` and `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` are required (`web/.env.example`).
  `web/src/lib/paddle.ts` throws at build time when they are missing or mismatched; there is no
  default environment. Price IDs per environment live in `web/src/config.ts`.
- Secrets (`PADDLE_API_KEY`, `PADDLE_NOTIFICATION_WEBHOOK_SECRET`, `DATABASE_URL`,
  `RESEND_API_KEY`) are server-only env vars read through `web/src/server/env.ts`. Never give one
  a `NEXT_PUBLIC_` name or import `web/src/server/` from a client component.
- License service (`web/src/server/billing/`, routes in `web/src/app/api/`): the webhook verifies
  the signature on the raw body, then mirrors Paddle state into Postgres.
  Every write is an upsert keyed on the Paddle ID and guarded by `event_at`, because deliveries
  repeat and arrive out of order. Only a fully processed event answers 2xx.
- Database access goes through Drizzle (`web/src/server/db/`). Tables are defined in
  `db/schema.ts`; a schema change means editing that file, running `pnpm db:generate`, committing
  the new file under `web/drizzle/`, and running `pnpm db:migrate` before the code that needs it
  deploys. Never edit an applied migration. `0000` was hand-edited to be a no-op on the database
  that predates migrations; later ones stay exactly as generated.
- Queries live in `server/billing/store.ts` and take a `Db`, so tests run them on an in-process
  PGlite built from the real migration files. Timestamps are strings end to end to keep Paddle's
  microsecond precision for the `event_at` guards.
- Access rules live only in `server/billing/access.ts`: active, trialing and past_due grant Pro;
  paused and canceled do not; a scheduled change never revokes; a lifetime purchase grants Pro.
  An approved full refund or chargeback (`adjustment` events) sets `transactions.refunded_at`,
  which takes back what that payment bought, and cancels the subscription in Paddle when it was
  its latest payment (the API key needs `subscription.write`); `licenses.revoked_at` is only
  ever set by hand.
- One license key per Paddle customer. The key is the customer's only credential (no accounts):
  it unlocks the extension and opens the Paddle billing portal from `/account`.
- Server logs carry codes and Paddle IDs only. Never an email address or a license key.
- Rows in `customers`, `subscriptions`, `transactions`, `licenses`, the Paddle products and
  prices, and the webhook notification destination are live state. Never delete them to tidy up.
- Paddle.js is the site's only third-party script and loads on the home page only; the privacy
  page says so. Keep the two in sync.

## License in the extension

- `lib/license.ts` owns it: the background sends the key (and nothing else) to
  `LICENSE_VALIDATE_URL`, stores `{ tier, key, checkedAt, check }` in `chrome.storage.sync` and
  re-checks a stored key once it is a day old. The key is never logged.
- Only a well-formed answer changes the tier. Offline, a timeout or a 5xx is `unreachable` and
  keeps the last confirmed tier; a new key that could not be checked grants nothing.
- `license:get` answers from storage immediately and re-checks afterwards. Open panels follow
  through `storage.onChanged` → the store's `reloadLicense()`, so no reload is needed.
- The e2e build never calls the site: bundled remote config, no license re-check.

## Adapter fixtures

The endpoint shapes in `adapters/chatgpt/config.ts` and `adapters/claude/config.ts`
were confirmed against live responses captured on 2026-10-16.
Capture real responses with `extension/scripts/capture-chatgpt-fixtures.js` and
`extension/scripts/capture-claude-fixtures.js` (see the README in each
`test/fixtures/<vendor>/` directory). The fixture-driven tests
`test/unit/chatgptFixtures.test.ts` and `test/unit/claudeFixtures.test.ts` run
automatically when fixtures exist.

Claude specifics: auth is cookie-based (no bearer token); conversations hang off
an organisation, chosen from the `lastActiveOrg` cookie when readable, else the
first chat-capable one; the conversation payload is a message tree walked from
`current_leaf_message_uuid`.

## Rules

1. No new permissions, network requests, analytics or dependencies without asking Maria first.
2. No change to how user data is stored without a Dexie migration and a test that upgrades an
   existing database.
3. Chat content never leaves the browser. Nothing else leaves it except what the privacy policy
   states. If a change would alter that, stop and tell her.
4. Store and site copy contain no invented users, reviews, numbers or claims, and never present
   a feature or site that does not work yet as available.
5. Before calling a step or item done, run `pnpm lint`, `pnpm typecheck`, `pnpm test` and
   `pnpm test:e2e`, and build the production zip.
6. Do not push, deploy, publish, submit or run migrations against the live database. She does
   that.
7. If something asked for later conflicts with these rules or with a store policy, stop and say
   so before doing it.

Work one step or item per session, starting with a short plan naming the files to touch. The
launch plan and the reasons behind technical choices are in `docs/launch-audit.md` and
`docs/technical-decisions.md`; record new decisions and their reasons in the latter.

## Commands

```sh
pnpm lint        pnpm typecheck     pnpm test      pnpm test:e2e     pnpm build
pnpm --filter @stowlet/extension dev        # WXT dev server
pnpm --filter @stowlet/extension build:e2e  # bundle with the localhost match
pnpm demo:record                            # scripted landing-page demo video (see README)
pnpm demo:stills                            # feature stills for the landing page from the mock page
pnpm --filter @stowlet/extension measure:index  # search index size and timings on a made-up history
```

## Phase 2 TODOs (not built yet)

- [ ] Gemini adapter.
- [ ] Grok adapter.
- [ ] Client-side-encrypted sync of folders, pins and tags (never chat content unless opted in).
- [ ] Docked panel mode using `getSidebarMount()`.
