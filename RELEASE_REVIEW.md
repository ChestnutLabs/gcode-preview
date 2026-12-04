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

# Release review — v0.25.0

**Review version:** v0.25.0
**Changed-capability inventory diffed against:** `v0.24.0`

This artifact records the per-release **Public Product + Documentation + Visual** reconciliation:
before the `dev` -> `main` promotion, compare the changed capabilities below against the README,
the Pages homepage, the feature gallery, the manual, the demo and examples, the screenshots, and
the coverage matrix ([`docs/VISUAL_FEATURE_COVERAGE.md`](docs/VISUAL_FEATURE_COVERAGE.md)); then set
each disposition. Guidance: CLAUDE.md "Public-docs completion check" and
[`docs/reference/release-process.md`](docs/reference/release-process.md).

## Changed packages (`src/` since the previous release)

| Package | Changed src files | Changelog summary | Disposition |
|---|--:|---|---|
| `@chestnutlabs/gcode-containers` | 7 | New `detectPreviewKind(name, source)`: which viewer a file belongs in — `'toolpath'` (G-code) or `'model'` (a mesh). | Status: reviewed — #622 `detectPreviewKind` documented in the containers README + concept-dialects-containers; matrix row added (not visual) |
| `@chestnutlabs/gcode-model-renderer` | 4 | The Studio look is now versioned, and `studioTheme(mode)` returns the new **studio@2**: a darker `#6f7378` plate, | Status: reviewed — #618 studio@2: 8 app-UI shots recaptured in #618, guide-looks-lens-plate + matrix updated; `{ version: 1 }` migration line in the changelog |
| `@chestnutlabs/gcode-parser` | 18 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: reviewed — #617 codes, #621 in-thread (parser README; concept-workers + root README lines added here), #619 pen (concept-ir-capabilities; root README line added; matrix: needs screenshot), #628 budget (concept-parametric-programs already says it), #632 wording |
| `@chestnutlabs/gcode-preview-core` | 11 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: reviewed — #617 `classifyError` re-export + `state.disclosures` (core README, adapters.md), #629 `encode` (reference/still-render; root README line added). `rendererOptions.createGeometryWorker` claim removed: the controller does not take it (follow-up) |
| `@chestnutlabs/gcode-preview-element` | 3 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: reviewed — #617 `detail.records`, #620 null colorMode/theme before connect (verified by null-clear.test.ts); adapters.md covers both |
| `@chestnutlabs/gcode-preview-react` | 3 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: reviewed — #617 `onDisclosure(text, records)`, #620 null colorMode/theme/buildVolume/view at mount and on clear (wiring.test.ts) |
| `@chestnutlabs/gcode-preview-svelte` | 1 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: reviewed — #617 new `disclosures` event (+ svelte-compat host), #620 null at mount (svelte-compat wiring.mjs) |
| `@chestnutlabs/gcode-preview-vue` | 5 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: reviewed — #617 `@disclosure` (text, records), #616 null color-mode/theme/build-volume clear keeps the current value |
| `@chestnutlabs/gcode-renderer-three` | 15 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: reviewed — #625 inline worker (README + concept-workers corrected to `renderStill` / `ToolpathRenderer` only), #617 `disclosureRecords`, #618 studio@2 exports, #632 readable pool error |
| `@chestnutlabs/toolpath-core` | 6 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: reviewed — #617 error contract (README contents now list `errors.ts`), #625 `E_WORKER_UNAVAILABLE`, #632 internal helper |

Set each **Disposition** to one of `Status: reviewed` / `Status: no-change-needed` /
`Status: not-applicable` (never `Status: pending`).

## Global dispositions

- **Product review:** resolved — README / Pages homepage / feature gallery still describe the product accurately for this release.
- **Docs review:** resolved — manual, package READMEs, examples, and quick-start match the shipped API.
- **Visual review:** resolved — every changed user-facing capability is visually documented, or the coverage matrix records why not. **UI parity:** if the app/controls/adapters changed, the app-UI screenshots (`docs/media/app-*.png`, regenerate with `npm run docs:shots:app`) and the capability renders (`npm run docs:shots`) show the CURRENT UI — the README must not lead with a screenshot from an older layout — and the live demos (`npm run docs:demos` → Pages `/demos/`) build and run on the published SDK.

_Resolve each marker above by replacing `pending` with `resolved` once reconciled._

## Reconciliation notes (v0.25.0)

- **Product:** root README gained one line each for the in-thread parser, `renderStill` `encode`, pen-plotter pen
  state and the inline worker (scoped to `renderStill`). Pages homepage and gallery have no claim this release
  contradicts; error codes and `detectPreviewKind` are integration contracts covered by the manual, not headline features.
- **Docs:** `docs/README` current state + history folded from the notes draft. Fixed in place: toolpath-core README
  lists `errors.ts`; concept-workers documents the in-thread entry; concept-workers and the renderer-three README no
  longer claim the controller takes `rendererOptions.createGeometryWorker` (it does not: core hardcodes the default
  factory). Changelog wording checked: the #620 "null `colorMode` at mount (React, Svelte) / before connect
  (`<gcode-preview>`)" line matches the code and its tests (before #620, `checkColorMode(null)` threw). No PR carries a
  `breaking-change` label; the behaviour changes carry migration lines (studio@2: `{ version: 1 }`; #628 and #617
  message text: match on the code). #626 is tooling only (gate, clean-dists), no public surface.
- **Visual:** studio@2 shots recaptured in #618. New matrix rows record the other capabilities; all are data contracts
  or build paths except pen-plotter pen state, recorded as "needs screenshot + demo exposure" (follow-up). No existing
  image misrepresents this release.
- **Parity (DD-031):** error codes / `classifyError` — core + toolpath-core exports, adapters reach them via core
  (imperative), `state.disclosures` is in REQUIRED_STATE_KEYS and the portable suite. Disclosure records — all four
  adapters (React 2nd arg, Vue 2nd emit arg, Element `detail.records`, Svelte `disclosures` event), in the portable
  suite. studio@2 — through each adapter's existing `theme` input. Null-clear guards — all four adapters (#616 Vue,
  #620 React/Svelte/Element). In-thread parsing — reachable on every adapter through the existing `createWorker`
  option. Pen state — `parseOptions` on every adapter. `detectPreviewKind`, `renderStill` `encode`, #628, #632 —
  not applicable (containers utility, headless still, parser bound, renderer internals). **Inline geometry worker — NOT
  reachable** from the controller or any adapter (no `createGeometryWorker` in the controller renderer options);
  documented as `renderStill` / `ToolpathRenderer` only for this release, follow-up filed with the lead.
