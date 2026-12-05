/**
 * Mutation sweep of the parse.ts regions added after the #569 sweep (pen state #579, G20 → mm #578,
 * text-argument lines #592, canned-cycle L repeats + the shared program budget #595/#598, Warning.params
 * #640). Each test here kills a mutant that the existing suites let survive; the mutant id is in the name.
 *
 * Kind values are literal bits (Travel = 2, ArcSegment = 32, Cut = 128), never the module's constants.
 */
import { describe, expect, it } from 'vitest';
import type { ToolpathIR } from '@chestnutlabs/toolpath-core';
import { ParseOptionError, parseGcodeToIR, type ParseOptions } from '../index';

const withPen = (pen: unknown): ParseOptions => ({ pen }) as unknown as ParseOptions;
const kinds = (ir: ToolpathIR): number[] => Array.from(ir.segments.kind.subarray(0, ir.segments.count));

/** The ParseOptionError a call throws, so its class AND literal message can both be asserted. */
function optionError(fn: () => unknown): ParseOptionError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ParseOptionError);
    return err as ParseOptionError;
  }
  throw new Error('expected a ParseOptionError, nothing was thrown');
}

describe('pen option validation (#579)', () => {
  it('P02: an array is not an object, even one that carries a z key', () => {
    const pen = Object.assign([], { z: { downAtOrBelow: 0 } });
    const err = optionError(() => parseGcodeToIR('G1 X1\n', withPen(pen)));
    expect(err.message).toBe('pen must be an object ({ servo } or { z })');
  });

  it('P02: an array pen.z with a downAtOrBelow key is rejected as not an object', () => {
    const z = Object.assign([], { downAtOrBelow: 0 });
    const err = optionError(() => parseGcodeToIR('G1 X1\n', withPen({ z })));
    expect(err.message).toBe('pen.z must be an object ({ downAtOrBelow })');
  });

  it('P04: a single unknown key names itself, not a missing pen.servo', () => {
    const err = optionError(() => parseGcodeToIR('G1 X1\n', withPen({ foo: {} })));
    expect(err.message).toBe("pen must have exactly one of 'servo' or 'z' (got foo)");
  });
});

describe('pen.z rule on arcs (#579)', () => {
  it('P43: a helical arc that lifts the pen above the threshold is Travel, not a stroke', () => {
    const ir = parseGcodeToIR('G0 Z0\nG2 X10 Y0 Z5 I5 J0 F600\n', withPen({ z: { downAtOrBelow: 0 } })).ir;
    const arc = kinds(ir).slice(1);
    expect(arc.length).toBeGreaterThan(1);
    expect(arc.every((k) => k === 34)).toBe(true);
  });

  it('P43 control: the same arc kept at Z0 is a stroke', () => {
    const ir = parseGcodeToIR('G0 Z0\nG2 X10 Y0 Z0 I5 J0 F600\n', withPen({ z: { downAtOrBelow: 0 } })).ir;
    const arc = kinds(ir).slice(1);
    expect(arc.length).toBeGreaterThan(1);
    expect(arc.every((k) => k === 160)).toBe(true);
  });
});

describe('text-argument lines (#592)', () => {
  it('T02g: an M33 file name is text, even one whose letters read as a move', () => {
    const ir = parseGcodeToIR('G1 X10 Y10\nM33 /x5/g1.gco\nG1 X20 E1\n').ir;
    expect(ir.segments.count).toBe(2);
    expect(Array.from(ir.segments.x1.subarray(0, 2))).toEqual([10, 20]);
    const unsupported = ir.header.warnings.find((w) => w.code === 'unsupported-command');
    expect(unsupported?.params).toEqual({ command: 'm33' });
  });
});
