---
'@chestnutlabs/gcode-model-renderer': patch
---

`parse3mf` now picks a 3MF's primary model part with the same rule that `detectPreviewKind` uses (the conventional `3D/3dmodel.model`, then the `_rels/.rels` target, then the first `.model` part), so a file detected as a model always loads the part the detector named. Behavior is unchanged: the rule was already the same, and now one copy serves both.
