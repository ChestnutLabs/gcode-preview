---
title: ToolpathIR & the capability model
group: Concepts
category: Concepts
---

# ToolpathIR & the capability model

## ToolpathIR — the neutral seam

Everything downstream of parsing speaks **`ToolpathIR`** (`@chestnutlabs/toolpath-core`): a
**versioned, structure-of-arrays** representation of a toolpath — geometry (per-segment start/end
positions, extrusion, feedrate, `moveKind`, layer, tool) held in parallel typed arrays, plus header
metadata and a source index that maps segments back to byte offsets in the original file.

Structure-of-arrays (SoA) rather than an array of objects is deliberate: it keeps large files
compact and cache-friendly, lets the renderer upload contiguous buffers, and makes draw-range
operations (layer clip, scrub) index math rather than object walks.

`ToolpathIR` is the **contract between parsing and everything else** — the renderer, the progress
mapper, and any consumer read the IR, never the raw G-code. It carries a schema version so consumers
can evolve safely.

IR coordinates are always **millimetres**. A file that declares inches (`G20`) is converted by the parser, so
`header.units` records what the file said (`'in'`) while every coordinate is in mm; a `units-converted` info
warning marks it.

## The capability model — honest, never fabricated

The stack's defining rule: **it discloses what it knows and refuses to fabricate what it doesn't.**
Every derived claim is tagged with a confidence level:

| Confidence | Meaning |
|---|---|
| `known` | Observed directly from the source (a command or field was present). |
| `inferred` | Not stated, but resolved from a defensible default (disclosed as a default, not asserted). |
| `approximated` | Derived with known error (e.g. a position between two sparse signals). |
| `unavailable` | Cannot be determined from this input. |

These live in the IR header's `capabilities` map — for example `extrusionMode`, `positioningMode`,
`layers`, `sourcePositions`, `parametricProgram`. A consumer reads them to decide what UI to show:
feature coloring only when the feature was disclosed, a layer slider only when layers are `known`, an
uncertainty band when a position is `approximated`.

**Pen plotters.** A pen-up move and a pen-down stroke look the same in G-code unless you say which
values mean "pen down". Pass `parseOptions.pen` (a servo angle range for `M280`, or a Z height) and the
strokes are drawn as cuts, in the cut colour and counted in the drawn extent; pen-up moves stay travel.
Without it the parser does not guess: the whole file is travel and there is no `penState` key. If a
file then turns out to be a 3D-printer file (FDM codes appear after a pen-down move), `penState` is
`inferred` and a `pen-state-conflict` warning says how many segments were drawn as strokes. The
details and the option shapes are in [Motion coverage](../compatibility/gcode-motion-coverage.md).

![A pen plotter drawing, a rectangle and a circle in pink with blue pen-up moves between them](../media/pen-plotter-strokes.png)

*The servo-pen sample loaded with `parseOptions: { pen: { servo: { downAngles: [20, 40] } } }`: pen-down
strokes are cuts (pink), pen-up moves stay travel (blue). In the Feature Lab, pick "Pen plotter (servo pen)"
or "Pen plotter (Z-lift pen)" under CNC / laser; both load with the option already set.*

For a Z-lift pen, `pen.z.downAtOrBelow` is always in **millimetres**, even in a `G20` (inch) file: it is
compared with the converted Z. A pen that lifts at 0.05 in needs `{ z: { downAtOrBelow: 1.27 } }`, not `0.05`.

The same rule governs computed geometry. When a file uses the RS274NGC programming layer (parameters,
expressions, loops, subroutines — see [Parametric programs](concept-parametric-programs.md)), the
interpreter *computes* the coordinates rather than inferring them, so a clean run reports
`parametricProgram: 'known'`. If a resource limit was hit or a construct couldn't be executed, it
reports `approximated` and emits a specific warning (each `rs274-…` warning names what was lost) — the
geometry it did produce is still real, and what it couldn't do is stated, not faked.

This is why the preview never silently lies: if a dialect didn't emit feature annotations, the
stack says so rather than inventing them; if the extruder mode wasn't stated, it defaults *and tells
you it defaulted*. See [Live progress & motion model](concept-progress-motion.md) for the model in
action across firmware differences.
