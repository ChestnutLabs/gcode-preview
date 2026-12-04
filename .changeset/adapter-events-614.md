---
'@chestnutlabs/gcode-preview-core': minor
'@chestnutlabs/gcode-preview-vue': minor
'@chestnutlabs/gcode-preview-react': minor
'@chestnutlabs/gcode-preview-svelte': minor
'@chestnutlabs/gcode-preview-element': minor
---

The preview components now report the render diagnostics and the mapped live-progress position as events, and can run the progress stale tick themselves. `render-stats` (React `onRenderStats`, Svelte `renderstats`) delivers a frozen snapshot equal to what `controls.getRenderStats()` returns; `mapped-progress` (`onMappedProgress`, `mappedprogress`) delivers a result equal to what `observeProgress()` / `tickProgress()` return (compare by value: a framework may wrap the object), and now also fires for each tick of the internal timer. The new options `progressStaleAfterMs` (ms, a finite number of 0 or more) and `progressClock` (`() => number`, default `Date.now`) turn on one internal interval while observations arrive: it stops once the position is stale and is cleared by `clearProgress()`, a new parse and dispose, and with the option unset no timer exists. A clock that disagrees with the observations' `timestampMs` (more than 5 s behind, or more than a day ahead) keeps the timer off and adds a `progress-clock-mismatch` record to `state.disclosures`. A non-number `progressStaleAfterMs` or a non-function `progressClock` throws `RangeError`; `null` means unset. Core gains the `mapped-progress` `PreviewEvent` member and the two `PreviewControllerOptions` fields. `@chestnutlabs/gcode-preview-vue` exports the `GcodePreviewExposed` type for a template ref to `<GcodePreview>`, so `ref.value?.preview.controls` needs no cast; React's `ref` already has the `GcodePreviewHandle` type. On `<gcode-preview>` the two options are properties only.
