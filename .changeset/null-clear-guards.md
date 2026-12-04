---
'@chestnutlabs/gcode-preview-react': patch
'@chestnutlabs/gcode-preview-svelte': patch
'@chestnutlabs/gcode-preview-element': patch
---

Clearing `colorMode` or `theme` to `null` (and `buildVolume` in React and Svelte, `view` in React) no longer passes `null` to the toolpath controls, whose setters do not accept it; the cleared value is ignored, as an unset one already was, and a real value applies as before. React's `buildVolume={null}` used to throw `Cannot use 'in' operator` at mount and on clear, and `view={null}` threw a `RangeError` from the effect. A `null` `colorMode` at mount (React, Svelte) or set on `<gcode-preview>` before it connects no longer throws 'Cannot read properties of null'; it means the default.
