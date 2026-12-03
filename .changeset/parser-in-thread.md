---
'@chestnutlabs/gcode-parser': minor
---

New `@chestnutlabs/gcode-parser/in-thread` entry: parse on the calling thread with everything the worker has,
meaning all dialects, `.gcode.3mf`, `.bgcode` and `{plate}`.

- `parseInThread(bytes, options)` resolves with the same `{ ir, stats, metadata }` as a worker parse. Pass
  `signal` to cancel (rejects with `CancelledError`) and `onProgress` for progress.
- `createInThreadWorker` is a stand-in for the parse worker. Pass it where a worker factory is accepted, for
  example `renderStill(bytes, { createWorker: createInThreadWorker })`. Hosts whose bundler can't emit our worker
  file, or that have no `Worker` at all, now get thumbnails for `.gcode.3mf` and `.bgcode` too.
- `createBatteriesHandlerOptions()` returns the built-in adapter set, for a custom worker built with
  `createWorkerHandler`.

The worker and the in-thread path now share one adapter list, so their results are the same: same limits, metadata,
warnings, plate handling and error codes. Two differences: in-thread, a `Uint8Array` input is not emptied, so you
can parse the same bytes again; and the parse shares the thread, so keep the default worker in interactive pages.
The default worker's output is unchanged.
