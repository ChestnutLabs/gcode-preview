# Visual Feature Coverage Matrix

**Purpose.** A persistent, maintained inventory of every user-facing capability G-code Preview
ships, and how well each is *communicated* — demonstrated in the demo, shown in media, and
documented across the README, the GitHub Pages feature gallery, and the manual/package docs.

This file is a **release artifact**, not a one-time audit. The release process
([`docs/reference/release-process.md`](reference/release-process.md)) requires the Public Product +
Documentation + Visual Review to reconcile this matrix against what actually shipped, so no
capability silently loses coverage. See
[Maintaining this matrix](#maintaining-this-matrix-release-integration) at the bottom.

> **Scope.** "User-facing" = something a consumer of the packages can see, control, inspect,
> configure, or must understand to use the library. Internal architecture, build tooling, and test
> harnesses are out of scope except where they surface a consumer-visible behavior.

## Status vocabulary

| Status | Meaning |
|---|---|
| `covered` | Demonstrated and documented adequately; a current visual explains it where visual. |
| `needs screenshot` | Real capability, no image yet — a static shot would materially help. |
| `needs better coverage` | Has an image, but it under-explains the feature (see the §8 test below). |
| `needs comparison` | Best shown as before/after or A-vs-B, not a single frame. |
| `needs animation` | The interaction *is* the feature; a static frame can't carry it. |
| `needs demo exposure` | Not reachable/observable in the shipped showcase demo. |
| `not visually meaningful` | Genuinely non-visual; documented by code/table/prose instead. |
| `internal-only` | Not consumer-facing; here only to record the decision to exclude it. |

The **§8 test** (from [`USER_FACING_DOCS_STYLE.md`](USER_FACING_DOCS_STYLE.md)): *if a developer saw
this image with no caption, would they have a reasonable chance of noticing which feature it
demonstrates?* If not, the visual is `needs better coverage` no matter how pretty it is.

## Two visual classes

- **Showcase** — clean, immediately legible, carefully framed. Used in the README, the Pages
  homepage, and major landing sections.
- **Feature-proof** — intentionally shows controls, toggles, legends, values, selected states,
  diagnostics, warnings, confidence tiers, and before/after comparisons. Used in the Pages feature
  gallery, manual concept pages, and recipes. Completeness over beauty.

Both are captured on the shared **mid-grey documentation presentation**
(`tools/screenshots/`) — a neutral slicer/CAD-style viewport, not the demo's incidental dark UI.
Intentional exceptions (transparency, dark/light themes, custom backgrounds) are noted per-row.

---

## This pass (2026-08-27) — coverage delta

What moved to **covered** in the second public-product pass:

- All 14 existing images **regenerated on the mid-grey documentation presentation**; the harness is
  now manifest-driven (`shots.manifest.json`) with a shared `lib/presentation.mjs` look.
- **New media**: `parametric-bolt-circle`, `bed-circular`, `bed-polygon`, `render-tubes`,
  `render-lines` — each on the mid-grey look.
- **Parametric RS274NGC**, **non-rectangular beds**, **capture/export**, **render diagnostics**,
  **progressive/held reveal**, **parallel geometry pool**, **render scope / per-plate**: now in the
  **README**, the **feature gallery**, and (where visual) concept pages with real screenshots.
- **Demo now exposes**: `capture()` (Capture PNG), `getRenderStats()` (diagnostics panel),
  `progressivePreview` selector, **By speed** + **By object** color modes, the parametric fixture,
  and nav links to the model / model-viewer / 2D / CNC-validation / headless-still pages.

**Animations wired up** (WebM, via the harness `encodeWebm` → `image2pipe`/mjpeg → VP8; embedded as
`<video autoplay loop muted playsinline>`): `scrub-sweep.webm` (segment scrub drawing the toolpath)
and `layer-buildup.webm` (layer-range sweep — the progressive reveal), in the feature gallery and the
workers concept page.

**Remainder cleared** (new MIT fixture `skirt-brim-model.gcode` = a model wrapped by skirt + brim):

- `object-aware framing` — **captured**: `frame-all` vs `frame-object` comparison (skirt included vs
  the part framed alone). In the gallery.
- `setFeatureRoleVisible` (hide brim/skirt) — **captured**: `frame-all` vs `adhesion-hidden` before/
  after (skirt ring present vs gone). In the gallery.
- `getRenderStats` diagnostics in-context — **captured**: `app-diagnostics` (the Feature Lab Diagnostics tab
  reading capabilities/backend/GPU/geometry/counts/timings beside the render). In the gallery.
- Parse notes in-context — **captured**: the same `app-diagnostics` shot shows the parse warnings of a
  `parse-complete` event grouped by code with a count and the first message. In the gallery.

Genuinely deferred, each with a recorded reason (valid dispositions, not silent omissions):

- **Transparent-background capture** — `capture({background:'transparent'})` returns correct alpha on
  real hardware (AnyBridge validated on an RTX 4070), but **headless SwiftShader flattens the
  render-target readback to opaque**, so a truthful composite can't be produced in the CI/dev
  environment. The harness recipe (`transparent-checker`) is retained for a GPU-backed run.
- **Interaction-aware quality** — the feature *is* the motion (detail drops while orbiting, restores
  on settle); a still can't carry it and a synthetic clip would misrepresent it. Documented in prose.
- **True load-time progressive/`hold` reveal** — the `layer-buildup` clip stands in; an authentic
  load capture is timing-sensitive under headless SwiftShader.
- **Time scrub** animation — visually near-identical to `scrub-sweep`; redundant.
- **Fresh vs stale progress**, **render scope** (plate/object subset), per-mode **color legends** —
  feasible, lower-priority polish; left for a future review round.

These are tracked here so the next release's Public Product + Documentation + Visual Review picks
them up rather than rediscovering them.

## This pass (2026-08-29, DD-031) — consumer UX & framework parity

The consumer-experience pass reworked the *demonstration surfaces* (it added no new engine
capabilities, so the per-capability rows below are unchanged):

- The demo is rebuilt as the **Feature Lab** on the published `gcode-preview-core` controller —
  viewport-first, intent-grouped controls, and **capability-aware** UI (a color mode greys out with
  a plain-language reason when the file can't support it; the CNC tab appears only when a tool-power
  channel exists; capability confidence is shown as tiered badges).
- Every adapter now ships a **two-tier example** (`tools/example-{react,vue,svelte,webcomponent}`):
  a genuinely minimal getting-started page and a full **showcase** that mirrors the Feature Lab's
  capability-aware UX in that framework's idiom, on the shared demo-kit. This is what makes "find the
  interactive version of everything in the docs" true per-framework, not just in the demo.
- Review screenshots of the Feature Lab and the four showcases were captured this pass (dark app UI).
  These are **not yet canonical `docs/media` assets**: the manifest harness produces the mid-grey
  capability presentation, not app chrome. Deferred: teach the harness to emit app-UI shots (or add a
  dark-app class) so these become tracked media — carried to the next Visual Review.
- `getRenderStats` diagnostics and `pickSegment` picking are now reachable through the **public
  adapter surface** in all four showcases (previously controls/raw-only) — the dark-capability
  closure that section 1's `pickSegment` row and section 4's diagnostics row depend on.
- **Source-model viewing became a first-class declarative half of the SDK**: a `<ModelViewer>` adapter
  on each framework's `/model` subpath (over the new `createModelPreviewController`), a Preview/Prepare
  toggle in the Feature Lab and all four showcases, and a minimal model page per framework. This moves
  the interactive model viewer (§6) from "needs demo exposure" to demonstrated everywhere consumers
  look. App-UI screenshots of Prepare mode were captured for review but, like the toolpath showcase
  shots, are not yet canonical `docs/media` (same harness gap).

## This pass (2026-08-30, v0.20.0 docs/demo parity) — RESOLVES the app-UI + demo gaps above

The two deferrals from the previous pass (app-UI media not canonical; interactive demos not published)
are now closed:

- **App-UI screenshots are now canonical + reproducible.** A new manifest-driven harness
  (`tools/screenshots/capture-app.mjs` + `app-shots.manifest.json`, run via `npm run docs:shots:app`)
  captures the actual Feature Lab application surface — studio-dark chrome — by compositing the real
  render into the DOM. Committed shots: `app-control-panel` (the lead controls shot, replaces the old
  mid-grey `app-control-panel`), `app-appearance` (color modes), `app-diagnostics` (capabilities +
  `getRenderStats`, replaces the stale pre-Feature-Lab `diagnostics-panel`), `app-prepare` (Prepare /
  source model). These are the *application* look (dark), deliberately distinct from the mid-grey
  capability renders — both are now first-class classes in the media set.
- **Live interactive demos are published to GitHub Pages** (`tools/docs/build-demos.mjs`, `npm run
  docs:demos`, wired into `docs-pages.yml`): the Feature Lab and all four framework showcases + minimal
  examples under `/demos/*`, on the published SDK, with a product-facing landing at `/demos/`. The
  README, Pages homepage, and feature gallery now lead with "Try the live demo" and the interactive
  application surface, not only renders.
- **README/Pages refreshed against v0.20.0:** the README hero is now the Feature Lab UI; a Prepare +
  Preview pairing and a controls/capabilities pairing appear early; the homepage hero + a demos
  banner + a Prepare/Preview card were added; the gallery gained a "Try it live" section and swapped
  the stale `diagnostics-panel` for `app-diagnostics`.
- **Studio look, lens and plate (DD-032).** New app-UI shots: `app-studio-light`, `app-lens-compare` (two real
  Feature Lab renders side by side, plus labels) and `app-prepare-plate`; the four existing app shots were
  regenerated because the Feature Lab now starts on Studio dark. The mid-grey capability renders are
  deliberately **not** re-skinned: Studio is an opt-in preset and the SDK default look is unchanged, so those
  images still represent what a consumer gets without a theme. Every page that shows a Studio image says it is opt-in.
  The model viewer's cage toggle (#490) is now in the Feature Lab, so the Prepare shots follow the Cage setting
  (off under Studio).
- **Studio recapture and Pixel ratio.** All seven app-UI shots were recaptured after the Studio preset retune (major
  and outline contrast), and they now show the Feature Lab's Pixel ratio selector. Pixel ratio has no image of its
  own by design (see its row). The gap recorded here earlier is closed (#504): `capture.mjs` (the mid-grey capability
  renders) now drives the Feature Lab through the published controller (`window.viewer.preview.controls`,
  `getState()` and events, no renderer reach-ins), and every capability image was regenerated from the current
  build. It sets the SDK default look (50° lens, cage on) so they still represent a consumer without a theme.
  The superseded `app-control-panel` and `diagnostics-panel` entries left the capability manifest: the app-UI
  shots of those names belong to `capture-app.mjs`.
- **studio@2 (v0.25.0).** `studioTheme(mode)` now returns look version 2 (a darker 2 mm plate, grid and outline
  retuned). All eight app-UI shots were recaptured on it. `studioTheme(mode, { version: 1 })` keeps the old look; it
  has no image of its own, because the old shots showed it until this release and it is a pin, not a new feature.
- **v0.25.0 review.** New rows for disclosure records, the inline geometry worker, pen-plotter pen state, the
  file-wide program budget, `detectPreviewKind`, `renderStill` `encode`, in-thread parsing and the error-code contract.
  Only pen state had a picture worth adding; it is now covered (`pen-plotter-strokes`, see its row). The others are
  data contracts or build paths.
- **v0.26.0 review.** New rows for plate switching and labels, file filament colours and the model `setSource`
  outcome / `autoFrameOnResize` / null props. Plate labels are text the app draws, the colour rule keeps valid colours
  unchanged, and the rest are call results and flags, so no existing image misrepresents the product and no new shot is
  needed. A toolpath plate picker in the Feature Lab (with a shot) is the only picture worth adding (follow-up).
- **Reproducibility / release gate:** `docs:shots` (capability renders) and `docs:shots:app` (app-UI)
  regenerate the media; the RELEASE_REVIEW Visual disposition now explicitly covers app-UI + live-demo
  parity so a future cut can't advertise a stale UI (see the release template).

## 1. Toolpath inspection

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Layer-range clipping | ✅ | ✅ | `layer-clip-benchy` | ✅ | gallery | recipes | needs better coverage — show the range control + resulting cut |
| Segment scrub | ✅ | ✅ | `scrub-sweep.webm` | — | gallery | recipes | covered — scrub-sweep animation in the gallery |
| Time scrub + print-time estimate (slicer vs kinematic provenance) | ✅ | ✅ | — | mention | gallery | concept-progress-motion | needs animation + needs better coverage (provenance label) |
| Travel-move toggle | ✅ | ✅ | (in others) | ✅ | gallery | recipes | covered |
| Wipe-move toggle | ✅ | ✅ | — | mention | gallery | — | needs screenshot |
| Retraction / de-retraction markers | ✅ | ✅ | `retraction-markers` | ✅ | gallery | — | covered |
| Seam moves | ✅ | partial | — | mention | gallery | — | needs screenshot |
| Source-line ↔ segment mapping ("debugger": `pickSegment` + `segmentAtSourceLine`) | ✅ | ❌ | — | ❌ | gallery | recipes | needs demo exposure + needs screenshot |
| Show/hide a feature role (`setFeatureRoleVisible` — e.g. hide brim/skirt) | ✅ | ✅ (toggle) | `adhesion-hidden` | ❌ | gallery | — | covered — before/after with the skirt-brim fixture in the gallery |

## 2. Coloring & analysis modes

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Color by feature role | ✅ | ✅ | `viewer-benchy-tubes` (hero) | ✅ | gallery | concept-ir-capabilities | needs better coverage — add a legend |
| Color by speed / feedrate | ✅ | driven | `color-speed-calicat` | ✅ | gallery | — | needs better coverage — add ramp legend |
| Color by layer height | ✅ | ✅ | `color-layerheight` | ✅ | gallery | — | covered |
| Color by object | ✅ | driven | — | ❌ | gallery | — | needs screenshot |
| Color by tool | ✅ | ✅ | — | mention | gallery | — | needs screenshot |
| Color by M600 color change | ✅ | ✅ | — | mention | gallery | — | needs screenshot |
| Color by filament (file's own colours) | ✅ | driven | — | ❌ | gallery | concept-dialects-containers | needs screenshot |
| Color by tool power (laser/spindle) | ✅ | validate page | — | mention | gallery (CNC) | — | needs demo exposure + needs screenshot |
| Color by cut-vs-rapid (move kind) | ✅ | validate page | `cnc-cut-vs-rapid` | ✅ | gallery (CNC) | — | needs better coverage — legend + context |

## 3. Live job progress

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Known (byte-exact) position | ✅ | ✅ | `progress-known` | ✅ | gallery | concept-progress-motion | covered |
| Approximated position (uncertainty band) | ✅ | ✅ | `progress-approximated` | ✅ | gallery | concept-progress-motion | covered (pair reads as comparison) |
| Stale-signal greying | ✅ | ✅ | — | mention | gallery | concept-progress-motion | needs comparison (fresh vs stale) |
| File-identity mismatch detection | ✅ | ✅ | — | ❌ | — | reference/progress-* | not visually meaningful (prose + code) |
| User-scrub-wins over telemetry | ✅ | ✅ | — | mention | gallery | reference/progress-consumer-notes | needs animation |
| Adapter `mapped-progress` / `render-stats` events, `progressStaleAfterMs` stale tick (#614) | ✅ | — | — | ✅ | — | manual/adapters, reference/progress-consumer-notes | not visually meaningful (events and a timer option; the visible effect is the existing stale greying) |

## 4. Rendering & quality

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Tube geometry | ✅ | ✅ | hero | ✅ | gallery | concept-workers | covered |
| Line geometry | ✅ | ✅ | `render-lines` | mention | gallery | concept-workers | covered (tubes-vs-lines pair in gallery + concept) |
| Canvas 2D fallback (no WebGL/Three) | ✅ | 2d page | `canvas-2d-fallback` | ✅ | gallery | concept-workers | covered |
| Quality modes (full/adaptive/fast) | ✅ | partial | — | mention | gallery | concept-workers | needs demo exposure |
| Progressive preview (`auto`/`lines`) | ✅ | ✅ (selector) | `layer-buildup.webm` | ✅ | gallery | concept-workers | demo + docs + build-up animation; true load-time capture still pending |
| Held / single clean reveal (`hold`) | ✅ | ✅ (selector) | `layer-buildup.webm` | ✅ | gallery | concept-workers | demo + docs + build-up animation (stand-in); true load-time capture pending |
| Renderer build stages (`stage` event) | ✅ | ❌ | — | ✅ (prose) | gallery | concept-workers | needs animation |
| Interaction-aware quality | ✅ | ❌ | — | ✅ (prose) | gallery | concept-workers | needs animation |
| Disclosed decimation / degradation | ✅ | ✅ (disclosure) | — | ✅ (prose) | gallery | concept-workers | needs screenshot (disclosure text) |
| Disclosure records (`{ code, params }`: `state.disclosures`, adapter disclosure callbacks, `getRenderStats().disclosureRecords`, #611) | ✅ | ❌ | — | — | — | adapters | not visually meaningful: the same disclosure as the row above, as data for an app's own UI |
| 2D unsupported-setting notice (`renderer-unsupported` event, #520) | ✅ | ❌ (Feature Lab is 3D-only) | — | — | — | adapters | not visually meaningful: an event with a text message, no 3D view to show; documented in the adapters events table |
| Render diagnostics (`getRenderStats`) | ✅ | ✅ (panel) | `app-diagnostics` | ✅ | gallery | concept-workers | covered — current Feature Lab Diagnostics tab (capability badges + stats) in the gallery |
| Parse notes (parser + dialect warnings, grouped by code) | ✅ | ✅ (Diagnostics tab) | `app-diagnostics` | ✅ | gallery | concept-ir-capabilities | covered — Feature Lab Diagnostics tab lists each warning code with a count and its first message; `unsupported-command` gets a generic label with the first message as an example |
| Geometry worker pool (parallel tubes) | ✅ | ❌ | — | mention | gallery | concept-workers | not visually meaningful (diagnostics panel proxies it) |
| Inline geometry worker (`gcode-renderer-three/inline-worker`, any bundler, #625; `renderStill` / `ToolpathRenderer` only this release) | ✅ | ❌ | — | — | — | concept-workers | not visually meaningful: draws the same tubes; Diagnostics shows pool vs serial build |
| WebGL context-loss recovery | ✅ | ❌ | — | mention | — | — | not visually meaningful |

## 5. Cameras & presentation

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Camera presets (7 views) | ✅ | ✅ | `camera-top/front/iso` | ✅ | gallery | — | covered (labeled sequence) |
| Perspective vs orthographic | ✅ | ✅ | (in camera trio) | ✅ | gallery | — | covered |
| Saved/restored camera state | ✅ | ✅ | — | mention | — | recipes | not visually meaningful |
| Object-aware framing (`frameContent`) | ✅ | ✅ | `frame-all`/`frame-object` | ✅ (prose) | gallery | concept-ir-capabilities | covered — whole-job vs model-aware comparison in the gallery |
| Build-volume cage toggle (toolpath and model viewer) | ✅ | Feature Lab Cage toggle (both viewers) | `app-control-panel`, `app-prepare` (Studio, cage off) | mention | gallery | guide-looks-lens-plate + adapters + 4 READMEs | covered (the cage-on look is the SDK default, shown in the mid-grey capability renders) |
| Capture / export → Blob | ✅ | ✅ | — | ✅ | gallery | recipes | covered (demo Capture PNG + README + gallery); in-context screenshot pending |
| Transparent / independent-background capture | ✅ | ✅ (via capture) | — | ✅ | gallery | recipes | demo + README covered; checkerboard screenshot pending |

## 6. Source-model rendering (STL / 3MF)

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Toolpath vs source-model (two renderers) | ✅ | model page | `model-render-stl-3mf` | ✅ | gallery | — | covered |
| STL presentation still | ✅ | model page | (in pair) | ✅ | gallery | model-renderer README | covered |
| 3MF material/color presentation | ✅ | model page | (in pair) | ✅ | gallery | model-renderer README | covered |
| Interactive model viewer (`createModelViewer`) | ✅ | model-viewer page + Feature Lab (Prepare) | — | ✅ (prose) | gallery | model-renderer README | covered (interactive) — Feature Lab + all 4 showcases have a Prepare mode; animation still nice-to-have |
| Model-viewer framework adapters (`<ModelViewer>` / `/model`) | ✅ | Feature Lab + 4 showcases (Prepare) + model.html minimals + **live demos on Pages** | `app-prepare` | ✅ (table + README pairing) | homepage + gallery | adapters + 4 READMEs | covered — app-UI shot + running demos |
| Multi-object files | ✅ | model page | — | mention | gallery | — | needs screenshot |
| Multi-plate files + per-plate render | ✅ | Feature Lab Prepare plate selector (synthetic two-plate 3MF) | `app-prepare-plate` | ❌ | gallery | recipes | covered (single selected plate); a side-by-side comparison is still nice-to-have |
| Toolpath plate switching and labels (`controls.selectPlate(n)`, `plate` prop, plate `number` / `displayName`, #644 #658 #663) | ✅ | ❌ (the demos list `plates.list.length`, no picker) | — | ✅ (prose + label snippet) | — | adapters | not visually meaningful: a controls call and two label strings; the picker is the app's own UI, so there is no SDK widget to show. A Feature Lab plate picker for the toolpath side would earn a shot (follow-up) |
| File filament colours (`#rrggbb` or `undefined`, `normalizeFileColor`, #664) | ✅ | ❌ | — | ✅ | — | toolpath-core + gcode-dialects READMEs | not visually meaningful: a data rule on `metadata.filaments[].color`; the `filament` colour mode shows the same colours as before for valid input |
| Model `setSource` outcome (`ModelLoadOutcome`, #645), `autoFrameOnResize` prop (#657), model `null` props (#638, #642) | ✅ | ❌ (Feature Lab calls `setSource` without reading the result) | — | ✅ | — | adapters | not visually meaningful: a promise result, a mount-time flag and null handling; no shot shows them |
| Render scope / object subsets (`RenderScope`) | ✅ | Feature Lab plate selector (`{ plateId }` only) | `app-prepare-plate` | ❌ | gallery | recipes ("Show one plate of a multi-plate 3MF") | covered for `{ plateId }`; `{ objectIds }` / `{ instanceFilter }` have no demo (non-visual selectors) |
| Instance-aware rendering ("N copies") | ✅ | ❌ | — | ❌ | — | — | needs screenshot (badge) |

## 7. Machine / build geometry

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Rectangular bed | ✅ | ✅ | (in many) | mention | gallery | — | covered |
| Circular / delta bed | ✅ | harness | `bed-circular` | ✅ | gallery | concept-dialects-containers | covered (media + README + gallery); interactive bed selector still pending |
| Polygonal bed | ✅ | harness | `bed-polygon` | ✅ | gallery | concept-dialects-containers | covered (media + README + gallery); interactive bed selector still pending |
| Excluded-region outlines | ✅ | ✅ | — | ❌ | — | — | needs screenshot |
| Bed surface / texture themes | ✅ | ✅ | `app-studio-light`, `app-control-panel` | ✅ | gallery | guide-looks-lens-plate | covered (via the Studio look, which uses the solid bed surface) |
| Studio look preset (`studioTheme`, opt-in, versioned: studio@2 default, `{ version: 1 }` pin; gradient backdrop, plate, outline, contact shadow) | ✅ | Feature Lab Look selector (starts on Studio dark) + 4 showcases | `app-control-panel` (dark), `app-studio-light` | ✅ (README caption states opt-in) | homepage card + gallery | guide-looks-lens-plate + adapters + 4 READMEs + renderer-three README | covered — every page showing it says it is an opt-in preset and the default look is unchanged |
| Camera lens (`cameraFov`, 10-120°) | ✅ | Feature Lab Lens slider + 4 showcases | `app-lens-compare` (50° vs 32°) | ✅ | gallery | guide-looks-lens-plate + adapters | covered |
| Pixel ratio (`pixelRatio`, number in (0, 4] or `'device'`) | ✅ | Feature Lab Pixel ratio selector (both viewers) | — (no shot: HiDPI sharpness depends on the capturing display and does not survive a downscaled PNG; the screenshot harness runs at ratio 1) | ✅ | — | guide-looks-lens-plate ("Sharpness on high-DPI screens") + adapters + 4 READMEs + renderer-three README | covered in prose and demo; no image by design |
| Model-viewer build plate + honest `placement` (`known`/`inferred`/`approximated`/`null`) | ✅ | Feature Lab Prepare (plate toggle, placement line) + showcases (placement line) | `app-prepare`, `app-prepare-plate` | ✅ | gallery | guide-looks-lens-plate | covered — the multi-plate demo file is synthetic and labelled so; only the `inferred` and `known` paths are shown for it, `approximated` for the STL/3MF fixtures |

## 8. CNC / laser / plotter

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Cut vs rapid classification | ✅ | validate page | `cnc-cut-vs-rapid` | ✅ | gallery (CNC) | motion-coverage | needs better coverage (legend/context) |
| Tool power channel (laser/RPM) | ✅ | validate page | — | mention | gallery (CNC) | — | needs demo exposure + needs screenshot |
| Canned drilling cycles (G81/82/83) | ✅ | ❌ | — | mention | gallery (CNC) | motion-coverage | needs screenshot |
| Arc / canned-cycle drawing warnings (`arc-radius-too-small`, `canned-cycle-plane`, …, #553) | ✅ | validate page (All parser warnings), Feature Lab Diagnostics (Parse notes) | `app-diagnostics` (as notes) | — | — | motion-coverage | not visually meaningful: warning text in `ir.header.warnings`; the drawn approximation looks like an ordinary arc or cycle |
| `( … )` comments ignored on plain lines (#544) | ✅ | ❌ | — | — | — | motion-coverage | not visually meaningful: a parse correctness fix (no stray move), nothing new to show |
| Cut moves frame the work (CNC/laser/plotter `bounds`, #575; travel-only framing, see-through plate and no contact shadow for files with no printing moves, #580/#587) | ✅ | Feature Lab (Easel CNC sample) | `app-cnc-cut-framing` | — | — | concept-dialects-containers + guide-looks-lens-plate | covered — the shot shows the camera centred on the work and the plate see-through, with Travel moves off and Cut moves on (#597). The doc-theme CNC renders (`cnc-cut-vs-rapid`, `parametric-bolt-circle`) set their own camera and use no plate; `cnc-cut-vs-rapid` re-rendered byte-identical and `parametric-bolt-circle` was regenerated (the plunge strokes at the hole ends are now cut-coloured, #597) |
| Canned-cycle preliminary Z-up move (#569) | ✅ | ❌ | — | — | — | concept-dialects-containers | not visually meaningful: one short vertical travel segment at a hole's start, no new control or panel |
| Pen-plotter pen state (`parseOptions.pen`: `M280` servo angle or Z height, #619) | ✅ | ✅ (Feature Lab: "Pen plotter (Z-lift pen)" / "(servo pen)", loaded with the option set) | `pen-plotter-strokes` | — | gallery (CNC) | concept-ir-capabilities (incl. `downAtOrBelow` in mm under `G20`) | covered (media + Feature Lab samples + manual + gallery); no README mention by design (opt-in, experimental) |
| File-wide program budget (`maxProgramIterations` shared by canned-cycle `L` repeats and O-word loops, #628) | ✅ | ❌ | — | mention | — | concept-parametric-programs | not visually meaningful: a parse bound, reported as a `canned-cycle-repeat-limit` warning |
| Validation tiers (validated vs experimental) | ✅ | validate page | — | ✅ (prose) | gallery (CNC) | compatibility | not visually meaningful (prose/table) |
| Parametric RS274NGC programs (params/expr/O-word/subs) | ✅ | ✅ (fixture) | `parametric-bolt-circle` | ✅ | gallery (CNC) | concept-parametric-programs | covered — demo fixture + media + README + gallery (program paired with geometry) |

## 9. Formats, dialects & classification

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| `.gcode` plain | ✅ | ✅ | (all) | ✅ | — | concept-dialects-containers | covered (table) |
| `.gcode.3mf` container + multi-plate | ✅ | ✅ | — | ✅ | gallery | concept-dialects-containers | needs screenshot |
| `.bgcode` (Prusa binary) | ✅ | ❌ | — | ✅ | — | concept-dialects-containers | not visually meaningful (table) |
| Viewer routing (`detectPreviewKind`: toolpath vs model, sliced vs source 3MF, #622) | ✅ | ❌ | — | — | — | concept-dialects-containers | not visually meaningful: returns which viewer a file belongs in |
| Slicer/controller recognition | ✅ | ✅ | — | ✅ | — | compatibility | not visually meaningful (table) |
| Object / feature classification (model vs housekeeping) | ✅ | ❌ | — | mention | gallery | concept-ir-capabilities | needs demo exposure + needs comparison |
| Slice metadata panel (filament, usage, estimate, thumbnails) | ✅ | ✅ | — | mention | gallery | concept-dialects-containers | needs screenshot |
| Capability / confidence model | ✅ | ✅ | — | ✅ (table) | gallery | concept-ir-capabilities | needs screenshot (honest-fallback UI) |

## 10. Framework integration & headless

| Capability | User-facing | Demo | Media | README | Pages gallery | Manual/pkg | Status |
|---|:---:|:---:|:---:|:---:|:---:|:---:|---|
| Vue / React / Svelte / Web Component adapters | ✅ | two-tier examples + Feature Lab + **live demos on Pages** | `app-control-panel` | ✅ (table) | homepage + gallery | adapters | covered — each adapter has a minimal + showcase example, all runnable on the Pages demos site |
| Capability-aware consumer UX (gated modes + reasons, confidence tiers, contextual controls) | ✅ | Feature Lab + 4 showcases | `app-appearance`, `app-diagnostics` | ✅ | gallery + README | adapters | covered — app-UI shots show gated modes + capability badges (captured by capture-app.mjs) |
| Headless toolpath still (`renderStill`) | ✅ | still page | — | ✅ | gallery | reference/still-render | needs screenshot (server-thumbnail context) |
| `renderStill` image bytes (`encode`: PNG / WebP, #629) | ✅ | ❌ | — | — | — | reference/still-render | not visually meaningful: the same still, returned as encoded bytes |
| Headless model still (`renderModelStill`) | ✅ | model page | `model-render-stl-3mf` | ✅ | gallery | model-renderer README | covered |
| Off-thread parsing / cancellation / limits | ✅ | ✅ | — | ✅ (prose) | — | concept-workers | not visually meaningful |
| In-thread parsing (`gcode-parser/in-thread`, #621) | ✅ | ❌ | — | — | — | concept-workers, gcode-parser README | not visually meaningful: same parse result, no worker |
| Stable error codes + `classifyError()` (#611) | ✅ | ❌ | — | — | — | adapters | not visually meaningful: an error contract an app maps to its own messages |

---

## Media asset inventory

Canonical assets live in [`docs/media/`](media/) and are produced by
[`tools/screenshots/`](../tools/screenshots/README.md) from real renders of the tracked MIT corpus —
nothing mocked or hand-edited. Every asset is enumerated in the shot manifest
(`tools/screenshots/shots.manifest.json`) with its source file, parameters, output class, caption,
and alt text. Regenerate with `node tools/screenshots/capture.mjs` (all) or by shot name (subset).

Assets are consumed by **both** the README and the Pages build (copied to `docs-site/media/` at build
time), so there is one canonical source per image — no duplicate files.

---

## Maintaining this matrix (release integration)

This matrix is kept honest by the release contract, not by memory:

1. **Every release** runs the Public Product + Documentation + Visual Review
   ([release process](reference/release-process.md)). It compares the release candidate against the
   previous published tag, generates the changed-capability inventory, and for each new or
   materially changed user-facing capability decides a disposition here.
2. The generated `RELEASE_REVIEW.md` (seeded by `npm run version`) lists the changed packages and
   requires each to be reconciled — Product / Docs / Visual — before promotion.
   `npm run docs:release-check` **blocks the `dev` → `main` promotion** until the review is resolved
   for the exact version being cut.
3. A row may legitimately settle on `not visually meaningful` or "no new image necessary" — but that
   is a **recorded decision**, never a silent omission. "We didn't check" is not an acceptable state.

The default rule is stronger than "keep docs current": **every user-facing feature is visually
documented somewhere** unless this matrix explicitly records why it isn't.
