/**
 * #579: configured pen-plotter pen state (DD-012 D3 `penState`, amended 2026-11-13).
 *
 * `parseOptions.pen` is the only switch. Without it nothing changes (the default parse of the plotter
 * fixtures is pinned in corpus-cnc-plotter.test.ts). With it, a pen-down XY feed move is `Cut`; the move
 * that plunges or lifts the pen, and every rapid, stays `Travel`. Nothing is ever inferred from a number.
 *
 * Written before the parser change (WIP): these are expected RED until `pen` is implemented in parse.ts.
 * Kind values are literal bits (Travel = 2, Cut = 128, Cut | ArcSegment = 160), never the module's constants.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { ToolpathIR } from '@chestnutlabs/toolpath-core';
import { ParseOptionError, parseGcodeToIR, type ParseOptions } from '../index';

const cncDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'test-data', 'fixtures', 'cnc');
const read = (name: string): string => readFileSync(join(cncDir, name), 'utf8');
/** `pen` is not in the ParseOptions type until the parser change lands, so build the options untyped. */
const withPen = (pen: unknown): ParseOptions => ({ pen }) as unknown as ParseOptions;
const parse = (text: string, pen?: unknown): ToolpathIR =>
  parseGcodeToIR(text, pen === undefined ? {} : withPen(pen)).ir;

const f = (n: number): string => n.toFixed(4);
function kindHistogram(ir: ToolpathIR): Record<number, number> {
  const out: Record<number, number> = {};
  for (let i = 0; i < ir.segments.count; i++) out[ir.segments.kind[i]] = (out[ir.segments.kind[i]] ?? 0) + 1;
  return out;
}
const kinds = (ir: ToolpathIR): number[] => Array.from(ir.segments.kind.subarray(0, ir.segments.count));
const box = (b: ToolpathIR['bounds']): string =>
  `(${f(b.min.x)},${f(b.min.y)},${f(b.min.z)})-(${f(b.max.x)},${f(b.max.y)},${f(b.max.z)})`;
const warningCodes = (ir: ToolpathIR): string[] => [...new Set(ir.header.warnings.map((w) => w.code))].sort();
const caps = (ir: ToolpathIR): Record<string, unknown> => ir.header.capabilities as unknown as Record<string, unknown>;

const SERVO = { servo: { downAngles: [20, 40] } };
const Z = { z: { downAtOrBelow: 0 } };

describe('pen.servo (M280): the S angle in downAngles is pen-down', () => {
  const text = read('plotter-servo-pen.gcode');

  it('turns the 4 rectangle strokes and the 126 circle arc segments into Cut; G0 stays Travel', () => {
    const ir = parse(text, SERVO);
    expect(ir.segments.count).toBe(133);
    // 3 rapids (Travel), 4 straight pen-down strokes (Cut), 126 pen-down arc segments (Cut | ArcSegment).
    expect(kindHistogram(ir)).toEqual({ 2: 3, 128: 4, 160: 126 });
    expect(ir.header.capabilities.cutMoves).toBe('known');
    expect(caps(ir).penState).toBe('known');
  });

  it('counts the drawing in bounds: rectangle (10,10)-(40,30) plus the circle out to x = 70', () => {
    const ir = parse(text, SERVO);
    expect(box(ir.bounds)).toBe('(10.0000,10.0000,0.0000)-(70.0000,30.0000,0.0000)');
  });

  it('no longer reports M280 as an unsupported command', () => {
    const ir = parse(text, SERVO);
    expect(warningCodes(ir)).toEqual(['layers-unavailable']);
  });

  it('treats an S outside downAngles as pen up, bounds inclusive', () => {
    const prog = (s: number): string => `M280 P0 S${s}\nG1 X10 Y0 F600\n`;
    expect(kinds(parse(prog(20), SERVO))).toEqual([128]); // lower bound is down
    expect(kinds(parse(prog(40), SERVO))).toEqual([128]); // upper bound is down
    expect(kinds(parse(prog(19), SERVO))).toEqual([2]);
    expect(kinds(parse(prog(41), SERVO))).toEqual([2]);
  });

  it('follows the latest M280: down, then up, then a feed move is Travel again', () => {
    const ir = parse('M280 P0 S30\nG1 X10 F600\nM280 P0 S90\nG1 X20 F600\n', SERVO);
    expect(kinds(ir)).toEqual([128, 2]);
  });

  it('with pin set, only that servo moves the pen; another pin is not the pen', () => {
    const pen = { servo: { pin: 1, downAngles: [20, 40] } };
    expect(kinds(parse('M280 P1 S30\nG1 X10 F600\n', pen))).toEqual([128]);
    expect(kinds(parse('M280 P0 S30\nG1 X10 F600\n', pen))).toEqual([2]);
  });

  it('without pin, any servo counts', () => {
    expect(kinds(parse('M280 P3 S30\nG1 X10 F600\n', SERVO))).toEqual([128]);
  });

  it('before any M280 the pen state is unknown: a feed move is Travel, and penState is unavailable', () => {
    const ir = parse('G1 X10 F600\nG1 X20\n', SERVO);
    expect(kinds(ir)).toEqual([2, 2]);
    expect(caps(ir).penState).toBe('unavailable');
  });

  it('a configured file with no matching M280 gets one deduped no-match hint', () => {
    const ir = parse('G1 X10 F600\nG1 X20\nG1 X30\n', SERVO);
    const hints = ir.header.warnings.filter((w) => w.code === 'pen-state-no-match');
    expect(hints).toHaveLength(1);
    expect(hints[0].severity).toBe('info');
  });

  it('a matching file gets no no-match hint', () => {
    expect(warningCodes(parse(text, SERVO))).not.toContain('pen-state-no-match');
  });
});

describe('pen.z: a feed move at or below downAtOrBelow is pen-down', () => {
  const text = read('plotter-z-pen.gcode');

  it('Cut for the 3 triangle sides and the 1 separate stroke; plunge, lift and rapids stay Travel', () => {
    const ir = parse(text, Z);
    expect(ir.segments.count).toBe(12);
    // Cut: G1 X30 Y10, G1 X30 Y25, G1 X10 Y10, G1 X40 Y25. The 2 plunges and 2 lifts are Travel.
    expect(kindHistogram(ir)).toEqual({ 2: 8, 128: 4 });
    expect(kinds(ir)).toEqual([2, 2, 2, 128, 128, 128, 2, 2, 2, 128, 2, 2]);
    expect(caps(ir).penState).toBe('known');
    expect(ir.header.capabilities.cutMoves).toBe('known');
  });

  it('counts the drawing in bounds', () => {
    expect(box(parse(text, Z).bounds)).toBe('(10.0000,10.0000,0.0000)-(40.0000,25.0000,0.0000)');
  });

  it('the threshold is inclusive and the next step above is pen up', () => {
    const prog = (z: number): string => `G0 Z${z}\nG1 X10 F600\n`;
    expect(kinds(parse(prog(0.5), { z: { downAtOrBelow: 0.5 } }))).toEqual([2, 128]);
    expect(kinds(parse(prog(0.6), { z: { downAtOrBelow: 0.5 } }))).toEqual([2, 2]);
  });

  it('a negative threshold works (Z below the work zero)', () => {
    expect(kinds(parse('G0 Z-1\nG1 X10 F600\n', { z: { downAtOrBelow: -0.5 } }))).toEqual([2, 128]);
  });

  it('a file whose Z never crosses the threshold gets penState unavailable and one no-match hint', () => {
    const ir = parse('G0 Z5\nG1 X10 F600\nG1 X20\n', Z);
    expect(kinds(ir)).toEqual([2, 2, 2]);
    expect(caps(ir).penState).toBe('unavailable');
    expect(ir.header.warnings.filter((w) => w.code === 'pen-state-no-match')).toHaveLength(1);
  });

  it('downAtOrBelow is in millimetres even under G20: Z0.04 in (1.016 mm) is pen UP at 0.05', () => {
    const prog = 'G20\nG0 Z0.04\nG1 X1 F600\n';
    expect(kinds(parse(prog, { z: { downAtOrBelow: 0.05 } }))).toEqual([2, 2]);
    // The same file is pen down once the threshold (in mm) reaches the converted 1.016 mm.
    expect(kinds(parse(prog, { z: { downAtOrBelow: 1.1 } }))).toEqual([2, 128]);
    // Control: the same number in a G21 file is 0.04 mm, which is down at 0.05.
    expect(kinds(parse('G21\nG0 Z0.04\nG1 X1 F600\n', { z: { downAtOrBelow: 0.05 } }))).toEqual([2, 128]);
  });
});

describe('the pen option never changes files it does not apply to', () => {
  // A first-layer FDM file with Z-hop travel at a low Z: the Z rule must not read these as pen-down.
  const fdm = [
    'G21',
    'G90',
    'M82',
    'G1 Z5 F3000',
    'G1 X5 Y5',
    'G1 Z0.2 F1200',
    'G1 X10 Y10 E0.0',
    'G1 X20 Y10 E1.0 F1800', // extrusion (first E move)
    'G1 X20 Y20 E2.0',
    'G1 X30 Y30 F6000', // travel at Z0.2, no E: not pen-down
    'G1 Z0.6',
    'G1 X40 Y30',
    'G1 Z0.2',
    'G1 X50 Y30 E3.0',
    ''
  ].join('\n');

  it('FDM with Z-hop and the z option SET: segments and bounds are identical to the default parse', () => {
    // Option set to 0.3 so the layer-1 travel at Z0.2 is below it.
    const plain = parse(fdm);
    const set = parse(fdm, { z: { downAtOrBelow: 0.3 } });
    expect(kinds(set)).toEqual(kinds(plain));
    expect(box(set.bounds)).toBe(box(plain.bounds));
    expect(Array.from(set.segments.x1.subarray(0, set.segments.count))).toEqual(
      Array.from(plain.segments.x1.subarray(0, plain.segments.count))
    );
    expect(kindHistogram(set)[128]).toBeUndefined();
    expect(caps(set).penState).toBe('unavailable');
  });

  it('CNC with M3 and the z option SET: the spindle, not the Z threshold, decides Cut', () => {
    const cnc = 'G21\nG90\nG0 Z5\nG0 X0 Y0\nM3 S10000\nG1 Z-1 F200\nG1 X10 F600\nM5\nG1 X20 F600\nG0 Z5\n';
    const plain = parse(cnc);
    const set = parse(cnc, { z: { downAtOrBelow: 0 } });
    expect(kinds(plain)).toEqual([2, 2, 128, 128, 2, 2]);
    expect(kinds(set)).toEqual(kinds(plain));
    expect(caps(set).penState).toBe('unavailable');
  });

  it('the default parse of both plotter fixtures is unchanged: no Cut, no penState', () => {
    for (const name of ['plotter-servo-pen.gcode', 'plotter-z-pen.gcode']) {
      const ir = parse(read(name));
      expect(kindHistogram(ir)[128]).toBeUndefined();
      expect('penState' in caps(ir)).toBe(false); // the key only exists when pen is configured (goldens unchanged)
      expect(ir.header.capabilities.cutMoves).toBe('unavailable');
    }
  });

  it('a default parse of M280 still reports it as unsupported, with no pen hint', () => {
    const ir = parse('M280 P0 S30\nG1 X10 F600\n');
    expect(warningCodes(ir)).toEqual(['layers-unavailable', 'unsupported-command']);
  });

  it('a servo-configured M3/M5 plotter keeps the spindle behaviour', () => {
    const prog = 'M3 S1\nG1 X10 F600\nM5\nG1 X20 F600\n';
    expect(kinds(parse(prog, SERVO))).toEqual([128, 2]);
  });
});

describe('pen option validation: a bad option throws E_PARSE_OPTION before parsing', () => {
  const BAD: [string, unknown][] = [
    ['null', null],
    ['a string', 'servo'],
    ['an array', []],
    ['an empty object', {}],
    ['both servo and z', { servo: { downAngles: [20, 40] }, z: { downAtOrBelow: 0 } }],
    ['an unknown key', { laser: {} }],
    ['servo as a number', { servo: 5 }],
    ['servo without downAngles', { servo: {} }],
    ['downAngles with one entry', { servo: { downAngles: [20] } }],
    ['downAngles with three entries', { servo: { downAngles: [20, 30, 40] } }],
    ['downAngles min above max', { servo: { downAngles: [40, 20] } }],
    ['downAngles with NaN', { servo: { downAngles: [NaN, 40] } }],
    ['downAngles with Infinity', { servo: { downAngles: [20, Infinity] } }],
    ['downAngles with a string', { servo: { downAngles: ['20', 40] } }],
    ['pin negative', { servo: { pin: -1, downAngles: [20, 40] } }],
    ['pin fractional', { servo: { pin: 1.5, downAngles: [20, 40] } }],
    ['pin NaN', { servo: { pin: NaN, downAngles: [20, 40] } }],
    ['z as a number', { z: 0 }],
    ['z without downAtOrBelow', { z: {} }],
    ['downAtOrBelow NaN', { z: { downAtOrBelow: NaN } }],
    ['downAtOrBelow Infinity', { z: { downAtOrBelow: Infinity } }],
    ['downAtOrBelow a string', { z: { downAtOrBelow: '0' } }]
  ];

  for (const [label, pen] of BAD) {
    it(`${label} throws`, () => {
      let caught: unknown;
      try {
        parseGcodeToIR('G1 X1 Y1 E1\n', withPen(pen));
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(ParseOptionError);
      expect((caught as ParseOptionError).code).toBe('E_PARSE_OPTION');
      expect((caught as ParseOptionError).message).toContain('pen');
    });
  }

  it('pen: undefined is the default parse, not an error', () => {
    expect(() => parseGcodeToIR('G1 X1 Y1 E1\n', withPen(undefined))).not.toThrow();
  });

  it('valid shapes are accepted, including pin 0 and a single-angle range [30, 30]', () => {
    expect(() => parse('G1 X1\n', { servo: { pin: 0, downAngles: [30, 30] } })).not.toThrow();
    expect(() => parse('G1 X1\n', { z: { downAtOrBelow: -2.5 } })).not.toThrow();
  });
});

describe('Z rule gating: off at an FDM start-sequence code, before any E word (#619 F1)', () => {
  const Z02 = { z: { downAtOrBelow: 0.2 } };
  // A Prusa-style prime: Z lowered to the first-layer height, then a feed move with no E (the prime travel).
  const prog = (code: string): string => `G0 Z0.2\n${code}\nG1 Y-3 F1000\nG1 X10\n`;

  it('control: with no FDM code the same moves are pen-down strokes', () => {
    expect(kinds(parse('G0 Z0.2\nG1 Y-3 F1000\nG1 X10\n', Z02))).toEqual([2, 128, 128]);
    expect(caps(parse('G0 Z0.2\nG1 Y-3 F1000\nG1 X10\n', Z02)).penState).toBe('known');
  });

  it.each(['M82', 'M83', 'M104 S200', 'M109 S200', 'M140 S60', 'M190 S60', 'G92 E0'])(
    '%s turns the Z rule off: the moves stay Travel and penState is not known',
    (code) => {
      const ir = parse(prog(code), Z02);
      expect(kinds(ir)).toEqual([2, 2, 2]);
      expect(kinds(ir)).toEqual(kinds(parse(prog(code))));
      expect(caps(ir).penState).not.toBe('known');
    }
  );

  it('G92 without an E word is not an FDM signal', () => {
    expect(kinds(parse(prog('G92 X0'), Z02))).toEqual([2, 128, 128]);
  });

  it('a Prusa start that primes at the first-layer Z after M83 and before the first E stays Travel', () => {
    const ir = parse('M83\nG1 Z0.2\nG1 Y-3 F1000\nG1 X60 E9\n', Z02);
    expect(kinds(ir)).toEqual([2, 2, 1]);
    expect(caps(ir).penState).toBe('unavailable');
    expect(warningCodes(ir)).toContain('pen-state-no-match');
  });

  it('a real Prusa FDM file (calicat) with pen.z at its first-layer height is unchanged by the option', () => {
    const text = readFileSync(join(cncDir, '..', '..', 'gcodes', 'calicat.gcode'), 'utf8');
    const ir = parse(text, Z02);
    expect(ir.segments.count).toBe(16778);
    expect(kindHistogram(ir)).toEqual({ 1: 13167, 2: 3240, 33: 371 });
    expect(kinds(ir)).toEqual(kinds(parse(text)));
    expect(caps(ir).penState).toBe('unavailable');
  });
});

describe('a Z stroke counted before the file shows FDM or spindle codes: penState is inferred, one warning (#619 R1 round 2)', () => {
  const Z02 = { z: { downAtOrBelow: 0.2 } };
  const conflicts = (ir: ToolpathIR) => ir.header.warnings.filter((w) => w.code === 'pen-state-conflict');

  // [name, program, kinds, segments counted, byte offset of the code that switched the rule off]
  const rows: [string, string, number[], number, number][] = [
    [
      'M83 then G92 E0 then an E move',
      'G28\nG1 Z0.2\nG1 Y-3 F1000\nM83\nG92 E0\nG1 X60 E9\nG1 X70 E10\n',
      [2, 128, 1, 1],
      1,
      25
    ],
    ['M104 after two strokes', 'G1 Z0.2\nG1 X5 F1000\nG1 X10\nM104 S200\nG1 X20\n', [2, 128, 128, 2], 2, 27],
    ['G92 E0 after a stroke', 'G1 Z0.2\nG1 X5 F1000\nG92 E0\nG1 X20\n', [2, 128, 2], 1, 20],
    [
      'Klipper PRINT_START macro, then an E move',
      'PRINT_START BED=60\nG1 Z0.2\nG1 Y-3 F1000\nG1 X60 E9\n',
      [2, 128, 1],
      1,
      40
    ]
  ];

  it.each(rows)('%s', (_name, program, expectedKinds, segments, byte) => {
    const ir = parse(program, Z02);
    expect(kinds(ir)).toEqual(expectedKinds);
    expect(caps(ir).penState).toBe('inferred');
    expect(caps(ir).cutMoves).toBe('unavailable');
    const w = conflicts(ir);
    expect(w).toHaveLength(1);
    expect(w[0].severity).toBe('warn');
    expect(w[0].count).toBe(segments);
    expect(w[0].srcByte).toBe(byte);
    expect(w[0].message).toContain(`${segments} segment(s) were drawn as pen strokes`);
    expect(w[0].message).toContain(`at byte ${byte}`);
    expect(warningCodes(ir)).not.toContain('pen-state-no-match');
  });

  it('an arc that carries E after a stroke is the conflict (byte of the arc line)', () => {
    const ir = parse('G1 Z0.2\nG1 X5 F1000\nG2 X10 Y0 I2.5 J0 E1\n', Z02);
    expect(kinds(ir)[1]).toBe(128);
    expect(caps(ir).penState).toBe('inferred');
    const w = conflicts(ir);
    expect(w).toHaveLength(1);
    expect(w[0].count).toBe(1);
    expect(w[0].srcByte).toBe(20);
  });

  it('a non-stroke move after a stroke is not counted: stroke, lift, travel, then M104 reports exactly 1', () => {
    const ir = parse('G0 Z0\nG1 X10 F600\nG0 Z5\nG0 X20\nM104 S0\n', { z: { downAtOrBelow: 0 } });
    const w = conflicts(ir);
    expect(w).toHaveLength(1);
    expect(w[0].count).toBe(1);
    expect(w[0].message).toContain('1 segment(s) were drawn as pen strokes before the file showed FDM codes');
    expect(w[0].message).toContain('this is probably not a pen plotter');
  });

  it('an arc stroke, then non-stroke moves, then M104: only the arc segments are counted', () => {
    const ir = parse('G0 Z0\nG2 X10 Y0 I5 J0 F600\nG0 Z5\nG0 X20\nM104 S0\n', { z: { downAtOrBelow: 0 } });
    const arcSegments = kinds(ir).filter((k) => k === 160).length;
    expect(arcSegments).toBeGreaterThan(10);
    const w = conflicts(ir);
    expect(w).toHaveLength(1);
    expect(w[0].count).toBe(arcSegments);
  });

  it('a retracting arc (E below 0) is real E motion and turns the Z rule off', () => {
    const ks = kinds(parse('G0 Z0\nG2 X10 Y0 I5 J0 E-1 F600\nG1 X20\n', { z: { downAtOrBelow: 0 } }));
    expect(ks[ks.length - 1]).toBe(2);
  });

  it('when M3/M4 is the trigger the warning names the spindle, not an FDM printer', () => {
    const ir = parse('G1 Z0.2\nG1 X5 F1000\nM3 S1\nG1 X10\n', Z02);
    const w = conflicts(ir);
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('before the file engaged a spindle or laser (M3/M4) (at byte 20)');
    expect(w[0].message).toContain('may be a router or laser job rather than a pen plotter');
    expect(w[0].message).not.toContain('FDM');
  });

  it('the no-match hint lists the FDM start codes', () => {
    const ir = parse('G1 Z5\nG1 X5 F1000\n', Z02);
    const h = ir.header.warnings.find((x) => x.code === 'pen-state-no-match');
    expect(h?.message).toContain('M82/M83, G92 with E, M104/M109/M140/M190');
  });

  it('counts every arc segment, and later FDM codes do not repeat the warning', () => {
    const ir = parse('G1 Z0.2\nG1 X5 F1000\nG1 X10\nG2 X20 Y0 I5 J0\nM3 S1\nG1 X30\nM104 S200\nG92 E0\n', Z02);
    const w = conflicts(ir);
    expect(w).toHaveLength(1);
    expect(w[0].count).toBe(34);
    expect(w[0].srcByte).toBe(43);
    expect(caps(ir).penState).toBe('inferred');
    // the spindle itself is a real cut signal, so cutMoves is known through M3
    expect(caps(ir).cutMoves).toBe('known');
  });

  it('a file with no conflict keeps penState known and cutMoves known, with no conflict warning', () => {
    const ir = parse('G1 Z0.2\nG1 X5 F1000\nG1 X10\n', Z02);
    expect(caps(ir).penState).toBe('known');
    expect(caps(ir).cutMoves).toBe('known');
    expect(conflicts(ir)).toHaveLength(0);
  });

  it('a stroke-free file that shows FDM codes has no conflict (nothing was counted)', () => {
    const ir = parse('M83\nG1 Z5\nG1 X5 F1000\nM104 S200\nG1 X20 E1\n', Z02);
    expect(conflicts(ir)).toHaveLength(0);
  });
});

describe('Z rule gating: off once E or M3/M4 has been seen, never on a move that carries E (lead decision b+c)', () => {
  const Z0 = { z: { downAtOrBelow: 0 } };

  it('before any E or spindle, a Z-pen file draws: this is the documented pre-E limit', () => {
    // G0 Z0 plunge, then two feed strokes at Z0, no E anywhere: Cut.
    expect(kinds(parse('G0 Z0\nG1 X10 F600\nG1 X20\n', Z0))).toEqual([2, 128, 128]);
  });

  it('pre-E Z-down moves stay Cut after the file later extrudes; later Z-down moves are Travel', () => {
    const prog = 'G0 Z0\nG1 X10 F600\nG1 X20 Y0 E1\nG1 X30\nG1 X40\n';
    // [plunge Travel, pre-E stroke Cut, extrusion, then rule off: Travel, Travel]
    expect(kinds(parse(prog, Z0))).toEqual([2, 128, 1, 2, 2]);
    expect(kinds(parse(prog))).toEqual([2, 2, 1, 2, 2]);
  });

  it('a move that names E is never pen-down; only a real E change turns the rule off', () => {
    // E0 moves no filament: that move is not a stroke, but the next plain move still is.
    expect(kinds(parse('G0 Z0\nG1 X10 E0 F600\nG1 X20\n', Z0))).toEqual([2, 2, 128]);
    // A retract is real E motion: the rule is off from there.
    expect(kinds(parse('G0 Z0\nG1 X10 E-1 F600\nG1 X20\n', Z0))).toEqual([2, 2, 2]);
  });

  it('an arc that names E is not a stroke, and a real E change turns the Z rule off', () => {
    expect(kinds(parse('G0 Z0\nG2 X10 Y0 I5 J0 E1 F600\nG1 X20\n', Z0)).every((k) => (k & 128) === 0)).toBe(true);
    const e0 = kinds(parse('G0 Z0\nG2 X10 Y0 I5 J0 E0 F600\nG1 X20\n', Z0));
    expect(e0.slice(0, -1).every((k) => (k & 128) === 0)).toBe(true);
    expect(e0[e0.length - 1]).toBe(128);
  });

  it('gcodeplot default header (E0 no-ops, S1 endstops, G91 park) leaves the drawing as Cut with penState known', () => {
    // arpruss/gcodeplot default initCode, one line each, then a pen-up move, a pen-down plunge, two strokes, a lift.
    const header = [
      'G00 S1; endstops',
      'G00 E0; no extrusion',
      'G01 S1; endstops',
      'G01 E0; no extrusion',
      'G21; millimeters',
      'G91 G0 F300.0 Z17.000; pen park !!Zsafe',
      'G90; absolute',
      'G28 X; home',
      'G28 Y; home',
      'G28 Z; home'
    ];
    const draw = [
      'G00 F300.0 Z17.000; pen up !!Zup',
      'G00 F2400.0 X10.000 Y10.000; move',
      'G00 F300.0 Z14.500; pen down !!Zwork',
      'G01 F2100.0 X20.000 Y10.000; draw',
      'G01 F2100.0 X20.000 Y20.000; draw',
      'G00 F300.0 Z17.000; pen up !!Zup'
    ];
    const prog = [...header, ...draw, ''].join('\n');
    const ir = parse(prog, { z: { downAtOrBelow: 15 } });
    expect(kindHistogram(ir)[128]).toBe(2);
    expect(kindHistogram(ir)[1]).toBeUndefined();
    expect(caps(ir).penState).toBe('known');
    expect(caps(ir).cutMoves).toBe('known');
    expect(ir.header.warnings.filter((w) => w.code === 'pen-state-conflict')).toHaveLength(0);
  });

  it('M4 and M3 turn the Z rule off from then on', () => {
    for (const m of ['M3 S1', 'M4 S1']) {
      const ir = parse(`G0 Z0\nG1 X10 F600\n${m}\nM5\nG1 X20\n`, Z0);
      expect(kinds(ir)).toEqual([2, 128, 2]);
      expect(kinds(parse(`G0 Z0\nG1 X10 F600\n${m}\nM5\nG1 X20\n`))).toEqual([2, 2, 2]);
    }
  });

  it('a Z-pen arc drawn at Z0 is Cut | ArcSegment; a rapid at Z0 is Travel', () => {
    const ir = parse('G0 Z0\nG2 X10 Y0 I5 J0 F600\nG0 X20\n', Z0);
    const ks = kinds(ir);
    expect(ks[0]).toBe(2);
    expect(ks.slice(1, -1).every((k) => k === 160)).toBe(true);
    expect(ks[ks.length - 1]).toBe(2);
  });

  it('a move that starts above the threshold is not drawing (lift and plunge are Travel)', () => {
    expect(kinds(parse('G0 Z5\nG1 Z0 F600\nG1 Z5\n', Z0))).toEqual([2, 2, 2]);
  });
});

describe('M280 handling when the servo pen is configured', () => {
  const unsupported = (ir: ToolpathIR): number =>
    ir.header.warnings.filter((w) => w.code === 'unsupported-command').length;

  it('a matching M280 is consumed without an unsupported-command warning', () => {
    expect(unsupported(parse('M280 P0 S30\nG1 X1 F600\n', SERVO))).toBe(0);
  });

  it('an M280 for another pin stays an unsupported command and does not move the pen', () => {
    const pen = { servo: { pin: 1, downAngles: [20, 40] } };
    const ir = parse('M280 P0 S30\nG1 X1 F600\n', pen);
    expect(unsupported(ir)).toBe(1);
    expect(caps(ir).penState).toBe('unavailable');
  });

  it('an M280 with no S (a position query) stays an unsupported command and does not move the pen', () => {
    const ir = parse('M280 P0 S30\nM280 P0\nG1 X1 F600\n', SERVO);
    expect(unsupported(ir)).toBe(1);
    expect(kinds(ir)).toEqual([128]);
  });

  it('M280 without P matches a pinned config only if pin is unset', () => {
    expect(kinds(parse('M280 S30\nG1 X1 F600\n', SERVO))).toEqual([128]);
    expect(kinds(parse('M280 S30\nG1 X1 F600\n', { servo: { pin: 0, downAngles: [20, 40] } }))).toEqual([2]);
  });

  it('a servo option does not turn the Z rule on, and a Z option does not consume M280', () => {
    expect(kinds(parse('G0 Z0\nG1 X1 F600\n', SERVO))).toEqual([2, 2]);
    expect(unsupported(parse('M280 P0 S30\nG1 X1 F600\n', Z))).toBe(1);
    expect(kinds(parse('M280 P0 S30\nG1 X1 F600\n', Z))).toEqual([2]);
  });

  it('a pen-down servo arc is Cut | ArcSegment', () => {
    const ks = kinds(parse('M280 P0 S30\nG2 X10 Y0 I5 J0 F600\n', SERVO));
    expect(ks.length).toBeGreaterThan(1);
    expect(ks.every((k) => k === 160)).toBe(true);
  });

  it('the no-match hint names the option that matched nothing', () => {
    const servoHint = parse('G1 X1 F600\n', SERVO).header.warnings.find((w) => w.code === 'pen-state-no-match');
    const zHint = parse('G1 X1 F600\n', Z).header.warnings.find((w) => w.code === 'pen-state-no-match');
    expect(servoHint?.message).toContain('pen.servo');
    expect(zHint?.message).toContain('pen.z');
  });

  it('unconfigured parses never carry a pen hint', () => {
    expect(warningCodes(parse('G1 X1 F600\n'))).not.toContain('pen-state-no-match');
  });
});

describe('pen option validation: unknown keys inside servo / z', () => {
  for (const [label, pen] of [
    ['servo with an unknown key', { servo: { downAngles: [20, 40], downAngle: 3 } }],
    ['z with an unknown key', { z: { downAtOrBelow: 0, below: 1 } }]
  ] as [string, unknown][]) {
    it(`${label} throws E_PARSE_OPTION`, () => {
      expect(() => parse('G1 X1\n', pen)).toThrow(ParseOptionError);
    });
  }
});

describe('Z rule needs a commanded Z', () => {
  it('feed moves before any Z word are not pen-down even though the power-on Z (0) is at the threshold', () => {
    const ir = parse('G1 X10 F600\nG1 X20\n', { z: { downAtOrBelow: 0 } });
    expect(kinds(ir)).toEqual([2, 2]);
    expect(caps(ir).penState).toBe('unavailable');
  });
});

describe('a rapid never draws, even with the pen down', () => {
  it('servo: G0 while down is Travel, the next feed move is Cut', () => {
    expect(kinds(parse('M280 P0 S30\nG0 X10\nG1 X20 F600\n', SERVO))).toEqual([2, 128]);
  });
  it('z: G0 along Z0 is Travel, the next feed move is Cut', () => {
    expect(kinds(parse('G0 Z0\nG0 X10\nG1 X20 F600\n', Z))).toEqual([2, 2, 128]);
  });
});

describe('survivor closers', () => {
  it('a Z word on an ARC counts as the first commanded Z for the next arc', () => {
    const ks = kinds(parse('G2 X10 Y0 I5 J0 Z0 F600\nG2 X20 Y0 I5 J0\n', { z: { downAtOrBelow: 0 } }));
    const half = ks.length / 2;
    expect(ks.slice(0, half).every((k) => k === 32 || k === 2 || k === 34)).toBe(true);
    expect(ks.slice(half).every((k) => k === 160)).toBe(true);
  });
  for (const pen of [
    { z: null },
    { servo: null },
    { z: [] },
    { servo: [] },
    { servo: { pin: null, downAngles: [20, 40] } }
  ]) {
    it(`pen ${JSON.stringify(pen)} throws E_PARSE_OPTION, not a TypeError`, () => {
      expect(() => parse('G1 X1\n', pen)).toThrow(ParseOptionError);
    });
  }
});
