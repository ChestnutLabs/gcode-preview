# @chestnutlabs/gcode-renderer-three

## 0.26.0

### Patch Changes

- [#630](https://github.com/ChestnutLabs/gcode-preview/pull/630) [`597c44f`](https://github.com/ChestnutLabs/gcode-preview/commit/597c44f0b5bcf51c9f30987eed96da9fe2bfb67f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The `getRenderStats()` snapshot (and the `renderStats` event) is now deep-frozen.

  Every caller of `getRenderStats()` is handed the same object for a build, so one caller changing it changed what the
  others saw. The snapshot, its `disclosures` and `disclosureRecords` arrays, and each record and its `params` are now
  frozen when the renderer builds them. In strict mode code (every ES module), writing to any of them throws a
  `TypeError`; in sloppy-mode scripts the write is ignored. Reading is unchanged, and the object is still the same one
  on each call. If you were editing the snapshot, copy it first (`structuredClone(stats)`).

  The 2D renderer and the model viewer have no stats snapshot (`getRenderStats()` returns `null` in 2D), so nothing
  changes there.

- [#659](https://github.com/ChestnutLabs/gcode-preview/pull/659) [`2e22002`](https://github.com/ChestnutLabs/gcode-preview/commit/2e220024fea8747c9d906fff22edbb9c30fd985c) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The `RenderStats` type now marks every field `readonly`, matching the snapshot, which is already frozen at runtime.

  A write such as `stats.backend = '2d-canvas'` is now a compile error instead of a runtime `TypeError`. Code that only
  reads the snapshot compiles as before: the snapshot still fits a mutable type, and `disclosures` and
  `disclosureRecords` are still typed as ordinary arrays.

- Updated dependencies [[`d1a8c65`](https://github.com/ChestnutLabs/gcode-preview/commit/d1a8c65fade627e1af9a0319734cf9464f892ee8), [`612ad5c`](https://github.com/ChestnutLabs/gcode-preview/commit/612ad5c4e0e69e47f34a8f06342197e9d988207b), [`4a9686d`](https://github.com/ChestnutLabs/gcode-preview/commit/4a9686d7a0e167be74c29fa17da972fa62c10b4d), [`ab8d671`](https://github.com/ChestnutLabs/gcode-preview/commit/ab8d6717a00c0f241a9353f20b02cad048e28892)]:
  - @chestnutlabs/toolpath-core@0.26.0
  - @chestnutlabs/gcode-colors@0.26.0

## 0.25.0

### Minor Changes

- [#617](https://github.com/ChestnutLabs/gcode-preview/pull/617) [`550aa30`](https://github.com/ChestnutLabs/gcode-preview/commit/550aa307677d29ed348241af764e3d5511661590) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com/ChestnutLabs/gcode-preview/issues/611)).
  - **`classifyError(error)`** (from `@chestnutlabs/gcode-preview-core` or `@chestnutlabs/toolpath-core`) takes a thrown error, `state.error`, a parse `stopReason` or a bare code, and returns `{ code, category, inputRefusal }`. The categories are `empty`, `damaged`, `unsupported`, `encrypted`, `too-large`, `memory-budget`, `cancelled` and `fault`. It goes by the `code` only, and an unknown code is a `fault`. `ERROR_CODES` and `ERROR_CODE_CATEGORY` list every code. Codes and categories may grow in a minor release, so keep a default branch.
  - **A limit that keeps a partial toolpath is not a refusal.** `E_LIMIT_BUFFER_BYTES` and `E_LIMIT_SEGMENTS` classify with `inputRefusal: false`.
  - **Disclosure records.** `state.disclosures` holds the disclosure as `{ code, params }` records (`decimated`, `non-finite-skipped`), next to the unchanged `state.disclosure` text. Every adapter delivers them: React `onDisclosure(text, records)`, Vue `@disclosure` (text, records), the Web Component's `disclosure` event `detail.records`, and Svelte's new `disclosures` event. `getRenderStats()` adds `disclosureRecords` (`pool-serial-tubes`, `tubes-lines`) next to `disclosures`.

  Behaviour changes:
  - `BudgetExceededError` now has `code: 'E_LIMIT_BUFFER_BYTES'`.
  - An `E_WORKER_CRASHED` message now reads what the browser reported, or `worker crashed: the browser gave no detail`, instead of `worker crashed: [object Event]`. The browser's event is on `error.cause`.

- [#625](https://github.com/ChestnutLabs/gcode-preview/pull/625) [`4d37541`](https://github.com/ChestnutLabs/gcode-preview/commit/4d37541f51faea81685ca7332192a4c0aa023232) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - New `@chestnutlabs/gcode-renderer-three/inline-worker` entry: `createInlineGeometryWorker()` is a geometry-pool worker factory that works in any bundler, including esbuild and plain Rollup, which do not emit the `new URL('./geometry-worker.js', import.meta.url)` worker the default factory relies on. Pass it as `createGeometryWorker` to `renderStill` or `ToolpathRenderer`. The interactive viewer (the controller and the Vue, React, Svelte and Web Component adapters) keeps the default geometry worker in this release; where that worker cannot load (esbuild or Rollup with no worker URL), it builds the tubes serially and the `pool→serial-tubes` disclosure says so. It needs `worker-src blob:` under a Content-Security-Policy; if the worker can't start, the renderer builds the tubes serially, as before. The worker file is also exported as `@chestnutlabs/gcode-renderer-three/geometry-worker` for consumers who bundle it themselves. `toolpath-core` registers the new error code `E_WORKER_UNAVAILABLE` (a `fault` in `classifyError`), thrown when the inline worker cannot start.

- [#618](https://github.com/ChestnutLabs/gcode-preview/pull/618) [`d11bf2b`](https://github.com/ChestnutLabs/gcode-preview/commit/d11bf2baa94acf664d5b88371ad1fb0f7c871f24) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The Studio look is now versioned, and `studioTheme(mode)` returns the new **studio@2**: a darker `#6f7378` plate,
  2 mm thick (edge `#55595e`), with the grid and outline retuned to it. Black and white filament now stand out from
  the plate about equally (3.35:1 and 3.51:1 in the validation render; studio@1 was 4.02 and 2.92). In light mode the
  outline is drawn in `#141a22`, so the bed edge keeps 3:1.

  To keep the look you have, pass `{ version: 1 }`: `studioTheme('dark', { version: 1 })` returns the v0.22.0 look
  exactly. `STUDIO_LOOK_VERSION` (`2`) is the newest version. A `version` of `undefined` or `null` means the newest;
  any other value that is not `1` or `2` throws `RangeError`. Unpinned `studioTheme(mode)` calls change look in this
  release. New exports
  `STUDIO_LOOK_VERSION`, `StudioLookVersion` and `StudioThemeOptions` come from `gcode-renderer-three` (and `/lite`),
  `gcode-preview-core` and `gcode-model-renderer`. Every adapter takes the result through its existing `theme` input,
  so nothing else changes.

### Patch Changes

- [#632](https://github.com/ChestnutLabs/gcode-preview/pull/632) [`a78b8a4`](https://github.com/ChestnutLabs/gcode-preview/commit/a78b8a481f686539664887efabebb3c50f0df7b0) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The geometry worker pool now reports a readable reason when a worker fails, and no longer leaks workers when one fails to start.
  - A worker error Event used to show up as `pool→serial-tubes: [object Event]`. It now reads what the browser reported when the worker script throws (for example `Uncaught RangeError: … (blob:…:1)`), or `the browser gave no detail` when the event carries nothing, which is what Chromium reports for a CSP block or a missing worker file. The original event is kept as `error.cause`. The same wording helper now serves the parser's `E_WORKER_CRASHED` message (internal, not part of the supported API).
  - If worker number k failed to start (for example a factory that throws on its k-th call, or a host that refuses more workers), the k-1 workers already created stayed running. They are now terminated, which also revokes their blob URLs, and the original error is rethrown.

- Updated dependencies [[`550aa30`](https://github.com/ChestnutLabs/gcode-preview/commit/550aa307677d29ed348241af764e3d5511661590), [`4d37541`](https://github.com/ChestnutLabs/gcode-preview/commit/4d37541f51faea81685ca7332192a4c0aa023232), [`a78b8a4`](https://github.com/ChestnutLabs/gcode-preview/commit/a78b8a481f686539664887efabebb3c50f0df7b0), [`aabeb4b`](https://github.com/ChestnutLabs/gcode-preview/commit/aabeb4b5f0470023111e461d2047e0ae3960d202)]:
  - @chestnutlabs/toolpath-core@0.25.0
  - @chestnutlabs/gcode-colors@0.25.0

## 0.24.0

### Minor Changes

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

- [#601](https://github.com/ChestnutLabs/gcode-preview/pull/601) [`e6ca4e8`](https://github.com/ChestnutLabs/gcode-preview/commit/e6ca4e857a1ee599ffc516562b022ece6bbebe8b) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Very large CNC/laser files are now thinned automatically, like large prints; set `decimation: 1` to keep every move.
  - Cut moves now count toward the automatic decimation threshold (more than 2M drawn moves keeps every 2nd, 5M every 3rd,
    10M every 5th). `decimationApplied` reports the factor and travel is hidden while it is above 1, as for prints.
  - The first and last cut of each layer are always kept.
  - FDM files have no Cut moves and render exactly as before.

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

- [#587](https://github.com/ChestnutLabs/gcode-preview/pull/587) [`7a95b00`](https://github.com/ChestnutLabs/gcode-preview/commit/7a95b00ce7ad65ae8f8d4090070d0ea583310446) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - CNC, laser and pen-plotter files now frame and sit on the plate sensibly.
  - **Plotter files frame the drawing.** A file with only travel moves, such as a pen plotter that lifts its pen with Z
    or a servo, used to open on the empty bed. The camera now frames the drawing instead. A file with unusable
    coordinates still frames the bed.
  - **CNC and laser work shows through the plate.** For a file with no printing moves, the build plate and its edge are
    drawn at no more than 35% opaque and the contact shadow is left out, so cuts below the plate stay visible. A file
    with any printing move, including one printed entirely with arcs, or a printer that also cuts, looks exactly as
    before. Themes that draw no plate are unaffected.
  - The "frameContent 'object' is unavailable" message now says it frames all cut and printed moves.

- [#576](https://github.com/ChestnutLabs/gcode-preview/pull/576) [`01d9d9f`](https://github.com/ChestnutLabs/gcode-preview/commit/01d9d9f9911eee0042d939d871fd10fc47a2932c) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A 2D-only app no longer ships three.js. From v0.18.0 through v0.23.0, any bundle that imported
  `@chestnutlabs/gcode-preview-core` (or a framework adapter) loaded all of three.js at startup, about 600 KB minified,
  even with `renderer: { mode: '2d' }`. The 3D renderer was meant to load on demand, and now it does again. Measured on
  `createPreviewController({ renderer: { mode: '2d' } })`: the startup bundle drops from 634 KB to 35 KB with Vite and from
  641 KB to 37 KB with esbuild. Three.js moves to a chunk that loads only when a 3D view binds.
  - **No API change.** Every import keeps working. `renderStill` loads the 3D renderer when it is called, so the first
    call does one extra dynamic import.
  - **New: `@chestnutlabs/gcode-renderer-three/lite`.** A three-free entry with `CaptureUnsupportedError`, `studioTheme`,
    `STUDIO_CAMERA_FOV` and the theme, camera and capture types. Core imports only this entry statically. You normally
    don't need it, because the main entry exports the same values.
  - **Your own tests:** the first 3D view now loads the renderer module when it binds, not when core is imported. A
    test that waits a fixed number of ticks for the 3D renderer to bind may need it preloaded once in its setup:
    `await import('@chestnutlabs/gcode-renderer-three')`.
  - **If that load fails** (offline, or a stale deploy whose chunk now returns 404), the preview reports an `error`
    event with code `E_RENDERER_LOAD`, as it does for any 3D renderer that cannot start.

- [#608](https://github.com/ChestnutLabs/gcode-preview/pull/608) [`53d2d47`](https://github.com/ChestnutLabs/gcode-preview/commit/53d2d47f04fe782dbf1dee232d34788f0122cb67) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The `pixelRatio` option no longer stops the 3D view from starting. Since 0.22.0, a `pixelRatio` that changed the
  ratio at start-up (`2`, or `'device'` on a high-DPI screen) drew a frame before the cameras existed: the preview
  reported `E_RENDERER_LOAD` and drew nothing, and the model viewer stayed blank. `setPixelRatio()` after start-up was
  not affected.

  The testing helpers now catch this: the stub GLs in `@chestnutlabs/gcode-preview-core/testing` (`makeSuiteStubGL`)
  and `@chestnutlabs/gcode-model-renderer/testing` (`MODEL_STUB_GL`, `makeModelRecordingGL`) read the camera the way
  three does, and `ModelAdapterHarness.create` takes an optional `{ pixelRatio }` that your harness passes to the
  viewer at mount.

- [#543](https://github.com/ChestnutLabs/gcode-preview/pull/543) [`6ac0492`](https://github.com/ChestnutLabs/gcode-preview/commit/6ac04923113acae681366f5b64b86f1976fc1759) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Bad camera, capture, colour-mode and progressive-preview input now throws a clear `RangeError` instead of
  blanking the view or silently doing the wrong thing, and a capture without the build volume no longer
  leaves it hidden.
  - **Invalid input is rejected up front and changes nothing.** `setCameraState` (non-finite position or
    target, a `zoom` that is not a finite number above 0, an unknown `cameraMode`), `setCameraMode` and the
    `cameraMode` option, capture `width` / `height` (non-finite, over 16384 px a side, or
    over about 67 megapixels), the `colorMode` option and `setColorMode` (inverted or negative range, bad
    object index), and `progressivePreview` / `setProgressivePreview` all throw a `RangeError` before any
    state is touched. `setCameraState` previously accepted a NaN pose that blanked the view for good.
  - **A capture without the build volume hides it only for the render.** It is no longer hidden across the
    async encode, so an overlapping capture or a live frame can no longer see the volume hidden or "restore"
    it to hidden. A volume you had already hidden stays hidden.
  - **A bare click no longer disturbs the render quality.** A pointer click with no movement used to write a
    stale resolution ratio back over the renderer's own when interaction quality was `auto`.
  - **`handleGeometryMessage` and the `GeometryBuildError` type are now exported** beside
    `handleGeometryRequest`. If you build your own geometry worker, call `handleGeometryMessage` so a failed
    build comes back tagged with its request id and the pool fails only that request.

- [#559](https://github.com/ChestnutLabs/gcode-preview/pull/559) [`e7e5bd4`](https://github.com/ChestnutLabs/gcode-preview/commit/e7e5bd432dd601a780f1f3809888e1f5aef5fb21) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A theme value the viewer can't draw now throws a `RangeError` that names the field, instead of quietly
  drawing something else. This covers the toolpath viewer and the model viewer, whose plate uses the same
  theme. Valid themes, the defaults and both `studioTheme()` presets look exactly as before.
  - **Light intensities:** `hemisphereIntensity` and `directionalIntensity` must be finite numbers `>= 0`.
    Before, `NaN`, `Infinity` or a negative value went straight to the lights.
  - **Plate:** `bedSurface.opacity` must be in `[0, 1]`. `bedSurface.thickness` must be a finite number
    `>= 0`: before, a negative or `NaN` thickness silently drew no walls, and `Infinity` produced broken
    geometry.
  - **Typos now throw (behaviour change):** a `bedSurface.mode` other than `'none'` or `'solid'` used to
    draw no plate, and a `materialPreset` other than `'matte'` or `'glossy'` used to fall back to matte.
    Both now throw and list the accepted values. If you pass an untyped or user-edited theme, check these
    two fields.
  - **`createContactShadow(footprint, opacity)`:** throws for an `opacity` outside `[0, 1]`. A footprint
    with an infinite or `NaN` extent (it comes from file data) now draws no shadow, as an empty one already
    did.
  - **`lensScale(from, to)`:** throws for a field of view outside `[10, 120]` degrees, like `cameraFov`.
  - **Renderer detection:** a GPU string ending in `"AMD "` now classifies as hardware (the trailing space
    was trimmed away before).

  Colour strings are not checked yet.

- Updated dependencies [[`1ff1bbf`](https://github.com/ChestnutLabs/gcode-preview/commit/1ff1bbf7cc39b2faf9b21ecd25fac56d1b82b8bf), [`b0b1922`](https://github.com/ChestnutLabs/gcode-preview/commit/b0b1922ce7a4f3c3f3952185d1fdd47fcc115480), [`eb6b74c`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6b74c0f9a8a7b0e28060d672d1021dab2a63d5), [`6b03f42`](https://github.com/ChestnutLabs/gcode-preview/commit/6b03f4221e5f0a552959fbed7f85124203d42f57)]:
  - @chestnutlabs/gcode-colors@0.24.0
  - @chestnutlabs/toolpath-core@0.24.0

## 0.23.0

### Patch Changes

- [#523](https://github.com/ChestnutLabs/gcode-preview/pull/523) [`3ae53e9`](https://github.com/ChestnutLabs/gcode-preview/commit/3ae53e9cf687e62f0a4c2bfeee0900fb5a56d76c) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Segments skipped for an `Infinity` or `NaN` coordinate are now disclosed, in 2D and 3D ([#518](https://github.com/ChestnutLabs/gcode-preview/issues/518)).
  - **The `disclosure` text names the count.** When a toolpath you build yourself has segments with a
    non-finite coordinate, the renderer skips them. `GcodePreviewState.disclosure` and the `disclosure`
    callback in Vue, React, Svelte and the Web Component now say so, for example
    `3 segments with a non-finite coordinate were not drawn.` (`1 segment … was not drawn.` for one). When
    decimation also applies, the sentence follows the decimation sentence. The 2D view checks x and y over
    extrusion and travel. The 3D renderer checks x, y and z over every segment it builds. Both count the
    whole toolpath, travel included whether or not it is shown.
  - **2D mode now fires `build-complete`.** With `renderer: '2d'`, the 2D view emits `buildComplete` once
    each time a toolpath loads: the number of drawable segments, `decimationApplied: 1`,
    `travelHidden: false`, `quality: 'lines'`. It fires after parse-complete, as in 3D, so a
    build-complete handler reads the new file's `layerCount` and `segmentCount`. Before, it never fired in 2D, so `onBuildComplete` and
    `onDisclosure` (and their Vue, Svelte and Web Component equivalents) stayed silent. `activeQuality`
    now reads `'lines'` after a 2D load instead of `null`.
  - **`gcode-renderer-three`:** the `buildComplete` event carries an optional `skippedNonFinite` count.
  - **`gcode-renderer-2d`:** new `summarize2DDrawable(ir)` returns `{ drawable, skippedNonFinite }` for
    the whole toolpath.
  - **`gcode-preview-core/testing`:** `SuiteStubWorker` takes an optional IR factory, `makeNonFiniteTestIR()`
    is exported, and `ComponentHarness.mount` takes `{ renderer, ir }` and an `onReady` callback.
    `MountedComponent` gains `parse()`.
    The component conformance suite adds a 2D case and a 3D case.

- [#519](https://github.com/ChestnutLabs/gcode-preview/pull/519) [`3e1a11e`](https://github.com/ChestnutLabs/gcode-preview/commit/3e1a11ed171de55b4cf852aa3e5b94ddf69ac1ca) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The three.js renderer now copes with bad coordinates and bad build volumes instead of showing a blank
  canvas or never returning.
  - **One `Infinity` or `NaN` coordinate no longer blanks the view.** Before, a toolpath you built
    yourself with a single non-finite coordinate left the camera at `NaN` (an empty canvas), and picking
    and culling broke for the whole chunk holding that segment. Now the segment is skipped: it is not
    drawn, and picking and culling stay correct. The camera frame is still computed from the IR's own
    bounds, so with the default `frameContent: 'all'` an `Infinity` segment makes those bounds
    non-finite and the camera frames the build volume (or the preview bounds), not the remaining
    toolpath. With `frameContent: 'object'` it tries the model, then the object bounds, then the build
    volume. `buildChunks` reports the number of skipped segments in a new `skippedNonFinite` field.
    The 2D renderer skips on x/y only, so the two renderers do not skip exactly the same segments.
  - **A build volume that cannot be drawn now throws a `RangeError` instead of hanging.** Before, an
    `Infinity` size, a grid pitch of 0, a negative or `NaN` pitch, or a huge size such as 1e9 mm at a
    10 mm pitch ran the grid loop until the tab ran out of memory. `createBuildVolume`, `setBuildVolume`
    and the `buildVolume` option now throw for a non-finite size, origin, height or bed shape, a pitch
    that is not a positive number, more than 10 000 grid lines on one axis, and an origin so large
    that the pitch no longer advances (1e20 + 10 is still 1e20). A rejected `setBuildVolume` leaves the
    current volume in place. Real beds are far under the limit (1 m at a 1 mm pitch is 1001 lines).
  - **A bad bed discovered in a file does not break the load.** When the bed comes from the file's own
    comments (`; bed_shape` and similar) and cannot be drawn, `setBuildVolume` does not throw. It keeps
    the current volume and emits an `error` event with the new code `machine-geometry-invalid`, so the
    toolpath still loads. The code reaches Vue, React, Svelte and the Web Component through their
    existing generic `error` event (`{ code, message }`). A volume you pass yourself still throws.
  - **A bad `decimation` option now throws.** `buildChunks` takes a whole number of at least 1, or
    `'auto'`. Before, `0`, a negative number, a fraction or `NaN` silently drew the wrong segments.

  Parsed files are not affected unless they hit these cases. The parser already drops number words
  that overflow, with a `number-out-of-range` warning.

- [#537](https://github.com/ChestnutLabs/gcode-preview/pull/537) [`e6f159d`](https://github.com/ChestnutLabs/gcode-preview/commit/e6f159d605969ffe65c33ffe32767b2d61c43aac) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Changing the file or quality while a large tube build is still running could show the previous file's
  tubes, and a bad tube or budget option could hang the build or corrupt the geometry. Both are fixed.
  - **A mid-build file or quality change no longer shows the previous file's tubes.** When a new toolpath
    was loaded while the worker pool was still building the old one, the old build's reply was handed to
    the new build's chunk, and the old build never finished. The pool now pairs every reply with its own
    request, drops replies from a superseded build, and stops the old build cleanly. A worker that fails
    stops the whole build, with nothing delivered afterwards, and a reply that cannot be read now counts
    as a failure instead of hanging. A worker that throws while building a chunk now reports the failure
    with that chunk's id, so a superseded build's late crash can no longer fail the build that replaced it
    (it used to drop the new build to a slower serial rebuild on the main thread).
  - **Invalid options now throw a `RangeError` that names the option and the accepted range**, instead of
    hanging, silently disabling a guard, or producing broken geometry. `undefined` keeps the default.
    - `tube.radialSegments`: must be a whole number from 3 to 64. `Infinity` used to hang the build
      forever; `8.5` produced half-vertex geometry.
    - `tube.lineWidth`, `tube.lineHeight`: must be finite and greater than 0.
    - `tube.maxVertices`: must be a whole number of at least 1 (`NaN` used to turn the guard off).
    - `tubeByteBudget`, `geometryMemoryBudgetBytes`: must be finite and greater than 0.
    - `geometryConcurrency`: must be `'auto'`, `'off'`, or a whole number of at least 1.
    - `qualityMode`: must be `'full'`, `'adaptive'` or `'fast'`. `setQualityMode()` now throws the same
      error; before, it stored an unknown value and silently built as `'adaptive'`.
  - **A toolpath whose layer table starts at a negative segment index no longer stalls the build.** A
    `segStart` of -50 million took 2.6 seconds; it is now bounded by the real segment count.

- Updated dependencies [[`d0c3fcc`](https://github.com/ChestnutLabs/gcode-preview/commit/d0c3fcc59e7973bcb0d39ba2278f830daa02fedd), [`4d08cbc`](https://github.com/ChestnutLabs/gcode-preview/commit/4d08cbc86aa1672ebea6f9d312b376699db5ecf1)]:
  - @chestnutlabs/gcode-colors@0.23.0
  - @chestnutlabs/toolpath-core@0.23.0

## 0.22.0

### Minor Changes

- [#470](https://github.com/ChestnutLabs/gcode-preview/pull/470) [`84e664a`](https://github.com/ChestnutLabs/gcode-preview/commit/84e664a4794cc80e8ea5377f53448995522bef2c) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - New renderer primitives for the Studio viewport look (DD-032). They are opt-in, and a scene with no theme
  and the default lens renders exactly as before.
  - `Theme` gains `gridOpacity`, a major grid tier (`gridMajor: { every, opacity, color? }`), a bed boundary
    loop for every bed shape (`bedOutline: { opacity, color? }`), `contactShadow: { opacity }`, and a
    vertical-gradient `background: { top, bottom }`. `BedSurface` gains `thickness` (a solid plate with side
    walls; the top face keeps its height and colour) and `edgeColor`.
    - `gridMajor.every` snaps to a whole number of grid pitches, so changing the grid pitch never fails.
    - With `bedOutline` set, the outline replaces the grid lines on the bed edge and the cage's floor edges.
  - `studioTheme('dark' | 'light')` returns the Studio preset; `STUDIO_CAMERA_FOV` is 32.
  - Lens support: `framingFromCenterRadius(center, radius, fov?)` frames correctly at any lens from 10° to
    120°, and `InteractiveStage.setFov(fov)` changes the lens without a re-fit. Up to 50° it keeps the model's
    apparent size; above 50° it keeps the frame margin, so the camera never ends up inside the model.
  - `createBackdrop`, `createContactShadow` and `volumeStyle` are exported as pure builders for viewers to
    wire in, and `disposeBuildVolume` frees a plate group including its textures.
  - Fixed: the bed texture is now freed when the build volume is rebuilt (`setTheme`, `setBuildVolume`) and
    on `dispose()`. It used to leak each time.
  - Invalid values throw `RangeError`: an opacity outside [0,1], a non-positive `gridMajor.every`, or a lens
    outside [10, 120].

  `ResolvedTheme` gains optional fields. It is an output type; constructing one by hand is not supported.

  Not wired yet: `ToolpathRenderer` does not draw the gradient background or the contact shadow in this
  step. A gradient `background` (`{ top, bottom }`, as in `studioTheme`) is ignored for now and treated as no
  background (three's default), until that wiring lands.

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

- [#480](https://github.com/ChestnutLabs/gcode-preview/pull/480) [`815f095`](https://github.com/ChestnutLabs/gcode-preview/commit/815f0954ba3687b9a96bb35cd0813de2d63ec281) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Mark `CapabilityHint` and `resolveCapability` as `@experimental` and diagnostic-only in their TSDoc: no entry point accepts a `capabilityHint` option and they have no effect on rendering or budgets until capability-aware budgets ship. No behaviour change.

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

- [#486](https://github.com/ChestnutLabs/gcode-preview/pull/486) [`38fa875`](https://github.com/ChestnutLabs/gcode-preview/commit/38fa8751de9cb874a51038b4adfb69088270aa19) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Fix `interactionQuality: 'auto'` (reduced detail while orbiting), which is on by default in the model viewer:
  - No more permanent resolution jump after the first orbit on HiDPI screens. The view used to return at
    the screen's full device pixel ratio after the first orbit, which can be 4× the pixels it started with.
    It now returns to the resolution it had before you moved the camera.
  - A custom pixel ratio you set on your renderer (for example through `createRenderer`) is preserved
    through orbits and through `setInteractionQuality('off')`. Switching to `'off'` no longer resets it.
  - Detail while orbiting now adapts to the measured frame interval. When frames take longer it steps
    coarser, and when they come quickly it can step back toward full detail. Before, almost every frame
    measured as fast, so detail was back to full within a few mouse moves on any machine. A single slow
    frame does not change the detail level.
  - The pixel ratio is no longer reset on every mouse move during a drag, only when the detail level
    actually changes.

  At rest the image is unchanged: full detail at the renderer's own pixel ratio. `GLRendererLike` gains an
  optional `getPixelRatio()` (three's `WebGLRenderer` already has it), and `InteractionQualityDeps` gains
  optional `getPixelRatio`, `requestFrame` and `cancelFrame` for custom hosts.

- Updated dependencies [[`3fe25f4`](https://github.com/ChestnutLabs/gcode-preview/commit/3fe25f4d8d66ab1f37d23892365fb33d2c813ff6)]:
  - @chestnutlabs/gcode-colors@0.22.0
  - @chestnutlabs/toolpath-core@0.22.0

## 0.21.2

### Patch Changes

- [#465](https://github.com/ChestnutLabs/gcode-preview/pull/465) [`3075656`](https://github.com/ChestnutLabs/gcode-preview/commit/3075656ec105773869bea720c54a4d792bfd51c7) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A consumer image draped on the build plate (`bedSurface.texture`) now renders in its true colours. It
  was sampled as linear instead of sRGB, so every textured plate looked lighter and flatter than
  authored (a `#404040` image rendered as `#898989`). This applies to rectangular and non-rectangular
  (circular/polygon) beds; untextured plates were already correct.
- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.21.2
  - @chestnutlabs/toolpath-core@0.21.2

## 0.21.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.21.1
  - @chestnutlabs/toolpath-core@0.21.1

## 0.21.0

### Minor Changes

- [#439](https://github.com/ChestnutLabs/gcode-preview/pull/439) [`ae84362`](https://github.com/ChestnutLabs/gcode-preview/commit/ae8436236d1fbf94520ab70777d6325e75d8fb21) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Model viewer framing and STL lighting fixes (AnyBridge Customizer):
  - **Aspect-aware fit.** The first frame and `frame()` (Reset view) now fit the model's bounding box to the canvas aspect and field of view, centred with a small margin. Previously the camera used a fixed bounding-sphere offset, so a wide or flat model could overflow a narrow canvas and sit off-centre.
  - **Re-frame on resize.** `resize(w, h)` re-fits the model until the user orbits, zooms, or pans (by pointer, wheel, touch or keyboard) or calls `setCameraState`; after that the user's view is kept, and `frame()` resumes auto-framing. New option `autoFrameOnResize` (default `true`) on `createModelViewer` / `createModelPreviewController` turns this off.
  - **Framework `/model` adapters now size their canvas.** `createModelPreviewController` keeps the viewer sized to the bound canvas (initial fit, ResizeObserver, window-resize fallback), like the toolpath controller. Previously `<ModelViewer>` / `<gcode-model-viewer>` never called `resize()` and rendered at a stretched default 300×150 buffer.
  - **Zero STL normals.** STL facets whose normals are zero or non-finite (common from third-party exporters) rendered solid black; they are now recomputed from the facet winding. Valid file normals are kept.
  - `InteractiveStage` gains `fitBox(min, max, { direction?, margin? })`, `viewDirection()`, and an `onInteractionStart` option. The toolpath renderer's framing is unchanged.

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.21.0
  - @chestnutlabs/toolpath-core@0.21.0

## 0.20.1

### Patch Changes

- [`672fe42`](https://github.com/ChestnutLabs/gcode-preview/commit/672fe42c9391608adb3b816a6369d86b9f34307e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Fix `capture()` returning too-dark (linear colour-space) pixels. The interactive capture path rendered into a render target without sRGB output encoding, so `controls.capture()` and `ModelViewer.capture()` read back linear-space pixels — backgrounds and geometry colours came out darker than both the live canvas and `renderStill` (e.g. a `#6d7176` background captured as `#272a2e`). The capture render target now declares sRGB, so captured images match the on-screen view.

- [`672fe42`](https://github.com/ChestnutLabs/gcode-preview/commit/672fe42c9391608adb3b816a6369d86b9f34307e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Fix `GeometryWorkerPool.dispose()` hanging an in-flight build. Disposing the pool mid-build (e.g. on canvas rebind or renderer teardown) dropped the parked build requests without settling them, so the streaming build's `Promise.all` never resolved and the build coroutine leaked. Dispose now rejects in-flight requests and the build stops cleanly.

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.20.1
  - @chestnutlabs/toolpath-core@0.20.1

## 0.20.0

### Minor Changes

- [#427](https://github.com/ChestnutLabs/gcode-preview/pull/427) [`718d1bd`](https://github.com/ChestnutLabs/gcode-preview/commit/718d1bde45856b58c37580d629da6d177f9f2004) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `CaptureOptions` gains `includeBuildVolume?: boolean` (default `true`). Set it to `false` to exclude
  the whole build-volume group (grid + bed surface + origin + cage) from the off-screen capture render
  only — so `capture({ background: 'transparent', includeBuildVolume: false })` produces a clean
  toolpath-only cutout, matching `ModelRenderer` thumbnails. The live view is untouched (visibility is
  restored synchronously, no intermediate frame is painted). The option flows through
  `GcodePreviewControls.capture` to every adapter; it is a no-op where there is no build volume
  (`ModelViewer`) or no capture (the 2D renderer).

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.20.0
  - @chestnutlabs/toolpath-core@0.20.0

## 0.19.0

### Minor Changes

- [#423](https://github.com/ChestnutLabs/gcode-preview/pull/423) [`81690dc`](https://github.com/ChestnutLabs/gcode-preview/commit/81690dcfece21d6fd11074ad7a264bcfc9edf455) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): `setFeatureRoleVisible(role, visible)` — show/hide a single feature role

  Toggle a `FeatureRole` on or off — e.g. hide `Skirt`/`Brim` to declutter a part preview, or isolate
  `Support`. Feature roles live per-segment inside the extrusion geometry (unlike the whole-chunk move-kind
  toggle), so hidden segments are collapsed to NaN positions and the GPU discards them; showing the role
  again restores the geometry byte-for-byte. Available on `ToolpathRenderer` and via
  `GcodePreviewControls.setFeatureRoleVisible` (a no-op on the 2D renderer). Additive and capability-gated:
  gate the UI on `capabilities.featureRoles === 'known'`, like the feature colour mode; untouched geometry
  (no role hidden) is byte-identical. Also exports `FeatureRoleValue` from `@chestnutlabs/toolpath-core`.

### Patch Changes

- Updated dependencies [[`81690dc`](https://github.com/ChestnutLabs/gcode-preview/commit/81690dcfece21d6fd11074ad7a264bcfc9edf455)]:
  - @chestnutlabs/toolpath-core@0.19.0
  - @chestnutlabs/gcode-colors@0.19.0

## 0.18.0

### Minor Changes

- [#416](https://github.com/ChestnutLabs/gcode-preview/pull/416) [`0ebeadf`](https://github.com/ChestnutLabs/gcode-preview/commit/0ebeadfa839e52baf243ef07b5807f3974bbac7e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): non-rectangular build-bed geometry (DD-030 D3)

  The build volume can now draw an **honest non-rectangular bed** — delta, round, or irregular — instead of
  only a rectangle. `BuildVolumeDef` gains an optional `shape?: BedShape`
  (`{kind:'rect'} | {kind:'circular', center, diameter} | {kind:'polygon', points}`): a circle is
  polygonized, the outline is filled and drawn, and the floor grid is **clipped to the outline** so the
  printable area reads correctly (a round bed is no longer a square with a circle floating over it). The
  `mesh` escape hatch for a fully custom bed mesh is reserved for a later phase.

  `machineToVolume()` now maps a discovered `MachineGeometry.bed` of kind `circular`/`polygon` onto that
  `shape`, so a **discovered** round/delta bed renders as its true outline instead of being collapsed to its
  bounding rectangle (a visible improvement for delta/round printers). Callers supply the shape (from a
  machine profile, a config, wherever); the renderer just draws the polygon — no profile parsing in the
  library, no vendor semantics baked in.

  Additive and safe: a bed with no `shape` (or `{kind:'rect'}`) takes the original rectangular path and is
  **byte-identical** — the rectangular grid, plate, cage, excluded-region outlines, and origin tripod are
  unchanged. The volume cage stays a bounding box (the bed outline carries the shape). First increment of
  the DD-030 renderer/viewer interoperability batch.

- [#418](https://github.com/ChestnutLabs/gcode-preview/pull/418) [`c950339`](https://github.com/ChestnutLabs/gcode-preview/commit/c95033908e3ebaeb07b6f7e6f2487672dcc463f0) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): interactive view capture() → Blob (DD-030 D1)

  The interactive viewer can now hand back **what is on screen right now** as an image `Blob` — for a
  user-selected thumbnail, a large-file thumbnail fallback, or a screenshot. New `capture(opts?)` where
  `opts` is `{ width?, height?, format?, quality?, background? }` (all optional; defaults match the live
  view).

  Available on every interactive surface: `GcodePreviewControls.capture()` (so the Vue, React, Svelte, and
  Web-Component adapters all inherit it — the Web Component also exposes an imperative `capture()` method),
  and `ModelViewer.capture()` on the model-viewer handle. The toolpath `ToolpathRenderer` and the shared
  `InteractiveStage` carry the implementation.

  **Mechanism (render-to-target).** Capture renders the current scene + active camera into an off-screen
  `WebGLRenderTarget` at the requested size and reads it back, rather than flipping the interactive
  context's `preserveDrawingBuffer` (which would tax every interactive frame). That gives an arbitrary
  output size and an independent/transparent background **without** disturbing the live view, and reuses the
  headless still path's "single render, then read pixels" recipe. The thumbnail is framed at its own aspect
  so it isn't distorted; the live view is repainted afterward. The library returns the `Blob` and **never**
  triggers a download — the caller owns the pixels (same contract as `renderStill`).

  **Honest.** When the renderer cannot render-to-target (the 2D renderer, a stub GL / no WebGL) or the stage
  is disposed / its context is lost, `capture()` rejects with a typed `CaptureUnsupportedError`
  (`code: 'E_CAPTURE_UNSUPPORTED'`) — never fabricated output. Purely additive (a new optional method on the
  renderer contract; no existing signature changed). Final increment of the DD-030 renderer/viewer
  interoperability batch (bed + per-plate scope + capture).

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.18.0
  - @chestnutlabs/toolpath-core@0.18.0

## 0.17.0

### Minor Changes

- [#404](https://github.com/ChestnutLabs/gcode-preview/pull/404) [`b362f9a`](https://github.com/ChestnutLabs/gcode-preview/commit/b362f9a81232a21ff35a4a23d84c6300db83f28f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): frame the printed model via `modelBounds` precedence (DD-026 D5/D6)

  `frameContent: 'object'` now frames the classifier's model bounds, using the precedence
  `modelBounds → objectBounds → bounds`. A label-less file that still marks its housekeeping (a prime
  tower with no object channel) now frames the model, and a Bambu prime tower emitted inside an open
  object bracket no longer inflates the frame (it is excluded from `modelBounds` even though it carries a
  member label). `objectBounds` remains the second choice so nothing regresses for files that only label
  objects.

  The `E_FRAME_CONTENT_UNAVAILABLE` disclosure now fires only when **both** `modelBounds` and
  `objectBounds` are empty — i.e. the file is genuinely unclassifiable and framing falls back to all
  extrusion — and the message reports the `nonModelClassification` confidence. No geometry, colour, or
  quality change; framing target only.

### Patch Changes

- [#406](https://github.com/ChestnutLabs/gcode-preview/pull/406) [`d1de1b4`](https://github.com/ChestnutLabs/gcode-preview/commit/d1de1b407389321442289a5be5d3104c60b68060) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - fix(renderer): geometry-pool failure degrades to serial tubes, never an unhandled rejection (DD-028)

  A tube build that engaged the worker pool could fail two ways that weren't both handled: a **runtime**
  worker error fell back to _lines_, and a **synchronous construction** failure — `new Worker(new
URL('./geometry-worker.js', import.meta.url), { type: 'module' })` throwing when a bundler leaves
  `import.meta.url` undefined (e.g. an esbuild `format: 'iife'` bundle) — escaped the build's try/catch on
  a fire-and-forget call and surfaced as an **unhandled promise rejection**, with no fallback at all.

  Both failure modes now degrade to a **serial main-thread tube build** via the new internal
  `fallbackToSerialTubes`, not to lines: the pool was sized against the memory budget, so the tubes
  already fit — only the worker couldn't run — so the quality is preserved (identical scene to
  `geometryConcurrency: 'off'`). A genuine memory/budget limit still degrades to lines downstream through
  the serial build's own tube-budget path. The degradation is recorded as a `RenderStats` disclosure
  (`pool→serial-tubes: …`) and `buildParallelism` flips to `'main'` — never silent. A defensive `.catch`
  at the call site guarantees no unhandled rejection can escape.

  This makes the DD-028 pool safe to enable in headless bundlers that can't construct the module-worker
  URL: a failed/absent worker now costs single-threaded tube quality, not a broken render.

- Updated dependencies [[`214b0db`](https://github.com/ChestnutLabs/gcode-preview/commit/214b0db2dd9d8aa177d80969bdb59173d33121a3)]:
  - @chestnutlabs/toolpath-core@0.17.0
  - @chestnutlabs/gcode-colors@0.17.0

## 0.16.0

### Minor Changes

- [#399](https://github.com/ChestnutLabs/gcode-preview/pull/399) [`6587d99`](https://github.com/ChestnutLabs/gcode-preview/commit/6587d9994dde77dd5488136e9b46257661c16c2e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): cost/capability-driven pool activation + `'auto'` single-reveal decision (DD-028 D4 / DD-029 Phase D)

  Replaces the placeholder segment-count threshold with a **render-cost estimate** that scales with the
  real work (ring vertices) and the detected capability (software rasterizers weighted heavier). One
  estimate drives two decisions: whether the geometry worker pool is worth engaging, and whether
  `progressivePreview:'auto'` takes the single-reveal `'hold'` path (expensive tube builds) or streams
  `'lines'` (cheap builds, and always while parsing). Calibrated from the RR-008 Phase-0 measurements; a
  relative classifier, never surfaced as a precise time.

  Tuning validated (`results/dd-028-chunk-sweep-2026-08-26.md`): the renderer's existing 2048-segment
  chunk target is near-optimal for the pool (**6.46×** at opossum scale on 8 cores) — small chunks keep
  the memory cap generous, and large chunks degrade _gracefully_ to fewer workers (never an OOM). No
  re-chunking needed. `'auto'` now functionally picks `lines`/`hold`; the option default still stays
  `'lines'` pending the owner's hardware human-pass.

- [#397](https://github.com/ChestnutLabs/gcode-preview/pull/397) [`1c54132`](https://github.com/ChestnutLabs/gcode-preview/commit/1c54132a39713c3c6d582e0b6820b411eff40d20) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): geometry worker pool — parallel tube build (DD-028, first phase)

  Adds a bounded, capability-aware `GeometryWorkerPool` that builds tube chunks across workers and returns
  them in **deterministic chunk order**, byte-identical to a serial build. Because a tube chunk is
  self-contained (RR-008 Phase 1), a chunk crosses the worker boundary as a single transferable
  `positions` buffer — no `ToolpathIR`, no `SharedArrayBuffer`. Ships:
  - `handleGeometryRequest` — the host-agnostic kernel (the same `buildTubeChunk`, fed the chunk payload).
  - `GeometryWorkerPool` + `resolvePoolSize` — the bounded pool with backpressure + deterministic ordering.
    Sizing is `clamp(coreBudget − 1, 1, MAX)` — `hardwareConcurrency` in the browser; a Node/sidecar caller
    passes the **cgroup quota**, not `os.cpus()`.
  - `geometry-worker.js` — the browser Web Worker entry (bundler-friendly, injectable factory for tests).

  Measured (worker_threads, opossum-scale 2.67M segments): serial ~10.2 s → **~2.1 s at 8 workers (4.9×)**,
  byte-identical at every worker count. The renderer build-path wiring, memory-aware in-flight cap,
  cost/capability activation estimate, and the Node/sidecar adapter land in the follow-up phase against
  this proven kernel. No change to the current build path yet (the pool is exported but not yet the default
  build route); FDM geometry byte-identical.

- [#398](https://github.com/ChestnutLabs/gcode-preview/pull/398) [`fdc9111`](https://github.com/ChestnutLabs/gcode-preview/commit/fdc9111c0917af55e41fff9d20464ebbc3444589) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): wire the geometry worker pool into the build path (DD-028 [#1](https://github.com/ChestnutLabs/gcode-preview/issues/1)+[#2](https://github.com/ChestnutLabs/gcode-preview/issues/2))

  The renderer now builds tube geometry across the worker pool when engaged: `geometryConcurrency:
'auto'` (default) sizes a **capability- and memory-aware** pool and uses it for tube builds above a
  cost threshold; `'off'` forces the synchronous path; a number pins the worker count. Extrude chunks
  build on workers and stream back to the main thread (each wrapped + uploaded as it arrives, so peak
  transient geometry is memory-bounded); travel/wipe/lines stay inline. Output is **byte-identical** to
  the serial build — same kernel, same `positions` — with deterministic assembly.
  - **Capability sizing:** `clamp(coreBudget − 1, 1, MAX)` (browser `hardwareConcurrency`; Node/sidecar
    the cgroup quota), further capped by memory so `workers × maxChunkBytes ≤ geometryMemoryBudgetBytes`
    (proactive — a cgroup OOM is uncatchable). Never oversubscribes cores or memory.
  - **Safe fallbacks:** a worker failure degrades to continuous lines (never chopped); a newer `setIR`
    or dispose invalidates a stale in-flight build via a generation guard.
  - **Wiring:** `gcode-preview-core` defaults `createGeometryWorker` to the batteries-included browser
    Web Worker (`createBrowserGeometryWorker`) in a browser; Node/headless stays synchronous. New
    `geometryConcurrency` / `geometryMemoryBudgetBytes` options on both the renderer and the controller.
  - **Diagnostics:** RenderStats gains `buildParallelism: 'main' | 'pool'` and `workerCount`.

  FDM geometry byte-identical. The cost/capability activation estimate and the Node/sidecar worker_threads
  adapter follow in the next phase.

- [#396](https://github.com/ChestnutLabs/gcode-preview/pull/396) [`ecfa56b`](https://github.com/ChestnutLabs/gcode-preview/commit/ecfa56b098d721cd5d636f594d07eda9ac2be067) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): single clean reveal — strengthen `progressivePreview:'hold'` + add `'auto'` (DD-029 Phase B)

  `progressivePreview` gains `'auto'` (`'auto' | 'lines' | 'hold' | 'off'`), and `'hold'` becomes a **true
  single clean reveal**: the growing scene is no longer rendered on every build tick (the ~187
  intermediate renders RR-008 §8.1 measured) — the completed scene is rendered exactly **once**, at
  completion. Previously `'hold'` only suppressed the line _preview_ but still re-rendered the growing tube
  scene each tick.

  `'auto'` (the eventual default) will pick `'lines'` vs `'hold'` per build from a render-cost/capability
  estimate; until that estimate lands (DD-029 Phase D) it resolves to `'lines'`, so **no behavior changes
  on upgrade** (the option default stays `'lines'`). No mode drops extrusion segments or lowers final
  geometry quality — this only controls how often incomplete work is drawn. Headless `renderStill`
  (`renderDuringBuild:false`) is unaffected. Consumers wanting the single reveal (e.g. AnyBridge) select
  `'hold'` explicitly.

- [#394](https://github.com/ChestnutLabs/gcode-preview/pull/394) [`808dc56`](https://github.com/ChestnutLabs/gcode-preview/commit/808dc56bf377a435bc457d16fc51e195734e2bb5) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): staged preparation progress — `stage` event (DD-029 Phase A)

  Adds a `stage` renderer event and `PreparationStage` type (DD-029 §4 D2) so consumers can show honest
  preparation status instead of a bare spinner. The renderer emits `building-geometry` (with a real
  `progress` fraction + `{built,total}` counts — the stage the user actually waits on), `preparing-gpu`,
  and `ready`. `ready` coincides with `buildComplete` (never before it), and preparation failures still
  terminate through the existing `error` path — there is no stage failure variant, so a consumer keys its
  overlay off both terminals and never hangs.

  Additive: `buildProgress`/`buildComplete`/`parse-progress` are untouched. (`parsing`/`classifying` are
  emitted by `@chestnutlabs/gcode-preview-core` in a follow-up.) No geometry or render-policy change.

- [#388](https://github.com/ChestnutLabs/gcode-preview/pull/388) [`f3ce24f`](https://github.com/ChestnutLabs/gcode-preview/commit/f3ce24ff5439ef44ca4bac8a12eda91d187f410f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): render diagnostics — `getRenderStats()` + `renderStats` event (DD-027 Phase 1)

  Adds a capability-honest `RenderStats` snapshot so consumers can read _what the renderer is actually
  running on_ and _why a build was slow or degraded_ instead of inferring it. `ToolpathRenderer` now
  exposes `getRenderStats(): RenderStats | null` and emits a `renderStats` event at build-complete
  carrying:
  - **GPU:** `backend`, `webglVersion`, `capability` (hardware/software/unknown), and the raw
    `gpuRenderer`/`gpuVendor` strings — the answer to "is my GPU actually being used, or is this a
    software fallback?" (via the new best-effort `probeGpuInfo`, which reads the live context once).
  - **Geometry:** `geometryMode`, source vs rendered segment counts, `decimationApplied`, `vertexCount`,
    `drawCalls`, and `tubeBytes`/`tubeByteBudget` (the latter set only when the budget actually
    constrained the build).
  - **Timings:** `geometryBuildMs` and `firstRenderMs` (`parseMs`/`totalReadyMs` are `null` here — core
    fills them when it re-emits, DD-027 Phase 2).
  - **Policy:** `qualityMode` and `disclosures[]` (honest degradation reasons already emitted).

  Every field is a real value or `null`/`'unknown'` — never fabricated when a backend genuinely can't
  provide it (2D canvas, privacy-gated `WEBGL_debug_renderer_info`, parse timing the renderer never
  sees). Read-only; FDM geometry byte-identical.

- [#375](https://github.com/ChestnutLabs/gcode-preview/pull/375) [`de453cb`](https://github.com/ChestnutLabs/gcode-preview/commit/de453cb3a84275dc27c89c20381c7f91289a6a83) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `renderStill` builds to completion and renders once — large headless stills no longer pay for dozens of discarded renders

  A `renderStill` builds its geometry across many microtask ticks, and the incremental build rendered
  the whole (growing) scene **on every tick** — for a big tube mesh in software WebGL that's
  dozens-to-hundreds of full MSAA rasterizations, all discarded except the last. A still only needs the
  final frame.

  The `ToolpathRenderer` gains a **`renderDuringBuild`** option (default `true`, preserving the
  interactive viewer's progressive-build feedback). `renderStill` now sets it `false`: it builds the
  geometry to completion and renders **once**, cutting the per-tick render waste that dominates a large
  still's time in software rendering. Output is pixel-identical; `buildComplete` and all build events
  still fire.

  Note: this is one lever; a large still still builds the full tube mesh. Defaulting thumbnails to
  `lines`, capping segments, and reusing the GL context across stills remain follow-ups.

- [#390](https://github.com/ChestnutLabs/gcode-preview/pull/390) [`9cd66b2`](https://github.com/ChestnutLabs/gcode-preview/commit/9cd66b2f23aa32c8832d9e9da13c025cf86278b1) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - refactor(renderer): self-contained tube-chunk kernel — `buildTubeChunk(chunk, opts)` (RR-008 Phase 1)

  `buildTubeChunk` and `findPolylines` now read the chunk's own `positions` buffer instead of indexing
  back into the `ToolpathIR`. Each `GeometryChunk` already carries its segment endpoints (6 floats/seg),
  so the tube kernel becomes **fully self-contained** — a chunk can be handed to a worker as a single
  transferable buffer with no IR reference and no `SharedArrayBuffer`. This is the low-risk enabler for
  the RR-008 worker-pool phase; output is **byte-identical** to the previous implementation (the same
  Float32 endpoints, read from a different source).

  **Signature change (0.x minor):** the exported `buildTubeChunk(ir, chunk, opts)` drops its first
  argument → `buildTubeChunk(chunk, opts)`. Consumers using the high-level `ToolpathRenderer` are
  unaffected; only direct callers of the low-level primitive need to drop the `ir` argument. No rendered
  geometry, ordering, continuity, or output changes.

### Patch Changes

- Updated dependencies [[`bf032d2`](https://github.com/ChestnutLabs/gcode-preview/commit/bf032d2b4e0ce36dcbd8020caead2a512ca3b618)]:
  - @chestnutlabs/toolpath-core@0.16.0
  - @chestnutlabs/gcode-colors@0.16.0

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

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.15.0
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

- [#369](https://github.com/ChestnutLabs/gcode-preview/pull/369) [`c99b221`](https://github.com/ChestnutLabs/gcode-preview/commit/c99b2219566b6427c3d11d37be04876415db3bea) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - fix(renderer): tubes are never segment-decimated — continuous, never chopped (RR-006 / DD-023)

  Tube geometry is now built with **decimation 1 regardless of policy**: `autoDecimation` drops every-Nth
  extrusion segment, which for tubes leaves the survivors non-contiguous so the path-builder splits them into
  disconnected capped stubs — visibly chopped tubes (the RR-006 continuity break, via the `autoDecimation`
  lever that the v0.12.0 fix did not cover). Tube memory is bounded **only** by the continuity-preserving
  cross-section (radial) budget; when even a 3-sided tube can't fit, the render degrades to **continuous
  lines** (also undecimated) — never chopped tubes. This makes the honest degradation order full-radial tubes →
  lower-radial tubes → continuous lines. On the current static budget a large forced-`tubes` file (≳ ~1.9 M
  extrusion segments) now renders as continuous lines instead of chopped tubes; capability-aware budgets
  (later) raise that ceiling so capable hardware renders continuous tubes. `qualityMode: 'full'` stays the
  uncompromised reference (full-radial, no fallback).

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.14.0
  - @chestnutlabs/toolpath-core@0.14.0

## 0.13.0

### Minor Changes

- [#358](https://github.com/ChestnutLabs/gcode-preview/pull/358) [`377fc70`](https://github.com/ChestnutLabs/gcode-preview/commit/377fc7076e42a6044a9e10f2d4b27bd99fa133f3) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): shared client render-capability classifier (DD-023 Phase A)

  Adds a pure, fail-safe WebGL render-capability classifier (`classifyRenderer`, `detectRenderCapability`,
  `resolveCapability`) plus the `RenderCapability` / `CapabilityHint` / `QualityPolicy` types — the shared
  seam a later phase uses to size a generous budget on hardware and a conservative one on software (DD-023 §4
  D1). Classifies the **inner** renderer of an `ANGLE (...)` string (never the wrapper); an unrecognized
  string or a blind `WEBGL_debug_renderer_info` extension resolves conservatively to software; a
  GPU-fell-to-SwiftShader string classifies software (the safe direction). **No rendering behavior changes** —
  this is the classifier + types only; the budget/`qualityMode` wiring lands in later phases.

- [#361](https://github.com/ChestnutLabs/gcode-preview/pull/361) [`b8dd6a7`](https://github.com/ChestnutLabs/gcode-preview/commit/b8dd6a7ce05add28f922a7f71641eebe0778a146) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(model): staged loading progress on createModelViewer (DD-024 Phase A)

  Adds the shared, typed, consumer-neutral loading-progress contract (`LoadStage` / `LoadUnit` / `LoadProgress`
  in `gcode-renderer-three`) and wires it into `createModelViewer` via a new `onProgress` option — closing the
  gap where the model renderer emitted no progress at all (large models "felt hung"). Events carry typed
  `stage` / `done` / `total` / `unit` (or an honest `indeterminate`) and **no human-facing copy** — the
  consumer owns all wording/i18n. `setSource` emits `parsing` (indeterminate) → `building-geometry` with real
  per-object counts → `ready`. Every event is **generation-scoped**: a superseded/cancelled `setSource` can
  never advance the next load's progress. No render behavior changes.

### Patch Changes

- [#362](https://github.com/ChestnutLabs/gcode-preview/pull/362) [`3be5312`](https://github.com/ChestnutLabs/gcode-preview/commit/3be531219cede19168ddf042ee7954c14d73d74c) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - fix(renderer): tube memory budget counts only extrude segments, not travel/wipe (RR-006 correction)

  The `tubes` budget check passed `totalSegmentsIncluded` — which sums extrude **and** travel/wipe segments —
  to `tubeRadialForBudget`, but tube geometry is only built for `extrude` chunks (travel/wipe always render as
  flat lines). On a plate with heavy inter-part travel (e.g. an 814-part full sheet), the non-tube travel
  segments wildly inflated the count, so a file whose actual tube geometry would fit the budget fell back to
  lines prematurely. The budget now counts only the extrude (tube-eligible) segments, so travel-heavy plates
  render as continuous tubes instead of dropping to lines. `autoDecimation` was already extrude-only and is
  unchanged; this only corrects the tube byte-budget check.

- Updated dependencies [[`f14849d`](https://github.com/ChestnutLabs/gcode-preview/commit/f14849d5f88eb9957a75bccf2f14da75ebb44a4e)]:
  - @chestnutlabs/gcode-colors@0.13.0
  - @chestnutlabs/toolpath-core@0.13.0

## 0.12.0

### Minor Changes

- [#352](https://github.com/ChestnutLabs/gcode-preview/pull/352) [`8bd6bbd`](https://github.com/ChestnutLabs/gcode-preview/commit/8bd6bbd1dfe7539ee4e3357f84de74c2eb703462) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - fix(renderer): bound tube memory by coarsening the cross-section, not by dropping segments (RR-006 correction)

  The v0.10.0 tube-memory budget bounded memory by **decimating segments** (drawing every Nth). For _tubes_
  that is destructive: a mesh/tube surface loses continuity when segments are dropped — each survivor becomes
  a disconnected, capped stub, so a smooth wall renders as a spiky hairball (and a shape as broken blocks) on
  large forced-`tubes` files. Screenshots from production confirmed it.

  The correct lever, mirroring the DD-022 mesh finding, is to reduce the tube's **cross-section resolution**
  (fewer sides per tube) while **keeping every segment** — the path stays continuous, the tube is just a bit
  lower-poly — and fall back to flat lines only when even the minimum cross-section (3 sides) blows the
  budget. New `ToolpathRendererOptions.tubeByteBudget` (default ~450 MB CPU, safe in a 2 GB cgroup) drives it;
  `tubeSegmentBudget` (v0.10.0) is **deprecated** and ignored (it caused the spikes). New exports:
  `tubeRadialForBudget`, `tubeSegmentBytes`, `TUBE_CPU_BYTE_BUDGET`, `MIN_RADIAL_SEGMENTS`.

  Also fixes the ordinal in the decimation disclosure string ("every 3rd", not "every 3th").

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.12.0
  - @chestnutlabs/toolpath-core@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.11.0
  - @chestnutlabs/toolpath-core@0.11.0

## 0.10.0

### Minor Changes

- [#338](https://github.com/ChestnutLabs/gcode-preview/pull/338) [`a6ae736`](https://github.com/ChestnutLabs/gcode-preview/commit/a6ae736dab468960939b477964790c6ce9130572) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): bound tube-mesh memory with a tube-segment budget (fix ~2 GB-cgroup OOM on large forced-tube files, RR-006)

  Large toolpath files (≈1.6 M+ segments) rendered as **tubes** — the quality a card/thumbnail forces —
  OOM-killed the render worker in a 2 GB memory cgroup, in both the headless `renderStill` sidecar and the
  browser render worker. Root cause: tube geometry costs ~23× the memory of lines (~552 B/segment), but
  `autoDecimation`'s reduction thresholds were calibrated for lines, so a segment count that is harmless as
  lines got **zero** decimation as tubes and allocated ~850 MB CPU + a second ~850 MB copy on GPU upload.

  Tube mode now decimates to a **`TUBE_SEGMENT_BUDGET`** (new export, default ~400k kept segments) so tube
  memory stays bounded (~700 MB peak, safe inside a 2 GB cgroup). The reduction is **disclosed** via the
  existing `decimationApplied` (nothing silently dropped) and **always preserves layer-boundary segments**
  so silhouettes and layer counts stay honest. New `ToolpathRendererOptions.tubeSegmentBudget` and
  `ChunkBuildOptions.tubeSegmentBudget` let a memory-rich host raise it or a tighter sidecar lower it.

  Lines mode and small/normal tube files are **unchanged** (the budget applies only when a build resolves to
  tubes and exceeds it). Verified on the real 47 MB, 1.73 M-segment multi-object plate: GPU-upload peak
  1590 MB → 635 MB (`decimationApplied` 1 → 4). See [RR-006](../docs/research/RR-006-tube-mesh-memory-and-large-file-budget.md).

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.10.0
  - @chestnutlabs/toolpath-core@0.10.0

## 0.9.0

### Patch Changes

- [#325](https://github.com/ChestnutLabs/gcode-preview/pull/325) [`cc6e1f6`](https://github.com/ChestnutLabs/gcode-preview/commit/cc6e1f6b48e531bc991cb1c7c53846ccbf7ca522) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - refactor(renderer): extract the DD-020 interaction-quality controller (DD-021 Phase 0)

  First step of the DD-021 shared-infrastructure extraction: the interaction-aware quality logic
  (reduce device pixel ratio while the camera moves, restore on settle) moves out of `ToolpathRenderer`
  into a small renderer-agnostic `InteractionQualityController`, so the upcoming interactive model viewer
  reuses one implementation instead of a parallel copy. The `ToolpathRenderer` now delegates to it —
  behavior is unchanged (its full test suite passes byte-for-byte), and the controller is covered by its
  own unit tests. Additive export; no public API removed.

- [#327](https://github.com/ChestnutLabs/gcode-preview/pull/327) [`dd535d6`](https://github.com/ChestnutLabs/gcode-preview/commit/dd535d64ac71bbd876e83e81dccc6dbb046bf689) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(renderer): add the shared InteractiveStage viewport (DD-021 Phase 0)

  Adds `InteractiveStage` — the shared interactive **viewport** the DD-021 model viewer will reuse: it
  owns the WebGL renderer, the dual perspective/orthographic camera, orbit/zoom/pan controls (with a new
  injectable `createControls` seam for headless tests), WebGL context-loss recovery, resize, the
  damage-driven render, and the DD-020 interaction-quality controller. It renders a `Scene` the owner
  provides and holds no scene content or IR of its own, so the toolpath renderer and the model viewer
  can drive one implementation instead of parallel camera/controls stacks. The camera types
  (`CameraMode`/`CameraView`/`CameraState`) now live here and are re-exported from the toolpath renderer
  for import-path stability. Additive; the toolpath renderer is unchanged (its full suite passes
  byte-for-byte) and adopts the stage in the next Phase 0 step.

- [#328](https://github.com/ChestnutLabs/gcode-preview/pull/328) [`3299760`](https://github.com/ChestnutLabs/gcode-preview/commit/32997607dbd30db79c91d14d2d8383d99be933af) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - refactor(renderer): drive the ToolpathRenderer through the shared InteractiveStage (DD-021 Phase 0)

  Completes the DD-021 Phase 0 extraction: the `ToolpathRenderer` no longer owns its own GL renderer,
  camera pair, orbit controls, WebGL context-loss recovery, resize, render, or interaction-quality — it
  delegates all of that to the shared `InteractiveStage` (added previously) and keeps only its scene
  content (toolpath geometry, overlays, retractions, build volume, picking). Camera/render behavior is
  unchanged — the full renderer suite passes byte-for-byte — so this removes the duplication the model
  viewer would otherwise have inherited, leaving one camera/controls implementation for both renderers.

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.9.0
  - @chestnutlabs/toolpath-core@0.9.0

## 0.8.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.8.1
  - @chestnutlabs/toolpath-core@0.8.1

## 0.8.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.8.0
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

### Patch Changes

- Updated dependencies [[`39ede6e`](https://github.com/ChestnutLabs/gcode-preview/commit/39ede6ebc0a1ba594a391f1b33db2bdf3445d414), [`1c15c5e`](https://github.com/ChestnutLabs/gcode-preview/commit/1c15c5ea38f69aba99478cec60e4a0af28b9cae4)]:
  - @chestnutlabs/toolpath-core@0.7.0
  - @chestnutlabs/gcode-colors@0.7.0

## 0.6.0

### Minor Changes

- [#300](https://github.com/ChestnutLabs/gcode-preview/pull/300) [`277e148`](https://github.com/ChestnutLabs/gcode-preview/commit/277e1481ba015d6d0fa8d5b4e5ff6c7e014d494b) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add `framingFromCenterRadius` (and the `Framing` type) — the first piece of the shared render "stage"
  (DD-018 Phase 0). This is the deterministic 3/4 camera-framing pose (printer→scene coordinates,
  `viewHalfHeight = 1.25·radius`, fixed offset), lifted verbatim from `ToolpathRenderer.frame()` and now
  single-sourced so the forthcoming `ModelRenderer` frames identically. Internal refactor for the toolpath
  side (framing output unchanged); additive public export.

- [#302](https://github.com/ChestnutLabs/gcode-preview/pull/302) [`ac1e1f9`](https://github.com/ChestnutLabs/gcode-preview/commit/ac1e1f984305071db1a16fd8bbd7f1166b877d9d) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Grow the shared render "stage" (DD-018 Phase 0): move the GL type contracts `RenderTargetCanvas` and
  `GLRendererLike` into `stage.ts` (re-exported from their previous homes, so no import paths change) and
  add `createDefaultGLRenderer(canvas, { preserveDrawingBuffer, alpha, antialias })` — the default
  `WebGLRenderer` builder extracted from `ToolpathRenderer`, now single-sourced with an `alpha` option the
  forthcoming `ModelRenderer` uses for a transparent background. Refactor-only for the toolpath side
  (alpha stays false → byte-identical); additive public exports.

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.6.0
  - @chestnutlabs/toolpath-core@0.6.0

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.5.2
  - @chestnutlabs/toolpath-core@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.5.1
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

- [#269](https://github.com/ChestnutLabs/gcode-preview/pull/269) [`b671d02`](https://github.com/ChestnutLabs/gcode-preview/commit/b671d02179ba6cf30ce9888fa4b851328852e0f1) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Camera UX polish: enable OrbitControls affordances already available ([#267](https://github.com/ChestnutLabs/gcode-preview/issues/267))

  Turns on `zoomToCursor` (wheel zoom moves toward the pointer, not the orbit target) and derives
  `minDistance`/`maxDistance` clamps from the framed model size so the view can't dolly through the
  model or lose it at the extremes. Clamps are recomputed in `frame()`, so they track each file's
  bounds. Internal to `scene.ts` — no dependency, no public-API/adapter change; the headless
  still-render path (no OrbitControls) is unaffected.

- [#282](https://github.com/ChestnutLabs/gcode-preview/pull/282) [`54b54fe`](https://github.com/ChestnutLabs/gcode-preview/commit/54b54fe240e5ef7edae0e03e351127de531c5069) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Keyboard-operable camera for embedded viewers (DD-004 a11y) ([#275](https://github.com/ChestnutLabs/gcode-preview/issues/275)/M4)

  The embedded adapter canvases had `aria-label` but no `tabindex`, so they weren't focusable, and the
  renderer never enabled OrbitControls key events — only the standalone demo page was keyboard-usable.
  Now every adapter canvas is focusable (`tabindex="0"`) and the renderer enables OrbitControls keyboard
  events scoped to the canvas (arrow keys pan the view when it's focused, without hijacking the page's
  arrow keys). Keyboard operability is satisfied for embedders, not just the demo.

- Updated dependencies []:
  - @chestnutlabs/gcode-colors@0.5.0
  - @chestnutlabs/toolpath-core@0.5.0

## 0.4.0

### Minor Changes

- [#254](https://github.com/ChestnutLabs/gcode-preview/pull/254) [`5f59b77`](https://github.com/ChestnutLabs/gcode-preview/commit/5f59b7788bbb14cacfe21aaf3d7134c6ba8dcd86) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat: non-extrusion color modes — color-by-power + cut-vs-rapid (DD-012 phase 4, [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  Two new `ColorMode`s consuming the [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189) channels (DD-012 D7):
  - **`power`** — ramps each segment's modal `toolPower` (laser power / spindle RPM, the `S` value) onto
    a color ramp, the CNC/laser counterpart to color-by-speed. Auto-ranged (`toolPowerRange`) or explicit;
    `NaN` (tool off) or a file parsed without the `toolPower` channel → fallback, never a fabricated color.
    Capability-gated on `toolPower` (the Three renderer's `isColorModeAvailable` gates it).
  - **`moveKind`** — cut-vs-rapid: productive moves (`Extrude` or `Cut`) vs rapids (`Travel`) — the
    "where the tool is actually working" view. Reads the always-present `kind` channel, so it is always
    available.

  Both flow through `createSegmentColorer`, so the Three and Canvas-2D renderers get them for free. FDM
  coloring is unchanged.

### Patch Changes

- Updated dependencies [[`5f59b77`](https://github.com/ChestnutLabs/gcode-preview/commit/5f59b7788bbb14cacfe21aaf3d7134c6ba8dcd86), [`1029580`](https://github.com/ChestnutLabs/gcode-preview/commit/10295803839816adaed224c48eba1f74374c0c2a), [`8fec7c3`](https://github.com/ChestnutLabs/gcode-preview/commit/8fec7c3622cd2a6d6d57b43d7866cfea1cb71e09)]:
  - @chestnutlabs/gcode-colors@0.4.0
  - @chestnutlabs/toolpath-core@0.4.0

## 0.3.0

### Minor Changes

- [#225](https://github.com/ChestnutLabs/gcode-preview/pull/225) [`83f7db4`](https://github.com/ChestnutLabs/gcode-preview/commit/83f7db46be38477c4ff4127e250c6d6147c302ed) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add an optional **filled build-plate surface** to the 3D renderer ([#185](https://github.com/ChestnutLabs/gcode-preview/issues/185)). The bare wireframe grid
  gains a themeable, self-drawn plate underneath it so a print reads against a bed rather than empty
  space — off by default (`bedSurface: { mode: 'none' }`), so the existing look is unchanged.
  - `Theme.bedSurface` (`BedSurface`): `mode: 'none' | 'solid'`, optional `color`, `opacity`, and a
    consumer-supplied `texture` (`ImageBitmap | HTMLCanvasElement` — never a URL, so it stays CSP-safe
    and synchronous for `renderStill`). No bundled vendor plate art (trademark + bloat).
  - The plate is an unlit plane spanning the bed, seated just below `z=0` with `depthWrite: false` so it
    never occludes the toolpath.
  - Keep-out zones from `MachineGeometry.excludedRegions` now render as amber outlines on the plate.

  Additive; no IR/geometry change and no new runtime dependency.

- [#230](https://github.com/ChestnutLabs/gcode-preview/pull/230) [`e8f889b`](https://github.com/ChestnutLabs/gcode-preview/commit/e8f889b576ee06da4181a048724c880ae38fedee) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add a **color-by-layer-height** mode ([#179](https://github.com/ChestnutLabs/gcode-preview/issues/179)) — the Orca/Bambu view that reveals variable-layer-height
  prints.
  - `gcode-colors`: new `ColorMode` variant `{ mode: 'layerHeight'; ramp; range?; fallback }`, plus
    `layerHeights(ir)` (per-layer Z-delta; layer 0 is its thickness from the bed; negative deltas clamp
    to 0) and `layerHeightRange(ir)` (the auto-range). Each segment is colored by its layer's height
    mapped onto the ramp. Derived purely from `ir.layers` — no new parsing.
  - `gcode-renderer-three`: re-exports `layerHeightRange`, and `isColorModeAvailable('layerHeight')` is
    **capability-gated on `layers`** — a non-planar/CNC IR (`layers: 'unavailable'`) reports the mode
    unavailable rather than collapsing every segment to one flat color.

  Additive; works through the existing rich `colorMode` prop on every adapter with no adapter change.

- [#217](https://github.com/ChestnutLabs/gcode-preview/pull/217) [`17e9951`](https://github.com/ChestnutLabs/gcode-preview/commit/17e995123fa68274d508527261161741955b0647) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - E8 phase 1 ([#212](https://github.com/ChestnutLabs/gcode-preview/issues/212), DD-014): the low-resource 2D renderer's foundation — two new lockstep packages and
  a boundary-preserving refactor. Additive; no IR/parser change, no change to the default (`'3d'`)
  behavior or any existing public API.
  - **`@chestnutlabs/gcode-colors`** (new): the renderer-agnostic home for the whole color subsystem
    (DD-014 D3). Exports the `ColorMode` union (`single`/`tool`/`feature`/`colorChange`/`feedrate`/
    `object`), `createSegmentColorer(ir, mode)` / `segmentColor`, `feedrateRange`, `rampColor`, and
    `RGB`. Depends only on `@chestnutlabs/toolpath-core` — no `three`, no framework. Every mode degrades
    unknown channel values to its fallback, never a fabricated color.
  - **`@chestnutlabs/gcode-renderer-2d`** (new): an opt-in Canvas 2D current-layer renderer over the
    existing `ToolpathIR` for low-GPU / low-memory / WebGL-blocked devices (DD-014 D1/D4). `LayerView2D`
    plus the pure `drawLayer` / `computeLayerFit` / `layerBounds2D` / `rgbToCss` core. Depends only on
    `toolpath-core` + `gcode-colors` — no `three`, no framework. Memory is bounded to the active layer.
  - **`@chestnutlabs/gcode-renderer-three`**: the per-segment color logic moved to `gcode-colors`;
    `colors.ts` now re-exports `ColorMode`/`RGB`/`feedrateRange` and `buildChunkColors` maps the shared
    colorer onto the Three.js vertex buffer. Public API and behavior unchanged (parity test).

- [#209](https://github.com/ChestnutLabs/gcode-preview/pull/209) [`4cd453f`](https://github.com/ChestnutLabs/gcode-preview/commit/4cd453f88f3dcb012af67ee8ff30159e371fd91a) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Two additive color modes ([#177](https://github.com/ChestnutLabs/gcode-preview/issues/177), [#178](https://github.com/ChestnutLabs/gcode-preview/issues/178)) over channels the IR already parses, following the DD-009
  capability-gated `colors.ts` pattern:
  - **color-by-speed** (`{ mode: 'feedrate'; ramp; range?; fallback }`, [#177](https://github.com/ChestnutLabs/gcode-preview/issues/177)): maps each segment's
    `feedrate` onto a color ramp — auto-ranged from the IR (pass `range` to keep the scale stable across
    files). NaN feedrate (before the first `F`) → fallback. Exposes `feedrateRange(ir)`. Gated on the
    `feedrate` capability.
  - **color-by-object** (`{ mode: 'object'; palette; fallback; only? }`, [#178](https://github.com/ChestnutLabs/gcode-preview/issues/178)): shades by `seg.object`
    (1-based; 0 = none → fallback) from the E4 `M486`/`EXCLUDE_OBJECT` work; `only` isolates one object
    (others dimmed to fallback). Gated on the `objects` capability.

  Both degrade honestly to the fallback rather than fabricating a color, and are reachable through the
  existing `colorMode` prop on every adapter with no API change.

- [#224](https://github.com/ChestnutLabs/gcode-preview/pull/224) [`d161e80`](https://github.com/ChestnutLabs/gcode-preview/commit/d161e802e36cc87fa27848ceef9d68cd45628760) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Source-line ↔ segment mapping ([#184](https://github.com/ChestnutLabs/gcode-preview/issues/184)) — the "G-code debugger" surface. Additive; no IR/geometry change.
  - `toolpath-core`: framework-free primitives over `segments.srcByte` + `sourceIndex`: build a line
    index (`buildSourceLineIndex`), then `lineAtByte` / `byteRangeOfLine` / `sourceLineOfSegment`
    (segment → its 1-based source line) / `segmentAtSourceLine` (line → segment, -1 when the line
    produced none). Both directions, O(log n).
  - `gcode-renderer-three`: `ToolpathRenderer.pickSegment(ndcX, ndcY, threshold?)` raycasts the
    toolpath and returns the IR segment under a pointer (or null) — click a segment → its source line.
    The pure index-mapping helper `resolveHitSegment(mesh, vertexIndex)` is exported and unit-tested.
  - `gcode-preview-core`: `PreviewRenderer.pickSegment` (the 2D renderer returns null — no picking yet),
    reachable via `raw.renderer()`.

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

- Updated dependencies [[`e8f889b`](https://github.com/ChestnutLabs/gcode-preview/commit/e8f889b576ee06da4181a048724c880ae38fedee), [`39348de`](https://github.com/ChestnutLabs/gcode-preview/commit/39348de9ce68717e71516f9acaccd475139983ba), [`17e9951`](https://github.com/ChestnutLabs/gcode-preview/commit/17e995123fa68274d508527261161741955b0647), [`d161e80`](https://github.com/ChestnutLabs/gcode-preview/commit/d161e802e36cc87fa27848ceef9d68cd45628760), [`82bd7ae`](https://github.com/ChestnutLabs/gcode-preview/commit/82bd7ae7f76e742767719d8efa11173a6548fc03)]:
  - @chestnutlabs/gcode-colors@0.3.0
  - @chestnutlabs/toolpath-core@0.3.0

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

- Updated dependencies [[`1c2e5b0`](https://github.com/ChestnutLabs/gcode-preview/commit/1c2e5b031845630a6f82501de51e1ae902d52559), [`11c75bd`](https://github.com/ChestnutLabs/gcode-preview/commit/11c75bd540c1490f888ec9ecee64814cafb25156)]:
  - @chestnutlabs/toolpath-core@0.2.0

## 0.1.0

### Minor Changes

- [#141](https://github.com/ChestnutLabs/gcode-preview/pull/141) [`c26879f`](https://github.com/ChestnutLabs/gcode-preview/commit/c26879f4148b77e5e9070bc2ee421a265c9571d3) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - First published line of the Chestnut Labs G-code Preview stack (`v0.1.0`, DD-008): worker-based
  `.gcode` / `.gcode.3mf` parsing into a versioned `ToolpathIR`, cross-vendor dialect annotation
  (PrusaSlicer, Orca/Bambu, Cura, Klipper, Marlin, RepRap-flavor), a Three.js renderer with layer
  clipping, scrub, tubes, build plates and the honest live-progress overlay, a framework-neutral
  preview controller, and first-class Vue/React/Svelte adapters with capability parity.

- [#145](https://github.com/ChestnutLabs/gcode-preview/pull/145) [`ab7db35`](https://github.com/ChestnutLabs/gcode-preview/commit/ab7db35b3fcc84da3f26c4b6fe91671470df05c5) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add `renderStill(source, options)` to `@chestnutlabs/gcode-preview-core`: a headless,
  non-interactive still-image entry point (DD-008 §4.8; the reusable capability behind AnyBridge's
  G-code thumbnail worker, [#791](https://github.com/ChestnutLabs/gcode-preview/issues/791)). Accepts G-code bytes or a pre-parsed `ToolpathIR`, builds to
  completion, frames deterministically (or applies an explicit camera pose), and renders one frame
  to an `OffscreenCanvas` or DOM canvas for the caller to read back.

  `gcode-renderer-three` gains the supporting surface: `ToolpathRenderer` accepts an `OffscreenCanvas`
  render target (new `RenderTargetCanvas` type) and a `preserveDrawingBuffer` option for readable
  single-frame renders.

### Patch Changes

- Updated dependencies [[`c26879f`](https://github.com/ChestnutLabs/gcode-preview/commit/c26879f4148b77e5e9070bc2ee421a265c9571d3)]:
  - @chestnutlabs/toolpath-core@0.1.0
