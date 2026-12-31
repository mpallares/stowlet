// DRAFT FOR LEGAL REVIEW. Not reviewed by a lawyer. Check the GDPR section, the
// controller identity and the retention statements before publishing.
import type { Metadata } from 'next';
import { PageShell } from '@/components/PageShell';
import {
  COMPANY_COUNTRY,
  COMPANY_NAME,
  PRIVACY_LAST_UPDATED,
  SITE_NAME,
  SUPPORT_EMAIL,
} from '@/config';

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: `What the ${SITE_NAME} extension stores, what it sends, and the permissions it asks for.`,
  alternates: { canonical: '/privacy' },
};

export default function PrivacyPage() {
  return (
    <PageShell prose>
      <h1>Privacy policy</h1>
      <p>
        Last updated {PRIVACY_LAST_UPDATED}. This policy covers the {SITE_NAME} Chrome extension and
        this website, both operated by {COMPANY_NAME}, a self-employed individual based in{' '}
        {COMPANY_COUNTRY} (&quot;we&quot;).
      </p>
      <p>
        The short version: the extension works inside your browser and reads nothing until you agree
        on its first-run screen. It never sends your chats, their titles, your folders or your notes
        to us or to anyone else. Two requests reach us from the extension: a small configuration
        file, and your license key if you have one (when you enter it, and about once a day
        afterwards to confirm it is still valid). If you buy a license, we also hold a small
        purchase record, described below.
      </p>

      <h2>Your agreement comes first</h2>
      <p>
        The first time the {SITE_NAME} panel opens on a chat site, it shows a screen that says what
        the extension will read, where it keeps it and what reaches this website. Until you press
        the button on that screen, the extension asks the chat site for nothing about your
        conversations and stores nothing about them. Closing the panel or choosing &quot;Not
        now&quot; is not agreement. Before you agree, the only thing the extension looks at on the
        page is its colours, so that the panel matches a light or dark theme.
      </p>
      <p>
        You can withdraw at any time: click the {SITE_NAME} icon in the Chrome toolbar and choose
        &quot;Stop reading my chats&quot;. The extension then stops reading and shows the first
        screen again. What it already stored stays until you uninstall it. If a later version reads
        something that screen did not describe, it asks again.
      </p>

      <h2>What the extension reads</h2>
      <p>After you agree, and only on chatgpt.com and claude.ai while you are signed in:</p>
      <ul>
        <li>
          <strong>The list of your conversations</strong>: their titles, identifiers and dates.
        </li>
        <li>
          <strong>The text of each conversation</strong>, with who said what and when. Images, files
          and other attachments are not read.
        </li>
        <li>
          <strong>On chatgpt.com, a short-lived access token.</strong> The site gives its own pages
          this token and expects it with each request. The extension reads it and sends it back to
          chatgpt.com, as the site itself does. It is held in memory for up to ten minutes, never
          stored and never sent anywhere else.
        </li>
        <li>
          <strong>On claude.ai, the workspaces your account belongs to</strong> and one cookie that
          names the workspace in use, to know where your conversations are. No other cookie is read.
        </li>
        <li>
          <strong>The address of the page</strong>, to know which conversation is open, and the
          links in the site&apos;s own sidebar if the list cannot be loaded any other way.
        </li>
      </ul>
      <p>
        These requests go from the page to the chat provider you are using, with the session you are
        already signed into. They do not go to us. The extension never sees your password.
      </p>

      <h2>What the extension stores, and where</h2>
      <p>
        Everything below is stored in the extension&apos;s own storage in your Chrome profile
        (IndexedDB and <code>chrome.storage</code>), separate from the chat sites&apos; storage. We
        cannot read it.
      </p>
      <ul>
        <li>
          <strong>Folders, pins, tags and notes</strong> you create: their names and colours, which
          conversation belongs to which folder, and the text of your notes.
        </li>
        <li>
          <strong>Conversation metadata</strong>: the title, the site (ChatGPT or Claude), the
          conversation identifier, the created and last-modified times, the number of messages and a
          short preview, which is the beginning of your first message.
        </li>
        <li>
          <strong>A search index</strong> built from the text of your conversations, so that search
          can match message content. The index is derived from your chats and stays on your device.
        </li>
        <li>
          <strong>Your license key</strong> and the resulting plan (free or Pro), in{' '}
          <code>chrome.storage.sync</code>. Chrome may sync this small value between your own
          signed-in Chrome profiles; that is Chrome&apos;s feature and is governed by Google&apos;s
          privacy policy.
        </li>
        <li>
          <strong>Small settings</strong>: a cached copy of the configuration file described below,
          whether the panel was last open or closed, the date you agreed on the first-run screen,
          when each site&apos;s list of conversations was last read in full, and a marker of when
          your data last changed so that other open tabs can catch up.
        </li>
      </ul>
      <p>What you type into the search box is not stored.</p>

      <h2>What the extension sends to us</h2>
      <h3>License validation</h3>
      <p>
        When you enter a license key in the extension, the key is sent to our license service on
        this website to check that it is valid and which plan it belongs to. While a key is stored,
        the extension repeats that check about once a day, so that a subscription that has ended
        stops unlocking Pro. The request carries the key and nothing else: no chat content, titles,
        folder names or browsing history. Like any web request, it reaches our hosting provider with
        your IP address. Payments themselves are handled by our payment provider, Paddle, under its
        own privacy policy.
      </p>
      <h3>Configuration file</h3>
      <p>
        The extension downloads a small static JSON file from this website when it is installed or
        updated and when the browser starts, and otherwise at most every six hours. This happens
        whether or not you have agreed on the first-run screen, because the request carries nothing
        about you or your chats. The file lists which chat apps are currently supported and may
        contain a short notice to show in the panel. It is an ordinary web request to our hosting
        provider, which may log your IP address and user agent in standard server logs. The file is
        configuration only, never code.
      </p>
      <p>There is no analytics, no telemetry, no crash reporting and no advertising.</p>

      <h2>Chrome permissions and why each exists</h2>
      <table>
        <thead>
          <tr>
            <th>Permission</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>storage</code>
            </td>
            <td>
              Save your license key, the plan it unlocks, the configuration cache, your agreement
              and whether the panel is open.
            </td>
          </tr>
          <tr>
            <td>
              <code>https://chatgpt.com/*</code>
            </td>
            <td>
              Show the panel on ChatGPT and read your ChatGPT conversations from inside that page.
            </td>
          </tr>
          <tr>
            <td>
              <code>https://claude.ai/*</code>
            </td>
            <td>
              Show the panel on Claude and read your Claude conversations from inside that page.
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        The extension does not request access to all websites, tabs, history, cookies on other
        sites, downloads or the clipboard. Exports are saved through a normal browser download that
        you trigger.
      </p>

      <h2>What we hold about you</h2>
      <p>
        If you never buy a license and never email us, we hold nothing about you. We have no access
        to your conversations in any case.
      </p>
      <ul>
        <li>
          <strong>A license record, if you buy.</strong> It is the license key, the email address
          you bought with, and the state of your purchase: which plan, whether a subscription is
          active, cancelled or refunded, and the Paddle identifiers that link them. We receive it
          from Paddle when you buy and keep it in our database. We use the email address once, to
          send you the key. We never see your card details.
        </li>
        <li>
          <strong>Your messages, if you email us.</strong> We receive your email address and
          whatever you write, and use them to answer you.
        </li>
      </ul>
      <p>
        We keep a license record until you ask us to delete it, because a license has to keep
        working. Paddle keeps its own payment and tax records under its own obligations.
      </p>

      <h2>Who else handles this data</h2>
      <p>
        We do not sell personal data and do not share it for advertising. We use the following
        providers to run the service, and each receives only what its job needs:
      </p>
      <ul>
        <li>
          <strong>Paddle</strong> sells the license as merchant of record and holds your payment
          details and purchase history under its own privacy policy.
        </li>
        <li>
          <strong>Resend</strong> delivers the email containing your license key, so it receives
          your email address and that message.
        </li>
        <li>
          <strong>Neon</strong> hosts the database holding license records, in the United States.
        </li>
        <li>
          <strong>Vercel</strong> hosts this website and the license service, and keeps the access
          logs mentioned below.
        </li>
        <li>
          <strong>Google</strong> (Google Workspace) hosts our support mailbox, so it holds the
          emails you send us and our replies.
        </li>
      </ul>
      <p>
        Some of these providers process data outside the European Economic Area, including in the
        United States.
      </p>

      <h2>This website</h2>
      <p>
        This site loads no fonts or analytics, and we set no cookies of our own. After a purchase,
        your browser tab remembers the order reference until you close it, so the thank-you page can
        show your license key. Our hosting provider may keep standard access logs (IP address, user
        agent, requested URL) for a limited time for security and operations.
      </p>
      <p>
        There is one third-party script. The home page loads Paddle.js from our payment provider,
        Paddle, to show prices for your country and to open the checkout. To do that Paddle receives
        your IP address, and it may set cookies or use browser storage that it needs to run the
        checkout and prevent fraud. The checkout itself is an overlay served by Paddle, and what you
        type into it goes to Paddle under its own privacy policy, not to us. The other pages of this
        site, including this one, do not load it.
      </p>

      <h2>How to delete everything</h2>
      <p>
        To stop the extension reading without removing it, use &quot;Stop reading my chats&quot; in
        its toolbar popup. To delete what it stored, uninstall the extension. Chrome removes the
        extension&apos;s IndexedDB database and its <code>chrome.storage</code> data at that point.
        If Chrome sync is on, the license-key value in <code>chrome.storage.sync</code> is removed
        from the synced set as well. To delete your license record and the purchase record
        associated with your email, contact us: we will delete the former and relay the request for
        the latter to Paddle.
      </p>

      <h2>Your rights</h2>
      <p>
        If you are in the European Economic Area, the United Kingdom or another jurisdiction with
        similar law, you have the right to access, correct, export and erase personal data we hold
        about you, to restrict or object to its processing, and to complain to your supervisory
        authority. In practice the only such data is your license record and any email you have sent
        us. Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> and we will respond
        within 30 days.
      </p>
      <p>
        The legal basis for processing the license key and the license record is performance of the
        contract you entered when buying a license. For answering your emails and for the access
        logs our host keeps, it is our legitimate interest in supporting customers and keeping the
        service secure. The controller is {COMPANY_NAME}, based in {COMPANY_COUNTRY}; contact
        details are below.
      </p>

      <h2>Children</h2>
      <p>The extension and this site are not directed at children under 16.</p>

      <h2>Chrome Web Store Limited Use disclosure</h2>
      <p>
        {SITE_NAME}&apos;s use of information received from Chrome APIs and from the websites it has
        permission to access adheres to the Chrome Web Store User Data Policy, including the Limited
        Use requirements. Specifically: the extension only uses the data it accesses to provide the
        user-facing features described on this site; it does not transfer that data to anyone except
        as necessary to provide those features (the license check), to comply with applicable law,
        or as part of a merger or acquisition with prior notice; it does not use the data for
        advertising; and it does not allow humans to read it.
      </p>

      <h2>Changes</h2>
      <p>
        If this policy changes, the date at the top changes with it. Material changes will also be
        mentioned in the extension&apos;s release notes on the Chrome Web Store.
      </p>

      <h2>Contact</h2>
      <p>
        {COMPANY_NAME}, {COMPANY_COUNTRY}. <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
      </p>
    </PageShell>
  );
}
