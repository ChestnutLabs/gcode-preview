---
'@chestnutlabs/gcode-preview-core': minor
'@chestnutlabs/gcode-preview-element': minor
---

One rule for a plate index: a whole number >= 0. `controls.selectPlate(n)` still throws `RangeError` for anything else, and now setting the `<gcode-preview>` `plate` property to anything but a whole number >= 0 or `null` throws `RangeError` too (a bad `plate` attribute in markup is still ignored). **Behaviour change for a released option:** `parse(source, { plate })` (and a `plate` in `parseDefaults`) with a value that is not a whole number >= 0 (`1.5`, `-1`, `NaN`, `Infinity`, a string) used to be ignored for a plain file and end `E_CONTAINER_NO_PAYLOAD` for a container. It now ends like any bad parse input: a `parse-error` event with `E_PARSE_OPTION` and a message naming the plate, `{ ok: false }`, and nothing sent to the worker. It does not throw, so the `plate` prop on the Vue, React and Svelte components (and the element) reaches `onParseError` / `parse-error` instead of an uncaught exception in a watcher or effect. `null` or unset still means no plate was asked for, and a whole number past the last plate is still `E_CONTAINER_NO_PAYLOAD`.
