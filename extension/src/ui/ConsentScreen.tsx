import { useStowlet } from '@/store/context';

/** Sentence-style list: "a", "a and b", "a, b and c". */
function listOf(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

/**
 * The first-run screen. It says what Stowlet reads, where it keeps it and what reaches
 * stowlet.app, and nothing is read until the button is pressed. Closing or collapsing the panel
 * is not agreement. Keep the wording in step with the privacy policy, and raise
 * `CONSENT_VERSION` when what is read changes.
 */
export function ConsentScreen({ sites, privacyUrl }: { sites: string[]; privacyUrl: string }) {
  const giveConsent = useStowlet((s) => s.giveConsent);
  const setPanelOpen = useStowlet((s) => s.setPanelOpen);
  return (
    <section
      aria-labelledby="stowlet-consent-title"
      data-testid="consent"
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 text-[13px] leading-5"
    >
      <h2 id="stowlet-consent-title" className="text-[15px] font-semibold">
        Before Stowlet starts
      </h2>
      <p>
        Stowlet adds folders, search and export to your chats. To do that it has to read them.
        Nothing is read until you press the button below.
      </p>

      <div>
        <h3 className="font-semibold">What it reads</h3>
        <p className="mt-0.5 text-(--g-fg-muted)">
          On {listOf(sites)}, while you are signed in: the list of your conversations (titles and
          dates) and the text of each conversation. It uses the sign-in you already have on the
          site. It never sees your password and stores no sign-in details.
        </p>
      </div>

      <div>
        <h3 className="font-semibold">Where it is kept</h3>
        <p className="mt-0.5 text-(--g-fg-muted)">
          In this browser only: your folders, tags and notes, the titles and a short preview of each
          chat, and a search index built from the text. None of it is sent to us or to anyone else.
        </p>
      </div>

      <div>
        <h3 className="font-semibold">What reaches stowlet.app</h3>
        <p className="mt-0.5 text-(--g-fg-muted)">
          Two requests only: a small settings file, and a check of your license key if you enter
          one. Neither contains anything from your chats.
        </p>
      </div>

      <p className="text-(--g-fg-muted)">
        You can turn this off again from the Stowlet icon in the toolbar. Uninstalling Stowlet
        deletes everything it stored.
      </p>

      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="consent-accept"
          onClick={() => void giveConsent()}
          className="rounded-md bg-(--g-accent) px-3 py-1.5 font-semibold text-white hover:opacity-90"
        >
          Agree and start reading my chats
        </button>
        <button
          type="button"
          data-testid="consent-later"
          onClick={() => void setPanelOpen(false)}
          className="rounded-md px-2 py-1.5 text-(--g-fg-muted) hover:bg-(--g-bg-hover)"
        >
          Not now
        </button>
      </div>
      <a
        href={privacyUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-(--g-fg-muted) underline"
      >
        Privacy policy
      </a>
    </section>
  );
}
