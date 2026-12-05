---
'@chestnutlabs/gcode-model-renderer': patch
'@chestnutlabs/gcode-preview-vue': patch
'@chestnutlabs/gcode-preview-react': patch
'@chestnutlabs/gcode-preview-svelte': patch
'@chestnutlabs/gcode-preview-element': patch
---

The model viewer's `autoFrameOnResize` option now has a declarative form on every adapter: a prop on the React, Vue (`:auto-frame-on-resize`) and Svelte `<ModelViewer>`, and an `auto-frame-on-resize` attribute (with an `autoFrameOnResize` property) on `<gcode-model-viewer>`, which had no way to set it before. The default is unchanged (`true`: the model is re-fitted when the canvas resizes, until the user moves the camera); `false` keeps the camera through resizes. It is read once, when the viewer mounts, so changing it later does nothing, and a `null` or unset value is the default. `MODEL_VIEWER_PROP_KEYS` in `@chestnutlabs/gcode-model-renderer/testing` gains `autoFrameOnResize`, so each adapter's surface test now requires it.
