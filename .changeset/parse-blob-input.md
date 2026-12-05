---
'@chestnutlabs/gcode-preview-core': minor
'@chestnutlabs/gcode-preview-vue': minor
'@chestnutlabs/gcode-preview-react': minor
'@chestnutlabs/gcode-preview-svelte': minor
'@chestnutlabs/gcode-preview-element': minor
---

Core exports a new `ParseInput` type (`Uint8Array | ArrayBuffer | Blob`), re-exported by the Vue, React, Svelte and element packages and used for `parse()` and every component `source`, so the accepted inputs are spelled once. `parse()` and the `source` of every preview component now accept a `Blob` as well as a `Uint8Array`, an `ArrayBuffer` or a `File`. Like a `File`, a `Blob` is kept automatically for `controls.selectPlate(n)` (a handle, no copy) and its size is reported in `parse-started`. Re-parsing an `ArrayBuffer` that was already handed to the worker now ends with `E_POST_FAILED` (the original error on `cause`), the same as for a `Uint8Array`, instead of `E_UNKNOWN`; the preview keeps working. The message for a non-object input now reads "parse input must be a Uint8Array, ArrayBuffer or Blob".
