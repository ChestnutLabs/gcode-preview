---
'@chestnutlabs/gcode-renderer-three': patch
---

The `RenderStats` type now marks every field `readonly`, matching the snapshot, which is already frozen at runtime.

A write such as `stats.backend = '2d-canvas'` is now a compile error instead of a runtime `TypeError`. Code that only
reads the snapshot compiles as before: the snapshot still fits a mutable type, and `disclosures` and
`disclosureRecords` are still typed as ordinary arrays.
