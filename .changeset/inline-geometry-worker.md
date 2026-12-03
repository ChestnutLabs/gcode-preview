---
'@chestnutlabs/gcode-renderer-three': minor
'@chestnutlabs/toolpath-core': minor
---

New `@chestnutlabs/gcode-renderer-three/inline-worker` entry: `createInlineGeometryWorker()` is a geometry-pool worker factory that works in any bundler, including esbuild and plain Rollup, which do not emit the `new URL('./geometry-worker.js', import.meta.url)` worker the default factory relies on. Pass it as `createGeometryWorker`. It needs `worker-src blob:` under a Content-Security-Policy; if the worker can't start, the renderer builds the tubes serially, as before. The worker file is also exported as `@chestnutlabs/gcode-renderer-three/geometry-worker` for consumers who bundle it themselves. `toolpath-core` registers the new error code `E_WORKER_UNAVAILABLE` (a `fault` in `classifyError`), thrown when the inline worker cannot start.
