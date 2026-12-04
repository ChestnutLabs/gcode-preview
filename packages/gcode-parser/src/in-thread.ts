/**
 * In-thread parsing with the batteries-included composition (#612a) —
 * `@chestnutlabs/gcode-parser/in-thread`.
 *
 * Runs the SAME handler and the SAME adapter set as the Web Worker entry (`worker.ts`), on the calling
 * thread: all dialects, `.gcode.3mf`, `.bgcode`, `{plate}`, limits, metadata, warnings and cooperative
 * cancellation are identical by construction. Meant for hosts without a usable module Worker (a
 * thumbnail sidecar, a test, a Node host) — the parse yields cooperatively but still shares the thread,
 * so interactive UIs should keep the default worker.
 *
 * Differences from a real worker, by design:
 * - Nothing is transferred or cloned. A `Uint8Array` input stays readable after the parse (a real worker
 *   empties it); messages are passed by reference.
 * - `terminate()` cannot kill running work: it cancels the active parse cooperatively and drops every
 *   later response.
 */
import { createBatteriesHandlerOptions } from './batteries.js';
import { createWorkerHandler } from './worker-core.js';
import { CancelledError, GcodeParseSession, type ParseProgress, type WorkerLike } from './session.js';
import { PROTOCOL_VERSION, type ParseInputWire, type WireParseOptions, type WorkerRequest } from './protocol.js';
import type { ParseResult } from './parse.js';

export { createBatteriesHandlerOptions } from './batteries.js';

/** A macrotask, like a worker message hop (setTimeout exists in browsers, workers and Node). */
const later = (fn: () => void): void => {
  setTimeout(fn, 0);
};

/**
 * A {@link WorkerLike} that runs the batteries-included parse handler on the calling thread. Pass it
 * wherever a worker factory is accepted: `new GcodeParseSession({ worker: createInThreadWorker })` or
 * `renderStill(bytes, { createWorker: createInThreadWorker })`.
 *
 * Requests and responses each cross one macrotask, so ordering matches a real worker. A throw inside
 * the handler becomes an `error` response for that parse (and a fresh handler serves the next one); a throw from `onmessage` is reported through
 * `onerror` (a session settles the parse as `E_WORKER_CRASHED`). Neither escapes as an uncaught error.
 */
export function createInThreadWorker(): WorkerLike {
  let terminated = false;
  let lastParseId: number | null = null;
  const deliver = (data: unknown): void => {
    later(() => {
      if (terminated) return;
      try {
        worker.onmessage?.({ data });
      } catch (err) {
        if (!terminated) worker.onerror?.(err);
      }
    });
  };
  const createHandle = (): ((msg: WorkerRequest) => void) =>
    createWorkerHandler((msg) => deliver(msg), createBatteriesHandlerOptions());
  let handle = createHandle();
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(msg: unknown): void {
      later(() => {
        if (terminated) return;
        let id = -1;
        try {
          // Inside the try: a hostile message can throw from a getter while it is read.
          const req = msg as Partial<WorkerRequest> | null;
          if (typeof req?.id === 'number') {
            id = req.id;
            if (req.type === 'parse') lastParseId = id;
          }
          handle(msg as WorkerRequest);
        } catch (err) {
          // A synchronous throw can leave the handler marked busy (a real worker would crash instead):
          // start a fresh one so the next parse is served, and answer this one with an error.
          handle = createHandle();
          deliver({
            v: PROTOCOL_VERSION,
            type: 'error',
            id,
            error: { code: 'E_INTERNAL', message: err instanceof Error ? err.message : String(err) }
          });
        }
      });
    },
    terminate(): void {
      // Stop the running parse at its next cooperative check (a no-op when none runs); its responses,
      // and everything posted from now on, are dropped.
      handle({ v: PROTOCOL_VERSION, type: 'cancel', id: lastParseId ?? -1 });
      terminated = true;
    }
  };
  return worker;
}

/** Structural `AbortSignal` (the package builds without DOM types; a real AbortSignal fits). */
export interface AbortSignalLike {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

export interface ParseInThreadOptions extends WireParseOptions {
  /** Aborting rejects with `CancelledError` (carrying the partial IR when `partialOnCancel` is set). */
  signal?: AbortSignalLike;
  /** Throttled progress (~100 ms). If it throws, the parse is cancelled and the promise rejects with that error. */
  onProgress?: (p: ParseProgress) => void;
}

/**
 * Parse on the calling thread with the batteries-included composition and resolve with the same
 * `{ ir, stats, metadata }` the worker path delivers. Rejections are the session's errors
 * (`ParseSessionError` with the worker path's codes; `CancelledError` on abort).
 *
 * Progressive-preview partials are off unless `partialPreview` is set (nothing here listens to them).
 * `null` options, and a `null` `signal` / `onProgress` / `partialPreview`, mean "not set".
 */
export async function parseInThread(
  input: ParseInputWire,
  options: ParseInThreadOptions | null = {}
): Promise<ParseResult> {
  const { signal, onProgress, ...opts } = options ?? {};
  if (signal?.aborted === true) throw new CancelledError('parse cancelled');
  if (opts.partialPreview == null) opts.partialPreview = false;
  const session = new GcodeParseSession({ worker: createInThreadWorker });
  let callbackError: { err: unknown } | null = null;
  if (typeof onProgress === 'function') {
    session.onProgress((p) => {
      if (callbackError !== null) return;
      try {
        onProgress(p);
      } catch (err) {
        callbackError = { err };
        session.cancel();
      }
    });
  }
  const onAbort = (): void => session.cancel();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    let result: ParseResult;
    try {
      result = await session.parse(input, opts);
    } catch (err) {
      if (callbackError !== null) throw (callbackError as { err: unknown }).err;
      throw err;
    }
    if (callbackError !== null) throw (callbackError as { err: unknown }).err;
    return result;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    // Every exit (result, rejection, abort, a throwing onProgress) releases the session and its stand-in.
    session.dispose();
  }
}
