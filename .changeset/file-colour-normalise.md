---
'@chestnutlabs/toolpath-core': minor
'@chestnutlabs/gcode-dialects': minor
'@chestnutlabs/gcode-containers': minor
---

Filament colours read from a file are now always lowercase `#rrggbb` or `undefined`, and `@chestnutlabs/toolpath-core`
exports the rule as `normalizeFileColor(value)`.

This covers `metadata.filaments[].color`, the tool colour (`ir.tools[].color`) and `filamentColoursFromSettings()`
(also read by the model viewer), for Orca/Bambu G-code headers and `.gcode.3mf` `project_settings.config`. Before, the
string was passed on as the file wrote it (`red`, `#zzz`, `#12345`, an empty string), so every consumer had to
validate it again.

- Accepted, in either case and after trimming whitespace: `#rgb`, `#rrggbb` and `#rrggbbaa`, and `rrggbb` /
  `rrggbbaa` without the `#`. The alpha is dropped, so `#FF000080` is `#ff0000`, and `#ABC` is `#aabbcc`. A bare three
  digits is not a colour.
- Any other value is dropped, not thrown on. The filament keeps its slot and type, its `color` is `undefined`, and the
  parse carries one `dialect-metadata-invalid` (G-code) or `container-metadata-invalid` (`.gcode.3mf`) warning that says
  `filament_colour is not a hex colour (#rgb, #rrggbb or #rrggbbaa); ignored`, with a count in the G-code case.
- `normalizeFileColor` never throws, so a consumer can use it to clean its own palette with the same rule.
- What changes for your code: `metadata.filaments[].color` was the file's text (`#FF0000`, possibly `#00FF00FF`) and
  is now lowercase six-digit hex (`#ff0000`, `#00ff00`).

Colour options you pass in (`colorMode` and its palettes) are unchanged: a bad colour there still throws a
`RangeError`. `metadata.raw.filament_colour` still holds the file's text as written.
