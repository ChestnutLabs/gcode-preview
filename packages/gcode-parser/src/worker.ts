/**
 * Web Worker entry — BATTERIES-INCLUDED (DD-003 §4.4 option (a); DD-005 §4.5).
 *
 * Consumers' bundlers (Vite/webpack/Rollup) bundle this file automatically via
 * `new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })`
 * in `session.ts`. All logic lives in the transport-agnostic `worker-core`;
 * this entry composes it with the shared built-in adapter set
 * (`batteries.ts`, also behind `@chestnutlabs/gcode-parser/in-thread`, #612).
 * Size-sensitive consumers use `worker-slim.ts`; custom adapters use a
 * consumer-supplied worker entry calling
 * `createWorkerHandler(post, { dialects: createDialectRunner([...]) })`.
 */
import { createBatteriesHandlerOptions } from './batteries.js';
import { createWorkerHandler, type PostFn } from './worker-core.js';
import type { WorkerRequest } from './protocol.js';

declare const self: {
  postMessage(msg: unknown, transfer?: ArrayBuffer[]): void;
  onmessage: ((ev: { data: unknown }) => void) | null;
};

const post: PostFn = (msg, transfer) => self.postMessage(msg, transfer);
const handle = createWorkerHandler(post, createBatteriesHandlerOptions());
self.onmessage = (ev) => handle(ev.data as WorkerRequest);
