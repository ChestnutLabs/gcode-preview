/**
 * Pure G-code parse core (DD-003 §14 phase 1, issue #44; async driver added in phase 2, #45).
 *
 * Ports the inherited xyz-tools interpreter semantics — motion handling (G0/G1),
 * arc flattening (G2/G3 incl. R-mode and full circles), units (G20/G21), homing
 * (G28), tool selection (T0–T7), travel/extrusion path splitting, and the
 * layer-indexing rules (0.05 tolerance, non-planar clearing) — but writes the
 * DD-001 `ToolpathIR` SoA buffers **directly** through a budget-aware growable
 * writer, with **real** per-segment `srcByte`, extrusion deltas, and modal
 * feed rate (the #29 adapter had to report those `unavailable`).
 *
 * Provenance: machine-state semantics adapted from the inherited MIT source
 * (`src/interpreter.ts`, `src/gcode-parser.ts`, `src/indexers.ts` @ the founding
 * baseline) — recorded in docs/UPSTREAM_PROVENANCE.md. Deliberate quirk-for-quirk
 * fidelity (e.g. truthy `x || state.x` in arcs, tool captured at path start) is
 * required by the golden-equivalence gate; do not "fix" behavior here without a
 * reviewed golden regeneration.
 *
 * Two drivers share one engine:
 * - `parseGcodeToIR` — synchronous (tests, Node tooling).
 * - `parseGcodeToIRAsync` — the DD-003 §5.2 cooperative driver: processes at most
 *   `yieldIntervalMs` of CPU work between explicit MessageChannel macrotask yields
 *   so a queued worker `cancel` message can actually be dispatched; reports
 *   progress and honors a cancellation hook.
 *
 * Byte offsets assume single-byte (ASCII/UTF-8) G-code, which holds for slicer
 * output; multi-byte comment bytes would skew offsets and are a documented
 * limitation until the streaming decoder lands (phase 3).
 */
import {
  IR_SCHEMA_VERSION,
  MoveKind,
  buildSourceIndex,
  classifyModelBounds,
  computeSegmentBounds,
  emptyBounds,
  type Confidence,
  type ToolInfo,
  type ToolpathIR,
  type ToolpathLayer,
  type Units,
  type Warning,
  type WarningParams
} from '@chestnutlabs/toolpath-core';
import { BudgetExceededError, SegmentWriter } from './growable.js';
import {
  FLOAT32_MAX,
  NUMBER_OUT_OF_RANGE_WARN,
  Rs274Context,
  lineUsesParametric,
  scanParenComments,
  stripParenComments
} from './rs274.js';
import {
  RS274_FLOW_WARN,
  createProgramBudget,
  drawFromBudget,
  interpretOWordProgram,
  programUsesOWords,
  type FlowLine
} from './rs274-flow.js';

export interface ParseLimits {
  maxInputBytes: number;
  maxSegments: number;
  maxBufferBytes: number;
  maxLineLength: number;
  maxWarnings: number;
  /**
   * Total loop work across an RS274NGC O-word program (DD-017 §4.5, Phase 2). Charged per loop pass and
   * per statement executed inside a loop body; exceeding it stops the program with a partial IR and a
   * `rs274-iteration-limit` disclosure, so a hostile `o while [1]` wastes only bounded CPU. Canned-cycle `L`
   * repeats draw from the same total, one unit per repeat (#598): a cycle whose `L` is more than what is left
   * repeats only that many times (at least once) and discloses `canned-cycle-repeat-limit`. Irrelevant to
   * FDM input without `L` repeats or O-words.
   */
  maxProgramIterations: number;
  /**
   * Subroutine call-recursion depth for an RS274NGC O-word program (DD-017 §4.5, Phase 3). A `call` that
   * would exceed this depth is disclosed (`rs274-call-depth`) and skipped, so unbounded recursion cannot
   * exhaust the stack. Irrelevant to FDM / non-parametric input.
   */
  maxCallDepth: number;
}

export const DEFAULT_LIMITS: ParseLimits = {
  maxInputBytes: 512 * 1024 * 1024,
  maxSegments: 20_000_000,
  maxBufferBytes: 1536 * 1024 * 1024,
  maxLineLength: 64 * 1024,
  maxWarnings: 10_000,
  maxProgramIterations: 1_000_000,
  maxCallDepth: 50
};

const MAX_INPUT_BYTES_CEILING = 0xffffffff;

/**
 * Thrown before parsing when a caller's option is invalid (#508). `code` is `E_PARSE_OPTION`; through a
 * parse session it arrives as a `ParseSessionError`-style rejection carrying the same code.
 */
export class ParseOptionError extends Error {
  readonly code = 'E_PARSE_OPTION';
  constructor(message: string) {
    super(message);
    this.name = 'ParseOptionError';
  }
}

/**
 * Validate a caller's limits: a PRESENT field must be a non-negative integer, else {@link ParseOptionError}.
 * `NaN`, `null` and a string would switch the bound off (`x > NaN` and `x > 'a'` are never true, `x > null`
 * compares against 0), and `Infinity` means "no bound" for a hostile input; reject, never clamp. A field
 * that is absent or `undefined` keeps its default (an optional setting forwarded as-is).
 */
export function resolveParseLimits(limits?: Partial<ParseLimits>): ParseLimits {
  const out: ParseLimits = { ...DEFAULT_LIMITS };
  if (limits === undefined || limits === null) return out;
  for (const key of Object.keys(DEFAULT_LIMITS) as (keyof ParseLimits)[]) {
    const value: unknown = limits[key];
    if (value === undefined) continue;
    // isSafeInteger is false for NaN, Infinity, fractions, null, strings and objects
    if (!(Number.isSafeInteger(value) && (value as number) >= 0)) {
      throw new ParseOptionError(`limits.${key} must be a non-negative integer (got ${String(value)})`);
    }
    // srcByte is a Uint32 column (UNRESOLVED_LAYER = 0xffffffff): an input past 2^32-1 bytes would wrap
    if (key === 'maxInputBytes' && (value as number) > MAX_INPUT_BYTES_CEILING) {
      throw new ParseOptionError(
        `limits.maxInputBytes must be at most ${MAX_INPUT_BYTES_CEILING} (got ${String(value)})`
      );
    }
    out[key] = value as number;
  }
  return out;
}

/**
 * Read-only normalized command event (DD-005 §4.3, amendment 1): observers see
 * each lexed command BEFORE dispatch and cannot alter parsing.
 */
export interface CommandEvent {
  /** Normalized lowercase word+number, e.g. 'm486'. */
  gcode: string;
  params: Readonly<Record<string, number>>;
  /** The raw line, for vendor syntaxes the lexer's params don't capture. */
  rawLine: string;
  srcByte: number;
  /** Segment count at event time — maps events to segment ranges. */
  segIndex: number;
}

/**
 * Pen-plotter pen state (#579, DD-012 D3). Pen-up/down has no standard G-code, so nothing is guessed:
 * the caller states how THEIR machine lifts the pen. Exactly one of:
 * - `{ servo: { pin?, downAngles: [min, max] } }`: an `M280 P<pin> S<angle>` whose angle is inside the
 *   inclusive range puts the pen down, any other angle lifts it. `pin` limits this to one servo.
 * - `{ z: { downAtOrBelow } }`: a feed move that starts and ends at Z <= the threshold is pen-down. Only
 *   for plotters with no E and no spindle: once the file has shown an `E` word or `M3`/`M4`, the Z rule
 *   stays off, and it never applies to a move that carries `E`. `downAtOrBelow` is always in millimetres,
 *   even for a `G20` (inch) file: it is compared with the converted Z, so for a pen that is down at 0.05 in,
 *   pass 1.27, not 0.05.
 * Pen-down feed moves become `Cut`; the plunge, the lift and every `G0` stay `Travel`.
 */
export type PenOptions =
  | { servo: { pin?: number; downAngles: readonly [number, number] }; z?: never }
  | { z: { downAtOrBelow: number }; servo?: never };

type ResolvedPen =
  | { kind: 'servo'; pin: number | undefined; min: number; max: number }
  | { kind: 'z'; threshold: number }
  | null;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Validate `ParseOptions.pen`; a present but malformed option throws {@link ParseOptionError} (no file data can). */
function resolvePen(pen: unknown): ResolvedPen {
  if (pen === undefined) return null;
  if (!isPlainObject(pen)) throw new ParseOptionError('pen must be an object ({ servo } or { z })');
  const keys = Object.keys(pen);
  if (keys.length !== 1 || (keys[0] !== 'servo' && keys[0] !== 'z')) {
    throw new ParseOptionError(`pen must have exactly one of 'servo' or 'z' (got ${keys.join(', ') || 'none'})`);
  }
  if (keys[0] === 'z') {
    const z = pen.z;
    if (!isPlainObject(z)) throw new ParseOptionError('pen.z must be an object ({ downAtOrBelow })');
    const extra = Object.keys(z).filter((k) => k !== 'downAtOrBelow');
    if (extra.length > 0) throw new ParseOptionError(`pen.z has unknown key '${extra[0]}'`);
    const t = z.downAtOrBelow;
    if (typeof t !== 'number' || !Number.isFinite(t)) {
      throw new ParseOptionError(`pen.z.downAtOrBelow must be a finite number (got ${String(t)})`);
    }
    return { kind: 'z', threshold: t };
  }
  const servo = pen.servo;
  if (!isPlainObject(servo)) throw new ParseOptionError('pen.servo must be an object ({ pin?, downAngles })');
  const extra = Object.keys(servo).filter((k) => k !== 'pin' && k !== 'downAngles');
  if (extra.length > 0) throw new ParseOptionError(`pen.servo has unknown key '${extra[0]}'`);
  const angles = servo.downAngles;
  if (
    !Array.isArray(angles) ||
    angles.length !== 2 ||
    !angles.every((a) => typeof a === 'number' && Number.isFinite(a)) ||
    angles[0] > angles[1]
  ) {
    throw new ParseOptionError('pen.servo.downAngles must be [min, max], two finite numbers with min <= max');
  }
  const pin = servo.pin;
  if (pin !== undefined && !(Number.isSafeInteger(pin) && (pin as number) >= 0)) {
    throw new ParseOptionError(`pen.servo.pin must be a non-negative integer (got ${String(pin)})`);
  }
  return { kind: 'servo', pin: pin as number | undefined, min: angles[0], max: angles[1] };
}

export interface ParseOptions {
  parserVersion?: string;
  /** Pen-plotter pen state (#579). Absent = today's behaviour exactly. See {@link PenOptions}. */
  pen?: PenOptions;
  sourceId?: string;
  limits?: Partial<ParseLimits>;
  /** Layer-detection tolerance (inherited default 0.05). */
  minLayerThreshold?: number;
  /**
   * Firmware hint (DD-010 D2): does `G90`/`G91` also set the *extruder* mode? Marlin/Klipper —
   * `true`; RepRapFirmware treats E independently — `false`. Default `false` (RRF/unknown-conservative).
   * Only consulted while no `M82`/`M83` has latched the E-mode; supplied by the dialect layer / caller
   * that has confidently classified the firmware. The byte-exact engine never sniffs firmware itself.
   */
  extruderFollowsPositioning?: boolean;
  /**
   * Opt-in modal channels to capture per segment (DD-012 D3, #189). Each requested id adds one
   * Float32 column to the IR (`segments.modal[id]`); a default parse requests none and pays nothing,
   * so FDM output is unchanged. Supported id: `'toolPower'` — the modal spindle/laser `S` value while
   * a tool is engaged (`M3`/`M4`), NaN when the tool is off. Presentation (Watts vs RPM) is a dialect
   * label, not a separate channel (DD-012 D4). Fan/temp/accel etc. (#180) reuse the same mechanism.
   */
  modalChannels?: readonly string[];
  /**
   * DD-005 §4.3 read-only hooks: observe comments/commands during the parse.
   * Inert when unset (one branch per line); they cannot alter lexing, dispatch,
   * or machine state — the golden-gated semantics are untouched.
   */
  onComment?: (text: string, srcByte: number) => void;
  onCommand?: (event: CommandEvent) => void;
}

export interface StopReason {
  code: 'E_LIMIT_INPUT_BYTES' | 'E_LIMIT_SEGMENTS' | 'E_LIMIT_BUFFER_BYTES';
  message: string;
  srcByte?: number;
}

export interface ParseStats {
  bytes: number;
  lines: number;
  commands: number;
  segments: number;
  points: number;
  retractions: number;
  deretractions: number;
  feedrateChanges: number;
  others: number;
  extrusionDistance: number;
  warningsByCode: Record<string, number>;
  stopReason?: StopReason;
}

export interface ParseResult {
  ir: ToolpathIR;
  stats: ParseStats;
  /** Dialect/machine metadata (DD-005 §4.2) — populated by the worker pipeline
   *  when dialect adapters are registered and matched; absent otherwise. */
  metadata?: import('@chestnutlabs/toolpath-core').DialectMetadata;
}

export interface AsyncParseHooks {
  /** Called after each cooperative yield with bytes processed so far. */
  onProgress?: (bytesProcessed: number, totalBytes: number, segments: number) => void;
  /** Checked after each yield; returning true stops the parse with a partial result. */
  shouldCancel?: () => boolean;
  /** Max CPU ms between yields (DD-003 §5.2 default 50). */
  yieldIntervalMs?: number;
  /**
   * Progressive preview (DD-004 §5.4, issue #60): receives path-aligned delta
   * snapshots of the IR built so far. Emission starts once bytesProcessed ≥
   * `partialMinBytes` and repeats at most every `partialIntervalMs`.
   */
  onPartial?: (slice: ToolpathIR, cumulativeSegments: number) => void;
  /** Bytes processed before the first partial may be emitted (default 0 when onPartial set). */
  partialMinBytes?: number;
  /** Minimum ms between partial snapshots (default 1000). */
  partialIntervalMs?: number;
  /**
   * DD-005 §4.5 stream detection windows: when set, the STREAMING driver fills
   * `head` with the first ≤64 KB of decoded text and keeps `tail` as a bounded
   * rolling window (last ≤16 KB) — read after the parse for late dialect
   * detection on non-seekable streams. In-memory drivers ignore this (their
   * windows are sliceable up front).
   */
  captureWindows?: { head: string; tail: string };
}

export interface AsyncParseResult extends ParseResult {
  cancelled: boolean;
}

/**
 * True when an origin-relative position can be stored as float32 (|v| <= FLOAT32_MAX on every axis);
 * `Math.fround` turns anything larger into Infinity (#510). One rule for everything the IR stores a
 * position for (segments AND retraction / colour-change markers), so a new marker type cannot miss it.
 * A magnitude test only: NaN is not out of range here and passes.
 */
function storedInRange(x: number, y: number, z: number): boolean {
  return !(Math.abs(x) > FLOAT32_MAX) && !(Math.abs(y) > FLOAT32_MAX) && !(Math.abs(z) > FLOAT32_MAX);
}

const LAYER_TOLERANCE = 0.05;
const UNRESOLVED_LAYER = 0xffffffff;

/** Opt-in modal channels this engine can capture (DD-012 D3, #189). Requested via
 *  `ParseOptions.modalChannels`; unknown ids are ignored with a warning. Extend as later phases
 *  (spindle/laser already covered by `toolPower`; #180's fan/temp/accel land here next). */
const SUPPORTED_MODAL_CHANNELS = new Set(['toolPower']);

interface Cmd {
  /** All G/M/T command words on the line, in source order (real CNC posts multiple per line, e.g.
   *  `G20 G17 G90`, `G91 G81 …`, `S3400 M3`). FDM slicers emit exactly one → `codes.length === 1`. */
  codes: string[];
  params: Record<string, number>;
}

const SPLIT_LETTERS = /([a-zA-Z])/g;

/** Millimetres per inch: G20 words are multiplied by this so the IR is always mm (#578). */
const MM_PER_INCH = 25.4;
/** Info code, once per file: the file declared G20 and its inch words were converted to mm (#578). */
const UNITS_CONVERTED_WARN = 'units-converted';
/** Words that carry a length and are scaled under G20: axes, arc centre offsets, arc / canned-retract R,
 *  G83 peck Q, feedrate (in/min → mm/min) and E (Marlin scales E under G20 too). P, L, S, T are not lengths. */
const INCH_LENGTH_WORDS = ['x', 'y', 'z', 'i', 'j', 'k', 'r', 'q', 'f', 'e'] as const;

/** Warning code: a `(` comment that is never closed or is nested (LinuxCNC errors on both). */
const UNBALANCED_PAREN_WARN = 'unbalanced-paren-comment';
/** A text-argument line (#592): everything after its leading command word is TEXT, not G-code. It starts
 *  (after an optional `N` line number) with a multi-letter word (a dialect/macro command such as
 *  `EXCLUDE_OBJECT_START NAME=cube_(1`, `RESPOND MSG=…`, `SET_PIN …`) or with one of Marlin's text-argument
 *  M-codes: `M117` message, `M118` echo, `M486` object name, `M23` / `M28` / `M32` / `M33` / `M928` file name
 *  (any case). Such a line is lexed by {@link lexTextLine}, never by the plain or the parametric lexer; it is
 *  never reported as an unbalanced comment, and its `;` comment starts at the first `;` as it always did.
 *  Group 1 is the M-code number; it is absent for a multi-letter command. */
const TEXT_ARGUMENT_LINE = /^\s*(?:n\d+\s*)?(?:[A-Za-z_][A-Za-z_]|m(117|118|486|23|28|32|33|928)(?!\d))/i;
/** The M486 words that are numbers (object index, count, cancel, un-cancel, current); `A` starts the name. */
const M486_NUMERIC_WORDS = ['s', 't', 'p', 'u', 'c'] as const;

/** True for a {@link TEXT_ARGUMENT_LINE}. A line that starts `G<digit>` (most FDM lines) or `;` is never
 *  one, and skips the regex. */
function isTextArgumentLine(line: string): boolean {
  const c0 = line.charCodeAt(0);
  if (c0 === 59) return false; // ';'
  if (c0 === 71 || c0 === 103) {
    const c1 = line.charCodeAt(1);
    if (c1 >= 48 && c1 <= 57) return false; // 'G' / 'g' + digit
  }
  return TEXT_ARGUMENT_LINE.test(line);
}

/**
 * Lex a text-argument line (#592): only its leading command word counts. A multi-letter command has no
 * code and no words (dialects still match its raw line); M117 / M118 / M23 / M28 / M32 / M33 / M928 are
 * their code alone; M486 is its code plus the numeric S / T / P / U / C words written before the first `A`.
 * No letter inside the text is ever read as a G / M / T word or a parameter.
 */
function lexTextLine(line: string, onOutOfRange?: (key: string) => void): Cmd {
  const m = TEXT_ARGUMENT_LINE.exec(line)!;
  if (m[1] === undefined) return { codes: [], params: {} };
  const code = `m${m[1]}`;
  if (code !== 'm486') return { codes: [code], params: {} };
  const rest = line.slice(m[0].length); // lexLine drops any `;` comment itself
  const a = rest.search(/a/i);
  // Lexed after the M486 word so a T is its count, not a tool change; any code in it is dropped.
  const { params: all } = lexLine('M486' + (a === -1 ? rest : rest.slice(0, a)), onOutOfRange);
  const params: Record<string, number> = {};
  for (const k of M486_NUMERIC_WORDS) if (all[k] !== undefined) params[k] = all[k];
  return { codes: [code], params };
}

/**
 * Lex a line into its G/M/T command words plus the axis/param words. Real CNC G-code routinely puts
 * several commands on one line and prefixes lines with `N` line numbers; both are handled here.
 * `N`-words (line numbers) are dropped, and non-command letters become params. FDM lines have a single
 * command word, so `codes = [thatCommand]` and behavior is byte-identical to the inherited lexer.
 */
function lexLine(line: string, onOutOfRange?: (key: string) => void): Cmd {
  // `( … )` is a comment in RS274NGC / Fanuc / Mach, never code: strip it before the `;` split (so a `;`
  // inside parens does not truncate the line), exactly as the parametric path does. A line without `(`
  // (every FDM slicer line) skips the scan and is byte-identical.
  const code = line.indexOf('(') === -1 ? line : stripParenComments(line);
  const body = code.trim().split(';')[0];
  const parts = body
    .split(SPLIT_LETTERS)
    .slice(1)
    .map((s) => s.trim());
  const codes: string[] = [];
  const params: Record<string, number> = {};
  let sawCommand = false;
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const key = parts[i].toLowerCase();
    const cc = key.charCodeAt(0);
    if (cc < 97 || cc > 122) continue; // not a letter
    const value = parts[i + 1];
    // A real G-code word is a letter followed by a NUMBER. This guard rejects letters embedded in
    // extended-command words (Klipper `EXCLUDE_OBJECT … POLYGON=…`, `CENTER=`, `NAME=`) where a letter
    // is followed by another letter or `=…` — the inherited lexer skipped these by only reading the
    // first word; scanning every letter must not resurrect them as commands/params.
    const num = value.trim() === '' ? NaN : Number(value);
    if (key === 'g' || key === 'm') {
      if (Number.isFinite(num)) {
        codes.push(`${key}${num}`); // e.g. 'g1', 'm3' — leading zeros normalized
        sawCommand = true;
      }
    } else if (key === 't' && !sawCommand) {
      // `T` is a tool-select command only as the LEADING command word (`T1 M6`). After an M-code it is
      // that code's parameter, NOT a tool change — e.g. Marlin `M486 T<count>`, `M104 T<tool> S<temp>`.
      if (Number.isFinite(num)) {
        codes.push(`t${num}`);
        sawCommand = true;
      }
    } else if (key === 'n') {
      // Line number — not a command, not a motion word. Ignored (fixes Fanuc/Mach/TinyG files).
    } else {
      const p = parseFloat(value);
      // A word that is not a number is dropped silently (as always). One that IS a number but too big
      // for the IR's float32 channels (it would be stored as ±Infinity) is dropped too, and reported.
      if (Number.isNaN(p)) continue;
      if (Math.abs(p) <= FLOAT32_MAX) params[key] = p;
      else onOutOfRange?.(key);
    }
  }
  return { codes, params };
}

interface PathState {
  type: 'extrusion' | 'cut' | 'travel';
  tool: number;
  segStart: number;
  startZ: number;
  /** True when any CONSECUTIVE vertex pair's z delta exceeds the tolerance —
   *  the inherited non-planar check is per-step, so vase-mode's tiny continuous
   *  z rise does NOT trigger it. */
  nonPlanar: boolean;
  pointCount: number;
}

interface LayerRec {
  z: number;
  height: number;
  segStart: number;
  segEnd: number;
}

/** Internal engine surface shared by the sync, async, and streaming drivers. Not public API. */
export interface Engine {
  text: string;
  limits: ParseLimits;
  processLine(rawLine: string, offset: number): void;
  stopped(): boolean;
  markInputTooBig(): void;
  /**
   * Interpret the buffered `text` as an RS274NGC O-word program (DD-017 Phase 2). Called by the
   * in-memory drivers INSTEAD of the forward-only line loop when `programUsesOWords(text)` is true;
   * the interpreter re-feeds every plain line through `processLine`, so geometry stays on one path.
   */
  runOWordFlow(): void;
  /**
   * Streaming only: record that an O-word control line was seen but NOT interpreted (control flow needs a
   * fully-buffered program — DD-017 §4.1). Discloses once and marks the parametric capability degraded;
   * the line still runs linearly (the honest pre-Phase-2 behaviour), never silently as if flow had run.
   */
  noteUninterpretedOWord(srcByte: number): void;
  /** Streaming driver: record the true source byte count as it becomes known. */
  setSourceBytes(bytes: number): void;
  /**
   * Progressive-preview delta (issue #60): copy segments [fromSeg, cut) where
   * `cut` is the current path boundary — every included segment has a resolved
   * layer. Returns null when nothing new is ready or the copy would break the
   * §7.2 buffer budget (snapshots are skippable; the parse never is).
   */
  snapshot(fromSeg: number): { slice: ToolpathIR; upTo: number } | null;
  finish(cancelledAtByte?: number): ParseResult;
}

/** Internal: build an engine over decoded text (streaming passes '' and feeds lines itself). */
export function createEngine(input: string | Uint8Array, opts: ParseOptions): Engine {
  const limits = resolveParseLimits(opts.limits);
  // ONE iteration budget per parse (DD-017 §4.5, #598): O-word loop work and canned-cycle L repeats draw from it.
  const programBudget = createProgramBudget(limits.maxProgramIterations);
  const tolerance = opts.minLayerThreshold ?? LAYER_TOLERANCE;
  const text = typeof input === 'string' ? input : new TextDecoder().decode(input);
  let byteLength = typeof input === 'string' ? text.length : input.byteLength;

  const warnings = new Map<string, Warning>();
  const stats: ParseStats = {
    bytes: byteLength,
    lines: 0,
    commands: 0,
    segments: 0,
    points: 0,
    retractions: 0,
    deretractions: 0,
    feedrateChanges: 0,
    others: 0,
    extrusionDistance: 0,
    warningsByCode: {}
  };
  // `params` (WARNING_PARAM_KEYS) follow the message: the first occurrence keeps them, repeats only count.
  const warn = (
    code: string,
    message: string,
    srcByte?: number,
    severity: 'info' | 'warn' = 'warn',
    params?: WarningParams
  ): void => {
    stats.warningsByCode[code] = (stats.warningsByCode[code] ?? 0) + 1;
    const existing = warnings.get(code);
    if (existing) {
      existing.count = (existing.count ?? 1) + 1;
    } else if (warnings.size < limits.maxWarnings) {
      const w: Warning = { code, message, severity, srcByte, count: 1 };
      // No `params` key at all when there are none: warnings without params stay byte-identical.
      if (params !== undefined) w.params = params;
      warnings.set(code, w);
    }
  };
  // `command` is the lexer's normalized word (a letter + String(number), or a fixed text-line code such as
  // 'm117'), never raw file text: at most ~25 characters, so it needs no length cap.
  const warnUnsupported = (command: string, offset: number): void =>
    warn('unsupported-command', `unsupported command '${command}' preserved as metadata`, offset, 'warn', {
      command
    });

  // Opt-in modal channels (DD-012 D3): dedupe, keep supported, warn (once) on any unknown id.
  const requestedModal: string[] = [];
  for (const id of opts.modalChannels ?? []) {
    if (!SUPPORTED_MODAL_CHANNELS.has(id)) {
      warn('modal-channel-unsupported', `Ignoring unsupported modal channel '${id}'.`);
    } else if (!requestedModal.includes(id)) {
      requestedModal.push(id);
    }
  }
  const wantToolPower = requestedModal.includes('toolPower');
  const writer = new SegmentWriter(limits.maxBufferBytes, requestedModal);

  // Machine state (port of State.initial + Interpreter fields).
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let tool = 0;
  let units: Units = 'mm';
  let unitsSeen = false;
  let modalFeed = NaN;

  // Motion-model modal state (DD-010 E10 phase 1). `xyzAbsolute` (G90/G91) and the extruder mode
  // resolve the effective per-move E delta and the extrude/travel classification. Defaults are the
  // firmware power-on convention: absolute XYZ, absolute E. `eModeExplicit` is set only by M82/M83;
  // `lastE` is the running absolute-E datum (also reset by `G92 E`).
  let xyzAbsolute = true;
  let positioningSeen = false; // any G90/G91 observed → positioningMode 'known'
  let eModeExplicit: 'absolute' | 'relative' | null = null; // M82/M83; null = infer
  let lastE = 0;
  const extruderFollowsPositioning = opts.extruderFollowsPositioning === true;

  // Arc-plane modal state (DD-010 D3, #157, E10 phase 2). G17=XY (default, power-on),
  // G18=XZ, G19=YZ. Arc flattening runs in the active plane; the through axis ramps linearly.
  let arcPlane: 'xy' | 'xz' | 'yz' = 'xy';
  let arcPlaneSeen = false; // any G17/G18/G19 observed → arcPlanes 'known'

  // Coordinate systems (DD-010 D4, #158, E10 phase 3). The IR stays in the logical/work frame
  // (Option A): the emitted position is `commanded + activeWcsOffset + g92off`. FDM slicer files use
  // the identity WCS with no G92, so every offset is 0 → the corpus is byte-identical. G54–G59 select
  // a per-system offset (settable via G10 L2/L20); G92 X/Y/Z shifts the datum without motion; G53 is a
  // one-shot machine-coordinate bypass for the following move.
  let activeWcs = 0; // 0..5 → G54..G59; G54 (identity) is the power-on default
  const wcsOffsets = Array.from({ length: 6 }, () => ({ x: 0, y: 0, z: 0 }));
  let g92x = 0;
  let g92y = 0;
  let g92z = 0;
  let coordSystemSeen = false; // any G53/G54–G59/G92-XYZ/G10 → coordinateSystem 'known'
  let g53OneShot = false; // next move ignores the work offset (machine coordinates)

  // Tool-state modal (DD-012 D2/D4, #189). Spindle/laser on (M3/M4) engages the tool; M5 disengages.
  // A FEED move (G1/G2/G3) with no extrusion E while the tool is engaged is a Cut (productive); a
  // rapid (G0) stays Travel even with the tool engaged (refined #189). FDM slices never issue M3/M4,
  // so toolEngaged stays false and their classification is byte-identical.
  let toolEngaged = false;
  let toolStateSeen = false; // any M3/M4/M5 observed → cutMoves capability 'known'
  // Pen-plotter pen state (#579). Only exists when `opts.pen` is set; unset, penDownServo stays false and
  // zPenOn stays false, so every classification below is byte-identical to a parse without the option.
  const pen = resolvePen(opts.pen);
  let penDownServo = false; // latest matching M280 put the pen down
  let penSeen = false; // a matching M280 (servo) or a Z-rule pen-down feed move (z) was seen → penState 'known'
  let zWordSeen = false; // a move named Z earlier in the file (so the current Z is a reading, not the power-on 0)
  let zRuleOff = false; // an E word, M3/M4, or an FDM start-sequence code appeared earlier: the Z rule never applies after that
  /**
   * Z-rule pen-down for a move from Z `from` to Z `to`: the pen was down and stays down (plunge/lift are
   * Travel). The caller sets `zRuleOff` for a move that carries E BEFORE asking, so that move never counts.
   */
  const zThreshold = pen !== null && pen.kind === 'z' ? pen.threshold : NaN; // NaN: every comparison is false
  const zPenDown = (from: number, to: number): boolean => {
    if (zRuleOff) return false;
    // The pen height is only known once a Z was commanded; the power-on Z = 0 is not a reading.
    if (zWordSeen && from <= zThreshold && to <= zThreshold) {
      penSeen = true;
      zStrokeFired = true;
      return true;
    }
    return false;
  };
  // Conflict (#619): the Z rule counted pen-down strokes, then the file showed FDM / spindle codes. The strokes
  // stay Cut (partial previews already showed them), but penState drops to 'inferred' and one warning says so.
  let zStrokeFired = false; // the move being classified was a Z-rule stroke
  let zStrokeSegments = 0; // segments drawn as Z-rule strokes so far
  let penConflict = false;
  let penConflictSegments = 0;
  let penConflictByte: number | undefined;
  let penConflictSpindle = false; // the code that gave the file away was M3/M4 (a spindle or laser), not an FDM code
  const turnZRuleOff = (srcByte: number, spindle = false): void => {
    if (!zRuleOff && zStrokeSegments > 0) {
      penConflict = true;
      penConflictSegments = zStrokeSegments;
      penConflictByte = srcByte;
      penConflictSpindle = spindle;
    }
    zRuleOff = true;
  };
  let modalS = NaN; // current modal spindle/laser S value (power / RPM); NaN until first seen (#189)
  let modalMotion: 'g0' | 'g1' | 'g2' | 'g3' | null = null; // last G0–G3 mode for modal-motion lines (#189)
  // Canned drilling cycle state (DD-012 phase 2, #189). Z/R/Q/initial-plane are captured when the
  // cycle is defined and retained across modal (bare X/Y) repeats until G80 or a G0–G3 cancels it.
  let cannedCycle: 'g81' | 'g82' | 'g83' | null = null;
  let cannedZ = 0; // final drill depth (absolute)
  let cannedR = 0; // retract / reference plane (absolute Z)
  let cannedQ = 0; // peck increment (G83)
  let cannedInitialZ = 0; // Z when the cycle activated — the G98 retract plane
  let cannedRetractInitial = true; // G98 (retract to initial Z) vs G99 (retract to R); modal, default G98
  let cannedZSet = false; // a Z / R word was ever given (else the cycle runs on the 0 default, which is disclosed)
  let cannedRSet = false;
  let cannedRWord = 0; // the R / Z words as last written (sticky numbers); G91 re-derives the planes from them
  let cannedZWord = 0;
  let cannedCyclesSeen = false; // any G81/G82/G83 expanded → cannedCycles capability 'known'
  // RS274NGC parametric programs (DD-017 Phase 1, #189 phase 7). The store + expression evaluator resolve
  // `#params`/`[expr]` on any line that uses them; non-parametric lines never touch it (byte-identical).
  // The system-parameter allow-list (#5420–#5422 = current position) reads live engine position. The engine
  // tracks millimetres, but LinuxCNC returns these in the program's units, so under G20 they read inches
  // (and the inch word they feed is scaled back to mm once, at the point of use: no double scaling, #578).
  const rs274 = new Rs274Context(warn, () =>
    units === 'in' ? { x: sx / MM_PER_INCH, y: sy / MM_PER_INCH, z: sz / MM_PER_INCH } : { x: sx, y: sy, z: sz }
  );

  // Per-axis position certainty (DD-010 D4 amendment, #158). A G31 probe endpoint is reached at
  // RUNTIME (workpiece contact), not the commanded value, so it marks the probed axes uncertain. A
  // following G92 then RESYNCS the logical frame at the datum (rather than datum-shifting a stale
  // position); an absolute move re-establishes certainty. Independent of the work offsets above.
  let certainX = true;
  let certainY = true;
  let certainZ = true;
  const offX = (): number => (g53OneShot ? 0 : wcsOffsets[activeWcs].x + g92x);
  const offY = (): number => (g53OneShot ? 0 : wcsOffsets[activeWcs].y + g92y);
  const offZ = (): number => (g53OneShot ? 0 : wcsOffsets[activeWcs].z + g92z);

  /**
   * Effective per-move E delta from the modal extruder mode (DD-010 D1/D2 precedence:
   * explicit M82/M83 → firmware-conditioned G90/G91 → absolute default). Updates `lastE`.
   * For relative E the delta is the raw word (byte-identical to the pre-E10 engine for the
   * M83 corpus); for absolute E it is `eParam − lastE`.
   */
  const resolveEDelta = (eParam: number | undefined): number => {
    if (eParam === undefined) return 0;
    const absolute =
      eModeExplicit !== null ? eModeExplicit === 'absolute' : extruderFollowsPositioning ? xyzAbsolute : true; // firmware-neutral default: absolute, disclosed 'inferred'
    const delta = absolute ? eParam - lastE : eParam;
    lastE = absolute ? eParam : lastE + eParam;
    return delta;
  };

  /**
   * Logical (work-frame) target for one axis given the positioning mode (G90/G91) and the active
   * work offset (DD-010 D4). Absolute: `word + off`; relative: `cur + word` (the offset is already
   * baked into `cur`); an absent word holds the current logical position. With `off === 0` (the
   * identity WCS + no G92) this reduces to the pre-#158 `word ?? cur`, so the corpus is byte-identical.
   */
  const nextAxis = (cur: number, word: number | undefined, off = 0): number =>
    xyzAbsolute ? (word !== undefined ? word + off : cur) : cur + (word ?? 0);

  // Floating origin (DD-001 §4.6): fixed at the first emitted segment's start.
  let originSet = false;
  let ox = 0;
  let oy = 0;
  let oz = 0;

  // Path + layer tracking (port of Job/LayersIndexer semantics).
  let path: PathState | null = null;
  let prevX = 0;
  let prevY = 0;
  let prevZ = 0;
  const layers: LayerRec[] = [];
  let layersActive = true;
  let layersCleared = false;
  let carryLayer = 0;
  let unindexedPaths = 0;
  const toolsSeen = new Set<number>();

  let stopReason: StopReason | undefined;
  let truncatedAtByte: number | undefined;
  let currentSrcByte = 0;

  // Retraction/unretraction events (DD-009 D1, #148): E-only moves emit no segment,
  // so their position is captured here in ABSOLUTE coords and rebased to the origin
  // at IR assembly (mirroring segment positions). Physical convention: E<0 pulls
  // filament back = 'retract'; E>0 (no XYZ) pushes it out = 'unretract'.
  const retractionEvents: {
    x: number;
    y: number;
    z: number;
    kind: 'retract' | 'unretract';
    srcByte: number;
    segIndex: number;
  }[] = [];

  // M600 filament-swap color-change boundaries (DD-009 D2 amendment, #147): a marker
  // with a position but no motion segment, captured here in ABSOLUTE coords and rebased
  // to the origin at IR assembly (like retractions). Detected in the parser — M600 is
  // firmware-universal — so a bare M600 is honored even with no dialect detected.
  const colorChangeEvents: {
    x: number;
    y: number;
    z: number;
    segIndex: number;
    srcByte: number;
    tool: number;
  }[] = [];

  // Segments dropped because a stored position or E delta is beyond float32 (#510). They count toward
  // `maxSegments` like stored ones: otherwise a run of dropped segments (an arc whose every point is out of
  // range) never reaches the budget and loops for as long as its arc length says (#525).
  let droppedSegments = 0;
  const segmentBudgetReached = (): boolean => {
    if (writer.count + droppedSegments < limits.maxSegments) return false;
    stopReason = {
      code: 'E_LIMIT_SEGMENTS',
      message: `segment limit ${limits.maxSegments} reached`,
      srcByte: currentSrcByte
    };
    return true;
  };
  const warnStoredOutOfRange = (what: string): void => {
    warn(
      NUMBER_OUT_OF_RANGE_WARN,
      `a stored position is beyond the float32 range the toolpath stores; ${what} dropped`,
      currentSrcByte
    );
  };

  const emitSegment = (x: number, y: number, z: number, eDelta: number, kind: number): boolean => {
    if (segmentBudgetReached()) return false;
    if (!originSet) {
      originSet = true;
      ox = prevX;
      oy = prevY;
      oz = prevZ;
    }
    // Each word was range-checked on its own, but an in-range word can still overflow once it is stored as
    // an origin-relative position (G91 accumulation, or a far G92 origin plus a far move). float32 would
    // store Infinity, so the segment is dropped with the same warning as an out-of-range word (#510). The
    // machine position still advances, so later moves stay consistent. Only a magnitude test (see
    // `storedInRange`): NaN is not this check's concern, so it passes through.
    const sx0 = prevX - ox;
    const sy0 = prevY - oy;
    const sz0 = prevZ - oz;
    const sx1 = x - ox;
    const sy1 = y - oy;
    const sz1 = z - oz;
    if (!storedInRange(sx0, sy0, sz0) || !storedInRange(sx1, sy1, sz1) || Math.abs(eDelta) > FLOAT32_MAX) {
      warnStoredOutOfRange('segment');
      droppedSegments++;
      prevX = x;
      prevY = y;
      prevZ = z;
      return true;
    }
    try {
      writer.push({
        x0: sx0,
        y0: sy0,
        z0: sz0,
        x1: sx1,
        y1: sy1,
        z1: sz1,
        e: eDelta,
        feedrate: modalFeed,
        kind,
        tool: path?.tool ?? tool,
        layer: UNRESOLVED_LAYER,
        srcByte: currentSrcByte,
        // toolPower is the modal S while a tool is engaged; NaN when off (M5 / never engaged) — an
        // honest "no cutting power here", not a fabricated 0. Only built when requested (DD-012 D3).
        modal: wantToolPower ? { toolPower: toolEngaged ? modalS : NaN } : undefined
      });
      if (zStrokeFired) zStrokeSegments++; // only segments actually stored count as strokes (#619)
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        stopReason = { code: 'E_LIMIT_BUFFER_BYTES', message: err.message, srcByte: currentSrcByte };
        return false;
      }
      if (err instanceof RangeError) {
        // Engine-level allocation failure (§7.2 amendment): mapped to the same
        // structured bounded result, never an unhandled exception or dead worker.
        stopReason = {
          code: 'E_LIMIT_BUFFER_BYTES',
          message: `platform allocation failure: ${err.message}`,
          srcByte: currentSrcByte
        };
        return false;
      }
      throw err;
    }
    if (path && Math.abs(z - prevZ) > tolerance) {
      path.nonPlanar = true;
    }
    prevX = x;
    prevY = y;
    prevZ = z;
    if (path) {
      path.pointCount++;
    }
    return true;
  };

  /** Port of Job.finishPath + Job.indexPath (LayersIndexer.sortIn) + adapter carry-forward. */
  const finishPath = (): void => {
    if (path === null) return;
    const segEnd = writer.count - 1;
    if (segEnd < path.segStart) {
      path = null;
      return;
    }
    let resolved: number | undefined;
    if (layersActive) {
      // Non-planar check: extrusion path with a consecutive z step beyond tolerance.
      if (path.type === 'extrusion' && path.nonPlanar) {
        // NonPlanarExtrusionError semantics: clear the layer index entirely.
        layers.length = 0;
        layersActive = false;
        layersCleared = true;
        warn('layers-cleared-non-planar', 'Non-planar extrusion detected; layer index cleared.', currentSrcByte);
      } else {
        if (path.type === 'extrusion') {
          const newZ = path.startZ;
          const last = layers[layers.length - 1];
          if (!last || newZ - last.z > tolerance) {
            const lastZ = last?.z || 0;
            layers.push({ z: newZ, height: newZ - lastZ, segStart: path.segStart, segEnd });
          }
        }
        const last = layers[layers.length - 1];
        if (last) {
          resolved = layers.length - 1;
          if (segEnd > last.segEnd) last.segEnd = segEnd;
          if (path.segStart < last.segStart) last.segStart = path.segStart;
        }
      }
    }
    if (resolved !== undefined) {
      carryLayer = resolved;
    } else {
      unindexedPaths++;
    }
    writer.setLayerRange(path.segStart, segEnd, resolved ?? carryLayer);
    toolsSeen.add(path.tool);
    path = null;
  };

  const breakPath = (type: 'extrusion' | 'cut' | 'travel'): void => {
    finishPath();
    path = {
      type,
      tool,
      segStart: writer.count,
      startZ: sz,
      nonPlanar: false,
      pointCount: 1
    };
    // breakPath adds the current position as the path's starting vertex.
    prevX = sx;
    prevY = sy;
    prevZ = sz;
  };

  // Map a resolved path type to its MoveKind bit (DD-012 D2). `cut` only ever arises on a feed move
  // when the tool is engaged and E is absent, so FDM (never `cut`) is byte-identical.
  const kindForPath = (t: 'extrusion' | 'cut' | 'travel'): number =>
    t === 'extrusion' ? MoveKind.Extrude : t === 'cut' ? MoveKind.Cut : MoveKind.Travel;

  const g0 = (p: Record<string, number>, rapid: boolean): boolean => {
    const ok = g0Move(p, rapid);
    zStrokeFired = false; // the flag is true only while a Z-rule stroke is being emitted
    return ok;
  };
  const g0Move = (p: Record<string, number>, rapid: boolean): boolean => {
    const { x, y, z, e, f } = p;
    // Classify on the true per-move delta, not the raw E word (DD-010 D1). For the M83/relative
    // corpus the delta equals the word, so output is byte-identical to the pre-E10 engine.
    const eDelta = resolveEDelta(e);
    // #579: E that actually moves the filament is not a pen plotter for the Z rule. A no-op `E0` (gcodeplot's
    // header writes `G01 E0; no extrusion`) says nothing, and a move that names E is still never a stroke.
    if (eDelta !== 0) turnZRuleOff(currentSrcByte);
    if (x === undefined && y === undefined && z === undefined) {
      if (eDelta > 0) stats.retractions++;
      else if (eDelta < 0) stats.deretractions++;
      else if (f !== undefined) stats.feedrateChanges++;
      if (e !== undefined && eDelta !== 0) {
        retractionEvents.push({
          x: sx,
          y: sy,
          z: sz,
          kind: eDelta < 0 ? 'retract' : 'unretract',
          srcByte: currentSrcByte,
          segIndex: writer.count
        });
      } else stats.others++;
      if (f !== undefined) modalFeed = f;
      return true;
    }
    stats.points++;
    if (f !== undefined) modalFeed = f;
    // A rapid (G0) is a non-cutting positioning traverse — Travel even while the tool is engaged
    // (a router keeps its spindle on during rapids; a GRBL-laser gates the beam off during G0). Only
    // a FEED move (G1/G2/G3) with the tool engaged and no extrusion is a Cut (DD-012 D2, refined #189).
    // #579: a pen-down feed move (servo M280 state, or the Z rule) is a Cut like a spindle-engaged one.
    const pathType =
      eDelta > 0
        ? 'extrusion'
        : !rapid && (toolEngaged || penDownServo || (e === undefined && zPenDown(sz, nextAxis(sz, z, offZ()))))
          ? 'cut'
          : 'travel';
    if (z !== undefined) zWordSeen = true;
    if (path === null || path.type !== pathType) {
      breakPath(pathType);
    }
    if (eDelta > 0) stats.extrusionDistance += eDelta;
    sx = nextAxis(sx, x, offX());
    sy = nextAxis(sy, y, offY());
    sz = nextAxis(sz, z, offZ());
    // An absolute commanded move re-establishes certainty for the axes it names (#158).
    if (xyzAbsolute) {
      if (x !== undefined) certainX = true;
      if (y !== undefined) certainY = true;
      if (z !== undefined) certainZ = true;
    }
    g53OneShot = false; // one-shot machine-coordinate bypass consumed by this move
    return emitSegment(sx, sy, sz, eDelta, kindForPath(pathType));
  };

  const g2 = (p: Record<string, number>, cw: boolean): boolean => {
    const ok = g2Move(p, cw);
    zStrokeFired = false;
    return ok;
  };
  const g2Move = (p: Record<string, number>, cw: boolean): boolean => {
    const { e, f } = p;
    let { r } = p;
    if (f !== undefined) modalFeed = f;
    // E is delta-based (DD-010 D1) so M82 arcs classify correctly and `lastE` stays consistent with g0.
    const eDelta = resolveEDelta(e);
    // Same rule as a linear move (g0): only a POSITIVE delta extrudes. A negative one (a retract during
    // the arc) is not an extrusion, so it is a Cut with the tool engaged and a Travel otherwise (#507).
    if (eDelta !== 0) turnZRuleOff(currentSrcByte); // #579, as in g0
    const pathType =
      eDelta > 0
        ? 'extrusion'
        : toolEngaged || penDownServo || (e === undefined && zPenDown(sz, nextAxis(sz, p.z, offZ())))
          ? 'cut'
          : 'travel';
    if (p.z !== undefined) zWordSeen = true;
    if (path === null || path.type !== pathType) {
      breakPath(pathType);
    }
    if (eDelta > 0) stats.extrusionDistance += eDelta;

    // Absolute targets, honoring G90/G91 (DD-010 D2 — the deferred G91-arc geometry lands here, #157)
    // and the active work offset (DD-010 D4, #158). I/J/K are ALWAYS current-relative center offsets.
    const tx = nextAxis(sx, p.x, offX());
    const ty = nextAxis(sy, p.y, offY());
    const tz = nextAxis(sz, p.z, offZ());
    g53OneShot = false; // one-shot machine-coordinate bypass consumed by this move

    // Select the active arc plane (DD-010 D3): (sa,sb)→(ta,tb) is the in-plane arc with center offsets
    // (oa,ob); sc→tc is the through axis (linear ramp). XY reproduces the pre-#157 math exactly, so the
    // XY-arc corpus stays byte-identical; only G18/G19 arcs newly flatten in the correct plane.
    const [sa, sb, sc, ta, tb, tc, oa, ob] =
      arcPlane === 'xz'
        ? [sx, sz, sy, tx, tz, ty, p.i, p.k]
        : arcPlane === 'yz'
          ? [sy, sz, sx, ty, tz, tx, p.j, p.k]
          : [sx, sy, sz, tx, ty, tz, p.i, p.j];

    // An omitted centre offset is 0 (RS274NGC / Marlin), but only when R is absent. Reading it straight
    // from the word made the segment count NaN, so the arc collapsed to a single chord (#522).
    let ia = oa ?? 0;
    let ib = ob ?? 0;
    // Disclosure tolerance for "this arc does not close": LinuxCNC rejects such arcs, Marlin draws them, so the
    // parser draws them too and says so. 0.005 mm plus 0.1% of the radius absorbs slicer rounding. Coordinates are
    // already millimetres here (G20 words are converted at lexing, #578), so one tolerance serves both units.
    const arcTolerance = (radius: number): number => 0.005 + 0.001 * radius;
    if (r) {
      const deltaA = ta - sa;
      const deltaB = tb - sb;
      const minR = Math.sqrt(Math.pow(deltaA / 2, 2) + Math.pow(deltaB / 2, 2));
      if (Math.abs(r) < minR - arcTolerance(minR)) {
        warn(
          'arc-radius-too-small',
          `G2/G3 radius ${Math.abs(r)} is smaller than half the chord ${minR}; the radius was raised to half the chord (a half circle).`,
          currentSrcByte
        );
      }
      // A negative R selects the arc longer than 180°: clamp the magnitude only, so the sign survives
      // to the long-way test below (clamping the signed value turned every negative R into +minR).
      r = r < 0 ? -Math.max(-r, minR) : Math.max(r, minR);
      const dSquared = Math.pow(deltaA, 2) + Math.pow(deltaB, 2);
      if (dSquared === 0) {
        // Start == target with R: the centre is undefined (LinuxCNC rejects it). Dividing by the zero chord
        // made the centre NaN; draw a point and say so.
        warn(
          'arc-radius-degenerate',
          'G2/G3 arc with an R radius has the same start and target; the centre is undefined, so no arc is drawn (use I/J for a full circle).',
          currentSrcByte
        );
        ia = 0;
        ib = 0;
      } else {
        const hSquared = Math.pow(r, 2) - dSquared / 4;
        // With r raised to exactly half the chord, r² − d²/4 is 0 in exact arithmetic but can round to a tiny
        // negative; its square root was NaN, and the half circle collapsed to one straight chord. Clamp at 0.
        let hDivD = Math.sqrt(Math.max(0, hSquared / dSquared));
        if ((cw && r < 0.0) || (!cw && r > 0.0)) hDivD = -hDivD;
        ia = deltaA / 2 + deltaB * hDivD;
        ib = deltaB / 2 - deltaA * hDivD;
      }
    }
    if (p.p !== undefined && Math.trunc(p.p) !== 1) {
      warn(
        'arc-turns-ignored',
        `G2/G3 P${p.p} (number of turns) is not applied; the arc is drawn as a single sweep.`,
        currentSrcByte
      );
    }

    // No I/J(/K) and no R: nothing defines the arc. The zero offsets make it a straight move to the target
    // (radius 0, one segment); say so rather than silently drawing a line for an "arc" (#522).
    if (oa === undefined && ob === undefined && !r) {
      warn(
        'arc-missing-center',
        'G2/G3 arc has no I/J/K centre offset and no R radius; drawn as a straight move to the target.',
        currentSrcByte
      );
    }

    const wholeCircle = sa == ta && sb == tb;
    const centerA = sa + ia;
    const centerB = sb + ib;
    const arcRadius = Math.sqrt(ia * ia + ib * ib);
    const arcCurrentAngle = Math.atan2(-ib, -ia);
    const finalTheta = Math.atan2(tb - centerB, ta - centerA);
    const endRadius = Math.hypot(ta - centerA, tb - centerB);
    // Only an I/J/K arc can miss its target: an R arc's centre is derived from the target, and a full circle
    // ends where it starts, so both close by construction.
    const offsetsStated = oa !== undefined || ob !== undefined;
    if (offsetsStated && Math.abs(endRadius - arcRadius) > arcTolerance(arcRadius)) {
      warn(
        'arc-end-off-circle',
        `G2/G3 target is ${endRadius} from the centre but the start is ${arcRadius}; the arc spirals and the last segment jumps to the target.`,
        currentSrcByte
      );
    }

    let totalArc;
    if (wholeCircle) {
      totalArc = 2 * Math.PI;
    } else {
      totalArc = cw ? arcCurrentAngle - finalTheta : finalTheta - arcCurrentAngle;
      if (totalArc < 0.0) totalArc += 2 * Math.PI;
    }
    // One segment per 0.5 mm of arc. An inch arc is already in mm here, so it needs no ×25 compensation (#578).
    let totalSegments = (arcRadius * totalArc) / 0.5;
    if (totalSegments < 1) totalSegments = 1;
    let arcAngleIncrement = totalArc / totalSegments;
    arcAngleIncrement *= cw ? -1 : 1;

    // Through-axis linear ramp from the start toward the target (a helix). The inherited step had the
    // sign reversed, so a helix ramped away from its target and jumped back on the last segment. Planar
    // arcs (through axis unchanged) have a zero step either way, so they stay byte-identical.
    const cStep = (tc - sc) / totalSegments;

    const kind = kindForPath(pathType) | MoveKind.ArcSegment;
    const eachE = e !== undefined ? eDelta / Math.max(1, Math.ceil(totalSegments)) : 0;

    // Map an in-plane point (pa,pb) + through-axis pc back to (x,y,z) for the active plane.
    const toXYZ = (pa: number, pb: number, pcv: number): [number, number, number] =>
      arcPlane === 'xz' ? [pa, pcv, pb] : arcPlane === 'yz' ? [pcv, pa, pb] : [pa, pb, pcv];
    const emitArc = (pa: number, pb: number, pcv: number): boolean => {
      const [px, py, pz] = toXYZ(pa, pb, pcv);
      return emitSegment(px, py, pz, eachE, kind);
    };

    // O(1) range pre-check (#525): every interpolated point lies inside the centre ± radius box in the
    // plane, with its through-axis value between the start's and the target's. If the target or a corner of
    // that box cannot be stored as float32, drop the whole arc now (one dropped segment toward the budget)
    // instead of interpolating up to ~1e39 points that would each be dropped. The start is checked too: it
    // lies on the circle in exact arithmetic, but the centre (start + offset) is rounded, so with a huge
    // offset the box can collapse onto an in-range value while the start is out of range. The origin is the
    // one emitSegment would fix on this arc's first point when none is set yet.
    const rx = originSet ? ox : prevX;
    const ry = originSet ? oy : prevY;
    const rz = originSet ? oz : prevZ;
    const inRange = ([px, py, pz]: [number, number, number]): boolean => storedInRange(px - rx, py - ry, pz - rz);
    if (
      !inRange(toXYZ(sa, sb, sc)) ||
      !inRange(toXYZ(ta, tb, tc)) ||
      !inRange(toXYZ(centerA - arcRadius, centerB - arcRadius, sc)) ||
      !inRange(toXYZ(centerA + arcRadius, centerB + arcRadius, sc))
    ) {
      if (segmentBudgetReached()) return false;
      warnStoredOutOfRange('arc');
      droppedSegments++;
      sx = tx;
      sy = ty;
      sz = tz;
      prevX = tx;
      prevY = ty;
      prevZ = tz;
      return true;
    }

    let pc = sc;
    let currentAngle = arcCurrentAngle;
    for (let moveIdx = 0; moveIdx < totalSegments - 1; moveIdx++) {
      currentAngle += arcAngleIncrement;
      const pa = centerA + arcRadius * Math.cos(currentAngle);
      const pb = centerB + arcRadius * Math.sin(currentAngle);
      pc += cStep;
      if (!emitArc(pa, pb, pc)) return false;
    }
    sx = tx;
    sy = ty;
    sz = tz;
    return emitArc(ta, tb, tc);
  };

  // Canned drilling cycle (DD-012 phase 2, #189): expand G81/G82/G83 into explicit sub-moves so the
  // holes are real geometry (today they emit nothing). Rapids are Travel; the plunge(s) are Cut. Z/R/Q
  // and the initial plane are captured when the cycle is defined and retained across modal repeats.
  // Under G91 the cycle's R plane is `current Z + R` and its depth is `R plane + Z`, so each block (a fresh
  // G8x or a bare X/Y repeat) re-derives both planes from the sticky words (a word given on this very block
  // was stored by the caller just before). A word that was never given reads as 0 in the active distance mode
  // (an increment of 0: the R plane is the current Z, the depth is the R plane); the missing-word warning
  // still fires. G90 never calls this: absolute planes are stored once.
  const rederiveIncrementalPlanes = (): void => {
    cannedR = sz + cannedRWord;
    cannedZ = cannedR + cannedZWord;
  };

  // L repeat count (LinuxCNC §43.6): the whole hole sequence runs L times, each repeat from the XY the last one
  // ended at, so under G91 the X/Y increment steps along a row of holes and under G90 the hole is repeated in
  // place. Absent → 1. An L that is not a positive integer (0, negative, a fraction, NaN) draws once and warns
  // (`canned-cycle-bad-repeat`, deduped by code). The planes are NOT re-derived per repeat (the clear Z is
  // fixed when the block starts). Each repeat draws one unit from the program budget (`maxProgramIterations`,
  // shared with O-word loops, DD-017 §4.5, #598), independent of how many segments a hole emits; a block always
  // runs at least once, and a clamp is disclosed (`canned-cycle-repeat-limit`).
  const runCannedCycle = (p: Record<string, number>): boolean => {
    const l = p.l;
    let repeats = 1;
    if (l !== undefined) {
      if (Number.isInteger(l) && l >= 1) {
        // Never negative here: only the interpreter's stopping charge takes `used` past `limit`, and that
        // halts the program before any later line (so any cycle) runs.
        const left = programBudget.limit - programBudget.used;
        const granted = drawFromBudget(programBudget, l);
        repeats = Math.max(granted, 1);
        if (repeats < l) {
          warn(
            'canned-cycle-repeat-limit',
            `L${l} exceeds the program iteration budget (limit ${programBudget.limit}, ${left === 0 ? 'none' : left} left); ` +
              `the cycle ${repeats === 1 ? 'runs once' : `repeats ${repeats} times`}.`,
            currentSrcByte,
            'warn',
            { l, limit: programBudget.limit, left, repeats }
          );
        }
      } else {
        warn(
          'canned-cycle-bad-repeat',
          `L${String(l)} is not a positive integer repeat count; the cycle runs once.`,
          currentSrcByte
        );
      }
    }
    for (let i = 0; i < repeats; i++) if (!runCannedHole(p)) return false;
    return true;
  };

  const runCannedHole = (p: Record<string, number>): boolean => {
    // 0. Preliminary Z move. LinuxCNC g-code.html §43.6: "If the current Z position is below the R position,
    // the Z axis does a rapid move to the R position. This happens only once, regardless of the value of L."
    // It happens BEFORE the XY rapid, at the old XY (Example 2: "The first preliminary move is a maximum rapid
    // move along the Z axis to (X1,Y2,Z4.8), since OLD_Z < clear Z"). Checked at every hole start: after the
    // first hole's retract Z is at or above R, so it cannot fire again.
    if (sz < cannedR) {
      sz = cannedR;
      if (!emitSegment(sx, sy, sz, 0, MoveKind.Travel)) return false;
    }
    // 1. Rapid to the hole XY at the current Z.
    sx = nextAxis(sx, p.x, offX());
    sy = nextAxis(sy, p.y, offY());
    g53OneShot = false;
    if (!emitSegment(sx, sy, sz, 0, MoveKind.Travel)) return false;
    // 2. Rapid Z down to the R (reference) plane.
    sz = cannedR;
    if (!emitSegment(sx, sy, sz, 0, MoveKind.Travel)) return false;
    // 3. Feed to depth — one plunge (G81/G82) or a peck loop (G83). Productive → Cut.
    if (cannedCycle === 'g83' && cannedQ > 0 && cannedR > cannedZ) {
      let depth = cannedR;
      while (depth > cannedZ) {
        depth = Math.max(cannedZ, depth - cannedQ);
        sz = depth;
        if (!emitSegment(sx, sy, sz, 0, MoveKind.Cut)) return false; // feed down one peck
        if (depth > cannedZ) {
          sz = cannedR;
          if (!emitSegment(sx, sy, sz, 0, MoveKind.Travel)) return false; // rapid retract to R between pecks
        }
      }
    } else {
      sz = cannedZ;
      if (!emitSegment(sx, sy, sz, 0, MoveKind.Cut)) return false; // single plunge
    }
    // 4. Retract (rapid) to the initial plane (G98) or the R plane (G99).
    // LinuxCNC: retract "to the original Z position (if that is above the R position and the retract mode
    // is G98, OLD_Z), or otherwise to the R position".
    sz = cannedRetractInitial ? Math.max(cannedInitialZ, cannedR) : cannedR;
    if (!emitSegment(sx, sy, sz, 0, MoveKind.Travel)) return false;
    return true;
  };

  const onComment = opts.onComment;
  const onCommand = opts.onCommand;
  const warnOutOfRange = (key: string): void =>
    warn(
      NUMBER_OUT_OF_RANGE_WARN,
      `word '${key.toUpperCase()}' is beyond the float32 range the toolpath stores; dropped`,
      currentSrcByte
    );

  // Units (#578): IR coordinates are always millimetres; `header.units` records what the file declared.
  // G20/G21 take effect for the WHOLE line they are on, before its words are read (RS274NGC order of
  // execution), so `G0 X1 G20` is an inch move. Under G20 every length word is scaled once, here, before
  // the modal F latch, the observer and every handler; the stored state (position, G92/G10 offsets, canned
  // planes) is therefore mm and a later G21 needs no rescale. FDM files never declare G20: their lines
  // take only the `codes` scan and the units test below, so the corpus stays byte-identical.
  // A `G20`/`G21` inside message text (`M117 Printing G20 part`) is text: lexTextLine never yields it (#592).
  let unitsConvertedWarned = false;
  const applyUnits = (cmd: Cmd): void => {
    for (const code of cmd.codes) {
      if (code === 'g20') {
        units = 'in';
        unitsSeen = true;
        if (!unitsConvertedWarned) {
          unitsConvertedWarned = true;
          warn(
            UNITS_CONVERTED_WARN,
            'G20 inch units: coordinates, offsets and feedrates under G20 are converted to millimetres (x 25.4).',
            currentSrcByte,
            'info'
          );
        }
      } else if (code === 'g21') {
        units = 'mm';
        unitsSeen = true;
      }
    }
    if (units !== 'in') return;
    const params = cmd.params;
    for (const key of INCH_LENGTH_WORDS) {
      const v = params[key];
      if (v === undefined) continue;
      const mm = v * MM_PER_INCH;
      // A word that fits float32 in inches can overflow it in mm: drop and disclose it exactly as the lexer
      // does for an out-of-range mm word, never store ±Infinity.
      if (Math.abs(mm) <= FLOAT32_MAX) params[key] = mm;
      else {
        delete params[key];
        warnOutOfRange(key);
      }
    }
  };

  const processLine = (rawLine: string, offset: number): void => {
    stats.lines++;
    currentSrcByte = offset;

    if (rawLine.length > limits.maxLineLength) {
      warn('line-too-long', `line exceeds maxLineLength=${limits.maxLineLength}; skipped`, offset, 'warn', {
        length: rawLine.length,
        limit: limits.maxLineLength
      });
      return;
    }
    // A text-argument line (#592) is decided once, here, before the comment scan, units and both lexers.
    const textLine = isTextArgumentLine(rawLine);
    // DD-005 §4.3 read-only observation points — no effect on lexing or state.
    // A `;` inside `( … )` is part of that paren comment, not the start of a `;` comment — the same split
    // the lexer makes. A line without `(` (every FDM line) keeps the plain `indexOf` and skips the scan.
    const parens = textLine || rawLine.indexOf('(') === -1 ? null : scanParenComments(rawLine);
    if (onComment !== undefined) {
      const ci = parens === null ? rawLine.indexOf(';') : parens.semi;
      if (ci !== -1) onComment(rawLine.slice(ci + 1), offset);
    }
    // RS274NGC parametric programs (DD-017 Phase 1): a line using `#`/`[` is resolved by the parameter +
    // expression interpreter; a `#n = <expr>` assignment executes and the line ends there. Every other
    // line (all FDM, all simple CNC) takes the untouched lexer below — byte-identical.
    let cmd: Cmd;
    // Hot-path gate: a cheap `#`/`[` scan of the RAW line — no allocation. Every FDM line fails this and
    // takes the untouched lexer (byte-identical). A `#`/`[` that turns out to be only inside a comment
    // routes through the resolver, which strips comments and returns 'plain' → the normal lexer.
    // A text-argument line carries only its leading command word; a `#`/`[` in its text is not parametric.
    if (textLine) {
      cmd = lexTextLine(rawLine, warnOutOfRange);
    } else if (lineUsesParametric(rawLine)) {
      const r = rs274.lexLine(rawLine, offset);
      if (r.kind === 'assign' || r.kind === 'empty') return; // assignment applied / nothing to do
      cmd = r.kind === 'cmd' ? { codes: r.codes, params: r.params } : lexLine(rawLine, warnOutOfRange); // 'plain' → normal
    } else {
      cmd = lexLine(rawLine, warnOutOfRange);
    }
    applyUnits(cmd);
    // LinuxCNC rejects an unclosed or nested `(` comment; the plain lexer tolerates both (an unclosed `(`
    // swallows the rest of the line). Disclose it, once per file. Dialect extended commands (Klipper
    // `EXCLUDE_OBJECT_START NAME=cube_(1`) legitimately carry bare parentheses and are not checked.
    if (parens !== null && (parens.unclosed || parens.nested)) {
      warn(
        UNBALANCED_PAREN_WARN,
        parens.unclosed
          ? 'a "(" comment is never closed; the rest of the line is treated as a comment'
          : 'a "(" comment is nested inside another; the outer parentheses close at the matching ")"',
        currentSrcByte
      );
    }
    // Skip only genuinely empty lines. A line with no lexable words but real content (a dialect
    // extended command like `EXCLUDE_OBJECT_START NAME=cube`, a macro) must NOT be dropped — the
    // observer below still forwards its raw line. The body split runs only when there are no words.
    if (cmd.codes.length === 0 && Object.keys(cmd.params).length === 0 && rawLine.split(';')[0].trim() === '') {
      return; // blank or comment-only line
    }
    stats.commands++;
    // Modal S/F latch from params on ANY line — including bare `S1000` / `F600` lines that carry no
    // command word (common in GRBL-laser output). S is captured for toolPower only when requested.
    if (wantToolPower && cmd.params.s !== undefined) modalS = cmd.params.s;
    if (cmd.params.f !== undefined) modalFeed = cmd.params.f;
    let ok = true;
    if (cmd.codes.length === 0) {
      // No G/M/T command word. This is either a dialect extended command (EXCLUDE_OBJECT_*, macros —
      // matched on the raw line, DD-005) or a bare motion/param line. Forward the raw line to the
      // observer so dialects still see it, then continue the active modal motion group if the line
      // carries motion axes (the CNC/LinuxCNC modal form; FDM always emits the G word, so this never
      // runs for FDM — byte-identical).
      if (onCommand !== undefined) {
        onCommand({ gcode: '', params: cmd.params, rawLine, srcByte: offset, segIndex: writer.count });
      }
      if (cmd.params.x !== undefined || cmd.params.y !== undefined || cmd.params.z !== undefined) {
        if (cannedCycle !== null) {
          if (!xyzAbsolute) rederiveIncrementalPlanes();
          ok = runCannedCycle(cmd.params);
        } else if (modalMotion === 'g2' || modalMotion === 'g3') ok = g2(cmd.params, modalMotion === 'g2');
        else if (modalMotion === 'g0' || modalMotion === 'g1') ok = g0(cmd.params, modalMotion === 'g0');
      }
    } else
      for (const gcode of cmd.codes) {
        if (onCommand !== undefined) {
          onCommand({ gcode, params: cmd.params, rawLine, srcByte: offset, segIndex: writer.count });
        }
        // #579: a slicer start sequence (extruder mode, E datum, heater commands) says FDM; a pen plotter
        // never emits these. The Z rule is off from here, so a prime move at a low Z before the first E is not a stroke.
        if (
          gcode === 'm82' ||
          gcode === 'm83' ||
          gcode === 'm104' ||
          gcode === 'm109' ||
          gcode === 'm140' ||
          gcode === 'm190' ||
          (gcode === 'g92' && cmd.params.e !== undefined)
        ) {
          turnZRuleOff(offset);
        }
        switch (gcode) {
          case 'g0':
          case 'g1':
            modalMotion = gcode as 'g0' | 'g1';
            cannedCycle = null; // a G0–G3 motion command cancels the canned-cycle modal group
            ok = g0(cmd.params, gcode === 'g0');
            break;
          case 'g2':
            modalMotion = 'g2';
            cannedCycle = null;
            ok = g2(cmd.params, true);
            break;
          case 'g3':
            modalMotion = 'g3';
            cannedCycle = null;
            ok = g2(cmd.params, false);
            break;
          // Canned drilling cycles (DD-012 phase 2, #189). A fresh G81/G82/G83 captures Z/R/Q + the
          // initial plane and drills the first hole; bare X/Y lines (cannedRepeat) drill more, retaining
          // that state; G80 cancels; G98/G99 set the retract plane.
          case 'g81':
          case 'g82':
          case 'g83':
            cannedCyclesSeen = true;
            cannedCycle = gcode as 'g81' | 'g82' | 'g83';
            cannedInitialZ = sz;
            // R and Z are sticky NUMBERS (kept as written in cannedRWord/cannedZWord). Under G90 the planes
            // are absolute and stored here once. Under G91 they are derived only by rederiveIncrementalPlanes()
            // below: R from this block's current Z first, then Z from the NEW R plane, as in LinuxCNC. So a
            // later G91 block that omits one re-applies it from its own current Z, never a stale absolute plane.
            if (cmd.params.r !== undefined) {
              cannedRWord = cmd.params.r;
              if (xyzAbsolute) cannedR = nextAxis(sz, cmd.params.r, offZ());
              cannedRSet = true;
            }
            if (cmd.params.z !== undefined) {
              cannedZWord = cmd.params.z;
              if (xyzAbsolute) cannedZ = nextAxis(sz, cmd.params.z, offZ());
              cannedZSet = true;
            }
            if (!xyzAbsolute) rederiveIncrementalPlanes();
            if (!cannedZSet || !cannedRSet) {
              warn(
                'canned-cycle-missing-word',
                `${gcode.toUpperCase()} has no ${cannedZSet ? 'R' : cannedRSet ? 'Z' : 'Z or R'} word and none was set earlier; 0 is used.`,
                currentSrcByte
              );
            }
            if (arcPlane !== 'xy') {
              warn(
                'canned-cycle-plane',
                `${gcode.toUpperCase()} drills along Z in the XY plane only; the active plane is ${arcPlane.toUpperCase()}.`,
                currentSrcByte
              );
            }
            if (cmd.params.q !== undefined) cannedQ = Math.abs(cmd.params.q);
            modalMotion = null;
            ok = runCannedCycle(cmd.params);
            break;
          case 'g80':
            cannedCycle = null;
            break;
          case 'g98':
            cannedRetractInitial = true;
            break;
          case 'g99':
            cannedRetractInitial = false;
            break;
          case 'g20':
          case 'g21':
            break; // applied by applyUnits() before this line's words were read (#578)
          case 'g28':
            sx = 0;
            sy = 0;
            sz = 0;
            break;
          case 't0':
          case 't1':
          case 't2':
          case 't3':
          case 't4':
          case 't5':
          case 't6':
          case 't7':
            tool = Number(gcode.slice(1));
            break;
          case 'm600':
            // Manual filament swap = color boundary (#147). A marker, not motion — do
            // NOT break/finish the current path; record position (current head), the
            // next segment index (slot boundary), and the active tool for provenance.
            colorChangeEvents.push({ x: sx, y: sy, z: sz, segIndex: writer.count, srcByte: offset, tool });
            break;
          // Motion-model modal commands (DD-010 E10 phase 1).
          case 'g90':
            xyzAbsolute = true;
            positioningSeen = true;
            break;
          case 'g91':
            xyzAbsolute = false;
            positioningSeen = true;
            break;
          // Arc-plane selection (DD-010 D3, #157, E10 phase 2).
          case 'g17':
            arcPlane = 'xy';
            arcPlaneSeen = true;
            break;
          case 'g18':
            arcPlane = 'xz';
            arcPlaneSeen = true;
            break;
          case 'g19':
            arcPlane = 'yz';
            arcPlaneSeen = true;
            break;
          case 'm82':
            eModeExplicit = 'absolute';
            break;
          case 'm83':
            eModeExplicit = 'relative';
            break;
          // Tool-state modal (DD-012 D2/D4, #189). M3 (CW) / M4 (CCW) engage the spindle/laser;
          // M5 disengages. Drives Cut-vs-Travel classification for non-extrusion moves. The `S` word
          // (power/RPM) is a modal channel handled in a later phase; here we track only engagement.
          case 'm3':
          case 'm4':
            toolEngaged = true;
            toolStateSeen = true;
            turnZRuleOff(offset, true); // #579: a spindle/laser file is not a Z-pen plotter
            break;
          case 'm5':
            toolEngaged = false;
            toolStateSeen = true;
            break;
          // Coordinate systems (DD-010 D4, #158, E10 phase 3).
          case 'g53':
            // One-shot: the following move is in machine coordinates (ignores the work offset).
            g53OneShot = true;
            coordSystemSeen = true;
            break;
          case 'g54':
          case 'g55':
          case 'g56':
          case 'g57':
          case 'g58':
          case 'g59':
            activeWcs = Number(gcode.slice(1)) - 54; // g54→0 … g59→5
            coordSystemSeen = true;
            break;
          case 'g10': {
            // Set a work-coordinate offset. L2 P<n>: set the offset directly. L20 P<n>: set it so the
            // current position reads the given value in WCS n. P1→G54 … P6→G59 (default: active system).
            const l = cmd.params.l;
            const idx = cmd.params.p !== undefined ? Math.round(cmd.params.p) - 1 : activeWcs;
            if (idx >= 0 && idx < 6 && (l === 2 || l === 20)) {
              const w = wcsOffsets[idx];
              const setAxis = (word: number | undefined, cur: number, axis: 'x' | 'y' | 'z') => {
                if (word === undefined) return;
                w[axis] = l === 2 ? word : cur - word; // L20: offset = current logical − desired reading
              };
              setAxis(cmd.params.x, sx, 'x');
              setAxis(cmd.params.y, sy, 'y');
              setAxis(cmd.params.z, sz, 'z');
              coordSystemSeen = true;
            }
            break;
          }
          case 'g31': {
            // Probe move (DD-010 D4 amendment, #158): the endpoint is reached at RUNTIME (workpiece
            // contact), NOT the commanded value. Do not advance the position or draw a fabricated probe
            // move; mark the probed axes runtime-dependent so a following G92 resyncs the logical frame.
            let probed = false;
            if (cmd.params.x !== undefined) {
              certainX = false;
              probed = true;
            }
            if (cmd.params.y !== undefined) {
              certainY = false;
              probed = true;
            }
            if (cmd.params.z !== undefined) {
              certainZ = false;
              probed = true;
            }
            if (probed) {
              warn(
                'probe-position-runtime-dependent',
                'G31 probe endpoint is determined at runtime; the probed axis is runtime-dependent until re-established (G92 or an absolute move).',
                offset
              );
            }
            break;
          }
          case 'g92': {
            // Datum WITHOUT motion (DD-010 D4 + probe amendment, #158). `G92 E<v>` rebases the absolute-E
            // origin (also used in phase 1). For X/Y/Z, when the position is KNOWN it is a datum SHIFT (the
            // work offset is set so the current logical position reads <v>, preserving continuity). When the
            // axis is runtime-dependent (post-probe) it is a logical RESYNC: the current logical position is
            // declared to be <v>, the offset is reset, certainty is restored, and the current path is
            // finalized so the next move starts a NEW frame at the datum — no fabricated move is drawn
            // across the unknown probe result.
            if (cmd.params.e !== undefined) lastE = cmd.params.e;
            let resync = false;
            if (cmd.params.x !== undefined) {
              if (certainX) g92x = sx - cmd.params.x - wcsOffsets[activeWcs].x;
              else {
                sx = cmd.params.x + wcsOffsets[activeWcs].x;
                g92x = 0;
                certainX = true;
                resync = true;
              }
              coordSystemSeen = true;
            }
            if (cmd.params.y !== undefined) {
              if (certainY) g92y = sy - cmd.params.y - wcsOffsets[activeWcs].y;
              else {
                sy = cmd.params.y + wcsOffsets[activeWcs].y;
                g92y = 0;
                certainY = true;
                resync = true;
              }
              coordSystemSeen = true;
            }
            if (cmd.params.z !== undefined) {
              if (certainZ) g92z = sz - cmd.params.z - wcsOffsets[activeWcs].z;
              else {
                sz = cmd.params.z + wcsOffsets[activeWcs].z;
                g92z = 0;
                certainZ = true;
                resync = true;
              }
              coordSystemSeen = true;
            }
            if (resync) finishPath(); // start a new frame at the datum; no move connects across the probe
            break;
          }
          case 'm280': {
            // #579: only when the caller said how THEIR pen servo works. Another servo (pin), or an M280
            // with no S (a position query), is not the pen: it stays an unsupported command, as before.
            const ps = cmd.params.s;
            const pp = cmd.params.p;
            if (pen !== null && pen.kind === 'servo' && ps !== undefined && (pen.pin === undefined || pp === pen.pin)) {
              penDownServo = ps >= pen.min && ps <= pen.max;
              penSeen = true;
            } else {
              warnUnsupported(gcode, offset);
            }
            break;
          }
          default:
            warnUnsupported(gcode, offset);
        }
        if (!ok) break;
      }
    if (!ok) {
      truncatedAtByte = offset;
    }
  };

  // RS274NGC O-word control flow (DD-017 Phase 2). Engaged only when the buffered program actually
  // contains a control line; it buffers the lines with their byte offsets and hands them to the tree
  // interpreter, which re-feeds each plain line through `processLine` (one geometry path) and evaluates
  // conditions/counts against the SAME parameter store. `used`/`degraded` tier the capability.
  const runOWordFlow = (): void => {
    rs274.used = true;
    const flowLines: FlowLine[] = [];
    const len = text.length;
    let offset = 0;
    while (offset < len) {
      let nl = text.indexOf('\n', offset);
      if (nl === -1) nl = len;
      flowLines.push({ text: text.slice(offset, nl), offset });
      offset = nl + 1;
    }
    const { degraded } = interpretOWordProgram(flowLines, {
      processLine,
      stopped: () => stopReason !== undefined,
      evalExpression: (t, b) => rs274.evalExpression(t, b),
      pushScope: (args) => rs274.pushScope(args),
      popScope: () => rs274.popScope(),
      warn,
      budget: programBudget,
      maxCallDepth: limits.maxCallDepth
    });
    if (degraded) rs274.degraded = true;
  };

  // Streaming can't interpret control flow from a partial stream (a loop needs its whole body — DD-017
  // §4.1); disclose once and let the program run linearly (control lines are inert). Honest, bounded.
  let streamingOWordWarned = false;
  const noteUninterpretedOWord = (srcByte: number): void => {
    if (streamingOWordWarned) return;
    streamingOWordWarned = true;
    rs274.used = true;
    rs274.degraded = true;
    warn(
      RS274_FLOW_WARN.streamingUnsupported,
      'O-word control flow is only interpreted for fully-buffered input; this streamed program ran linearly (control flow not executed).',
      srcByte
    );
  };

  const finish = (cancelledAtByte?: number): ParseResult => {
    if (stopReason !== undefined && truncatedAtByte === undefined) {
      truncatedAtByte = currentSrcByte;
    }
    if (cancelledAtByte !== undefined && stopReason === undefined && truncatedAtByte === undefined) {
      truncatedAtByte = cancelledAtByte;
    }

    finishPath();
    if (layersCleared) {
      writer.clearLayers();
      carryLayer = 0;
    }

    const segments = writer.finalize();
    stats.segments = segments.count;

    const origin = { x: ox, y: oy, z: oz };
    const { bounds, boundsWithTravel, objectBounds } = computeSegmentBounds(segments, origin);
    const { modelBounds, classification: nonModelClassification } = classifyModelBounds(segments, origin);
    const sourceIndex = buildSourceIndex(segments.srcByte, segments.count);

    // Layer table for the IR (absolute z; seg ranges accumulated above).
    const irLayers: ToolpathLayer[] =
      layersCleared || layers.length === 0
        ? segments.count > 0
          ? [{ z: oz + segments.z1[0], segStart: 0, segEnd: segments.count - 1 }]
          : []
        : layers.map((l) => ({ z: l.z, segStart: l.segStart, segEnd: l.segEnd }));

    const layersCapability: Confidence =
      layersCleared || layers.length === 0 ? 'unavailable' : unindexedPaths > 0 ? 'inferred' : 'known';

    // Event positions are stored rebased on the origin too, so a G91 / far-G92 accumulation can overflow
    // float32 for a marker exactly as for a segment: drop those with the same deduped warning (#510).
    const markerInRange = (m: { x: number; y: number; z: number; srcByte: number }): boolean => {
      if (storedInRange(m.x - ox, m.y - oy, m.z - oz)) return true;
      warn(
        NUMBER_OUT_OF_RANGE_WARN,
        'a stored position is beyond the float32 range the toolpath stores; marker dropped',
        m.srcByte
      );
      return false;
    };
    const keptRetractions = retractionEvents.filter(markerInRange);
    const keptColorChanges = colorChangeEvents.filter(markerInRange);

    const capabilities: Record<string, Confidence> = {
      geometry: 'known',
      moveKind: 'known',
      tools: 'known',
      layers: layersCapability,
      extrusionDelta: 'known',
      feedrate: 'known',
      sourcePositions: 'known',
      featureRoles: 'unavailable',
      objects: 'unavailable',
      // Non-model (model-bounds) classification (DD-026 D7). At parse time the object/feature channels
      // are usually empty, so this is 'unavailable' until a dialect adapter annotates them and the
      // runner refreshes it (gcode-dialects finalize). Honest either way — never a guess.
      nonModelClassification,
      retractions: keptRetractions.length > 0 ? 'known' : 'unavailable',
      colorChanges: keptColorChanges.length > 0 ? 'known' : 'unavailable',
      // Annotation-derived move kinds (DD-016, #182). The parser never sets these — they come from a
      // slicer adapter's WIPE_START/END brackets (upgraded to 'known' via the sink). Seam has no
      // per-move G-code signal and stays 'unavailable' (a future geometry-heuristic DD may change it).
      wipeMoves: 'unavailable',
      seamMoves: 'unavailable',
      // Non-extrusion productive moves (DD-012 D2, #189). 'known' once a tool-state modal (M3/M4/M5)
      // was seen — i.e. this is a CNC/laser/plotter file whose Cut moves are meaningful; 'unavailable'
      // for FDM (no tool-state), where every move is Extrude/Travel and Cut is never set.
      cutMoves: toolStateSeen || (penSeen && !penConflict) ? 'known' : 'unavailable',
      // Canned drilling cycles expanded to geometry (DD-012 phase 2, #189). 'known' once a G81/G82/G83
      // was seen (holes are real segments), else 'unavailable' (no cycles / FDM).
      cannedCycles: cannedCyclesSeen ? 'known' : 'unavailable',
      // RS274NGC parametric programs (DD-017, #189 phase 7). 'known' once a `#param`/`[expr]`/O-word was
      // executed deterministically within limits (the interpreter computes geometry — it does not infer);
      // 'approximated' when Phase 2 flow was degraded (a hit iteration cap, an unbalanced/unsupported
      // O-word, or a malformed condition — always disclosed); 'unavailable' for non-parametric input.
      parametricProgram: rs274.parametricConfidence(),
      // Motion-model modes (DD-010 E10 phase 1). 'known' when the governing command was seen
      // (M82/M83, or a firmware-known G90/G91 for E); 'inferred' when defaulted (absolute).
      extrusionMode: eModeExplicit !== null || (extruderFollowsPositioning && positioningSeen) ? 'known' : 'inferred',
      positioningMode: positioningSeen ? 'known' : 'inferred',
      // Arc plane (DD-010 D3, #157): 'known' once a G17/G18/G19 was seen, else 'inferred' (XY assumed).
      arcPlanes: arcPlaneSeen ? 'known' : 'inferred',
      // Coordinate system (DD-010 D4, #158): 'known' once a G53/G54–G59/G92-XYZ/G10 was seen, else
      // 'inferred' (identity WCS / no offset assumed — the FDM-slicer default).
      coordinateSystem: coordSystemSeen ? 'known' : 'inferred'
    };
    // Opt-in modal channels (DD-012 D3): only surfaced when requested. 'known' once its controlling
    // signal was seen (toolPower ← a tool-state modal), else 'unavailable' — never a fabricated value.
    if (wantToolPower) capabilities.toolPower = toolStateSeen ? 'known' : 'unavailable';
    // Pen-plotter pen state (#579, DD-012 D3): the key exists only when the caller configured `pen` (so a
    // default parse, and every golden, is unchanged). 'known' once a matching M280 / a Z-rule pen-down
    // move was seen, else 'unavailable'. Never inferred from an unconfigured number.
    if (pen !== null) capabilities.penState = penConflict ? 'inferred' : penSeen ? 'known' : 'unavailable';
    if (penConflict) {
      warn(
        'pen-state-conflict',
        `${penConflictSegments} segment(s) were drawn as pen strokes before ${penConflictSpindle ? 'the file engaged a spindle or laser (M3/M4)' : 'the file showed FDM codes'} (at byte ${penConflictByte}); ${penConflictSpindle ? 'this may be a router or laser job rather than a pen plotter' : 'this is probably not a pen plotter'}, so penState is inferred and those strokes do not make cutMoves known.`,
        penConflictByte,
        'warn',
        { trigger: penConflictSpindle ? 'spindle' : 'fdm' }
      );
      const w = warnings.get('pen-state-conflict');
      if (w) w.count = penConflictSegments;
    }

    if (pen !== null && !penSeen) {
      warn(
        'pen-state-no-match',
        pen.kind === 'servo'
          ? 'pen.servo is set but the file has no matching M280 (check pin and that M280 carries an S angle).'
          : 'pen.z is set but no feed move stayed at or below downAtOrBelow (the Z rule is off once the file shows E motion, M3/M4, or FDM start codes: M82/M83, G92 with E, M104/M109/M140/M190).',
        undefined,
        'info'
      );
    }

    if (layersCapability === 'unavailable') {
      warn('layers-unavailable', 'No planar layer index; all segments assigned to layer 0.');
    } else if (unindexedPaths > 0) {
      warn(
        'layers-partially-inferred',
        `${unindexedPaths} path(s) not in the layer index; layer carried forward.`,
        undefined,
        'warn',
        { paths: unindexedPaths }
      );
    }

    const tools: ToolInfo[] = [...toolsSeen].sort((a, b) => a - b).map((id) => ({ id }));

    const complete = stopReason === undefined && cancelledAtByte === undefined;
    const ir: ToolpathIR = {
      header: {
        irSchemaVersion: IR_SCHEMA_VERSION,
        parserVersion: opts.parserVersion ?? '@chestnutlabs/gcode-parser@0.0.0',
        source: { id: opts.sourceId, byteLength },
        units,
        unitsSource: unitsSeen ? 'known' : 'inferred',
        originOffset: origin,
        complete,
        truncatedAtByte: complete ? undefined : truncatedAtByte,
        dialects: [],
        warnings: [...warnings.values()],
        capabilities
      },
      segments,
      layers: irLayers,
      tools,
      objects: [],
      retractions: keptRetractions.map((r) => ({
        x: r.x - ox,
        y: r.y - oy,
        z: r.z - oz,
        kind: r.kind,
        srcByte: r.srcByte,
        segIndex: r.segIndex
      })),
      colorChanges: keptColorChanges.map((c) => ({
        x: c.x - ox,
        y: c.y - oy,
        z: c.z - oz,
        segIndex: c.segIndex,
        srcByte: c.srcByte,
        tool: c.tool
      })),
      bounds,
      boundsWithTravel,
      objectBounds,
      modelBounds,
      sourceIndex
    };

    if (stopReason !== undefined) {
      stats.stopReason = stopReason;
    }
    return { ir, stats };
  };

  // Force a mid-path snapshot cut once the open path grows this large — a
  // single unbroken extrusion (vase/spiral mode) would otherwise never emit a
  // preview. Mid-path segments carry UNRESOLVED_LAYER sentinels: preview-grade.
  const FORCE_CUT_SEGMENTS = 65_536;

  const snapshot = (fromSeg: number): { slice: ToolpathIR; upTo: number } | null => {
    // Path-aligned cut: segments in the open path still carry UNRESOLVED_LAYER.
    let cut = path === null ? writer.count : path.segStart;
    if (cut <= fromSeg && writer.count - fromSeg >= FORCE_CUT_SEGMENTS) {
      cut = writer.count;
    }
    if (cut <= fromSeg || !originSet) return null;
    let channels;
    try {
      channels = writer.snapshotRange(fromSeg, cut);
    } catch (err) {
      if (err instanceof BudgetExceededError || err instanceof RangeError) return null; // skip, never stop the parse
      throw err;
    }
    const origin = { x: ox, y: oy, z: oz };
    const { bounds, boundsWithTravel, objectBounds } = computeSegmentBounds(channels, origin);
    const lastZ = channels.count > 0 ? oz + channels.z1[channels.count - 1] : oz;
    const slice: ToolpathIR = {
      header: {
        irSchemaVersion: IR_SCHEMA_VERSION,
        parserVersion: opts.parserVersion ?? '@chestnutlabs/gcode-parser@0.0.0',
        source: { id: opts.sourceId, byteLength },
        units,
        unitsSource: unitsSeen ? 'known' : 'inferred',
        originOffset: origin,
        complete: false, // a snapshot is by definition not the whole toolpath
        dialects: [],
        warnings: [],
        capabilities: {
          geometry: 'known',
          moveKind: 'known',
          tools: 'known',
          // Single coarse layer entry + globally-indexed layer channel: honest
          // "approximated" — the final IR carries the real table.
          layers: 'approximated',
          extrusionDelta: 'known',
          feedrate: 'known',
          sourcePositions: 'unavailable', // no per-slice source index is built
          featureRoles: 'unavailable',
          objects: 'unavailable',
          nonModelClassification: 'unavailable', // model classification resolves on the final IR (DD-026)
          retractions: 'unavailable', // markers resolve on the final IR, not on preview slices
          colorChanges: 'unavailable', // color-change boundaries resolve on the final IR
          wipeMoves: 'unavailable', // annotation move kinds resolve on the final IR (DD-016)
          seamMoves: 'unavailable',
          cutMoves: 'unavailable', // non-extrusion classification resolves on the final IR (DD-012)
          cannedCycles: 'unavailable', // canned-cycle expansion resolves on the final IR (DD-012)
          parametricProgram: 'unavailable', // parametric resolution resolves on the final IR (DD-017)
          extrusionMode: 'inferred', // motion modes resolve fully on the final IR (E10)
          positioningMode: 'inferred',
          arcPlanes: 'inferred',
          coordinateSystem: 'inferred'
        }
      },
      segments: channels,
      layers: channels.count > 0 ? [{ z: lastZ, segStart: 0, segEnd: channels.count - 1 }] : [],
      tools: [...toolsSeen].sort((a, b) => a - b).map((id) => ({ id })),
      objects: [],
      retractions: [],
      colorChanges: [],
      bounds,
      boundsWithTravel,
      objectBounds,
      modelBounds: emptyBounds(),
      sourceIndex: { byteOffsets: new Uint32Array(0), segmentIndices: new Uint32Array(0) }
    };
    return { slice, upTo: cut };
  };

  return {
    text,
    limits,
    processLine,
    stopped: () => stopReason !== undefined,
    runOWordFlow,
    noteUninterpretedOWord,
    snapshot,
    markInputTooBig: () => {
      stopReason = {
        code: 'E_LIMIT_INPUT_BYTES',
        message: `input of ${byteLength} B exceeds maxInputBytes=${limits.maxInputBytes} B`,
        srcByte: 0
      };
      truncatedAtByte = 0;
    },
    setSourceBytes: (bytes: number) => {
      byteLength = bytes;
      stats.bytes = bytes;
    },
    finish
  };
}

/** Parse a whole G-code text into a ToolpathIR. Pure and synchronous. */
export function parseGcodeToIR(input: string | Uint8Array, opts: ParseOptions = {}): ParseResult {
  const engine = createEngine(input, opts);
  const byteLength = typeof input === 'string' ? input.length : input.byteLength;
  if (byteLength > engine.limits.maxInputBytes) {
    engine.markInputTooBig();
    return engine.finish();
  }
  const text = engine.text;
  // RS274NGC O-word program (DD-017 Phase 2): interpret with control flow instead of the forward-only
  // loop. The cheap detection scan fails for every FDM / non-parametric file, which takes the untouched
  // loop below (byte-identical).
  if (programUsesOWords(text)) {
    engine.runOWordFlow();
    return engine.finish();
  }
  const len = text.length;
  let offset = 0;
  while (offset < len && !engine.stopped()) {
    let nl = text.indexOf('\n', offset);
    if (nl === -1) nl = len;
    engine.processLine(text.slice(offset, nl), offset);
    offset = nl + 1;
  }
  return engine.finish();
}

/** Explicit macrotask yield via MessageChannel (DD-003 §5.2 — setTimeout is clamped). */
function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      ch.port2.close();
      resolve();
    };
    ch.port2.postMessage(null);
  });
}

/**
 * Cooperative async driver (DD-003 §5.2): identical parsing semantics, but the
 * loop processes at most `yieldIntervalMs` (default 50) of CPU work between
 * explicit macrotask yields so queued `cancel` messages are dispatched. Progress
 * and cancellation are surfaced through hooks.
 */
export async function parseGcodeToIRAsync(
  input: string | Uint8Array,
  opts: ParseOptions = {},
  hooks: AsyncParseHooks = {}
): Promise<AsyncParseResult> {
  const engine = createEngine(input, opts);
  const byteLength = typeof input === 'string' ? input.length : input.byteLength;
  if (byteLength > engine.limits.maxInputBytes) {
    engine.markInputTooBig();
    return { ...engine.finish(), cancelled: false };
  }
  const yieldEvery = hooks.yieldIntervalMs ?? 50;
  const partial = makePartialEmitter(engine, hooks);
  const text = engine.text;
  // RS274NGC O-word program (DD-017 Phase 2): a bounded synchronous interpretation section (loops are
  // capped by `maxProgramIterations`, and these programs are small — hand/CAM-written). Non-parametric
  // input takes the cooperative line loop below unchanged.
  if (programUsesOWords(text)) {
    engine.runOWordFlow();
    hooks.onProgress?.(text.length, byteLength, 0);
    return { ...engine.finish(), cancelled: false };
  }
  const len = text.length;
  let offset = 0;
  let sliceStart = Date.now();

  while (offset < len && !engine.stopped()) {
    let nl = text.indexOf('\n', offset);
    if (nl === -1) nl = len;
    engine.processLine(text.slice(offset, nl), offset);
    offset = nl + 1;

    if (Date.now() - sliceStart >= yieldEvery) {
      hooks.onProgress?.(Math.min(offset, len), byteLength, 0);
      partial(Math.min(offset, len));
      await yieldMacrotask();
      if (hooks.shouldCancel?.()) {
        return { ...engine.finish(Math.min(offset, len)), cancelled: true };
      }
      sliceStart = Date.now();
    }
  }
  hooks.onProgress?.(len, byteLength, 0);
  return { ...engine.finish(), cancelled: false };
}

/**
 * Shared partial-snapshot emitter for the async and streaming drivers (#60):
 * called at cooperative yield points; emits a delta once bytesProcessed passes
 * `partialMinBytes` and at most every `partialIntervalMs`.
 */
export function makePartialEmitter(engine: Engine, hooks: AsyncParseHooks): (bytesProcessed: number) => void {
  const onPartial = hooks.onPartial;
  if (onPartial === undefined) return () => undefined;
  const minBytes = hooks.partialMinBytes ?? 0;
  const intervalMs = hooks.partialIntervalMs ?? 1000;
  let sentSegs = 0;
  let lastEmit = Date.now();
  return (bytesProcessed: number): void => {
    if (bytesProcessed < minBytes) return;
    const now = Date.now();
    if (now - lastEmit < intervalMs) return;
    const snap = engine.snapshot(sentSegs);
    if (snap === null) return;
    lastEmit = now;
    sentSegs = snap.upTo;
    onPartial(snap.slice, snap.upTo);
  };
}
