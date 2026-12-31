import { type Download } from '@playwright/test';
import { expect, test } from './extension';

/** Reads a blob download; also lets Chromium finish it so closing the context is instant. */
async function readDownload(download: Download): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

test('create folder → add chat → search → export', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('/');

  const panel = page.getByTestId('panel');
  await expect(panel).toBeVisible();

  // Wait for the mock adapter to finish indexing.
  await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'ready', {
    timeout: 15_000,
  });
  await expect(page.getByTestId('conversation-mock-0001')).toBeVisible();

  // Create a folder.
  await page.getByTestId('new-folder-button').click();
  await page.getByTestId('new-folder-input').fill('Cooking');
  await page.getByTestId('new-folder-input').press('Enter');
  const folder = page.locator('[data-folder-name="Cooking"]');
  await expect(folder).toBeVisible();

  // Drag a chat into the folder.
  await page.getByTestId('conversation-mock-0001').dragTo(folder.getByTestId('folder-select'));
  await expect(folder.getByTestId('folder-count')).toHaveText('1');

  // Folder view shows only that chat.
  await folder.getByTestId('folder-select').click();
  await expect(
    page.getByTestId('conversation-list').locator('li[data-conversation-key]'),
  ).toHaveCount(1);

  // Free tier: a word that only appears inside messages finds its chat.
  await page.getByTestId('search-input').fill('acetone');
  const results = page.getByTestId('search-results');
  await expect(results.locator('li[data-conversation-key]')).toHaveCount(1);
  await expect(results.getByTestId('conversation-link')).toContainText('matches in messages');
  await expect(results.getByTestId('pro-matches')).toHaveCount(0);

  // And so does a word in a title.
  await page.getByTestId('search-input').fill('sourdough');
  await expect(results.locator('li[data-conversation-key]')).toHaveCount(1);
  await expect(results.getByTestId('conversation-mock-0001')).toBeVisible();

  // JSON export, tags, notes and folder export are gated on Free.
  await results.getByTestId('export-button').click();
  await page.getByTestId('export-json').click();
  await expect(page.getByTestId('upgrade-state')).toHaveAttribute('data-reason', 'json-export');
  await results.getByTestId('export-button').click();
  await page.getByTestId('new-tag').click();
  await expect(page.getByTestId('upgrade-state')).toHaveAttribute('data-reason', 'tags');
  await results.getByTestId('export-button').click();
  await page.getByTestId('edit-note').click();
  await expect(page.getByTestId('upgrade-state')).toHaveAttribute('data-reason', 'notes');
  await folder.getByTestId('folder-menu-button').click();
  await page.getByTestId('folder-export-markdown').click();
  await expect(page.getByTestId('upgrade-state')).toHaveAttribute('data-reason', 'bulk-export');

  // Export as Markdown triggers a download.
  await results.getByTestId('export-button').click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-markdown').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/sourdough-starter-troubleshooting\.md$/);
  const content = await readDownload(download);
  expect(content).toContain('# Sourdough starter troubleshooting');
  expect(content).toContain('acetone');
});

test('free tier blocks the sixth folder with an upgrade state', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'ready', {
    timeout: 15_000,
  });

  for (let i = 1; i <= 6; i += 1) {
    await page.getByTestId('new-folder-button').click();
    await page.getByTestId('new-folder-input').fill(`Folder ${i}`);
    await page.getByTestId('new-folder-input').press('Enter');
  }
  await expect(page.getByTestId('upgrade-state')).toBeVisible();
  await expect(page.getByTestId('folder-limit')).toHaveText('5/5');
});

test('pro tier: tags, notes and a folder zip export', async ({ context }) => {
  // The background worker owns the license; flip it to Pro before the panel boots.
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate(
    "chrome.storage.sync.set({ license: { tier: 'pro', key: 'E2E', checkedAt: Date.now(), check: 'valid' } })",
  );

  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'ready', {
    timeout: 15_000,
  });
  const row = page.getByTestId('conversation-mock-0001');
  await expect(row).toBeVisible();

  await page.getByTestId('new-folder-button').click();
  await page.getByTestId('new-folder-input').fill('Cooking');
  await page.getByTestId('new-folder-input').press('Enter');
  const folder = page.locator('[data-folder-name="Cooking"]');
  await row.dragTo(folder.getByTestId('folder-select'));
  await expect(folder.getByTestId('folder-count')).toHaveText('1');

  // Tag the chat with a brand-new tag.
  await row.getByTestId('export-button').click();
  await page.getByTestId('new-tag').click();
  await page.getByTestId('new-tag-input').fill('bread');
  await page.getByTestId('new-tag-input').press('Enter');
  await expect(row.getByTestId('row-tag')).toHaveText('bread');
  const tag = page.locator('[data-tag-name="bread"]');
  await expect(tag.getByTestId('tag-count')).toHaveText('1');

  // The tag view filters to that chat.
  await tag.getByTestId('tag-select').click();
  await expect(
    page.getByTestId('conversation-list').locator('li[data-conversation-key]'),
  ).toHaveCount(1);
  await page.getByTestId('view-all').click();

  // Add a note; it saves on blur.
  await row.getByTestId('export-button').click();
  await page.getByTestId('edit-note').click();
  await page.getByTestId('note-input').fill('Feed twice a day');
  await page.getByTestId('note-input').press('Tab');
  await expect(row.getByTestId('row-note')).toBeVisible();

  // Export the folder: one zip holding the Markdown of every chat in it.
  await folder.getByTestId('folder-menu-button').click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('folder-export-markdown').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/-cooking\.zip$/);
  const zip = await readDownload(download);
  expect(zip.startsWith('PK')).toBe(true);
  expect(zip).toContain('sourdough-starter-troubleshooting.md');
  expect(zip).toContain('# Sourdough starter troubleshooting');
  expect(zip).toContain('- Tags: bread');
  expect(zip).toContain('Feed twice a day');
  await expect(page.getByTestId('upgrade-state')).toHaveCount(0);
});

test('the database lives in the extension, and a second tab follows changes', async ({
  context,
}) => {
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'ready', {
    timeout: 15_000,
  });

  // Nothing is stored in the chat site's own storage.
  const inPage = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(inPage).not.toContain('stowlet');
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const inExtension = await worker.evaluate(async () =>
    (await indexedDB.databases()).map((d) => d.name),
  );
  expect(inExtension).toContain('stowlet');

  // A folder made in one tab shows up in another without a reload.
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByTestId('status')).toHaveAttribute('data-status', 'ready', {
    timeout: 15_000,
  });
  await page.getByTestId('new-folder-button').click();
  await page.getByTestId('new-folder-input').fill('Shared');
  await page.getByTestId('new-folder-input').press('Enter');
  await expect(page.locator('[data-folder-name="Shared"]')).toBeVisible();
  await expect(other.locator('[data-folder-name="Shared"]')).toBeVisible();

  // A folder holds chats from any site. One filed on another site is listed here too, with
  // that site's name, and opens there in a new tab.
  const folder = page.locator('[data-folder-name="Shared"]');
  const folderId = ((await folder.getAttribute('data-testid')) ?? '').replace('folder-', '');
  await worker.evaluate(
    (id) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('stowlet');
        open.onerror = () => reject(new Error('open failed'));
        open.onsuccess = () => {
          const tx = open.result.transaction(['folder_items', 'conversations_meta'], 'readwrite');
          tx.objectStore('conversations_meta').put({
            id: 'claude:elsewhere',
            vendorId: 'claude',
            conversationId: 'elsewhere',
            title: 'A chat from the other site',
            createdAt: 1,
            updatedAt: 1,
            indexedUpdatedAt: null,
            messageCount: 0,
            pinned: 0,
            pinnedAt: null,
            tagIds: [],
            note: '',
            preview: '',
            lastSeenAt: 1,
          });
          tx.objectStore('folder_items').put({
            id: 'claude:elsewhere',
            folderId: id,
            vendorId: 'claude',
            conversationId: 'elsewhere',
            order: 0,
            addedAt: 1,
          });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(new Error('write failed'));
        };
      }),
    folderId,
  );
  await page.getByTestId('conversation-mock-0001').dragTo(folder.getByTestId('folder-select'));
  await expect(folder.getByTestId('folder-count')).toHaveText('2');

  await folder.getByTestId('folder-select').click();
  const rows = page.getByTestId('conversation-list').locator('li[data-conversation-key]');
  await expect(rows).toHaveCount(2);
  const own = page.getByTestId('conversation-mock-0001');
  await expect(own.getByTestId('row-site')).toHaveCount(0);
  await expect(own.getByTestId('pin-button')).toBeVisible();

  const foreign = page.getByTestId('conversation-elsewhere');
  await expect(foreign).toContainText('A chat from the other site');
  await expect(foreign.getByTestId('row-site')).toContainText('Claude');
  const link = foreign.getByTestId('conversation-link');
  await expect(link).toHaveAttribute('href', 'https://claude.ai/chat/elsewhere');
  await expect(link).toHaveAttribute('target', '_blank');
  // Pinning and exporting need that site's own page, so they are not offered here.
  await expect(foreign.getByTestId('pin-button')).toHaveCount(0);
  await foreign.getByTestId('export-button').click();
  await expect(page.getByTestId('export-markdown')).toHaveCount(0);
  // It can be taken out of the folder from here.
  await page.getByTestId('move-unfiled').click();
  await expect(rows).toHaveCount(1);
  await expect(folder.getByTestId('folder-count')).toHaveText('1');

  // The other views stay this site's own.
  await page.getByTestId('view-all').click();
  await expect(page.getByTestId('conversation-elsewhere')).toHaveCount(0);
});

test('after the extension is updated, an open tab asks for a reload', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('/');
  const status = page.getByTestId('status');
  await expect(status).toHaveAttribute('data-status', 'ready', { timeout: 15_000 });

  // Reloading the extension is what an update does to a tab that is already open: the page
  // keeps the old content script, which can no longer reach the background worker.
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate('chrome.runtime.reload()').catch(() => undefined);

  // The panel stays, and the next action turns into one clear message instead of an error.
  await page.getByTestId('sync-button').click();
  await expect(status).toHaveAttribute('data-status', 'disconnected');
  await expect(page.getByTestId('panel')).toContainText('Reload this page');
  await expect(page.getByTestId('sync-button')).toBeDisabled();

  // Actions that would have failed stay quiet; the banner is the only message.
  await page.getByTestId('new-folder-button').click();
  await page.getByTestId('new-folder-input').fill('Too late');
  await page.getByTestId('new-folder-input').press('Enter');
  await expect(page.getByTestId('panel').getByRole('alert')).toHaveCount(0);

  // The button reloads the page. This browser loaded the extension from the command line and
  // does not bring it back after a reload, so the panel returning cannot be checked here;
  // that is the ordinary page-load path every other test covers.
  const reloaded = page.waitForEvent('load');
  await page.getByTestId('reload-page').click();
  await reloaded;
});

test("the panel follows the page's theme, not the computer's", async ({ context }) => {
  const page = await context.newPage();
  // The computer is in dark mode, the page is light.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const panel = page.getByTestId('panel');
  await expect(panel).toBeVisible();
  const host = page.locator('stowlet-panel');
  await expect(host).toHaveAttribute('data-theme', 'light');
  await expect(panel).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  // The page turns dark without a reload, the way a theme switch does.
  await page.evaluate(() => {
    document.body.style.background = 'oklch(0.2 0 0)';
    document.body.setAttribute('data-switched', '1');
  });
  await expect(host).toHaveAttribute('data-theme', 'dark');
  await expect(panel).toHaveCSS('background-color', 'rgb(23, 23, 23)');

  // And back to light.
  await page.evaluate(() => {
    document.body.style.background = '#f3f4f6';
  });
  await expect(host).toHaveAttribute('data-theme', 'light');
});

test('nothing is read until the first-run screen is agreed to, and it can be turned off', async ({
  context,
}) => {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate("chrome.storage.local.remove('consent')");
  /** Conversations Stowlet has stored; 0 when it has read nothing. */
  const stored = (): Promise<number> =>
    worker.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open('stowlet');
          open.onerror = () => resolve(0);
          open.onsuccess = () => {
            const db = open.result;
            if (!db.objectStoreNames.contains('conversations_meta')) {
              db.close();
              resolve(0);
              return;
            }
            const count = db
              .transaction('conversations_meta')
              .objectStore('conversations_meta')
              .count();
            count.onsuccess = () => {
              db.close();
              resolve(count.result);
            };
            count.onerror = () => resolve(0);
          };
        }),
    );

  const page = await context.newPage();
  await page.goto('/');
  const status = page.getByTestId('status');
  await expect(status).toHaveAttribute('data-status', 'needs-consent');
  const screen = page.getByTestId('consent');
  await expect(screen).toContainText('Nothing is read until you press the button below');
  await expect(screen).toContainText('chatgpt.com and claude.ai');
  await expect(screen).toContainText('a small settings file, and a check of your license key');
  // The rest of the panel is not there, and nothing was fetched or stored.
  await expect(page.getByTestId('search-input')).toHaveCount(0);
  await expect(page.getByTestId('sync-button')).toBeDisabled();
  await page.waitForTimeout(800);
  expect(await stored()).toBe(0);

  // A second tab waits too. "Not now" is not agreement: it only collapses the panel.
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByTestId('status')).toHaveAttribute('data-status', 'needs-consent');
  await other.getByTestId('consent-later').click();
  await expect(other.getByTestId('panel-toggle')).toBeVisible();
  expect(await stored()).toBe(0);
  await other.getByTestId('panel-toggle').click();
  await expect(other.getByTestId('consent')).toBeVisible();

  // Agreeing in one tab starts both.
  await page.getByTestId('consent-accept').click();
  await expect(status).toHaveAttribute('data-status', 'ready', { timeout: 15_000 });
  await expect(page.getByTestId('conversation-mock-0001')).toBeVisible();
  await expect(other.getByTestId('status')).toHaveAttribute('data-status', 'ready', {
    timeout: 15_000,
  });
  expect(await stored()).toBe(5);

  // The popup says it is on and can turn it off; the panels go back to the first-run screen.
  const popup = await context.newPage();
  await popup.goto(worker.url().replace('background.js', 'popup.html'));
  await expect(popup.getByTestId('consent-state')).toContainText('On since');
  await popup.getByTestId('consent-withdraw').click();
  await expect(popup.getByTestId('consent-state')).toContainText('Off');
  await expect(status).toHaveAttribute('data-status', 'needs-consent');
  await expect(page.getByTestId('consent')).toBeVisible();
  await expect(other.getByTestId('status')).toHaveAttribute('data-status', 'needs-consent');
});

test('one tab reads the site at a time, and progress counts the whole history', async ({
  context,
}) => {
  const first = await context.newPage();
  await first.goto('/');
  // The first index is paced, so its progress is on screen for a few seconds.
  await expect(first.getByTestId('sync-progress')).toContainText(/Indexing \d of 5 chats/, {
    timeout: 15_000,
  });

  // A second tab of the same site opened meanwhile leaves the reading to the first.
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByTestId('sync-elsewhere')).toBeVisible({ timeout: 15_000 });
  await expect(second.getByTestId('status')).toHaveAttribute('data-status', 'ready');

  // When the first is done, the second shows the result without having asked the site itself.
  await expect(first.getByTestId('status')).toHaveAttribute('data-status', 'ready', {
    timeout: 20_000,
  });
  await expect(second.getByTestId('sync-elsewhere')).toHaveCount(0);
  await second.getByTestId('search-input').fill('Sourdough');
  await expect(second.getByTestId('conversation-link')).toHaveCount(1);
});

test('turning reading off stops a first index that is still running', async ({ context }) => {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByTestId('sync-progress')).toContainText(/Indexing \d of 5 chats/, {
    timeout: 15_000,
  });
  // What the popup's button does. The paced index needs several more seconds; the panel must
  // not wait for it.
  await worker.evaluate("chrome.storage.local.remove('consent')");
  await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'needs-consent', {
    timeout: 2_000,
  });
  await expect(page.getByTestId('consent')).toBeVisible();
});
