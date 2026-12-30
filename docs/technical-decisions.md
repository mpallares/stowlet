# Stowlet technical decisions

What was chosen, and why. Written 2026-12-26 against commit `ee637b9`.

Each reason is marked with where it comes from:

- **Recorded**: the reason is written down in `CLAUDE.md`, `README.md` or a code comment.
- **Inferred**: nobody wrote the reason down. What follows is my reading of the code, and you
  should correct it where your actual reason was different.
- **Claude**: a library Claude recommended when the project was set up. The reasoning is in
  section 10.
- **Maria**: your decision, with the reason you gave.

The launch audit (`docs/launch-audit.md`) put three decisions under review. Section 9 records what
became of each, and section 11 the decisions made before step 2.

## 1. Product shape

| Decision                                                                           | Why                                                                                                                                                                                                  | Source   |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| A browser extension, not a web app or desktop app                                  | The chats can only be read with the user's own signed-in session on the chat site. An extension is the only thing that can do that without the user handing over credentials or exporting files.     | Inferred |
| Local-first: chat content never leaves the browser                                 | It is the product's main promise and the main reason to trust an extension that reads private conversations. It also means there is no server holding chat data to secure, pay for or be liable for. | Recorded |
| No analytics, telemetry, crash reporting or remotely hosted code                   | Same promise. It also keeps the store's data-use declarations short and true.                                                                                                                        | Recorded |
| No user accounts. The licence key is the only credential.                          | Nothing to sign up for, no passwords to store, and the site holds the least personal data possible: one key and one email per buyer.                                                                 | Recorded |
| Manifest V3                                                                        | Required for new Chrome Web Store items.                                                                                                                                                             | Inferred |
| Permissions: `storage` plus `https://chatgpt.com/*` and `https://claude.ai/*` only | The narrowest set that works. Never `<all_urls>`. CI fails the build if any other host appears in the manifest.                                                                                      | Recorded |
| Exports download through an anchor element in the page                             | Avoids the `downloads` permission.                                                                                                                                                                   | Recorded |

## 2. Code layout and tooling

| Decision                                                                 | Why                                                                                                                                                                | Source   |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| pnpm workspace with `extension/`, `shared/`, `web/`                      | The extension and the site share types (licence state, remote config, the URLs between them), so one repo keeps both sides of each contract in step.               | Inferred |
| WXT as the extension framework                                           | Generates the manifest from the entrypoints, builds on Vite, provides `createShadowRootUi`, and can build for Edge from the same code. See section 10.             | Claude   |
| React 19, TypeScript strict, Tailwind 4                                  | Typed UI with small components. Strict mode, no `any` and no non-null assertions, because the adapters parse untrusted data from sites that change without notice. | Inferred |
| Panel UI inside a shadow root                                            | The chat site's CSS cannot restyle the panel and the panel's CSS cannot leak into the site.                                                                        | Recorded |
| Zustand, as a vanilla store plus a selector hook                         | One store owns all side effects, so components stay simple and the store can be tested without rendering anything.                                                 | Recorded |
| TypeScript pinned to 5.9                                                 | typescript-eslint does not support 7.x yet.                                                                                                                        | Recorded |
| WXT `experimental.escapeUnicode` on                                      | Without it Chrome rejects the built content script as "isn't UTF-8 encoded" and silently skips the extension.                                                      | Recorded |
| Prettier for everything, ESLint flat config at the root                  | One formatter, no style debates.                                                                                                                                   | Recorded |
| Vitest with `fake-indexeddb`; Playwright with the unpacked extension     | Unit tests cover the data layer and parsers without a browser. End-to-end tests need a real Chromium because extensions cannot be simulated.                       | Recorded |
| Playwright uses `channel: 'chromium'`                                    | Branded Chrome removed `--load-extension`.                                                                                                                         | Recorded |
| A separate e2e build (`STOWLET_E2E=1`) with a localhost match and a mock | Tests must not depend on live chat sites or on stowlet.app. The production manifest never contains the localhost match; CI asserts it.                             | Recorded |

## 3. Talking to the chat sites

| Decision                                                                                   | Why                                                                                                                                                                                        | Source   |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| **Adapters are the only place selectors and endpoints live**                               | ChatGPT and Claude change without warning. When one does, exactly one folder needs fixing, and adding Gemini or Grok means writing one new adapter without touching UI, store or database. | Recorded |
| Read the sites' own web endpoints rather than scraping the page                            | The endpoints return every chat with full text and dates. The page shows only what is scrolled into view, and its markup changes more often.                                               | Inferred |
| The sidebar of the page is a read-only fallback for the chat list                          | If an endpoint changes, the panel still shows something instead of going blank.                                                                                                            | Recorded |
| Requests are made from the content script, same-origin, with the user's cookies            | The browser attaches the session by itself, so Stowlet never stores a credential. No extra permission is needed.                                                                           | Inferred |
| ChatGPT: read the access token from the session endpoint, keep it in memory for 10 minutes | ChatGPT's endpoints require a bearer token as well as cookies. Keeping it only in memory means it is never written to disk.                                                                | Inferred |
| Claude: pick the organisation from the `lastActiveOrg` cookie, else the first chat-capable | Claude's chats belong to an organisation. The cookie says which one the user is looking at.                                                                                                | Recorded |
| Every adapter call returns a result object and never throws                                | A site change must degrade to a banner, not crash the panel. Unexpected shape becomes `needs-update`; 401 and 403 become `unauthenticated`.                                                | Recorded |
| Parsers are pure functions that take `unknown` and return `null` on a surprise             | They can be tested against captured responses with no browser, and they cannot be fooled into trusting a changed payload.                                                                  | Recorded |
| Real captures are git-ignored fixtures                                                     | They contain real chats. The parser tests run when the files are present.                                                                                                                  | Recorded |
| `listConversations()` returns `{ items, complete }`; only a complete list may delete       | Deleting local records because a partial list did not mention a chat would destroy the user's filing.                                                                                      | Recorded |
| Navigation is detected by polling the URL every 500 ms, plus `popstate`                    | A content script cannot hook the page's `history.pushState`.                                                                                                                               | Recorded |
| Theme comes through `getColorScheme()` on the adapter                                      | How each site marks dark mode is vendor knowledge, so it belongs in the adapter.                                                                                                           | Recorded |
| The panel is a fixed overlay on the right edge, not injected into the site's sidebar       | The sidebar markup changes often. `getSidebarMount()` stays in the contract for a later docked mode.                                                                                       | Recorded |
| **Under review.** Indexing: 2 requests at a time, 200 chats per run, 1,000 listed, no wait | The 200 cap is commented "to stay polite". There is no back-off, no handling of 429, and histories over 1,000 chats are cut off silently. See audit answer 5.                              | Recorded |

## 4. Storage and search in the extension

| Decision                                                                                                                                       | Why                                                                                                                                                                      | Source   |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| Dexie over raw IndexedDB                                                                                                                       | Versioned schema upgrades, transactions and the compound and multi-entry indexes the schema uses, and it runs in a background worker. See section 10.                    | Claude   |
| Conversation keys are `${vendorId}:${conversationId}` everywhere                                                                               | One key format works across sites and can never collide between them.                                                                                                    | Recorded |
| A chat lives in at most one folder                                                                                                             | Folders behave like a filing cabinet: moving is unambiguous. Tags cover the "belongs to several things" case.                                                            | Recorded |
| Tags and the note are fields on the chat's metadata row                                                                                        | They survive re-sync because sync merges into the existing row instead of replacing it.                                                                                  | Recorded |
| MiniSearch for search, serialised into one Dexie row                                                                                           | Small, no dependencies, prefix and fuzzy matching, and documents can be added and removed one at a time. Its fit for very large histories is unmeasured. See section 10. | Claude   |
| The index stores only title and vendor; message text is indexed but not stored                                                                 | Keeps the stored index smaller and avoids a second readable copy of every chat. The cost: a result cannot show the matching sentence.                                    | Recorded |
| Only chats whose `updatedAt` moved are fetched again                                                                                           | Keeps requests to the chat sites low after the first index.                                                                                                              | Recorded |
| Content is indexed for everyone; the free plan only hides content matches                                                                      | Upgrading is instant, and the "N more matches inside your chats" line shows a free user what Pro would find.                                                             | Recorded |
| Licence in `chrome.storage.sync`; small caches in `chrome.storage.local`                                                                       | The key follows the user's Chrome profile to their other computers. Caches are per-machine.                                                                              | Recorded |
| The database and the search index live in the extension's own storage; only the background worker opens them                                   | Decided 2026-12-26, replacing the original layout where the content script opened the database inside each chat site's storage. See section 9.1.                         | Maria    |
| A chat is marked as indexed in the same transaction that saves the index holding it; the index is saved every 25 chats and at the end of a run | An interrupted run can then only leave chats to fetch again, never chats that are silently missing from search. See section 9.2.                                         | Claude   |

## 5. Background worker and messaging

| Decision                                                                   | Why                                                                                                                                                     | Source   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Typed request and response pairs in `shared/src/types/messages.ts`         | The content script, popup and background cannot drift apart without a type error.                                                                       | Recorded |
| The background owns licence state, the remote-config cache and export jobs | These are the things shared by every tab and the popup. Requests to stowlet.app from here need no host permission, because the site sends CORS headers. | Recorded |
| Folder export runs in the content script with a hand-written zip writer    | It needs the adapter to fetch each chat. The zip writer stores entries uncompressed, which is enough for text and avoids a dependency.                  | Recorded |
| Logs carry codes and counts only, never chat text, titles or keys          | A log line pasted into a support email must not leak a conversation.                                                                                    | Recorded |

## 6. Remote config

| Decision                                                     | Why                                                                                                                                             | Source   |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| A static JSON file on stowlet.app with per-site on/off flags | If a chat site changes in a way that makes Stowlet misbehave, the site can be switched off within hours instead of waiting for a store review.  | Inferred |
| Data only, never code; validated field by field              | Remote code is not allowed in the store, and a validated whitelist means a compromised file can do no more than switch a site off or show text. | Recorded |
| 5-second timeout, 6-hour cache, bundled default when offline | The panel must never wait on, or depend on, stowlet.app being up.                                                                               | Recorded |
| The notice is plain text, cut to 500 characters              | A way to tell users about an outage without shipping an update, with no way to inject markup.                                                   | Recorded |

## 7. Plans and licensing

| Decision                                                                                  | Why                                                                                                                                             | Source   |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Plan rules live only in `entitlements.ts` (`can()`, `limits()`)                           | Changing what Free includes is one edit, and no component can disagree with another about a limit.                                              | Recorded |
| The folder cap is also enforced in the data layer (`FolderLimitError`)                    | The limit holds even if a UI path forgets to check.                                                                                             | Recorded |
| The extension sends the key and nothing else to the licence service                       | The licence check is the only personal data that leaves the browser, so it is kept to the minimum that can work.                                | Recorded |
| Re-check a stored key once it is a day old                                                | An ended or refunded subscription stops unlocking Pro within about a day.                                                                       | Recorded |
| Offline, a timeout or a 5xx keeps the last confirmed plan; a new unchecked key gives none | A paying user must not lose Pro because the site was down, and an unverified key must not grant it.                                             | Recorded |
| `license:get` answers from storage at once and re-checks afterwards                       | The panel never waits on the network. Open panels pick up the result through `storage.onChanged`.                                               | Recorded |
| Plans are enforced in the extension, not on a server                                      | There is no server in the product path. A determined user could bypass this; the trade is accepted in exchange for keeping all chat data local. | Inferred |

## 8. Website, payments and the licence service

| Decision                                                                                | Why                                                                                                                                                                                       | Source   |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Next.js: pages prerendered, `/api` routes on the server                                 | The marketing pages are static and fast; only the webhook, licence check, key claim and portal need a server.                                                                             | Recorded |
| Every external value is a constant in `web/src/config.ts`                               | Prices, URLs and names change in one place.                                                                                                                                               | Recorded |
| Paddle as merchant of record                                                            | Chosen over Stripe because the seller will be established outside the EU. As merchant of record Paddle is the legal seller, so it also handles sales tax and VAT, invoices and card data. | Maria    |
| Prices shown are Paddle's own localized totals, used verbatim                           | No price arithmetic on the site, so the page can never show a different amount from the checkout.                                                                                         | Recorded |
| The build fails without a Paddle environment and matching token; there is no default    | A deployment can never talk to the wrong Paddle account by accident.                                                                                                                      | Recorded |
| Secrets are read only through `web/src/server/env.ts`, never named `NEXT_PUBLIC_`       | A secret can never be bundled into the browser.                                                                                                                                           | Recorded |
| The webhook verifies the signature on the raw body                                      | Re-serialised JSON would not match Paddle's signature.                                                                                                                                    | Recorded |
| Every write is an upsert keyed on the Paddle ID and guarded by `event_at`               | Paddle delivers events more than once and out of order. This makes every handler safe to repeat and stops an old event overwriting a newer one.                                           | Recorded |
| Only a fully processed event answers 2xx                                                | Anything else makes Paddle redeliver, which is the retry mechanism.                                                                                                                       | Recorded |
| Postgres mirrors Paddle; the licence check reads only the mirror                        | The check is fast and keeps working when Paddle's API is slow or down.                                                                                                                    | Recorded |
| Postgres on Neon, accessed through Drizzle, schema changes as committed migrations      | Typed queries, and the schema history is in the repo. Applied migrations are never edited.                                                                                                | Recorded |
| Queries take a `Db`; tests run them on in-process PGlite built from the real migrations | The tests exercise the real SQL and the real schema with no database server.                                                                                                              | Recorded |
| Timestamps are strings end to end                                                       | Keeps Paddle's microsecond precision, which the `event_at` ordering depends on.                                                                                                           | Recorded |
| Access rules live only in `server/billing/access.ts`                                    | One place decides who gets Pro: active, trialing and past due do; paused and cancelled do not; a scheduled change never revokes; lifetime does.                                           | Recorded |
| An approved full refund or chargeback takes back what that payment bought               | A refunded purchase must stop unlocking Pro, and the subscription is cancelled so it does not bill again.                                                                                 | Recorded |
| One licence key per Paddle customer; it also opens the billing portal                   | No accounts. The same key the customer already has is enough to manage or cancel.                                                                                                         | Recorded |
| The key is 125 random bits in Crockford base32                                          | Unguessable, and the alphabet has no letters that are confused when typed.                                                                                                                | Recorded |
| The welcome page can show the key only for a short time after the purchase              | An old transaction ID must not be a permanent way to read someone's key.                                                                                                                  | Recorded |
| Server logs carry codes and Paddle IDs, never an email or a key                         | Logs are kept by the host and should hold nothing personal.                                                                                                                               | Recorded |
| Paddle.js is the only third-party script and loads on the home page only                | The privacy page can say exactly that. The two are kept in step.                                                                                                                          | Recorded |
| The site is always dark, loads no fonts, sets no cookies                                | The demo video and stills are dark, so one palette is enough. No fonts and no cookies means nothing to disclose or consent to.                                                            | Recorded |
| The demo video and stills are produced by scripts                                       | Every run is identical, and the stills use sample chats from the mock page, never real ones.                                                                                              | Recorded |

## 9. Decisions that were under review

### 9.1 Where the database lives (decided 2026-12-26: the extension's own storage)

**How it was.** `createStowletStore` ran inside the content script and called Dexie directly. A
content script shares the storage of the page it is injected into, so the `stowlet` database was
created inside chatgpt.com's IndexedDB and, separately, inside claude.ai's. The extension's own
storage held no database at all. No commit or note recorded this as a choice; it followed from
where the store was first wired up (2026-10-08).

**What "the extension's own storage" means.** Every extension has its own origin,
`chrome-extension://<id>`, with its own IndexedDB. Only the extension's own contexts can open it:
the background worker and the popup. A content script cannot.

**Why it was moved.**

|                                            | In the chat sites' storage (before)                 | In the extension's storage (now)     |
| ------------------------------------------ | --------------------------------------------------- | ------------------------------------ |
| Uninstalling Stowlet                       | Data stayed behind on both sites                    | Chrome deletes it                    |
| User clears a chat site's cookies and data | That site's folders, notes and index were deleted   | Nothing is lost                      |
| Who can open the database                  | The chat site's own scripts, and Stowlet            | Only Stowlet                         |
| Folders and tags across ChatGPT and Claude | Two separate sets                                   | One set                              |
| Two tabs open                              | Each saved its own copy of the index; the later won | One owner, so nothing is overwritten |
| The popup can read the data                | No                                                  | Yes                                  |
| What the privacy policy and site say       | Wrong in three places                               | True as written                      |
| Reads and writes                           | Direct                                              | One message hop to the background    |

It was done before the first release on purpose: nobody had Stowlet installed, so no data had to
be migrated. After launch the same move would need a migration run separately on each chat site.
Backup, clips, saved prompts and "use a past chat in a new one" all need one database both sites
see.

**How it is built.**

- `extension/src/data/api.ts` defines `DataApi`, the data layer as the panel sees it.
- `data/local.ts` implements it with Dexie and the MiniSearch index. One instance lives in the
  background worker. The `db/` modules are unchanged apart from two additions.
- `data/rpc.ts` carries calls over one message type, `data:call`. The interface is typed once and
  both ends are checked against it, instead of one message type per method.
- The adapter and the sync loop stay in the page, because only there can requests reach the chat
  site with the user's session. The loop hands each fetched chat to the data layer.
- Chrome stops an idle background worker, which drops the in-memory index. It is reloaded from the
  database when a search or sync next needs it.
- After a change to folders, tags, pins or notes the background writes a small marker (a timestamp
  and which panel caused it, no user data) to `chrome.storage.local`. Other open panels already
  listen for storage changes and re-read. This needed no new permission.
- Only error messages the data layer raises itself cross from background to page. A database
  error's own message can quote stored values, so it is replaced with a generic one.
- Values that cross must survive JSON. The Pro folder limit was `Infinity`, which JSON turns into
  `null`; "no limit" is now `null` explicitly.

**Alternatives not chosen.** An offscreen document needs a new permission and is not meant as a
long-lived data host. An extension page in an iframe inside the chat site would avoid waking the
worker, but how Chrome's storage partitioning treats it was not verified.

**Known cost, not yet measured.** Reloading a large index each time the worker wakes. The
measurement is planned for the indexing session (section 11, item 3).

### 9.2 When the index is saved (fixed with the move)

Before, each chat was marked as indexed when it was fetched, but the index was written once at the
end of the run. Closing the tab mid-run left chats marked as indexed that were in no saved index,
and they were never fetched again.

Now `commitIndex` (`db/searchIndex.ts`) writes the index and the markers of the chats it holds in
one transaction, every 25 chats and at the end of a run. If the stored index is missing or
unreadable, every marker is cleared so the next sync fetches everything again. The rule is that a
marker may never claim more than the saved index contains.

### 9.3 Indexing pace (still open)

No waiting, no back-off and a silent 1,000-chat ceiling. Planned for the indexing session: one
request at a time with a short pause, back-off on 429 and 5xx, no ceiling, progress over the whole
history, and a sync on page load and on the Sync button instead of on every navigation.

### 9.4 Open tabs after an extension update (decided 2026-12-29: a reload prompt)

**The problem.** When Chrome updates an extension, tabs that are already open keep running the
old content script, and Chrome does not inject the new one until the page is reloaded. The old
script can no longer send messages to the background worker. Before the database move such a tab
could still read and write folders, because the database was in the page. After the move it can
do nothing. Chrome installs updates by itself while tabs are open, so every release would leave
some people with a panel that fails on each click.

**What was chosen.** The panel gets a final state, `disconnected`. It shows one message, "Stowlet
was updated. Reload this page to keep using it.", with a Reload page button. Syncing stops, the
Sync button is disabled, and actions that fail in this state stay quiet so the banner is the only
message. The folders and chats already on screen stay readable.

**How it is detected.** Chrome clears `runtime.id` in a content script whose extension was
replaced. The panel checks it in two places: when a call to the background fails, and when the
person returns to the tab (`visibilitychange` and `focus`), so the message is there before they
click anything. There is no timer. A failed call while `runtime.id` is still set is treated as
temporary and shown as an ordinary error.

**The alternative, not chosen.** The background could inject the new content script into open tabs
after an update, which the user would not notice at all. It needs the `scripting` permission.
That is a new permission, with its own justification in the store listing, for a problem that one
click solves. Rule 1 says no new permission without asking, and Maria chose the reload prompt.

**How it was verified.** An end-to-end test reloads the extension under an open tab and checks the
state, the message, the disabled Sync button, the silence of later actions and that the button
reloads the page. One step is not covered: the panel coming back after that reload. The test
browser loads the extension from the command line and does not restore it after
`chrome.runtime.reload()`. The return is the ordinary page-load path that every other test covers.

**A correction this turned up.** The demo recorder's reset step, rewritten during the database
move, used `chrome.runtime.reload()` to drop the in-memory search index. In a browser the script
launches itself, that removes the extension. The reset now deletes the database and stops the
background worker through the DevTools protocol; Chrome starts a fresh worker on the next page
load. This was checked against the mock page: folders gone, chats listed and indexed again.

## 10. Library choices Claude recommended

These three were Claude's recommendations in the first sessions. The reasons were not written down
at the time, so what follows is the case for each as it stands today, and what else was possible.

### WXT

| Option            | For                                                                                                                            | Against                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| **WXT** (chosen)  | Manifest generated from files, Vite build, shadow-root UI helper, a zip command, builds for Edge and Firefox from one codebase | A framework to keep up to date; one workaround is already needed (`escapeUnicode`) |
| Plasmo            | Similar scope, well known                                                                                                      | Built on Parcel, more hidden behaviour, slower release pace                        |
| CRXJS Vite plugin | Thin, close to plain Vite                                                                                                      | Only the build; no UI helpers, no multi-browser output, no zip                     |
| No framework      | Nothing to depend on                                                                                                           | Hand-written manifest and build for three entrypoints                              |

Verdict: keep. The Edge build in step 5 is a build flag with WXT.

### Dexie

| Option                  | For                                                                                                                                | Against                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Dexie** (chosen)      | Schema versions with upgrade functions, transactions across tables, compound and multi-entry indexes, works in a background worker | A dependency of moderate size                                                                     |
| `idb`                   | Very small                                                                                                                         | Only wraps the raw API; upgrades and queries are written by hand                                  |
| `chrome.storage.local`  | No database at all                                                                                                                 | Key-value only, no indexes or transactions, not suited to thousands of rows and a large index     |
| SQLite compiled to WASM | Real SQL and built-in full-text search with snippets                                                                               | A large binary, needs a relaxed content security policy for WASM, complex to host in an extension |

Verdict: keep. The rule "no storage change without a Dexie migration and an upgrade test" depends
on Dexie's versioning, and it moves to the background worker unchanged.

### MiniSearch

| Option                  | For                                                                                                                     | Against                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **MiniSearch** (chosen) | Small, no dependencies, prefix and fuzzy matching, field weighting, add and remove single documents, serialises to JSON | The whole index sits in memory and is saved and loaded as one piece; no phrase search; no snippets |
| FlexSearch              | Faster on large sets                                                                                                    | Larger memory use, awkward save and load                                                           |
| Lunr                    | Mature                                                                                                                  | The index cannot be changed after it is built, so every sync would rebuild it                      |
| Orama                   | Filters and typed fields built in                                                                                       | Larger, and still an in-memory index saved as one piece                                            |
| Fuse.js                 | Simple                                                                                                                  | Scans every document on each search; not an index                                                  |
| SQLite full-text search | On-disk index, phrase search, snippets                                                                                  | The WASM costs listed under Dexie                                                                  |

Verdict: keep for launch, and measure before step 4. This is the least certain of the three:

- Nobody has measured it on a large history. Saving and loading the index as one JSON string grows
  with every chat, and after the database moves to a background worker that Chrome stops when
  idle, the load happens far more often.
- Step 4 asks for snippets, exact phrases, filters by speaker and jumping to the matching message.
  MiniSearch gives none of these by itself. They need message text stored in Dexie and one index
  entry per message instead of per chat, whichever library is used.

Proposed check in step 2: generate a synthetic history of several thousand chats, time the save,
the load and a search, and record the index size. If the numbers are poor, the first thing to try
is splitting the stored index into pieces, not replacing the library.

## 11. Decisions made before step 2 (2026-12-26)

Claude recommended each of these after the launch audit and Maria approved them all.

| #   | Decision                                                                                                                                                                                                                                                         | Why                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Move the database into the extension's own storage, as the first item of step 2                                                                                                                                                                                  | Section 9.1. First, because consent, indexing and backup all build on where the data lives.                                                                                                                                                                                                                                                                                                                                                    |
| 2   | Free plan gets content search, capped at 5 results, followed by an "N more matches, Pro" line                                                                                                                                                                    | Content is already indexed for everyone, so it costs no new data, permission or migration. A free user sees that search inside chats works before being asked to pay, which serves goal 2 (keep installs, earn ratings) and gives the upgrade a concrete reason. Five is enough to be useful and few enough that a heavy user wants more. It must be settled before the store listing is written, so the listing describes the real free plan. |
| 3   | The store reviewer gets Pro from a script that writes a complimentary customer, lifetime transaction and licence, with ids prefixed `ctm_comp_` and `txn_comp_`                                                                                                  | It works before the live Paddle account is ready, needs no schema change, and the prefix keeps these rows distinguishable from rows mirrored from Paddle for ever. Revoking uses the existing `licenses.revoked_at`. It is a deliberate exception to "never edit these tables by hand", to be written into that rule when the script exists. The alternative, a real purchase with a 100% discount, depends on the live Paddle setup.          |
| 4   | The founding price stays manual: a script prints how many founding licences are sold, and Maria sets `PRICE_LIFETIME_FOUNDING` to `null` at 300                                                                                                                  | Three hundred sales will not arrive overnight, so automation would add a database read to a prerendered page for little gain. The count script makes the claim checkable. Open point for whoever reviews the legal pages: the struck-through regular price has never been charged to anyone.                                                                                                                                                   |
| 5   | Step 2 is split into six sessions: (1) rules and database move, (2) first-run consent and matching copy, (3) indexing, (4) free content search, (5) reviewer-key script, store URL value and icon padding, (6) re-read the store policy pages and build `store/` | The brief asks for one item per session. The order follows dependencies: consent and indexing sit on the data layer; the listing comes last so it describes what was actually built.                                                                                                                                                                                                                                                           |

Defaults Claude proposed and Maria accepted:

| Default                                                                                             | Why                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Consent is asked once for both sites, inside the panel, and remembered in the extension's storage   | One clear question is better than two, and the database is now shared, so a per-site answer would be artificial.                                           |
| The config file is still fetched at install, before consent                                         | It carries no user data, and the consent screen names it as one of the two requests to stowlet.app.                                                        |
| Indexing: one request at a time with a pause, no 1,000-chat ceiling, sync on load and on the button | Slower is acceptable for a background job, and it is the polite way to use another company's site. Syncing on every navigation repeated the whole listing. |
| The Claude header `anthropic-client-platform: web_claude_ai` stays for now                          | Removing it needs a test on the live site, which only Maria can run.                                                                                       |
| MiniSearch stays, measured on a large synthetic history in the indexing session                     | Section 10.                                                                                                                                                |
| The first upload stays version `0.1.0`                                                              | No reason to change it yet.                                                                                                                                |

## 12. Simplification pass (2026-12-30)

Maria asked for a review of the whole codebase for things more complex than they need to be. Every
change below keeps behaviour the same; the checks and the production build were run afterwards.

### What was simplified, and why

| Change                                                                                                                            | Why                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The two adapters share `adapters/common.ts`: the JSON request, the URL watcher, the sidebar reader and `isRecord`                 | These were copied line for line in the ChatGPT and Claude adapters and parsers. Gemini and Grok would have made four copies. The file holds mechanics only; selectors and endpoints stay in each `config.ts`. |
| The adapters got their first unit tests (`test/unit/adapters.test.ts`)                                                            | Only the parsers were tested, so nothing protected a change to the adapters. The tests were run against the code as it was first, then against the merged version, and passed both times.                     |
| One `reportError` helper in the store, used by every action and by sync                                                           | The reload-prompt work had added the same "say nothing once disconnected" check in six places, and two actions had their own copy of the error handling.                                                      |
| `folderLimit()` removed from `shared`; the panel asks `limits()` in `entitlements.ts`                                             | It was a second copy of a plan rule, against the convention that plan rules live only in `entitlements.ts`.                                                                                                   |
| The three fixed views above the folder list are one `NavButton` component; the drop-target styling is one function in `ui/dnd.ts` | Two of the three buttons came from a helper, the third was written out by hand, and the drag styling was repeated in the folder row.                                                                          |
| Removed code nothing used and nothing tested: `countFolders`, `setTagColor`, `parseConversationKey`, `isVendorId`                 | Unused code still has to be read and kept compiling.                                                                                                                                                          |
| The stale "STATUS: needs fixtures" headers in both adapter `config.ts` files now say the shapes were confirmed on 2026-10-16      | They contradicted `CLAUDE.md` and the fixture READMEs.                                                                                                                                                        |

### What was looked at and left alone, and why

| Left as it is                                                                                                                                                                                        | Why                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The payments and licence service in `web/src/server/`                                                                                                                                                | It is already small modules with one job each, and it is the best-tested part of the project. The upserts and ordering guards look elaborate because Paddle's delivery demands them. |
| The sync loop's unused options (`signal`, `maxFetch`, `concurrency`)                                                                                                                                 | The indexing session rewrites this file. Tidying it first would be work thrown away.                                                                                                 |
| The index stored as JSON inside JSON                                                                                                                                                                 | Changing the stored format needs a version bump, and the indexing session measures and may reshape it anyway.                                                                        |
| Five data functions the panel does not call but tests cover: `moveFolder`, `listItemsInFolder`, `getConversationMeta`, `listPinned`, `setConversationTags` (and `getItem`, used by tests as a check) | They work and are tested, and removing a capability is a product decision, not a tidy-up. Open question for Maria: keep for the filing features in step 4, or delete.                |
| `gemini` and `grok` in the vendor list, and `getSidebarMount()` in the adapter contract                                                                                                              | Both are recorded decisions for planned work.                                                                                                                                        |
| The hand-written zip writer and the JPEG size reader on the landing page                                                                                                                             | Each avoids a dependency for one narrow job and is short. The JPEG reader only runs when an optional Claude screenshot exists.                                                       |
| The long component files (`ConversationRow`, `FolderNode`)                                                                                                                                           | They are long because the menus have many items, not because the logic is tangled. Splitting them would spread one menu over several files.                                          |

### Noticed, not simplification, to handle in the sessions already planned

- `web/package.json` lists `@neon/env`, which no file imports. Whether the Neon tooling needs it was
  not verified, so it was not removed.
- The landing page has a dormant block for a Claude screenshot whose text says folders "are kept
  per site". That stopped being true with the database move; it is copy for the consent session.
- The landing page shows a Teams plan with a price as "coming". Rule 4 says copy must not present
  what does not exist as available; to review in the same session.

## 13. Text checked against the features (2026-12-30)

Maria asked whether the words in the panel, the popup and the site match what Stowlet does today.
Every visible string was read against the code. The popup, the upgrade messages, the plan
summaries, the terms, the welcome and account pages and the licence email were accurate. The rest
is below. The privacy policy was not part of this pass: its corrections are listed in the launch
audit and belong to the consent session, which changes the same paragraphs again.

### Fixed

| Where                                   | Was                                                                                | Now                                                                                                                            | Why                                                                                                                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Panel footer                            | "Local-first. Nothing leaves this browser."                                        | "Local-first. Your chats never leave this browser."                                                                            | The licence key is sent to stowlet.app and the config file is fetched from it. The promise that is true is about chats.                                                                      |
| Landing hero, pills and footer          | "Everything stays in your browser", "Nothing leaves your browser"                  | "Your chats never leave your browser", "Chats never leave your browser"                                                        | Same reason. One wording everywhere.                                                                                                                                                         |
| Landing "how it works" and privacy list | "The only outbound request is a license-key check" (twice)                         | Both name the two requests: the configuration file and the licence-key check                                                   | The page contradicted its own FAQ, which had it right.                                                                                                                                       |
| Landing FAQ, "What leaves my browser?"  | "a license-key check when you enter a key"                                         | "when you enter it and about once a day afterwards"                                                                            | The key is re-checked daily.                                                                                                                                                                 |
| Folder rows in the panel                | One number counting chats from every site                                          | The number counts this site's chats; "+N elsewhere" follows when the folder also holds chats from another site, with a tooltip | Since the database move a folder is shared, but the list under it shows one site. The number and the list disagreed. The wording names no site, so the panel stays free of vendor knowledge. |
| Empty folder list                       | "No folders yet. Drag a chat onto a folder to file it."                            | "No folders yet. Press + to create one, then drag chats onto it."                                                              | There was no folder to drag onto.                                                                                                                                                            |
| Single-chat export error                | "Could not load the conversation (needs-update)"                                   | "Could not load the conversation: Stowlet needs an update for this site." and the like                                         | An internal code is not a message.                                                                                                                                                           |
| Note editor hint                        | "Saved on blur · Esc to cancel"                                                    | "Saves when you click away or press Ctrl/Cmd+Enter · Esc cancels"                                                              | "Blur" is a developer word, and the keyboard shortcut was not mentioned.                                                                                                                     |
| Pricing heading                         | "Start free. Pay once if you like it."                                             | "Start free. Upgrade if you like it."                                                                                          | Two of the three paid plans are subscriptions.                                                                                                                                               |
| Lifetime card                           | "Everything in Pro, forever"                                                       | "Everything in Pro, with no renewal"                                                                                           | The terms say a lifetime licence is not a guarantee the software exists for ever. The card now says what is actually different about it.                                                     |
| Teams block                             | A price, a seat minimum and three features                                         | "A plan for teams is planned. Nothing about it is decided yet, including the price." The two price constants were removed.     | None of it exists. Rule 4: no numbers or features for something that does not exist.                                                                                                         |
| "Works on" row                          | Gemini and Grok marked "soon"                                                      | Marked "planned"                                                                                                               | "Soon" is a timing claim with no date behind it.                                                                                                                                             |
| Dormant Claude block on the landing     | "Your folders are kept per site"                                                   | "your folders and tags are the same on both sites"                                                                             | No longer true after the database move. The block only shows if a Claude screenshot is added.                                                                                                |
| Support, installing                     | "A small drawer tab appears ...; click it to open the panel."                      | The panel opens by itself; the close button collapses it to the tab                                                            | The panel is open by default on first use.                                                                                                                                                   |
| Support, export formats                 | Markdown "speaker in bold"; JSON messages with `createdAt`; file name is the title | Describes the real files: heading per speaker, the list at the top, the `ts` field and the extra fields, date then title       | Each description was checked against `lib/export/`.                                                                                                                                          |
| Support, browsers                       | "works in ... Edge, Brave, Arc, Vivaldi"                                           | "built and tested for Chrome"; others "may work but have not been tested"                                                      | Nothing shows it was tried in those browsers.                                                                                                                                                |
| Support, fixes                          | "A fix usually ships within a few days."                                           | "We fix these as a priority."                                                                                                  | There is no release history to base "usually" on.                                                                                                                                            |
| Support, removing your data             | "There is nothing to delete on our side."                                          | Says a licence record exists for buyers and how to have it deleted                                                             | It contradicted the privacy policy.                                                                                                                                                          |

### Left for the session that changes the feature

| Text                                                                       | Why it waits                                                                      |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Search box: "Search titles and messages" (Free searches titles only)       | Becomes true when free content search is built; changing it twice would be churn. |
| "Stowlet needs an update for this site" shown for rate limits and outages  | The indexing session gives those cases their own state and message.               |
| "Indexing 12/200" (one run's batch, not the history)                       | The indexing session reports progress over the whole history.                     |
| Landing: "Search every conversation as you type" (newest 1,000 only today) | True once the indexing session removes the ceiling.                               |
| Support: when the index is built and how long it takes                     | Depends on both the consent screen and the new indexing.                          |
| FAQ: "Updates ship through the Chrome Web Store"                           | Becomes true at launch.                                                           |
| Store links                                                                | The launch-plumbing session adds one store URL value and "Coming soon" buttons.   |

### A correction to the check itself

The check reported that Gemini and Grok were marked only by a dashed outline. That was wrong: they
already carried the word "soon". The list had been read with some lines filtered out.

## 14. Folders and tags are shared between sites (decided 2026-12-30)

**How it came up.** Testing by hand, Maria created a folder on Claude and found it on ChatGPT too,
which made no sense to her. It was a consequence of the database move (section 9.1) that Claude
had listed as a benefit without putting it to her as a product decision. At that point it was also
only half built: the folder appeared on the other site, but its chats did not.

**The options.**

| Option                                 | What the user sees                                                                                 | Verdict                                                                                |
| -------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| A. Shared folders that show everything | A folder lists its chats from every site; the ones from another site carry its name and open there | Chosen                                                                                 |
| B. Separate folders per site           | A folder made on Claude exists only on Claude                                                      | Simpler and what she first expected, but gives up what the database move made possible |
| C. Leave it                            | Shared folders with the other site's chats hidden                                                  | Not a real option; it keeps the confusion                                              |

**Why A.** Maria asked which was the better product and chose A on these grounds:

- People who use two assistants work on the same things in both. "Client X" is the unit they think
  in, not "my ChatGPT things" and "my Claude things".
- It is the reason to install one extension for both sites. With separate folders Stowlet is two
  identical tools side by side; with shared ones it is one filing cabinet across assistants,
  which neither chat site will build.
- It gets stronger with every site added. Per-site folders would mean four trees to keep with
  Gemini and Grok.
- The roadmap assumes it: clips, saved prompts and using a chat from one assistant in another all
  treat the user's material as one library.
- "Unlimited folders across all your assistants" is a clearer Pro offer than limits per site.

**What it costs.** People on one assistant see no difference. Someone who wants the two kept apart
has to name folders that way. The free limit stays 5 folders in total, which is tighter for people
on both sites than 5 per site would be.

**How it behaves.**

| Part of the panel                   | Behaviour                                                               | Why                                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A folder or tag view                | Lists everything it holds: this site's chats first, then the others     | The number on the folder and the list under it now agree.                                                              |
| A chat from another site            | Shows the site's name with an arrow and opens on that site in a new tab | It is always clear where a click leads, and the current chat is not navigated away from.                               |
| The label                           | Only on chats from another site                                         | Someone on one site never sees it.                                                                                     |
| Actions on a chat from another site | Move to a folder, tag and note work. Pin and export are not offered.    | Export has to fetch the chat with that site's session, and the Pinned view is per site.                                |
| All chats, Pinned, Unfiled, search  | This site's only                                                        | They describe this site's history. Search across sites belongs with the search work in step 4.                         |
| Folder and tag counts               | One number, counting every site                                         | The "+N elsewhere" wording from the text check (section 13) existed only because the chats were hidden; it is removed. |

**How it is built.** The snapshot the panel reads now includes `elsewhere`: conversations of the
other sites that are in a folder or carry a tag (`listKeptElsewhere` in `db/conversations.ts`). It
is small, because it only holds what the user filed. The link to another site comes from
`conversationUrlFor` in the adapter registry, so no site URL is written in the UI, and the site
names are one table in `shared` used by the panel and the exports. Moving a chat reads the site
from the chat's own key instead of assuming the current site. No schema change was needed.

**Verified by.** A unit test for which chats count as kept elsewhere, seen from each site and
after one is deleted on its own site. An end-to-end test that files a chat from another site and
checks the count, the list, the label, the link and its new tab, the missing pin and export, and
taking it out of the folder.

**Still to follow.** The landing page's Folders text now says folders are the same on both sites.
The store listing should lead with it. The three feature stills were not re-captured; they show
one site and remain accurate.

## 15. The panel follows the page's theme (decided 2026-12-30)

**How it came up.** Maria noticed that when the chat site is light, the panel should be light too,
and it was not always.

**What was wrong.**

- The panel copied the site's theme only when the site announced it in one known way: a `dark` or
  `light` class on ChatGPT, a `data-mode` attribute on Claude. In every other case it followed the
  computer's setting. A light site on a computer in dark mode gave a dark panel.
- The content script only watched two attributes of `<html>` for changes, and Claude's was not one
  of them, so a theme switch on Claude showed up only after a reload.
- One piece of text styled with Tailwind's `dark:` followed the computer's setting even when the
  rest of the panel followed the site.

**What was chosen.** The panel follows what the page looks like.

| Part                         | Decision                                                                                                                                          | Why                                                                                                                                                                                                                                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Detection                    | An adapter answers with what the site says; failing that, `pageColorScheme()` in `adapters/common.ts` judges the page's painted background        | Sites change how they announce their theme without notice. The background is what the user sees, so it cannot disagree with them. It holds no selector, so it serves every site.                                                                                                              |
| Reading the colour           | The background colour is painted onto a one-pixel canvas and read back                                                                            | Sites write colours in several notations (`rgb`, `oklch` and others). Painting is the one way to read all of them.                                                                                                                                                                            |
| A page with no background    | Light, unless the page opted into dark rendering and the computer is in dark mode                                                                 | That is what the browser itself paints in that case.                                                                                                                                                                                                                                          |
| Watching for changes         | Any attribute change on `<html>` or `<body>`, a change of the computer's setting, and a return to the tab, with a second look half a second later | Covers the ways a site switches theme, including following the computer and fading the colours in. No timer runs otherwise. A switch that changes no attribute at all (only a stylesheet) is picked up on the next return to the tab; this was found when the stills script did exactly that. |
| One switch in the stylesheet | The content script always sets `data-theme` on the panel; the separate "follow the computer" rules were removed, and `dark:` is bound to it       | Three sources of truth had drifted apart. Now the script decides once and the stylesheet obeys.                                                                                                                                                                                               |
| The popup                    | Unchanged: it follows the computer's setting                                                                                                      | It is part of Chrome's own interface, not of a chat site.                                                                                                                                                                                                                                     |

**Verified by.** An end-to-end test with the computer in dark mode and a light page: the panel is
light, turns dark when the page does (using an `oklch` colour) and light again, without a reload.
Not verified on the real sites: which case each one falls into could not be checked without a
signed-in browser. The fallback is there so the answer does not depend on it.

**Knock-on.** The script that captures the landing-page stills got a dark panel by setting the
computer's scheme to dark over a white mock page. It now gives the mock page a dark background,
since that is what the panel follows. The stills were re-captured into a scratch folder to confirm they
come out dark; the ones in `web/public` were left as they are.

## 16. Agreement before anything is read (built 2026-12-30)

### Why it was needed

The launch audit found that Stowlet started reading the session, the chat list and the chat text
the first time a chat site loaded after install, with no question asked. The brief asked for a
first-run screen, and for the store's rule to be re-read before relying on it.

### What the Chrome Web Store pages say today

Read on 2026-12-30: the disclosure requirements, the user data FAQ, the Limited Use page and the
privacy policy page under `developer.chrome.com/docs/webstore/program-policies/`. None shows a
"last updated" date. The points that shaped the design, each quoted from those pages:

| Point                               | What the page says                                                                                                        | What it means here                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Data kept only on the device counts | Extensions must disclose how they handle user data "even when data is processed or stored locally"                        | "It never leaves your browser" does not remove the duty to ask.                               |
| What "handle" means                 | "collecting, transmitting, using, or sharing user data"                                                                   | Reading and indexing are handling.                                                            |
| Where the disclosure must be        | "must occur within the Product's user interface", and "must not be located only in a privacy policy"                      | It has to be a screen in the extension. The store listing does not count either.              |
| What it must say                    | "the types of user data to be collected and how they will be used"                                                        | The screen lists what is read, where it is kept and what reaches the site.                    |
| What form agreement takes           | "a specific action clearly agreeing to the disclosure before collecting or handling user data"                            | A button whose label says what is agreed to. Nothing is read before it.                       |
| Later changes                       | "the extension must prominently disclose data practice changes"                                                           | The agreement carries a version; raising it asks again.                                       |
| Limited Use statement               | The FAQ says to "show a Limited Use disclosure on your project's homepage"; the policy says on a website of the extension | The statement was only on the privacy page. The landing page now carries it too, with a link. |

The pages do not say whether closing a dialog may count as agreement. The design does not rely on
it: only the button counts.

### Decisions

| Decision                                                                  | Why                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The screen is inside the panel, in place of the folders and the chat list | The store requires it in the product's own interface, and the panel is where the reading would show. The user meets it at the moment they first see Stowlet on a chat site.                                                   |
| Asked once, for both sites                                                | One clear question is better than two, the screen names both sites, and the database is shared, so a per-site answer would be artificial.                                                                                     |
| The site names on the screen come from the manifest's host list           | The screen cannot fall out of step with what the extension is allowed to read when a site is added.                                                                                                                           |
| The button reads "Agree and start reading my chats"                       | The store asks for an action "clearly agreeing". A label like "Continue" or "Get started" would not say what is being agreed to.                                                                                              |
| "Not now" only collapses the panel; closing it is the same                | Neither is agreement. The screen is there again whenever the panel is opened.                                                                                                                                                 |
| Before agreement the store never calls the adapter's four reading methods | "Nothing is read" has to be true in the code, not only on the screen. That covers the chat list, a conversation, the open conversation's id and the address watcher. A unit test counts the adapter's calls and expects zero. |
| The page's theme is still read before agreement                           | It is the page's colours, not user data, and without it the screen itself could be dark on a light site.                                                                                                                      |
| The config file is still fetched before agreement                         | It carries nothing about the user or their chats, the request is named on the screen, and it is how a broken site can be switched off. Approved as a default on 2026-12-26.                                                   |
| The agreement is stored in `chrome.storage.local`, not `sync`             | It is about the data in this browser. A second computer starts with an empty index and should ask again.                                                                                                                      |
| It carries a version (`CONSENT_VERSION`) and the date                     | When Stowlet reads something new (Gemini, Grok, a new kind of data), raising the version asks everyone again with the new text. The date lets the popup say since when.                                                       |
| It can be withdrawn from the toolbar popup ("Stop reading my chats")      | Agreement that can only be undone by uninstalling is weak. The brief did not ask for this; it was added because it is small and because the screen can then truthfully say how to turn it off.                                |
| Withdrawing stops at once and keeps what is stored                        | A running sync is aborted after its current request, and every open panel returns to the first screen. Deleting the data is what uninstalling does; a separate "delete everything" button was not built.                      |
| Agreement and withdrawal reach every open tab without a reload            | They are written to storage, which every panel already listens to, so agreeing in one tab starts the others.                                                                                                                  |
| If the agreement cannot be saved, reading does not start                  | Otherwise the next page load would ask again while data had already been read.                                                                                                                                                |
| Agreement can only be given on the screen, not in the popup               | The popup has no room for the full disclosure, and agreement without it would not be informed.                                                                                                                                |

### What the screen says

It was written in plain words to cover what the brief listed: what Stowlet reads on chatgpt.com and
claude.ai, that the index stays in this browser, and that the only requests to stowlet.app are the
licence check and the config file. It also says that Stowlet uses the existing sign-in and never
sees the password, how to turn it off, and that uninstalling deletes everything.

One detail is in the privacy policy and not on the screen: on chatgpt.com the extension reads a
short-lived access token and sends it back to chatgpt.com. The screen says "It uses the sign-in you
already have on the site ... and stores no sign-in details", which is accurate, and the policy
gives the mechanism. Putting the word "token" on the first screen was judged more alarming than
informative; this is a judgment Maria may want to revisit with whoever reviews the legal pages.

### What changed on the site

| Page           | Change                                                                                                                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Privacy policy | New sections "Your agreement comes first" and "What the extension reads". The reading section names the ChatGPT access token, the Claude workspace list and cookie, the page address and the sidebar fallback, none of which were mentioned before. |
| Privacy policy | The storage section now lists notes, the created time, the message count, what the preview is, the date of agreement and the change marker, and says the storage is the extension's own.                                                            |
| Privacy policy | The short version no longer says the licence key is the only thing sent; it names both requests. The config file's timing is stated as it is, including that it is fetched before agreement.                                                        |
| Privacy policy | The `storage` permission row and the deletion section mention the agreement and how to stop reading.                                                                                                                                                |
| Support        | Installing has a step for the first-run screen; the search section says when indexing happens; removing data explains stopping versus uninstalling.                                                                                                 |
| Landing        | The FAQ answer on reading chats mentions the first screen and the off switch. The Limited Use statement is now on the home page as well.                                                                                                            |
| Config         | The privacy policy and the terms each have their own "last updated" date, so changing one page no longer re-dates the other.                                                                                                                        |

These close the audit's mismatches M4 to M9, M12, M13 and M15. M1 to M3 were closed by the database
move and M10, M11 and M14 by the text check.

### Verified by

- Unit tests on the store with a counting adapter: zero calls before agreement, including after
  Sync, a navigation and a refresh; reading starts on the button and the agreement is saved first;
  an earlier agreement starts reading at once; withdrawal stops it and giving it back restarts it;
  a failed save does not start reading; an agreement for an older version does not count.
- An end-to-end test from a fresh install: the screen shows, the rest of the panel is absent,
  nothing is stored, "Not now" collapses without agreeing, agreeing in one tab starts a second
  tab, and "Stop reading my chats" in the popup returns both to the first screen.
- A screenshot of the screen was taken and looked at.
- Not verified on the real sites. The demo recorder now presses the button for a profile that has
  never run Stowlet; that path needs a signed-in profile to try.

### Found along the way

- A site switched off by the remote config still synced on every navigation, because only the Sync
  button was disabled. Sync now does nothing for a disabled site.

### Open points for Maria

- **Encryption at rest.** The user data FAQ says some user data must be "stored at rest using a
  strong encryption method such as RSA or AES". The index and the notes are in IndexedDB
  unencrypted, as Chrome stores every extension's data. Which data that sentence applies to, and
  whether local browser storage is in its scope, was not settled from the pages. It needs a look
  before submission.
- **"Prior to installation".** The disclosure page says a product that handles user data must
  disclose and obtain consent "prior to installation". Its FAQ then places the disclosure in the
  product's interface. The store listing and the dashboard's privacy answers are the part that
  comes before installation; they are written in the last session of step 2 from this section.
- **The privacy policy is still a draft for legal review.** The facts are now right; the legal
  wording has not been reviewed.
