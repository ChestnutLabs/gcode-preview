---
'@chestnutlabs/gcode-renderer-three': minor
'@chestnutlabs/gcode-preview-core': minor
'@chestnutlabs/gcode-model-renderer': minor
---

The Studio look is now versioned, and `studioTheme(mode)` returns the new **studio@2**: a darker `#6f7378` plate,
2 mm thick (edge `#55595e`), with the grid and outline retuned to it. Black and white filament now stand out from
the plate about equally (3.35:1 and 3.51:1 in the validation render; studio@1 was 4.02 and 2.92). In light mode the
outline is drawn in `#141a22`, so the bed edge keeps 3:1.

To keep the look you have, pass `{ version: 1 }`: `studioTheme('dark', { version: 1 })` returns the v0.22.0 look
exactly. `STUDIO_LOOK_VERSION` (`2`) is the newest version. A `version` of `undefined` or `null` means the newest;
any other value that is not `1` or `2` throws `RangeError`. Unpinned `studioTheme(mode)` calls change look in this
release. New exports
`STUDIO_LOOK_VERSION`, `StudioLookVersion` and `StudioThemeOptions` come from `gcode-renderer-three` (and `/lite`),
`gcode-preview-core` and `gcode-model-renderer`. Every adapter takes the result through its existing `theme` input,
so nothing else changes.
