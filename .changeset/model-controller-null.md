---
'@chestnutlabs/gcode-model-renderer': patch
---

`createModelPreviewController` now follows the SDK null rule when used directly, without an adapter. `null` for `background`, `theme`, `cameraFov`, `pixelRatio`, `showVolumeCage`, `cameraMode` or `autoFrameOnResize` at construction means the default, and `renderScope: null` means the whole source (it used to throw a `RangeError`). After construction, `setView`, `setCameraState`, `setBackground`, `setBuildVolumeCage`, `setTheme`, `setCameraFov`, `setPixelRatio` and `setInteractionQuality` ignore `null` and keep the current value. Before, `setView(null)` threw a `TypeError`, `setBackground(null)` turned the background white, `setBuildVolumeCage(null)` hid the cage, `setTheme(null)` reset the theme and `setInteractionQuality(null)` left it half off. `setBuildVolume(null)` and `setRenderScope(null)` are unchanged.
