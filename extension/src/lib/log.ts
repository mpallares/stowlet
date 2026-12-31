/**
 * Tiny logger. Rule: never pass chat text (titles, messages) here. Only codes,
 * counts and ids. Everything is prefixed so it can be filtered in DevTools.
 */
type Meta = Record<string, string | number | boolean | null | undefined>;

const PREFIX = '[stowlet]';

/** As text, because Chrome's extension error page shows an object only as "[object Object]". */
const text = (meta?: Meta): string => (meta ? JSON.stringify(meta) : '');

export const log = {
  info(scope: string, event: string, meta?: Meta): void {
    console.info(PREFIX, scope, event, text(meta));
  },
  warn(scope: string, event: string, meta?: Meta): void {
    console.warn(PREFIX, scope, event, text(meta));
  },
  /** Pass only `error.name`/code, never `error.message` from fetch bodies. */
  error(scope: string, event: string, meta?: Meta): void {
    console.error(PREFIX, scope, event, text(meta));
  },
};

/** Safe summary of an unknown thrown value for logs. */
export function errorKind(e: unknown): string {
  if (e instanceof Error) return e.name;
  return typeof e;
}
