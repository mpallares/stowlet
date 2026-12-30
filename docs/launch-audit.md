# Stowlet launch audit

Step 1 of the launch brief. Written 2026-12-26 against commit `ee637b9`. No code was changed.

How this was checked: by reading the code, by building the production extension
(`pnpm --filter @stowlet/extension build`) and inspecting `extension/.output/chrome-mv3`, and by
one browser run of the e2e build to see where the database lives (finding A2). Lint, unit tests
and e2e tests were not run, because nothing changed. The Chrome Web Store policy pages were not
re-read; that belongs to step 2, so nothing below is a statement about what the store requires.

## Findings that change the plan

These are the ones to decide on before step 2. Details are in the numbered answers.

| #   | Finding                                                                                                                                                                                                                                                                                 | Where                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| A1  | There is no consent step. The first time a chat site loads after install, Stowlet reads the session, lists the chats and starts downloading their text.                                                                                                                                 | Answer 1                         |
| A2  | The Dexie database is created by the content script, so it lives in the storage of chatgpt.com and of claude.ai, not in the extension's own storage. Confirmed in a browser. Uninstalling does not delete it, clearing a chat site's data does, and the two sites do not share folders. | Answer 2, "Where the data lives" |
| A3  | Closing the tab during indexing loses search content for good: each chat is marked as indexed when it is fetched, but the index itself is saved only at the end of the run. Two open tabs of the same site overwrite each other's index the same way.                                   | Answer 5                         |
| A4  | Indexing has no pause between requests and no back-off. A 429 is shown as "Stowlet needs an update for this site". Only the newest 1,000 chats per site are ever listed.                                                                                                                | Answer 5                         |
| A5  | The privacy policy, the support page and the landing page each say things the code does not do. The most serious follow from A2.                                                                                                                                                        | Answer 2, mismatch list          |
| A6  | The store placeholder URL is also in the licence-key email and the structured data, not only in the buttons. The live Paddle price IDs are placeholders too, so a production build of the site fails today.                                                                             | Answer 7                         |
| A7  | The 128px icon fills the whole canvas; there is no transparent padding.                                                                                                                                                                                                                 | Answer 4                         |

Recommendation on A2: move the database into the extension's own storage in step 2, before the
first submission. Nobody has Stowlet installed yet, so today it needs no data migration; after
launch it needs one that runs on two sites separately. It also decides how backup (step 3), clips,
prompts and "use a past chat in a new one" (step 4) can work, because those need one database that
both sites see.

## Where the brief and the code disagree

- "Keeps its index in the browser (IndexedDB)": true, but in each chat site's storage, not the
  extension's (A2).
- "Both adapters ... unit tests on fixtures": the fixture files exist on this machine and are
  git-ignored, so CI runs without them. The headers of
  `extension/src/adapters/chatgpt/config.ts:5-7` and `extension/src/adapters/claude/config.ts:5-7`
  still say "STATUS: needs fixtures", which contradicts `CLAUDE.md` and both fixture READMEs.
- "The privacy policy" is listed as built: `web/src/app/privacy/page.tsx:1-2` is still marked
  "DRAFT FOR LEGAL REVIEW. Not reviewed by a lawyer."
- "Every Add to Chrome button ... points at `REPLACE_WITH_EXTENSION_ID`": so do the welcome page,
  the support page, the footer, the structured data and the licence email (answer 7).
- "Make one real purchase and refund on the live site" (by-hand step 6): the production price IDs
  in `web/src/config.ts:34-37` are placeholders and `web/src/lib/paddle.ts:45-53` refuses to build
  with them.
- "On startup the background worker also fetches a config file": also on install and on every
  extension or Chrome update (`background.ts:39-42`), and whenever a panel or the popup asks and
  the cached copy is older than six hours (`lib/remoteConfig.ts:51`).
- "Checks it with stowlet.app once a day": there is no timer. The check runs when the worker
  starts or a panel or popup asks, if the last answer is a day old (`lib/license.ts:94-97`,
  `background.ts:26-30,45`). In practice that is about daily for anyone using the sites.
- Step 2 asks for indexing that "shows progress": a per-run counter already exists
  (`ui/StatusBanner.tsx:38-42`), but it counts at most 200 chats per run, not the whole history.
- `CLAUDE.md` says a folder can hold chats of both sites; the store even has a message for it
  (`store/stowletStore.ts:356-365`). Because of A2 that can never happen, and the 5-folder free
  limit is in effect 5 per site.

## 1. Consent

No. Nothing in the extension asks for agreement, and reading starts by itself.

From install to the first indexed conversation:

1. **Install.** The background worker starts and immediately requests
   `https://stowlet.app/config/v1/config.json`, twice in effect: once from `onInstalled` with
   `force` and once from worker start-up (`entrypoints/background.ts:39-45`). No page or popup
   opens. This is the first network request and it happens before the user has seen anything from
   Stowlet. No licence check happens, because no key is stored.
2. **Tabs already open** on chatgpt.com or claude.ai are untouched until they are reloaded; the
   content script is declared in the manifest and Chrome only injects it on new page loads.
3. **First load of a chat site.** At `document_idle` the content script picks the adapter, builds
   the store and mounts the panel, which is open by default (`stowlet.content/index.tsx:22-68`,
   `lib/panelState.ts:7`).
4. **`init()`** runs without waiting for any click (`index.tsx:77`). It asks the background for the
   licence and the config, opens the `stowlet` database (creating it in that site's storage) and,
   unless the config disables the site, calls `sync()` (`store/stowletStore.ts:199-220`).
5. **`sync()`** (`lib/search/indexer.ts:34-84`):
   - ChatGPT: `GET /api/auth/session` to read the access token, then the conversation list, 50 per
     page (`adapters/chatgpt/ChatGPTAdapter.ts:95-137`).
   - Claude: `GET /api/organizations`, a read of the `lastActiveOrg` cookie, then the conversation
     list (`adapters/claude/ClaudeAdapter.ts:95-171`).
   - Titles, ids and dates of every listed chat are written to `conversations_meta`
     (`db/conversations.ts:27-62`).
   - Up to 200 chats are then downloaded in full, two at a time. Each one's text goes into the
     search index, and its first 160 characters of user text are stored as the preview
     (`indexer.ts:86-104`, `lib/search/SearchIndex.ts:97-116`).

The first conversation is indexed within a second or two of the page loading. Collapsing the panel
does not stop it; the only way to stop it is to disable the extension. The only related wording the
user sees is the footer "Local-first. Nothing leaves this browser." (`ui/Panel.tsx:81`) and, when
signed out, "Log in to the chat app so Stowlet can read your conversations."
(`ui/StatusBanner.tsx:7`).

The same `sync()` runs again on every in-site navigation (`index.tsx:86-88`).

## 2. Data inventory

### Read from the chat sites

| Data                                                    | How                                                                                                               | Kept?                                                                                                    |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| ChatGPT access token                                    | `GET /api/auth/session`, field `accessToken` (`chatgpt/ChatGPTAdapter.ts:128-137`, `chatgpt/parse.ts:21-25`)      | In memory for 10 minutes (`chatgpt/config.ts:32`). Never stored, never logged, sent only to chatgpt.com. |
| Session cookies of both sites                           | Not read by code; the browser attaches them because requests use `credentials: 'include'`                         | No                                                                                                       |
| Claude `lastActiveOrg` cookie                           | `document.cookie` (`claude/ClaudeAdapter.ts:164-171`). The only cookie the code reads.                            | Compared in memory, not stored                                                                           |
| Claude organisations: id, name, capabilities            | `GET /api/organizations` (`claude/parse.ts:28-43`)                                                                | The chosen id in memory for 30 minutes. The name is parsed and never used.                               |
| Conversation list: id, title, created and updated times | List endpoints; sidebar links in the page as a fallback (`ChatGPTAdapter.ts:112-126`, `ClaudeAdapter.ts:124-138`) | Stored                                                                                                   |
| Full conversations: every message's role, text and time | Conversation endpoints (`chatgpt/parse.ts:104-140`, `claude/parse.ts:108-155`)                                    | Text goes into the search index; role and time only into exports                                         |
| Page URL                                                | Polled every 500 ms to notice navigation and the open chat (`ChatGPTAdapter.ts:41-72`)                            | No                                                                                                       |
| Theme class or attribute on `<html>`                    | `getColorScheme()`                                                                                                | No                                                                                                       |

Images, files and attachments are not read. System messages and hidden messages are skipped.

### Stored

| Where                                           | What                                                                                                                                                                                                | Code                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| IndexedDB `stowlet`, table `conversations_meta` | Per chat: site, id, title, created and updated times, indexed marker, message count, pin and pin time, tag ids, **the user's note**, the 160-character preview (chat content), last-seen time       | `db/schema.ts:34-53`                           |
| IndexedDB, `folders`, `folder_items`, `tags`    | Folder names, colours, nesting and order; which chat is in which folder; tag names and colours                                                                                                      | `db/schema.ts:4-32`                            |
| IndexedDB, `search_index`                       | One row with the serialised MiniSearch index: every word of every indexed message, plus titles. The original text cannot be read back as sentences, but the vocabulary and which chat holds it can. | `db/searchIndex.ts`, `SearchIndex.ts:21-31,60` |
| `chrome.storage.sync`, key `license`            | `{ tier, key, checkedAt, check }`. Chrome syncs it across the user's signed-in profiles.                                                                                                            | `lib/license.ts:99-102`                        |
| `chrome.storage.local`, key `remoteConfigCache` | The validated config and when it was fetched                                                                                                                                                        | `lib/remoteConfig.ts:10-25,55-56`              |
| `chrome.storage.local`, key `panelOpen`         | Whether the panel was last open                                                                                                                                                                     | `lib/panelState.ts`                            |

Search queries are held in memory only. Logs carry codes and counts, never text (`lib/log.ts`); I
found no call that breaks this.

**Where the data lives (A2).** `createStowletStore` runs in the content script and uses Dexie
directly, and a content script's IndexedDB is the page's. I confirmed it with the e2e build:
`indexedDB.databases()` in the page lists `stowlet`, and in the extension's service worker it lists
nothing. Consequences:

- Uninstalling Stowlet leaves both databases behind in the chat sites' storage.
- "Clear site data" for chatgpt.com or claude.ai deletes that site's folders, notes, tags and index.
- The chat site's own scripts can open the database. They already hold the chats, but the notes,
  folder names and tags are the user's own and are exposed too.
- ChatGPT and Claude have separate folders, tags and limits.
- The licence, config cache and panel state are in real extension storage and are unaffected.

### Sent, and every network request

| From           | To                                                                                        | What                                                              | When                                                   | Code                        |
| -------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------ | --------------------------- |
| Background     | `GET https://stowlet.app/config/v1/config.json`                                           | Nothing (IP address and user agent, as any request)               | Install, update, worker start, and on demand after 6 h | `lib/remoteConfig.ts:27-41` |
| Background     | `POST https://stowlet.app/api/license/validate`                                           | `{ key }` only                                                    | When a key is saved; about daily while one is stored   | `lib/license.ts:39-69`      |
| Content script | `GET chatgpt.com/api/auth/session`                                                        | Cookies                                                           | Every 10 minutes while syncing                         | `chatgpt/config.ts:18-26`   |
| Content script | `GET chatgpt.com/backend-api/conversations`, `/backend-api/conversation/:id`              | Cookies and `Authorization: Bearer <token>`                       | Every sync                                             | `ChatGPTAdapter.ts:139-170` |
| Content script | `GET claude.ai/api/organizations`, `.../chat_conversations`, `.../chat_conversations/:id` | Cookies and the header `anthropic-client-platform: web_claude_ai` | Every sync                                             | `claude/config.ts:18-36`    |

There are no others. The production bundle contains no other fetched URL; the remaining URLs in it
are text inside React, Dexie and Tailwind messages. Exports are built in the browser: the chat text
goes from the content script to the background worker by extension messaging and comes back as a
file (`background.ts:32-36`), and folder zips are built in the page.

One thing to know rather than a mismatch: the Claude requests send the header
`anthropic-client-platform: web_claude_ai`, which is the value Claude's own web app sends.

### Privacy policy compared with the code

Line numbers are in `web/src/app/privacy/page.tsx` unless another file is named.

| #   | The text says                                                                                                                                                            | The code does                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | L204-210: "Uninstall the extension. Chrome removes the extension's IndexedDB database"                                                                                   | False (A2). The database stays in each chat site's storage.                                                                                                                                                                                        |
| M2  | Landing page `page.tsx:442`: "Uninstall and everything it stored is gone." Support `support/page.tsx:146-147`: "Chrome deletes the folders, index and settings with it." | False for the same reason.                                                                                                                                                                                                                         |
| M3  | L38-39: stored "in your Chrome profile ... We cannot read it."                                                                                                           | Stored in the chat sites' own storage areas. "We cannot read it" is true; the policy does not say the chat site's page can.                                                                                                                        |
| M4  | L43-44: "Folders, pins and tags you create"                                                                                                                              | Notes are stored too and are not mentioned anywhere in the policy. They are the most personal thing Stowlet holds.                                                                                                                                 |
| M5  | L47-49: metadata is "title, the vendor, the conversation identifier, the last-modified time and a short preview"                                                         | Also the created time, message count and pin time. The "short preview" is the first 160 characters of the user's first message, which is chat content.                                                                                             |
| M6  | L87-91: requests use "the session you are already logged into"                                                                                                           | On ChatGPT the code reads the access token out of the session response and sends it back as a bearer header. The policy never says a token is read. The store's data-use form asks about authentication information, so this needs to be explicit. |
| M7  | L129-130: "does not request access to ... cookies on other sites"                                                                                                        | True, but the policy never says that one cookie on claude.ai (`lastActiveOrg`) and the organisation list are read.                                                                                                                                 |
| M8  | L87-91: reading is described only as "requests"                                                                                                                          | The sidebar of the page is also read when the requests fail, and the page URL is watched.                                                                                                                                                          |
| M9  | L29-32: "The only thing the extension sends us is your license key"                                                                                                      | The config download also reaches the site. The policy describes it further down (L78-85), so the short version contradicts the long one.                                                                                                           |
| M10 | Landing page `page.tsx:150` and `:441`: "The only outbound request is a license-key check"                                                                               | Two requests, as the FAQ on the same page says correctly (`page.tsx:109`).                                                                                                                                                                         |
| M11 | Panel footer `ui/Panel.tsx:81`: "Nothing leaves this browser."                                                                                                           | The licence key does.                                                                                                                                                                                                                              |
| M12 | L80: the config is downloaded "on startup, and at most every six hours"                                                                                                  | Also forced on install and on every update, regardless of the six hours.                                                                                                                                                                           |
| M13 | Support `support/page.tsx:121-124`: the index is built "the first time you open the panel" and "can take a minute"                                                       | It is built on page load whether or not the panel is open, 200 chats per run, and a large history needs several page loads or navigations.                                                                                                         |
| M14 | Support `support/page.tsx:147`: "There is nothing to delete on our side."                                                                                                | The policy (L139-155) says a licence record is kept for buyers.                                                                                                                                                                                    |
| M15 | L108: `storage` is for the key, the plan and the config cache                                                                                                            | Also the panel's open or closed state (mentioned at L62-63, missing from the table).                                                                                                                                                               |

What matches: no analytics, telemetry or crash reporting; the licence request carries only the key;
the daily re-check; the config being data only; the three permissions; what the site holds about
buyers; the Limited Use paragraph (L233-242) as far as the extension's behaviour goes.

## 3. Remote config

Confirmed: data only, and the notice is plain text.

- `parseRemoteConfig` (`shared/src/types/remoteConfig.ts:32-48`) builds a new object from three
  things only: `version` if it is a number, an `enabled` boolean for each known site, and `notice`
  if it is a non-empty string, cut to 500 characters. Everything else in the file is dropped.
- The cached copy goes through the same function every time it is read (`lib/remoteConfig.ts:23`).
- The notice is rendered as a React text child in two places: `ui/StatusBanner.tsx:29` and
  `entrypoints/popup/App.tsx:53`. There is no `dangerouslySetInnerHTML`, `innerHTML`, `eval` or
  `new Function` anywhere in `extension/src` or in the built bundle. A URL in the notice shows as
  text and is not clickable.
- The only behaviour the file can change is switching a site off (`store/stowletStore.ts:214-217`),
  which stops syncing and shows "This site is temporarily disabled by the Stowlet team."
- The live file (`web/public/config/v1/config.json`) has an empty notice, which is ignored.

One limit worth knowing: the notice is unsigned, so whoever controls stowlet.app can put any
500 characters of text inside the panel on the chat sites. It cannot run code or add links.

## 4. Package

Checked on `extension/.output/chrome-mv3` after a fresh build.

| Check                                    | Result                                                                                                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `manifest.json` at the root              | Yes                                                                                                                                                        |
| No comments, valid JSON                  | Yes (minified, parses)                                                                                                                                     |
| Every referenced file present, same case | Yes: `background.js`, `popup.html`, five icons, `content-scripts/stowlet.js`, `content-scripts/stowlet.css`, and the popup's `chunks/` and `assets/` files |
| Description length                       | 85 characters: "Folders & Search for ChatGPT & Claude. Stow every AI chat where you'll find it again."                                                     |
| No localhost match                       | Yes. Hosts and content-script matches are exactly `https://chatgpt.com/*` and `https://claude.ai/*`. CI asserts this (`.github/workflows/ci.yml:29-39`).   |
| No unused permission                     | Yes. `storage` is the only permission and both `storage.sync` and `storage.local` are used.                                                                |
| No remote scripts                        | Yes. `popup.html` loads only packaged files; nothing loads a script from a URL.                                                                            |
| No `eval`                                | Yes. No `eval(`, `new Function(` or `importScripts(` in any built file.                                                                                    |
| Manifest version                         | 3, service-worker background                                                                                                                               |

Things to tidy that are not failures:

- The content script bundle contains the string `http://127.0.0.1:4173/*`, because
  `stowlet.content/index.tsx:7` imports `contentMatches` from `hosts.ts`, which also holds the e2e
  host. It is never used in production and is not in the manifest. Dexie also carries a
  `localhost` pattern for its own debug mode. The mock adapter and its sample chats are not in the
  production bundle.
- The 128px icon is a full-bleed orange tile (`scripts/make-icons.mjs:17-18`), with no transparent
  padding (A7).
- The version is `0.1.0`.
- `pnpm --filter @stowlet/extension zip` exists (`wxt zip`) but I did not run it; the upload-zip
  script is step 2.

## 5. Indexing

### How fast

- **Listing.** Pages of 50, one after another with no pause, up to 20 pages
  (`chatgpt/config.ts:29-30`, `claude/config.ts:43-44`). So at most 20 requests and 1,000 chats.
- **Reading.** Up to 200 chats per run, two requests in flight at all times, no pause
  (`indexer.ts:53,72`). The comment says the 200 is "to stay polite"; there is no other limit.
- **How often.** A run starts on page load, on the Sync button and on every in-site navigation,
  which includes opening any chat (`index.tsx:86-88`). Each run repeats the whole listing. A second
  trigger during a run joins the running one (`stowletStore.ts:223`).
- **Timeout.** 15 seconds per request (`requestTimeoutMs`).

For a history of 1,000 chats: the first page load makes about 220 requests back to back, and it
takes five runs (page loads or navigations) to index everything. After that each navigation still
costs 20 list requests.

**More than 1,000 chats.** The list is returned as incomplete (`ChatGPTAdapter.ts:108-109`), so
older chats are never listed, never indexed and never shown, and chats deleted on the site are
never removed locally. Nothing tells the user.

### On a 429

There is no handling for it. Any status that is not 401, 403, 404 or a network failure becomes
`needs-update` (`ChatGPTAdapter.ts:150`, `ClaudeAdapter.ts:182`).

- While reading chats: the chat counts as failed and the two workers go straight on to the next
  ones at full speed (`indexer.ts:60-71`). `Retry-After` is ignored. The run still ends as "ready"
  and the user sees nothing, even if all 200 failed.
- While listing: if no page had loaded yet, the panel shows "Stowlet needs an update for this
  site", which is the wrong message. If some pages had loaded, the partial list is used silently.
- On ChatGPT's session request: shown as "Log in to the chat app" (`ChatGPTAdapter.ts:131-132`).
- Failed chats are tried again on the next run, every run, with no limit. A chat that can never be
  parsed is fetched again on every navigation.

A 5xx is treated the same way as a 429.

### On a timeout

The request is aborted after 15 seconds and counted as a network failure. While reading chats it is
one more failed chat, with no retry in that run. While listing with nothing loaded, the panel shows
"Network problem while syncing. Will retry on next navigation."

### On a closed tab (A3)

The run stops with the page; `SyncOptions.signal` exists but is never passed
(`stowletStore.ts:226-228`). What is left behind is inconsistent:

1. Each fetched chat is marked as indexed in `conversations_meta` immediately
   (`indexer.ts:99-103`).
2. The search index is written to the database once, after the whole run (`indexer.ts:75`).
3. On the next load the old index is restored, and those chats are not fetched again because their
   marker says they are up to date (`db/conversations.ts:56`).

So every chat fetched in an interrupted run is missing from search until it next changes on the
site. A reload or navigation in the first minute after install is enough to cause it.

The same loss happens with two tabs of one site: each holds its own copy of the index in memory and
saves the whole thing at the end of its run, so the later save discards what the other tab added.

### Progress

"Indexing 12/200" shows during a run (`ui/StatusBanner.tsx:38-42`). The total is that run's queue,
at most 200, not the history.

## 6. Reviewer access

There is no script or route for it today. A key unlocks Pro only if three rows agree
(`web/src/server/billing/store.ts:156-200`, `access.ts:31-35`): a `licenses` row, its `customers`
row, and either a `transactions` row with `lifetime = true` and no `refunded_at`, or a subscription
in a granting status.

Two ways to do it:

- **A complimentary row set, written by a script (step 2).** Insert a customer, a lifetime
  transaction and a licence whose key matches `STOW-` plus five groups of five
  (`licenseKey.ts:4`). Give the ids a prefix that Paddle never uses, for example `ctm_comp_` and
  `txn_comp_`, so these rows can always be told apart from mirrored ones. This needs no schema
  change. The `/account` portal will answer "unavailable" for such a key, because Paddle does not
  know the customer; that is harmless for a reviewer.
- **A real purchase with a 100% discount in Paddle.** All rows are genuine and the portal works.
  It needs the live Paddle account and price IDs, which are not configured yet.

**Revoking** is the same in both cases and already supported: set `licenses.revoked_at`. The
validate route then answers `valid: false` (`api/license/validate/route.ts:37`) and the extension
drops to Free with "That key was not recognised" at its next check, which can be up to a day later
(`lib/license.ts:88`).

Two cautions. `CLAUDE.md` says these tables mirror Paddle and are never edited or deleted by hand;
a complimentary script is a deliberate exception and the rule should say so. And a reviewer needs a
signed-in ChatGPT or Claude account to see anything at all, which the test instructions will have
to address.

## 7. Store links

The placeholder is defined once, `CHROME_WEB_STORE_URL` in `web/src/config.ts:10-11`, and used in:

| File                              | Line | What                                              |
| --------------------------------- | ---- | ------------------------------------------------- |
| `web/src/components/Header.tsx`   | 33   | Header "Add to Chrome" button                     |
| `web/src/app/page.tsx`            | 238  | Hero button                                       |
| `web/src/app/page.tsx`            | 514  | Closing button                                    |
| `web/src/components/Pricing.tsx`  | 170  | Free plan "Add to Chrome" button                  |
| `web/src/components/Footer.tsx`   | 13   | Footer link "Chrome Web Store"                    |
| `web/src/app/support/page.tsx`    | 31   | Install step 1 link                               |
| `web/src/app/welcome/page.tsx`    | 33   | "Install the extension from the Chrome Web Store" |
| `web/src/app/page.tsx`            | 190  | `downloadUrl` in the JSON-LD structured data      |
| `web/src/server/billing/email.ts` | 28   | Step 1 of the licence-key email                   |

Today all nine lead to a store page that does not exist. The email matters most: a buyer would
receive a dead link. The extension itself contains no store URL. `README.md:54` mentions the
constant.

The live Paddle price IDs in `web/src/config.ts:34-37` are also `REPLACE_...` placeholders (A6).

## 8. Pricing claims

The "first 300" is not counted anywhere.

- `FOUNDING_SEATS = 300` (`web/src/config.ts:54`) is used once, as text: "For the first 300
  licenses, then the regular price." (`Pricing.tsx:80`).
- The founding price shows while `PRICE_LIFETIME_FOUNDING` is not `null` (`config.ts:53`). That
  constant selects the founding Paddle price, the "Founding price" badge and the struck-through
  regular price (`Pricing.tsx:74-82`), and the price in the structured data (`page.tsx:208`).
- Switching it off is a manual edit of that constant to `null` and a redeploy. Nothing reminds
  anyone to do it, and nothing stops licence 301 from being sold at the founding price.
- The number can be counted, but no code does: `transactions` rows with the founding `price_id` and
  no `refunded_at`. Both lifetime prices count as lifetime (`server/billing/deps.ts:19`).
- After the switch the founding price still exists in Paddle and would have to be archived there.

Also to check, as an observation and not legal advice: the card strikes through the regular price
next to the founding one, and the regular price has never been charged to anyone.

## 9. Free content search

It is a small change. Content is already indexed for everyone; the free plan only hides the
results. No new data, permission, network request or database migration is involved, and the
privacy policy is unaffected.

What would change:

- **The rule.** `entitlements.ts:18-33`: take `content-search` out of the Pro-only set and add a
  result cap to `limits()`, a number for Free and unlimited for Pro. The cap is yours to set.
- **The filter.** `store/stowletStore.ts:134-148`: instead of keeping title matches only, keep the
  first N results of any kind and report the rest as hidden.
- **The labels.** `ui/ConversationList.tsx:27-29` ("title matches"), `:41-45` (the "matches in
  messages" subtitle is Pro-only today) and `:51-62` (the "N more matches" row).
- **The wording.** `entitlements.ts:38-57` (plan summary and upgrade text),
  `web/src/components/Pricing.tsx:168`, `web/src/app/page.tsx:121` and `:131`,
  `web/src/app/support/page.tsx:121`, `README.md:44-47`, `CLAUDE.md`.
- **The tests.** `test/unit/entitlements.test.ts:8,26`, `test/unit/search.test.ts`,
  `test/e2e/smoke.spec.ts:45-47`.

Three things to know before choosing the cap:

- `SearchIndex.search` returns at most 50 results for anyone (`SearchIndex.ts:81`). So "N more
  matches" can never exceed 50 minus N, and Pro does not get "every result" either. Step 4's search
  work needs this lifted.
- Results are ranked with titles weighted three times, so a capped list shows title matches first.
- A result cannot show the matching sentence. The index stores no message text
  (`SearchIndex.ts:23`), so each result shows the chat's opening line. Snippets (step 4) need the
  text stored or fetched again.

The search box already says "Search titles and messages" on the free plan (`ui/SearchBox.tsx:17`),
which is inaccurate today and would become accurate.
