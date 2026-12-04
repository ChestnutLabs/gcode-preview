---
'@chestnutlabs/gcode-parser': minor
---

- **Pen plotters can draw as cuts.** A pen lifted by a hobby servo (`M280 P0 S30`) or by Z was drawn as travel, so the
  preview showed no drawing and `bounds` was empty. Tell the parser which values mean "pen down" with
  `parseOptions.pen`: `{ servo: { pin?, downAngles: [min, max] } }` or `{ z: { downAtOrBelow } }`. Pen-down feed moves
  become `Cut` and count in `bounds`; the plunge, the lift and every `G0` stay travel. With the option set, a matching
  `M280` is no longer reported as `unsupported-command`, and the new `penState` capability is `known` once the file
  moves the pen, `unavailable` otherwise (one `pen-state-no-match` info warning).
- Nothing is guessed. Without `pen` the parse is unchanged, including `M280` as an unsupported command. The Z rule is
  off from the first sign of an FDM or spindle file (an `E` that moves the filament, `M3`/`M4`, `M82`/`M83`, `G92` with `E`, or
  `M104`/`M109`/`M140`/`M190`) and never applies to a move carrying `E`, so FDM files read the same with the option set. A start that shows FDM codes only after a pen-down move (a Klipper `PRINT_START` macro with no `M83`/`M104` before the first move, or custom start G-code) cannot be told apart in advance: the strokes already drawn stay `Cut`, but `penState` is `inferred`, those strokes do not make `cutMoves` known, and one `pen-state-conflict` warning gives the segment count and the byte of the code that gave it away. A malformed `pen` throws `E_PARSE_OPTION`.
