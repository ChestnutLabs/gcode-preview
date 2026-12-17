---
'@chestnutlabs/gcode-containers': minor
'@chestnutlabs/gcode-parser': minor
'@chestnutlabs/toolpath-core': minor
---

Each plate in a `.gcode.3mf` now carries the slicer's plate number and, when the user named it, its name. `PlateEntry` (containers), `PlateSummary` (toolpath-core) and so `metadata.plates.list` and the preview's `state.plates.list` gain `number?: number` (the N of `Metadata/plate_N.gcode`; leading zeros dropped; absent when the digits are not a safe integer) and `displayName?: string` (`plater_name` from `Metadata/model_settings.config`, at most 256 characters; absent when the file has none). `name` and `index` are unchanged. The config read is bounded like `project_settings.config` (`maxMetadataBytes`, the shared expansion budget); an unreadable, oversized or budget-starving one adds a warning and no names, and never fails the open or the plate read. Additive: no adapter change, every framework already exposes `state.plates`.
