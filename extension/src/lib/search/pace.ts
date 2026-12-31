import type { AdapterResult } from '@stowlet/shared';

/**
 * How fast Stowlet asks a chat site for things, and what it does when the site says to slow
 * down. One policy for every site. These are starting values chosen to be gentle; none has been
 * tuned against the real sites (`docs/technical-decisions.md`, section 17).
 */
export const PACE = {
  /** Pause after a page of the conversation list. */
  listGapMs: 300,
  /** Pause after reading one conversation. */
  conversationGapMs: 1_000,
  /** Waits after "too many requests" when the site names none. After the last, the run stops. */
  rateLimitWaitsMs: [5_000, 15_000, 30_000, 60_000, 120_000],
  /** A wait the site asks for is honoured up to this; a longer one stops the run. */
  maxRetryAfterMs: 5 * 60_000,
  /** Waits after a server failure (5xx). After the last, that one request counts as failed. */
  serverErrorWaitsMs: [2_000, 8_000],
  /** Each "too many requests" doubles the pauses for the rest of the run, up to this factor. */
  maxSlowdown: 8,
} as const;

type RequestKind = 'list' | 'conversation';

export interface PacerOptions {
  /** Resolves after `ms`, or sooner when `signal` aborts. Never rejects. */
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
  signal?: AbortSignal;
  /** Called with true while waiting because the site asked to slow down, then with false. */
  onWaiting?: (waiting: boolean) => void;
}

export interface Pacer {
  /**
   * Makes one request, politely: never sooner than the pause after the request before, and
   * again after a wait when the site answers "too many requests" or fails. Returns the last
   * answer, or null when the run was stopped while waiting.
   */
  call<T>(
    kind: RequestKind,
    request: () => Promise<AdapterResult<T>>,
  ): Promise<AdapterResult<T> | null>;
}

export function createPacer(opts: PacerOptions): Pacer {
  const now = opts.now ?? Date.now;
  const { signal } = opts;
  let slowdown = 1;
  /** Earliest moment the next request may start. */
  let nextAt = 0;

  const wait = async (ms: number): Promise<boolean> => {
    if (ms > 0 && !signal?.aborted) await opts.sleep(ms, signal);
    return !signal?.aborted;
  };

  return {
    async call(kind, request) {
      const gap = kind === 'list' ? PACE.listGapMs : PACE.conversationGapMs;
      let rateLimits = 0;
      let serverErrors = 0;
      for (;;) {
        if (!(await wait(nextAt - now()))) return null;
        const result = await request();
        if (signal?.aborted) return null;
        nextAt = now() + gap * slowdown;
        if (result.ok) return result;

        const { code, retryAfterMs } = result.error;
        let pause: number | undefined;
        if (code === 'rate-limited') {
          slowdown = Math.min(slowdown * 2, PACE.maxSlowdown);
          pause = retryAfterMs ?? PACE.rateLimitWaitsMs[rateLimits];
          rateLimits += 1;
        } else if (code === 'server-error') {
          pause = retryAfterMs ?? PACE.serverErrorWaitsMs[serverErrors];
          serverErrors += 1;
        }
        // Not something waiting helps with, out of tries, or asked to wait longer than is
        // reasonable while a page is open: the caller decides what the failure means.
        if (pause === undefined || pause > PACE.maxRetryAfterMs) return result;
        if (rateLimits > PACE.rateLimitWaitsMs.length) return result;
        if (serverErrors > PACE.serverErrorWaitsMs.length) return result;

        opts.onWaiting?.(true);
        const goOn = await wait(pause);
        opts.onWaiting?.(false);
        if (!goOn) return null;
        nextAt = now() + gap * slowdown;
      }
    },
  };
}
