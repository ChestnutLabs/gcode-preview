/**
 * Warning.params (#628 follow-up): every code in toolpath-core's WARNING_PARAM_KEYS has a fixture here that
 * pins its params literally, and its key set must equal the table's. A code can't gain or lose a key, or
 * join or leave the table, without this file changing too.
 */
import { describe, expect, it } from 'vitest';
import { WARNING_PARAM_KEYS, type Warning } from '@chestnutlabs/toolpath-core';
import { parseGcodeToIR, type ParseOptions } from '../index';

const PEN_Z = { pen: { z: { downAtOrBelow: 0.2 } } } as ParseOptions;
const BUDGET_4 = { limits: { maxProgramIterations: 4 } } as ParseOptions;
const LINE_30 = { limits: { maxLineLength: 30 } } as ParseOptions;
const CANNED = 'G90\nG0 X0 Y0 Z5\nG81 X0 Y0 Z4 R4.5 ';

/** code → [input, options, the literal params of the first occurrence] */
const FIXTURES: Record<string, [string, ParseOptions | undefined, Record<string, number | string>]> = {
  'canned-cycle-repeat-limit': [CANNED + 'L7\n', BUDGET_4, { l: 7, limit: 4, left: 4, repeats: 4 }],
  'unsupported-command': ['G1 X1 E1\nM701\n', undefined, { command: 'm701' }],
  'pen-state-conflict': ['G1 Z0.2\nG1 X5 F1000\nM104 S200\nG1 X20\n', PEN_Z, { trigger: 'fdm' }],
  'line-too-long': ['G1 X1 E1\nG1 X2 Y2 E1 ; ' + 'x'.repeat(40) + '\n', LINE_30, { length: 54, limit: 30 }],
  'layers-partially-inferred': ['G0 X10 Y10\nG1 X20 Y10 E1\n', undefined, { paths: 1 }]
};

const warningsOf = (src: string, opts?: ParseOptions): Warning[] => parseGcodeToIR(src, opts).ir.header.warnings;
const one = (src: string, code: string, opts?: ParseOptions): Warning => {
  const w = warningsOf(src, opts).filter((x) => x.code === code);
  expect(w).toHaveLength(1);
  return w[0];
};

describe('Warning.params', () => {
  it('the fixtures cover exactly the codes in WARNING_PARAM_KEYS', () => {
    expect(Object.keys(FIXTURES).sort()).toEqual(Object.keys(WARNING_PARAM_KEYS).sort());
    expect(Object.keys(WARNING_PARAM_KEYS).sort()).toEqual([
      'canned-cycle-repeat-limit',
      'layers-partially-inferred',
      'line-too-long',
      'pen-state-conflict',
      'unsupported-command'
    ]);
  });

  it.each(Object.entries(FIXTURES))('%s: literal params, keys exactly as listed', (code, [src, opts, params]) => {
    const w = one(src, code, opts);
    expect(w.params).toEqual(params);
    expect(Object.keys(w.params ?? {}).sort()).toEqual([...WARNING_PARAM_KEYS[code]].sort());
  });

  it('pen-state-conflict: a spindle code gives trigger spindle', () => {
    expect(one('G1 Z0.2\nG1 X5 F1000\nM3 S1000\nG1 X20\n', 'pen-state-conflict', PEN_Z).params).toEqual({
      trigger: 'spindle'
    });
  });

  it('canned-cycle-repeat-limit: left is the budget before this cycle, repeats is at least 1', () => {
    const w = one(CANNED + 'L3\nG81 X0 Y0 Z4 R4.5 L5\n', 'canned-cycle-repeat-limit', BUDGET_4);
    expect(w.params).toEqual({ l: 5, limit: 4, left: 1, repeats: 1 });
  });

  it('a repeated code keeps the FIRST occurrence params; count says how many', () => {
    const w = one('G1 X1 E1\nM701\nM702\nM701\n', 'unsupported-command');
    expect(w.params).toEqual({ command: 'm701' });
    expect(w.count).toBe(3);
    const l = one('G1 X1 E1\nG1 X2 ; ' + 'y'.repeat(30) + '\nG1 X3 ; ' + 'z'.repeat(60) + '\n', 'line-too-long', LINE_30);
    expect(l.params).toEqual({ length: 38, limit: 30 });
    expect(l.count).toBe(2);
  });

  it('command is the normalized word, never raw file text, so it stays short', () => {
    // 300 digits on the line, 25 characters in the param: String(number) bounds it.
    const w = one(`G1 X1 E1\nM-${'1'.repeat(300)}\n`, 'unsupported-command');
    expect(w.params).toEqual({ command: 'm-1.1111111111111112e+299' });
  });

  it('a code outside the table has no params key at all', () => {
    const w = one('G1 X1 E1\n', 'modal-channel-unsupported', { modalChannels: ['bogus'] } as ParseOptions);
    expect('params' in w).toBe(false);
  });

  it('params survive structured clone (the worker boundary)', () => {
    const ws = warningsOf('G1 X1 E1\nM701\n');
    expect(ws.some((w) => w.params !== undefined)).toBe(true);
    expect(structuredClone(ws)).toEqual(ws);
  });
});
