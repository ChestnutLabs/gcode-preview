# @chestnutlabs/gcode-preview-svelte

## 0.26.0

### Minor Changes

- [#639](https://github.com/ChestnutLabs/gcode-preview/pull/639) [`c503a0d`](https://github.com/ChestnutLabs/gcode-preview/commit/c503a0de5666d96847a201fda67d20e5d90e9bb7) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The preview components now report the render diagnostics and the mapped live-progress position as events, and can run the progress stale tick themselves. `render-stats` (React `onRenderStats`, Svelte `renderstats`) delivers a frozen snapshot equal to what `controls.getRenderStats()` returns; `mapped-progress` (`onMappedProgress`, `mappedprogress`) delivers a result equal to what `observeProgress()` / `tickProgress()` return (compare by value: a framework may wrap the object), and now also fires for each tick of the internal timer. The new options `progressStaleAfterMs` (ms, a finite number of 0 or more) and `progressClock` (`() => number`, default `Date.now`) turn on one internal interval while observations arrive: it stops once the position is stale and is cleared by `clearProgress()`, a new parse and dispose, and with the option unset no timer exists. A clock that disagrees with the observations' `timestampMs` (more than 5 s behind, or more than a day ahead) keeps the timer off and adds a `progress-clock-mismatch` record to `state.disclosures`. A non-number `progressStaleAfterMs` or a non-function `progressClock` throws `RangeError`; `null` means unset. Core gains the `mapped-progress` `PreviewEvent` member and the two `PreviewControllerOptions` fields. `@chestnutlabs/gcode-preview-vue` exports the `GcodePreviewExposed` type for a template ref to `<GcodePreview>`, so `ref.value?.preview.controls` needs no cast; React's `ref` already has the `GcodePreviewHandle` type. On `<gcode-preview>` the two options are properties only.

- [#641](https://github.com/ChestnutLabs/gcode-preview/pull/641) [`eb6fa5e`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6fa5e9910b421f20f7f5463f3eb037645deb5f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The interactive viewer now takes `createGeometryWorker`, so `createInlineGeometryWorker` keeps tube building parallel
  on esbuild and plain Rollup there too, not only in `renderStill` and `ToolpathRenderer`.

  ```ts
  import { createInlineGeometryWorker } from '@chestnutlabs/gcode-renderer-three/inline-worker';

  // <GcodePreview rendererOptions={{ createGeometryWorker: createInlineGeometryWorker }} />  (Vue, React, Svelte)
  // el.rendererOptions = { createGeometryWorker: createInlineGeometryWorker };                (<gcode-preview>)
  // createPreviewController({ renderer: { createGeometryWorker: createInlineGeometryWorker } })
  ```

  `null` or no value keeps the default worker. `geometryConcurrency: 'off'` still makes no workers, so a factory you
  pass is not called. A value that is not a function throws `TypeError` when the viewer is created. Before, the option
  was a TypeScript error and plain JavaScript ignored it: on those bundlers the viewer built its tubes on the main
  thread, with a `pool→serial-tubes` disclosure.

  `@chestnutlabs/gcode-preview-core/testing` adds `PREVIEW_RENDERER_OPTION_KEYS` (the frozen list of options every
  adapter passes through) and `runRendererOptionsSuite`, a portable case that checks each of them reaches the renderer.
  The adapters guide has a new table of every `rendererOptions` key.

- [#645](https://github.com/ChestnutLabs/gcode-preview/pull/645) [`b14e163`](https://github.com/ChestnutLabs/gcode-preview/commit/b14e163279e0d413f19bbb5e290ca1faa636aa46) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - **Breaking (pre-1.0): `await setSource` now resolves an outcome; check `.ok`.** The model viewer's `controls.setSource` (and the React/Vue/Svelte `setSource` and the `<gcode-model-viewer>` method) resolves a `ModelLoadOutcome` and never rejects, like the toolpath `parse()`: `{ ok: true, result }` when the load wins, `{ ok: false, cancelled: true }` when a newer `setSource` replaced it or the viewer was disposed first (no event), and `{ ok: false, error: { code, message, cause? } }` on a failure. Before, it resolved the model info (even for a replaced load) and rejected on failure or after dispose. A call made before the canvas binds now settles with the right outcome. `ModelLoadOutcome` and `ModelPreviewError` are exported from the model renderer and every `/model` entry point. The engine-level `ModelViewer.setSource` is unchanged.

- [#655](https://github.com/ChestnutLabs/gcode-preview/pull/655) [`a4bf29f`](https://github.com/ChestnutLabs/gcode-preview/commit/a4bf29fafdbbc265f4d771c7fa2cfddc43c01bfb) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Core exports a new `ParseInput` type (`Uint8Array | ArrayBuffer | Blob`), re-exported by the Vue, React, Svelte and element packages and used for `parse()` and every component `source`, so the accepted inputs are spelled once. `parse()` and the `source` of every preview component now accept a `Blob` as well as a `Uint8Array`, an `ArrayBuffer` or a `File`. Like a `File`, a `Blob` is kept automatically for `controls.selectPlate(n)` (a handle, no copy) and its size is reported in `parse-started`. Re-parsing an `ArrayBuffer` that was already handed to the worker now ends with `E_POST_FAILED` (the original error on `cause`), the same as for a `Uint8Array`, instead of `E_UNKNOWN`; the preview keeps working. The message for a non-object input now reads "parse input must be a Uint8Array, ArrayBuffer or Blob".

- [#644](https://github.com/ChestnutLabs/gcode-preview/pull/644) [`4a9686d`](https://github.com/ChestnutLabs/gcode-preview/commit/4a9686d7a0e167be74c29fa17da972fa62c10b4d) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Switch the plate of a multi-plate `.gcode.3mf` without sending the file again.

  ```ts
  await controls.selectPlate(2); // Promise<ParseOutcome>: parse(retainedSource, { ...lastOptions, plate: 2 })
  state.plates; // { list: [{ index, name }, …], parsed: 2 }, or null for a file without plates
  ```

  `selectPlate(n)` re-parses the source the preview kept, with the options of the last parse. It costs one plate parse
  and uses the same last-wins path as `parse()`: a newer call supersedes an older one (`{ ok: false, cancelled: true }`).
  A bad index (not a whole number >= 0) throws `RangeError`.

  A `File` is kept automatically, at no memory cost. Bytes (`Uint8Array` / `ArrayBuffer`) are handed to the worker, so the
  preview keeps one only when you opt in with the controller option `retainSource: 'copy'`. Without it, `selectPlate`
  resolves `{ ok: false, error: { code: 'E_NO_RETAINED_SOURCE' } }` and nothing changes. The new code is a `fault` in
  `@chestnutlabs/toolpath-core` (`ERROR_CODES` grows from 64 to 65).

  Every adapter gets a reactive `plate` (prop, or attribute on `<gcode-preview>`): set with `source` it is the plate that
  parse loads, changed later it calls `selectPlate`, unchanged it does nothing. Each also takes `retainSource`
  (`retain-source="copy"` on the element, read once at creation). `GcodePreviewState` gains `plates`, and
  `@chestnutlabs/gcode-preview-core/testing` adds `selectPlate` and `plates` to `REQUIRED_CONTROLS` / `REQUIRED_STATE_KEYS`,
  a `setPlate` seam on the component conformance harness, and `SuiteStubWorker.plates`. A `Blob` is not a supported source
  type; use a `File`.

### Patch Changes

- [#657](https://github.com/ChestnutLabs/gcode-preview/pull/657) [`e9c85b4`](https://github.com/ChestnutLabs/gcode-preview/commit/e9c85b41141e0a5ef2aca6f24c0586a798ffc5ed) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The model viewer's `autoFrameOnResize` option now has a declarative form on every adapter: a prop on the React, Vue (`:auto-frame-on-resize`) and Svelte `<ModelViewer>`, and an `auto-frame-on-resize` attribute (with an `autoFrameOnResize` property) on `<gcode-model-viewer>`, which had no way to set it before. The default is unchanged (`true`: the model is re-fitted when the canvas resizes, until the user moves the camera); `false` keeps the camera through resizes. It is read once, when the viewer mounts, so changing it later does nothing, and a `null` or unset value is the default. `MODEL_VIEWER_PROP_KEYS` in `@chestnutlabs/gcode-model-renderer/testing` gains `autoFrameOnResize`, so each adapter's surface test now requires it.

- [#638](https://github.com/ChestnutLabs/gcode-preview/pull/638) [`e12b97f`](https://github.com/ChestnutLabs/gcode-preview/commit/e12b97f159c7d7e204199b332115d787e713c17d) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The model viewer (`/model`) now treats `null` props the way the toolpath viewer does, on all four adapters. A prop that is `null` when the viewer mounts means the default, and a prop set to `null` later keeps the current value. Before, `null` could throw (`cameraFov`, `pixelRatio`, `view`), paint a white backdrop (`background`), clear the whole look (`theme`), leave quality half-off (`interactionQuality`) or hide the cage (`showVolumeCage`). `buildVolume` and `renderScope` are unchanged: `null` removes the plate and shows the whole source.

  `@chestnutlabs/gcode-model-renderer/testing` adds `runModelNullPropSuite` (each adapter runs it through its real component), `REQUIRED_MODEL_NULLABLE_PROPS`, `MODEL_NULLABLE_PROP_SETTERS`, `modelNullProps()` and `makeModelRecordingGL().backgroundHex()`.

- Updated dependencies [[`c503a0d`](https://github.com/ChestnutLabs/gcode-preview/commit/c503a0de5666d96847a201fda67d20e5d90e9bb7), [`eb6fa5e`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6fa5e9910b421f20f7f5463f3eb037645deb5f), [`d1a8c65`](https://github.com/ChestnutLabs/gcode-preview/commit/d1a8c65fade627e1af9a0319734cf9464f892ee8), [`597c44f`](https://github.com/ChestnutLabs/gcode-preview/commit/597c44f0b5bcf51c9f30987eed96da9fe2bfb67f), [`19282cd`](https://github.com/ChestnutLabs/gcode-preview/commit/19282cd469fe9fe2f4633b9578f29039c8df5987), [`e9c85b4`](https://github.com/ChestnutLabs/gcode-preview/commit/e9c85b41141e0a5ef2aca6f24c0586a798ffc5ed), [`f5b032d`](https://github.com/ChestnutLabs/gcode-preview/commit/f5b032d8286c41a8d13cd186ffaee6a362721aa9), [`14a9832`](https://github.com/ChestnutLabs/gcode-preview/commit/14a98324d2e548cd576bc5dd6e7854b9dda336c1), [`80f3a9a`](https://github.com/ChestnutLabs/gcode-preview/commit/80f3a9a7527d900a4b9283f21b2435725be983a2), [`e12b97f`](https://github.com/ChestnutLabs/gcode-preview/commit/e12b97f159c7d7e204199b332115d787e713c17d), [`b14e163`](https://github.com/ChestnutLabs/gcode-preview/commit/b14e163279e0d413f19bbb5e290ca1faa636aa46), [`a4bf29f`](https://github.com/ChestnutLabs/gcode-preview/commit/a4bf29fafdbbc265f4d771c7fa2cfddc43c01bfb), [`0627cad`](https://github.com/ChestnutLabs/gcode-preview/commit/0627cad935a318746efbe4d08d92c6795eb7fd6f), [`26b2fb0`](https://github.com/ChestnutLabs/gcode-preview/commit/26b2fb09a8525504449534b3df6c708d7e7d5f0d), [`612ad5c`](https://github.com/ChestnutLabs/gcode-preview/commit/612ad5c4e0e69e47f34a8f06342197e9d988207b), [`e9bdff3`](https://github.com/ChestnutLabs/gcode-preview/commit/e9bdff3797a2ab576e9d6e2c42acd8a4300296db), [`4b30183`](https://github.com/ChestnutLabs/gcode-preview/commit/4b301836e83634f8fab7860a0e4593da0862a21d), [`2e22002`](https://github.com/ChestnutLabs/gcode-preview/commit/2e220024fea8747c9d906fff22edbb9c30fd985c), [`4a9686d`](https://github.com/ChestnutLabs/gcode-preview/commit/4a9686d7a0e167be74c29fa17da972fa62c10b4d), [`9fa2c51`](https://github.com/ChestnutLabs/gcode-preview/commit/9fa2c514132dc33fef8a8c8f1261d51db5aa9f38), [`bc0be10`](https://github.com/ChestnutLabs/gcode-preview/commit/bc0be10a50760f9a5ba645770ae40db625b20dfc), [`ab8d671`](https://github.com/ChestnutLabs/gcode-preview/commit/ab8d6717a00c0f241a9353f20b02cad048e28892)]:
  - @chestnutlabs/gcode-preview-core@0.26.0
  - @chestnutlabs/toolpath-core@0.26.0
  - @chestnutlabs/gcode-renderer-three@0.26.0
  - @chestnutlabs/gcode-parser@0.26.0
  - @chestnutlabs/gcode-model-renderer@0.26.0

## 0.25.0

### Minor Changes

- [#617](https://github.com/ChestnutLabs/gcode-preview/pull/617) [`550aa30`](https://github.com/ChestnutLabs/gcode-preview/commit/550aa307677d29ed348241af764e3d5511661590) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com/ChestnutLabs/gcode-preview/issues/611)).
  - **`classifyError(error)`** (from `@chestnutlabs/gcode-preview-core` or `@chestnutlabs/toolpath-core`) takes a thrown error, `state.error`, a parse `stopReason` or a bare code, and returns `{ code, category, inputRefusal }`. The categories are `empty`, `damaged`, `unsupported`, `encrypted`, `too-large`, `memory-budget`, `cancelled` and `fault`. It goes by the `code` only, and an unknown code is a `fault`. `ERROR_CODES` and `ERROR_CODE_CATEGORY` list every code. Codes and categories may grow in a minor release, so keep a default branch.
  - **A limit that keeps a partial toolpath is not a refusal.** `E_LIMIT_BUFFER_BYTES` and `E_LIMIT_SEGMENTS` classify with `inputRefusal: false`.
  - **Disclosure records.** `state.disclosures` holds the disclosure as `{ code, params }` records (`decimated`, `non-finite-skipped`), next to the unchanged `state.disclosure` text. Every adapter delivers them: React `onDisclosure(text, records)`, Vue `@disclosure` (text, records), the Web Component's `disclosure` event `detail.records`, and Svelte's new `disclosures` event. `getRenderStats()` adds `disclosureRecords` (`pool-serial-tubes`, `tubes-lines`) next to `disclosures`.

  Behaviour changes:
  - `BudgetExceededError` now has `code: 'E_LIMIT_BUFFER_BYTES'`.
  - An `E_WORKER_CRASHED` message now reads what the browser reported, or `worker crashed: the browser gave no detail`, instead of `worker crashed: [object Event]`. The browser's event is on `error.cause`.

### Patch Changes

- [#620](https://github.com/ChestnutLabs/gcode-preview/pull/620) [`db85c64`](https://github.com/ChestnutLabs/gcode-preview/commit/db85c64930ca0aac6d5fcda7d02e2e4c5a62c455) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Clearing `colorMode` or `theme` to `null` (and `buildVolume` in React and Svelte, `view` in React) no longer passes `null` to the toolpath controls, whose setters do not accept it; the cleared value is ignored, as an unset one already was, and a real value applies as before. React's `buildVolume={null}` used to throw `Cannot use 'in' operator` at mount and on clear, and `view={null}` threw a `RangeError` from the effect. A `null` `colorMode` at mount (React, Svelte) or set on `<gcode-preview>` before it connects no longer throws 'Cannot read properties of null'; it means the default.

- Updated dependencies [[`550aa30`](https://github.com/ChestnutLabs/gcode-preview/commit/550aa307677d29ed348241af764e3d5511661590), [`4d37541`](https://github.com/ChestnutLabs/gcode-preview/commit/4d37541f51faea81685ca7332192a4c0aa023232), [`8dfef50`](https://github.com/ChestnutLabs/gcode-preview/commit/8dfef50a02eeb97dae107aa024aff827d146ba6a), [`7cc3834`](https://github.com/ChestnutLabs/gcode-preview/commit/7cc38349bda15d0ed0dfe187f075cc6a0feac97e), [`a78b8a4`](https://github.com/ChestnutLabs/gcode-preview/commit/a78b8a481f686539664887efabebb3c50f0df7b0), [`aabeb4b`](https://github.com/ChestnutLabs/gcode-preview/commit/aabeb4b5f0470023111e461d2047e0ae3960d202), [`c8614dd`](https://github.com/ChestnutLabs/gcode-preview/commit/c8614dd36be9c028471f343296b74a5b59b5b06c), [`d11bf2b`](https://github.com/ChestnutLabs/gcode-preview/commit/d11bf2baa94acf664d5b88371ad1fb0f7c871f24)]:
  - @chestnutlabs/toolpath-core@0.25.0
  - @chestnutlabs/gcode-parser@0.25.0
  - @chestnutlabs/gcode-renderer-three@0.25.0
  - @chestnutlabs/gcode-preview-core@0.25.0
  - @chestnutlabs/gcode-model-renderer@0.25.0

## 0.24.0

### Minor Changes

- [#534](https://github.com/ChestnutLabs/gcode-preview/pull/534) [`eae5fda`](https://github.com/ChestnutLabs/gcode-preview/commit/eae5fdaa4ff69db94e6a30607bdeddb767863fe8) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The toolpath components now tell you when the renderer can't honour a setting ([#520](https://github.com/ChestnutLabs/gcode-preview/issues/520)). Before, only the
  lower-level `onEvent` received it.
  - **New event:** React `onRendererUnsupported`, Vue `@renderer-unsupported`, Svelte `on:rendererunsupported`, and
    `renderer-unsupported` on `<gcode-preview>`. The payload is `{ feature, message }`; the names match the `/model`
    viewers.
  - **When it fires:** on the 2D renderer (`renderer="2d"`), for a lens, pixel ratio, quality, camera mode, preset view,
    camera state, retraction markers, or a non-planar toolpath. It fires once per request, with no dedupe.
  - **At mount:** on every adapter, `quality`, `cameraMode`, `cameraFov` or `pixelRatio` set to a non-default value
    fires it once. A default (`'auto'`, `'perspective'`, a 50-degree lens, no ratio) fires nothing, written out or not.
  - **No extra 3D work at mount:** a 3D view no longer re-applies these props at mount, since it was built with them.
    Before, React and Svelte re-applied `quality`, which rebuilt the view when the parse finished before three.js
    loaded. React now builds the 3D view with `pixelRatio` too, like the other adapters, so under StrictMode the
    ratio set at mount reaches the live view.
  - **Svelte:** `quality`, `cameraMode`, `cameraFov` and `pixelRatio` now apply only when their value changes.
  - **Core `testing.ts`:** `ComponentHarness` callbacks gain an optional `onRendererUnsupported`, `MountedComponent`
    an optional `setCameraMode`, and `ComponentMountOptions` gains `cameraFov` and `pixelRatio`. Two conformance cases
    are new. A harness that doesn't wire the callback fails them with an explicit message.

- [#597](https://github.com/ChestnutLabs/gcode-preview/pull/597) [`d895700`](https://github.com/ChestnutLabs/gcode-preview/commit/d895700aeb702dbf5a5e1e00479881220ae97856) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - CNC and laser Cut moves are now their own toggleable move kind (`'cut'`), no longer hidden or dropped with travel.
  - **Fixes:** a Cut segment used to land in the travel chunk. Hiding travel hid the cuts (so a CNC file looked empty),
    and under decimation the cuts were dropped along with travel.
  - **Decimation:** cuts now follow the same rule as extrusion (kept if first/last of a layer or every Nth), so a large
    CNC file thins out instead of disappearing.
  - **New toggle:** `setKindVisible('cut', visible)`, `showCut` on Vue, React, Svelte and `renderStill` (default `true`),
    and `show-cut` / `showCut` on `<gcode-preview>`.
  - **2D view:** draws Cut moves too, and honours the same toggle (see the `gcode-renderer-2d` entry).
  - FDM files have no Cut moves and render exactly as before.

### Patch Changes

- [#564](https://github.com/ChestnutLabs/gcode-preview/pull/564) [`5a72612`](https://github.com/ChestnutLabs/gcode-preview/commit/5a72612a17dbcfa26c29b25c92fc683b8ab2326b) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Mutation sweep of the React, Vue and Svelte `/model` adapters.
  - **Svelte:** `<ModelViewer renderScope={null}>` now means "the whole source", as documented and as React and Vue
    already behave. Before, it threw `RangeError: renderScope must be an object` while the component was created.
  - **Testing seam:** `@chestnutlabs/gcode-model-renderer/testing` adds `makeModelRecordingGL().drawn()`,
    `makeTwoObjectModelSource()` and an opt-in guard (`ModelAdapterInstance.rebind` + `drawn`) that a runtime render
    scope and background survive a canvas rebind. Adapters that do not provide them are unaffected.

- [#565](https://github.com/ChestnutLabs/gcode-preview/pull/565) [`b792e0c`](https://github.com/ChestnutLabs/gcode-preview/commit/b792e0cb1b1d0680f125281b88eb03fc406390a0) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The `scrub`, `scrubTime` and `layerRange` props now keep applying across mount and source changes.
  - **A `scrub` prop set at mount now cuts the view.** In Vue, React and Svelte, `<GcodePreview scrub={1}>` with no
    `scrubTime` showed the whole toolpath: the unset `scrubTime` was sent as a clear at mount and replaced the cut.
    An unset prop now sends nothing. Changing a prop from a number to `null` still clears the cut.
  - **A `scrub`, `scrubTime` or `layerRange` prop now also applies to the next file when `source` changes.** It used
    to show the new file uncut while the prop still held its value. This holds on all four adapters (the
    `<gcode-preview>` `source` property included). A range or cut you set from a `ready` handler for the new file
    still wins, so a consumer that resets its range to the new file's layer count on `ready` ends on that range.
  - **When both `scrub` and `scrubTime` hold a value, `scrubTime` wins** at mount, and on a source change that leaves
    both props as they were, as it already did on `<gcode-preview>`. A prop that changes in the same update as `source`
    is applied last, so it wins: changing `scrub` together with `source` cuts the new file at the new `scrub`, even
    while `scrubTime` still holds its value.
  - **A `parse()` started from a `parse-complete` (`ready`) handler now owns a cut made right after it in the
    same handler.** The cut used to reach the file that was finishing and was lost when the new one loaded.

- [#557](https://github.com/ChestnutLabs/gcode-preview/pull/557) [`1e80ea2`](https://github.com/ChestnutLabs/gcode-preview/commit/1e80ea20ba70f40d6131bd96d571988d1fe1a3b7) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Two adapter fixes found by a mutation sweep of the React, Vue and Svelte toolpath components.
  - **Svelte:** `<GcodePreview>` no longer re-parses an unchanged `source` when `parseOptions` is a new object, which
    an inline `parseOptions={{ ... }}` is on every render ([#435](https://github.com/ChestnutLabs/gcode-preview/issues/435)). Only a changed `source` re-parses, and it uses the
    current `parseOptions`. React and Vue already worked this way. If you switched `.gcode.3mf` plates by
    changing only `parseOptions.plate`, start a fresh parse instead. The reliable route is
    `controls.parse(file, { plate })`; pass `bytes.slice()` for a `Uint8Array` that was already parsed. Assigning the
    same `File` object to `source` again is not a change, so it does not re-parse.
  - **React:** a plain `buildVolume` (`{ x, y, z }`) changed after mount is now applied, as in Vue and Svelte. Before,
    only a machine geometry was re-applied and the new size was silently ignored.

- [#596](https://github.com/ChestnutLabs/gcode-preview/pull/596) [`adae623`](https://github.com/ChestnutLabs/gcode-preview/commit/adae6230cda908bc20d95e9b5d3036b5298d871f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Errors now keep the original error, and `E_RENDERER_LOAD` says whether the 3D renderer failed to load or to start.
  - **`cause`.** `state.error`, the `error` and `parse-error` events and a failed `parse()` outcome now carry
    `cause` when there is an underlying error, on every adapter's callback and event too. For example, the browser's
    `SecurityError` behind `E_WORKER_CREATE_FAILED`, the error the WebGL renderer threw behind `E_RENDERER_LOAD`, or
    the renderer's `RangeError` behind `E_CONTROL_REJECTED`. Check `error.cause?.name` instead of matching on
    `message`. `cause` is for reading, not persisting: `structuredClone(state)` throws `DataCloneError` when a cause
    can't be copied. Errors with no underlying error have no `cause` key.
  - **`reason` on `E_RENDERER_LOAD`.** `'load'` means the renderer's code could not be downloaded (offline, or a
    stale deploy): reloading can help. `'start'` means it downloaded but could not start, usually because there is no
    WebGL: fall back to `renderer: { mode: '2d' }`. The code is still `E_RENDERER_LOAD`, so existing checks keep
    working.
  - **`E_POST_FAILED`** from `GcodeParseSession` now carries the browser's error (for example `DataCloneError`) on
    `error.cause`, as `E_WORKER_CREATE_FAILED` already did.
  - New exported types: `PreviewError` and `RendererFailureReason`, re-exported by every adapter.
  - **If your tests compare errors exactly:** an assertion like `expect(state.error).toEqual({ code, message })` now
    fails whenever a `cause` or `reason` is present. Use `toMatchObject({ code, message })`, or compare `.code` and
    `.message`.

- [`51145d8`](https://github.com/ChestnutLabs/gcode-preview/commit/51145d8dce4934c4f048bc33831161de5404210f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A bad viewer option now throws at once, not after the 3D renderer loads. Until now, a typo such as
  `cameraMode: 'ortho'` or a theme opacity of `2` passed to `createPreviewController` (or as an adapter prop) only
  failed inside the on-demand 3D load. The viewer then reported `E_RENDERER_LOAD` and showed no 3D view. The same value
  passed to a setter before the load came back later as `E_CONTROL_REJECTED`.
  - **Same rule, same message, earlier.** The constructor and the setters throw `RangeError` synchronously for
    `theme`, `buildVolume`, `cameraMode`, `qualityMode`, `progressivePreview`, `frameContent`,
    `interactionQuality` and `renderer.mode`, and for `setView` and `setCameraState`. Nothing is queued. Every value
    that works today still works.
  - **`null` and `undefined` are not an error.** An option left `null` (a cleared Vue prop or Svelte binding, say) gets
    the default; before, some of them (`buildVolume`, `qualityMode`, `progressivePreview`, `cameraMode`) threw or failed
    the 3D load. A prop cleared to `null` after mount leaves the current value. `setFrameContent` and `setInteractionQuality` with `null` or `undefined` apply `'all'` and
    `'off'`. `setBuildVolume(null)` does nothing (the current plate stays; on the model viewer it still removes the
    plate), and a `buildVolume: null` option lets a bed found in the file apply. `colorMode: null` still throws.
    Before, `setBuildVolume(null)` threw a `TypeError` from inside the renderer.
  - **Vue and Svelte:** `:build-volume="null"` (Vue) and `buildVolume={null}` (Svelte) no longer throw a `TypeError` at
    mount. On Svelte, an empty `qualityMode` or `progressivePreview` means the default, at mount as after it. Clearing
    `cameraMode`, `view`, `cameraFov` or `pixelRatio` to `null` after mount (plus `qualityMode` and
    `progressivePreview` on Vue) now keeps the current value. Before, it threw `RangeError` (a 2D viewer ignored some).
  - **2D viewers check too.** A bad 3D option on a `renderer: { mode: '2d' }` viewer used to be ignored. It now throws,
    as `cameraFov`, `pixelRatio` and `colorMode` already did. `frameContent`, `interactionQuality`, `setView` and
    `renderer.mode` had no check at all before, so a typo there now throws in every mode.
  - **New in `@chestnutlabs/gcode-renderer-three` (and `/lite`):** the checks themselves (`checkTheme`,
    `checkBuildVolume`, `checkCameraMode`, `checkCameraView`, `checkCameraState`, `checkCameraFov`, `checkPixelRatio`,
    `checkQualityMode`, `checkProgressivePreview`, `checkFrameContent`, `checkInteractionQuality`,
    `checkRendererMode`) and the allowed values as `readonly` arrays (`CAMERA_MODES`, `CAMERA_VIEWS`,
    `QUALITY_POLICIES`, `PROGRESSIVE_PREVIEW_MODES`, `FRAME_CONTENT_MODES`, `INTERACTION_QUALITY_MODES`,
    `RENDERER_MODES`), plus `MAX_GRID_LINES_PER_AXIS`. The renderer uses the same functions, so each rule exists once.
  - **Web Component:** `<gcode-preview>`'s `buildVolume = null` is now no volume, before and after connect. It threw a
    `TypeError` (`'bed' in null`). Otherwise unchanged: a bad property value throws, and a bad attribute value
    (`camera-mode="ortho"`) is ignored, as before.

- [#593](https://github.com/ChestnutLabs/gcode-preview/pull/593) [`7b459c8`](https://github.com/ChestnutLabs/gcode-preview/commit/7b459c8e0ec13fd9bed21c88b9fe2026fbb1cffb) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `<GcodePreview>` (Svelte): setting `source` to the same value again no longer re-parses, matching the React, Vue
  and Web Component adapters. Svelte counts an object prop as changed whenever it is set, so a parent that spreads
  props (`{...props}`) or sets `source={file}` again used to reload the file. To reload the same bytes, pass a new
  array or call `parse()`. Setting `source` to `null` and back still parses again.
- Updated dependencies [[`5a72612`](https://github.com/ChestnutLabs/gcode-preview/commit/5a72612a17dbcfa26c29b25c92fc683b8ab2326b), [`b792e0c`](https://github.com/ChestnutLabs/gcode-preview/commit/b792e0cb1b1d0680f125281b88eb03fc406390a0), [`dc4387f`](https://github.com/ChestnutLabs/gcode-preview/commit/dc4387f5361807fed66d9870294fa7400afd1079), [`7a95b00`](https://github.com/ChestnutLabs/gcode-preview/commit/7a95b00ce7ad65ae8f8d4090070d0ea583310446), [`eae5fda`](https://github.com/ChestnutLabs/gcode-preview/commit/eae5fdaa4ff69db94e6a30607bdeddb767863fe8), [`01d9d9f`](https://github.com/ChestnutLabs/gcode-preview/commit/01d9d9f9911eee0042d939d871fd10fc47a2932c), [`1c07e9d`](https://github.com/ChestnutLabs/gcode-preview/commit/1c07e9d05e5439319ca3095da50dd9aabb2ca6a2), [`53d2d47`](https://github.com/ChestnutLabs/gcode-preview/commit/53d2d47f04fe782dbf1dee232d34788f0122cb67), [`adae623`](https://github.com/ChestnutLabs/gcode-preview/commit/adae6230cda908bc20d95e9b5d3036b5298d871f), [`51145d8`](https://github.com/ChestnutLabs/gcode-preview/commit/51145d8dce4934c4f048bc33831161de5404210f), [`7b459c8`](https://github.com/ChestnutLabs/gcode-preview/commit/7b459c8e0ec13fd9bed21c88b9fe2026fbb1cffb), [`00120ff`](https://github.com/ChestnutLabs/gcode-preview/commit/00120ff15676daab70bc258741752453ed423a19), [`50ac885`](https://github.com/ChestnutLabs/gcode-preview/commit/50ac8851db4157061f06c93157420236a1349e25), [`e6ca4e8`](https://github.com/ChestnutLabs/gcode-preview/commit/e6ca4e857a1ee599ffc516562b022ece6bbebe8b), [`d895700`](https://github.com/ChestnutLabs/gcode-preview/commit/d895700aeb702dbf5a5e1e00479881220ae97856), [`2a8854d`](https://github.com/ChestnutLabs/gcode-preview/commit/2a8854d8ff7fdf9187dfb705d12fd3b5a04ec0d9), [`25e3de1`](https://github.com/ChestnutLabs/gcode-preview/commit/25e3de1a5881d9e2170fa53c22c386c846131dc8), [`6fb7153`](https://github.com/ChestnutLabs/gcode-preview/commit/6fb7153c483c44cbf73af636e2d0bef9af455d2c), [`c502ad7`](https://github.com/ChestnutLabs/gcode-preview/commit/c502ad7666684f9bb6d77df6ce34f5214ac4bafa), [`4713f01`](https://github.com/ChestnutLabs/gcode-preview/commit/4713f01671cf2487d2d85e4046c22fc3c9d2fcd1), [`eb6b74c`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6b74c0f9a8a7b0e28060d672d1021dab2a63d5), [`118f0b3`](https://github.com/ChestnutLabs/gcode-preview/commit/118f0b398ee7bd1afa2160ffbb3081fe4ff194a9), [`deed06d`](https://github.com/ChestnutLabs/gcode-preview/commit/deed06daa26391b8f01e4671bf660deca1dac4a5), [`eb6b74c`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6b74c0f9a8a7b0e28060d672d1021dab2a63d5), [`782f058`](https://github.com/ChestnutLabs/gcode-preview/commit/782f0587bd9ffd9eec3911b170bfd825cca8af08), [`e5c9013`](https://github.com/ChestnutLabs/gcode-preview/commit/e5c9013b62087cef3a71cb54d3f9671c44f565f1), [`5f43b93`](https://github.com/ChestnutLabs/gcode-preview/commit/5f43b93abd7ddc5f167d9a14824d00605aed63b7), [`53d2d47`](https://github.com/ChestnutLabs/gcode-preview/commit/53d2d47f04fe782dbf1dee232d34788f0122cb67), [`7b459c8`](https://github.com/ChestnutLabs/gcode-preview/commit/7b459c8e0ec13fd9bed21c88b9fe2026fbb1cffb), [`ffd8ce7`](https://github.com/ChestnutLabs/gcode-preview/commit/ffd8ce785489292791ea031b16d8f591e3461e7b), [`c0c799a`](https://github.com/ChestnutLabs/gcode-preview/commit/c0c799a6f5f24fd309cf9ac9a1c59da73c6f679f), [`6ac0492`](https://github.com/ChestnutLabs/gcode-preview/commit/6ac04923113acae681366f5b64b86f1976fc1759), [`e7e5bd4`](https://github.com/ChestnutLabs/gcode-preview/commit/e7e5bd432dd601a780f1f3809888e1f5aef5fb21), [`74e217d`](https://github.com/ChestnutLabs/gcode-preview/commit/74e217da4f3c3f6b5dfc8de276e51841929d2e5e), [`6b03f42`](https://github.com/ChestnutLabs/gcode-preview/commit/6b03f4221e5f0a552959fbed7f85124203d42f57)]:
  - @chestnutlabs/gcode-model-renderer@0.24.0
  - @chestnutlabs/gcode-preview-core@0.24.0
  - @chestnutlabs/gcode-parser@0.24.0
  - @chestnutlabs/gcode-renderer-three@0.24.0
  - @chestnutlabs/toolpath-core@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [[`3e133fd`](https://github.com/ChestnutLabs/gcode-preview/commit/3e133fd0e78f20d2cfdbbadd61b7fe4bb379abb1), [`d0c3fcc`](https://github.com/ChestnutLabs/gcode-preview/commit/d0c3fcc59e7973bcb0d39ba2278f830daa02fedd), [`d51d927`](https://github.com/ChestnutLabs/gcode-preview/commit/d51d927d848b68ce87439a6f968530878a9ab4f7), [`3ae53e9`](https://github.com/ChestnutLabs/gcode-preview/commit/3ae53e9cf687e62f0a4c2bfeee0900fb5a56d76c), [`d93de83`](https://github.com/ChestnutLabs/gcode-preview/commit/d93de834d6dc860701111f9588ea7beb0af2df2c), [`9a2c1fb`](https://github.com/ChestnutLabs/gcode-preview/commit/9a2c1fb3ae9d90c7c7940d5bf53aa3d58e3c9528), [`091b5d4`](https://github.com/ChestnutLabs/gcode-preview/commit/091b5d40e2e4a3670ccfc3615a299962914d72e5), [`792c3e8`](https://github.com/ChestnutLabs/gcode-preview/commit/792c3e8e578f8e465ea48600871e442821e2b8de), [`d171ad4`](https://github.com/ChestnutLabs/gcode-preview/commit/d171ad4f909ed8a333b2eff67ac3c656b6f3de34), [`d171ad4`](https://github.com/ChestnutLabs/gcode-preview/commit/d171ad4f909ed8a333b2eff67ac3c656b6f3de34), [`251e57f`](https://github.com/ChestnutLabs/gcode-preview/commit/251e57f6d38c231064792606b5a4bf44e1762b0c), [`d171ad4`](https://github.com/ChestnutLabs/gcode-preview/commit/d171ad4f909ed8a333b2eff67ac3c656b6f3de34), [`73be6d5`](https://github.com/ChestnutLabs/gcode-preview/commit/73be6d5e116acc2eabf5bb8416400bad70abeda6), [`3e1a11e`](https://github.com/ChestnutLabs/gcode-preview/commit/3e1a11ed171de55b4cf852aa3e5b94ddf69ac1ca), [`e6f159d`](https://github.com/ChestnutLabs/gcode-preview/commit/e6f159d605969ffe65c33ffe32767b2d61c43aac), [`bef4857`](https://github.com/ChestnutLabs/gcode-preview/commit/bef48574b7c2fc7f20f36a5641d006fbd904c93e), [`4d08cbc`](https://github.com/ChestnutLabs/gcode-preview/commit/4d08cbc86aa1672ebea6f9d312b376699db5ecf1)]:
  - @chestnutlabs/gcode-parser@0.23.0
  - @chestnutlabs/gcode-preview-core@0.23.0
  - @chestnutlabs/gcode-renderer-three@0.23.0
  - @chestnutlabs/gcode-model-renderer@0.23.0
  - @chestnutlabs/toolpath-core@0.23.0

## 0.22.0

### Minor Changes

- [#484](https://github.com/ChestnutLabs/gcode-preview/pull/484) [`7912c65`](https://github.com/ChestnutLabs/gcode-preview/commit/7912c65b63cab190e33b95fad68c69332432d662) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The source-model viewer can draw a build plate. It is opt-in: with no `buildVolume` the viewer and
  the stills render exactly as before.
  - **Plate.** `createModelViewer`, `createModelPreviewController` and `renderModelStill` take `buildVolume`
    (the full `BuildVolumeDef`: shape, `min`, excluded regions), `theme` and `cameraFov`; the controller and
    viewer gain `setBuildVolume`, `setTheme` and `setCameraFov`. `studioTheme` and `STUDIO_CAMERA_FOV` are
    re-exported. Stills draw the plate too, so a saved thumbnail matches the live view.
  - **Honest placement.** A source file's transforms do not prove where its parts sit on a plate, so
    `ModelPreviewState` (and `ModelReadyInfo` and the still result) report `placement`: `'known'` (a
    Bambu/Orca project made for your bed whose parts lie on your plate, within 1 mm), `'inferred'` (such a
    project shifted by whole multi-plate workspace cells), `'approximated'` (anything else, centred on your
    plate at z = 0; a project made for a different printer's bed is shown centred on your plate and labelled
    approximated), or `null` (no plate drawn: no `buildVolume`, nothing shown, or the render scope spans more
    than one declared plate).
    `placementOffset` is the offset applied. It is presentation-only: `ModelScene` and `bounds` stay authored,
    picking works through it, and the camera, resize re-fit and contact shadow use the presented position.
    The `inferred` rule uses an observed workspace-cell size and is pending a real two-plate fixture.
  - **Theme subset.** The model viewer honours only the plate and backdrop fields of `Theme`. Lights and
    `materialPreset` are deliberately not applicable: model lighting does not change under a theme.
  - **Background.** Precedence is `capture({ background })`, then `theme.background`, then the `background`
    option / `setBackground` (now the fallback tier: it has no visible effect while the theme sets a
    background), then transparent.
  - **Capture.** `capture({ includeBuildVolume: false })` now hides the plate and its shadow on the model
    viewer (it used to be a no-op there).
  - **Lens.** `cameraFov` is in degrees, [10, 120]; outside it throws `RangeError` synchronously (also before a
    canvas binds), and the controller remembers it across canvas rebinds. The camera re-fits when it changes
    while the viewer is auto-framing.
  - **`ModelScene.source` (public, additive).** `{ slicerProject?: 'bambu-orca', printableArea? }` records what
    a 3MF itself says: `'bambu-orca'` only when it carries a Bambu/Orca project config, and `printableArea`
    (the bed box of its `printable_area`) only when that is a valid polygon. Absence means the file did not
    say; it is never inferred from geometry. A consumer-supplied `filamentPalette` still wins for colours, and
    a malformed `project_settings.config` still just loses the palette. `ModelReadyInfo` and `RenderModelStillResult`
    gain `placement` / `placementOffset`, and `ModelViewer` gains `getPlacement()`.
  - **Adapters (`/model` on all four).** `buildVolume`, `theme` and `cameraFov` as props (Vue, React, Svelte)
    and `buildVolume` / `theme` as properties plus a `camera-fov` attribute and `cameraFov` property on
    `<gcode-model-viewer>`; the three setters are on `controls`. An invalid `camera-fov` attribute is
    ignored and the last valid lens kept; an invalid property value throws.
  - The shared model parity guard requires the three setters and the two state fields, and
    `@chestnutlabs/gcode-model-renderer/testing` adds `makeModelRecordingGL()`.

  `@chestnutlabs/gcode-renderer-three` is a docs-only patch: the `capture()` option comment now says the model
  viewer honours `includeBuildVolume`.

- [#485](https://github.com/ChestnutLabs/gcode-preview/pull/485) [`7469a64`](https://github.com/ChestnutLabs/gcode-preview/commit/7469a643f1398d6ef9e4fbb39b89b4aa092a80d9) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The toolpath viewer now draws the Studio look and has a camera lens control. With no theme set
  and the default lens, it renders exactly as before.
  - **Studio look in the toolpath viewer.** `setTheme(studioTheme('dark' | 'light'))`, or the `theme` prop,
    now draws the theme's vertical-gradient `background` and its `contactShadow`: a soft footprint shadow under
    the toolpath, part of the plate. The shadow needs a build volume and loaded content, and
    `capture({ includeBuildVolume: false })` hides it with the plate. A gradient background used to fall back
    to no background.
  - **Camera lens.**
    - New `renderer.cameraFov` controller option and `controls.setCameraFov(degrees)`: a vertical field of
      view in [10, 120], default 50 (`STUDIO_CAMERA_FOV` is 32). Out of range throws `RangeError`; it is never
      clamped. The throw is synchronous, even before the 3D renderer has loaded.
    - Framing reads the lens, so the model fits at any value. A live change keeps the framing without a
      re-fit and emits no `camera-changed`. The lens is kept across canvas rebinds.
    - The 2D renderer reports `setCameraFov` as `renderer-unsupported`, the same as `setCameraMode`.
  - **Stills.** `renderStill` gains a top-level `cameraFov`. An explicit `camera.fov` still wins.
  - **Adapters.** Vue, React and Svelte gain a declarative `cameraFov` prop; leaving it unset keeps the
    current lens. `<gcode-preview>` gains a `camera-fov` attribute and a `cameraFov` property. Setting the
    property out of range throws `RangeError`; a bad attribute value is ignored, and the element keeps the
    last valid lens.
  - `gcode-preview-core` re-exports `studioTheme` and `STUDIO_CAMERA_FOV`, so you don't need to import from
    the renderer package.
  - `ToolpathRenderer` gains `cameraFov` (option and getter) and `setCameraFov`. `PreviewRenderer` gains an
    optional `setCameraFov`, so an existing custom renderer still type-checks.

- [#498](https://github.com/ChestnutLabs/gcode-preview/pull/498) [`2ad2a75`](https://github.com/ChestnutLabs/gcode-preview/commit/2ad2a75948b2092831638a5980412cad03bf9a72) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The model viewer can now hide the build-volume cage, like the toolpath viewer. Call
  `controls.setBuildVolumeCage(false)`, pass `showVolumeCage: false` when you create it, or set
  `showVolumeCage={false}` on the `/model` components (`show-volume-cage="false"` on `<gcode-model-viewer>`).
  The plate, its grid and the contact shadow stay, and the model does not move. The setting is kept when
  you change the bed, theme or plate scope. If you don't set it, nothing changes: the cage is drawn.

- [#495](https://github.com/ChestnutLabs/gcode-preview/pull/495) [`3b15da8`](https://github.com/ChestnutLabs/gcode-preview/commit/3b15da8ef9d0ea79766008f3f4b210d084979d62) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - New opt-in `pixelRatio` for sharper interactive views on HiDPI screens. If you don't set it, nothing
  changes: the renderer keeps its own ratio (1 for the built-in renderer, whatever a custom
  `createRenderer` was set to).
  - **What it takes.** A number in (0, 4], or `'device'`. `'device'` uses the screen's `devicePixelRatio`,
    capped at 2, and follows it live when it changes, for example when the window moves to another monitor
    or the browser zoom changes. Anything else throws `RangeError`. Values are never clamped, and
    `'device'` must be that exact lowercase string.
  - **Cost.** A higher ratio shades more pixels: ratio 2 fills 4× the fragments of ratio 1. That is fine
    for a single viewer. On pages with many viewers, or on weak GPUs, leave it unset or use a number.
  - **Orbiting.** `interactionQuality: 'auto'` still lowers detail while the camera moves and settles back
    on your ratio. A change made mid-gesture applies at once, still reduced, and the gesture settles on
    the new ratio.
  - **`capture()`.** With no `width`/`height`: unset, the default image is the resting drawing-buffer size,
    as before, whatever renderer you use (with the built-in renderer that is the CSS size). With a
    `pixelRatio` set, it is the canvas's CSS size whatever the ratio. So with the built-in renderer, setting
    a ratio never changes the default image size. Pass `width`/`height` for a crisper image. This also fixes
    an unsized `capture()` taken during an orbit with `interactionQuality: 'auto'`: it used to return the
    reduced-detail size, and now returns the resting size.
  - **Where to set it.**
    - Toolpath viewer: the `renderer.pixelRatio` controller option and `controls.setPixelRatio(ratio)`. It
      is validated synchronously, even before the 3D renderer loads, and kept across canvas rebinds.
    - Model viewer: the `pixelRatio` option and `controls.setPixelRatio(ratio)` on
      `createModelPreviewController` and `createModelViewer`.
    - Vue, React and Svelte: a declarative `pixelRatio` prop on `GcodePreview` and on the `/model`
      `ModelViewer`. Leaving it unset keeps the current ratio.
    - `<gcode-preview>` and `<gcode-model-viewer>`: a `pixel-ratio` attribute and a `pixelRatio` property.
      Setting the property to an invalid value throws `RangeError`. A bad attribute value is ignored, and
      the element keeps the last valid ratio.
  - **2D renderer.** `setPixelRatio` reports `renderer-unsupported` (feature `quality`), and the 2D view
    keeps its own resolution.
  - **Stills.** `renderStill` and `renderModelStill` have no pixel-ratio option; size a still with
    `width`/`height`.
  - **Lower-level API.** `ToolpathRenderer` and `InteractiveStage` gain a `pixelRatio` option and
    `setPixelRatio`. `InteractionQualityController` gains `rebase(ratio)`, `currentRatio` and
    `reduction`. `PreviewRenderer`
    gains an optional `setPixelRatio`, so an existing custom renderer still type-checks. New exports:
    the `PixelRatioOption` type (also from `gcode-preview-core`), `DEVICE_PIXEL_RATIO_CAP`, and the
    `DisplayEnv` / `MediaQueryListLike` types (an injectable display for tests).

### Patch Changes

- Updated dependencies [[`f805747`](https://github.com/ChestnutLabs/gcode-preview/commit/f8057473fdd72b906562ffe4c19f838e864a3a82), [`3a76509`](https://github.com/ChestnutLabs/gcode-preview/commit/3a7650900ed1c07c065f614c087777e09cd07ca2), [`815f095`](https://github.com/ChestnutLabs/gcode-preview/commit/815f0954ba3687b9a96bb35cd0813de2d63ec281), [`7912c65`](https://github.com/ChestnutLabs/gcode-preview/commit/7912c65b63cab190e33b95fad68c69332432d662), [`84e664a`](https://github.com/ChestnutLabs/gcode-preview/commit/84e664a4794cc80e8ea5377f53448995522bef2c), [`7469a64`](https://github.com/ChestnutLabs/gcode-preview/commit/7469a643f1398d6ef9e4fbb39b89b4aa092a80d9), [`38fa875`](https://github.com/ChestnutLabs/gcode-preview/commit/38fa8751de9cb874a51038b4adfb69088270aa19), [`2ad2a75`](https://github.com/ChestnutLabs/gcode-preview/commit/2ad2a75948b2092831638a5980412cad03bf9a72), [`3fe25f4`](https://github.com/ChestnutLabs/gcode-preview/commit/3fe25f4d8d66ab1f37d23892365fb33d2c813ff6), [`33a6e9d`](https://github.com/ChestnutLabs/gcode-preview/commit/33a6e9d1075b97765cece7734a72bcf1c0aceb25), [`3b15da8`](https://github.com/ChestnutLabs/gcode-preview/commit/3b15da8ef9d0ea79766008f3f4b210d084979d62), [`f1544a3`](https://github.com/ChestnutLabs/gcode-preview/commit/f1544a35298ecd77ea48422c7475b6b75da0d6b4)]:
  - @chestnutlabs/gcode-parser@0.22.0
  - @chestnutlabs/gcode-renderer-three@0.22.0
  - @chestnutlabs/gcode-model-renderer@0.22.0
  - @chestnutlabs/gcode-preview-core@0.22.0
  - @chestnutlabs/toolpath-core@0.22.0

## 0.21.2

### Patch Changes

- Updated dependencies [[`3075656`](https://github.com/ChestnutLabs/gcode-preview/commit/3075656ec105773869bea720c54a4d792bfd51c7), [`be7a9dc`](https://github.com/ChestnutLabs/gcode-preview/commit/be7a9dcbce055ec4424059d0952058b6f99e2be9), [`35b7381`](https://github.com/ChestnutLabs/gcode-preview/commit/35b73813d61a08a88db38a018a0aac5dce71b861), [`6bfe00a`](https://github.com/ChestnutLabs/gcode-preview/commit/6bfe00a73b0b01c5372238f9d73c5eb8adca9001)]:
  - @chestnutlabs/gcode-renderer-three@0.21.2
  - @chestnutlabs/gcode-model-renderer@0.21.2
  - @chestnutlabs/gcode-preview-core@0.21.2
  - @chestnutlabs/gcode-parser@0.21.2
  - @chestnutlabs/toolpath-core@0.21.2

## 0.21.1

### Patch Changes

- Updated dependencies [[`8d4464f`](https://github.com/ChestnutLabs/gcode-preview/commit/8d4464fbf9a24f942a71752838a9c0dc186917d9), [`a00f525`](https://github.com/ChestnutLabs/gcode-preview/commit/a00f52513f10b3afbc09ddb04dfe74f7c3885602)]:
  - @chestnutlabs/gcode-model-renderer@0.21.1
  - @chestnutlabs/gcode-parser@0.21.1
  - @chestnutlabs/gcode-preview-core@0.21.1
  - @chestnutlabs/gcode-renderer-three@0.21.1
  - @chestnutlabs/toolpath-core@0.21.1

## 0.21.0

### Patch Changes

- Updated dependencies [[`ae84362`](https://github.com/ChestnutLabs/gcode-preview/commit/ae8436236d1fbf94520ab70777d6325e75d8fb21)]:
  - @chestnutlabs/gcode-model-renderer@0.21.0
  - @chestnutlabs/gcode-renderer-three@0.21.0
  - @chestnutlabs/gcode-preview-core@0.21.0
  - @chestnutlabs/gcode-parser@0.21.0
  - @chestnutlabs/toolpath-core@0.21.0

## 0.20.1

### Patch Changes

- Updated dependencies [[`672fe42`](https://github.com/ChestnutLabs/gcode-preview/commit/672fe42c9391608adb3b816a6369d86b9f34307e), [`672fe42`](https://github.com/ChestnutLabs/gcode-preview/commit/672fe42c9391608adb3b816a6369d86b9f34307e), [`672fe42`](https://github.com/ChestnutLabs/gcode-preview/commit/672fe42c9391608adb3b816a6369d86b9f34307e)]:
  - @chestnutlabs/gcode-renderer-three@0.20.1
  - @chestnutlabs/gcode-parser@0.20.1
  - @chestnutlabs/gcode-model-renderer@0.20.1
  - @chestnutlabs/gcode-preview-core@0.20.1
  - @chestnutlabs/toolpath-core@0.20.1

## 0.20.0

### Minor Changes

- [#427](https://github.com/ChestnutLabs/gcode-preview/pull/427) [`8810ba4`](https://github.com/ChestnutLabs/gcode-preview/commit/8810ba43f1641362e1705e713a8afe93659f740a) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Close the dark-capability gaps so no shipped capability is reachable only through the
  `raw.renderer()` escape hatch, with full parity across all four framework adapters (DD-031).

  **New on the public controller (`GcodePreviewControls`), so it flows to every adapter's `controls`:**
  - `getRenderStats()` — the DD-027 render-diagnostics snapshot (backend, GPU, geometry mode, build
    parallelism, timings), previously reachable only on the Three renderer. Returns `null` on the 2D
    renderer (which produces no GPU/geometry diagnostics — never a fabricated stats object).
  - `pickSegment(ndcX, ndcY, threshold?)` — source-mapping / segment picking, previously renderer-only.
  - `isColorModeAvailable(mode)` — the honest per-file color-mode capability gate.

  **New capability-aware state (`GcodePreviewState`):** `availableColorModes`, `hasRetractions`,
  `hasColorChanges` — refreshed after each parse, so a UI can offer and _explain_ controls instead of
  guessing (e.g. gray out feature coloring on a file with no feature roles, with a reason).

  **Adapter parity:**
  - `hiddenFeatureRoles` is now a declarative prop (Vue/React/Svelte) and a `hidden-feature-roles`
    attribute (Web Component) — the declarative form of `setFeatureRoleVisible` (hide Skirt/Brim to
    declutter a part). Gate it on `capabilities.featureRoles`.
  - `capture()` is now a top-level method on the Vue/React/Svelte handles too, matching the Web
    Component's `element.capture()`.
  - Web Component: `renderer`/`adjacentLayers` gain property accessors; the package now also re-exports
    `RendererMode` and `PreviewRenderer`.

  All additive — existing code keeps working unchanged; the 2D renderer honors the widened contract as
  documented no-ops / honest `null`. The portable behavioral suite is extended (layer-range, color-mode
  gating, diagnostics + picking reachability) and gains a controls-completeness parity guard so a
  capability can no longer ship in core and silently vanish from an adapter.

- [#427](https://github.com/ChestnutLabs/gcode-preview/pull/427) [`b25ddb6`](https://github.com/ChestnutLabs/gcode-preview/commit/b25ddb68fdf4a5b12689c67f411e7d8c316086bb) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Make interactive **source-model viewing** (STL / 3MF) a first-class, declarative half of the SDK —
  the Prepare side alongside the toolpath Preview side — so consumers no longer have to drop to the
  imperative `createModelViewer` engine to show a model in a framework (DD-031).

  **New framework-neutral controller** (`@chestnutlabs/gcode-model-renderer`):
  - `createModelPreviewController(options)` — the Prepare-side analogue of `gcode-preview-core`'s toolpath
    controller. It wraps the existing `createModelViewer` engine unchanged and adds what a framework
    binding needs: canvas-deferred construction with `bindCanvas` (rebuilding on a canvas swap and
    replaying the last source), a reactive `getState()`/`onStateChange()` snapshot derived from the
    engine's events (`ModelPreviewState`: `loading`/`ready`/`rendererSupported`/`objectCount`/`materials`/
    `instancedCount`/`decimationApplied`/`bounds`/`plates`/`hasPlates`/`cameraState`/`progress`/`error`),
    and an op queue for calls made before the canvas binds. `ModelPreviewControls` exposes `setSource`,
    `setView`, get/`setCameraState`, `setBackground`, `setInteractionQuality`, `setRenderScope`, `frame`,
    `resize`, and `capture`.
  - A portable model behavioral suite ships via the `@chestnutlabs/gcode-model-renderer/testing` subpath
    (`runModelBehavioralSuite`) with controls/state completeness parity guards.

  **New `/model` adapter subpath on every framework** — thin shells over the one controller, mirroring
  each framework's toolpath idiom:
  - `@chestnutlabs/gcode-preview-react/model` — `useModelViewer` hook + `<ModelViewer>` component.
  - `@chestnutlabs/gcode-preview-vue/model` — `useModelViewer` composable + `<ModelViewer>` component.
  - `@chestnutlabs/gcode-preview-svelte/model` — `createModelViewer` store/action + the raw
    `@chestnutlabs/gcode-preview-svelte/model/ModelViewer.svelte` component.
  - `@chestnutlabs/gcode-preview-element/model` (+ `/model/define`) — the `<gcode-model-viewer>` custom
    element (tag chosen to avoid the reserved `<model-viewer>`).

  All additive — the toolpath surface is unchanged, and toolpath-only consumers don't pull the model
  renderer (it lives behind the opt-in `/model` subpath). Every adapter passes the portable model
  behavioral suite; each package gains `@chestnutlabs/gcode-model-renderer` as a dependency.

### Patch Changes

- Updated dependencies [[`718d1bd`](https://github.com/ChestnutLabs/gcode-preview/commit/718d1bde45856b58c37580d629da6d177f9f2004), [`8810ba4`](https://github.com/ChestnutLabs/gcode-preview/commit/8810ba43f1641362e1705e713a8afe93659f740a), [`b25ddb6`](https://github.com/ChestnutLabs/gcode-preview/commit/b25ddb68fdf4a5b12689c67f411e7d8c316086bb)]:
  - @chestnutlabs/gcode-renderer-three@0.20.0
  - @chestnutlabs/gcode-preview-core@0.20.0
  - @chestnutlabs/gcode-model-renderer@0.20.0
  - @chestnutlabs/gcode-parser@0.20.0
  - @chestnutlabs/toolpath-core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [[`81690dc`](https://github.com/ChestnutLabs/gcode-preview/commit/81690dcfece21d6fd11074ad7a264bcfc9edf455)]:
  - @chestnutlabs/gcode-renderer-three@0.19.0
  - @chestnutlabs/gcode-preview-core@0.19.0
  - @chestnutlabs/toolpath-core@0.19.0
  - @chestnutlabs/gcode-parser@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies [[`5144890`](https://github.com/ChestnutLabs/gcode-preview/commit/51448906f87ca09f3ed11f1286f7b79356110a83), [`bcb4b78`](https://github.com/ChestnutLabs/gcode-preview/commit/bcb4b786fcfc6a2e967d8bfff1d4fd3a06731681), [`dc89056`](https://github.com/ChestnutLabs/gcode-preview/commit/dc890568d45e59635b9994d8409ef6cdc0847f80), [`0ebeadf`](https://github.com/ChestnutLabs/gcode-preview/commit/0ebeadfa839e52baf243ef07b5807f3974bbac7e), [`c950339`](https://github.com/ChestnutLabs/gcode-preview/commit/c95033908e3ebaeb07b6f7e6f2487672dcc463f0)]:
  - @chestnutlabs/gcode-parser@0.18.0
  - @chestnutlabs/gcode-renderer-three@0.18.0
  - @chestnutlabs/gcode-preview-core@0.18.0
  - @chestnutlabs/toolpath-core@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`d1de1b4`](https://github.com/ChestnutLabs/gcode-preview/commit/d1de1b407389321442289a5be5d3104c60b68060), [`63e191c`](https://github.com/ChestnutLabs/gcode-preview/commit/63e191cd5e3a36f697ba660c17cf5c7d28406af0), [`214b0db`](https://github.com/ChestnutLabs/gcode-preview/commit/214b0db2dd9d8aa177d80969bdb59173d33121a3), [`b362f9a`](https://github.com/ChestnutLabs/gcode-preview/commit/b362f9a81232a21ff35a4a23d84c6300db83f28f)]:
  - @chestnutlabs/gcode-renderer-three@0.17.0
  - @chestnutlabs/gcode-preview-core@0.17.0
  - @chestnutlabs/toolpath-core@0.17.0
  - @chestnutlabs/gcode-parser@0.17.0

## 0.16.0

### Minor Changes

- [#395](https://github.com/ChestnutLabs/gcode-preview/pull/395) [`70b1f5b`](https://github.com/ChestnutLabs/gcode-preview/commit/70b1f5bae3458f21c44950d17fc8c6e413ea8570) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(adapters): surface the staged-progress `stage` event (DD-029 Phase A)

  All four framework adapters now forward the DD-029 `stage` event with identical semantics: Vue `@stage`,
  React `onStage`, Svelte `dispatch('stage')`, Element `stage` CustomEvent — each carrying
  `{ stage, progress?, detail? }` (`building-geometry` carries a real fraction + `{built,total}`). A
  consumer can render honest `parsing → classifying → building-geometry → preparing-gpu → ready` status
  without framework-specific hacks. Additive; existing events unchanged.

### Patch Changes

- Updated dependencies [[`6587d99`](https://github.com/ChestnutLabs/gcode-preview/commit/6587d9994dde77dd5488136e9b46257661c16c2e), [`1c54132`](https://github.com/ChestnutLabs/gcode-preview/commit/1c54132a39713c3c6d582e0b6820b411eff40d20), [`fdc9111`](https://github.com/ChestnutLabs/gcode-preview/commit/fdc9111c0917af55e41fff9d20464ebbc3444589), [`12deb4d`](https://github.com/ChestnutLabs/gcode-preview/commit/12deb4d79891cfab39b1a9c8d1f3f93665564a9e), [`ecfa56b`](https://github.com/ChestnutLabs/gcode-preview/commit/ecfa56b098d721cd5d636f594d07eda9ac2be067), [`70b1f5b`](https://github.com/ChestnutLabs/gcode-preview/commit/70b1f5bae3458f21c44950d17fc8c6e413ea8570), [`808dc56`](https://github.com/ChestnutLabs/gcode-preview/commit/808dc56bf377a435bc457d16fc51e195734e2bb5), [`affc879`](https://github.com/ChestnutLabs/gcode-preview/commit/affc8796583be309ce469969f2777a833253549a), [`f3ce24f`](https://github.com/ChestnutLabs/gcode-preview/commit/f3ce24ff5439ef44ca4bac8a12eda91d187f410f), [`de453cb`](https://github.com/ChestnutLabs/gcode-preview/commit/de453cb3a84275dc27c89c20381c7f91289a6a83), [`9cd66b2`](https://github.com/ChestnutLabs/gcode-preview/commit/9cd66b2f23aa32c8832d9e9da13c025cf86278b1), [`41d2dcf`](https://github.com/ChestnutLabs/gcode-preview/commit/41d2dcf49d28268c13d4d1dbaf4604a9efaacfaf), [`bf032d2`](https://github.com/ChestnutLabs/gcode-preview/commit/bf032d2b4e0ce36dcbd8020caead2a512ca3b618)]:
  - @chestnutlabs/gcode-renderer-three@0.16.0
  - @chestnutlabs/gcode-preview-core@0.16.0
  - @chestnutlabs/gcode-parser@0.16.0
  - @chestnutlabs/toolpath-core@0.16.0

## 0.15.0

### Minor Changes

- [#373](https://github.com/ChestnutLabs/gcode-preview/pull/373) [`8229075`](https://github.com/ChestnutLabs/gcode-preview/commit/8229075e2737c360c5d255e438ce140f4fbb13da) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `progressivePreview` — a during-parse preview curtain over the [#60](https://github.com/ChestnutLabs/gcode-preview/issues/60) streaming preview

  New public option/prop/attribute (renderer + core controller + all four adapters), plus a
  `setProgressivePreview` control. It governs only what shows WHILE parsing — orthogonal to
  `quality`/`qualityMode`, which govern the FINAL representation:
  - **`'lines'`** (default, backward-compatible): stream the progressive line preview as it parses,
    then replace it with the final build. Existing behaviour — unchanged for current consumers.
  - **`'hold'`**: keep parsing/building and keep emitting progress (`previewAppend`; `parse-progress`
    flows in every mode), but reveal NO incomplete/neutral line preview — the first thing shown is the
    final, correctly-coloured, policy-quality build. A single clean reveal with a live progress signal,
    removing the "renders neutral, then re-renders coloured" double-take on streamed files.
  - **`'off'`**: suppress the progressive preview entirely (no geometry, no `previewAppend`) — the
    consumer supplies its own loading/progress treatment until the final build is revealed.

  The revealed representation is always the policy-correct one (full tubes at `full`, disclosed lines
  at `adaptive` per budget) — never a silent large-file lines fallback (DD-023 alignment). 3D only;
  the 2D renderer is a no-op (it has its own low-resource progressive cut).

### Patch Changes

- Updated dependencies [[`8229075`](https://github.com/ChestnutLabs/gcode-preview/commit/8229075e2737c360c5d255e438ce140f4fbb13da)]:
  - @chestnutlabs/gcode-renderer-three@0.15.0
  - @chestnutlabs/gcode-preview-core@0.15.0
  - @chestnutlabs/gcode-parser@0.15.0
  - @chestnutlabs/toolpath-core@0.15.0

## 0.14.0

### Minor Changes

- [#367](https://github.com/ChestnutLabs/gcode-preview/pull/367) [`60e24e1`](https://github.com/ChestnutLabs/gcode-preview/commit/60e24e15b6b72e9aa097f4d2fd22b0c91a480cea) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): `qualityMode` fidelity policy — Full / Adaptive / Fast (DD-023 §4 D6, Phase B)

  Adds a `qualityMode` option/prop (and `setQualityMode`) across the toolpath renderer, the core controller,
  and all four adapters — the fidelity **policy**, distinct from the geometry `quality` tier (`lines`/`tubes`):
  - **`'full'`** — render the COMPLETE representation: no every-Nth decimation, full-radial continuous tubes,
    and **no budget-driven tubes→lines fallback** (only the per-chunk vertex safety net remains). So a normal
    large plate renders at full quality on capable hardware instead of being gated down by the static ceilings.
  - **`'adaptive'`** (default) — the capability-aware auto path (`auto` decimation + `tubeByteBudget`
    cross-section coarsening, disclosed). Reproduces today's behaviour exactly.
  - **`'fast'`** — explicitly trade fidelity for responsiveness (flat lines).

  This is the consumer control from the DD-023 Phase B contract: a user/admin picks the policy; `'full'` never
  silently degrades. Capability-aware **auto** budget selection (classifier-driven Adaptive) and the
  too-heavy-for-this-client signal land in a later increment. Additive — the default `'adaptive'` preserves
  current behaviour.

### Patch Changes

- Updated dependencies [[`60e24e1`](https://github.com/ChestnutLabs/gcode-preview/commit/60e24e15b6b72e9aa097f4d2fd22b0c91a480cea), [`c99b221`](https://github.com/ChestnutLabs/gcode-preview/commit/c99b2219566b6427c3d11d37be04876415db3bea)]:
  - @chestnutlabs/gcode-renderer-three@0.14.0
  - @chestnutlabs/gcode-preview-core@0.14.0
  - @chestnutlabs/gcode-parser@0.14.0
  - @chestnutlabs/toolpath-core@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [[`377fc70`](https://github.com/ChestnutLabs/gcode-preview/commit/377fc7076e42a6044a9e10f2d4b27bd99fa133f3), [`f14849d`](https://github.com/ChestnutLabs/gcode-preview/commit/f14849d5f88eb9957a75bccf2f14da75ebb44a4e), [`b8dd6a7`](https://github.com/ChestnutLabs/gcode-preview/commit/b8dd6a7ce05add28f922a7f71641eebe0778a146), [`3be5312`](https://github.com/ChestnutLabs/gcode-preview/commit/3be531219cede19168ddf042ee7954c14d73d74c)]:
  - @chestnutlabs/gcode-renderer-three@0.13.0
  - @chestnutlabs/gcode-preview-core@0.13.0
  - @chestnutlabs/gcode-parser@0.13.0
  - @chestnutlabs/toolpath-core@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [[`8bd6bbd`](https://github.com/ChestnutLabs/gcode-preview/commit/8bd6bbd1dfe7539ee4e3357f84de74c2eb703462)]:
  - @chestnutlabs/gcode-renderer-three@0.12.0
  - @chestnutlabs/gcode-preview-core@0.12.0
  - @chestnutlabs/gcode-parser@0.12.0
  - @chestnutlabs/toolpath-core@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-parser@0.11.0
  - @chestnutlabs/gcode-preview-core@0.11.0
  - @chestnutlabs/gcode-renderer-three@0.11.0
  - @chestnutlabs/toolpath-core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`33c4652`](https://github.com/ChestnutLabs/gcode-preview/commit/33c46528967b88d5b67ab81e61a3ab7f7e1cdc79), [`a6ae736`](https://github.com/ChestnutLabs/gcode-preview/commit/a6ae736dab468960939b477964790c6ce9130572)]:
  - @chestnutlabs/gcode-preview-core@0.10.0
  - @chestnutlabs/gcode-renderer-three@0.10.0
  - @chestnutlabs/gcode-parser@0.10.0
  - @chestnutlabs/toolpath-core@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies [[`cc6e1f6`](https://github.com/ChestnutLabs/gcode-preview/commit/cc6e1f6b48e531bc991cb1c7c53846ccbf7ca522), [`dd535d6`](https://github.com/ChestnutLabs/gcode-preview/commit/dd535d64ac71bbd876e83e81dccc6dbb046bf689), [`3299760`](https://github.com/ChestnutLabs/gcode-preview/commit/32997607dbd30db79c91d14d2d8383d99be933af)]:
  - @chestnutlabs/gcode-renderer-three@0.9.0
  - @chestnutlabs/gcode-preview-core@0.9.0
  - @chestnutlabs/gcode-parser@0.9.0
  - @chestnutlabs/toolpath-core@0.9.0

## 0.8.1

### Patch Changes

- Updated dependencies [[`92ae9a2`](https://github.com/ChestnutLabs/gcode-preview/commit/92ae9a2532e7ecc1a7b9938eda442d105e4f31b4)]:
  - @chestnutlabs/gcode-parser@0.8.1
  - @chestnutlabs/gcode-preview-core@0.8.1
  - @chestnutlabs/gcode-renderer-three@0.8.1
  - @chestnutlabs/toolpath-core@0.8.1

## 0.8.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-parser@0.8.0
  - @chestnutlabs/gcode-preview-core@0.8.0
  - @chestnutlabs/gcode-renderer-three@0.8.0
  - @chestnutlabs/toolpath-core@0.8.0

## 0.7.0

### Minor Changes

- [#310](https://github.com/ChestnutLabs/gcode-preview/pull/310) [`bbdef97`](https://github.com/ChestnutLabs/gcode-preview/commit/bbdef97d8a1eb77a3864291918f7f5aace559ff2) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Decouple the build-volume **wireframe cage** from the bed/plate ([#306](https://github.com/ChestnutLabs/gcode-preview/issues/306) item 6). The cage (the box up to
  the volume height) is now independently toggleable: a new `controls.setBuildVolumeCage(visible)` and a
  `showVolumeCage` prop across all four adapters (`show-volume-cage` attribute on the element), plus a
  `BuildVolumeStyle.showCage` option. Default `true` (unchanged look); set `false` to show only the
  printable bed/plate without the whole machine-volume cage. The 2D renderer treats it as a documented
  no-op. Toggling flips the named `volumeCage` object in place (no geometry rebuild).

- [#313](https://github.com/ChestnutLabs/gcode-preview/pull/313) [`39ede6e`](https://github.com/ChestnutLabs/gcode-preview/commit/39ede6ebc0a1ba594a391f1b33db2bdf3445d414) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Frame-to-content: frame the printed **object**, not the skirt/prime ([#306](https://github.com/ChestnutLabs/gcode-preview/issues/306) item 6). New
  `ToolpathIR.objectBounds` (extrusion of labeled objects only, `segments.object != 0`; empty when the
  file has no object labels) and a `frameContent: 'object' | 'all'` option threaded through the renderer
  (`setFrameContent`), `renderStill`, and all four adapters (`show-`-style `frame-content` attribute on the
  element). Default `'all'` (unchanged framing). `'object'` frames only the printed objects so a prime
  line or skirt at the bed edge no longer shrinks the object in view; when the file carries no object
  labels it discloses (an `E_FRAME_CONTENT_UNAVAILABLE` event) and frames all extrusion — never fabricated.

  Note: `frameContent: 'object'` engages only when the parser populated the `objects` capability (M486 /
  EXCLUDE_OBJECT / `; printing object`). Broadening object-label detection for more slicer/firmware
  variants is tracked separately.

- [#314](https://github.com/ChestnutLabs/gcode-preview/pull/314) [`caaa0fa`](https://github.com/ChestnutLabs/gcode-preview/commit/caaa0fad0938bfa3ac1cd9f312f9cd2355c722d1) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Interaction-aware render quality ([#306](https://github.com/ChestnutLabs/gcode-preview/issues/306) item 2, DD-020). New opt-in `interactionQuality: 'off' | 'auto'`
  renderer option + `controls.setInteractionQuality` + an `interactionQuality` prop / `interaction-quality`
  attribute on all four adapters. With `'auto'`, the renderer **reduces render detail (pixel ratio) while
  the camera is moving and restores full detail when it settles** (short debounce), so orbiting a heavy tube
  scene stays responsive without permanently dropping to lines. The reduction is proactive (a gesture starts
  at 0.6× the resting pixel ratio) and adapts to measured frame time within a clamped `[0.4, 1]` band. The
  hard vertex-budget `quality-fallback` (tubes → lines when a chunk can't allocate) is unchanged as the final
  safety net. **Default `'off'` — existing behavior is byte-identical.** The 2D renderer treats it as a
  documented no-op.

  A consumer maps a High / Balanced / Performance preference on top: High = `quality:'tubes'` +
  `interactionQuality:'auto'`; Balanced = `quality:'auto'` + `interactionQuality:'auto'`; Performance =
  `quality:'lines'`.

- [#307](https://github.com/ChestnutLabs/gcode-preview/pull/307) [`69806d8`](https://github.com/ChestnutLabs/gcode-preview/commit/69806d8e44498925c9140acb124a5f76395a1e8f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Surface slicer **`metadata`** on the `ready` / `parse-complete` event ([#306](https://github.com/ChestnutLabs/gcode-preview/issues/306) item 4). The
  `DialectMetadata` a slicer file carries — per-tool `filaments` (`{slot, type, color, name}`),
  `filamentUsage` (`{lengthMm, volumeCm3, weightG}`), `printEstimate` (`{seconds, mode}`), `thumbnails`,
  `dialects`, and whitelisted `raw` settings — is now on the event across all four adapters, so a consumer
  can build a "Slice details" panel without reaching into the raw handle. Capability-honest: `metadata` is
  `undefined` when the file carried none, and individual fields are absent (never fabricated) when a slicer
  didn't emit them. (Purge/waste, prime/tower, and cost are not parsed and are intentionally not present.)

### Patch Changes

- Updated dependencies [[`bbdef97`](https://github.com/ChestnutLabs/gcode-preview/commit/bbdef97d8a1eb77a3864291918f7f5aace559ff2), [`39ede6e`](https://github.com/ChestnutLabs/gcode-preview/commit/39ede6ebc0a1ba594a391f1b33db2bdf3445d414), [`caaa0fa`](https://github.com/ChestnutLabs/gcode-preview/commit/caaa0fad0938bfa3ac1cd9f312f9cd2355c722d1), [`1c15c5e`](https://github.com/ChestnutLabs/gcode-preview/commit/1c15c5ea38f69aba99478cec60e4a0af28b9cae4), [`6293342`](https://github.com/ChestnutLabs/gcode-preview/commit/62933424cb59684878bf142ad7fc7edb44507a19), [`69806d8`](https://github.com/ChestnutLabs/gcode-preview/commit/69806d8e44498925c9140acb124a5f76395a1e8f)]:
  - @chestnutlabs/gcode-renderer-three@0.7.0
  - @chestnutlabs/gcode-preview-core@0.7.0
  - @chestnutlabs/toolpath-core@0.7.0
  - @chestnutlabs/gcode-parser@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [[`277e148`](https://github.com/ChestnutLabs/gcode-preview/commit/277e1481ba015d6d0fa8d5b4e5ff6c7e014d494b), [`ac1e1f9`](https://github.com/ChestnutLabs/gcode-preview/commit/ac1e1f984305071db1a16fd8bbd7f1166b877d9d)]:
  - @chestnutlabs/gcode-renderer-three@0.6.0
  - @chestnutlabs/gcode-preview-core@0.6.0
  - @chestnutlabs/gcode-parser@0.6.0
  - @chestnutlabs/toolpath-core@0.6.0

## 0.5.2

### Patch Changes

- Updated dependencies [[`d7f3e88`](https://github.com/ChestnutLabs/gcode-preview/commit/d7f3e88afd80fd07167625cd8128f569830be3f8)]:
  - @chestnutlabs/gcode-preview-core@0.5.2
  - @chestnutlabs/gcode-parser@0.5.2
  - @chestnutlabs/gcode-renderer-three@0.5.2
  - @chestnutlabs/toolpath-core@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-parser@0.5.1
  - @chestnutlabs/gcode-preview-core@0.5.1
  - @chestnutlabs/gcode-renderer-three@0.5.1
  - @chestnutlabs/toolpath-core@0.5.1

## 0.5.0

### Minor Changes

- [#283](https://github.com/ChestnutLabs/gcode-preview/pull/283) [`804cafb`](https://github.com/ChestnutLabs/gcode-preview/commit/804cafb33f8f8be2617585156babf1221a856941) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Adapter surface: capabilities/warnings on `ready` + declarative `view`/`cameraState` ([#275](https://github.com/ChestnutLabs/gcode-preview/issues/275) M3+M6)

  **M3** — the `parse-complete` / `ready` event now carries `capabilities` (the per-field confidence
  map) and `warnings` alongside `{ segments, layers, complete }`, so consumers can gate their own UI on
  capability-honesty without reaching for the raw handle.

  **M6** — the `setView`/`getCameraState`/`setCameraState` methods ([#268](https://github.com/ChestnutLabs/gcode-preview/issues/268)) get first-class declarative
  props on all four adapters: a `view` prop (preset orientation) and a `cameraState` prop (restore),
  paired with a new **`camera-changed`** event (renderer → controller → adapters, emitted when a user
  camera interaction settles) so a `cameraState` binding round-trips. The 2D renderer keeps disclosing
  via `renderer-unsupported` rather than fabricating a pose. Behavioral-suite coverage added for the
  capabilities/warnings payload across all four adapters.

- [#270](https://github.com/ChestnutLabs/gcode-preview/pull/270) [`bb2af7a`](https://github.com/ChestnutLabs/gcode-preview/commit/bb2af7a4b9c433ef8caf59ecb5ece51f39a8eb9e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Preset camera views + serializable camera state ([#268](https://github.com/ChestnutLabs/gcode-preview/issues/268))

  Adds three imperative camera methods, threaded from the renderer through `PreviewRenderer` and the
  `controls` handle into all four adapters:
  - `setView(view)` — snap to a preset orientation (`top`/`bottom`/`front`/`back`/`left`/`right`/`iso`),
    instant, preserving the active projection.
  - `getCameraState()` — read the current camera as a serializable `CameraState`
    (`{ position, target, zoom, cameraMode }`, scene coordinates); a stable contract a dashboard can
    persist.
  - `setCameraState(state)` — restore a snapshot verbatim (no re-fit to the current model).

  New public types `CameraView` and `CameraState`. No new dependency, no IR/schema change, no animation
  (snapping is instant). The low-resource 2D renderer has no 3D pose, so it honors these as documented
  disclosures (`getCameraState()` → `null`; `setView`/`setCameraState` → `renderer-unsupported`) rather
  than fabricating a pose. Covered across all four adapters by the portable behavioral suite.

### Patch Changes

- [#282](https://github.com/ChestnutLabs/gcode-preview/pull/282) [`54b54fe`](https://github.com/ChestnutLabs/gcode-preview/commit/54b54fe240e5ef7edae0e03e351127de531c5069) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Keyboard-operable camera for embedded viewers (DD-004 a11y) ([#275](https://github.com/ChestnutLabs/gcode-preview/issues/275)/M4)

  The embedded adapter canvases had `aria-label` but no `tabindex`, so they weren't focusable, and the
  renderer never enabled OrbitControls key events — only the standalone demo page was keyboard-usable.
  Now every adapter canvas is focusable (`tabindex="0"`) and the renderer enables OrbitControls keyboard
  events scoped to the canvas (arrow keys pan the view when it's focused, without hijacking the page's
  arrow keys). Keyboard operability is satisfied for embedders, not just the demo.

- [#281](https://github.com/ChestnutLabs/gcode-preview/pull/281) [`775598f`](https://github.com/ChestnutLabs/gcode-preview/commit/775598fcde26d19c72567725b7f78dd16fc14c8e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Fix: Svelte `buildVolume` is reactive after mount (parity with Vue/React) ([#274](https://github.com/ChestnutLabs/gcode-preview/issues/274))

  The Svelte shell applied `buildVolume` once at init with no reactive statement, so changing it after
  mount was a silent no-op — a cross-adapter parity break (Vue watches it; React re-applies via
  `useEffect`). It was the only writable prop missing a `$:` wiring. Now a post-mount `buildVolume`
  change re-applies through the handle, matching the other twelve props. A source-invariant test guards
  that every writable prop stays reactively wired (the shell has no component-mount harness).

- Updated dependencies [[`804cafb`](https://github.com/ChestnutLabs/gcode-preview/commit/804cafb33f8f8be2617585156babf1221a856941), [`b671d02`](https://github.com/ChestnutLabs/gcode-preview/commit/b671d02179ba6cf30ce9888fa4b851328852e0f1), [`54b54fe`](https://github.com/ChestnutLabs/gcode-preview/commit/54b54fe240e5ef7edae0e03e351127de531c5069), [`bb2af7a`](https://github.com/ChestnutLabs/gcode-preview/commit/bb2af7a4b9c433ef8caf59ecb5ece51f39a8eb9e)]:
  - @chestnutlabs/gcode-renderer-three@0.5.0
  - @chestnutlabs/gcode-preview-core@0.5.0
  - @chestnutlabs/gcode-parser@0.5.0
  - @chestnutlabs/toolpath-core@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [[`b2053be`](https://github.com/ChestnutLabs/gcode-preview/commit/b2053be4b8e71250bc6077f60ef996fe601b6f3e), [`5f59b77`](https://github.com/ChestnutLabs/gcode-preview/commit/5f59b7788bbb14cacfe21aaf3d7134c6ba8dcd86), [`13fd5c6`](https://github.com/ChestnutLabs/gcode-preview/commit/13fd5c61d730428a7f7e73c28cf3cc9c48e68c19), [`1029580`](https://github.com/ChestnutLabs/gcode-preview/commit/10295803839816adaed224c48eba1f74374c0c2a), [`11f317d`](https://github.com/ChestnutLabs/gcode-preview/commit/11f317de2d6cb963d2a7fb0c894c89d3d5adc86d), [`8fec7c3`](https://github.com/ChestnutLabs/gcode-preview/commit/8fec7c3622cd2a6d6d57b43d7866cfea1cb71e09), [`879b60a`](https://github.com/ChestnutLabs/gcode-preview/commit/879b60ae0fca87ca8187791603a1bc7f54e61c4c), [`b84bea9`](https://github.com/ChestnutLabs/gcode-preview/commit/b84bea959b7aae24d148e6bcc488a9ed254a54f0)]:
  - @chestnutlabs/gcode-parser@0.4.0
  - @chestnutlabs/gcode-renderer-three@0.4.0
  - @chestnutlabs/toolpath-core@0.4.0
  - @chestnutlabs/gcode-preview-core@0.4.0

## 0.3.0

### Minor Changes

- [#219](https://github.com/ChestnutLabs/gcode-preview/pull/219) [`bb23c90`](https://github.com/ChestnutLabs/gcode-preview/commit/bb23c901cc405ea22aad9003ccb20c7cab525490) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - E8 phase 3 ([#214](https://github.com/ChestnutLabs/gcode-preview/issues/214), DD-014 D5): select the renderer with a **`renderer: '2d' | '3d'`** prop, plus a
  live-progress marker in the 2D view. Additive; the default (`'3d'`) output is unchanged.
  - **`gcode-preview-core`**: a renderer-agnostic `PreviewRenderer` seam. `renderer.mode` (default
    `'3d'`) picks the implementation; the **3D renderer is now loaded on demand** (dynamic `import()`),
    so a `'2d'` consumer's bundle **never pulls Three.js**. New `LayerView2DRenderer` adapts the Canvas
    2D renderer to the seam. Genuine 3D-only requests on the 2D view (camera projection, quality modes)
    are disclosed via a new `renderer-unsupported` event rather than faked. The controller's renderer
    now resolves asynchronously; controls issued before it is ready are queued and replayed in order.
  - **`gcode-renderer-2d`**: a live-progress "completed cut" (DD-006) — `LayerView2D.setProgress` /
    `drawLayers({ progress })` dims the not-yet-printed extrusion of the layer currently printing.
  - **Adapters** (Vue/React/Svelte/Element): a top-level `renderer` prop (+ `adjacentLayers`) maps to
    `renderer.mode`; `raw.renderer()` now returns the neutral `PreviewRenderer`. `<GcodePreview renderer="2d" />`.

  No IR/parser change; no change to the 3D renderer's public API or output.

- [#223](https://github.com/ChestnutLabs/gcode-preview/pull/223) [`82bd7ae`](https://github.com/ChestnutLabs/gcode-preview/commit/82bd7ae7f76e742767719d8efa11173a6548fc03) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Time-based scrub + a print-time estimate ([#181](https://github.com/ChestnutLabs/gcode-preview/issues/181)). Additive; no IR/geometry change.
  - `toolpath-core`: `computeToolpathTime(ir)` builds a cumulative **kinematic** time axis (per-segment
    length ÷ feedrate; constant-velocity, not accel-aware — a slight *under*estimate) plus
    `segmentsCompletedAtTime(cumulativeMs, ms)`. Unknown feedrates contribute 0 and flag the estimate
    approximate (`hasUnknownFeedrate`) — never a fabricated duration.
  - `gcode-preview-core`: state gains `totalTimeMs` + `timeEstimateSource` — **prefers the slicer's own
    estimate** (`DialectMetadata.printEstimate`, [#183](https://github.com/ChestnutLabs/gcode-preview/issues/183)) when present (`'slicer'`), else the kinematic
    total (`'kinematic'`). New `controls.setScrubTime(ms)` cuts the toolpath at a print time (resolves to
    a segment-index scrub).
  - Adapters (Vue/React/Svelte/Element): a `scrubTime` prop → `setScrubTime`.

- [#229](https://github.com/ChestnutLabs/gcode-preview/pull/229) [`be72283`](https://github.com/ChestnutLabs/gcode-preview/commit/be72283b20215450e8bf91b9a4eee730e98b423e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Render slicer wipe moves as an independently toggleable layer (DD-016 phase 2, [#182](https://github.com/ChestnutLabs/gcode-preview/issues/182)).

  Phase 1 populated `MoveKind.Wipe` from `;WIPE_START`/`;WIPE_END`; this makes those moves visible
  and toggleable:
  - **renderer-three**: wipe segments build into their own `'wipe'` geometry chunk (separate from
    travel), and `setKindVisible('wipe', …)` shows/hides them. Default visible — nothing disappears
    until a consumer opts out. Wipe geometry is exempt from travel decimation (it is sparse and the
    point is to see it).
  - **core**: `setKindVisible` widens to `'extrude' | 'travel' | 'wipe'` (new `MoveKindToggle` type).
    The 2D renderer treats `'wipe'` as a documented no-op (the flat view has no distinct wipe form).
  - **adapters** (Vue/React/Svelte/Element): a `showWipe` prop / `show-wipe` attribute (default true)
    mirrors `showTravel`.

  Additive and backward-compatible; existing callers passing `'extrude'`/`'travel'` are unaffected.
  Completes [#182](https://github.com/ChestnutLabs/gcode-preview/issues/182).

### Patch Changes

- Updated dependencies [[`75f9f2b`](https://github.com/ChestnutLabs/gcode-preview/commit/75f9f2b2c758ef15b26a4b0f8dd955c89c9c5fb1), [`83f7db4`](https://github.com/ChestnutLabs/gcode-preview/commit/83f7db46be38477c4ff4127e250c6d6147c302ed), [`e8f889b`](https://github.com/ChestnutLabs/gcode-preview/commit/e8f889b576ee06da4181a048724c880ae38fedee), [`39348de`](https://github.com/ChestnutLabs/gcode-preview/commit/39348de9ce68717e71516f9acaccd475139983ba), [`5f3b16a`](https://github.com/ChestnutLabs/gcode-preview/commit/5f3b16a7aa8dfcce451d74f0cebece5f0eaaecef), [`dc1c535`](https://github.com/ChestnutLabs/gcode-preview/commit/dc1c5350ce545ae01e13c0782fed30d5d318f010), [`dc1c535`](https://github.com/ChestnutLabs/gcode-preview/commit/dc1c5350ce545ae01e13c0782fed30d5d318f010), [`17e9951`](https://github.com/ChestnutLabs/gcode-preview/commit/17e995123fa68274d508527261161741955b0647), [`bb23c90`](https://github.com/ChestnutLabs/gcode-preview/commit/bb23c901cc405ea22aad9003ccb20c7cab525490), [`ca4d9c0`](https://github.com/ChestnutLabs/gcode-preview/commit/ca4d9c0cbbec7d4edc98403f615332c2b3c34453), [`4cd453f`](https://github.com/ChestnutLabs/gcode-preview/commit/4cd453f88f3dcb012af67ee8ff30159e371fd91a), [`d161e80`](https://github.com/ChestnutLabs/gcode-preview/commit/d161e802e36cc87fa27848ceef9d68cd45628760), [`82bd7ae`](https://github.com/ChestnutLabs/gcode-preview/commit/82bd7ae7f76e742767719d8efa11173a6548fc03), [`2d2b32b`](https://github.com/ChestnutLabs/gcode-preview/commit/2d2b32b836b296f2fac460073df10a7796596e9f), [`be72283`](https://github.com/ChestnutLabs/gcode-preview/commit/be72283b20215450e8bf91b9a4eee730e98b423e)]:
  - @chestnutlabs/gcode-parser@0.3.0
  - @chestnutlabs/gcode-renderer-three@0.3.0
  - @chestnutlabs/toolpath-core@0.3.0
  - @chestnutlabs/gcode-preview-core@0.3.0

## 0.2.0

### Minor Changes

- [#171](https://github.com/ChestnutLabs/gcode-preview/pull/171) [`1c2e5b0`](https://github.com/ChestnutLabs/gcode-preview/commit/1c2e5b031845630a6f82501de51e1ae902d52559) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add M600 filament-swap color-change annotation (E9 phase 3, [#147](https://github.com/ChestnutLabs/gcode-preview/issues/147), DD-009 D2).

  The parser now records a sparse `colorChanges` events channel on `ToolpathIR`
  (`{ x, y, z, segIndex, srcByte, tool }`, capability `colorChanges`) — `M600` is a marker with a
  position but no motion segment, captured in a side channel that leaves segment indices, scrub, and
  layer ranges untouched (mirrors the `retractions` channel from [#148](https://github.com/ChestnutLabs/gcode-preview/issues/148)). Detection lives in the parser
  (where `M600` was previously discarded as `unsupported-command`), so a bare `M600` is honored even
  when no dialect is detected. A new `colorChange` renderer color mode shades segments by **swap slot**
  (the count of color changes at or before a segment) using the existing palette-index path — not the
  `tool` channel — so multi-material prints color by active filament across manual swaps. Capability-
  gated: offered only when the IR actually carries an `M600`. Exposed through the existing `colorMode`
  option, so all adapters and `renderStill` support it with no new prop.

  DD-009 D2 was amended (maintainer-approved) to move detection from the dialect layer to the parser
  and realize the "dedicated color-change channel" as this sparse events channel.

- [#170](https://github.com/ChestnutLabs/gcode-preview/pull/170) [`d4c51a3`](https://github.com/ChestnutLabs/gcode-preview/commit/d4c51a394c1078efe959646b68f42de74e7cf4de) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add an orthographic camera option (E9 phase 2, [#150](https://github.com/ChestnutLabs/gcode-preview/issues/150), DD-009 D3).

  The renderer now carries both a perspective and an orthographic camera and switches between them with
  `setCameraMode('perspective' | 'orthographic')`, surfaced as a `cameraMode` renderer/controller option
  (default `'perspective'`), a `cameraMode` prop on the Vue, React, and Svelte adapters, and a
  `renderStill` option. Toggling preserves the view direction, target, and apparent framing — the
  orthographic frustum is sized to the same half-height the perspective view frames — and OrbitControls
  follows the active camera. Orthographic (parallel) projection suits dimensional/technical inspection.

- [#168](https://github.com/ChestnutLabs/gcode-preview/pull/168) [`11c75bd`](https://github.com/ChestnutLabs/gcode-preview/commit/11c75bd540c1490f888ec9ecee64814cafb25156) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add opt-in retraction/deretraction markers (E9 phase 1, [#148](https://github.com/ChestnutLabs/gcode-preview/issues/148), DD-009 D1).

  The parser now records a sparse `retractions` events channel on `ToolpathIR`
  (`{ x, y, z, kind, srcByte, segIndex }`, capability `retractions`) — E-only retraction moves emit no
  segment, so they are captured positionally in a side channel that leaves segment indices, scrub, and
  layer ranges untouched. The renderer draws them as opt-in always-on-top markers (warm = retract, cool
  = unretract) via `setShowRetractions`, clipped by the current layer/scrub window and shown only when
  the IR actually carries events. Exposed as a `showRetractions` prop across the Vue, React, and Svelte
  adapters (default off).

- [#173](https://github.com/ChestnutLabs/gcode-preview/pull/173) [`aceb9f2`](https://github.com/ChestnutLabs/gcode-preview/commit/aceb9f29091bec94f0de91791dd093ab0d92b834) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add a bounded declarative theming API (E9 phase 4, [#153](https://github.com/ChestnutLabs/gcode-preview/issues/153), DD-009 D4).

  A small, stable `Theme` object — `background`, `gridColor`, `bedColor`, `hemisphereIntensity`,
  `directionalIntensity`, and a `materialPreset` (`'matte'` | `'glossy'`) — surfaced as a renderer
  `theme` option + `setTheme()`, a controller `renderer.theme` option + `controls.setTheme()`, a `theme`
  prop on the Vue/React/Svelte adapters, and a `theme` option on `renderStill` (so headless thumbnails
  theme identically). The public type is three-free (`ThemeColor = number | string`) and re-exported
  through `gcode-preview-core`, so it stays valid across `three` upgrades; deep customization keeps using
  the `createRenderer` / `raw.renderer()` escape hatches.

  Additive and opt-in — the defaults reproduce the existing look exactly, and `setTheme` uses replace
  semantics (omitted fields reset to their defaults). Semantic colors (progress/retraction markers,
  overlay ghost/band, and the origin tripod) are intentionally not themeable; the material preset affects
  tube (extrude) geometry only — lines-quality geometry is unlit.

### Patch Changes

- Updated dependencies [[`1c2e5b0`](https://github.com/ChestnutLabs/gcode-preview/commit/1c2e5b031845630a6f82501de51e1ae902d52559), [`d4c51a3`](https://github.com/ChestnutLabs/gcode-preview/commit/d4c51a394c1078efe959646b68f42de74e7cf4de), [`11c75bd`](https://github.com/ChestnutLabs/gcode-preview/commit/11c75bd540c1490f888ec9ecee64814cafb25156), [`aceb9f2`](https://github.com/ChestnutLabs/gcode-preview/commit/aceb9f29091bec94f0de91791dd093ab0d92b834)]:
  - @chestnutlabs/toolpath-core@0.2.0
  - @chestnutlabs/gcode-parser@0.2.0
  - @chestnutlabs/gcode-renderer-three@0.2.0
  - @chestnutlabs/gcode-preview-core@0.2.0

## 0.1.0

### Minor Changes

- [#141](https://github.com/ChestnutLabs/gcode-preview/pull/141) [`c26879f`](https://github.com/ChestnutLabs/gcode-preview/commit/c26879f4148b77e5e9070bc2ee421a265c9571d3) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - First published line of the Chestnut Labs G-code Preview stack (`v0.1.0`, DD-008): worker-based
  `.gcode` / `.gcode.3mf` parsing into a versioned `ToolpathIR`, cross-vendor dialect annotation
  (PrusaSlicer, Orca/Bambu, Cura, Klipper, Marlin, RepRap-flavor), a Three.js renderer with layer
  clipping, scrub, tubes, build plates and the honest live-progress overlay, a framework-neutral
  preview controller, and first-class Vue/React/Svelte adapters with capability parity.

### Patch Changes

- Updated dependencies [[`c26879f`](https://github.com/ChestnutLabs/gcode-preview/commit/c26879f4148b77e5e9070bc2ee421a265c9571d3), [`ab7db35`](https://github.com/ChestnutLabs/gcode-preview/commit/ab7db35b3fcc84da3f26c4b6fe91671470df05c5)]:
  - @chestnutlabs/toolpath-core@0.1.0
  - @chestnutlabs/gcode-parser@0.1.0
  - @chestnutlabs/gcode-renderer-three@0.1.0
  - @chestnutlabs/gcode-preview-core@0.1.0
