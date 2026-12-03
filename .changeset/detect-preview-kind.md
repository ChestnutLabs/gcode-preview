---
'@chestnutlabs/gcode-containers': minor
---

New `detectPreviewKind(name, source)`: which viewer a file belongs in — `'toolpath'` (G-code) or `'model'` (a mesh).

Apps used to write this decision themselves, and a sliced `.3mf` opened in the model view came out empty. A `.3mf`
is a ZIP either way; the helper reads the archive's entry list (the ZIP central directory at the end of the file)
to tell a sliced project (plate G-code) from a source project (a model part). A `Blob`/`File` is never read whole:
only its first 128 bytes and the archive tail are read, under the same caps as the 3MF reader. A 3MF that has both
plate G-code and a model part (every Bambu/Orca sliced project) routes to `'toolpath'`; `evidence.model` is still
reported so an app can choose the mesh instead.

The result is an object — `{ kind, evidence, via, warnings }` — not a bare string, so the mixed case is visible.
Hostile or unreadable input gives `kind: null` and a warning, never a throw. `previewHint(name, prefix)` is the
cheap synchronous version (name and magic bytes only; a ZIP answers `'archive'`).
