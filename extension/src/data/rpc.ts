import type { DataCallResult } from '@stowlet/shared';
import { FolderLimitError } from '@/db/constants';
import { errorKind, log } from '@/lib/log';
import type { DataApi, DataOp } from './api';

type AnyFn = (...args: unknown[]) => Promise<unknown>;

/** Errors the data layer raises on purpose. Their messages are fixed strings, safe to show. */
const SHOWABLE: ReadonlySet<string> = new Set(['Error', 'FolderLimitError']);

/**
 * Background side: runs one data call and turns the outcome into something a message can
 * carry. Never throws. A database error's own message may quote stored values, so only the
 * messages of errors the data layer raised itself cross over.
 */
export async function serveDataCall(
  api: DataApi,
  op: string,
  args: unknown[],
): Promise<DataCallResult> {
  if (!Object.hasOwn(api, op)) return { ok: false, name: 'Error', message: 'Unknown data call' };
  try {
    const fn = api[op as DataOp] as AnyFn;
    const value = await fn(...args);
    return { ok: true, value: value ?? null };
  } catch (e) {
    log.warn('data', 'call-failed', { op, kind: errorKind(e) });
    if (e instanceof FolderLimitError) {
      return { ok: false, name: e.name, message: e.message, limit: e.limit };
    }
    if (e instanceof Error && SHOWABLE.has(e.name)) {
      return { ok: false, name: e.name, message: e.message };
    }
    return { ok: false, name: errorKind(e), message: 'Something went wrong' };
  }
}

/** Rebuilds the error a failed call stands for, so callers can `catch` as if it were local. */
function revive(result: Extract<DataCallResult, { ok: false }>): Error {
  if (result.name === 'FolderLimitError' && typeof result.limit === 'number') {
    return new FolderLimitError(result.limit);
  }
  const error = new Error(result.message);
  error.name = result.name;
  return error;
}

/**
 * Content-script side: a `DataApi` whose every method is one message to the background.
 * `send` is the transport, so tests can connect it straight to `serveDataCall`.
 */
export function createRemoteData(
  send: (op: string, args: unknown[]) => Promise<DataCallResult>,
): DataApi {
  return new Proxy({} as DataApi, {
    get(_target, op) {
      if (typeof op !== 'string') return undefined;
      return async (...args: unknown[]): Promise<unknown> => {
        const result = await send(op, args);
        if (!result.ok) throw revive(result);
        return result.value ?? undefined;
      };
    },
  });
}
