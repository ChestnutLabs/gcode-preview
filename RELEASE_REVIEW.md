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
| `@chestnutlabs/gcode-containers` | 7 | New `detectPreviewKind(name, source)`: which viewer a file belongs in — `'toolpath'` (G-code) or `'model'` (a mesh). | Status: pending |
| `@chestnutlabs/gcode-model-renderer` | 4 | The Studio look is now versioned, and `studioTheme(mode)` returns the new **studio@2**: a darker `#6f7378` plate, | Status: pending |
| `@chestnutlabs/gcode-parser` | 18 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: pending |
| `@chestnutlabs/gcode-preview-core` | 11 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: pending |
| `@chestnutlabs/gcode-preview-element` | 3 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: pending |
| `@chestnutlabs/gcode-preview-react` | 3 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: pending |
| `@chestnutlabs/gcode-preview-svelte` | 1 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: pending |
| `@chestnutlabs/gcode-preview-vue` | 5 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: pending |
| `@chestnutlabs/gcode-renderer-three` | 15 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: pending |
| `@chestnutlabs/toolpath-core` | 6 | Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com | Status: pending |

Set each **Disposition** to one of `Status: reviewed` / `Status: no-change-needed` /
`Status: not-applicable` (never `Status: pending`).

## Global dispositions

- **Product review:** pending — README / Pages homepage / feature gallery still describe the product accurately for this release.
- **Docs review:** pending — manual, package READMEs, examples, and quick-start match the shipped API.
- **Visual review:** pending — every changed user-facing capability is visually documented, or the coverage matrix records why not. **UI parity:** if the app/controls/adapters changed, the app-UI screenshots (`docs/media/app-*.png`, regenerate with `npm run docs:shots:app`) and the capability renders (`npm run docs:shots`) show the CURRENT UI — the README must not lead with a screenshot from an older layout — and the live demos (`npm run docs:demos` → Pages `/demos/`) build and run on the published SDK.

_Resolve each marker above by replacing `pending` with `resolved` once reconciled._
