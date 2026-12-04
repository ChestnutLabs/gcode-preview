# @chestnutlabs/gcode-containers

Safe, bounded, **zero-dependency container extraction** for sliced G-code archives —
`.gcode.3mf` (sliced-plate export) and plain ZIP — for the Chestnut Labs G-code Preview stack
(design: DD-005, security review DD-005 §7.3).

- In-memory ZIP reader with strict resource limits (entry counts, sizes, name policies)
- `.gcode.3mf` plate discovery and selection (multi-plate via the wire `plate` option)
- Hardened against adversarial archives — a manifest-tracked adversarial corpus rides in CI, and
  coverage-guided fuzzing over `readDirectory`/`streamEntry` is part of the release gate

## Which viewer? `detectPreviewKind`

```ts
import { detectPreviewKind } from '@chestnutlabs/gcode-containers';

const { kind, evidence } = await detectPreviewKind(file.name, file); // a File/Blob or a Uint8Array
// kind: 'toolpath' | 'model' | null
```

- A `.3mf` is a ZIP whether it is sliced or a source model, so the helper reads the archive's entry list. A
  `Blob` is not read whole: only its first 128 bytes and the archive tail.
- A 3MF with plate G-code **and** a model part (every Bambu/Orca sliced project) gives `kind: 'toolpath'`;
  `evidence.model` is still there if you want the mesh instead.
- Unreadable, over-cap or ZIP64 archives give `kind: null` and a warning, not an error.
- `previewHint(name, prefix)` is the instant, synchronous version: file name and first bytes only, and `'archive'`
  for any ZIP.

This package is bundled into the parser's default *batteries* worker — most applications never
import it directly. Import it to build a custom worker or to consume containers outside the
parse pipeline.

Part of [Chestnut Labs G-code Preview](../../README.md) · MIT
