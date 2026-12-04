---
'@chestnutlabs/gcode-parser': patch
---

`maxProgramIterations` now bounds the whole file: canned-cycle `L` repeats and O-word loops draw from one shared
budget, one unit per `L` repeat. Before, each `L` was capped on its own, so a handful of `L1000000000` lines could run
the parse up to its segment ceiling. A cycle whose `L` is more than what is left repeats only that many times (at least
once) and reports `canned-cycle-repeat-limit`. Files without `L` repeats or O-word loops parse exactly as before.

The `canned-cycle-repeat-limit` code is unchanged, but its message text changed. It was
`L1000000000 exceeds the program iteration limit 50; the cycle repeats 50 times.` and is now
`L1000000000 exceeds the program iteration budget (limit 50, 50 left); the cycle repeats 50 times.` (or
`(limit 4, none left); the cycle runs once.`). Match on the code, not the text.
