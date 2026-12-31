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
| Content is indexed for everyone; the free plan shows the first 5 matches from inside chats and counts the rest (section 20)                    | Upgrading is instant, and the "N more matches inside your chats" line shows a free user what Pro would find.                                                             | Recorded |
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

### 9.3 Indexing pace (built 2026-12-30)

Was: no waiting, no back-off and a silent 1,000-chat ceiling. Built in the indexing session; what
was decided, why, and what the measurements showed is in section 17.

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

| Text                                                                       | Why it waits                                                                    |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Search box: "Search titles and messages" (Free searches titles only)       | True since section 20: Free searches messages too. No change was needed.        |
| "Stowlet needs an update for this site" shown for rate limits and outages  | Done in the indexing session (section 17).                                      |
| "Indexing 12/200" (one run's batch, not the history)                       | Done in the indexing session (section 17).                                      |
| Landing: "Search every conversation as you type" (newest 1,000 only today) | True since the indexing session removed the ceiling (section 17).               |
| Support: when the index is built and how long it takes                     | Done in the indexing session (section 17).                                      |
| FAQ: "Updates ship through the Chrome Web Store"                           | Becomes true at launch.                                                         |
| Store links                                                                | The launch-plumbing session adds one store URL value and "Coming soon" buttons. |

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

## 17. Indexing a whole history politely (built 2026-12-30)

### What was wrong

From the launch audit (finding A4, answer 5):

- Two requests were always in flight with no pause, and a run started on every navigation inside
  the site, each time listing everything again.
- "Too many requests" (HTTP 429) and server failures (5xx) were shown as "Stowlet needs an update
  for this site", and the run carried on at full speed.
- Only the newest 1,000 chats per site were ever listed, and only 200 were read per run. Older
  chats were never indexed, and nothing said so.
- "Indexing 12/200" counted one run's batch, not the history.

### What it does now

1. **Listing.** The site's conversation list is read one page at a time, most recently updated
   first, with a pause after each page. Each page is stored as it arrives, so titles appear while
   the listing is still going.
2. **Reading.** Every conversation the saved index does not hold in its current version is read,
   newest first, one at a time, with a pause after each. There is no limit per run and no limit
   on the history.
3. **Being told to slow down.** On "too many requests" it waits, tries the same request again,
   and keeps a slower pace for the rest of the run. If the site keeps saying it, the run stops
   and the panel says why.
4. **Stopping and continuing.** A run that is cut short (tab closed, site refusing, consent
   withdrawn) loses at most the last half minute of reading. The next run continues with what is
   missing.

### Decisions

| Decision                                                                                                           | Why                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One request at a time                                                                                              | It is the simplest pace to reason about and the one a site is least likely to object to. Two tabs' worth of parallel requests bought little: the pause, not the request, takes most of the time.                                                                                                                    |
| A pause of 1 second after each conversation and 0.3 seconds after each list page                                   | A list page is a light request that the site's own sidebar makes in quick succession; a conversation is a heavy one. These are starting values chosen to be gentle. **They have not been tried against the real sites**, and neither site publishes a limit. They are constants in one file (`lib/search/pace.ts`). |
| The adapter lists one page per call; the sync loop decides when to ask for the next                                | Before, an adapter paged through the whole list inside one call, so nothing outside it could pause between pages, retry one page, show progress or stop. Now adapters only know how to ask, and one place (`indexer.ts` with `pace.ts`) knows when. This is also what removed the 1,000 ceiling.                    |
| No ceiling on the history. A guard stops a listing at 100,000 chats                                                | The ceiling silently hid old chats. The guard is only against a site that never ends its list; no real history comes near it.                                                                                                                                                                                       |
| A listing also ends when a page brings nothing it has not seen                                                     | Some Claude deployments ignore paging and return the whole list every time. This rule covers that and protects against looping.                                                                                                                                                                                     |
| "Too many requests" and server failures have their own codes (`rate-limited`, `server-error`)                      | They mean "wait", not "the site changed". Mapping them to `needs-update` told users to wait for an update that would never come.                                                                                                                                                                                    |
| On "too many requests": wait 5, 15, 30, 60, then 120 seconds, trying again after each; then stop the run           | About four minutes of patience in total. Longer than that and a person watching would rather be told. The site's own `Retry-After` is used instead when it sends one.                                                                                                                                               |
| A `Retry-After` longer than 5 minutes stops the run at once                                                        | The site has said plainly that it will not answer soon. Holding a run open that long has no benefit over continuing at the next page load.                                                                                                                                                                          |
| After each "too many requests" the pauses double for the rest of the run, up to 8 times                            | The site has shown where its limit is. Going back to the old pace would hit it again.                                                                                                                                                                                                                               |
| On a server failure: two more tries (after 2 and 8 seconds), then that one conversation counts as unread           | A 5xx can be the whole site or one broken conversation. A conversation that always fails must not block everything older than it, so it is skipped, not waited on.                                                                                                                                                  |
| Five conversations in a row with no answer (network or 5xx) stop the run                                           | That is the network or the site being down, and going through thousands of chats at 15 seconds each would be pointless.                                                                                                                                                                                             |
| A conversation the parser cannot read is counted and skipped, and never stops the run                              | It is a problem with that conversation. The panel says how many could not be read.                                                                                                                                                                                                                                  |
| A rate limit or a logged-out session stops the run immediately                                                     | Both are about the site or the session, not about one conversation.                                                                                                                                                                                                                                                 |
| The sidebar fallback is not used when the site says to slow down                                                   | The fallback exists for when the list cannot be read. When the answer is "wait", reading the sidebar and then asking for conversations would be the opposite of waiting.                                                                                                                                            |
| A session request that is told to slow down is reported as that, not as "log in"                                   | The old mapping told a signed-in user to log in.                                                                                                                                                                                                                                                                    |
| Progress counts the whole history: "Indexing 1,240 of 5,000 chats"                                                 | It answers the question a user has: how much of my history can I search. It is the number of this site's chats stored and how many of them the index holds, so it is right across runs and page loads.                                                                                                              |
| While waiting on the site, the line says so                                                                        | A counter that does not move for two minutes looks broken.                                                                                                                                                                                                                                                          |
| After a run, the panel says how many chats could not be read                                                       | Otherwise "ready" would claim more than is true.                                                                                                                                                                                                                                                                    |
| A whole listing happens the first time, when the Sync button is pressed, and when the last one is over a day old   | Only a whole listing shows which chats were deleted on the site. For a long history it is a hundred or more requests, too many for every page load.                                                                                                                                                                 |
| Between whole listings, a listing stops at the first page that brings nothing new                                  | The list is ordered by last update, so once a page holds only known, unchanged chats, the rest is known too. On most page loads this is one request.                                                                                                                                                                |
| The time of the last whole listing is kept per site in `chrome.storage.local`                                      | It is a small setting, not user data in the database, so it needs no migration. If it is lost, the next listing is simply a whole one.                                                                                                                                                                              |
| Every run reads all conversations still missing from the index, not only the ones it listed                        | A short listing must still finish what an interrupted first run left.                                                                                                                                                                                                                                               |
| Deleted chats are found by "not seen since this listing began", using the time the data layer itself wrote         | Sending 10,000 identifiers in one message to compare is avoided, and two clocks are never compared.                                                                                                                                                                                                                 |
| The index is saved at most every 30 seconds during a run, and less often when a save is slow                       | See the measurement below: a save writes the whole index, which is seconds of work on a long history. The old rule (every 25 chats) would have spent a growing share of a long run saving. The rule now keeps saving to about a twentieth of the time.                                                              |
| One tab per site syncs at a time, using the browser's Web Locks                                                    | Two open tabs would double the pace the site sees and read everything twice. The lock is per site, needs no permission, and the browser frees it when the tab closes. The other tab says "Another tab is indexing this site" and updates when that run ends.                                                        |
| The end of a run is announced to other open panels                                                                 | So that the tab that did not sync shows the result.                                                                                                                                                                                                                                                                 |
| The pauses are timed by the background worker, not by the page                                                     | See the experiment below: a tab that is not in front gets one timer a minute. The page asks the worker to wait, in pieces of at most 20 seconds so that no single message is long.                                                                                                                                  |
| Folder export uses the same pauses and the same patience                                                           | Exporting a folder of 300 chats was the same burst of requests as indexing. If the site still refuses after every wait, the export stops and reports what it has.                                                                                                                                                   |
| "Unable to reach the site" and "site is limiting requests" each have their own message; neither mentions an update | The messages now say what happened and what will happen next.                                                                                                                                                                                                                                                       |

### One change to what was agreed

On 2026-12-26 the decision was "sync on page load and on the Sync button, not on every
navigation". Followed to the letter, that has a cost that was not pointed out at the time: a chat
started just now would not appear in the panel until the page is reloaded, so it could not be put
in a folder.

What was built: a navigation never starts a sync, **except** when the address shows a chat Stowlet
does not know. Then it looks once, eight seconds later, at the newest page of the list. That is
one request for a new chat, and it is done at most once per chat per page load.

Known limit: the site may still call the chat "New chat" at that moment. The real title arrives at
the next page load.

This is Claude's judgment, not a decision Maria made. To go back to the strict rule, remove the
`navigated()` look-up in `stowletStore.ts`.

### Measurement: the search index on a large history

`pnpm --filter @stowlet/extension measure:index` builds a made-up history and measures MiniSearch
and the JSON form Stowlet stores. No real conversation is involved. The text is generated with
the word-frequency pattern of natural language; a chat averages about 3,100 words. Run in Node on
Maria's Mac on 2026-12-30:

| Chats  | One save: building the JSON | Saved size | Load after the worker restarts | One search  | Memory held by the index |
| ------ | --------------------------- | ---------- | ------------------------------ | ----------- | ------------------------ |
| 1,000  | 1.3 s                       | 19 MB      | 0.5 s                          | under 0.1 s | about 130 MB             |
| 5,000  | 4.0 s                       | 85 MB      | 2.0 s                          | under 0.1 s | about 370 MB             |
| 10,000 | 8.8 s                       | 170 MB     | 4.7 s                          | 0.1 s       | about 680 MB             |

How to read it:

- **It leans pessimistic.** The made-up text has about 1,600 different words per chat. Real
  conversations repeat themselves more, and the index grows with different words, so real numbers
  are likely lower. By how much is not known.
- **It leaves out the write to disk.** IndexedDB in Chrome comes on top of the save time.
- **Searching is fast at every size.** The cost is in saving, loading and memory.
- **Loading matters more than it looks.** Chrome stops the background worker after about 30
  seconds without work. The first search after that loads the whole index again: half a second
  at 1,000 chats, two seconds at 5,000.

What was done about it now: the save rule above. With the old rule, a first index of 5,000 chats
would have saved 200 times, each writing tens of megabytes.

What was not done, and is a decision for Maria (below): the stored form itself.

### Experiment: timers in a tab that is not in front

Question: if the pauses were timed by the page, what happens when the user switches to another tab
during a long first index? A plain test page (no extension, no real site) ran a chain of
one-second timers in a tab that was then put behind another.

Result: after the tab had been hidden for some minutes, the timer fired exactly once a minute, six
minutes in a row. This matches Chrome's documented behaviour (timers in hidden tabs are grouped to
one a minute after five minutes). The run was disturbed by the computer going to sleep, so the
early minutes are not usable; the once-a-minute part is clear.

Consequence: with page timers, a first index would drop to one chat a minute as soon as the user
looked at another tab. So the pauses are timed in the background worker, which is not slowed.

Not verified: the cure itself in a hidden tab on a real site. It needs a long history and several
minutes, and is in the hand checks below.

### Not done, with reasons

| Left out                                                          | Why                                                                                                                                                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Remembering which chats failed, so they are not tried on each run | It would add a field to stored conversations, which needs a migration (rule 2). The cost of not having it is bounded: one paced request per failing chat per sync.                                                 |
| Carrying on by itself after the site refused for four minutes     | A run that keeps knocking after being told no is what gets an extension noticed. It continues at the next page load or on Sync.                                                                                    |
| Setting the pace from the remote config file                      | It would let the pace be slowed for everyone without a store review if a site tightens its limits. Worth having, small to build, but it is a change to what the config file can do, so it is listed as a decision. |
| Running the reading from the background worker                    | Requests must come from the chat site's page to carry the session, so indexing needs an open tab. Changing that is a different architecture.                                                                       |
| Changing how the index is stored                                  | A change to stored data needs a migration and a decision; see below.                                                                                                                                               |
| The demo recorder                                                 | It waits up to 25 seconds for the panel to be "ready". With paced indexing a signed-in profile with a real history stays "syncing" far longer. It was not changed blind; it needs a run on a signed-in profile.    |

### Verified by

- Unit tests (`test/unit/indexing.test.ts`, 25 tests) with a made-up site and a clock that only
  moves when something sleeps: a 230-chat history is listed and indexed over five pages; progress
  is over the whole history; one request at a time with the exact pauses; a short listing is one
  request and still finishes what an interrupted run left; nothing is removed except by a whole
  listing; the waits, the retries and the slower pace after "too many requests"; `Retry-After`;
  stopping when the site keeps refusing, with what was indexed kept; one failing conversation
  does not block the rest; stopping when nothing answers; no request after being told to stop;
  when the panel lists everything and when only the newest page; a new chat is looked for once;
  a second tab leaves the reading to the first.
- Adapter tests: one page per call, the cursor, each status mapped to its code, `Retry-After`
  read, no sidebar fallback when told to slow down.
- Data-layer tests: what counts as news in a page, the stale list across the whole site, pruning
  by "not seen since", the save rule with a controlled clock.
- An end-to-end test in a real browser with two tabs: the first shows "Indexing n of 5 chats",
  the second says another tab is indexing and makes no requests, and shows the result when the
  first is done. This also confirms that the lock is shared between tabs.
- **Not verified on the real sites:** the pace against real limits, what the sites send with a
  429, the title of a just-started chat, and indexing in a hidden tab.

### Hand checks for Maria

1. On a site with your own history: after agreeing, the line reads "Finding your chats…" and
   then "Indexing n of N chats", and N is your real number of chats, above 1,000 if you have more.
2. Switch to another tab for ten minutes and come back: the count has gone up by several hundred,
   not by ten.
3. Open the same site in a second tab while it runs: it says another tab is indexing.
4. Start a new chat: it appears in the panel within about ten seconds.
5. Reload the page when indexing is finished: the panel is ready almost at once.

If the site answers "too many requests" during check 1, the panel will say so. That would mean
the pace is too fast for that site, and the two numbers in `pace.ts` are the ones to raise.

### Decisions for Maria

- **How the index is stored.** One JSON string works to a few thousand chats and becomes heavy
  beyond: seconds to save and to load, and hundreds of megabytes of memory at 10,000. Options:
  (a) leave it for launch and state a supported size; (b) drop the double encoding of the stored
  string, a small saving that needs a migration; (c) split the index into pieces so that a save
  writes one piece and a search loads lazily, which is the real fix and a larger piece of work.
  Recommendation: (a) for launch, and (c) before step 4, which changes the index anyway (one
  entry per message). Measure a real history first, with the hand checks above.
- **The pace.** One conversation a second means a thousand chats take at least a quarter of an
  hour. Faster is possible but untested against the sites.
- **The pace in the remote config.** See "Not done".
- **The new-chat look-up on navigation.** See "One change to what was agreed".

## 18. Review for code that earns nothing (2026-12-30)

Maria asked for a pass over the whole app for over-engineering. Every source file in
`extension/`, `shared/` and `web/` was read, and `knip` was run once with `pnpm dlx` (not
installed) to list unused files and exports. The code was already close to what it needs; this
is what went, and what was left on purpose.

### Removed

No behaviour, stored data, permission, request or copy changed.

| What                                                                | Why it earned nothing                                                                                                                     |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `moveFolder`, `listPinned`, `setConversationTags` in `db/`          | Features with tests and no caller: the panel cannot move a folder, reads pins from the snapshot, and tags one at a time with `toggleTag`. |
| `getItem`, `listItemsInFolder`, `getConversationMeta` in `db/`      | Only tests called them. The tests now read the tables directly.                                                                           |
| `listConversationMeta()` without a site                             | Never called that way; the site is now required.                                                                                          |
| `color` on `createFolder` and `createTag`                           | Never passed; colours are assigned in turn and changed with `setFolderColor`.                                                             |
| `lib/id.ts`                                                         | A fallback for a browser without `crypto.randomUUID`, which Chrome and Node both have. Callers use it directly.                           |
| `log.debug`                                                         | Never called.                                                                                                                             |
| `url` and `fetchImpl` on `getRemoteConfig`, `now` on `writeConsent` | Never passed, not even by a test.                                                                                                         |
| `delayMs` on the mock adapter                                       | Never passed.                                                                                                                             |
| `align` and the second `trigger` argument on `Menu`                 | Every menu is right-aligned and none used the argument.                                                                                   |
| `ghost` button style on the site                                    | Never used.                                                                                                                               |
| Seven `export` keywords                                             | Used only inside their own file.                                                                                                          |

Two small tidy-ups in passing: the single-chat export splits the key with
`splitConversationKey` like the rest of the store, and the search list builds its rows in one
step.

### Left on purpose

- **`getSidebarMount()`** on the adapter contract and in three adapters. Nothing calls it. It
  is kept for the docked panel (a Phase 2 item Maria recorded). Removing it is safe and small
  if that plan is dropped.
- **Gemini and Grok** in `VENDOR_IDS`, `VENDOR_NAMES` and the config defaults. Placeholders for
  the Phase 2 adapters; the remote config already names them.
- **Two database indexes nothing queries any more** (`pinned` and `[vendorId+pinned]`). Dropping
  an index is a schema change, which needs a migration and an upgrade test (rule 2). Not worth
  one by itself; drop them with the next migration.
- **The JPEG size reader on the home page** (`jpegSize` in `web/src/app/page.tsx`). It exists so
  an optional `public/claude.jpg` gets its layout space; that file is not there, so the code
  and its section are dormant. Either record the still or delete both.
- **`web/neon.ts` with `@neon/config` and `@neon/env`.** Not imported by the site. Removing
  dependencies is Maria's call (rule 1 covers adding; the spirit is the same).
- **Test seams that are used**: `fetchImpl` and `url` on the license check, `now` on the data
  layer, the pacer and the store, `win` and `fetchImpl` on the adapters.
- **The demo recorder** (`extension/scripts/record-demo.mjs`, 736 lines). Tooling, not shipped;
  not reviewed line by line.

## 19. Errors seen on the extension page after session 3 (2026-12-31)

Maria loaded the build and pasted what `chrome://extensions` listed. One entry was a real fault
from session 3; the rest were expected or stale.

- **Fault: the panel did not listen while the first sync ran.** The content script registered
  its storage listener and its address watcher only after `init()` returned, and `init()`
  returns when the first sync is over. That was harmless while a sync took a second; with paced
  indexing it is minutes. During that time "Stop reading my chats" in the popup did not stop the
  index, a saved license key was not picked up, and navigation was not followed. Reloading the
  extension mid-sync then threw "Extension context invalidated" when the late registration
  finally ran. Fixed by registering both before `init()`; the address watcher still starts only
  once the status says the user agreed (not while `booting`). The cleanup no longer touches the
  storage API once the extension is gone. New end-to-end test: withdrawing the agreement during
  a running index returns the panel to the first-run screen within two seconds. It fails on the
  old order.
- **Log details were unreadable.** The extension page prints an object as "[object Object]".
  `lib/log.ts` now writes the details as text, still codes and counts only.
- **Expected: `claude request-failed` on the claude.ai sign-in page.** Signed out, the request
  for the organisation list does not complete; the panel shows the "log in" or "could not be
  reached" message. Not changed. Open question for Maria: the panel also appears on sign-in
  and authorisation pages of both sites, where it has nothing to show.
- **Expected: `store disconnected` and `sync-failed`** after reloading the extension with tabs
  open (section 9.4).
- **Stale: the CORS error for `config.stowlet.app`.** That address left the code in commit
  `9cfb3b2`; neither the source nor the current build contains it. The entry was recorded by an
  older build and stays in Chrome's list until cleared.

## 20. Free content search (built 2026-12-31)

Decision 2 of section 11: the free plan gets content search, capped at 5 results, followed by
an "N more matches, Pro" line.

### What a search shows now

- **Free:** every match in a title, as before, plus the first 5 matches found only inside
  messages, best first. A row under the list says how many more there are and carries a Pro
  badge; pressing it opens the upgrade banner.
- **Pro:** everything the search returned.
- **Both:** a result found inside messages says "matches in messages" before its preview.
  Before, only Pro saw that label.

### Decisions

| Decision                                                                                   | Reason                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title matches are not counted against the 5                                                | The audit described the cap as "the first N results of any kind". Free already showed every title match (up to 50). Counting titles would make a free search show less than it did the day before, which works against the reason the decision was taken (keep installs, earn ratings). This is Claude's reading; the stricter one is a two-line change in `runSearch`. |
| The cap is a number in `limits()`, not a Pro-only feature                                  | `can(tier, 'content-search')` could no longer be answered yes or no. `content-search` left the feature list; `limits(tier).contentResults` is 5 or unlimited, like `folders`.                                                                                                                                                                                           |
| The number lives in `shared` (`FREE_CONTENT_RESULTS`) and once more in `web/src/config.ts` | Same arrangement as `FREE_FOLDER_LIMIT`: the site does not import the shared package. The two must be changed together.                                                                                                                                                                                                                                                 |
| The upgrade banner says what Pro really shows: "the best 50 for each search"               | A search returns at most 50 results for any plan (`SEARCH_LIMIT`, was an unnamed default in `SearchIndex.search`). "Every match" or "unlimited" would be untrue (rule 4).                                                                                                                                                                                               |
| A "+" after the count when a search came back full                                         | With 50 returned there may be more, so "45 more matches" would understate. The list says "45+ more matches", and for Pro "50+ results".                                                                                                                                                                                                                                 |
| The search box text stays "Search titles and messages"                                     | It was deferred in section 13 because it was untrue for Free. It is true now.                                                                                                                                                                                                                                                                                           |

### Wording changed

- Extension: plan summary in the popup, the upgrade banner (`search-results` replaces
  `content-search`), the result count ("N results" for both plans; Free used to say "N title
  matches").
- Site: the Free pricing card ("Title search + 5 results from inside chats"), the FAQ answer on
  Free and Pro, the Search section of the support page.
- `README.md`, `CLAUDE.md`. The README no longer says the demo needs a Pro profile to search
  inside messages.

The Pro card still says "Full-text content search". It is true, but Free now has a limited
form of the same thing, so the card no longer names what Pro adds to search. Wording for Maria
to choose; see below.

### Not done

- **The 50-result ceiling.** Lifting it means paging or a virtual list for common words on a
  long history. It belongs with step 4's search work, as the audit said.
- **Showing the matching sentence.** The index stores no message text, so a result shows the
  chat's opening line. Also step 4.
- **No migration, permission, request or stored data changed.** The index and the database are
  as they were; only what the panel shows differs.

### Verified by

Five new unit tests on the store (`test/unit/freeSearch.test.ts`): 8 title matches and 12
matches inside chats give 8 + 5 shown and 7 counted; nothing is hidden when few match; a full
search is marked; the row opens the banner; Pro sees all 20. `entitlements.test.ts` covers the
cap and the wording. The end-to-end test that expected a message-only word to be hidden on Free
now expects it to be found and labelled. The mock page has five chats, so the cap itself is
shown by the unit tests, not in the browser.

### For Maria

1. **Titles outside the cap:** keep, or count every result against the 5.
2. **The Pro card's search line:** "Full-text content search" as now, or something that names
   the difference, for example "Up to 50 results per search". The first sells better and the
   second is more exact.
3. **The search still on the landing page** (`web/public/feature-search.webp`) was captured on
   the Free plan before this change, so its count line predates the new wording ("N results",
   "matches in messages"). `pnpm demo:stills` re-captures all three stills. Not run here: it
   replaces images the site ships.

### Pricing reviewed, kept as it is (2026-12-31)

After this session Maria asked whether the model is the best one. Claude's view: Free, monthly
and annual fit the product; the weak point is lifetime at $99 against annual at $49, with the
card promising "All current and future assistants" and "All future updates" for a single
payment, and suggested selling lifetime only as the 300 founding seats and softening that
promise. Maria's decision: keep prices, plans and card wording as they are for now. Nothing was
changed. Revisit with real numbers after launch (installs from the store dashboard, purchases
from Paddle).
