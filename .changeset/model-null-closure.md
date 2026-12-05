---
'@chestnutlabs/gcode-model-renderer': patch
---

`runModelNullPropSuite` in `@chestnutlabs/gcode-model-renderer/testing` gains a controller-level case: calling each look setter on an adapter's `controls` with `null` or `undefined` keeps the current look. No runtime change.
