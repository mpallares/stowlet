import type { Metadata } from 'next';
import { PageShell } from '@/components/PageShell';
import {
  CHROME_WEB_STORE_URL,
  FREE_CONTENT_RESULTS,
  FREE_FOLDER_LIMIT,
  SITE_NAME,
  SUPPORT_EMAIL,
  mailto,
} from '@/config';

export const metadata: Metadata = {
  title: 'Support',
  description: `Installing ${SITE_NAME}, entering a license key, fixing a missing panel, export formats and refunds.`,
  alternates: { canonical: '/support' },
};

export default function SupportPage() {
  return (
    <PageShell prose>
      <h1>Support</h1>
      <p>
        Answers to the usual questions. If yours is not here, email{' '}
        <a href={mailto(`${SITE_NAME} support`)}>{SUPPORT_EMAIL}</a>. Include your Chrome version
        and which site you were on; never paste chat content into the email.
      </p>

      <h2>Installing</h2>
      <ol>
        <li>
          Open the{' '}
          <a href={CHROME_WEB_STORE_URL} target="_blank" rel="noopener noreferrer">
            Chrome Web Store listing
          </a>{' '}
          and click <strong>Add to Chrome</strong>.
        </li>
        <li>
          Chrome shows the two sites the extension can access, chatgpt.com and claude.ai. Accept.
        </li>
        <li>
          Open or reload chatgpt.com or claude.ai. The {SITE_NAME} panel opens on the right edge.
          Its close button collapses it to a small drawer tab; click the tab to open it again.
        </li>
        <li>
          The first time, the panel explains what {SITE_NAME} reads and where it keeps it. Nothing
          is read until you press <strong>Agree and start reading my chats</strong>. You only do
          this once, for both sites.
        </li>
      </ol>
      <p>
        {SITE_NAME} is built and tested for Chrome. Other Chromium-based browsers that install from
        the Chrome Web Store may work but have not been tested. Firefox and Safari are not
        supported.
      </p>

      <h2>Finding and entering your license key</h2>
      <p>
        After checkout, the thank-you page shows your license key. Paddle also emails you a receipt
        and we email you the key separately, to the address you used at checkout. The key looks like
        a long string of letters, digits and dashes.
      </p>
      <ol>
        <li>
          Click the {SITE_NAME} icon in the Chrome toolbar. If it is hidden, click the puzzle-piece
          icon and pin it.
        </li>
        <li>Paste the key into the license field and click Save.</li>
        <li>
          The popup shows whether the key was accepted, and the panel switches to Pro. If it still
          shows the {FREE_FOLDER_LIMIT}-folder limit, reload the chat site.
        </li>
      </ol>
      <p>
        The key is stored in Chrome&apos;s synced extension storage, so other Chrome profiles signed
        in with the same Google account pick it up on their own. If you lost the email, write to
        support with the email address you used at checkout.
      </p>

      <h2>The panel disappeared or shows &quot;needs an update&quot;</h2>
      <p>
        ChatGPT and Claude change their pages often. When that happens the extension stops reading
        conversations rather than guessing, and the panel shows a notice. Folders and anything
        already indexed keep working. Try these in order:
      </p>
      <ol>
        <li>
          <strong>Reload</strong> the tab. The sites sometimes load in a state the extension cannot
          attach to.
        </li>
        <li>
          <strong>Update</strong>: go to <code>chrome://extensions</code>, turn on Developer mode,
          click <strong>Update</strong>. Chrome checks for extension updates only every few hours by
          itself.
        </li>
        <li>
          <strong>Report</strong>: if the newest version still shows the notice, email{' '}
          <a href={mailto(`${SITE_NAME} needs an update`)}>{SUPPORT_EMAIL}</a> with the site name,
          the extension version (shown on <code>chrome://extensions</code>) and what the panel says.
          We fix these as a priority.
        </li>
      </ol>
      <p>
        If the panel is missing entirely with no notice, check that the extension is enabled on{' '}
        <code>chrome://extensions</code> and that the site access setting there still includes the
        site you are on.
      </p>

      <h2>Export formats</h2>
      <ul>
        <li>
          <strong>Markdown (.md)</strong>: the title as a heading, a short list with the source,
          dates, message count and your tags, your note if there is one, then each message under a
          heading naming the speaker. Pastes cleanly into Obsidian, Notion or any editor.
        </li>
        <li>
          <strong>JSON (.json)</strong>: the export date, the source, your tags and note, and the
          conversation with its title, timestamps and an array of messages, each with{' '}
          <code>role</code>, <code>text</code> and <code>ts</code> (the time in milliseconds). For
          scripts and backups. Pro only.
        </li>
      </ul>
      <p>
        Files go to your normal Chrome downloads folder. The file name is the export date followed
        by the chat title, shortened and made safe for file systems. Free exports one chat at a time
        as Markdown; bulk export of a whole folder is a Pro feature.
      </p>

      <h2>Search</h2>
      <p>
        Search looks in titles and inside messages. Free shows every title match and the first{' '}
        {FREE_CONTENT_RESULTS} matches from inside your chats, with a count of the rest. Pro shows
        the best 50 for each search and lets you tag chats and add notes. The index is built once
        you have agreed on the first-run screen, starting with your most recent chats, and the panel
        shows how far it is. It reads one conversation at a time with a pause in between, at most
        one a second, so a long history takes a while: a thousand chats need at least a quarter of
        an hour, with the chat site open in a tab. You can keep using the site and the panel
        meanwhile, and titles can be searched as soon as they are listed. If you close the tab, it
        carries on from where it stopped the next time you open the site.
      </p>
      <p>
        After that, each time you open or reload a chat site Stowlet looks for new and changed
        chats. A chat you have just started appears a few seconds after you open it. Chats you
        deleted on the site disappear from Stowlet within a day, or at once when you press the Sync
        button in the panel.
      </p>
      <p>
        If the panel says the site is limiting how fast Stowlet can read, nothing is wrong: the site
        asked for a pause and Stowlet stopped. Indexing continues the next time you open the site,
        or when you press Sync a few minutes later.
      </p>

      <h2>Refunds</h2>
      <p>
        Within 14 days of your first payment on any plan, or of an annual renewal, email{' '}
        <a href={mailto(`${SITE_NAME} refund`)}>{SUPPORT_EMAIL}</a> with the order number from your
        Paddle receipt. Monthly renewals are not refunded; cancel before the next one instead. The
        refund is issued through Paddle to the original payment method. Once it is approved, that
        purchase no longer unlocks Pro and, if it was a subscription, the subscription is cancelled.
      </p>

      <h2>Managing or cancelling a subscription</h2>
      <p>
        Open <a href="/account">Manage your purchase</a> and enter your license key. You are taken
        to the billing portal run by Paddle, where you can change your payment method, cancel and
        download invoices. After you cancel, Pro stays on until the end of the period you have paid
        for.
      </p>

      <h2>Removing your data</h2>
      <p>
        To stop {SITE_NAME} reading your chats without removing it, click its icon in the Chrome
        toolbar and choose <strong>Stop reading my chats</strong>. What is already stored stays. To
        delete it, uninstall the extension from <code>chrome://extensions</code>. Chrome deletes the
        folders, index and settings with it. If you bought a license, we also hold a license record;
        email us to have it deleted, as the <a href="/privacy">privacy policy</a> describes.
      </p>

      <h2>Contact</h2>
      <p>
        <a href={mailto(`${SITE_NAME} support`)}>{SUPPORT_EMAIL}</a>
        {/* TODO: a contact form would go here; using mailto on purpose until there is a backend. */}
      </p>
    </PageShell>
  );
}
