import { describe, expect, it } from 'vitest';
import { classifyError, ERROR_CODES, ERROR_CODE_CATEGORY } from '../index.js';

describe('classifyError (#611)', () => {
  it('reads the code from an error object', () => {
    const err = Object.assign(new Error('x'), { code: 'E_CONTAINER_CRC' });
    expect(classifyError(err)).toEqual({ code: 'E_CONTAINER_CRC', category: 'damaged', inputRefusal: true });
  });

  it('accepts a bare code string and a plain { code } record (a PreviewError or stopReason)', () => {
    expect(classifyError('E_MODEL_EMPTY')).toEqual({ code: 'E_MODEL_EMPTY', category: 'empty', inputRefusal: true });
    expect(classifyError({ code: 'E_BGCODE_VERSION', message: 'm' })).toEqual({
      code: 'E_BGCODE_VERSION',
      category: 'unsupported',
      inputRefusal: true
    });
  });

  it('gives encryption its own category, a refusal', () => {
    expect(classifyError('E_CONTAINER_ENCRYPTED')).toEqual({
      code: 'E_CONTAINER_ENCRYPTED',
      category: 'encrypted',
      inputRefusal: true
    });
  });

  it('an unknown code is a fault, not a refusal, and keeps its code', () => {
    expect(classifyError({ code: 'E_SOMETHING_NEW' })).toEqual({
      code: 'E_SOMETHING_NEW',
      category: 'fault',
      inputRefusal: false
    });
    expect(classifyError('E_WORKER_CRASH')).toEqual({ code: 'E_WORKER_CRASH', category: 'fault', inputRefusal: false });
  });

  it('inherited Object keys are unknown codes, not categories', () => {
    expect(classifyError('toString')).toEqual({ code: 'toString', category: 'fault', inputRefusal: false });
    expect(classifyError('__proto__')).toEqual({ code: '__proto__', category: 'fault', inputRefusal: false });
  });

  it('something with no string code is E_UNKNOWN / fault', () => {
    for (const v of [new Error('plain'), { code: 7 }, null, undefined, 42, { message: 'm' }]) {
      expect(classifyError(v)).toEqual({ code: 'E_UNKNOWN', category: 'fault', inputRefusal: false });
    }
  });

  it('a partial budget result is never a refusal', () => {
    // ParseResult.stopReason after a buffer budget stop: complete:false with usable partial IR.
    const stopReason = { code: 'E_LIMIT_BUFFER_BYTES', message: 'allocation ...', srcByte: 1234 };
    expect(classifyError(stopReason)).toEqual({
      code: 'E_LIMIT_BUFFER_BYTES',
      category: 'memory-budget',
      inputRefusal: false
    });
    expect(classifyError({ code: 'E_LIMIT_SEGMENTS' })).toEqual({
      code: 'E_LIMIT_SEGMENTS',
      category: 'too-large',
      inputRefusal: false
    });
    // The input-size stop keeps nothing (srcByte 0): a refusal.
    expect(classifyError({ code: 'E_LIMIT_INPUT_BYTES' })).toEqual({
      code: 'E_LIMIT_INPUT_BYTES',
      category: 'too-large',
      inputRefusal: true
    });
  });

  it('cancellation and faults are not refusals', () => {
    expect(classifyError('E_CANCELLED')).toEqual({ code: 'E_CANCELLED', category: 'cancelled', inputRefusal: false });
    for (const code of ['E_WORKER_CRASHED', 'E_PARSE_OPTION', 'E_PROTOCOL', 'E_BUSY', 'E_INTERNAL', 'E_DISPOSED']) {
      expect(classifyError(code)).toEqual({ code, category: 'fault', inputRefusal: false });
    }
  });

  it('E_CONTAINER_NO_PAYLOAD is unsupported (ambiguous until #615)', () => {
    expect(classifyError('E_CONTAINER_NO_PAYLOAD')).toEqual({
      code: 'E_CONTAINER_NO_PAYLOAD',
      category: 'unsupported',
      inputRefusal: true
    });
  });

  it('ERROR_CODES lists exactly the keys of the category map, sorted', () => {
    expect([...ERROR_CODES]).toEqual(Object.keys(ERROR_CODE_CATEGORY).sort());
    expect(ERROR_CODES.length).toBe(61);
  });
});
