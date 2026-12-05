---
'@chestnutlabs/toolpath-core': minor
'@chestnutlabs/gcode-preview-core': minor
'@chestnutlabs/gcode-preview-vue': minor
'@chestnutlabs/gcode-preview-react': minor
'@chestnutlabs/gcode-preview-svelte': minor
'@chestnutlabs/gcode-preview-element': minor
---

Switch the plate of a multi-plate `.gcode.3mf` without sending the file again.

```ts
await controls.selectPlate(2); // Promise<ParseOutcome>: parse(retainedSource, { ...lastOptions, plate: 2 })
state.plates; // { list: [{ index, name }, …], parsed: 2 }, or null for a file without plates
```

`selectPlate(n)` re-parses the source the preview kept, with the options of the last parse. It costs one plate parse
and uses the same last-wins path as `parse()`: a newer call supersedes an older one (`{ ok: false, cancelled: true }`).
A bad index (not a whole number >= 0) throws `RangeError`.

A `File` is kept automatically, at no memory cost. Bytes (`Uint8Array` / `ArrayBuffer`) are handed to the worker, so the
preview keeps one only when you opt in with the controller option `retainSource: 'copy'`. Without it, `selectPlate`
resolves `{ ok: false, error: { code: 'E_NO_RETAINED_SOURCE' } }` and nothing changes. The new code is a `fault` in
`@chestnutlabs/toolpath-core` (`ERROR_CODES` grows from 64 to 65).

Every adapter gets a reactive `plate` (prop, or attribute on `<gcode-preview>`): set with `source` it is the plate that
parse loads, changed later it calls `selectPlate`, unchanged it does nothing. Each also takes `retainSource`
(`retain-source="copy"` on the element, read once at creation). `GcodePreviewState` gains `plates`, and
`@chestnutlabs/gcode-preview-core/testing` adds `selectPlate` and `plates` to `REQUIRED_CONTROLS` / `REQUIRED_STATE_KEYS`,
a `setPlate` seam on the component conformance harness, and `SuiteStubWorker.plates`. A `Blob` is not a supported source
type; use a `File`.
