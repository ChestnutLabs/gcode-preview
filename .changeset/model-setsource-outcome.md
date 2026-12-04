---
'@chestnutlabs/gcode-model-renderer': minor
'@chestnutlabs/gcode-preview-react': minor
'@chestnutlabs/gcode-preview-vue': minor
'@chestnutlabs/gcode-preview-svelte': minor
'@chestnutlabs/gcode-preview-element': minor
---

**Breaking (pre-1.0): `await setSource` now resolves an outcome; check `.ok`.** The model viewer's `controls.setSource` (and the React/Vue/Svelte `setSource` and the `<gcode-model-viewer>` method) resolves a `ModelLoadOutcome` and never rejects, like the toolpath `parse()`: `{ ok: true, result }` when the load wins, `{ ok: false, cancelled: true }` when a newer `setSource` replaced it or the viewer was disposed first (no event), and `{ ok: false, error: { code, message, cause? } }` on a failure. Before, it resolved the model info (even for a replaced load) and rejected on failure or after dispose. A call made before the canvas binds now settles with the right outcome. `ModelLoadOutcome` and `ModelPreviewError` are exported from the model renderer and every `/model` entry point. The engine-level `ModelViewer.setSource` is unchanged.
