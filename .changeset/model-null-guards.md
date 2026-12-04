---
'@chestnutlabs/gcode-model-renderer': patch
'@chestnutlabs/gcode-preview-vue': patch
'@chestnutlabs/gcode-preview-react': patch
'@chestnutlabs/gcode-preview-svelte': patch
'@chestnutlabs/gcode-preview-element': patch
---

The model viewer (`/model`) now treats `null` props the way the toolpath viewer does, on all four adapters. A prop that is `null` when the viewer mounts means the default, and a prop set to `null` later keeps the current value. Before, `null` could throw (`cameraFov`, `pixelRatio`, `view`), paint a white backdrop (`background`), clear the whole look (`theme`), leave quality half-off (`interactionQuality`) or hide the cage (`showVolumeCage`). `buildVolume` and `renderScope` are unchanged: `null` removes the plate and shows the whole source.

`@chestnutlabs/gcode-model-renderer/testing` adds `runModelNullPropSuite` (each adapter runs it through its real component), `REQUIRED_MODEL_NULLABLE_PROPS`, `MODEL_NULLABLE_PROP_SETTERS`, `modelNullProps()` and `makeModelRecordingGL().backgroundHex()`.
