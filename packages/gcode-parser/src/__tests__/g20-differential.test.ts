/**
 * #578 differential: the same program written in millimetres (G21) and in inches (G20) parses to the same
 * IR. The inch twin of each fixture divides every length word by 25.4 (or the mm twin multiplies by it), so
 * after conversion every coordinate, E delta and feedrate must agree, up to float32 storage. A future G20
 * hunk that forgets a word, scales one twice, or leaves an inch-only tolerance behind breaks this test.
 *
 * Fixtures: every hand-written CNC/plotter fixture in test-data/fixtures/cnc (canned cycles with R/Q/L/P,
 * servo pen with I/J arcs, Z pen, the G20 router with G3 arcs), plus one inline program for the words those
 * files never use: R-form arcs, a non-zero K offset in the XZ plane, E and a G92 offset.
 * The parametric `bolt-circle.ngc` keeps its lengths in `#<name> = N` assignments. Parameters carry no unit
 * (the word that reads one takes it in the active unit), so its twin also scales the assignments the case
 * names as lengths and leaves counts and angles alone. A literal inside a bracketed word (`X[#<w> + 5]`) is
 * covered by a hand-scaled inline pair, because no rewrite can tell a length literal from a divisor there.
 *
 * The rewrite list below is this test's own literal list of length words (LinuxCNC / Marlin), not the
 * parser's constant: P (dwell / servo pin), L (repeats), S (speed / angle), T, G, M, N are never scaled.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { ToolpathIR } from '@chestnutlabs/toolpath-core';
import { parseGcodeToIR, type ParseOptions } from '../index';

const cncDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'test-data', 'fixtures', 'cnc');
const LENGTH_WORDS = new Set(['X', 'Y', 'Z', 'I', 'J', 'K', 'R', 'Q', 'F', 'E']);
const WORD = /([A-Za-z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g;
/** A named-parameter assignment to a plain number: `#<cx> = 60`. */
const PARAM_SET = /#<(\w+)>\s*=\s*([-+]?(?:\d+\.?\d*|\.\d+))/g;

/**
 * Rewrite one program into the other unit: scale the length words of the code part, and the assignments to
 * the named `lengthParams`, and swap G20/G21.
 */
function twin(src: string, to: 'in' | 'mm', lengthParams: readonly string[] = []): string {
  const factor = to === 'in' ? 1 / 25.4 : 25.4;
  const from = to === 'in' ? 21 : 20;
  const target = to === 'in' ? 20 : 21;
  let declared = false;
  const lines = src.split('\n').map((line) => {
    const semi = line.indexOf(';');
    const paren = line.indexOf('(');
    const cut = [semi, paren].filter((i) => i !== -1).reduce((a, b) => Math.min(a, b), line.length);
    const code = line.slice(0, cut);
    const rest = line.slice(cut);
    const params = code.replace(PARAM_SET, (set, name: string, num: string) =>
      lengthParams.includes(name) ? `#<${name}> = ${(Number(num) * factor).toPrecision(17)}` : set
    );
    const out = params.replace(WORD, (word, letter: string, num: string) => {
      const L = letter.toUpperCase();
      if (L === 'G' && Number(num) === from) {
        declared = true;
        return `G${target}`;
      }
      if (!LENGTH_WORDS.has(L)) return word;
      return `${letter}${(Number(num) * factor).toPrecision(17)}`;
    });
    return out + rest;
  });
  if (!declared) throw new Error(`twin(): the program never declares G${from}`);
  return lines.join('\n');
}

const parse = (src: string, opts: ParseOptions): ToolpathIR => parseGcodeToIR(src, opts).ir;

/** float32 keeps 24 bits: two values that round from nearly equal doubles differ by at most ~1 ulp. */
const close = (a: number, b: number): boolean =>
  (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) <= 2 ** -21 * Math.max(1, Math.abs(a), Math.abs(b));

const AXES = ['x0', 'y0', 'z0', 'x1', 'y1', 'z1'] as const;
const EXACT = ['kind', 'tool', 'layer', 'feature', 'object'] as const;

/** Every difference between the two IRs, as readable strings (empty = the twins agree). */
function diff(mm: ToolpathIR, inch: ToolpathIR): string[] {
  const out: string[] = [];
  const a = mm.segments;
  const b = inch.segments;
  if (a.count !== b.count) return [`count ${a.count} vs ${b.count}`];
  const oa = mm.header.originOffset;
  const ob = inch.header.originOffset;
  for (let i = 0; i < a.count; i++) {
    for (const k of AXES) {
      const base = k[0] === 'x' ? 'x' : k[0] === 'y' ? 'y' : 'z';
      const va = oa[base] + a[k][i];
      const vb = ob[base] + b[k][i];
      if (!close(va, vb)) out.push(`seg ${i} ${k}: ${va} vs ${vb}`);
    }
    if (!close(a.e[i], b.e[i])) out.push(`seg ${i} e: ${a.e[i]} vs ${b.e[i]}`);
    if (!close(a.feedrate[i], b.feedrate[i])) out.push(`seg ${i} feedrate: ${a.feedrate[i]} vs ${b.feedrate[i]}`);
    for (const k of EXACT) if (a[k][i] !== b[k][i]) out.push(`seg ${i} ${k}: ${a[k][i]} vs ${b[k][i]}`);
  }
  for (const key of ['bounds', 'boundsWithTravel'] as const) {
    for (const end of ['min', 'max'] as const) {
      for (const ax of ['x', 'y', 'z'] as const) {
        const va = mm[key][end][ax];
        const vb = inch[key][end][ax];
        if (!close(va, vb)) out.push(`${key}.${end}.${ax}: ${va} vs ${vb}`);
      }
    }
  }
  if (mm.layers.length !== inch.layers.length) out.push(`layers ${mm.layers.length} vs ${inch.layers.length}`);
  return out;
}

/** Warning codes, minus the inch twin's own conversion note. */
const codesWithoutNote = (ir: ToolpathIR): string[] =>
  [...new Set(ir.header.warnings.map((w) => w.code))].filter((c) => c !== 'units-converted').sort();

interface Case {
  name: string;
  src: string;
  /** The unit the source is written in; the twin is the other one. */
  written: 'mm' | 'in';
  opts?: ParseOptions;
  /** Literal segment count of the mm parse, so an empty or truncated parse can never pass as "equal". */
  segments: number;
  /** Named parameters that hold lengths: their `#<name> = N` assignments are scaled with the words. */
  lengthParams?: readonly string[];
  /** A hand-written twin, for a program no rewrite can convert. */
  twinSrc?: string;
}

const fixture = (name: string, dir = cncDir): string => readFileSync(join(dir, name), 'utf8');
const parametricDir = join(cncDir, '..', 'parametric');

/** The words the fixtures never use: an R-form arc, a non-zero K in G18, E and a G92 offset. */
const INLINE = [
  'G21 G90 G17',
  'G0 X0 Y0 Z1',
  'G1 X10 Y0 F1200',
  'G2 X20 Y0 R5', // R-form half circle: radius exactly half the chord
  'G3 X30 Y0 R-6', // R-form major arc
  'G18',
  'G2 X38 Z5 I4 K2', // XZ-plane arc, centre (34, 3): a non-zero K, so an unscaled K moves the centre
  'G17',
  'G92 X3 Y2', // non-zero, so an unscaled G92 shows; stored as mm, so both twins shift alike
  'G1 X5 Y5 E2.5 F600', // E under G20 is scaled too
  'G1 X10 Y5 E1.25',
  'G0 Z3'
].join('\n');

/**
 * Literals inside bracketed words. In the inch twin each LENGTH literal is divided by 25.4 by hand; the
 * divisor 10 in Z and the multiplier 2 in Y are plain numbers and stay. Every length is non-zero.
 */
const PARAM_INLINE_MM = [
  'G21 G90 G17',
  'S12000 M3', // spindle on: the G1/G2 moves are cuts, so bounds are real
  '#<w> = 20',
  'G0 X0 Y0 Z2',
  'G1 Z-1 F300',
  'G1 X[#<w> + 5] Y[#<w> * 2 - 7.5]',
  'G2 X[#<w> + 15] Y[#<w> * 2 - 7.5] I[5] J0',
  'G1 Z[-#<w> / 10]',
  'G0 Z2'
].join('\n');
const PARAM_INLINE_IN = [
  'G20 G90 G17',
  'S12000 M3', // spindle on: the G1/G2 moves are cuts, so bounds are real
  '#<w> = [20 / 25.4]',
  'G0 X0 Y0 Z[2 / 25.4]',
  'G1 Z[-1 / 25.4] F[300 / 25.4]',
  'G1 X[#<w> + [5 / 25.4]] Y[#<w> * 2 - [7.5 / 25.4]]',
  'G2 X[#<w> + [15 / 25.4]] Y[#<w> * 2 - [7.5 / 25.4]] I[5 / 25.4] J0',
  'G1 Z[-#<w> / 10]',
  'G0 Z[2 / 25.4]'
].join('\n');

const CASES: Case[] = [
  { name: 'canned-cycles.ngc (R/Q/L/P, G91 planes)', src: fixture('canned-cycles.ngc'), written: 'mm', segments: 79 },
  {
    name: 'plotter-servo-pen.gcode (I/J arcs, pen.servo)',
    src: fixture('plotter-servo-pen.gcode'),
    written: 'mm',
    opts: { pen: { servo: { downAngles: [0, 40] } } },
    segments: 133
  },
  {
    name: 'plotter-z-pen.gcode (pen.z at 0)',
    src: fixture('plotter-z-pen.gcode'),
    written: 'mm',
    opts: { pen: { z: { downAtOrBelow: 0 } } },
    segments: 12
  },
  {
    name: 'router-inch-g20.gcode (G3 arcs, the inch original)',
    src: fixture('router-inch-g20.gcode'),
    written: 'in',
    segments: 89
  },
  { name: 'inline R/K/E/G92 program', src: INLINE, written: 'mm', segments: 118 },
  {
    name: 'bolt-circle.ngc (length parameters, while-loop, subroutine)',
    src: fixture('bolt-circle.ngc', parametricDir),
    written: 'mm',
    lengthParams: ['cx', 'cy', 'r', 'half', '_zsafe', '_zcut'],
    segments: 34
  },
  {
    name: 'inline literals inside bracketed words (hand-scaled twin)',
    src: PARAM_INLINE_MM,
    written: 'mm',
    twinSrc: PARAM_INLINE_IN,
    segments: 37
  }
];

describe('#578 differential: a G21 program and its G20 twin parse to the same millimetre IR', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const other = c.twinSrc ?? twin(c.src, c.written === 'mm' ? 'in' : 'mm', c.lengthParams);
      const mmSrc = c.written === 'mm' ? c.src : other;
      const inSrc = c.written === 'mm' ? other : c.src;
      const opts = c.opts ?? {};
      const mm = parse(mmSrc, opts);
      const inch = parse(inSrc, opts);

      expect(mm.header.units).toBe('mm');
      expect(inch.header.units).toBe('in');
      expect(mm.segments.count).toBe(c.segments);
      expect(diff(mm, inch)).toEqual([]);
      expect(inch.header.capabilities).toEqual(mm.header.capabilities);
      expect(codesWithoutNote(inch)).toEqual(codesWithoutNote(mm));
      // The conversion note is the only extra disclosure, and only the inch twin carries it.
      expect(mm.header.warnings.some((w) => w.code === 'units-converted')).toBe(false);
      expect(inch.header.warnings.filter((w) => w.code === 'units-converted')).toHaveLength(1);
    });
  }

  it('the rewrite really changes the numbers (a no-op twin cannot pass)', () => {
    const inch = twin('G21\nG1 X25.4 Y50.8 Z-12.7 I2.54 J0 K1.27 R1.27 Q2.54 F254 E0.254 P0.5 L3 S90 T1', 'in');
    expect(inch.split('\n')[0]).toBe('G20');
    const words = Object.fromEntries(
      inch
        .split('\n')[1]
        .split(' ')
        .map((w) => [w[0], Number(w.slice(1))])
    );
    expect(words.X).toBeCloseTo(1, 12);
    expect(words.Y).toBeCloseTo(2, 12);
    expect(words.Z).toBeCloseTo(-0.5, 12);
    expect(words.I).toBeCloseTo(0.1, 12);
    expect(words.K).toBeCloseTo(0.05, 12);
    expect(words.R).toBeCloseTo(0.05, 12);
    expect(words.Q).toBeCloseTo(0.1, 12);
    expect(words.F).toBeCloseTo(10, 12);
    expect(words.E).toBeCloseTo(0.01, 12);
    // Not lengths: untouched.
    expect(words.P).toBe(0.5);
    expect(words.L).toBe(3);
    expect(words.S).toBe(90);
    expect(words.T).toBe(1);
  });

  it('the rewrite scales only the named length parameters', () => {
    const lines = twin('G21\n#<r> = 25.4\n#<n> = 8\n#<_z> = -12.7\nG1 X[#<r>] F254', 'in', ['r', '_z']).split('\n');
    expect(Number(lines[1].split('=')[1])).toBeCloseTo(1, 12);
    expect(lines[2]).toBe('#<n> = 8');
    expect(Number(lines[3].split('=')[1])).toBeCloseTo(-0.5, 12);
    expect(lines[4].startsWith('G1 X[#<r>] F')).toBe(true);
    expect(Number(lines[4].split('F')[1])).toBeCloseTo(10, 12);
  });
});
