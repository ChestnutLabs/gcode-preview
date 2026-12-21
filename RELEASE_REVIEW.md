<!--
  RELEASE_REVIEW.md — Public Product + Docs + Visual review for the version being cut.
  Auto-seeded by tools/release/stamp-release-docs.mjs (inside `npm run version`), then
  RESOLVED by hand before promotion. The release gate (`npm run docs:release-check`) blocks
  the dev -> main promotion until this file:
    * declares the version being cut on the "Review version:" line;
    * carries NO `Status: pending` row — every changed package must be one of
      reviewed / no-change-needed / not-applicable;
    * marks all three global dispositions "resolved":
      "Product review: resolved", "Docs review: resolved", "Visual review: resolved".
  Keep the greppable tokens ("Review version:", "Status:", "<X> review:") intact — the gate
  parses them literally. Delete rows only for packages that did not change.
-->

# Release review — v0.26.0

**Review version:** v0.26.0
**Changed-capability inventory diffed against:** `v0.25.0`

This artifact records the per-release **Public Product + Documentation + Visual** reconciliation:
before the `dev` -> `main` promotion, compare the changed capabilities below against the README,
the Pages homepage, the feature gallery, the manual, the demo and examples, the screenshots, and
the coverage matrix ([`docs/VISUAL_FEATURE_COVERAGE.md`](docs/VISUAL_FEATURE_COVERAGE.md)); then set
each disposition. Guidance: CLAUDE.md "Public-docs completion check" and
[`docs/reference/release-process.md`](docs/reference/release-process.md).

## Changed packages (`src/` since the previous release)

| Package | Changed src files | Changelog summary | Disposition |
|---|--:|---|---|
| `@chestnutlabs/gcode-containers` | 8 | Filament colours read from a file are now always lowercase `#rrggbb` or `undefined`, and `@chestnutlabs/toolpath-core` | Status: reviewed — #663 plate `number`/`displayName` + budget-safe config read (adapters.md "Labelling a plate"), #664 colour rule; both documented, no image affected |
| `@chestnutlabs/gcode-dialects` | 3 | Filament colours read from a file are now always lowercase `#rrggbb` or `undefined`, and `@chestnutlabs/toolpath-core` | Status: reviewed — #664 filament colours normalised in the dialect adapters (dialects README states the rule); valid colours render as before, so no shot changes |
| `@chestnutlabs/gcode-model-renderer` | 20 | **Breaking (pre-1.0): `await setSource` now resolves an outcome; check `.ok`.** The model viewer's `controls.setSource` (and the React/Vue/S | Status: reviewed — #645 BREAKING `setSource` outcome (adapters.md section + README migration line; flagged in the changelog and docs/README current state), #638/#642 null props, #657 `autoFrameOnResize` (README + adapters table), #635 loading fix; demo/examples do not read the result, so nothing breaks |
| `@chestnutlabs/gcode-parser` | 13 | Each plate in a `.gcode.3mf` now carries the slicer's plate number and, when the user named it, its name. `PlateEntry` (containers), `PlateS | Status: reviewed — #663 plate names, #655 `Blob` input, #658 plate-option rule (`E_PARSE_OPTION`), #640 warning `params`, #631 session release, #633 `PenOptions` export, #651 doc line; all in adapters.md / parser README |
| `@chestnutlabs/gcode-preview-core` | 15 | The preview components now report the render diagnostics and the mapped live-progress position as events, and can run the progress stale tic | Status: reviewed — #639 `render-stats` / `mapped-progress` + stale tick, #644/#658 `selectPlate` and plate rule, #655 `ParseInput`, #662 no consumer queue (adapters.md, progress-consumer-notes); portable suite carries the cases |
| `@chestnutlabs/gcode-preview-element` | 12 | The preview components now report the render diagnostics and the mapped live-progress position as events, and can run the progress stale tic | Status: reviewed — #639 events + property-only options, #655 `Blob` source, #658 `plate` property throws, #657 `auto-frame-on-resize`, #645 `setSource` outcome (element README + adapters.md) |
| `@chestnutlabs/gcode-preview-react` | 14 | The preview components now report the render diagnostics and the mapped live-progress position as events, and can run the progress stale tic | Status: reviewed — #639 `onRenderStats` / `onMappedProgress` + stale props, #655 `ParseInput`, #657 `autoFrameOnResize`, #645 outcome (React README + adapters.md) |
| `@chestnutlabs/gcode-preview-svelte` | 11 | The preview components now report the render diagnostics and the mapped live-progress position as events, and can run the progress stale tic | Status: reviewed — #639 `renderstats` / `mappedprogress`, #655 `ParseInput`, #657 `autoFrameOnResize`, #635 loading fix, #645 outcome (Svelte README + adapters.md; svelte-compat covers wiring) |
| `@chestnutlabs/gcode-preview-vue` | 15 | The preview components now report the render diagnostics and the mapped live-progress position as events, and can run the progress stale tic | Status: reviewed — #639 `@render-stats` / `@mapped-progress` + `GcodePreviewExposed` type, #655 `ParseInput`, #657 `:auto-frame-on-resize`, #635 loading fix, #645 outcome (Vue README + adapters.md) |
| `@chestnutlabs/gcode-renderer-three` | 6 | The `getRenderStats()` snapshot (and the `renderStats` event) is now deep-frozen. | Status: reviewed — #641 `createGeometryWorker` on the interactive viewer (README + concept-workers + adapters.md rendererOptions row), #630/#659 frozen / readonly `RenderStats` (no UI effect) |
| `@chestnutlabs/toolpath-core` | 9 | Filament colours read from a file are now always lowercase `#rrggbb` or `undefined`, and `@chestnutlabs/toolpath-core` | Status: reviewed — #664 `normalizeFileColor` (README lists `file-color.ts`), #663 `PlateSummary.number`/`displayName`, #640 `WARNING_PARAM_KEYS`, #639 event/option types |

Set each **Disposition** to one of `Status: reviewed` / `Status: no-change-needed` /
`Status: not-applicable` (never `Status: pending`).

## Global dispositions

- **Product review:** resolved — README / Pages homepage / feature gallery still describe the product accurately for this release.
- **Docs review:** resolved — manual, package READMEs, examples, and quick-start match the shipped API.
- **Visual review:** resolved — every changed user-facing capability is visually documented, or the coverage matrix records why not. **UI parity:** if the app/controls/adapters changed, the app-UI screenshots (`docs/media/app-*.png`, regenerate with `npm run docs:shots:app`) and the capability renders (`npm run docs:shots`) show the CURRENT UI — the README must not lead with a screenshot from an older layout — and the live demos (`npm run docs:demos` → Pages `/demos/`) build and run on the published SDK.

_Resolve each marker above by replacing `pending` with `resolved` once reconciled._

## Reconciliation notes (v0.26.0)

- **Breaking change, flagged for consumers:** #645 (`await setSource` on the model viewer resolves a `ModelLoadOutcome`,
  never rejects). It is bold-flagged at the top of the model-renderer changelog, has its own section and a migration line in
  `docs/manual/adapters.md` and the model-renderer README, and leads the `docs/README` current state and release-history line.
  The demo and the framework examples never read the old resolved value or rely on the rejection (the Feature Lab calls it
  fire-and-forget), so no shipped example needs a change. Two further behaviour changes carry migration text: #658 (a bad
  `parse(..., { plate })` now ends `E_PARSE_OPTION`; the `<gcode-preview>` `plate` property throws) and #664 (file filament
  colours are `#rrggbb` or `undefined`).
- **Product:** the root README multi-plate paragraph gained `selectPlate` and the plate `number` / `displayName` labels. The
  Pages homepage and gallery make no claim this release contradicts (no screenshot shows a plate list or a file colour string).
- **Docs:** `docs/README` current state + history folded from the notes draft (deleted). The manual, the six adapter READMEs
  and the toolpath-core / dialects READMEs already describe each changed surface (checked by grep for the new names).
- **Visual:** no existing image misrepresents the product. Coverage-matrix rows added for plate switching and labels, file
  filament colours, and the model `setSource` outcome / `autoFrameOnResize` / null props, each with the reason it has no shot.
  A Feature Lab plate picker for the toolpath side is the one picture worth adding (follow-up). No screenshots regenerated.
- **Parity (DD-031):** `selectPlate` / `plate` / plate labels — core controls + state, all four toolpath adapters, portable suite
  (#644/#658, `plate` property rule on the element). File colours, `Blob` input, `ParseInput` — core + all four adapters via
  `source`. `render-stats` / `mapped-progress` + `progressStaleAfterMs` — all four adapters (React/Vue/Svelte/Element events),
  portable suite. `createGeometryWorker` — now reachable on the interactive viewer through `rendererOptions` on every adapter
  (closes the v0.25.0 inline-worker gap). Model side: `setSource` outcome on all four `/model` adapters and the controller,
  `autoFrameOnResize` declarative on all four (`MODEL_VIEWER_PROP_KEYS`), null props on all four; guarded by the model
  portable suite. #662 pins no-queue behaviour for every adapter. #630/#659/#643/#633/#651/#631/#635/#656/#660 — internal, types
  or testing only (no consumer control to expose).
