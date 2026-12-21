# @chestnutlabs/gcode-bgcode

## 0.26.0

### Patch Changes

- Updated dependencies [[`d1a8c65`](https://github.com/ChestnutLabs/gcode-preview/commit/d1a8c65fade627e1af9a0319734cf9464f892ee8), [`612ad5c`](https://github.com/ChestnutLabs/gcode-preview/commit/612ad5c4e0e69e47f34a8f06342197e9d988207b), [`4a9686d`](https://github.com/ChestnutLabs/gcode-preview/commit/4a9686d7a0e167be74c29fa17da972fa62c10b4d), [`ab8d671`](https://github.com/ChestnutLabs/gcode-preview/commit/ab8d6717a00c0f241a9353f20b02cad048e28892)]:
  - @chestnutlabs/toolpath-core@0.26.0
  - @chestnutlabs/gcode-containers@0.26.0

## 0.25.0

### Patch Changes

- Updated dependencies [[`fbc113b`](https://github.com/ChestnutLabs/gcode-preview/commit/fbc113bff4847d6956559f9a0c273950cac94f15), [`550aa30`](https://github.com/ChestnutLabs/gcode-preview/commit/550aa307677d29ed348241af764e3d5511661590), [`4d37541`](https://github.com/ChestnutLabs/gcode-preview/commit/4d37541f51faea81685ca7332192a4c0aa023232), [`a78b8a4`](https://github.com/ChestnutLabs/gcode-preview/commit/a78b8a481f686539664887efabebb3c50f0df7b0), [`aabeb4b`](https://github.com/ChestnutLabs/gcode-preview/commit/aabeb4b5f0470023111e461d2047e0ae3960d202)]:
  - @chestnutlabs/gcode-containers@0.25.0
  - @chestnutlabs/toolpath-core@0.25.0

## 0.24.0

### Patch Changes

- [#594](https://github.com/ChestnutLabs/gcode-preview/pull/594) [`8f6e5d2`](https://github.com/ChestnutLabs/gcode-preview/commit/8f6e5d2ed32a05d04defcb4586e40970833b6439) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `heatshrinkDecode` and `meatpackDecode` now reject out-of-range parameters instead of misbehaving silently.

  Only code that calls these two exports directly is affected; opening a `.bgcode` file goes through the same
  decoders with fixed, valid values and decodes exactly as before (checked byte-for-byte against a real PrusaSlicer
  file).
  - `limit` must be a non-negative integer. `NaN` used to return empty output and `Infinity` switched the output cap
    off; both, and any negative, fractional or non-number value, now throw `ContainerError` with code
    `E_BGCODE_OPTION` (the same code `openBgcode` uses for a bad `maxOutputBytes`).
  - `heatshrinkDecode`: `windowBits` must be an integer from 4 to 15 and `lookaheadBits` an integer from 3 to
    `windowBits − 1`; anything else throws `E_BGCODE_OPTION`. Before, `windowBits: 30` allocated 1 GiB before any
    limit applied, 31 threw a bare `RangeError`, and 32 or `NaN` silently decoded wrong data.

  All checks run before anything is allocated.

- Updated dependencies [[`eb6b74c`](https://github.com/ChestnutLabs/gcode-preview/commit/eb6b74c0f9a8a7b0e28060d672d1021dab2a63d5), [`6b03f42`](https://github.com/ChestnutLabs/gcode-preview/commit/6b03f4221e5f0a552959fbed7f85124203d42f57)]:
  - @chestnutlabs/toolpath-core@0.24.0
  - @chestnutlabs/gcode-containers@0.24.0

## 0.23.0

### Patch Changes

- [#536](https://github.com/ChestnutLabs/gcode-preview/pull/536) [`e31d45e`](https://github.com/ChestnutLabs/gcode-preview/commit/e31d45e17e3d706b1485f163051b47270b706379) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `.bgcode` files with corrupt streams or impossible values are now handled safely.
  - **Now throws: a file with more than 1,000,000 blocks.** `openBgcode` throws `E_BGCODE_BOMB`
    (`file has more than 1000000 blocks`). It fails before reading the extra block. A real
    PrusaSlicer file has about 8,000 blocks even at the 512 MiB output cap. Before, every block cost
    about 90 bytes of memory, so a file of empty blocks used about 9 times its own size.
  - **Now throws: a MeatPack G-code block that ends mid-token.** Two cases throw `E_BGCODE_MEATPACK`
    (`MeatPack stream ends mid-token (state …)`):
    - the stream ends with a full-width byte still due;
    - the stream ends inside a `0xFF` signal.
      Before, the first case left a NUL byte in the decoded G-code, and the second dropped a character
      without notice.
  - **Now absent: a bed with an unreadable point.** A `bed_shape` point too long to be a finite
    number (for example 400 digits) gives no `metadata.machine`, the same as a missing bed. The
    container adds one `bgcode-bed-unparsed` warning. This applies to any `bed_shape` that is present
    but unreadable, malformed points included. Before, the bed edge was `Infinity`, which drew an
    infinite build volume.
  - **Now absent: a height that is not a positive number.** A `max_print_height` /
    `printable_height` of zero, below zero, `Infinity` or text leaves `machine.heightMm` undefined,
    and the container adds one `bgcode-metadata-invalid` warning
    (`print height is not a positive number; dropped`). The bed itself is kept.
  - **Now dropped: a thumbnail block with zero width or height.** It no longer appears in
    `thumbnails` or `metadata.thumbnails`. Its bytes still count against the 32 MiB
    metadata/thumbnail budget. `openBgcode` returns the count as a new `droppedThumbnails` field, and
    the container adds one `bgcode-metadata-invalid` warning
    (`N thumbnail block(s) with a zero width or height; dropped`).

- Updated dependencies [[`bf3513b`](https://github.com/ChestnutLabs/gcode-preview/commit/bf3513b67566cb597d2dd366e0f28c84660768a6), [`4d08cbc`](https://github.com/ChestnutLabs/gcode-preview/commit/4d08cbc86aa1672ebea6f9d312b376699db5ecf1)]:
  - @chestnutlabs/gcode-containers@0.23.0
  - @chestnutlabs/toolpath-core@0.23.0

## 0.22.0

### Patch Changes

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

- Updated dependencies [[`f805747`](https://github.com/ChestnutLabs/gcode-preview/commit/f8057473fdd72b906562ffe4c19f838e864a3a82), [`3fe25f4`](https://github.com/ChestnutLabs/gcode-preview/commit/3fe25f4d8d66ab1f37d23892365fb33d2c813ff6)]:
  - @chestnutlabs/gcode-containers@0.22.0
  - @chestnutlabs/toolpath-core@0.22.0

## 0.21.2

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.21.2
  - @chestnutlabs/toolpath-core@0.21.2

## 0.21.1

### Patch Changes

- [#454](https://github.com/ChestnutLabs/gcode-preview/pull/454) [`5065e91`](https://github.com/ChestnutLabs/gcode-preview/commit/5065e91e794c9234713000948d65e3a4fd778b94) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - A hostile `.bgcode` whose DEFLATE block inflates past the output cap (or past its own declared size) now
  fails promptly with `E_BGCODE_BOMB`. Before, the decoder threw internally but then waited forever on
  the platform inflater, so loading such a file froze instead of erroring. Same fix as the
  `.gcode.3mf` / 3MF stream fix in `@chestnutlabs/gcode-containers`.

- [#454](https://github.com/ChestnutLabs/gcode-preview/pull/454) [`5065e91`](https://github.com/ChestnutLabs/gcode-preview/commit/5065e91e794c9234713000948d65e3a4fd778b94) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `.bgcode` metadata and thumbnail blocks are now bounded: together they share a fixed 32 MiB budget,
  separate from `maxOutputBytes`. Before, each block could decode up to the full `maxOutputBytes`
  (512 MiB by default) and none of it was counted, so a small crafted file with many such blocks could
  make memory grow without limit. A real PrusaSlicer 2.9 file carries about 125 KB of metadata and
  thumbnails, and PrusaSlicer caps each thumbnail below 1000×1000, so real files are unaffected. A file over the budget fails with `E_BGCODE_BOMB`.

  **Behaviour change:** `openBgcode`'s `maxOutputBytes` must now be a non-negative integer. `NaN` and
  `Infinity` previously disabled every output cap without warning; they now throw `E_BGCODE_OPTION`, as
  do `-1`, `1.5`, and non-numbers such as `'100'`. `0` and `undefined` (the 512 MiB default) are still
  accepted. If you passed `Infinity` to mean "uncapped", pass a large finite value instead.

- Updated dependencies [[`95724d5`](https://github.com/ChestnutLabs/gcode-preview/commit/95724d5e4cd5d9b09d7598f421f693c3d096efb7), [`8d4464f`](https://github.com/ChestnutLabs/gcode-preview/commit/8d4464fbf9a24f942a71752838a9c0dc186917d9)]:
  - @chestnutlabs/gcode-containers@0.21.1
  - @chestnutlabs/toolpath-core@0.21.1

## 0.21.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.21.0
  - @chestnutlabs/toolpath-core@0.21.0

## 0.20.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.20.1
  - @chestnutlabs/toolpath-core@0.20.1

## 0.20.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.20.0
  - @chestnutlabs/toolpath-core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [[`81690dc`](https://github.com/ChestnutLabs/gcode-preview/commit/81690dcfece21d6fd11074ad7a264bcfc9edf455)]:
  - @chestnutlabs/toolpath-core@0.19.0
  - @chestnutlabs/gcode-containers@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.18.0
  - @chestnutlabs/toolpath-core@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [[`214b0db`](https://github.com/ChestnutLabs/gcode-preview/commit/214b0db2dd9d8aa177d80969bdb59173d33121a3)]:
  - @chestnutlabs/toolpath-core@0.17.0
  - @chestnutlabs/gcode-containers@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [[`bf032d2`](https://github.com/ChestnutLabs/gcode-preview/commit/bf032d2b4e0ce36dcbd8020caead2a512ca3b618)]:
  - @chestnutlabs/toolpath-core@0.16.0
  - @chestnutlabs/gcode-containers@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.15.0
  - @chestnutlabs/toolpath-core@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.14.0
  - @chestnutlabs/toolpath-core@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.13.0
  - @chestnutlabs/toolpath-core@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.12.0
  - @chestnutlabs/toolpath-core@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.11.0
  - @chestnutlabs/toolpath-core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.10.0
  - @chestnutlabs/toolpath-core@0.10.0

## 0.9.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.9.0
  - @chestnutlabs/toolpath-core@0.9.0

## 0.8.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.8.1
  - @chestnutlabs/toolpath-core@0.8.1

## 0.8.0

### Patch Changes

- Updated dependencies [[`959e507`](https://github.com/ChestnutLabs/gcode-preview/commit/959e50779f3e2f84672a10e0e9ec0bfc5174f691)]:
  - @chestnutlabs/gcode-containers@0.8.0
  - @chestnutlabs/toolpath-core@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [[`39ede6e`](https://github.com/ChestnutLabs/gcode-preview/commit/39ede6ebc0a1ba594a391f1b33db2bdf3445d414), [`1c15c5e`](https://github.com/ChestnutLabs/gcode-preview/commit/1c15c5ea38f69aba99478cec60e4a0af28b9cae4)]:
  - @chestnutlabs/toolpath-core@0.7.0
  - @chestnutlabs/gcode-containers@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.6.0
  - @chestnutlabs/toolpath-core@0.6.0

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.5.2
  - @chestnutlabs/toolpath-core@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.5.1
  - @chestnutlabs/toolpath-core@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies []:
  - @chestnutlabs/gcode-containers@0.5.0
  - @chestnutlabs/toolpath-core@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [[`1029580`](https://github.com/ChestnutLabs/gcode-preview/commit/10295803839816adaed224c48eba1f74374c0c2a), [`8fec7c3`](https://github.com/ChestnutLabs/gcode-preview/commit/8fec7c3622cd2a6d6d57b43d7866cfea1cb71e09)]:
  - @chestnutlabs/toolpath-core@0.4.0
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

- [#233](https://github.com/ChestnutLabs/gcode-preview/pull/233) [`83f0336`](https://github.com/ChestnutLabs/gcode-preview/commit/83f033676522620ef9d57010a44d044f5f75c99d) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - New package **`@chestnutlabs/gcode-bgcode`** — binary G-code (`.bgcode`) decode, phase 1 (DD-011,
  epic [#188](https://github.com/ChestnutLabs/gcode-preview/issues/188)). A license-clean, in-memory block walker that decodes Prusa `.bgcode` to plain G-code for
  the existing parser/dialect/IR/renderer pipeline. **Decode-only.**

  Phase 1 ships the block walker + per-block CRC32 verification + `sniffBgcode`/`openBgcode`, with
  **None** and **DEFLATE** compression and **None** encoding decoded end-to-end. MeatPack (phase 2) and
  heatshrink (phase 3) return honest, structured `ContainerError`s (`E_BGCODE_UNSUPPORTED_ENCODING` /
  `E_BGCODE_UNSUPPORTED_COMPRESSION`) until then. All failures — bad magic/version, CRC mismatch,
  truncation, decompression bomb — are bounded structured errors.

  Clean-room from the published spec (RR-003): no AGPL `libbgcode`/MeatPack code. Depends only on
  `@chestnutlabs/toolpath-core` and `@chestnutlabs/gcode-containers` (for `crc32`/`ContainerError`); no
  `three`, framework, filesystem, or network. Container-adapter + worker registration + metadata/
  thumbnail surfacing + the plain-vs-`.bgcode` golden-equivalence test land in phase 4.

- [#235](https://github.com/ChestnutLabs/gcode-preview/pull/235) [`bb3085a`](https://github.com/ChestnutLabs/gcode-preview/commit/bb3085a03a4ce60b12789d0339c5c1a7bb8c7d5a) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Binary G-code decode **phase 3** (DD-011, [#188](https://github.com/ChestnutLabs/gcode-preview/issues/188)): **heatshrink** decompression (windows 11 & 12,
  lookahead 4). With this, **all four `.bgcode` compression codecs and all encodings the spec defines
  are decoded** — a `.bgcode` GCode block compressed with heatshrink now decodes end-to-end to plain
  G-code.

  The decoder is a TypeScript port of the LZSS decoder from the **ISC** `atomicobject/heatshrink`
  (© 2013–2015 Scott Vokes) — attribution preserved, no AGPL `libbgcode` (RR-003 §8). It is validated
  against vectors built by an **independent MSB-first bit-packer** from the wire format (literal, single
  and multi-byte back-references, self-referential runs, window 11 & 12, a realistic repeated G-code
  fragment) plus block-level integration through `openBgcode`. Output is bounded (decompression-bomb
  defense). Container-adapter integration + real PrusaSlicer-file golden-equivalence follow in phase 4.

- [#234](https://github.com/ChestnutLabs/gcode-preview/pull/234) [`8c0ee6e`](https://github.com/ChestnutLabs/gcode-preview/commit/8c0ee6e2d5aec4d3b9c835ae92aa032ae619da34) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Binary G-code decode **phase 2** (DD-011, [#188](https://github.com/ChestnutLabs/gcode-preview/issues/188)): the **MeatPack** G-code encoding (both variants —
  `MeatPack` and `MeatPack (comments preserved)`). A `.bgcode` GCode block encoded with MeatPack now
  decodes end-to-end (optionally after DEFLATE) to plain G-code.

  The decoder is a faithful TypeScript port of the **MIT** `jamesgopsill/meatpack` unpacker (© 2025
  James Gopsill), which is itself derived from the published Prusa spec — attribution preserved, and no
  AGPL `libbgcode`/OctoPrint-MeatPack code (RR-003 §8). It is validated against **hand-computed vectors**
  (the nibble table applied by hand as an independent oracle: packing, left/right/double full-width
  escapes, the newline special case, and the no-spaces + disable-packing commands), plus block-level
  integration through `openBgcode`. Output is bounded (decompression-bomb defense) and invalid command
  bytes are structured errors. heatshrink compression remains phase 3.

### Patch Changes

- [#236](https://github.com/ChestnutLabs/gcode-preview/pull/236) [`852db93`](https://github.com/ChestnutLabs/gcode-preview/commit/852db9315ac3983c337508460575b4299ddacdfa) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Fix the `.bgcode` DEFLATE flavor: it is **zlib-wrapped**, not raw (DD-011 phase 4 confirmation, [#188](https://github.com/ChestnutLabs/gcode-preview/issues/188)).
  Verified against a real Prusa XL `.bgcode` file — its DEFLATE-compressed Slicer/Print **metadata**
  blocks decode only with the zlib header and fail as raw. (GCode blocks use heatshrink, so this was
  invisible until a real file's metadata was exercised.) The decoder now uses `DecompressionStream('deflate')`,
  and a flavor-lock test asserts a raw-DEFLATE block is rejected so this can't regress.

- [#237](https://github.com/ChestnutLabs/gcode-preview/pull/237) [`f2e79e4`](https://github.com/ChestnutLabs/gcode-preview/commit/f2e79e4da2bff2d6fb8222a94f04669128efc5d8) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - Add the `.bgcode` **golden-equivalence killer test** (DD-011 §D6, [#188](https://github.com/ChestnutLabs/gcode-preview/issues/188)): a PrusaSlicer 2.9.6 primitive
  cube, committed in both `.gcode` and `.bgcode`, is decoded and parsed, and its IR is asserted
  **byte-identical** to the IR of the plain `.gcode` across every geometry channel (positions, extrusion,
  kind, tool, layer). This pins decode correctness against the already-trusted plain-G-code path and
  exercises the real Prusa codec stack end-to-end (heatshrink-12 + MeatPack comments/no-spaces, DEFLATE
  metadata, thumbnails, per-block CRC32). Test/fixtures only — no code or public-API change.

- [#239](https://github.com/ChestnutLabs/gcode-preview/pull/239) [`b0ef69f`](https://github.com/ChestnutLabs/gcode-preview/commit/b0ef69f9ac2184c697f4df04c4c4c22ac709d0ee) Thanks [@sobechestnut-dev](https://github.com/sobechestnut-dev)! - `.bgcode` security hardening (DD-011 §7 + phase 5, [#188](https://github.com/ChestnutLabs/gcode-preview/issues/188)): a deterministic **adversarial fuzz corpus**
  (`adversarial.test.ts`) — ~1600 inputs across pure-random bytes, `GCDE`-prefixed random, bit-flip
  mutations of a real file, and garbage payloads through every codec — asserting that only bounded,
  structured `ContainerError`s ever escape (never a crash, unbounded allocation, or hang). Plus edge
  cases: an oversized declared size can't balloon memory, and unknown block types are walked past.

  Adds the **§7 security-review record** (`docs/design/SECURITY-REVIEW-DD-011-bgcode.md`, prepared for
  maintainer sign-off) and a **decode benchmark** (`tools/benchmark/results/`) with real numbers (cube:
  15.7 ms; 21 MB Prusa XL ColorMix: 3.3 s decode → 51 MB, all 856 CRC32s verified). Tests + docs only.

- Updated dependencies [[`39348de`](https://github.com/ChestnutLabs/gcode-preview/commit/39348de9ce68717e71516f9acaccd475139983ba), [`d161e80`](https://github.com/ChestnutLabs/gcode-preview/commit/d161e802e36cc87fa27848ceef9d68cd45628760), [`82bd7ae`](https://github.com/ChestnutLabs/gcode-preview/commit/82bd7ae7f76e742767719d8efa11173a6548fc03)]:
  - @chestnutlabs/toolpath-core@0.3.0
  - @chestnutlabs/gcode-containers@0.3.0
