---
title: Workers, streaming & performance
group: Concepts
category: Concepts
---

# Workers, streaming & performance

## Off the main thread by default

Parsing runs in a **Web Worker** so a large file never blocks the UI. The adapters create the
worker for you; the low-level entry point is **`GcodeParseSession`** (`@chestnutlabs/gcode-parser`),
a session client that speaks a small versioned protocol to the worker.

## Streaming & progressive preview

Input is **streamed** into the parser, and the renderer can append geometry as it arrives — so a
large print shows a growing preview (time-to-first-paint) rather than a spinner until the whole file
is parsed. The session reports progress as it goes.

<p><video autoplay loop muted playsinline width="640" poster="https://chestnutlabs.github.io/gcode-preview/media/viewer-benchy-tubes.png" style="max-width:100%;border-radius:8px;border:1px solid var(--color-accent)"><source src="https://chestnutlabs.github.io/gcode-preview/media/layer-buildup.webm" type="video/webm"></video></p>

The **`progressivePreview`** prop chooses how that stream is presented (3D):

- **`'lines'`** (default) — show the growing line preview as it parses, then swap in the final build.
  Fast visual feedback; best when a quick "it's working" signal matters more than a single reveal.
- **`'hold'`** — keep reporting progress (drive your own bar from the `parse-progress` bytes), but
  show nothing until the finished, correctly-coloured model is ready, then reveal it in one pass. Use
  this when the streamed preview would render before the file's own colours are known and read as
  "rendering twice."
- **`'off'`** — no built-in preview at all; you supply your own loading treatment until the model is
  ready.

`progressivePreview` only affects what shows *while parsing* — it never changes the final image or its
quality.

## Bounded by design

Untrusted input is treated as untrusted. The parser enforces **resource limits** — maximum input
bytes, maximum segments, and a cumulative allocation budget — and returns a **structured, bounded
partial result** when a limit is hit (with a `stopReason`) instead of hanging or crashing. The
limits you pass are checked too: each must be a non-negative integer, and anything else (`NaN`,
`Infinity`, a negative number, a fraction) throws a `ParseOptionError` with `code: 'E_PARSE_OPTION'`
before parsing starts. There is no "unlimited" value; pass a large integer instead. An
adversarial-input corpus exercises these paths in CI. Container extraction (`.gcode.3mf`) is
likewise hardened against zip-bombs and path traversal.

## The batteries worker, and the escape hatch

- **Default (zero setup):** the adapters build the *batteries* worker — every supported dialect
  adapter plus `.gcode.3mf` support — via the bundler-native `new Worker(new URL(...))` pattern.
  Vite resolves it out of the box.
- **Custom:** pass **`createWorker`** for a slim build, custom dialect adapters, other bundlers, or
  strict-CSP environments. Both paths are first-class.
- **No worker at all:** `@chestnutlabs/gcode-parser/in-thread` parses on the calling thread with the same
  batteries set, limits, warnings and error codes, for hosts with no usable module Worker (a thumbnail
  sidecar, tests, Node). `parseInThread(bytes, options)` returns the same result as a worker parse, and
  `createInThreadWorker` goes anywhere a worker factory is accepted. It still shares the thread, so
  interactive pages should keep the default worker. See the
  [parser README](https://github.com/ChestnutLabs/gcode-preview/blob/dev/packages/gcode-parser/README.md#workers).

## Parallel tube building without bundler worker support

The geometry pool's worker is a file next to the renderer package, found with
`new URL('./geometry-worker.js', import.meta.url)`. Whether your bundler ships that file decides whether the pool
can start:

| Bundler | Default factory (`new URL` worker) | `createInlineGeometryWorker` |
| --- | --- | --- |
| Vite | Works: emits the worker file | Works |
| webpack 5 | Works: emits the worker file | Works |
| esbuild | The worker 404s: the URL is left unresolved | Works |
| Rollup (no worker plugin) | The worker 404s: the URL is left unresolved | Works |

When it can't start, nothing breaks. The renderer builds the same tubes on the main thread and says so in its
build disclosures (`pool→serial-tubes`). To keep the parallel build on esbuild or Rollup, pass the inline factory:

```ts
import { createInlineGeometryWorker } from '@chestnutlabs/gcode-renderer-three/inline-worker';

// The interactive viewer: the components' rendererOptions, or renderer on the lower-level APIs
// <GcodePreview rendererOptions={{ createGeometryWorker: createInlineGeometryWorker }} />
// createPreviewController({ renderer: { createGeometryWorker: createInlineGeometryWorker }, ... })
// renderStill({ createGeometryWorker: createInlineGeometryWorker, ... })
// new ToolpathRenderer({ createGeometryWorker: createInlineGeometryWorker, ... })
```

`null` or no value keeps the default factory, and `geometryConcurrency: 'off'` makes no workers at all. The
[adapters guide](adapters.md#renderer-options) lists every `rendererOptions` key.

It carries the worker as a small string (about 3.3 KB). The worker is a `blob:` URL, so a page with a
Content-Security-Policy needs `worker-src blob:`, or `blob:` in the `child-src` / `script-src` fallback. Without it,
`createInlineGeometryWorker` may throw `WorkerUnavailableError` (`code: 'E_WORKER_UNAVAILABLE'`), or the worker may fail
asynchronously (browsers check the CSP when the worker script is fetched, after the constructor returns). Either way the
renderer falls back to the main-thread build above. To ship the worker file yourself, import
`@chestnutlabs/gcode-renderer-three/geometry-worker`.

## Rendering performance

The Three.js renderer keeps interactions cheap: **layer chunks** with decimation disclosure, layer
clip and segment scrub as **draw-range** updates (no geometry rebuilds), tube-or-line geometry with
automatic quality fallback, per-file build plates, and WebGL context-loss recovery. Pair a bounded
parse with draw-range navigation and even very large toolpaths stay responsive.

| Tubes | Lines |
|---|---|
| ![The calicat as lit 3D extrusion tubes](../media/render-tubes.png) | ![The calicat as flat single-pixel toolpath lines](../media/render-lines.png) |
| Lit 3D cross-sections — the default for models that fit the geometry budget. | Flat one-pixel paths — lighter, for very large files or low-GPU devices. |

A **parallel geometry worker pool** builds the tubes off the main thread (byte-identical to serial,
degrading pool → serial → lines under a memory budget, all disclosed), and **`getRenderStats()`**
reports exactly what happened — backend, hardware-vs-software GPU, draw calls, and timings — so "why
is this slow / what am I running on" is answerable, never guessed.
