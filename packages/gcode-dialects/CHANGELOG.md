# @chestnutlabs/gcode-dialects

## 0.26.0

### Minor Changes

- [#664](https://github.com/ChestnutLabs/gcode-preview/pull/664) [`d1a8c65`](https://github.com/ChestnutLabs/gcode-preview/commit/d1a8c65fade627e1af9a0319734cf9464f892ee8) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Filament colours read from a file are now always lowercase `#rrggbb` or `undefined`, and `@chestnutlabs/toolpath-core`
  exports the rule as `normalizeFileColor(value)`.

  This covers `metadata.filaments[].color`, the tool colour (`ir.tools[].color`) and `filamentColoursFromSettings()`
  (also read by the model viewer), for Orca/Bambu G-code headers and `.gcode.3mf` `project_settings.config`. Before, the
  string was passed on as the file wrote it (`red`, `#zzz`, `[#12345](https://github.com/ChestnutLabs/gcode-preview/issues/12345)`, an empty string), so every consumer had to
  validate it again.
  - Accepted, in either case and after trimming whitespace: `#rgb`, `#rrggbb` and `#rrggbbaa`, and `rrggbb` /
    `rrggbbaa` without the `#`. The alpha is dropped, so `#FF000080` is `#ff0000`, and `#ABC` is `#aabbcc`. A bare three
    digits is not a colour.
  - Any other value is dropped, not thrown on. The filament keeps its slot and type, its `color` is `undefined`, and the
    parse carries one `dialect-metadata-invalid` (G-code) or `container-metadata-invalid` (`.gcode.3mf`) warning that says
    `filament_colour is not a hex colour (#rgb, #rrggbb or #rrggbbaa); ignored`, with a count in the G-code case.
  - `normalizeFileColor` never throws, so a consumer can use it to clean its own palette with the same rule.
  - What changes for your code: `metadata.filaments[].color` was the file's text (`#FF0000`, possibly `#00FF00FF`) and
    is now lowercase six-digit hex (`#ff0000`, `#00ff00`).

  Colour options you pass in (`colorMode` and its palettes) are unchanged: a bad colour there still throws a
  `RangeError`. `metadata.raw.filament_colour` still holds the file's text as written.

### Patch Changes

- Updated dependencies [[`d1a8c65`](https://github.com/ChestnutLabs/gcode-preview/commit/d1a8c65fade627e1af9a0319734cf9464f892ee8), [`612ad5c`](https://github.com/ChestnutLabs/gcode-preview/commit/612ad5c4e0e69e47f34a8f06342197e9d988207b), [`4a9686d`](https://github.com/ChestnutLabs/gcode-preview/commit/4a9686d7a0e167be74c29fa17da972fa62c10b4d), [`ab8d671`](https://github.com/ChestnutLabs/gcode-preview/commit/ab8d6717a00c0f241a9353f20b02cad048e28892)]:
  - @chestnutlabs/toolpath-core@0.26.0

## 0.25.0

### Patch Changes

- Updated dependencies [[`550aa30`](https://github.com/ChestnutLabs/gcode-preview/commit/550aa307677d29ed348241af764e3d5511661590), [`4d37541`](https://github.com/ChestnutLabs/gcode-preview/commit/4d37541f51faea81685ca7332192a4c0aa023232), [`a78b8a4`](https://github.com/ChestnutLabs/gcode-preview/commit/a78b8a481f686539664887efabebb3c50f0df7b0), [`aabeb4b`](https://github.com/ChestnutLabs/gcode-preview/commit/aabeb4b5f0470023111e461d2047e0ae3960d202)]:
  - @chestnutlabs/toolpath-core@0.25.0

## 0.24.0

### Minor Changes

- [#549](https://github.com/ChestnutLabs/gcode-preview/pull/549) [`94d51f3`](https://github.com/ChestnutLabs/gcode-preview/commit/94d51f3b8c19a009ecf41f54180e3e0df8b4d39d) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Dialect annotation now reports every value it drops, accepts 8-digit filament colours, and a custom
  adapter can no longer run the worker out of memory or leave half its annotations behind.

  The parse still never fails because of file data. No new warning codes: everything below uses the
  existing `dialect-metadata-invalid`, `dialect-annotation-truncated` and `adapter-failed` codes (in
  `ir.header.warnings`, deduped with a count).
  - **Filament colours.** An Orca/Bambu `filament_colour` (or a `setToolInfo` colour) of `#RRGGBBAA` now
    colours its tool. The alpha is ignored, so a `…00` colour never draws an invisible toolpath. Before,
    the tool got no colour.
  - **Beds with no area.** A `bed_shape` (PrusaSlicer) or `printable_area` (Orca) whose points enclose no
    area (all the same point, or all on one line) gives no `metadata.machine`, with a
    `dialect-metadata-invalid` warning. Before, it drew a 0 × 0 build plate.
  - **Cura `;TIME:`.** A value that is not a positive number gives no estimate, with a
    `dialect-metadata-invalid` warning. Before, it was dropped silently. `;TIME:0` stays silent.
  - **Comment thumbnails.** A block that is over the size cap, longer than it declared, not base64, empty,
    closed with a different variant, or never closed is still dropped, and is now reported with
    `dialect-metadata-invalid`. `ThumbnailCollector` gains `close(sink)` for end of input.
  - **Budgets.** When an adapter writes more thumbnails (8), raw entries (512), object names (10,000),
    filaments or tool entries (64) than the annotator keeps, the extras are dropped with one
    `dialect-annotation-truncated` warning per budget. Before, they were dropped silently.
  - **Custom adapters (`AnnotationSink`).** `defineObject` accepts only a whole-number value from 1 to
    10,000 and a string name. Before, a value of 50,000,000 padded `ir.objects` until the worker ran out
    of memory. `setToolInfo` accepts only a whole-number tool of 0 or more with string fields. Before, a
    non-string colour threw and failed the whole parse. Dropped input warns `dialect-metadata-invalid`.
    Built-in adapters never produce such values: file object ids are remapped to 1..N first.
  - **All or nothing.** If applying an adapter's annotations throws part-way, every IR and metadata field
    it touched is restored, and the parse records `adapter-failed` for it.

### Patch Changes

- [#575](https://github.com/ChestnutLabs/gcode-preview/pull/575) [`6b03f42`](https://github.com/ChestnutLabs/gcode-preview/commit/6b03f4221e5f0a552959fbed7f85124203d42f57) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - CNC, laser and plotter files now frame the work instead of the bed.
  - **What changes:** for a file whose productive moves are cuts (`MoveKind.Cut`: a feed move while M3/M4 holds, with
    no extrusion), `ir.bounds` is now the cut extent instead of empty (`Infinity`/`-Infinity`). The 3D viewer and
    `renderStill` fit the camera to the cut, and the click radius and progress marker scale with it, the same as for a
    print. A labelled cut also counts toward `ir.objectBounds`, including object labels a dialect adds (Klipper
    `EXCLUDE_OBJECT`, M486, slicer object comments), so `frameContent: 'object'` frames a labelled cut-only file. A printer with a laser head gets the union of its
    extrusion and its cuts.
  - **What stays the same:** FDM files never produce `Cut` moves, so their bounds are unchanged (every FDM file in the test
    corpus, 21 of them, is byte-identical). Travel, retract and unretract moves are still excluded. `ir.modelBounds` and the
    `nonModelClassification` capability still look at extrusion only, so a cut-only file still reports
    `nonModelClassification: 'unavailable'` with an empty `modelBounds`.
  - **Not covered:** a pen plotter that never sends M3/M4 has no `Cut` moves, so its `bounds` stays empty and the 3D
    viewer still frames the bed.

- Updated dependencies [[`eb6b74c`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6b74c0f9a8a7b0e28060d672d1021dab2a63d5), [`6b03f42`](https://github.com/ChestnutLabs/gcode-preview/commit/6b03f4221e5f0a552959fbed7f85124203d42f57)]:
  - @chestnutlabs/toolpath-core@0.24.0

## 0.23.0

### Patch Changes

- [#536](https://github.com/ChestnutLabs/gcode-preview/pull/536) [`e31d45e`](https://github.com/ChestnutLabs/gcode-preview/commit/e31d45e17e3d706b1485f163051b47270b706379) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Slicer comments with impossible numbers no longer put `NaN` or `Infinity` into the parse metadata.

  The parse never fails because of these values. The value is left out, and the IR gets one deduped
  `dialect-metadata-invalid` warning (in `ir.header.warnings`) with a count. A bed is the exception:
  it keeps the existing `dialect-bed-unparsed` warning. What comes back absent now:
  - **Print time.** A PrusaSlicer or Orca/Bambu time whose digits overflow (for example 400 digits
    before `s`) gives no `metadata.printEstimate`. Before, it gave `seconds: Infinity`. On a Bambu
    one-line header, a readable `model printing time` is still used when the total overflows.
  - **Filament totals.** A PrusaSlicer or Orca `filament used [mm]`, `filament used [cm3]` or
    `total filament used [g]` value that is not a number (`.`, `1.2.3`) or overflows is left out of
    `metadata.filamentUsage`. Before, it was `NaN` or `Infinity`; `1.2.3` was read as `1.2`. A Cura
    `;Filament used:` that is negative or unreadable is left out too. `0` is still a valid amount.
  - **Bed.** A `bed_shape` (PrusaSlicer) or `printable_area` (Orca) point that overflows gives no
    `metadata.machine`, with the existing `dialect-bed-unparsed` warning. Before, the bed edge was
    `Infinity`, which drew an infinite build volume.
  - **Height.** A `max_print_height` (PrusaSlicer) or `printable_height` (Orca) of zero, below zero,
    `Infinity` or text leaves `machine.heightMm` undefined. The bed itself is kept.
  - **Comment thumbnails.** A `; thumbnail begin WxH LEN` block whose width or height is outside
    1..65535 is dropped. This also applies to a `ThumbnailCollector` you use directly; it warns
    through the sink you pass in.

- Updated dependencies [[`4d08cbc`](https://github.com/ChestnutLabs/gcode-preview/commit/4d08cbc86aa1672ebea6f9d312b376699db5ecf1)]:
  - @chestnutlabs/toolpath-core@0.23.0

## 0.22.0

### Patch Changes

- [#506](https://github.com/ChestnutLabs/gcode-preview/pull/506) [`33a6e9d`](https://github.com/ChestnutLabs/gcode-preview/commit/33a6e9d1075b97765cece7734a72bcf1c0aceb25) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Toolpath and metadata fixes found by a mutation-testing sweep:
  - **Helical arcs** (a `G2`/`G3` that also moves the third axis, e.g. `G2 X10 Y0 Z5 I5 J0`) now ramp from the start height toward the target. They used to ramp the other way and jump back to the target on the last segment. Flat arcs are unchanged.
  - **Negative-radius arcs** (`G2 X10 Y0 R-8`) now take the long way round (more than 180°), as the G-code standard specifies. They used to be drawn as a half circle.
  - A parse limit passed as `undefined` (for example `limits: { maxProgramIterations: undefined }`) now keeps its default. It used to switch that limit off, so a looping RS274NGC program could run forever.
  - A single coordinate, `E`, `F` or `S` word that is a valid number but too large for the toolpath to store (for example 40 nines) is now dropped with a `number-out-of-range` warning. It used to become Infinity in the segments and the bounds, with no warning.
  - A line with many malformed `[...]` expressions no longer makes the valid expressions after it on that line fail.
  - **Print-time estimates**: Bambu Studio files, and OrcaSlicer files for any printer profile, now report their estimate. Bambu Studio, and OrcaSlicer with Bambu printer profiles, put both times on one header line (`; model printing time: …; total estimated time: …`), and that line was skipped. OrcaSlicer with other printers writes `; estimated printing time (normal mode) = …`, which was not read for Orca files. Estimates of a day or more (`1d 2h 3m 4s`) are now read for PrusaSlicer and OrcaSlicer too; they used to be dropped.

- [#488](https://github.com/ChestnutLabs/gcode-preview/pull/488) [`fd3ddaa`](https://github.com/ChestnutLabs/gcode-preview/commit/fd3ddaa151a311e779b1a6652bc468ea0d980d70) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - JPG and QOI thumbnails embedded as G-code comments (`; thumbnail_JPG begin` / `; thumbnail_QOI begin`) now report their real `mime` (`image/jpeg` / `image/qoi`) instead of always `image/png`. A thumbnail block whose `end` line names a different variant than its `begin` line is now dropped rather than emitted.

- Updated dependencies [[`3fe25f4`](https://github.com/ChestnutLabs/gcode-preview/commit/3fe25f4d8d66ab1f37d23892365fb33d2c813ff6)]:
  - @chestnutlabs/toolpath-core@0.22.0

## 0.21.2

### Patch Changes

- [#476](https://github.com/ChestnutLabs/gcode-preview/pull/476) [`73927dd`](https://github.com/ChestnutLabs/gcode-preview/commit/73927ddaf6ed9d1ed89ec22eaee372b128218ef9) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Hostile-input hardening, second pass. Four more dialect regexes could stall a parse for seconds:
  - CNC / LinuxCNC detection: a 64 KiB head of repeated `O` took ~22 s to scan for RS274NGC O-words (an
    unanchored regex rescanned the run from every position). Now a linear scan with identical results.
  - CNC / laser detection's FDM-extrusion check: a 64 KiB head of repeated `G1` took ~7 s (each `G`
    rescanned the rest of its line for an `E` value). Now one pass per line with identical results.
  - Orca/Bambu `; total estimated time:` and PrusaSlicer `; estimated printing time (normal mode)` comments:
    a long whitespace run followed by an embedded line separator (U+2028/U+2029) took ~5 s per comment.
    Now linear; the parsed estimate is unchanged.

- [#472](https://github.com/ChestnutLabs/gcode-preview/pull/472) [`e1794e9`](https://github.com/ChestnutLabs/gcode-preview/commit/e1794e9bc05d4ab3caf69e06569e7616832f6ef6) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Hostile-input hardening for the dialect adapters, plus two object-marker accuracy fixes.

  Hostile-input hardening (a crafted line or head could stall the parse for seconds, or effectively hang it):
  - Slicer object markers (`; printing object <name> id:<n>`): a line that repeated `printing object`, or a
    `name:` suffix padded with spaces, took 0.7–7 s per 64 KiB line. Now linear.
  - `estimated printing time` / `total estimated time` comments: a long whitespace line made the time parser
    backtrack polynomially (79 s at 500 spaces). Now linear.
  - Slicer `key = value` comments with an all-whitespace value took ~5 s per 64 KiB line. Now linear.
  - CNC / LinuxCNC detection: an unmatched `(` run or a long blank-line run in the 64 KiB head took 4–5 s
    per file. Now linear.

  Object-marker accuracy: (a) a name containing a word that starts with "id" (`Ender idler pulley`,
  `Box Identity`) was truncated at that word; (b) an `id<digits>` inside the name (`bracket(id2) id:7`) took
  the object id, which could merge distinct objects. The object id is now the first whitespace-delimited
  `id:<n>` token.

  CRLF files: a Klipper `EXCLUDE_OBJECT_*` command and a PrusaSlicer `; estimated printing time (normal mode)`
  comment were silently ignored when the file used `\r\n` line endings (the parser splits on `\n`, leaving a
  trailing `\r`). Both are now read correctly, and a regression test runs the slicer fixtures with CRLF endings.
  A Klipper `NAME=` argument must now be a whole word, so `FOONAME=x` no longer names an object.

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.21.2

## 0.21.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.21.1

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.21.0

## 0.20.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.20.1

## 0.20.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [[`81690dc`](https://github.com/ChestnutLabs/gcode-preview/commit/81690dcfece21d6fd11074ad7a264bcfc9edf455)]:
  - @chestnutlabs/toolpath-core@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.18.0

## 0.17.0

### Minor Changes

- [#405](https://github.com/ChestnutLabs/gcode-preview/pull/405) [`a2f3d56`](https://github.com/ChestnutLabs/gcode-preview/commit/a2f3d56613ac27c3eed26cafcf913c9d8f23cec2) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(orca-bambu): FLUSH/WIPE_TOWER housekeeping brackets (DD-026 D3)

  The OrcaSlicer/Bambu adapter now recognises Bambu's bare `FLUSH_START/END` (multi-material purge) and
  `WIPE_TOWER_START/END` comment brackets and maps the enclosed range to `FeatureRole.Purge` /
  `FeatureRole.WipeTower` (RR-007 §5). The brackets are applied **after** the `;TYPE:` / `; FEATURE:`
  markers so the explicit bracket wins over the surrounding role, and the non-model classifier (DD-026 D4)
  then excludes them from `modelBounds` — so a plate whose flush/wipe-tower sits far from the parts frames
  the model rather than the purge column, even without an object channel.

  Shares the wipe bracket's balancing logic via a new internal `forEachBracketRange` helper (a stray END
  is ignored, a second START folds in, an unclosed START closes at EOF) — `applyWipeRanges` is refactored
  onto it with byte-identical behaviour. `matchBracketComment` / `applyFeatureBracketRanges` /
  `BracketMark` are internal annotate helpers (not re-exported), mirroring the existing wipe bracket.

  Additive feature-channel coverage only; FDM geometry unchanged (the golden corpus carries no
  flush/wipe-tower brackets, so no goldens move).

- [#402](https://github.com/ChestnutLabs/gcode-preview/pull/402) [`214b0db`](https://github.com/ChestnutLabs/gcode-preview/commit/214b0db2dd9d8aa177d80969bdb59173d33121a3) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(core): non-model classifier + `modelBounds` + `nonModelClassification` capability (DD-026 T2)

  Adds the precedence-ordered classifier that decides which extrusion is the **printed model** and which
  is slicer housekeeping, and exposes its result as a new additive `ir.modelBounds` bounding box plus a
  `nonModelClassification` capability (`known` | `inferred` | `unavailable`).

  `classifyModelBounds(segments, origin)` (exported from `@chestnutlabs/toolpath-core`, alongside
  `HOUSEKEEPING_ROLES` / `isHousekeepingRole`) applies DD-026 D4 per extrusion segment: an explicit
  housekeeping role (skirt, brim, raft, support, prime/wipe tower, purge) or a wipe move is excluded
  first — so a Bambu prime tower emitted **inside** an open object bracket is excluded even though it
  carries a member label; then, when a membership channel exists, only members are kept (an unmarked
  prime at `object 0` is dropped); otherwise all non-housekeeping extrusion is the model (role fallback).

  Confidence is honest and never a guess: `known` when per-segment membership drove it, `inferred` when
  only role exclusion applied, `unavailable` (empty `modelBounds`) when there is neither membership nor
  anything excludable — the genuinely unclassifiable case (e.g. a Simplify3D single object with an
  unmarked prime line), which must fall back to full-extrusion framing and disclose. `objectBounds` keeps
  its existing object-channel contract unchanged; `modelBounds` is strictly additive beside it.

  The classification is derived at parse time from whatever channels exist (usually `unavailable`) and
  **refreshed authoritatively** by the dialect runner's `finalize` once adapters have settled the
  object/feature channels (lifecycle §5). Renderer framing consumes `modelBounds` in a follow-up.

  Additive capability key + additive IR field only; FDM geometry is byte-identical (native goldens
  regenerated for the new capability key alone — every `segmentCount` unchanged).

### Patch Changes

- Updated dependencies [[`214b0db`](https://github.com/ChestnutLabs/gcode-preview/commit/214b0db2dd9d8aa177d80969bdb59173d33121a3)]:
  - @chestnutlabs/toolpath-core@0.17.0

## 0.16.0

### Minor Changes

- [#383](https://github.com/ChestnutLabs/gcode-preview/pull/383) [`affc879`](https://github.com/ChestnutLabs/gcode-preview/commit/affc8796583be309ce469969f2777a833253549a) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(dialects): ideaMaker adapter — `;TYPE:` roles + `PRINTING_ID` object membership (DD-026 T1)

  New `ideaMaker()` dialect adapter (RR-007 §5.6), registered in the built-in worker set. It captures
  ideaMaker's UPPERCASE `;TYPE:` feature roles and — crucially for `frameContent:'object'` — object
  membership from ideaMaker's `;PRINTING: <name>` + `;PRINTING_ID: <n>` STATE channel: `PRINTING_ID:
-1` (with `;PRINTING: NON-OBJECT`) is housekeeping, `n≥0` is the printed object. Housekeeping (raft,
  wipe tower) emitted under NON-OBJECT is correctly excluded from the object channel, so ideaMaker files
  frame the model rather than the raft/tower. FDM geometry unchanged.

- [#384](https://github.com/ChestnutLabs/gcode-preview/pull/384) [`41d2dcf`](https://github.com/ChestnutLabs/gcode-preview/commit/41d2dcf49d28268c13d4d1dbaf4604a9efaacfaf) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(dialects): Simplify3D adapter — `; feature <lowercase>` roles (DD-026 T1)

  New `simplify3d()` dialect adapter (RR-007 §5.5), registered in the built-in worker set. It captures
  Simplify3D's lowercase `; feature <token>` vocabulary (`skirt`, `outer perimeter`, `inner perimeter`,
  `infill`, `solid layer`, `support`, `raft`, `prime pillar`, `ooze shield`, …) as feature roles.
  Simplify3D output has **no** object-membership channel, so `objects` stays honestly `unavailable`
  rather than a fabricated membership — object framing falls back to feature-role classification
  (DD-026 T2). Prime pillar / ooze shield map to the generic `Custom` role, never treated as model.
  FDM geometry unchanged.

- [#386](https://github.com/ChestnutLabs/gcode-preview/pull/386) [`bf032d2`](https://github.com/ChestnutLabs/gcode-preview/commit/bf032d2b4e0ce36dcbd8020caead2a512ca3b618) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(core): first-class non-model FeatureRoles — PrimeTower, WipeTower, Raft, Purge (DD-026 T2)

  Adds four additive `FeatureRole` values (`PrimeTower = 11`, `WipeTower = 12`, `Raft = 13`,
  `Purge = 14`) so slicer housekeeping is a first-class role rather than being folded into the generic
  `Custom`. This is the foundation for the DD-026 T2 model-bounds classifier, which excludes these
  roles when framing the printed object.

  Adapters now map their tower/raft vocabulary onto the new roles: OrcaSlicer/Bambu `Prime tower` →
  `PrimeTower`; PrusaSlicer/ideaMaker `Wipe tower`/`WIPE-TOWER` → `WipeTower`; Cura `PRIME-TOWER` →
  `PrimeTower`; Simplify3D `prime pillar` → `PrimeTower`; and `raft`/`RAFT` across Cura, ideaMaker,
  OrcaSlicer, PrusaSlicer, and Simplify3D → `Raft` (previously reported as `Brim`). `Purge` is reserved
  for the explicit `FLUSH_START/END` bracket landing in a follow-up. Unmapped housekeeping (e.g.
  Simplify3D `ooze shield`) stays generic `Custom` — the safe, in-frame direction.

  Additive numeric-index values only; FDM geometry is byte-identical. The affected raft/tower segments
  report a more precise feature-channel value; no rendered geometry or default colours change.

### Patch Changes

- [#381](https://github.com/ChestnutLabs/gcode-preview/pull/381) [`3905178`](https://github.com/ChestnutLabs/gcode-preview/commit/39051787497610c9aec1c5950fe1d52bcd375582) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - fix(orca-bambu): capture real OrcaSlicer `;TYPE:` features and `; printing object` labels (DD-026 T1)

  The Orca/Bambu adapter only matched Bambu Studio's `; FEATURE:` comments and a `; start printing
object, id:<n>` object marker. Real OrcaSlicer / AnycubicSlicerNext output (RR-007 §5.8) uses
  `;TYPE:<vocab>` for features and `; printing object <name> id:<id>` (no "start", and the id can
  exceed Uint32) — so those files got **no** feature roles and **no** object channel, which left
  `frameContent:'object'` with an empty `objectBounds` (it framed all extrusion, including a bed-edge
  prime line).

  The adapter now accepts `;TYPE:` in addition to `; FEATURE:` (same Orca vocabulary), and matches the
  object-start marker across all lineage formats (Bambu `start printing object, unique label id:` with a
  trailing `name:`; OrcaSlicer `printing object <name> id:<big id>`; AnycubicSlicer/Prusa-lineage
  `printing object "<name>" id:<n> copy <m>`). Each distinct object id maps to a sequential 1-based
  channel value (raw ids can exceed Uint32), reused across per-layer re-bracketing. Real OrcaSlicer
  files without `EXCLUDE_OBJECT` now resolve `featureRoles:'known'` + `objects:'known'`, restoring
  object-aware framing. FDM geometry unchanged.

- [#382](https://github.com/ChestnutLabs/gcode-preview/pull/382) [`0ef33fe`](https://github.com/ChestnutLabs/gcode-preview/commit/0ef33fecfc08dcf5db2d3ce5c84bbe86fbb867fa) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - fix(prusaslicer): capture `; printing object` labels; share the object-marker parser (DD-026 T1)

  The PrusaSlicer adapter captured feature roles but **no** object channel, so a Prusa file sliced with
  _Label objects_ on (RR-007 §5.1 — `; printing object <name> id:<n> copy <m>`) left
  `frameContent:'object'` with an empty `objectBounds`. It now tracks object membership.

  The object-start parsing (across all Prusa/Orca/Bambu lineage formats) is extracted into a shared
  `PrintingObjectTracker` (`object-markers.ts`); the OrcaSlicer/Bambu adapter is refactored onto it, so
  the two adapters can't drift. Each distinct slicer id maps to a sequential 1-based channel value (raw
  ids can exceed Uint32). FDM geometry unchanged.

- Updated dependencies [[`bf032d2`](https://github.com/ChestnutLabs/gcode-preview/commit/bf032d2b4e0ce36dcbd8020caead2a512ca3b618)]:
  - @chestnutlabs/toolpath-core@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.11.0

## 0.10.0

### Patch Changes

- [#336](https://github.com/ChestnutLabs/gcode-preview/pull/336) [`77a42f3`](https://github.com/ChestnutLabs/gcode-preview/commit/77a42f384f76272a9ee6f55e967fc89c3cadd4d5) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - fix(dialects): refresh `objectBounds` after object labels are annotated (frame-to-content on AnycubicSlicerNext & all labeled files)

  `ir.objectBounds` (the extrude bounds of labeled objects, excluding skirt/prime/purge — used by
  `frameContent: 'object'`, [#306](https://github.com/ChestnutLabs/gcode-preview/issues/306)/[#6](https://github.com/ChestnutLabs/gcode-preview/issues/6)) was computed by the parse core **before** dialects assign the object
  channel, so it stayed empty (Infinity) even when objects were present, and `frameContent: 'object'`
  silently fell back to `'all'`. On files with a large prime/purge column (e.g. AnycubicSlicerNext
  multi-object prints) that framed the part small and off-center.

  The dialect annotation pass now refreshes `objectBounds` after it fills the object channel, so
  `frameContent: 'object'` frames the printed object rather than the whole build volume. This fixes it for
  **every** dialect that labels objects (Klipper `EXCLUDE_OBJECT`, Marlin `M486`, Orca/Bambu `printing
object`), not just AnycubicSlicerNext. Object-label parsing itself was already correct — this was stale
  derived bounds. Empty-when-no-labels behavior is unchanged (the honest "no object info" default).

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.9.0

## 0.8.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.8.1

## 0.8.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [[`39ede6e`](https://github.com/ChestnutLabs/gcode-preview/commit/39ede6ebc0a1ba594a391f1b33db2bdf3445d414), [`1c15c5e`](https://github.com/ChestnutLabs/gcode-preview/commit/1c15c5ea38f69aba99478cec60e4a0af28b9cae4)]:
  - @chestnutlabs/toolpath-core@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.6.0

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/toolpath-core@0.5.0

## 0.4.0

### Minor Changes

- [#258](https://github.com/ChestnutLabs/gcode-preview/pull/258) [`3f06e5b`](https://github.com/ChestnutLabs/gcode-preview/commit/3f06e5b7b6926daaad4290b29c577a380c9e10df) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat: evidence-based non-extrusion detection — recognize header-less real CNC/laser files ([#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  The phase-3 CNC/laser detectors were tuned on synthetic fixtures and matched **none** of the real
  public samples (LaserGRBL, LinuxCNC, GRBL CAM output) — real controller output usually has **no
  generator header** and writes commands **mid-line** and **concatenated** (`s3400 m3`, `g1z-.1`).

  Detection is now **evidence-scored**, not banner-only:
  - A shared `scoreEvidence` extractor strips comments (so `(M3)` / `; LinuxCNC` in a comment can't
    create a false marker) and matches commands as words anywhere on a line.
  - **GRBL laser** — LightBurn / `$32=1`, **or** the header-less form: a tool-on command (`M3`/`M4`) with
    `S` power and **no Z-plunge** (lasers are planar).
  - **GRBL / generic mill** — `M3` spindle that **plunges into negative Z** with no extrusion (a milling
    fingerprint that separates it from a planar laser); banner optional.
  - **LinuxCNC** — explicit header, **or** RS274NGC **O-word** subroutines/flow (`o100 sub`).
  - Extrusion detection tightened to `E` on a **motion line**, so LinuxCNC `M67 E0 Q…` analog laser power
    is no longer mistaken for FDM.

  Real-file result: **0/6 → 3/6 detected, each with the correct machine class** (laser→laser, mill→mill,
  LinuxCNC→linuxcnc); the misses are honest — files with a commented-out or absent spindle carry no
  tool-state to infer. Still **experimental tier** (claims reported `inferred`) — detection working on
  real files is one input; semantic ground truth (does our `Cut` = actual cutting, `S` scale) still wants
  a real machine or a trusted reference.

- [#253](https://github.com/ChestnutLabs/gcode-preview/pull/253) [`13fd5c6`](https://github.com/ChestnutLabs/gcode-preview/commit/13fd5c61d730428a7f7e73c28cf3cc9c48e68c19) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat: non-extrusion dialect families + validation tiers (DD-012 phase 3, [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  Adds controller detection and the **validation-tier honesty mechanism** for CNC/laser toolpaths:
  - New dialects (`@chestnutlabs/gcode-dialects`): **GRBL laser** (LightBurn / `$32` laser mode / `M4`+`S`),
    **GRBL mill** and **LinuxCNC** (`M3` spindle, `%`/banner envelopes). Registered in the batteries worker.
  - Each dialect adds provenance (`cnc.controller`, `cnc.machineClass`, `cnc.toolPowerLabel`) and a
    **validation tier** (`cnc.validationTier`). Per DD-012 D6: an **experimental** dialect reports its
    non-extrusion claims (`cutMoves` / `toolPower` / `cannedCycles`) as **`inferred`** (never `known`),
    with a `cnc-dialect-experimental` disclosure — and only for claims the file actually made (an unused
    feature is never fabricated).
  - **All launch dialects ship `experimental`** (synthetic fixtures only). A single `tier: 'validated'`
    flip per controller promotes its claims to `known` once confirmed on real hardware (DD-012 §8/§15).

  Geometry is untouched (dialects only annotate/label). FDM detection is unaffected — CNC dialects do
  not match FDM output.

- [#262](https://github.com/ChestnutLabs/gcode-preview/pull/262) [`3e244ae`](https://github.com/ChestnutLabs/gcode-preview/commit/3e244aee86463f2a8c030b3793d3bb2dd462e3a9) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(dialects): promote grbl-laser experimental → validated on hardware evidence ([#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  First hardware-validation pass (DD-012 D8): a real GRBL/LightBurn diode-laser run — 6161 moves incl.
  fill + offset-fill, full 0–1000 `S` power ramp — confirmed machine-class detection, the Cut-vs-rapid
  split, and the `toolPower` channel against the physical cut (all claims ✓). `grbl-laser` is flipped
  `experimental → validated`: for laser files its `cutMoves`/`toolPower` claims now report **`known`**
  instead of `inferred`, and the `cnc-dialect-experimental` warning is no longer emitted.

  Scope is per-controller: `grbl-mill` and `linuxcnc` remain `experimental` (claims stay `inferred`)
  until a run on real CNC hardware. Evidence recorded in `docs/design/DD-012-hardware-validation-log.md`.

### Patch Changes

- Updated dependencies [[`1029580`](https://github.com/ChestnutLabs/gcode-preview/commit/10295803839816adaed224c48eba1f74374c0c2a), [`8fec7c3`](https://github.com/ChestnutLabs/gcode-preview/commit/8fec7c3622cd2a6d6d57b43d7866cfea1cb71e09)]:
  - @chestnutlabs/toolpath-core@0.4.0

## 0.3.0

### Minor Changes

- [#222](https://github.com/ChestnutLabs/gcode-preview/pull/222) [`39348de`](https://github.com/ChestnutLabs/gcode-preview/commit/39348de9ce68717e71516f9acaccd475139983ba) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Extract **filament used + the slicer's print-time estimate** into `DialectMetadata` ([#183](https://github.com/ChestnutLabs/gcode-preview/issues/183)). Two new
  optional, capability-honest fields (absent when the slicer doesn't emit them):
  - `filamentUsage` — total filament `lengthMm` / `volumeCm3` / `weightG`.
  - `printEstimate` — the slicer's own print-time `seconds` (+ `mode` label), the trustworthy figure for
    a time readout / time scrub versus a kinematic estimate.

  Parsed per-slicer from G-code comments: **PrusaSlicer** (`filament used [mm|cm3]`,
  `total filament used [g]`, `estimated printing time (normal mode)`), **Orca/Bambu** (same filament
  totals + `total estimated time:` / `model printing time:`), and **Cura** (`;Filament used: <m>m`,
  `;TIME:<seconds>`). Additive; no IR/geometry change.

- [#228](https://github.com/ChestnutLabs/gcode-preview/pull/228) [`2d2b32b`](https://github.com/ChestnutLabs/gcode-preview/commit/2d2b32b836b296f2fac460073df10a7796596e9f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Populate the `MoveKind.Wipe` bit from slicer wipe brackets (DD-016 phase 1, [#182](https://github.com/ChestnutLabs/gcode-preview/issues/182)).

  The `Wipe`/`Seam` kind bits were reserved but never set. Wipe's only reliable signal is a
  slicer comment (`;WIPE_START`/`;WIPE_END`), which the DD-005 sink invariant bars the annotation
  layer from turning into `kind`. DD-016 resolves this with a **narrow, additive** sink amendment:
  - `AnnotationSink.addMoveKind(segStart, segEnd, kindBits)` — allow-listed to `Wipe`/`Seam` only,
    additive (ORs the bit, never clears or reclassifies a move); non-allow-listed bits are dropped
    with a bounded warning.
  - The PrusaSlicer and Orca/Bambu adapters detect `;WIPE_START`/`;WIPE_END` and mark the bracketed
    segments as `Wipe`.
  - New capabilities: `wipeMoves` (`known` when a bracket was parsed, else `unavailable` — never
    fabricated) and `seamMoves` (always `unavailable`; seam has no per-move G-code signal).

  Golden-safe: the base Extrude/Travel classification is unchanged, so the golden-equivalence gate
  (kind masked to `Extrude|Travel`) is byte-identical; only the additive `wipeMoves`/`seamMoves`
  capability lines were regenerated in the native goldens. No IR schema change, no new dependency.
  Renderer visibility for wipe moves lands in phase 2.

### Patch Changes

- Updated dependencies [[`39348de`](https://github.com/ChestnutLabs/gcode-preview/commit/39348de9ce68717e71516f9acaccd475139983ba), [`d161e80`](https://github.com/ChestnutLabs/gcode-preview/commit/d161e802e36cc87fa27848ceef9d68cd45628760), [`82bd7ae`](https://github.com/ChestnutLabs/gcode-preview/commit/82bd7ae7f76e742767719d8efa11173a6548fc03)]:
  - @chestnutlabs/toolpath-core@0.3.0

## 0.2.0

### Patch Changes

- Updated dependencies [[`1c2e5b0`](https://github.com/ChestnutLabs/gcode-preview/commit/1c2e5b031845630a6f82501de51e1ae902d52559), [`11c75bd`](https://github.com/ChestnutLabs/gcode-preview/commit/11c75bd540c1490f888ec9ecee64814cafb25156)]:
  - @chestnutlabs/toolpath-core@0.2.0

## 0.1.0

### Minor Changes

- [#141](https://github.com/ChestnutLabs/gcode-preview/pull/141) [`c26879f`](https://github.com/ChestnutLabs/gcode-preview/commit/c26879f4148b77e5e9070bc2ee421a265c9571d3) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - First published line of the Chestnut Labs G-code Preview stack (`v0.1.0`, DD-008): worker-based
  `.gcode` / `.gcode.3mf` parsing into a versioned `ToolpathIR`, cross-vendor dialect annotation
  (PrusaSlicer, Orca/Bambu, Cura, Klipper, Marlin, RepRap-flavor), a Three.js renderer with layer
  clipping, scrub, tubes, build plates and the honest live-progress overlay, a framework-neutral
  preview controller, and first-class Vue/React/Svelte adapters with capability parity.

### Patch Changes

- Updated dependencies [[`c26879f`](https://github.com/ChestnutLabs/gcode-preview/commit/c26879f4148b77e5e9070bc2ee421a265c9571d3)]:
  - @chestnutlabs/toolpath-core@0.1.0
