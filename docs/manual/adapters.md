---
title: Framework adapters
group: Guide
category: Guide
---

# Framework adapters

Every adapter is a thin shell over the framework-neutral **`@chestnutlabs/gcode-preview-core`**
controller, so they share the same capabilities, options, events, and TypeScript contracts —
enforced by a portable behavioral suite that runs against all four in CI, including a parity guard
that fails the build if a controller capability isn't exposed by an adapter. Each has **two adoption
levels**: a complete `<GcodePreview>` component, and a lower-level API for building your own controls.

## Two ways in

```
<GcodePreview source={file} />        ← drop-in viewer, sensible defaults
useGcodePreview() / createGcodePreview() / element.controls   ← your own UI over the same engine
```

Reach for the component to get a working viewer in one line; reach for the lower-level API when you
want bespoke controls without reimplementing the parse→render pipeline.

## Two viewers: Preview and Prepare

The SDK has two viewing surfaces, like a slicer's two modes — and each framework exposes both:

- **Preview** — the sliced **G-code / toolpath** (`<GcodePreview>`, from the package root). Layers,
  travel, scrub, color modes, diagnostics.
- **Prepare** — the **source model** (STL / 3MF) before slicing (`<ModelViewer>`, from the package's
  **`/model`** subpath). Orbit/zoom/pan, honest material-colour capability tier, object/instance counts,
  per-plate render scope, capture.

The model viewer is a thin declarative shell over the framework-neutral
`createModelPreviewController` (in `@chestnutlabs/gcode-model-renderer`), exactly as the toolpath
component is over `gcode-preview-core` — same idioms (props/options, events, a ref/handle, `getState`
where the framework is reactive), and a matching portable behavioral suite with its own parity guard.
It lives behind the `/model` subpath so toolpath-only consumers never bundle the model renderer.

| Framework | Toolpath (Preview) | Source model (Prepare) |
| --- | --- | --- |
| React | `import { GcodePreview } from '@chestnutlabs/gcode-preview-react'` | `import { ModelViewer } from '@chestnutlabs/gcode-preview-react/model'` |
| Vue | `import { GcodePreview } from '@chestnutlabs/gcode-preview-vue'` | `import { ModelViewer } from '@chestnutlabs/gcode-preview-vue/model'` |
| Svelte | `import GcodePreview from '@chestnutlabs/gcode-preview-svelte/GcodePreview.svelte'` | `import ModelViewer from '@chestnutlabs/gcode-preview-svelte/model/ModelViewer.svelte'` |
| Web Component | `import '@chestnutlabs/gcode-preview-element/define'` → `<gcode-preview>` | `import '@chestnutlabs/gcode-preview-element/model/define'` → `<gcode-model-viewer>` |

```jsx
// React — the smallest source-model integration (STL / 3MF bytes)
<ModelViewer source={{ kind: 'stl', bytes }} onReady={(info) => console.log(info.materials)} />
```

`<ModelViewer source={…} />` alone is a working viewer; `onReady`/`@ready`/`on:ready`/the `ready`
event carries the honest `ModelReadyInfo` (`objectCount`, `materials` tier, `bounds`, `instancedCount`,
`plates?`). The showcase examples put Preview and Prepare behind one toggle.

### Loading a model imperatively: `setSource` resolves an outcome

`controls.setSource(input)` (and the hook / handle / element method of the same name) resolves a
`ModelLoadOutcome` and **never rejects**, the same shape the toolpath `parse()` resolves:

```ts
const out = await controls.setSource({ kind: '3mf', bytes });
if (out.ok) show(out.result.objectCount); // out.result is the same ModelReadyInfo the `ready` event carries
else if (out.cancelled) return; // replaced by a newer setSource, or the viewer was disposed first
else console.error(out.error.code, out.error.message); // out.error.cause is the original error, when there is one
```

- A load that wins resolves `{ ok: true, result }`.
- A load a newer `setSource` replaced, or one still running when the viewer is disposed, resolves
  `{ ok: false, cancelled: true }` straight away and emits no event.
- A failed load resolves `{ ok: false, error: { code, message, cause? } }` (the `error` event and
  `state.error` still report it, as before). `code` is the loader's own (for example `E_MODEL_EMPTY`) or
  `E_MODEL_PARSE`.
- `setSource` called after the viewer is disposed resolves `{ ok: false, error: { code: 'E_MODEL_PREVIEW_DISPOSED' } }`.
  This differs from the toolpath viewer, whose after-dispose code is `E_DISPOSED`, on purpose: renaming the
  documented model code is a separate breaking change.
- A call made before the canvas binds settles once the canvas binds and the load runs.

The declarative `source` prop / attribute needs none of this. Only code that awaits `setSource` changes:
**`await setSource` now resolves an outcome; check `.ok`** (it used to resolve the model info and reject on failure).

## Try the examples

Each adapter ships a runnable Vite example in the repository with **two tiers**, both driving the
real published package (never a raw renderer or parser):

| Adapter | Example | Port |
| --- | --- | --- |
| Vue | `tools/example-vue` | 5203 |
| React | `tools/example-react` | 5201 |
| Svelte | `tools/example-svelte` | 5202 |
| Web Component | `tools/example-webcomponent` | 5204 |

Every one has a **`minimal.html`** — the smallest toolpath integration you'd copy to get started — a
**`model.html`** — the smallest source-model integration (`<ModelViewer source>`) — and a
**`showcase.html`** — the full capability-aware surface with the Preview/Prepare toggle (color modes
that grey out with a reason when a file can't support them, declarative feature-role hiding,
`getRenderStats()`/`pickSegment()` diagnostics, and the source-model viewer). Run one with, e.g.,
`npm install --prefix tools/example-react && npm run dev --prefix tools/example-react`.

## The shared surface

The declarative props below are equivalent across the Vue, React, and Svelte components (camelCase),
and are attributes or properties on the Web Component (see the Web Component note for which is which):

**Source & parse** — `source` · `parseOptions` · `plate` · `retainSource` · `renderer` (`'3d'`/`'2d'`) · `createWorker`
**Inspect** — `layerRange` · `scrub` · `scrubTime` · `showTravel` · `showWipe` · `showCut` · `showRetractions` ·
`hiddenFeatureRoles`
**Appearance** — `colorMode` · `theme`
**View / camera** — `cameraMode` · `cameraFov` · `view` · `cameraState` · `frameContent` · `showVolumeCage`
**Rendering** — `quality` · `qualityMode` · `progressivePreview` · `interactionQuality` · `pixelRatio` · `tube`
**Machine & progress** — `buildVolume` · `progress`

A `Uint8Array` or `ArrayBuffer` given as `source` (or to `controls.parse`) is handed to the parse
worker without copying, so that buffer is empty afterwards. In every adapter, changing `parseOptions`
alone does not re-parse: the next parse uses the current `parseOptions`. To parse the same file again,
set a new `source` that is a fresh copy (`bytes.slice()`), or call `controls.parse(bytes.slice(), opts)`.
Passing the already-used buffer (a `Uint8Array` or an `ArrayBuffer`) fails with `E_POST_FAILED`, and the preview
keeps working. A `Blob` or `File` source can be re-parsed as-is.

**Switching plates without sending the file again.** A `.gcode.3mf` holds one G-code payload per plate and
the preview shows one at a time. After the file loads, `state.plates` lists them (`{ list, parsed }`, `null`
for a file without plates), and `controls.selectPlate(n)` shows plate `n` (an index into `list`) by
re-parsing the source the preview kept, with the options of the last parse and `plate: n`. It costs one plate
parse and uses the same last-wins path as `parse()`: a newer call supersedes an older one
(`{ ok: false, cancelled: true }`). The declarative form is the `plate` prop (`plate` attribute on
`<gcode-preview>`): set with `source` it is the plate that parse loads; changed later it calls `selectPlate`;
unchanged, it does nothing. A prop left `null` or unset leaves the plate to `parseOptions.plate`.
A plate is a whole number >= 0, wherever it comes from. `selectPlate(n)` and a changed `plate` prop throw
`RangeError` for anything else, and so does setting the `<gcode-preview>` `plate` property (a bad `plate`
attribute in markup is ignored, never thrown). A bad plate that rides a source, or in `parse(source, { plate })`
and `parseDefaults`, does not throw: the parse ends like any bad input, with a `parse-error` event
(`E_PARSE_OPTION`, a message that names the plate) and `{ ok: false }`, so a prop set with its source reaches
`onParseError` / `parse-error` rather than an uncaught exception. A whole number past the last plate is still
`E_CONTAINER_NO_PAYLOAD`. **Behaviour change:** `parse(source, { plate: 1.5 })` (also negative, `NaN`,
`Infinity` or a string) used to be ignored for a plain file and ended `E_CONTAINER_NO_PAYLOAD` for a container;
it now ends in that `E_PARSE_OPTION` parse error for both. `null` still means no plate was asked for.
On a plain (non-container) file `selectPlate` still re-parses the whole file, and `plates` stays `null`, so
only offer a picker when `state.plates` is not `null`.

**Labelling a plate.** Each `list` entry is `{ index, name, number?, displayName? }`. `index` is what
`selectPlate` and the `plate` prop take; `name` is the archive entry (`Metadata/plate_3.gcode`). `number` is the
slicer's own plate number, the N of `plate_N.gcode`, as a number: a file with plates 1 and 3 has indices 0 and 1
and numbers 1 and 3 (leading zeros are dropped, and it is absent if the digits are not a safe integer).
`displayName` is the name the user gave the plate in Bambu Studio / OrcaSlicer (`plater_name` in
`Metadata/model_settings.config`, matched by `plater_id` equal to `number`; at most 256 characters, XML
entities decoded, control characters removed); it is absent when the file holds none, which is the usual
case for a plate nobody renamed. Both are absent for a container without plate numbers. `number` is not
unique (`plate_1`, `plate_01` and `plate_001` all give 1), so use `index` as the list key. Prefer `displayName`, then `number`, then `index + 1`:

```ts
const label = (p: PlateSummary): string => p.displayName ?? (p.number !== undefined ? `Plate ${p.number}` : `Plate ${p.index + 1}`);
// plates 1 and 3, the second renamed "Lid": ["Plate 1", "Lid"]
```

**You do not need your own queue.** Changing `source` or `plate` while a parse is running (a picker that fires
on every arrow key, a quick plate switch) is safe on every adapter. The running parse is cancelled, the
calls that arrive meanwhile wait for it, and only the newest of the waiting calls parses: older calls resolve
`{ ok: false, cancelled: true }`, no second parse starts while one is open, and `E_BUSY` never reaches you.
Do not hold a pick back until the build finishes, and do not hand the preview a fresh copy of the bytes just
to force a re-parse. A superseded call emits no `parse-error`.

What is kept depends on the source:

- A **`Blob`** (a `File` is one) is kept automatically. It is a handle, so this costs no memory, and it is the
  recommended way to feed a multi-plate file.
- **Bytes** (`Uint8Array` / `ArrayBuffer`) are handed to the worker, so the preview keeps one only when you ask:
  `retainSource: 'copy'` (the `retainSource` prop, the `retain-source="copy"` attribute, or the controller
  option) keeps one private copy for as long as it is the latest source, which holds the file's size in
  memory. Without it `selectPlate` resolves `{ ok: false, error: { code: 'E_NO_RETAINED_SOURCE' } }`
  and nothing changes. `retainSource` is read once, when the component is created.
- A bad index (anything but a whole number ≥ 0) throws `RangeError` at once, as the other controls do.

Each fires the same events (naming follows each framework's idiom): parse lifecycle
(`ready` / `parse-error` / `parse-cancelled` / `parse-progress`), staged preparation (`stage`),
`build-complete`, `quality-fallback`, camera settle (`camera-change`), machine geometry
(`machine-geometry-discovered` / `machine-geometry-mismatch`), `progress-presentation-changed`,
`render-stats` (the build's diagnostics: a frozen snapshot equal to what `controls.getRenderStats()` returns),
`mapped-progress` (every live-progress result, equal to what `observeProgress` / `tickProgress` return; compare by value, since a framework may wrap the object it hands you),
`disclosure`, `renderer-unsupported`, and `error`. Every parse that starts ends with exactly one of `ready`,
`parse-error` or `parse-cancelled`; a parse replaced by a newer source reports `parse-cancelled`, and one
replaced before it started emits nothing.

Live progress can run its own staleness check. Set `progressStaleAfterMs` (milliseconds, a finite number of 0 or
more) and the preview runs one internal timer while observations arrive, firing `mapped-progress` for each tick
and stopping once the position is stale; the next observation restarts it. `clearProgress()`, a new parse and
unmounting stop it, and with the option unset there is no timer. Set `progressClock` to read time on the same
base as your observations' `timestampMs` (default `Date.now`, so pass `() => performance.now()` if that is how
you stamp them). If the clock reads more than 5 s behind an observation, or more than a day ahead, the timer
stays off and a `progress-clock-mismatch` notice appears in `state.disclosures` instead of every position
turning stale. Both are construction-time and, on `<gcode-preview>`, properties only. A bad value throws
`RangeError`. To get the exposed handle with types: Vue `ref<GcodePreviewExposed | null>`, React
`useRef<GcodePreviewHandle>` on `ref`, Svelte `bind:this` then `.preview`, the element itself.

`controls.setView(view)` is the re-snap: it puts the camera back on a preset (`top`, `front`, `iso`, …) whenever you
call it, including after the user has orbited away and when `view` is already set to the same preset. The `view`
prop applies a preset when the prop changes (and at mount); to snap back to the same one, call `setView`.

A control you call before the 3D renderer has loaded is queued and applied when it is ready. A bad value, for
example a theme opacity outside 0–1, is never queued: the call throws `RangeError` at once, before and after the
load, with the same message the renderer uses. An option or prop left `null` or `undefined` is not an error: before
any value is set it means the default, and a prop cleared to `null` later leaves the current value (the one
exception for now is `colorMode`, where `null` still throws). If the renderer still rejects a queued call (rare, since values are checked first), you get an `error`
event and `state.error` with code `E_CONTROL_REJECTED` and a message that names the control; the other queued
controls still apply.

`setLayerRange`, `setScrubPosition` and `setScrubTime` throw `RangeError` at once for a value that is not a
number, or is `NaN`, even before the renderer has loaded. `null` (clear, on `setScrubPosition` and
`setScrubTime` only; `setLayerRange` takes numbers) and `±Infinity` (an open end, on all three) are still
accepted. On `<gcode-preview>` a non-numeric `scrub` or `scrub-time` attribute is ignored instead, and
the previous cut is kept, so the source still parses. A callback of yours that throws (an event handler or
`onStateChange`) cannot change a parse's outcome: the other callbacks still run, and the error is re-thrown
from a microtask so it still reaches the console.

`scrub`, `scrubTime` and `layerRange` describe the view you want, and they stay in force until you change
them. Loading a file starts from the whole toolpath, so each adapter re-sends the ones that hold a value whenever
`source` changes, and the new file opens with the same cut or range. A prop you leave unset sends nothing: it
does not clear a cut you set another way. Setting one back to `null` (or removing the attribute) clears it. When
both `scrub` and `scrubTime` hold a value, `scrubTime` wins. A call you make from a `ready` handler applies to
that file and wins over the props, so you can still reset the range to each new file's layer count there.
Calling `controls.parse()` yourself does not re-send the props: set the cut you want after it, or before it
finishes.

The `theme` and `colorMode` props also throw `RangeError` for a value the renderer can't use, in every adapter:
see [theme values that throw](https://github.com/ChestnutLabs/gcode-preview/blob/dev/packages/gcode-renderer-three/README.md#theme-values-that-throw)
and [colours that throw](https://github.com/ChestnutLabs/gcode-preview/blob/dev/packages/gcode-colors/README.md#colours-that-throw).
So do `buildVolume`, `cameraMode`, `qualityMode`, `progressivePreview`, `frameContent`, `interactionQuality` and
`renderer`, and the matching `controls` calls (`setView` and `setCameraState` too). The throw comes at once, from
mounting or from the call, even before the 3D renderer has loaded and on a 2D viewer. On `<gcode-preview>` this
applies to the properties; a bad attribute value is ignored instead. The allowed values are listed in the
[core README](https://github.com/ChestnutLabs/gcode-preview/blob/dev/packages/gcode-preview-core/README.md).

Two of the events tell your users what the view is not showing. They answer different questions:

| | `disclosure` | `renderer-unsupported` |
| --- | --- | --- |
| Tells you | what the current build leaves out | that the renderer can't honour a setting you asked for |
| When | after every `build-complete` | once per request (no dedupe), including some props set at mount |
| Payload | the text, `''` when nothing is left out | `{ feature, message }`; `feature` is `camera`, `quality`, `layers` or `retractions` |
| Also as records | yes, `{ code, params }[]` (see below) | no |
| Also in state | yes, `state.disclosure` and `state.disclosures` | no, event only |
| Vue | `@disclosure` (text, records) | `@renderer-unsupported` |
| React | `onDisclosure(text, records)` | `onRendererUnsupported` |
| Svelte | `on:disclosure` (text), `on:disclosures` (records) | `on:rendererunsupported` |
| Web Component | `disclosure` (`detail.text`, `detail.records`) | `renderer-unsupported` (`detail`) |

In practice `renderer-unsupported` comes from the flat 2D renderer (`renderer="2d"`). It fires when you set a
3D-only option: `quality`, `cameraMode`, `cameraFov`, `pixelRatio`, `view`, `cameraState`, or `showRetractions`.
It also fires when a toolpath isn't planar. Setting the same option twice fires twice, so show the latest
message instead of a list.

At mount, every adapter follows one rule for `quality`, `cameraMode`, `cameraFov` and `pixelRatio`: a value that
differs from the default fires once, and a default fires nothing, whether you wrote it out or left it off. The
defaults are `quality="auto"`, `camera-mode="perspective"`, a lens of 50 degrees, and no pixel ratio. The 3D
renderer is built with these values, so the rule never rebuilds a 3D view. The model viewer (`/model`) uses the
same event names.

These mount-time notices fire while the component mounts, so the listener has to be in place first. On
`<gcode-preview>` they fire in `connectedCallback`: add the listener before `appendChild`, because one added just
after it misses them. In Svelte, listen with an `on:rendererunsupported` directive in the parent template; a `$on`
attached after `new GcodePreview({ target })` misses them.

The lower-level APIs (`useGcodePreview`, `createGcodePreview`, `createPreviewController`) deliver the same event
through `onEvent`, once per `controls.set*` call. They don't report options passed at construction to a 2D
renderer. To get the notice, call the control after creating the preview.

The `disclosure` text says what the current build leaves out. It follows every `build-complete`, in both
renderers, and is empty when the build draws everything. In 3D it names decimation (`Showing every 3rd
drawn segment …`). For a toolpath you build yourself, it also counts segments skipped for an `Infinity` or
`NaN` coordinate: `3 segments with a non-finite coordinate were not drawn.` The two renderers count
differently. The flat 2D view checks x and y, over extrusion, Cut and travel. The 3D renderer checks x, y and z, over
every segment it builds: extrusion, travel and wipe. A segment with only a non-finite z is drawn in 2D and
skipped in 3D. Both count every layer, not only the one on screen, and both count travel whether or not travel
is shown, because a skipped segment is never drawn. In 2D, `build-complete` fires once each time a toolpath
loads, with `quality: 'lines'`.

To write the sentence yourself (in another language, say), read the same disclosure as records. Each is
`{ code, params }`, in the same order as the text, and the list is empty when the text is:

| `code` | `params` | Text it matches |
| --- | --- | --- |
| `decimated` | `every`, `segments` | `Showing every 3rd drawn segment (layer boundaries kept); travel hidden. 9 segments drawn.` |
| `non-finite-skipped` | `count` | `3 segments with a non-finite coordinate were not drawn.` |

More codes may be added in a minor release, so skip the ones you don't know. Svelte delivers the records on
a separate `disclosures` event, dispatched just before `disclosure`. This is deliberate: the `disclosure`
event's `detail` was already the text, and changing it would break existing listeners. The other adapters add
the records to the event they already have. `controls.getRenderStats()` has its own records, in
`disclosureRecords`, next to its `disclosures` strings: `pool-serial-tubes` and `tubes-lines`, each with a
`reason`.

Beyond the declarative props, the same **imperative surface** is reachable through the handle's
`controls` in every adapter — including render diagnostics (`getRenderStats`), segment picking /
source-mapping (`pickSegment`), the color-mode capability gate (`isColorModeAvailable`), and image
`capture`. Capability-aware state (`availableColorModes`, `hasRetractions`, `hasColorChanges`) lets
your UI offer and *explain* controls honestly rather than guessing.

### Error codes you can handle

These codes arrive on the `error` and `parse-error` events, in `state.error`, or as the `code` of a rejected
promise. Each adapter surfaces them the same way.

Every error is `{ code, message }`, plus two optional fields:

- **`cause`** is the original error when there is one: for example the browser's `SecurityError` behind
  `E_WORKER_CREATE_FAILED`, or what the WebGL renderer threw behind `E_RENDERER_LOAD`. Use it to tell causes apart
  (`error.cause?.name === 'SecurityError'`) instead of matching on `message`. It is for reading, not persisting: a
  cause may not survive `structuredClone`, and `structuredClone(state)` throws `DataCloneError` when it can't copy it.
- **`reason`** is set on `E_RENDERER_LOAD` only. It says what to do next, as in the table.

| Code | When | What to do |
| --- | --- | --- |
| `E_WORKER_CREATE_FAILED` | `createWorker`, or the default worker, threw: a strict Content Security Policy is the usual cause | The preview returns to `parsing: false`; the next `parse()` tries again. The browser's own error is on `cause` |
| `E_RENDERER_LOAD` with `reason: 'load'` | The 3D renderer's code could not be downloaded: offline, or a stale deploy whose chunk now returns 404 | Reload the page, or fall back to `renderer: { mode: '2d' }` (or the `/lite` entry) |
| `E_RENDERER_LOAD` with `reason: 'start'` | The 3D renderer downloaded but could not start, usually because the device or browser has no WebGL. Read `cause` for the browser's error: a renderer option the renderer rejects lands here too | Fall back to `renderer: { mode: '2d' }`; reloading won't help |
| `E_WORKER_TERMINATED` | You passed a single `Worker` instance as `createWorker` and it was terminated (a cancel that the worker did not acknowledge in time, a crash, or `dispose()`); the next parse used to hang | Pass a factory, `createWorker: () => new Worker(…)`, so each parse gets a fresh worker |
| `E_POST_FAILED` | You re-parsed a buffer that was already handed to the worker | Pass `bytes.slice()` each time. The browser's `DataCloneError` is on `cause` |
| `E_NO_RETAINED_SOURCE` | `controls.selectPlate(n)` (or a changed `plate` prop) with nothing to re-parse: the source was bytes and `retainSource: 'copy'` was not set, or nothing has been parsed. It resolves as a value, with no event, and changes nothing | Feed the file as a `File`, or set `retainSource: 'copy'` before the first parse |
| `E_CONTROL_REJECTED` | The renderer rejected a control you queued before it loaded. Rare: a bad value throws `RangeError` from the call instead (see above) | Fix the value named in the message |
| `E_CAPTURE_UNSUPPORTED` | `capture()` was called before the 3D renderer is ready, or on the 2D renderer | Call it once the 3D view shows the file (the `stage` event's `ready` stage); `ready` can fire before the 3D chunk has bound, so retry on this code |
| `E_PARSE_OPTION`, `E_MODEL_OPTION` | A `parseOptions` or model limit is not a usable number | Pass a finite whole number; there is no `Infinity` |

The `/model` viewer adds codes for files it refuses: `E_MODEL_TOO_LARGE`, `E_MODEL_TOO_MANY_TRIANGLES`,
`E_MODEL_TOO_MANY_VERTICES` and the rest. The
[model renderer README](https://github.com/ChestnutLabs/gcode-preview/blob/dev/packages/gcode-model-renderer/README.md)
lists the limit codes and what triggers each.

#### Sorting errors with `classifyError`

To choose what to tell your user, pass any error, `state.error`, a parse `stopReason`, or a bare code to
`classifyError` (from `@chestnutlabs/gcode-preview-core` or `@chestnutlabs/toolpath-core`):

```ts
import { classifyError } from '@chestnutlabs/gcode-preview-core';

// Only when there is an error: classifyError(null) is E_UNKNOWN / fault, not "all is well".
if (state.error === null) return;
const { code, category, inputRefusal } = classifyError(state.error);
switch (category) {
  case 'encrypted':
    return 'This file is password-protected.';
  case 'too-large':
    return 'This file is larger than the viewer allows.';
  // …
  default:
    return 'Something went wrong showing this file.'; // categories can grow: keep a default
}
```

| `category` | Meaning | `inputRefusal` |
| --- | --- | --- |
| `empty` | The file holds nothing to show | `true` |
| `damaged` | The file is corrupt, cut short, or not the format it claims | `true` |
| `unsupported` | A valid file using something the viewer doesn't read | `true` |
| `encrypted` | The archive is encrypted or password-protected (`E_CONTAINER_ENCRYPTED`) | `true` |
| `too-large` | The file is over a size or count limit | `true`, except `E_LIMIT_SEGMENTS` |
| `memory-budget` | The working-memory budget ran out (`E_LIMIT_BUFFER_BYTES`) | `false` |
| `cancelled` | You cancelled (`E_CANCELLED`) | `false` |
| `fault` | Anything else: bad options, a worker crash, a renderer failure, a code it doesn't know | `false` |

It goes by the `code` alone, never by the error's class. A code it doesn't know is a `fault`, and both the codes
(`ERROR_CODES`, `ERROR_CODE_CATEGORY`) and the categories may grow in a minor release, so keep a default branch.

- **A limit is not always a refusal.** When a parse hits `maxBufferBytes` or `maxSegments` it stops, keeps what it
  parsed so far, and reports `complete: false` with the code in `stopReason`. You still have a toolpath to show, so
  `inputRefusal` is `false` for those two codes. `E_LIMIT_INPUT_BYTES` keeps nothing, so it is a refusal.
- **`E_CONTAINER_NO_PAYLOAD` is `unsupported`.** A `.3mf` saved as a model project (nothing sliced yet) and an
  archive with no G-code in it report the same code for now.
- **`E_WORKER_CRASHED`** means the parse worker stopped with an error. Its message gives what the browser
  reported, or `worker crashed: the browser gave no detail` when it reported nothing (out of memory often looks
  like this). The browser's event is on `cause`. The toolkit doesn't guess at a cause.

Parse warnings are a separate channel: `{ code, message, severity }` records on the parse result and the
`parse-complete` event. They don't stop a parse and aren't errors. Some codes also carry `params`, the
numbers and names in the message, so you can write your own text. Every adapter passes them through
unchanged. See "Capabilities & warnings on `ready`" in [Recipes](recipes.md).

### A 2D-only app

`renderer: { mode: '2d' }` (`renderer="2d"` on the components) loads no three.js: the startup bundle for a 2D-only
controller is about 35 KB, against about 630 KB when three.js is bundled. The 3D renderer loads only when a 3D view
binds. If your own tests wait a fixed number of ticks for the 3D renderer to bind, preload it once in your test
setup:

```ts
await import('@chestnutlabs/gcode-renderer-three');
```

`@chestnutlabs/gcode-renderer-three/lite` is the three-free entry; most apps never import it.

### Renderer options

Every component takes the less common renderer settings in one object: `rendererOptions` on the Vue, React and
Svelte components, and the `rendererOptions` property on `<gcode-preview>` (an object, so there is no attribute).
The lower-level APIs (`useGcodePreview`, `createGcodePreview`, `createPreviewController`) take the same keys in
`renderer`. Set them at mount: the renderer reads them when it starts.

| Option | What it does | Renderer |
| --- | --- | --- |
| `mode` | `'3d'` (default) or `'2d'`. The components also take it as `renderer` | both |
| `adjacentLayers` | How many layers below the current one the 2D view draws faded (default 1). The components also take it as `adjacentLayers` | 2D |
| `ghostOpacity` | Opacity of those faded layers, in `[0, 1]` (default 0.25) | 2D |
| `geometryConcurrency` | Parallel tube building: `'auto'` (default), `'off'`, or a worker count | 3D |
| `geometryMemoryBudgetBytes` | The most tube data the parallel build holds at once | 3D |
| `createGeometryWorker` | The factory for the parallel build's workers. Pass `createInlineGeometryWorker` on esbuild or plain Rollup ([workers guide](concept-workers.md#parallel-tube-building-without-bundler-worker-support)). `null` keeps the default | 3D |
| `createRenderer` | Your own WebGL renderer factory (tests, custom contexts) | 3D |
| `scheduleFrame` | Your own frame scheduler in place of `requestAnimationFrame` (tests) | 3D |
| `chunksPerTick` | How many geometry chunks the build adds per frame | 3D |

```ts
import { createInlineGeometryWorker } from '@chestnutlabs/gcode-renderer-three/inline-worker';

// Vue: <GcodePreview :renderer-options="{ createGeometryWorker: createInlineGeometryWorker }" />
// React: <GcodePreview rendererOptions={{ createGeometryWorker: createInlineGeometryWorker }} />
// Web Component: el.rendererOptions = { createGeometryWorker: createInlineGeometryWorker };
```

A `createGeometryWorker` that is not a function throws `TypeError` when the viewer is created.
`geometryConcurrency: 'off'` makes no workers, so a factory you pass is not called.

## Look, lens and plate (opt-in)

The **Studio look** (`studioTheme('dark' | 'light')`, a gradient backdrop, a solid build plate with grid and
outline, and a contact shadow) and a **camera lens** (`cameraFov`, 10-120 degrees, default 50; the preset uses
`STUDIO_CAMERA_FOV` = 32) are optional. With no `theme` and no `cameraFov` every viewer renders as before. Import
the preset from `@chestnutlabs/gcode-renderer-three` (also re-exported by `-core` and `-model-renderer`).
The look is versioned and needs no adapter support: `studioTheme(mode, { version: 1 })` keeps the v0.22.0 look,
and every adapter, both viewers and the Web Component take the result through the same `theme` input.
The [Studio look and build plate](guide-looks-lens-plate.md) guide has the full tour.

| | Toolpath (`GcodePreview`) | Model viewer (`/model`) |
| --- | --- | --- |
| Look | `theme` (declarative), `controls.setTheme` | `theme`, `controls.setTheme`; plate and backdrop fields only, lights are not themed |
| Lens | `cameraFov` / `camera-fov`, `controls.setCameraFov(deg)` | the same |
| Plate | `buildVolume` (already there) | `buildVolume` (new), `controls.setBuildVolume(def \| null)` |
| Placement | n/a | `placement` + `placementOffset` on `ready` and in state: `known` / `inferred` / `approximated`, or `null` when no plate is drawn |
| Cage | `showVolumeCage` / `show-volume-cage`, `controls.setBuildVolumeCage(visible)` | the same; it drops only the wireframe, the plate, grid and shadow stay |
| Resize framing | n/a | `autoFrameOnResize` / `auto-frame-on-resize` (mount-time only, default `true`) |

Deliberate differences, not drift:

- **Web Component.** `camera-fov` is an attribute (on `<gcode-preview>` and `<gcode-model-viewer>`) and `cameraFov` a
  property. An invalid attribute value (non-numeric or outside 10-120) is ignored and the last valid lens is kept; setting
  the property to an invalid value throws `RangeError`. `theme` and `buildVolume` are properties only (objects).
  `show-volume-cage` is an attribute too: absent or anything but `"false"` means the cage is on.
- **Re-framing on resize (model viewer).** By default the model viewer re-fits the model when its canvas resizes,
  until the user first moves the camera. `autoFrameOnResize={false}` (React, Svelte), `:auto-frame-on-resize="false"`
  (Vue) or `auto-frame-on-resize="false"` (`<gcode-model-viewer>`, absent or anything but `"false"` means on) keeps the
  camera where it is through resizes. It is read once, when the viewer mounts: changing it later does nothing, and
  there is no `controls` setter. A `null` or unset prop is the default (`true`); on `<gcode-model-viewer>`, setting the `autoFrameOnResize`
  property to `null` leaves the attribute as it is, so `null` after `false` keeps `false` (also before the element connects); remove the attribute for the default. `useModelViewer`, `createModelViewer`
  and `createModelPreviewController` take the same `autoFrameOnResize` option. The toolpath viewer has no equivalent.
- **Clearing the plate.** On the model viewer, `setBuildVolume(null)` (or a `buildVolume` prop cleared to `null`)
  removes the plate. On the toolpath viewer it does nothing: the current plate stays, also after a volume was set,
  and a bed found in a later file is reported (`machine-geometry-discovered`) but not applied. The toolpath renderer
  has no "remove the plate" operation. Before any volume is set, `buildVolume: null` there lets a file's bed apply.
- **`null` on the model viewer's props.** The same rule as the toolpath viewer, on all four adapters: a prop that is
  `null` when the viewer mounts means the default, and a prop set to `null` later leaves the current value (the lens,
  backdrop, theme, view, pixel ratio, interaction quality and cage state do not change). The two exceptions are
  `buildVolume` (`null` removes the plate) and `renderScope` (`null` shows the whole source). On the Web Component the
  same holds for the properties; `showVolumeCage = null` leaves the cage as it is. Using `createModelPreviewController`
  directly (no adapter) follows the same rule: `null` options mean the default, and `null` passed to a setter
  (`setView`, `setBackground`, `setTheme`, `setCameraFov` and the rest) is ignored.
- **Model viewer themes.** Only `background`, the grid and outline fields, `bedSurface` and `contactShadow` apply.
  `theme.background` beats the `background` prop, which is the fallback tier.
- **2D renderer** (`renderer="2d"`). A flat top-down view: `theme` and the cage are ignored (no-ops). A lens, as a
  prop at mount or a later `setCameraFov`, fires the `renderer-unsupported` event once (feature `camera`). The 2D
  renderer has no 3D look to preset.

## Pixel ratio (opt-in)

`pixelRatio` sets the resting pixel ratio of the interactive 3D canvas: a number in (0, 4], or `'device'`, which
follows `min(devicePixelRatio, 2)` live (monitor change, browser zoom). Anything else throws `RangeError` and is never
clamped. Left unset, the renderer keeps its own ratio and nothing changes.

| | Toolpath (`GcodePreview`) | Model viewer (`/model`) |
| --- | --- | --- |
| Ratio | `pixelRatio` / `pixel-ratio`, `controls.setPixelRatio(ratio)`; core: `renderer: { pixelRatio }` | `pixelRatio` / `pixel-ratio`, `controls.setPixelRatio(ratio)` |

- **Fill cost.** Ratio 2 shades four times the fragments of ratio 1 (ratio squared). `'device'` suits a page with one
  viewer; leave it unset, or use a number, for many viewers or weak GPUs. `interactionQuality: 'auto'` still lowers the
  ratio while you orbit and settles back on yours.
- **`capture()` size.** With no `width`/`height`, unset gives the resting drawing-buffer size and a set ratio gives the
  canvas's CSS size. With the built-in renderer, setting a ratio never changes the default capture size. A custom
  `createRenderer` decides for itself. Pass `width`/`height` for a crisper image.
- **Web Component.** `pixel-ratio` is an attribute and `pixelRatio` a property on `<gcode-preview>` and
  `<gcode-model-viewer>`. An invalid attribute is ignored and the last valid ratio kept; an invalid property value
  throws `RangeError`.
- **2D renderer.** A no-op. The prop at mount, or a later `setPixelRatio`, fires the `renderer-unsupported` event once
  (feature `quality`). Stills
  (`renderStill`, `renderModelStill`) have no pixel-ratio option; size them with `width`/`height`.

## Vue

```vue
<script setup>
import { GcodePreview } from '@chestnutlabs/gcode-preview-vue';
</script>
<template>
  <GcodePreview :source="file" quality="tubes" color-mode="feature" />
</template>
```

Lower level: **`useGcodePreview()`** — a composable giving you the canvas ref, worker parse,
`controls`, `capture`, and reactive state summaries.

## React

```tsx
import { GcodePreview } from '@chestnutlabs/gcode-preview-react';

function Viewer({ file }) {
  return <GcodePreview source={file} quality="tubes" onReady={(s) => console.log(s.segments)} />;
}
```

StrictMode-safe. Lower level: **`useGcodePreview()`** — `useSyncExternalStore`-backed state with an
identity-stable handle (`controls`, `capture`).

**Deliberate difference from Vue and Svelte:** React's prop types do not accept `null`. Pass `undefined` to
clear an optional prop (Vue and Svelte take `null`, because a cleared binding there is `null`).

## Svelte

```svelte
<script>
  import GcodePreview from '@chestnutlabs/gcode-preview-svelte/GcodePreview.svelte';
</script>
<GcodePreview source={file} on:ready={(e) => console.log(e.detail.segments)} />
```

Ships as raw `.svelte` (your bundler's Svelte plugin compiles it), imported from the
`/GcodePreview.svelte` subpath. Lower level: **`createGcodePreview()`** — a store contract plus a
`use:` canvas action.

## Web Component (no framework)

```html
<script type="module">
  import '@chestnutlabs/gcode-preview-element/define';
</script>
<gcode-preview quality="tubes" camera-mode="orthographic"></gcode-preview>
```

Scalar options (`quality`, `camera-mode`, `layer-range`, `scrub`, `view`, `hidden-feature-roles`, …)
are **attributes**; rich options (`.source`, `.colorMode`, `.theme`, `.tube`, `.buildVolume`) are
**JS properties** because objects can't be attributes. Listen for `ready`; call `element.capture()`
or `element.controls.*` for the imperative surface. Works in any page or framework. The source-model
counterpart is `<gcode-model-viewer>` (from `/model/define`) — the tag avoids the reserved
`<model-viewer>` name.

The `/define` and `/model/define` imports are side-effect imports, and they are kept in production bundles.
Up to v0.23.0 a bundler that honoured the package's `sideEffects` flag could drop them, leaving the tag
unregistered and the element blank (this is why the Web Component demo on Pages showed nothing).

On `<gcode-preview renderer="2d">`, a non-numeric `adjacent-layers` attribute is ignored and the default of one
ghost layer applies.

## Build your own (core)

`@chestnutlabs/gcode-preview-core` exposes the controller each of the four adapters wraps — mount it
on a canvas, drive parse/render, and subscribe to state. Reach for it when you want a bespoke UI (or
a framework we don't ship an adapter for) without reimplementing the pipeline.

> **Single source of truth.** Each package's own `README` on npm/GitHub is the canonical short
> reference for that adapter's exact API — this page is the cross-adapter tour. See, for example, the
> [Vue package README](https://github.com/ChestnutLabs/gcode-preview/tree/dev/packages/gcode-preview-vue).
> Deliberate per-framework differences (Web Component property-vs-attribute split and DOM-wrapped
> event details; Svelte's `.svelte` subpath) are noted in the package READMEs.
