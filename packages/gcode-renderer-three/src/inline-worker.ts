/**
 * `@chestnutlabs/gcode-renderer-three/inline-worker`: a geometry-pool worker factory that needs no bundler
 * support for `new URL('./geometry-worker.js', import.meta.url)`.
 *
 * {@link createBrowserGeometryWorker} (the default in a browser) points a Worker at a sibling file, which only
 * Vite and webpack 5 emit; esbuild, plain Rollup and most hand-rolled pipelines leave the URL unresolved and the
 * worker 404s. This factory instead builds the worker from a bundled source string (about 3.3 KB: the geometry
 * kernel has no `three` and no other dependency), so it works in any bundler, or none.
 *
 * CSP: the worker is a `blob:` URL, so a page that sets `worker-src` (or `child-src` / `script-src` as the
 * fallback) must allow `blob:`. A page that blocks it may make {@link createInlineGeometryWorker} throw `E_WORKER_UNAVAILABLE`,
 * or may let the worker fail asynchronously (browsers enforce CSP when the worker script is fetched, after the
 * constructor returns); either way the renderer builds the tubes serially, with a `pool→serial-tubes` disclosure.
 *
 * This is not the default and lives on its own subpath so the string stays out of every other bundle.
 */
import type { GeometryWorkerLike } from './geometry-pool.js';
import { GEOMETRY_WORKER_SOURCE } from './geometry-worker-source.js';

/**
 * Thrown by {@link createInlineGeometryWorker} when this host cannot run a blob worker (no `Worker` / `Blob` /
 * `URL.createObjectURL`, or the browser refused it, typically a CSP `worker-src` without `blob:`). Carries the stable
 * `code` `E_WORKER_UNAVAILABLE` for consumer branching (`classifyError` calls it a `fault`: the host cannot run it, the
 * file is fine).
 */
export class WorkerUnavailableError extends Error {
  readonly code = 'E_WORKER_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'WorkerUnavailableError';
  }
}

/**
 * Create one geometry worker from the bundled source. Pass it as `createGeometryWorker` (to `renderStill`, or in
 * a controller's `rendererOptions`). Each call makes its own Worker; `terminate()` also revokes the blob URL.
 *
 * @throws {@link WorkerUnavailableError} if `Worker`, `Blob` or `URL.createObjectURL` is missing (a non-browser host), or the browser refuses
 *   the blob worker.
 */
export function createInlineGeometryWorker(): GeometryWorkerLike {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new WorkerUnavailableError(
      'createInlineGeometryWorker needs a browser-class host with Worker, Blob and URL.createObjectURL; ' +
        'pass your own createGeometryWorker here.'
    );
  }
  const url = URL.createObjectURL(new Blob([GEOMETRY_WORKER_SOURCE], { type: 'text/javascript' }));
  let worker: Worker;
  try {
    worker = new Worker(url);
  } catch (err) {
    URL.revokeObjectURL(url);
    throw new WorkerUnavailableError(
      `createInlineGeometryWorker could not start a blob: worker (a CSP worker-src without blob: blocks it): ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
  const terminate = worker.terminate.bind(worker);
  const handle = worker as unknown as GeometryWorkerLike;
  handle.terminate = () => {
    terminate();
    URL.revokeObjectURL(url);
  };
  return handle;
}
