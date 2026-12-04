---
'@chestnutlabs/gcode-renderer-three': patch
---

The `getRenderStats()` snapshot (and the `renderStats` event) is now deep-frozen.

Every caller of `getRenderStats()` is handed the same object for a build, so one caller changing it changed what the
others saw. The snapshot, its `disclosures` and `disclosureRecords` arrays, and each record and its `params` are now
frozen when the renderer builds them. In strict mode code (every ES module), writing to any of them throws a
`TypeError`; in sloppy-mode scripts the write is ignored. Reading is unchanged, and the object is still the same one
on each call. If you were editing the snapshot, copy it first (`structuredClone(stats)`).

The 2D renderer and the model viewer have no stats snapshot (`getRenderStats()` returns `null` in 2D), so nothing
changes there.
