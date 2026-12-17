# @chestnutlabs/gcode-parser

## 0.26.0

### Minor Changes

- [#663](https://github.com/ChestnutLabs/gcode-preview/pull/663) [`612ad5c`](https://github.com/ChestnutLabs/gcode-preview/commit/612ad5c4e0e69e47f34a8f06342197e9d988207b) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Each plate in a `.gcode.3mf` now carries the slicer's plate number and, when the user named it, its name. `PlateEntry` (containers), `PlateSummary` (toolpath-core) and so `metadata.plates.list` and the preview's `state.plates.list` gain `number?: number` (the N of `Metadata/plate_N.gcode`; leading zeros dropped; absent when the digits are not a safe integer) and `displayName?: string` (`plater_name` from `Metadata/model_settings.config`, at most 256 characters; absent when the file has none). `name` and `index` are unchanged. The config read is bounded like `project_settings.config` (`maxMetadataBytes`, the shared expansion budget); an unreadable or oversized one adds a warning and no names. A config read (this one or `project_settings.config`) is also skipped, with a `metadata-truncated` warning, when its size plus the largest plate would exceed what is left of `maxExpandedBytesTotal`, so a tight caller budget can no longer make the plate stream fail because of a cosmetic config (the settings and the names are then absent for that open). None of these fails the open or the plate read. Additive: no adapter change, every framework already exposes `state.plates`.

- [#640](https://github.com/ChestnutLabs/gcode-preview/pull/640) [`ab8d671`](https://github.com/ChestnutLabs/gcode-preview/commit/ab8d6717a00c0f241a9353f20b02cad048e28892) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Parse warnings can carry `params`: the numbers and names in their message, so you can write your own (for example, translated) text without parsing the English `message`. Five codes have them: `canned-cycle-repeat-limit` (`l`, `limit`, `left`, `repeats`), `unsupported-command` (`command`), `pen-state-conflict` (`trigger`), `line-too-long` (`length`, `limit`) and `layers-partially-inferred` (`paths`). `WARNING_PARAM_KEYS` in `@chestnutlabs/toolpath-core` lists them. A code that repeats is still reported once: `params` describe its first occurrence, as `message` and `srcByte` already do. `params` is a new optional field, and warnings without it are unchanged. Code that deep-compares whole warning objects will see the extra key on these five codes.

### Patch Changes

- [#631](https://github.com/ChestnutLabs/gcode-preview/pull/631) [`19282cd`](https://github.com/ChestnutLabs/gcode-preview/commit/19282cd469fe9fe2f4633b9578f29039c8df5987) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `parseInThread()` now releases its parse session on every exit, including when the parse rejects, is aborted, or `onProgress` throws. Before, nothing disposed the session it created.

- [#633](https://github.com/ChestnutLabs/gcode-preview/pull/633) [`0627cad`](https://github.com/ChestnutLabs/gcode-preview/commit/0627cad935a318746efbe4d08d92c6795eb7fd6f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `PenOptions`, the type of `parseOptions.pen` for pen plotters, is now exported from `@chestnutlabs/gcode-parser`, so you can import it by name: `import type { PenOptions } from '@chestnutlabs/gcode-parser'`.

- [#651](https://github.com/ChestnutLabs/gcode-preview/pull/651) [`26b2fb0`](https://github.com/ChestnutLabs/gcode-preview/commit/26b2fb09a8525504449534b3df6c708d7e7d5f0d) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Documents that `parseOptions.pen.z.downAtOrBelow` is always in millimetres, including for a `G20` (inch) file.

  The threshold is compared with the converted Z, so a file that works in inches still needs the threshold in
  millimetres: for a pen that is down at 0.05 in, pass `1.27`, not `0.05`. This release only adds the option's doc
  comment, a line in the motion coverage page, and a test that pins this. Parsing behaviour is unchanged.

- Updated dependencies [[`d1a8c65`](https://github.com/ChestnutLabs/gcode-preview/commit/d1a8c65fade627e1af9a0319734cf9464f892ee8), [`612ad5c`](https://github.com/ChestnutLabs/gcode-preview/commit/612ad5c4e0e69e47f34a8f06342197e9d988207b), [`4a9686d`](https://github.com/ChestnutLabs/gcode-preview/commit/4a9686d7a0e167be74c29fa17da972fa62c10b4d), [`ab8d671`](https://github.com/ChestnutLabs/gcode-preview/commit/ab8d6717a00c0f241a9353f20b02cad048e28892)]:
  - @chestnutlabs/toolpath-core@0.26.0
  - @chestnutlabs/gcode-dialects@0.26.0
  - @chestnutlabs/gcode-containers@0.26.0
  - @chestnutlabs/gcode-bgcode@0.26.0

## 0.25.0

### Minor Changes

- [#617](https://github.com/ChestnutLabs/gcode-preview/pull/617) [`550aa30`](https://github.com/ChestnutLabs/gcode-preview/commit/550aa307677d29ed348241af764e3d5511661590) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too ([#611](https://github.com/ChestnutLabs/gcode-preview/issues/611)).
  - **`classifyError(error)`** (from `@chestnutlabs/gcode-preview-core` or `@chestnutlabs/toolpath-core`) takes a thrown error, `state.error`, a parse `stopReason` or a bare code, and returns `{ code, category, inputRefusal }`. The categories are `empty`, `damaged`, `unsupported`, `encrypted`, `too-large`, `memory-budget`, `cancelled` and `fault`. It goes by the `code` only, and an unknown code is a `fault`. `ERROR_CODES` and `ERROR_CODE_CATEGORY` list every code. Codes and categories may grow in a minor release, so keep a default branch.
  - **A limit that keeps a partial toolpath is not a refusal.** `E_LIMIT_BUFFER_BYTES` and `E_LIMIT_SEGMENTS` classify with `inputRefusal: false`.
  - **Disclosure records.** `state.disclosures` holds the disclosure as `{ code, params }` records (`decimated`, `non-finite-skipped`), next to the unchanged `state.disclosure` text. Every adapter delivers them: React `onDisclosure(text, records)`, Vue `@disclosure` (text, records), the Web Component's `disclosure` event `detail.records`, and Svelte's new `disclosures` event. `getRenderStats()` adds `disclosureRecords` (`pool-serial-tubes`, `tubes-lines`) next to `disclosures`.

  Behaviour changes:
  - `BudgetExceededError` now has `code: 'E_LIMIT_BUFFER_BYTES'`.
  - An `E_WORKER_CRASHED` message now reads what the browser reported, or `worker crashed: the browser gave no detail`, instead of `worker crashed: [object Event]`. The browser's event is on `error.cause`.

- [#621](https://github.com/ChestnutLabs/gcode-preview/pull/621) [`8dfef50`](https://github.com/ChestnutLabs/gcode-preview/commit/8dfef50a02eeb97dae107aa024aff827d146ba6a) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - New `@chestnutlabs/gcode-parser/in-thread` entry: parse on the calling thread with everything the worker has,
  meaning all dialects, `.gcode.3mf`, `.bgcode` and `{plate}`.
  - `parseInThread(bytes, options)` resolves with the same `{ ir, stats, metadata }` as a worker parse. Pass
    `signal` to cancel (rejects with `CancelledError`) and `onProgress` for progress.
  - `createInThreadWorker` is a stand-in for the parse worker. Pass it where a worker factory is accepted, for
    example `renderStill(bytes, { createWorker: createInThreadWorker })`. Hosts whose bundler can't emit our worker
    file, or that have no `Worker` at all, now get thumbnails for `.gcode.3mf` and `.bgcode` too.
  - `createBatteriesHandlerOptions()` returns the built-in adapter set, for a custom worker built with
    `createWorkerHandler`.

  The worker and the in-thread path now share one adapter list, so their results are the same: same limits, metadata,
  warnings, plate handling and error codes. Two differences: in-thread, a `Uint8Array` input is not emptied, so you
  can parse the same bytes again; and the parse shares the thread, so keep the default worker in interactive pages.
  The default worker's output is unchanged.

- [#619](https://github.com/ChestnutLabs/gcode-preview/pull/619) [`7cc3834`](https://github.com/ChestnutLabs/gcode-preview/commit/7cc38349bda15d0ed0dfe187f075cc6a0feac97e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - - **Pen plotters can draw as cuts.** A pen lifted by a hobby servo (`M280 P0 S30`) or by Z was drawn as travel, so the
  preview showed no drawing and `bounds` was empty. Tell the parser which values mean "pen down" with
  `parseOptions.pen`: `{ servo: { pin?, downAngles: [min, max] } }` or `{ z: { downAtOrBelow } }`. Pen-down feed moves
  become `Cut` and count in `bounds`; the plunge, the lift and every `G0` stay travel. With the option set, a matching
  `M280` is no longer reported as `unsupported-command`, and the new `penState` capability is `known` once the file
  moves the pen, `unavailable` otherwise (one `pen-state-no-match` info warning).
  - Nothing is guessed. Without `pen` the parse is unchanged, including `M280` as an unsupported command. The Z rule is
    off from the first sign of an FDM or spindle file (an `E` that moves the filament, `M3`/`M4`, `M82`/`M83`, `G92` with `E`, or
    `M104`/`M109`/`M140`/`M190`) and never applies to a move carrying `E`, so FDM files read the same with the option set. A start that shows FDM codes only after a pen-down move (a Klipper `PRINT_START` macro with no `M83`/`M104` before the first move, or custom start G-code) cannot be told apart in advance: the strokes already drawn stay `Cut`, but `penState` is `inferred`, those strokes do not make `cutMoves` known, and one `pen-state-conflict` warning gives the segment count and the byte of the code that gave it away. A malformed `pen` throws `E_PARSE_OPTION`.

### Patch Changes

- [#632](https://github.com/ChestnutLabs/gcode-preview/pull/632) [`a78b8a4`](https://github.com/ChestnutLabs/gcode-preview/commit/a78b8a481f686539664887efabebb3c50f0df7b0) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - The geometry worker pool now reports a readable reason when a worker fails, and no longer leaks workers when one fails to start.
  - A worker error Event used to show up as `pool→serial-tubes: [object Event]`. It now reads what the browser reported when the worker script throws (for example `Uncaught RangeError: … (blob:…:1)`), or `the browser gave no detail` when the event carries nothing, which is what Chromium reports for a CSP block or a missing worker file. The original event is kept as `error.cause`. The same wording helper now serves the parser's `E_WORKER_CRASHED` message (internal, not part of the supported API).
  - If worker number k failed to start (for example a factory that throws on its k-th call, or a host that refuses more workers), the k-1 workers already created stayed running. They are now terminated, which also revokes their blob URLs, and the original error is rethrown.

- [#628](https://github.com/ChestnutLabs/gcode-preview/pull/628) [`c8614dd`](https://github.com/ChestnutLabs/gcode-preview/commit/c8614dd36be9c028471f343296b74a5b59b5b06c) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `maxProgramIterations` now bounds the whole file: canned-cycle `L` repeats and O-word loops draw from one shared
  budget, one unit per `L` repeat. Before, each `L` was capped on its own, so a handful of `L1000000000` lines could run
  the parse up to its segment ceiling. A cycle whose `L` is more than what is left repeats only that many times (at least
  once) and reports `canned-cycle-repeat-limit`. Files without `L` repeats or O-word loops parse exactly as before.

  The `canned-cycle-repeat-limit` code is unchanged, but its message text changed. It was
  `L1000000000 exceeds the program iteration limit 50; the cycle repeats 50 times.` and is now
  `L1000000000 exceeds the program iteration budget (limit 50, 50 left); the cycle repeats 50 times.` (or
  `(limit 4, none left); the cycle runs once.`). Match on the code, not the text.

- Updated dependencies [[`fbc113b`](https://github.com/ChestnutLabs/gcode-preview/commit/fbc113bff4847d6956559f9a0c273950cac94f15), [`550aa30`](https://github.com/ChestnutLabs/gcode-preview/commit/550aa307677d29ed348241af764e3d5511661590), [`4d37541`](https://github.com/ChestnutLabs/gcode-preview/commit/4d37541f51faea81685ca7332192a4c0aa023232), [`a78b8a4`](https://github.com/ChestnutLabs/gcode-preview/commit/a78b8a481f686539664887efabebb3c50f0df7b0), [`aabeb4b`](https://github.com/ChestnutLabs/gcode-preview/commit/aabeb4b5f0470023111e461d2047e0ae3960d202)]:
  - @chestnutlabs/gcode-containers@0.25.0
  - @chestnutlabs/toolpath-core@0.25.0
  - @chestnutlabs/gcode-bgcode@0.25.0
  - @chestnutlabs/gcode-dialects@0.25.0

## 0.24.0

### Patch Changes

- [#595](https://github.com/ChestnutLabs/gcode-preview/pull/595) [`dc4387f`](https://github.com/ChestnutLabs/gcode-preview/commit/dc4387f5361807fed66d9870294fa7400afd1079) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Canned drilling cycles now honour their `L` repeat count.
  - **`L` repeats the hole.** `G81`/`G82`/`G83` with `L3` drill three holes instead of one, on a `G81 ... L3` line and on a bare `X`/`Y` repeat line alike. Under `G91` each repeat steps by the `X`/`Y` increment, giving a row of holes; under `G90` the same hole is drilled again in place. A start height below the `R` plane still rises to `R` only once.
  - **A bad `L` draws the cycle once and says so.** `L0`, a negative `L` or a fraction such as `L1.5` raises the new `canned-cycle-bad-repeat` warning. A fraction used to be cut down silently.
  - **A huge `L` is bounded.** An `L` above `maxProgramIterations` (default 1,000,000) repeats that many times and raises `canned-cycle-repeat-limit`, so a single cycle line cannot spin the parser. The parser's segment and memory limits still bound the whole file.

- [#596](https://github.com/ChestnutLabs/gcode-preview/pull/596) [`adae623`](https://github.com/ChestnutLabs/gcode-preview/commit/adae6230cda908bc20d95e9b5d3036b5298d871f) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Errors now keep the original error, and `E_RENDERER_LOAD` says whether the 3D renderer failed to load or to start.
  - **`cause`.** `state.error`, the `error` and `parse-error` events and a failed `parse()` outcome now carry
    `cause` when there is an underlying error, on every adapter's callback and event too. For example, the browser's
    `SecurityError` behind `E_WORKER_CREATE_FAILED`, the error the WebGL renderer threw behind `E_RENDERER_LOAD`, or
    the renderer's `RangeError` behind `E_CONTROL_REJECTED`. Check `error.cause?.name` instead of matching on
    `message`. `cause` is for reading, not persisting: `structuredClone(state)` throws `DataCloneError` when a cause
    can't be copied. Errors with no underlying error have no `cause` key.
  - **`reason` on `E_RENDERER_LOAD`.** `'load'` means the renderer's code could not be downloaded (offline, or a
    stale deploy): reloading can help. `'start'` means it downloaded but could not start, usually because there is no
    WebGL: fall back to `renderer: { mode: '2d' }`. The code is still `E_RENDERER_LOAD`, so existing checks keep
    working.
  - **`E_POST_FAILED`** from `GcodeParseSession` now carries the browser's error (for example `DataCloneError`) on
    `error.cause`, as `E_WORKER_CREATE_FAILED` already did.
  - New exported types: `PreviewError` and `RendererFailureReason`, re-exported by every adapter.
  - **If your tests compare errors exactly:** an assertion like `expect(state.error).toEqual({ code, message })` now
    fails whenever a `cause` or `reason` is present. Use `toMatchObject({ code, message })`, or compare `.code` and
    `.message`.

- [#593](https://github.com/ChestnutLabs/gcode-preview/pull/593) [`7b459c8`](https://github.com/ChestnutLabs/gcode-preview/commit/7b459c8e0ec13fd9bed21c88b9fe2026fbb1cffb) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A parse whose input throws now keeps the parse event contract (every `parse-started` is followed by exactly one
  terminal event, then `parsing: false`).
  - **Core:** `controller.parse(null)` (or `undefined`, or a primitive) used to throw before any event and leave
    `state.parsing` `true` for good. It now emits `parse-started` (0 bytes) and `parse-error` with code `E_UNKNOWN`
    (`parse input must be a Uint8Array, ArrayBuffer or File (got null)`), resolves `{ ok: false, error }` and resets
    `parsing`. That includes a string: no adapter's types allow one, but from plain JavaScript a string used to be
    sent to the parse worker, and it is now refused the same way. An input whose size cannot be read reports `parse-started` with 0 bytes instead of throwing.
  - **Parser:** an input whose `getReader` getter throws used to leave `GcodeParseSession` busy, so every later
    `parse()` failed with `E_BUSY` until `dispose()`. It now rejects with `E_POST_FAILED` (as a failed `postMessage`
    does, [#453](https://github.com/ChestnutLabs/gcode-preview/issues/453)) and the session stays usable.

- [#553](https://github.com/ChestnutLabs/gcode-preview/pull/553) [`c502ad7`](https://github.com/ChestnutLabs/gcode-preview/commit/c502ad7666684f9bb6d77df6ce34f5214ac4bafa) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Arcs and drilling cycles that cannot be drawn exactly as written are now reported in the parse warnings instead of being quietly reshaped. A `G2`/`G3` with an `R` smaller than half the chord (`arc-radius-too-small`; LinuxCNC rejects it, the parser draws a half circle), an `R` arc whose start and target are the same point (`arc-radius-degenerate`; there is no centre), an I/J/K arc whose target is not on the circle through its start (`arc-end-off-circle`; the arc spirals), and a `P` turn count other than 1 (`arc-turns-ignored`) each raise a warning. `G81`/`G82`/`G83` raise `canned-cycle-missing-word` when Z or R was never given (0 is used) and `canned-cycle-plane` in `G18`/`G19`, where the cycle still drills along Z.

  One geometry fix: under `G91` a canned-cycle `Z` is now measured from the `R` plane, as in LinuxCNC, rather than from the current Z. `G90` cycles are unchanged. The bundled `mach3` demo gains the `arc-radius-too-small` warning (its `G02 … R0.255` arcs are shorter than half their chord); its geometry is unchanged.

- [#569](https://github.com/ChestnutLabs/gcode-preview/pull/569) [`4713f01`](https://github.com/ChestnutLabs/gcode-preview/commit/4713f01671cf2487d2d85e4046c22fc3c9d2fcd1) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A canned cycle (`G81`/`G82`/`G83`) now starts with LinuxCNC's preliminary Z move: when the current Z is below the R plane, the tool first rapids straight up to R at the old XY, and only then rapids to the hole. Before, the parser rapided across at the low Z and climbed afterwards, so the drawn travel crossed the part below the clear plane. The extra segment is a travel move and appears only when the start Z is below R; a cycle that starts at or above R is drawn exactly as before, and later holes of a cycle never get it. A line-number prefix no longer hides a text-argument line: `N10 M117 Printing (50%` does not raise `unbalanced-paren-comment`, like the same line without `N10`. Nothing in the bundled test corpus changes (it contains no canned cycles).

- [#585](https://github.com/ChestnutLabs/gcode-preview/pull/585) [`eb6b74c`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6b74c0f9a8a7b0e28060d672d1021dab2a63d5) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Inch files (`G20`) now draw at their real size. **IR coordinates are always mm; `header.units` is the file's
  declaration.**
  - **Before:** after a `G20` the header said `units: 'in'`, but the coordinates stayed in inches and nothing scaled
    them, so an inch file drew 25.4× too small on a millimetre bed.
  - **Now:** the parser multiplies every length word read under `G20` by 25.4: `X`/`Y`/`Z`, arc `I`/`J`/`K` and `R`,
    canned-cycle `R`/`Z`/`Q`, `G92` and `G10` offsets, the feedrate (in/min becomes mm/min) and `E`, as Marlin does.
    `P`, `L`, `S` and `T` are not lengths and are unchanged.
  - `G20`/`G21` apply to the whole line they are on (`G0 X1 G20` is an inch move) and can switch mid-file; only the
    words read under `G20` are converted.
  - RS274NGC `#` parameters are converted where they are used. `[#5420](https://github.com/ChestnutLabs/gcode-preview/issues/5420)`–`[#5422](https://github.com/ChestnutLabs/gcode-preview/issues/5422)` return the position in the program's
    units, as LinuxCNC does.
  - A `G20` file carries one `units-converted` warning with severity `info`. A word that fits in inches but is too
    big for the IR once converted is dropped with the usual `number-out-of-range` warning.
  - Inch arcs are flattened into ~0.5 mm segments, like mm arcs. The old inch-only ×25 segment factor is gone.
  - If you labelled sizes or coordinates with `header.units`, label them mm: the numbers are millimetres for every file.
  - A `G20` or `G21` inside message text (`M117 Printing G20 part`, `M118`, `M486`, Klipper `RESPOND`) is text: it
    does not switch units.

  Millimetre files are unchanged: every file in the test corpus except the two inch files parses to the same IR.

- [#562](https://github.com/ChestnutLabs/gcode-preview/pull/562) [`118f0b3`](https://github.com/ChestnutLabs/gcode-preview/commit/118f0b398ee7bd1afa2160ffbb3081fe4ff194a9) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Three parser corrections. A `;` inside a `( … )` comment no longer starts the `;` comment that `onComment` reports: `G1 X1 (a;b) ; real` now reports ` real`, the same split the lexer makes. An unclosed or nested `(` comment now raises one `unbalanced-paren-comment` warning per file (LinuxCNC rejects both; the parse carries on as before, and lines that start with a multi-letter command word such as Klipper `EXCLUDE_OBJECT_START NAME=cube_(1` are not checked). Under `G91`, a canned cycle's `R` and `Z` are now sticky numbers: a later `G81`/`G82`/`G83` block, or a bare `X`/`Y` repeat, that leaves one out applies it again from its own current Z instead of reusing the first block's absolute plane. This differs with `G99` (retract to the R plane), and with `G98` only when the R plane is above the start Z; `G90` cycles are unchanged except for the G98 retract below. A `G98` cycle now retracts to the higher of the start Z and the R plane, as LinuxCNC does (it used to drop back to the start Z even when R was above it). A G91 cycle whose R (or Z) was never given reads it as 0 in the active distance mode, so the R plane is the current Z (the missing-word warning still fires). Lines starting with `M117`, `M118` or `M486` (any case) and with a multi-letter command word keep their parentheses as text: no warning, and `onComment` splits at the first `;` as before. Nothing in the bundled test corpus changes geometry.

- [#544](https://github.com/ChestnutLabs/gcode-preview/pull/544) [`deed06d`](https://github.com/ChestnutLabs/gcode-preview/commit/deed06daa26391b8f01e4671bf660deca1dac4a5) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A `( … )` comment on an ordinary G-code line is now ignored, as it already was on lines that use `#` parameters or `[ ]` expressions. Before, `G1 X1 Y1 (then G1 X99)` also moved to X99 and read any letter inside the parentheses as a command or axis word, which affected Fanuc, Mach and LinuxCNC files that annotate moves. An unclosed `(` comments out the rest of the line, and a `;` inside the parentheses no longer cuts the line short. This also fixes two related cases: a comment placed straight after the command word (`G1 (fast) X1`, `M486 (label) S1`) used to drop the whole command, and a comment-only line such as `(T2 D=6)` used to run a tool change. Files without parentheses parse exactly as before.

  Also: `limits.maxInputBytes` above 4 294 967 295 (2^32 - 1) now throws `E_PARSE_OPTION`, because source byte offsets are stored in 32 bits and a larger input would wrap them.

- [#585](https://github.com/ChestnutLabs/gcode-preview/pull/585) [`eb6b74c`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6b74c0f9a8a7b0e28060d672d1021dab2a63d5) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Fixed: an R-format arc whose radius is below half the chord now draws the forced half circle instead of one
  straight chord. The parser raises such a radius to half the chord (`arc-radius-too-small`), but rounding could make
  the arc's geometry slightly negative, and the arc was then drawn as a single straight line, for example
  `G0 X0 Y0` / `G3 X-16.51 Y3.81 R-1`. Every file in the test corpus parses to the same IR as before.

- [#560](https://github.com/ChestnutLabs/gcode-preview/pull/560) [`782f058`](https://github.com/ChestnutLabs/gcode-preview/commit/782f0587bd9ffd9eec3911b170bfd825cca8af08) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Three fixes to how the parser handles streams, workers and containers. When a streamed parse ends early (a limit is hit, it is cancelled, or the source fails), the parser now cancels the source stream instead of leaving it producing data nobody reads. A `GcodeParseSession` built around a single `Worker` instance (not a factory) used to hang forever on the next `parse()` after that worker was terminated by the cancel backstop, a crash or `dispose()`; it now rejects with `E_WORKER_TERMINATED`, and sessions built with a worker factory still start a fresh worker as before. A container `plate` that is not a whole number (`NaN`, `1.5`) is now refused with `E_CONTAINER_NO_PAYLOAD` instead of reaching the container. Parsed output of the bundled test corpus is unchanged.

- [#602](https://github.com/ChestnutLabs/gcode-preview/pull/602) [`e5c9013`](https://github.com/ChestnutLabs/gcode-preview/commit/e5c9013b62087cef3a71cb54d3f9671c44f565f1) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Message text and Klipper commands no longer move the preview or change its colours.
  - **Words inside message text are text.** A line such as `M117 Homing G28`, `M118 … G91`, `M117 F9000 fast` or
    Klipper's `RESPOND MSG="G28 done"` used to home the head, switch to relative moves or change the feedrate in the
    preview. These lines are now messages only. This also covers the SD-card file-name codes `M23`, `M28`, `M32`, `M33`
    and `M928`.
  - **Klipper object names no longer change the tool.** `EXCLUDE_OBJECT_START NAME=part2` was read as a tool change to
    T2, so in tool colour mode the rest of the object took another tool's colour. `RESPOND MSG=at X50` no longer adds a
    move. Object exclusion still works as before.
  - **A plain Klipper file is no longer reported as a parametric program.** The `[` in
    `EXCLUDE_OBJECT_DEFINE … POLYGON=[[…]]` used to set `capabilities.parametricProgram` to `'known'` and add
    `rs274-bad-expression` warnings. Such a file now reports `'unavailable'` with no such warning, which is what it is.
  - `M486` keeps its object index and count (`S`, `T`, `P`, `U`, `C`), and the name after `A` is text:
    `M486 S2 A"part G28"` starts object 2 and does not home.

- [#571](https://github.com/ChestnutLabs/gcode-preview/pull/571) [`5f43b93`](https://github.com/ChestnutLabs/gcode-preview/commit/5f43b93abd7ddc5f167d9a14824d00605aed63b7) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A worker that can't be created no longer leaves the preview stuck on "parsing".
  - **The preview recovers.** If `createWorker` (or the default worker) throws, for example `SecurityError` under a strict
    Content Security Policy, the preview used to emit `parse-started`, throw out of `parse()`, and stay at
    `parsing: true` with no `parse-error`. It now emits `parse-error` with code `E_WORKER_CREATE_FAILED`, sets
    `state.error`, and returns to `parsing: false`. The next `parse()` tries to create the worker again. All four
    adapters inherit this.
  - **Error shape change for `GcodeParseSession` and `renderStill` callers.** `session.parse()` and `renderStill()` now
    reject with a `ParseSessionError` whose `code` is `E_WORKER_CREATE_FAILED`, instead of the raw error the factory
    threw. The message keeps the original text (`could not start the parse worker: <original message>`), and the
    original error is on `error.cause`. **If you match on the original error, for example `err.name === 'SecurityError'`,
    read `err.cause.name` instead.** `session.parse()` no longer throws synchronously in this case.

- Updated dependencies [[`8f6e5d2`](https://github.com/ChestnutLabs/gcode-preview/commit/8f6e5d2ed32a05d04defcb4586e40970833b6439), [`94d51f3`](https://github.com/ChestnutLabs/gcode-preview/commit/94d51f3b8c19a009ecf41f54180e3e0df8b4d39d), [`eb6b74c`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6b74c0f9a8a7b0e28060d672d1021dab2a63d5), [`6b03f42`](https://github.com/ChestnutLabs/gcode-preview/commit/6b03f4221e5f0a552959fbed7f85124203d42f57)]:
  - @chestnutlabs/gcode-bgcode@0.24.0
  - @chestnutlabs/gcode-dialects@0.24.0
  - @chestnutlabs/toolpath-core@0.24.0
  - @chestnutlabs/gcode-containers@0.24.0

## 0.23.0

### Patch Changes

- [#526](https://github.com/ChestnutLabs/gcode-preview/pull/526) [`3e133fd`](https://github.com/ChestnutLabs/gcode-preview/commit/3e133fd0e78f20d2cfdbbadd61b7fe4bb379abb1) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A G2/G3 arc whose points lie beyond the float32 range no longer hangs the parser. Segments dropped for an out-of-range stored position now count toward `maxSegments`, and an arc whose target or centre ± radius box is out of range is dropped whole, with the existing `number-out-of-range` warning, before any interpolation ([#525](https://github.com/ChestnutLabs/gcode-preview/issues/525)).

- [#524](https://github.com/ChestnutLabs/gcode-preview/pull/524) [`792c3e8`](https://github.com/ChestnutLabs/gcode-preview/commit/792c3e8e578f8e465ea48600871e442821e2b8de) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A G2/G3 arc that leaves out `I`, `J` (or `K` in G18/G19) now draws as an arc instead of a straight line.

  An omitted centre offset is 0, as in RS274NGC and Marlin, so `G3 X0 Y10 J5` is the half circle it looks like.
  Before, the missing word made the arc's segment count non-finite and the whole arc collapsed to one chord
  from its start to its target. An arc with no `I`/`J`/`K` and no `R` at all has no centre to draw from: it is
  drawn as a straight move to its target and the parse reports an `arc-missing-center` warning (once per file,
  with a count).

  You will only see a difference on files that omit an offset. In the bundled corpus that is `demo-3dbenchy`:
  3 arcs that were drawn as chords now draw as multi-segment arcs (3 more segments in total).

- [#521](https://github.com/ChestnutLabs/gcode-preview/pull/521) [`d171ad4`](https://github.com/ChestnutLabs/gcode-preview/commit/d171ad4f909ed8a333b2eff67ac3c656b6f3de34) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A G2/G3 arc with a negative `E` is no longer classified or drawn as an extrusion.

  A retract during an arc (for example a wipe-with-retract) was drawn as extruded material, while the same move
  written as a `G1` was already a retraction. Arcs now follow the same rule as straight moves: only a positive
  `E` extrudes. A negative or zero `E` arc is a travel move (a cut move while a spindle or laser is engaged).
  Its `E` value is kept on the segments.

  You will only see a difference on files that retract mid-arc. In the bundled corpus that is `demo-plant-sign`
  (689 arc segments) and `demo-screw` (2022 arc segments); their arc segments change from extrude to travel.

- [#521](https://github.com/ChestnutLabs/gcode-preview/pull/521) [`d171ad4`](https://github.com/ChestnutLabs/gcode-preview/commit/d171ad4f909ed8a333b2eff67ac3c656b6f3de34) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Invalid parse limits now throw instead of silently turning the limit off.

  Each `limits` field (`maxInputBytes`, `maxSegments`, `maxBufferBytes`, `maxLineLength`, `maxWarnings`,
  `maxProgramIterations`, `maxCallDepth`) must be a non-negative integer. Before, `NaN` switched the bound
  off, so a looping RS274NGC program such as `o1 while [1]` / `o1 endwhile` never returned. `Infinity`, a
  negative number, a fraction, `null` and a string were accepted too and gave no real bound.
  - **`Infinity` is no longer accepted as "unlimited".** It now throws like any other invalid value, the same
    break as the container caps in v0.21.1. If you passed `Infinity` to lift a bound, pass a large integer instead.
  - **What changes for you:** a bad value now throws a `ParseOptionError` with `code: 'E_PARSE_OPTION'` before
    any parsing starts. Through a parse session (the worker) the same code arrives on the rejection, and the
    session stays usable. There is no "unlimited" value; pass a large integer such as `Number.MAX_SAFE_INTEGER`
    if you really want a high bound.
  - **Unchanged:** a field that is left out or `undefined` keeps its default, and `0` is still allowed.
  - `ParseOptionError` is exported from `@chestnutlabs/gcode-parser`.

- [#540](https://github.com/ChestnutLabs/gcode-preview/pull/540) [`251e57f`](https://github.com/ChestnutLabs/gcode-preview/commit/251e57f6d38c231064792606b5a4bf44e1762b0c) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Hostile parametric (RS274NGC) programs can no longer keep the parser busy for hours. Work inside a loop or subroutine now counts against `maxProgramIterations` per test, argument, entered loop and 256 characters of text, not only per statement, so programs with many `elseif` branches, long conditions or many `call` arguments inside loops stop sooner with the existing `rs274-iteration-limit` warning. A plain loop still costs 2 units per pass, and code outside loops and subroutines is never counted. A loop whose body tests `if`/`elseif` conditions now uses more of the budget on each pass, so a long-running legitimate program close to the default limit of 1 000 000 can stop earlier than before; raise `maxProgramIterations` if it does.

  Also in this release:
  - A very long chain of `**` operators (about 20 000 terms, under the line-length cap) no longer overflows the stack and throws out of the parse. Past 64 levels the word, assignment or condition is dropped with `rs274-bad-expression`.
  - A comparison or logic operator (`GT`, `EQ`, `AND`, …) with a non-finite operand, such as `1/0 GT 5`, and a non-finite parameter index, such as `#[SQRT[-1]]`, now give `rs274-non-finite-value` and are treated as 0 instead of passing silently.
  - Assigning to `#0`, a negative parameter or a read-only system parameter (`[#5400](https://github.com/ChestnutLabs/gcode-preview/issues/5400)` and up) is ignored with the new `rs274-readonly-param` warning.
  - `ROUND` rounds halves away from zero, as LinuxCNC does: `ROUND[-2.5]` is now `-3` (it was `-2`).

- [#521](https://github.com/ChestnutLabs/gcode-preview/pull/521) [`d171ad4`](https://github.com/ChestnutLabs/gcode-preview/commit/d171ad4f909ed8a333b2eff67ac3c656b6f3de34) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Moves whose stored position would overflow no longer put `Infinity` into the toolpath.

  The parser already dropped a single number that is beyond float32 range (`number-out-of-range`). A value
  that is in range on its own could still overflow once it was stored as a position: adding relative (`G91`)
  moves together, or a far `G92` origin plus a far move, produced `Infinity` coordinates and an `Infinity`
  bounding box, with no warning.

  Now a segment whose start, end or extrusion amount is outside float32 range is dropped and reported with the
  same `number-out-of-range` warning (counted once per file, not once per segment). The machine position keeps
  advancing, so later moves that come back into range are still drawn. Ordinary files are unaffected.

  The same applies to retraction and colour-change (`M600`) markers: one at a position that overflows float32
  is dropped and reported with the same warning. The `retractions` / `colorChanges` arrays can therefore be
  shorter than before, and the `retractions` / `colorChanges` capability becomes `unavailable` if none remain.

- Updated dependencies [[`e31d45e`](https://github.com/ChestnutLabs/gcode-preview/commit/e31d45e17e3d706b1485f163051b47270b706379), [`e31d45e`](https://github.com/ChestnutLabs/gcode-preview/commit/e31d45e17e3d706b1485f163051b47270b706379), [`bf3513b`](https://github.com/ChestnutLabs/gcode-preview/commit/bf3513b67566cb597d2dd366e0f28c84660768a6), [`4d08cbc`](https://github.com/ChestnutLabs/gcode-preview/commit/4d08cbc86aa1672ebea6f9d312b376699db5ecf1)]:
  - @chestnutlabs/gcode-bgcode@0.23.0
  - @chestnutlabs/gcode-dialects@0.23.0
  - @chestnutlabs/gcode-containers@0.23.0
  - @chestnutlabs/toolpath-core@0.23.0

## 0.22.0

### Patch Changes

- [#489](https://github.com/ChestnutLabs/gcode-preview/pull/489) [`f805747`](https://github.com/ChestnutLabs/gcode-preview/commit/f8057473fdd72b906562ffe4c19f838e864a3a82) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `.gcode.3mf` plate thumbnails now reach the parse result. Bambu Studio and OrcaSlicer store each plate's
  preview as a PNG next to its G-code, and the parser ignored them. Parsing a `.gcode.3mf` now fills
  `metadata.thumbnails` with `{ width, height, mime: 'image/png', bytes }` for the plate you parse:
  - Included: `Metadata/plate_N.png`, then `Metadata/plate_N_small.png`, where the file has them.
    `top_N.png` and `pick_N.png` are not included (`pick_` is an object-id colour map, not a preview).
  - It follows `parseOptions.plate`. With no plate selected you get the first plate's images.
  - Width and height come from the PNG header. An image that is not a PNG, is over `maxMetadataBytes`
    (8 MiB), fails its CRC, or does not fit in what is left of the archive's expanded-size budget is
    dropped with a warning. The plate's G-code always loads first and is never affected.
  - New warning code `container-thumbnail-invalid` (a plain string code; existing codes are unchanged),
    used only when the image itself is bad: not a PNG, corrupt, or failing its CRC. An image dropped for
    size reuses `metadata-truncated`, whether it was over `maxMetadataBytes` or the archive's expanded-size
    budget had run out.
  - `@chestnutlabs/gcode-containers`: `OpenedContainer` gains `thumbnailsFor(plate)`, and the types
    `PlateThumbnail` / `PlateThumbnails` are exported. `plate` is the index into `plates`, not the number
    in the file name.

- [#482](https://github.com/ChestnutLabs/gcode-preview/pull/482) [`3a76509`](https://github.com/ChestnutLabs/gcode-preview/commit/3a7650900ed1c07c065f614c087777e09cd07ca2) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Prusa `.bgcode` thumbnails now reach the parse result. A `.bgcode` file stores its preview images as
  binary blocks, not as `; thumbnail` comments. They were decoded, then dropped before the result reached
  you. Parsing a `.bgcode` now fills `metadata.thumbnails` with the same `{ width, height, mime, bytes }`
  entries a plain `.gcode` gets from its comments:
  - `mime` is `image/png`, `image/jpeg` or `image/qoi`, from the block's format. A format id outside the
    spec is kept as `application/octet-stream`.
  - Up to 8 of the file's binary thumbnails are kept, in file order. Empty thumbnail blocks are skipped.
  - If the decoded G-code also carries `; thumbnail` comments, those are kept and follow the container's
    thumbnails in the list.
  - The 32 MiB budget for `.bgcode` metadata and thumbnails still applies. A file over it fails with
    `E_BGCODE_BOMB`.

  PrusaSlicer's own `.bgcode` files carry several thumbnails, often QOI first and PNG last. To show one
  in an `<img>`, choose by `mime` instead of taking the first entry.

- [#506](https://github.com/ChestnutLabs/gcode-preview/pull/506) [`33a6e9d`](https://github.com/ChestnutLabs/gcode-preview/commit/33a6e9d1075b97765cece7734a72bcf1c0aceb25) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Toolpath and metadata fixes found by a mutation-testing sweep:
  - **Helical arcs** (a `G2`/`G3` that also moves the third axis, e.g. `G2 X10 Y0 Z5 I5 J0`) now ramp from the start height toward the target. They used to ramp the other way and jump back to the target on the last segment. Flat arcs are unchanged.
  - **Negative-radius arcs** (`G2 X10 Y0 R-8`) now take the long way round (more than 180°), as the G-code standard specifies. They used to be drawn as a half circle.
  - A parse limit passed as `undefined` (for example `limits: { maxProgramIterations: undefined }`) now keeps its default. It used to switch that limit off, so a looping RS274NGC program could run forever.
  - A single coordinate, `E`, `F` or `S` word that is a valid number but too large for the toolpath to store (for example 40 nines) is now dropped with a `number-out-of-range` warning. It used to become Infinity in the segments and the bounds, with no warning.
  - A line with many malformed `[...]` expressions no longer makes the valid expressions after it on that line fail.
  - **Print-time estimates**: Bambu Studio files, and OrcaSlicer files for any printer profile, now report their estimate. Bambu Studio, and OrcaSlicer with Bambu printer profiles, put both times on one header line (`; model printing time: …; total estimated time: …`), and that line was skipped. OrcaSlicer with other printers writes `; estimated printing time (normal mode) = …`, which was not read for Orca files. Estimates of a day or more (`1d 2h 3m 4s`) are now read for PrusaSlicer and OrcaSlicer too; they used to be dropped.

- Updated dependencies [[`f805747`](https://github.com/ChestnutLabs/gcode-preview/commit/f8057473fdd72b906562ffe4c19f838e864a3a82), [`3a76509`](https://github.com/ChestnutLabs/gcode-preview/commit/3a7650900ed1c07c065f614c087777e09cd07ca2), [`3fe25f4`](https://github.com/ChestnutLabs/gcode-preview/commit/3fe25f4d8d66ab1f37d23892365fb33d2c813ff6), [`33a6e9d`](https://github.com/ChestnutLabs/gcode-preview/commit/33a6e9d1075b97765cece7734a72bcf1c0aceb25), [`fd3ddaa`](https://github.com/ChestnutLabs/gcode-preview/commit/fd3ddaa151a311e779b1a6652bc468ea0d980d70)]:
  - @chestnutlabs/gcode-containers@0.22.0
  - @chestnutlabs/gcode-bgcode@0.22.0
  - @chestnutlabs/toolpath-core@0.22.0
  - @chestnutlabs/gcode-dialects@0.22.0

## 0.21.2

### Patch Changes

- Updated dependencies [[`73927dd`](https://github.com/ChestnutLabs/gcode-preview/commit/73927ddaf6ed9d1ed89ec22eaee372b128218ef9), [`e1794e9`](https://github.com/ChestnutLabs/gcode-preview/commit/e1794e9bc05d4ab3caf69e06569e7616832f6ef6)]:
  - @chestnutlabs/gcode-dialects@0.21.2
  - @chestnutlabs/gcode-bgcode@0.21.2
  - @chestnutlabs/gcode-containers@0.21.2
  - @chestnutlabs/toolpath-core@0.21.2

## 0.21.1

### Patch Changes

- [#455](https://github.com/ChestnutLabs/gcode-preview/pull/455) [`a00f525`](https://github.com/ChestnutLabs/gcode-preview/commit/a00f52513f10b3afbc09ddb04dfe74f7c3885602) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Fix the preview getting stuck after re-parsing the same bytes. Parsing a `Uint8Array` hands its buffer to the worker, which leaves it empty. Parsing that same array again (for example to show a different plate) made the send to the worker fail, and the session never cleared its in-progress parse, so every later parse, even of a new file, failed with `E_BUSY` until the preview was disposed. That parse now fails cleanly with `E_POST_FAILED` and the preview keeps working. To parse the same file again, pass a copy (`bytes.slice()`).

- Updated dependencies [[`5065e91`](https://github.com/ChestnutLabs/gcode-preview/commit/5065e91e794c9234713000948d65e3a4fd778b94), [`5065e91`](https://github.com/ChestnutLabs/gcode-preview/commit/5065e91e794c9234713000948d65e3a4fd778b94), [`95724d5`](https://github.com/ChestnutLabs/gcode-preview/commit/95724d5e4cd5d9b09d7598f421f693c3d096efb7), [`8d4464f`](https://github.com/ChestnutLabs/gcode-preview/commit/8d4464fbf9a24f942a71752838a9c0dc186917d9)]:
  - @chestnutlabs/gcode-bgcode@0.21.1
  - @chestnutlabs/gcode-containers@0.21.1
  - @chestnutlabs/gcode-dialects@0.21.1
  - @chestnutlabs/toolpath-core@0.21.1

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.21.0
  - @chestnutlabs/gcode-containers@0.21.0
  - @chestnutlabs/gcode-dialects@0.21.0
  - @chestnutlabs/toolpath-core@0.21.0

## 0.20.1

### Patch Changes

- [`672fe42`](https://github.com/ChestnutLabs/gcode-preview/commit/672fe42c9391608adb3b816a6369d86b9f34307e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Fix a parse-session hang on a double `cancel()`. A second `cancel()` while a cancel was already pending (e.g. the controller cancelling before a re-parse) overwrote the terminate backstop timer and orphaned the first — which could later terminate an unrelated in-flight parse and wedge the controller at `parsing: true`. `cancel()` is now idempotent while a cancel is already pending.

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.20.1
  - @chestnutlabs/gcode-containers@0.20.1
  - @chestnutlabs/gcode-dialects@0.20.1
  - @chestnutlabs/toolpath-core@0.20.1

## 0.20.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.20.0
  - @chestnutlabs/gcode-containers@0.20.0
  - @chestnutlabs/gcode-dialects@0.20.0
  - @chestnutlabs/toolpath-core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [[`81690dc`](https://github.com/ChestnutLabs/gcode-preview/commit/81690dcfece21d6fd11074ad7a264bcfc9edf455)]:
  - @chestnutlabs/toolpath-core@0.19.0
  - @chestnutlabs/gcode-bgcode@0.19.0
  - @chestnutlabs/gcode-containers@0.19.0
  - @chestnutlabs/gcode-dialects@0.19.0

## 0.18.0

### Minor Changes

- [#410](https://github.com/ChestnutLabs/gcode-preview/pull/410) [`5144890`](https://github.com/ChestnutLabs/gcode-preview/commit/51448906f87ca09f3ed11f1286f7b79356110a83) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(parser): RS274NGC parameters + expressions (DD-017 Phase 1, [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189) phase 7)

  The parser now understands the RS274NGC _programming_ layer that FDM slicers never use but CAM /
  LinuxCNC output routinely does: numbered/named/global parameters (`[#100](https://github.com/ChestnutLabs/gcode-preview/issues/100)`, `#<name>`, `#<_global>`),
  assignment (`#n = <expr>`), and bracket expressions (`[ … ]`) usable wherever a numeric word value is
  expected (`X[[#1](https://github.com/ChestnutLabs/gcode-preview/issues/1)+2]`, `F[#feed]`, `Z#<depth>`). Previously these were silently dropped, so parametric
  programs rendered honest-but-**empty**; they now resolve to real geometry.

  A new self-contained module (`rs274.ts`) provides a pure recursive-descent evaluator — the RS274NGC
  operator + function set with correct precedence (`**` > `*/MOD` > `+-` > comparisons > logical),
  **degree**-based trig, LinuxCNC `MOD`/`EQ` semantics, `FIX`/`FUP`/`ROUND`, indirect `##n` and computed
  `#[expr]` references, and a read-only system-parameter allow-list (`[#5420](https://github.com/ChestnutLabs/gcode-preview/issues/5420)–[#5422](https://github.com/ChestnutLabs/gcode-preview/issues/5422)` = current position).
  It is bounded and safe: a depth guard on nested brackets, **no `eval`/`Function`**, and a capped
  parameter store, so a hostile program can waste only bounded CPU. Malformed input never throws out of
  the parse — the offending word is dropped with a specific disclosure (`rs274-bad-expression`,
  `rs274-uninitialized-param`, `rs274-unsupported-sysparam`) and parsing continues.

  Honest and additive: a new `parametricProgram` capability (`known` when executed, `unavailable`
  otherwise). Engaged only on lines that use `#`/`[` — every FDM and simple-CNC line takes the untouched
  lexer and is **byte-identical** (native goldens regenerated for the additive capability key only; the
  detection gate adds ~2.7% to a large FDM parse, geometry unchanged).

  **Scope: Phase 1 (parameters + expressions) only.** O-word control flow (`if`/`while`/`sub`/`call`) is a
  later phase and is not yet supported — such constructs are ignored (and will be disclosed) for now.

- [#413](https://github.com/ChestnutLabs/gcode-preview/pull/413) [`bcb4b78`](https://github.com/ChestnutLabs/gcode-preview/commit/bcb4b786fcfc6a2e967d8bfff1d4fd3a06731681) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(parser): RS274NGC O-word control flow (DD-017 Phase 2, [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189) phase 7)

  Building on Phase 1's parameters + expressions, the parser now **executes** the RS274NGC O-word control
  structures that CAM / LinuxCNC programs use to generate geometry: `if`/`elseif`/`else`/`endif`,
  `while`/`endwhile`, `do`/`while`, `repeat`/`endrepeat`, and `break`/`continue`. A bolt-circle written as
  a `while` loop over a computed angle, a pocket cut by a `repeat`, an `if` that selects a tool path —
  these previously ran once (or not at all) because the parser is forward-only; they now resolve to the
  full, correct toolpath.

  A new module (`rs274-flow.ts`) is the program-buffered interpreter of DD-017 D1: engaged **only** when a
  program actually contains an O-word control line (a cheap detection scan), it buffers the program, builds
  a block tree, and executes it — feeding every non-control line back through the same engine so
  geometry/params/expressions stay on one code path. Loops evaluate their conditions/counts against the
  same shared parameter store, so `#<i> = [#<i> + 1]` inside a loop body does what you expect.

  **Bounded and safe (this is now a small interpreter).** A new `maxProgramIterations` limit (default
  `1_000_000`) bounds **total loop work** — charged per loop pass _and_ per statement executed inside a
  loop body, so a large body cannot multiply the real work past the cap — and stops a runaway `o while [1]`
  with a partial result and a `rs274-iteration-limit` disclosure. Structural nesting is capped; loops are
  ordinary iteration, not recursion, so an adversarial program can waste only bounded CPU — it cannot hang,
  blow the stack, or OOM the worker. There is no `eval` and no I/O.

  **Honest and additive.** Clean flow keeps `parametricProgram: 'known'`; a degraded run (a hit iteration
  cap, an unbalanced or unsupported O-word, or a malformed condition) reports `'approximated'` and always
  emits a specific disclosure — never silently wrong. Subroutines (`sub`/`call`/`return`) are a later phase
  and are explicitly disclosed as unsupported and **not** executed inline. Non-parametric input never
  enters the interpreter and stays **byte-identical** (both golden suites unchanged). Streaming input, which
  cannot re-run a line range from a partial stream, discloses and runs linearly.

- [#415](https://github.com/ChestnutLabs/gcode-preview/pull/415) [`dc89056`](https://github.com/ChestnutLabs/gcode-preview/commit/dc890568d45e59635b9994d8409ef6cdc0847f80) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat(parser): RS274NGC subroutines (DD-017 Phase 3, [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189) phase 7)

  Completes the RS274NGC programming layer: the parser now executes in-file O-word **subroutines** —
  `o<id> sub`/`endsub`, `o<id> call [args]`, and `o<id> return`. A `call` binds its arguments to `[#1](https://github.com/ChestnutLabs/gcode-preview/issues/1)`..`[#30](https://github.com/ChestnutLabs/gcode-preview/issues/30)`
  in a fresh call frame, runs the named sub's body, and returns; `return` exits early. Subroutines may be
  forward-referenced (a `call` before the `sub` that defines it) and may recurse. This is how CAM/LinuxCNC
  programs factor repeated geometry (a "stamp" drilled at many positions, a parametric feature reused
  across a part).

  **Correct scoping (recursion-safe).** Numbered parameters `[#1](https://github.com/ChestnutLabs/gcode-preview/issues/1)`..`[#30](https://github.com/ChestnutLabs/gcode-preview/issues/30)` and non-underscore named parameters
  (`#<local>`) are LOCAL to each call frame; `[#31](https://github.com/ChestnutLabs/gcode-preview/issues/31)`+ and underscore-named (`#<_global>`) are shared globals —
  matching LinuxCNC. A recursive sub's `[#1](https://github.com/ChestnutLabs/gcode-preview/issues/1)` therefore cannot clobber its caller's, and a sub's locals do not
  leak out. The main program runs in the base scope, so a program that uses no subroutines behaves exactly
  as before (byte-identical; both golden suites unchanged).

  **Bounded and safe.** A new `maxCallDepth` limit (default `50`) caps subroutine recursion — an unbounded
  or mutually-recursive `call` is disclosed (`rs274-call-depth`) and skipped, never a stack overflow. A
  runtime execution-depth backstop additionally bounds the combined structural-nesting + call-depth JS
  recursion. A sub called inside a loop still charges its body work against `maxProgramIterations`, so a huge
  sub body cannot multiply work past the cap. `break`/`continue`/`return` are frame-local — they never jump
  across a call boundary.

  **Honest.** Clean subroutine execution keeps `parametricProgram: 'known'`; a degraded run (unknown sub,
  recursion-limit hit, duplicate definition, misplaced `return`) reports `'approximated'` with a specific
  disclosure — never silently wrong. Subroutine return VALUES are not yet propagated to the caller (a
  documented Phase-3 limitation; `return` acts as an early exit). External subroutine files (`M98`,
  `o<name> call` resolving to a separate `.ngc`) remain an explicit non-goal (no I/O in the parser).

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.18.0
  - @chestnutlabs/gcode-containers@0.18.0
  - @chestnutlabs/gcode-dialects@0.18.0
  - @chestnutlabs/toolpath-core@0.18.0

## 0.17.0

### Minor Changes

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

- Updated dependencies [[`a2f3d56`](https://github.com/ChestnutLabs/gcode-preview/commit/a2f3d56613ac27c3eed26cafcf913c9d8f23cec2), [`214b0db`](https://github.com/ChestnutLabs/gcode-preview/commit/214b0db2dd9d8aa177d80969bdb59173d33121a3)]:
  - @chestnutlabs/gcode-dialects@0.17.0
  - @chestnutlabs/toolpath-core@0.17.0
  - @chestnutlabs/gcode-bgcode@0.17.0
  - @chestnutlabs/gcode-containers@0.17.0

## 0.16.0

### Patch Changes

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

- Updated dependencies [[`affc879`](https://github.com/ChestnutLabs/gcode-preview/commit/affc8796583be309ce469969f2777a833253549a), [`3905178`](https://github.com/ChestnutLabs/gcode-preview/commit/39051787497610c9aec1c5950fe1d52bcd375582), [`0ef33fe`](https://github.com/ChestnutLabs/gcode-preview/commit/0ef33fecfc08dcf5db2d3ce5c84bbe86fbb867fa), [`41d2dcf`](https://github.com/ChestnutLabs/gcode-preview/commit/41d2dcf49d28268c13d4d1dbaf4604a9efaacfaf), [`bf032d2`](https://github.com/ChestnutLabs/gcode-preview/commit/bf032d2b4e0ce36dcbd8020caead2a512ca3b618)]:
  - @chestnutlabs/gcode-dialects@0.16.0
  - @chestnutlabs/toolpath-core@0.16.0
  - @chestnutlabs/gcode-bgcode@0.16.0
  - @chestnutlabs/gcode-containers@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.15.0
  - @chestnutlabs/gcode-containers@0.15.0
  - @chestnutlabs/gcode-dialects@0.15.0
  - @chestnutlabs/toolpath-core@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.14.0
  - @chestnutlabs/gcode-containers@0.14.0
  - @chestnutlabs/gcode-dialects@0.14.0
  - @chestnutlabs/toolpath-core@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.13.0
  - @chestnutlabs/gcode-containers@0.13.0
  - @chestnutlabs/gcode-dialects@0.13.0
  - @chestnutlabs/toolpath-core@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.12.0
  - @chestnutlabs/gcode-containers@0.12.0
  - @chestnutlabs/gcode-dialects@0.12.0
  - @chestnutlabs/toolpath-core@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.11.0
  - @chestnutlabs/gcode-containers@0.11.0
  - @chestnutlabs/gcode-dialects@0.11.0
  - @chestnutlabs/toolpath-core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`77a42f3`](https://github.com/ChestnutLabs/gcode-preview/commit/77a42f384f76272a9ee6f55e967fc89c3cadd4d5)]:
  - @chestnutlabs/gcode-dialects@0.10.0
  - @chestnutlabs/gcode-bgcode@0.10.0
  - @chestnutlabs/gcode-containers@0.10.0
  - @chestnutlabs/toolpath-core@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.9.0
  - @chestnutlabs/gcode-containers@0.9.0
  - @chestnutlabs/gcode-dialects@0.9.0
  - @chestnutlabs/toolpath-core@0.9.0

## 0.8.1

### Patch Changes

- [#322](https://github.com/ChestnutLabs/gcode-preview/pull/322) [`92ae9a2`](https://github.com/ChestnutLabs/gcode-preview/commit/92ae9a2532e7ecc1a7b9938eda442d105e4f31b4) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - fix(parser): dedupe `metadata.filaments` by slot when a `.gcode.3mf` declares filaments twice

  A sliced `.gcode.3mf` carries its filament palette in two places — the dialect reads it from the
  G-code `; filament_colour` / `; filament_type` comments, and the container reads it from
  `project_settings.config`. The worker was **concatenating** the two, emitting each slot twice
  (`[0,0,1,1,…]`, e.g. 8 entries for a 4-colour file). That broke consumers building a palette indexed by
  tool/slot (colours after the first N appeared to vanish). The two sources are now merged **by slot**
  (container config authoritative per field), so `metadata.filaments` has exactly one entry per slot.

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.8.1
  - @chestnutlabs/gcode-containers@0.8.1
  - @chestnutlabs/gcode-dialects@0.8.1
  - @chestnutlabs/toolpath-core@0.8.1

## 0.8.0

### Patch Changes

- Updated dependencies [[`959e507`](https://github.com/ChestnutLabs/gcode-preview/commit/959e50779f3e2f84672a10e0e9ec0bfc5174f691)]:
  - @chestnutlabs/gcode-containers@0.8.0
  - @chestnutlabs/gcode-bgcode@0.8.0
  - @chestnutlabs/gcode-dialects@0.8.0
  - @chestnutlabs/toolpath-core@0.8.0

## 0.7.0

### Minor Changes

- [#313](https://github.com/ChestnutLabs/gcode-preview/pull/313) [`39ede6e`](https://github.com/ChestnutLabs/gcode-preview/commit/39ede6ebc0a1ba594a391f1b33db2bdf3445d414) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Frame-to-content: frame the printed **object**, not the skirt/prime ([#306](https://github.com/ChestnutLabs/gcode-preview/issues/306) item 6). New
  `ToolpathIR.objectBounds` (extrusion of labeled objects only, `segments.object != 0`; empty when the
  file has no object labels) and a `frameContent: 'object' | 'all'` option threaded through the renderer
  (`setFrameContent`), `renderStill`, and all four adapters (`show-`-style `frame-content` attribute on the
  element). Default `'all'` (unchanged framing). `'object'` frames only the printed objects so a prime
  line or skirt at the bed edge no longer shrinks the object in view; when the file carries no object
  labels it discloses (an `E_FRAME_CONTENT_UNAVAILABLE` event) and frames all extrusion — never fabricated.

  Note: `frameContent: 'object'` engages only when the parser populated the `objects` capability (M486 /
  EXCLUDE_OBJECT / `; printing object`). Broadening object-label detection for more slicer/firmware
  variants is tracked separately.

- [#309](https://github.com/ChestnutLabs/gcode-preview/pull/309) [`1c15c5e`](https://github.com/ChestnutLabs/gcode-preview/commit/1c15c5ea38f69aba99478cec60e4a0af28b9cae4) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Surface a **structured multi-plate list** on `DialectMetadata.plates` ([#306](https://github.com/ChestnutLabs/gcode-preview/issues/306) item 3): `{ list: [{ index, name }], parsed }` — the plates discovered in a `.gcode.3mf` container and which one was parsed into this IR. A consumer can build a plate selector from data and re-parse with `parseOptions.plate` to select another, instead of scraping the `container-multiple-plates` warning string. One plate is parsed at a time — plates are never merged into one scene. Rides on the `metadata`-on-`ready` surface, so it reaches adapters with no further wiring. Absent for non-container / single-plate sources.

### Patch Changes

- Updated dependencies [[`39ede6e`](https://github.com/ChestnutLabs/gcode-preview/commit/39ede6ebc0a1ba594a391f1b33db2bdf3445d414), [`1c15c5e`](https://github.com/ChestnutLabs/gcode-preview/commit/1c15c5ea38f69aba99478cec60e4a0af28b9cae4)]:
  - @chestnutlabs/toolpath-core@0.7.0
  - @chestnutlabs/gcode-bgcode@0.7.0
  - @chestnutlabs/gcode-containers@0.7.0
  - @chestnutlabs/gcode-dialects@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.6.0
  - @chestnutlabs/gcode-containers@0.6.0
  - @chestnutlabs/gcode-dialects@0.6.0
  - @chestnutlabs/toolpath-core@0.6.0

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.5.2
  - @chestnutlabs/gcode-containers@0.5.2
  - @chestnutlabs/gcode-dialects@0.5.2
  - @chestnutlabs/toolpath-core@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.5.1
  - @chestnutlabs/gcode-containers@0.5.1
  - @chestnutlabs/gcode-dialects@0.5.1
  - @chestnutlabs/toolpath-core@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-bgcode@0.5.0
  - @chestnutlabs/gcode-containers@0.5.0
  - @chestnutlabs/gcode-dialects@0.5.0
  - @chestnutlabs/toolpath-core@0.5.0

## 0.4.0

### Minor Changes

- [#252](https://github.com/ChestnutLabs/gcode-preview/pull/252) [`b2053be`](https://github.com/ChestnutLabs/gcode-preview/commit/b2053be4b8e71250bc6077f60ef996fe601b6f3e) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat: canned drilling cycle expansion — G81/G82/G83 (DD-012 phase 2, [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  CNC canned drilling cycles previously produced **zero geometry** — holes vanished. They now expand to
  explicit sub-moves so the drilling is real, classified toolpath:
  - **G81/G82** (drill / drill-with-dwell): rapid to the hole XY, rapid down to the R plane, **feed to
    depth (`Cut`)**, rapid retract.
  - **G83** (peck): the plunge is a peck loop — feed down by `Q`, rapid-retract to R between pecks, until
    reaching depth; each down-feed is a `Cut`.
  - **G98/G99** set the retract plane (initial Z vs R); **G80** cancels; a `G0`–`G3` motion also cancels.
  - **Modal repeat**: with a cycle active, a bare `X`/`Y` line drills another hole (retaining Z/R/Q and
    the initial plane) — the common CNC hole-pattern form.
  - Rapids are `Travel`, plunges are `Cut`; new capability **`cannedCycles`** (`known` once a cycle is
    seen, else `unavailable`).

  FDM output is unchanged (no canned cycles in FDM); the native-golden corpus gains only the additive
  `cannedCycles` capability, with no geometry change.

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

- [#248](https://github.com/ChestnutLabs/gcode-preview/pull/248) [`1029580`](https://github.com/ChestnutLabs/gcode-preview/commit/10295803839816adaed224c48eba1f74374c0c2a) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat: non-extrusion `Cut` move classification + tool-state modal (DD-012 phase 1, [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  Non-extrusion toolpaths (CNC / laser / plotter) no longer collapse their productive moves into
  `Travel`. The parser now tracks a tool-engaged modal state — `M3`/`M4` (spindle/laser on, incl. the
  `M03`/`M04` leading-zero form) engage it, `M5` disengages — and classifies a move with **no extrusion
  `E`** while the tool is engaged as the new **`MoveKind.Cut`** bit (a CNC/laser/plotter counterpart to
  `Extrude`, composing with `ArcSegment` like the other kinds).
  - New IR move kind `MoveKind.Cut = 1 << 7` (`@chestnutlabs/toolpath-core`).
  - New capability **`cutMoves`**: `known` once a tool-state modal is seen (a CNC/laser/plotter file),
    `unavailable` for FDM.
  - **FDM is byte-identical**: FDM slices never issue `M3`/`M4`, so `Cut` is never set and every move
    stays `Extrude`/`Travel` exactly as before (verified against the native-golden corpus; the CNC
    fixtures `demo-easel`/`demo-mach3` are documented intentional adapter-divergences).

  Modal tool-state _value_ channels (laser power / spindle RPM via `S`), canned-cycle expansion, and
  dialect families follow in later DD-012 phases.

- [#251](https://github.com/ChestnutLabs/gcode-preview/pull/251) [`11f317d`](https://github.com/ChestnutLabs/gcode-preview/commit/11f317de2d6cb963d2a7fb0c894c89d3d5adc86d) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat: modal motion continuation — bare coordinate lines repeat the last G0–G3 (DD-012 phase 2, [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  CNC/LinuxCNC-style G-code frequently omits the `G` word on repeated moves (`G1 X0 Y0` then bare
  `X10 Y0` / `X20 Y0`). The parser previously **dropped** those lines entirely — a three-move path
  produced a single segment. It now tracks the active `G0`–`G3` motion mode and treats a line whose
  leading word is a coordinate axis (`X`/`Y`/`Z`, with no `G`/`M`/`T` command) as a continuation of
  that mode, so the full toolpath is emitted and classified/colored consistently (incl. inline `S`
  for `toolPower`).

  FDM output is **byte-identical** — slicers always emit the `G` word, so the continuation path never
  triggers (the native-golden corpus is unchanged). This unblocks canned-cycle repeat (next phase).

- [#250](https://github.com/ChestnutLabs/gcode-preview/pull/250) [`8fec7c3`](https://github.com/ChestnutLabs/gcode-preview/commit/8fec7c3622cd2a6d6d57b43d7866cfea1cb71e09) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat: opt-in modal tool-power channel (DD-012 phase 1 — the `ModalChannel` mechanism, [#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  Adds the shared, opt-in **`ModalChannel`** mechanism DD-012 D3 is built around, and its first channel:
  **`toolPower`** — the modal spindle/laser `S` value while a tool is engaged.
  - `ParseOptions.modalChannels?: readonly string[]` — request per-segment modal channels by id.
    Supported id: `'toolPower'`. Unknown ids are ignored with a `modal-channel-unsupported` warning.
  - `ToolpathSegments.modal?: Readonly<Record<string, Float32Array>>` — one Float32 column per requested
    channel, present **only** when requested. An unset value is `NaN` (an honest "no value here"), never
    a fabricated `0`. `toolPower` is the modal `S` (set on `M3`/`M4` and inline on GRBL-laser motion
    lines) while engaged, `NaN` when the tool is off (`M5`).
  - New capability **`toolPower`**: surfaced only when the channel is requested — `known` once a
    tool-state modal is seen, else `unavailable`.
  - **Default parse pays nothing**: no `modalChannels` ⇒ no `modal` on the IR, no extra columns, FDM
    output unchanged. The budget-aware SoA writer (DD-003) grows the opt-in columns in lockstep and
    accounts their bytes.

  Presentation (Watts vs RPM) is a dialect label, not a separate channel (DD-012 D4); [#180](https://github.com/ChestnutLabs/gcode-preview/issues/180)'s
  fan/temp/accel color channels reuse this same mechanism in a later phase.

- [#256](https://github.com/ChestnutLabs/gcode-preview/pull/256) [`b84bea9`](https://github.com/ChestnutLabs/gcode-preview/commit/b84bea959b7aae24d148e6bcc488a9ed254a54f0) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - feat: lexer handles multi-command lines, N-word line numbers, and bare S/F ([#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  Real CNC/laser G-code (GRBL, LinuxCNC, TinyG, Mach3, Fanuc) is written very differently from FDM
  slicer output, and the inherited first-word lexer silently dropped most of it. The lexer now:
  - **Reads every G/M/T command word on a line**, not just the first — `G20 G17 G90`, `G91 G81 …`,
    `S3400 M3` now all apply. This was the biggest gap: `M3` spindle-on and `G81` canned cycles were
    being dropped as params, so mills showed no `Cut` moves and drilled holes vanished.
  - **Strips `N`-word line numbers** (`N10 G1 X…`) — Fanuc/Mach/TinyG number every line, which
    previously reduced whole files to zero geometry.
  - **Latches bare `S` / `F` lines** (standalone `S1000` / `F600`) into modal power/feed — common in
    GRBL-laser output.
  - Guards against **letters embedded in extended-command words** (`EXCLUDE_OBJECT … POLYGON=…`): a
    command/param is only taken when a real number follows the letter, so `T` in `M486 T<count>` /
    `M104 T<tool>` stays a parameter (not a tool select), and the `G` in `POLYGON` never becomes a move.

  Validated against real public sample files: a LinuxCNC arc-spiral went from 16 → 5,506 parsed
  segments, a TinyG program from 0 → 344. **FDM output is byte-identical** — slicers emit one clean
  command per line, so the multi-command path never runs for them (the real-G-code native-golden corpus
  is unchanged except for fewer spurious `unsupported-command` warnings; `demo-mach3` and one adversarial
  binary fixture are documented intentional divergences).

### Patch Changes

- [#260](https://github.com/ChestnutLabs/gcode-preview/pull/260) [`879b60a`](https://github.com/ChestnutLabs/gcode-preview/commit/879b60ae0fca87ca8187791603a1bc7f54e61c4c) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - fix: G0 rapids classify as Travel, not Cut, even while the tool is engaged ([#189](https://github.com/ChestnutLabs/gcode-preview/issues/189))

  The non-extrusion `Cut`/`Travel` classifier keyed only on tool-state (`M3`/`M4` latched), so on a
  router — where the spindle stays on across rapids — every `G0` reposition was counted as a cutting
  move. DD-012 D2 §4.2 already specifies that rapids stay `Travel`; this brings the implementation in
  line: only a **feed** move (`G1`/`G2`/`G3`) with the tool engaged and no `E` delta is `Cut`; a `G0`
  rapid is `Travel` regardless of tool state (a GRBL-laser also gates the beam off during `G0`).

  Surfaced by the CNC/laser validation harness on real files — e.g. the `easel` router fixture went
  from 742 cut / 0 rapids to a correct 737 cut / 5 rapids (its 5 `G0` moves). Geometry is unchanged
  (only the `kind` column shifts); FDM output is byte-identical since `Cut` is never evaluated there.

- Updated dependencies [[`3f06e5b`](https://github.com/ChestnutLabs/gcode-preview/commit/3f06e5b7b6926daaad4290b29c577a380c9e10df), [`13fd5c6`](https://github.com/ChestnutLabs/gcode-preview/commit/13fd5c61d730428a7f7e73c28cf3cc9c48e68c19), [`1029580`](https://github.com/ChestnutLabs/gcode-preview/commit/10295803839816adaed224c48eba1f74374c0c2a), [`8fec7c3`](https://github.com/ChestnutLabs/gcode-preview/commit/8fec7c3622cd2a6d6d57b43d7866cfea1cb71e09), [`3e244ae`](https://github.com/ChestnutLabs/gcode-preview/commit/3e244aee86463f2a8c030b3793d3bb2dd462e3a9)]:
  - @chestnutlabs/gcode-dialects@0.4.0
  - @chestnutlabs/toolpath-core@0.4.0
  - @chestnutlabs/gcode-bgcode@0.4.0
  - @chestnutlabs/gcode-containers@0.4.0

## 0.3.0

### Minor Changes

- [#238](https://github.com/ChestnutLabs/gcode-preview/pull/238) [`75f9f2b`](https://github.com/ChestnutLabs/gcode-preview/commit/75f9f2b2c758ef15b26a4b0f8dd955c89c9c5fb1) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Register `.bgcode` as a **container adapter** so it flows through the existing parser pipeline
  (DD-011 phase 4c, [#188](https://github.com/ChestnutLabs/gcode-preview/issues/188)). A `.bgcode` file now "just works" through `GcodeParseSession` with
  `containers: 'auto'` — sniffed by magic, decoded to plain G-code, and parsed to the same IR as the
  plain `.gcode` (proven by the golden-equivalence test).
  - `gcode-bgcode`: `openBgcodeContainer(bytes)` implements the DD-005 §4.4 `{ id, sniff, open }` shape
    (single plate; `openPlate(0)` streams the decoded G-code). `openBgcode(bytes, { metadata: true })`
    now also decodes the metadata (INI) and thumbnail blocks, so the adapter surfaces **machine geometry
    from `bed_shape`**, whitelisted slicer settings (feeding dialect detection + provenance), and
    thumbnails.
  - `gcode-parser`: the batteries worker registers the `bgcode` adapter beside `gcode-3mf`.

  Verified end-to-end: a real Prusa XL cube `.bgcode` parses through the session to 11,417 segments with
  a 360×360 bed and `printer_model` metadata.

- [#193](https://github.com/ChestnutLabs/gcode-preview/pull/193) [`5f3b16a`](https://github.com/ChestnutLabs/gcode-preview/commit/5f3b16a7aa8dfcce451d74f0cebece5f0eaaecef) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Motion-model correctness — E10 phase 1 ([#156](https://github.com/ChestnutLabs/gcode-preview/issues/156)/[#155](https://github.com/ChestnutLabs/gcode-preview/issues/155), DD-010 D1/D2 + G92 E-datum).

  The interpreter now models the **extruder mode** (`M82`/`M83`) and **positioning mode** (`G90`/`G91`)
  and classifies extrude-vs-travel from the true per-move **E delta**, not the raw E word:
  - **M82 (absolute E)** — an E-unchanged move is now correctly `Travel` (was mis-classified as extrude),
    and `stats.extrusionDistance` is delta-summed (was inflated by the cumulative E). This is the audit's
    highest-impact gap ([#156](https://github.com/ChestnutLabs/gcode-preview/issues/156)).
  - **M83 (relative E)** and the common slicer shape (`G90` + `M83`) are byte-identical to before.
  - **G90/G91** set the XYZ positioning mode; relative moves accumulate. `G92 E<v>` resets the extruder
    datum. `G92 X/Y/Z` is disclosed as unhandled (`g92-xyz-unhandled` warning) — deferred to phase 3.
  - The `G90`/`G91`↔E interaction is **firmware-conditioned** (DD-010 D2): Marlin/Klipper let G90/G91
    steer E; RepRapFirmware keeps E independent. Supplied via the new `parseOptions.extruderFollowsPositioning`
    hint (default `false`); the byte-exact engine never sniffs firmware. When unspecified, the E mode
    defaults to **absolute** (the firmware power-on convention), disclosed `inferred`.
  - New capabilities `extrusionMode` and `positioningMode` (`'known'` when the governing command was seen,
    else `'inferred'`).

  **Output change (documented):** all segment **positions, `kind`, `tool`, `layer`, and `srcByte` are
  byte-identical** across the corpus. Seven hand-crafted dialect fixtures use _absolute_ E without an
  `M82`/`M83`; their per-segment extrusion delta and `extrusionDistance` are now **corrected** (previously
  inflated by the raw-E-as-delta assumption). No renderer/adapter API change.

- [#208](https://github.com/ChestnutLabs/gcode-preview/pull/208) [`dc1c535`](https://github.com/ChestnutLabs/gcode-preview/commit/dc1c5350ce545ae01e13c0782fed30d5d318f010) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Motion-model correctness — E10 phase 2: arc-plane selection ([#157](https://github.com/ChestnutLabs/gcode-preview/issues/157), DD-010 D3).

  Arc flattening (`G2`/`G3`) now runs in the **active plane** selected by `G17` (XY, default), `G18`
  (XZ), or `G19` (YZ), instead of always assuming XY:
  - The arc math is plane-parameterized: the in-plane pair uses the two relevant center offsets
    (`I`/`J` for XY, `I`/`K` for XZ, `J`/`K` for YZ) and the through axis ramps linearly. `G17`
    reproduces the previous XY math **exactly** — the whole XY-arc corpus is byte-identical.
  - `G18`/`G19` arcs (mainly CNC) previously mis-flattened onto XY (I/J interpretation, `K` ignored);
    they now render in the correct plane.
  - The deferred **G91-arc geometry** lands here too: arc endpoints honor the positioning mode
    (`G90` absolute / `G91` relative); `I`/`J`/`K` remain current-relative center offsets in both.
  - New capability `arcPlanes` (`'known'` once a plane word is seen, else `'inferred'` = XY assumed).

  **Output change (documented):** all corpus segment positions/kinds/extrusion stay **byte-identical**
  (the only golden change is the additive `arcPlanes` capability key); non-XY arcs are new output only
  for files that use `G18`/`G19`. No renderer/adapter API change.

- [#208](https://github.com/ChestnutLabs/gcode-preview/pull/208) [`dc1c535`](https://github.com/ChestnutLabs/gcode-preview/commit/dc1c5350ce545ae01e13c0782fed30d5d318f010) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Motion-model correctness — E10 phase 3: coordinate systems + probe-aware datum ([#158](https://github.com/ChestnutLabs/gcode-preview/issues/158), DD-010 D4).

  The interpreter now honors work-coordinate systems and `G92` X/Y/Z, keeping the IR in the logical
  (work) frame so identity-WCS files stay byte-identical:
  - **`G54`–`G59`** select an active work offset (settable via `G10 L2`/`L20`); **`G53`** is a one-shot
    machine-coordinate bypass for the next move.
  - **`G92` X/Y/Z** is a datum **shift** when the current position is known (continuity preserved — e.g.
    `G92 X0` at X50 then `G1 X10` → X60).
  - **Probe awareness (DD-010 D4 amendment):** `G31` reaches its endpoint at runtime, so it marks the
    probed axes uncertain and is disclosed via a new `probe-position-runtime-dependent` warning (never
    advanced to the un-reached commanded value). A `G92` after a probe is a logical **resync** — the
    current logical position is declared to be the given value and a new frame starts at the datum, so no
    fabricated move is drawn across the unknown probe result. The `mach3` fixture's post-probe path now
    renders in its authored logical range instead of a stale-position shift.
  - New capability `coordinateSystem` (`'known'` once any G53/G54–G59/G92-XYZ/G10 is seen, else
    `'inferred'` = identity WCS).

  **Output change (documented):** the identity-WCS corpus stays **byte-identical** (the only golden
  change is the additive `coordinateSystem` key). The `mach3` fixture intentionally diverges from the
  inherited engine (which ignored `G31` and `G92 Z`) — a documented semantic correction, pinned by its
  native golden and excluded from strict adapter-equivalence. No renderer/adapter API change.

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

- Updated dependencies [[`75f9f2b`](https://github.com/ChestnutLabs/gcode-preview/commit/75f9f2b2c758ef15b26a4b0f8dd955c89c9c5fb1), [`83f0336`](https://github.com/ChestnutLabs/gcode-preview/commit/83f033676522620ef9d57010a44d044f5f75c99d), [`852db93`](https://github.com/ChestnutLabs/gcode-preview/commit/852db9315ac3983c337508460575b4299ddacdfa), [`f2e79e4`](https://github.com/ChestnutLabs/gcode-preview/commit/f2e79e4da2bff2d6fb8222a94f04669128efc5d8), [`bb3085a`](https://github.com/ChestnutLabs/gcode-preview/commit/bb3085a03a4ce60b12789d0339c5c1a7bb8c7d5a), [`8c0ee6e`](https://github.com/ChestnutLabs/gcode-preview/commit/8c0ee6e2d5aec4d3b9c835ae92aa032ae619da34), [`b0ef69f`](https://github.com/ChestnutLabs/gcode-preview/commit/b0ef69f9ac2184c697f4df04c4c4c22ac709d0ee), [`39348de`](https://github.com/ChestnutLabs/gcode-preview/commit/39348de9ce68717e71516f9acaccd475139983ba), [`d161e80`](https://github.com/ChestnutLabs/gcode-preview/commit/d161e802e36cc87fa27848ceef9d68cd45628760), [`82bd7ae`](https://github.com/ChestnutLabs/gcode-preview/commit/82bd7ae7f76e742767719d8efa11173a6548fc03), [`2d2b32b`](https://github.com/ChestnutLabs/gcode-preview/commit/2d2b32b836b296f2fac460073df10a7796596e9f)]:
  - @chestnutlabs/gcode-bgcode@0.3.0
  - @chestnutlabs/toolpath-core@0.3.0
  - @chestnutlabs/gcode-dialects@0.3.0
  - @chestnutlabs/gcode-containers@0.3.0

## 0.2.0

### Minor Changes

- [#171](https://github.com/ChestnutLabs/gcode-preview/pull/171) [`1c2e5b0`](https://github.com/ChestnutLabs/gcode-preview/commit/1c2e5b031845630a6f82501de51e1ae902d52559) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add M600 filament-swap color-change annotation (E9 phase 3, [#147](https://github.com/ChestnutLabs/gcode-preview/issues/147), DD-009 D2).

  The parser now records a sparse `colorChanges` events channel on `ToolpathIR`
  (`{ x, y, z, segIndex, srcByte, tool }`, capability `colorChanges`) — `M600` is a marker with a
  position but no motion segment, captured in a side channel that leaves segment indices, scrub, and
  layer ranges untouched (mirrors the `retractions` channel from [#148](https://github.com/ChestnutLabs/gcode-preview/issues/148)). Detection lives in the parser
  (where `M600` was previously discarded as `unsupported-command`), so a bare `M600` is honored even
  when no dialect is detected. A new `colorChange` renderer color mode shades segments by **swap slot**
  (the count of color changes at or before a segment) using the existing palette-index path — not the
  `tool` channel — so multi-material prints color by active filament across manual swaps. Capability-
  gated: offered only when the IR actually carries an `M600`. Exposed through the existing `colorMode`
  option, so all adapters and `renderStill` support it with no new prop.

  DD-009 D2 was amended (maintainer-approved) to move detection from the dialect layer to the parser
  and realize the "dedicated color-change channel" as this sparse events channel.

- [#168](https://github.com/ChestnutLabs/gcode-preview/pull/168) [`11c75bd`](https://github.com/ChestnutLabs/gcode-preview/commit/11c75bd540c1490f888ec9ecee64814cafb25156) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add opt-in retraction/deretraction markers (E9 phase 1, [#148](https://github.com/ChestnutLabs/gcode-preview/issues/148), DD-009 D1).

  The parser now records a sparse `retractions` events channel on `ToolpathIR`
  (`{ x, y, z, kind, srcByte, segIndex }`, capability `retractions`) — E-only retraction moves emit no
  segment, so they are captured positionally in a side channel that leaves segment indices, scrub, and
  layer ranges untouched. The renderer draws them as opt-in always-on-top markers (warm = retract, cool
  = unretract) via `setShowRetractions`, clipped by the current layer/scrub window and shown only when
  the IR actually carries events. Exposed as a `showRetractions` prop across the Vue, React, and Svelte
  adapters (default off).

### Patch Changes

- Updated dependencies [[`1c2e5b0`](https://github.com/ChestnutLabs/gcode-preview/commit/1c2e5b031845630a6f82501de51e1ae902d52559), [`11c75bd`](https://github.com/ChestnutLabs/gcode-preview/commit/11c75bd540c1490f888ec9ecee64814cafb25156)]:
  - @chestnutlabs/toolpath-core@0.2.0
  - @chestnutlabs/gcode-containers@0.2.0
  - @chestnutlabs/gcode-dialects@0.2.0

## 0.1.0

### Minor Changes

- [#141](https://github.com/ChestnutLabs/gcode-preview/pull/141) [`c26879f`](https://github.com/ChestnutLabs/gcode-preview/commit/c26879f4148b77e5e9070bc2ee421a265c9571d3) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - First published line of the Chestnut Labs G-code Preview stack (`v0.1.0`, DD-008): worker-based
  `.gcode` / `.gcode.3mf` parsing into a versioned `ToolpathIR`, cross-vendor dialect annotation
  (PrusaSlicer, Orca/Bambu, Cura, Klipper, Marlin, RepRap-flavor), a Three.js renderer with layer
  clipping, scrub, tubes, build plates and the honest live-progress overlay, a framework-neutral
  preview controller, and first-class Vue/React/Svelte adapters with capability parity.

### Patch Changes

- Updated dependencies [[`c26879f`](https://github.com/ChestnutLabs/gcode-preview/commit/c26879f4148b77e5e9070bc2ee421a265c9571d3), [`b4d91c6`](https://github.com/ChestnutLabs/gcode-preview/commit/b4d91c62b83c3e1ecb00675c229fc69e3102d621)]:
  - @chestnutlabs/toolpath-core@0.1.0
  - @chestnutlabs/gcode-dialects@0.1.0
  - @chestnutlabs/gcode-containers@0.1.0
