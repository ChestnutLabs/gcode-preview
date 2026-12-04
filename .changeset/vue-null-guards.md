---
'@chestnutlabs/gcode-preview-vue': patch
---

`<GcodePreview>`: clearing `color-mode`, `theme` or `build-volume` to `null` after mount now leaves the current value instead of passing `null` to the controller (which threw a TypeError for `color-mode`).
