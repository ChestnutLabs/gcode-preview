# @chestnutlabs/gcode-preview-vue

Thin Vue 3 integration for the Chestnut Labs G-code viewer: parse `.gcode` / `.gcode.3mf` off the
main thread, render an interactive Three.js toolpath (layers, scrub, per-file build plates, honest
live progress), and never block your UI. This package is glue only — the engine lives in
`@chestnutlabs/gcode-parser`, `@chestnutlabs/gcode-renderer-three`, and
`@chestnutlabs/toolpath-core` (design: DD-007).

```sh
npm install @chestnutlabs/gcode-preview-vue three
```

(`three` is a peerDependency of the renderer, supported range `^0.178.0` — npm ≥ 7 installs it
automatically; pnpm/yarn users add it explicitly. See the
[support policy](https://github.com/ChestnutLabs/gcode-preview/blob/dev/docs/reference/support-policy.md).)

Two adoption levels, one implementation (the component is a shell over the composable):

## Ready-to-use component

```vue
<script setup lang="ts">
import { GcodePreview } from '@chestnutlabs/gcode-preview-vue';
import { shallowRef } from 'vue';

const file = shallowRef<File | null>(null);
</script>

<template>
  <input type="file" accept=".gcode,.3mf" @change="file = ($event.target as HTMLInputElement).files?.[0] ?? null" />
  <div style="height: 70vh">
    <GcodePreview :source="file" @ready="(s) => console.log(`${s.segments} segments`)" />
  </div>
</template>
```

That is a complete viewer. The full surface is ~24 optional props with sensible defaults — the
frequently reached-for ones:

| Prop | Purpose |
|---|---|
| `source` | `ParseInput` (`Uint8Array`, `ArrayBuffer`, `Blob` or `File`) — changing it re-parses |
| `parse-options` | wire options (limits, dialects, containers, plate selection) |
| `renderer` | `'3d'` (Three.js) or `'2d'` (Canvas fallback) — construction-time |
| `build-volume` | consumer-configured plate — wins over file-discovered geometry; discovery is then emitted, not applied |
| `quality` / `quality-mode` | `'auto' \| 'lines' \| 'tubes'`; render-quality budget (`'full' \| 'adaptive' \| 'fast'`) |
| `color-mode` | single / by-tool / by-feature (feature coloring is capability-gated — check `state.availableColorModes` or listen for `error`) |
| `theme` | viewer theme (background, bed, toolpath palette) |
| `camera-mode` / `view` / `camera-state` / `frame-content` | perspective/orthographic, named view, saved camera, framing target |
| `layer-range` / `scrub` / `scrub-time` | clipping / time-based scrub controls |
| `show-travel` / `show-wipe` / `show-cut` / `show-retractions` / `show-volume-cage` | move-class and overlay visibility toggles |
| `hidden-feature-roles` | hide feature roles (e.g. Skirt, Brim) — declarative form of `controls.setFeatureRoleVisible`; gate on `capabilities.featureRoles` |
| `progress` | a DD-006 `ProgressObservation` — drives the honest live-progress overlay (marker for byte-exact, uncertainty band for approximate, gray when stale) |
| `create-worker` | worker factory escape hatch (see below) |

Emits (14): `ready`, `camera-change`, `parse-error`, `parse-cancelled`, `parse-progress`, `stage`,
`build-complete`, `quality-fallback`, `machine-geometry-mismatch`, `machine-geometry-discovered`,
`progress-presentation-changed`, `disclosure`, `renderer-unsupported`, `render-stats` (a frozen snapshot equal to
`getRenderStats()`), `mapped-progress` (what `observeProgress` / `tickProgress` return), `error`. The props
`progressStaleAfterMs` (ms; unset or `null` = no timer) and `progressClock` (`() => number`, default `Date.now`) run
the stale tick for `progress`; both are read at setup and a bad value throws `RangeError`. The underlying handle is
exposed for template refs, typed as `GcodePreviewExposed` (`ref<GcodePreviewExposed | null>`, then `ref.value?.preview`); its `controls` reach the imperative surface — `getRenderStats()`
(render diagnostics), `pickSegment(ndcX, ndcY, threshold?)` (source-mapping / picking),
`isColorModeAvailable(mode)`, and `capture(opts?)` (image `Blob`, also `handle.capture`). The handle
`state` carries capability-aware UI data (`availableColorModes`, `hasRetractions`, `hasColorChanges`).

## Multi-plate files (`.gcode.3mf`)

Show another plate without sending the file again. Give the component a `File` and a `plate`; changing
`plate` re-parses the file the preview kept, and `preview.state.plates` lists the plates for a picker.

```vue
<GcodePreview :source="file" :plate="plate" />
<!-- preview.state.plates → { list: [{ index, name }, …], parsed } (null for a file without plates) -->
<!-- preview.controls.selectPlate(2) → Promise<ParseOutcome>, the imperative form -->
```

A `File` or `Blob` is kept for free. A `Uint8Array` / `ArrayBuffer` source is kept only with `retain-source="copy"`
(one private copy); without it `selectPlate` resolves `E_NO_RETAINED_SOURCE`. See
[Adapters](../../docs/manual/adapters.md).

## Headless composable (build your own controls)

```ts
import { useGcodePreview } from '@chestnutlabs/gcode-preview-vue';

const preview = useGcodePreview();          // in setup(); auto-disposes with the scope
// bind: <canvas :ref="(el) => (preview.canvasRef.value = el as HTMLCanvasElement)" />
await preview.parse(bytes);                 // worker parse + progressive preview
preview.controls.setLayerRange(0, 42);      // scrub / colors / quality / bed / frame ...
preview.observeProgress(obs);               // DD-006 live progress (tick ~1 Hz for staleness)
preview.state;                              // shallow read-only reactive summaries
preview.raw.session; preview.raw.renderer();// escape hatches (non-reactive)
```

The composable owns the sharp edges: dispose-on-unmount/HMR, SSR-import safety, canvas resize
(ResizeObserver + fallback), and a strict reactivity boundary (toolpath buffers are never proxied).

Invalid numbers throw a `RangeError`, and a control the renderer rejects surfaces as an `error` with code `E_CONTROL_REJECTED`; both are described in [Adapters](../../docs/manual/adapters.md).

## Workers: default and custom (both first-class)

**Default (zero setup):** the batteries worker — all supported slicer/firmware dialect adapters
plus `.gcode.3mf` container support — is created automatically via the bundler-native
`new Worker(new URL(...))` pattern. Vite resolves this out of the box (this path is exercised by
the repo's Vite demo and consumer fixture).

**Custom (smaller builds / custom adapters / strict CSP / other bundlers):**

```ts
useGcodePreview({
  createWorker: () => new Worker(new URL('@chestnutlabs/gcode-parser/dist/worker-slim.js', import.meta.url), { type: 'module' })
});
// or your own worker built with createWorkerHandler(...) — see the parser package docs
```

Linked-workspace development note: Vite consumers using `file:` links should add every
`@chestnutlabs/*` package the worker pulls in to `optimizeDeps.exclude` (installed tarballs/registry
packages need no configuration).

## Model viewing (Prepare side)

The `/model` subpath ships a `<ModelViewer>` — the **Prepare**-side counterpart to `<GcodePreview>`.
Where `<GcodePreview>` draws the toolpath (how a print runs), `<ModelViewer>` draws the **source
model** (an `.stl` / `.3mf` mesh) — the object before slicing.

```vue
<script setup lang="ts">
import { ModelViewer } from '@chestnutlabs/gcode-preview-vue/model';

const source = { kind: '3mf' as const, bytes };
</script>

<template>
  <div style="height: 70vh">
    <ModelViewer :source="source" @ready="(info) => console.log(info.objectCount, info.materials)" />
  </div>
</template>
```

`@ready` carries the honest material-colour tier: `info.materials` is `'known'` / `'approximated'`
when the file declared colours the render used, and `'unavailable'` when it declared none (a neutral
default, never faked). The kebab props (`:view`, `:background`, `:render-scope`, …), matching emits,
and the `useModelViewer` composable mirror the toolpath component. See
[`docs/manual/adapters.md`](../../docs/manual/adapters.md) "Two viewers: Preview and Prepare" for the
cross-adapter tour, and `tools/example-vue/model.html` for a runnable minimal page.

## Look, lens and plate (opt-in)

`<GcodePreview>` and `<ModelViewer>` both take `:theme` and `:camera-fov`; `<ModelViewer>` also takes
`:build-volume`. The Studio look is an opt-in preset: set nothing and the viewers render as before.

```vue
<script setup lang="ts">
import { GcodePreview } from '@chestnutlabs/gcode-preview-vue';
import { ModelViewer } from '@chestnutlabs/gcode-preview-vue/model';
import { studioTheme, STUDIO_CAMERA_FOV } from '@chestnutlabs/gcode-renderer-three';
</script>

<template>
  <GcodePreview :source="file" :theme="studioTheme('dark')" :camera-fov="STUDIO_CAMERA_FOV" :show-volume-cage="false" />
  <ModelViewer
    :source="model"
    :build-volume="{ x: 256, y: 256, z: 256 }"
    :theme="studioTheme('dark')"
    :show-volume-cage="false"
  />
</template>
```

`<ModelViewer>` takes `:show-volume-cage` too (default `true`; `false` drops only the wireframe and keeps the plate,
grid and shadow), and `controls.setBuildVolumeCage(visible)` changes it live.

`<ModelViewer>` also re-fits the model when it resizes, until the user moves the camera. `:auto-frame-on-resize="false"`
keeps the camera where it is. It is read once, when the viewer mounts; changing it afterwards does nothing.

`:camera-fov` takes 10-120 degrees (the default is 50) and throws `RangeError` outside it. The model viewer reports
`placement` (`known` / `inferred` / `approximated`, or `null` with no plate) and `placementOffset` on `@ready` and in its state.
Define the theme once (a `computed` or a constant) so it is not re-applied on every render. The 2D renderer ignores
`theme`; a lens, as a prop or a call, emits `renderer-unsupported` once. See the [Studio look and build plate guide](https://github.com/ChestnutLabs/gcode-preview/blob/dev/docs/manual/guide-looks-lens-plate.md).

### Pixel ratio

Both components take an opt-in `:pixel-ratio`: a number in (0, 4], or `'device'` for `min(devicePixelRatio, 2)`,
followed live. Anything else throws `RangeError`. Unset, the renderer keeps its own ratio. Ratio 2 shades four times the
fragments of ratio 1, so prefer `'device'` on pages with one viewer. Imperatively: `controls.setPixelRatio(ratio)`.

```vue
<GcodePreview :source="file" pixel-ratio="device" />
<ModelViewer :source="model" :pixel-ratio="1.5" />
```

An unsized `controls.capture()` is the resting drawing-buffer size when unset and the CSS size when set; with the
built-in renderer a ratio never changes the default capture size, so pass `width`/`height` for a crisper image. The 2D
renderer ignores it and emits `renderer-unsupported` once.

## Examples

`tools/example-vue` in the repository is a Vite app with two tiers, both driving this published
package (no raw renderer or parser imports):

- **`minimal.html`** — the smallest real integration: `<GcodePreview :source>` plus a fixture picker
  and a layer slider. One short component to copy when getting started.
- **`showcase.html`** — the full declarative surface: capability-gated color modes (a mode greys out
  with a plain-language reason when the file can't support it), declarative `:hidden-feature-roles`,
  camera, and `getRenderStats()`/`pickSegment()` diagnostics through the component ref's handle
  (`viewer.preview.controls`), whose `state` mirror is directly reactive in Vue.

Run it with `npm install --prefix tools/example-vue && npm run dev --prefix tools/example-vue`
(port 5203).

## Capability honesty

Everything the engine reports as `inferred`/`approximated`/`unavailable` stays that way at this
layer: feature coloring refuses rather than fabricates, live progress shows a band instead of a
fake-precise marker, and decimation and segments skipped for a non-finite coordinate are disclosed via
the `disclosure` emit (the text, then the same notices as `{ code, params }` records) — surface it.

## Support

`.gcode` (Marlin/Klipper/RepRap-flavor; PrusaSlicer, Orca/Bambu, Cura annotations),
`.gcode.3mf` (sliced-plate export; multi-plate via `parse-options.plate`), per-file build plates,
multi-tool/AMS color, object exclusion, arcs. See the repository's
`docs/compatibility/dialects-and-containers.md` for the evidence-dated matrix and
`docs/reference/progress-signal-contract.md` for the live-progress contract.
