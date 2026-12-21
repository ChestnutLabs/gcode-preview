import { describe, expect, it } from 'vitest';
import { classifyError, ERROR_CODES, ERROR_CODE_CATEGORY } from '../index.js';

describe('classifyError (#611)', () => {
  it('reads the code from an error object', () => {
    const err = Object.assign(new Error('x'), { code: 'E_CONTAINER_CRC' });
    expect(classifyError(err)).toEqual({ code: 'E_CONTAINER_CRC', category: 'damaged', inputRefusal: true });
  });

  it('the renderStill encode codes are faults, never an input refusal (#612b)', () => {
    expect(classifyError('E_ENCODE_UNSUPPORTED')).toEqual({
      code: 'E_ENCODE_UNSUPPORTED',
      category: 'fault',
      inputRefusal: false
    });
    expect(classifyError('E_ENCODE_FAILED')).toEqual({
      code: 'E_ENCODE_FAILED',
      category: 'fault',
      inputRefusal: false
    });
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

  it('pins every code to its category (the contract consumers write their copy against)', () => {
    // A literal, not the module's constant: flipping any one mapping fails here.
    expect({ ...ERROR_CODE_CATEGORY }).toEqual({
      E_BGCODE_BOMB: 'too-large',
      E_BGCODE_CHECKSUM: 'damaged',
      E_BGCODE_CRC: 'damaged',
      E_BGCODE_INFLATE: 'damaged',
      E_BGCODE_MAGIC: 'damaged',
      E_BGCODE_MEATPACK: 'damaged',
      E_BGCODE_OPTION: 'fault',
      E_BGCODE_SIZE: 'damaged',
      E_BGCODE_TRUNCATED: 'damaged',
      E_BGCODE_UNSUPPORTED_COMPRESSION: 'unsupported',
      E_BGCODE_UNSUPPORTED_ENCODING: 'unsupported',
      E_BGCODE_VERSION: 'unsupported',
      E_BUSY: 'fault',
      E_CANCELLED: 'cancelled',
      E_CAPTURE_UNSUPPORTED: 'fault',
      E_COLOR_MODE_UNAVAILABLE: 'fault',
      E_CONTAINER: 'fault',
      E_CONTAINER_CRC: 'damaged',
      E_CONTAINER_DUPLICATE: 'damaged',
      E_CONTAINER_ENCRYPTED: 'encrypted',
      E_CONTAINER_FORMAT: 'damaged',
      E_CONTAINER_HEADER_MISMATCH: 'damaged',
      E_CONTAINER_INFLATE: 'damaged',
      E_CONTAINER_LIMIT_ENTRIES: 'too-large',
      E_CONTAINER_LIMIT_EXPANDED: 'too-large',
      E_CONTAINER_LIMIT_NAME: 'too-large',
      E_CONTAINER_LIMIT_TOTAL: 'too-large',
      E_CONTAINER_METHOD: 'unsupported',
      E_CONTAINER_NO_PAYLOAD: 'unsupported',
      E_CONTAINER_OPTION: 'fault',
      E_CONTAINER_ZIP64: 'unsupported',
      E_CONTROL_REJECTED: 'fault',
      E_DISPOSED: 'fault',
      E_ENCODE_FAILED: 'fault',
      E_ENCODE_UNSUPPORTED: 'fault',
      E_FRAME_CONTENT_UNAVAILABLE: 'fault',
      E_GEOMETRY_BUILD: 'fault',
      E_INTERNAL: 'fault',
      E_LIMIT_BUFFER_BYTES: 'memory-budget',
      E_LIMIT_INPUT_BYTES: 'too-large',
      E_LIMIT_SEGMENTS: 'too-large',
      E_MODEL_CYCLE: 'damaged',
      E_MODEL_EMPTY: 'empty',
      E_MODEL_OPTION: 'fault',
      E_MODEL_PARSE: 'damaged',
      E_MODEL_PREVIEW_DISPOSED: 'fault',
      E_MODEL_RENDERER_UNAVAILABLE: 'fault',
      E_MODEL_TOO_LARGE: 'too-large',
      E_MODEL_TOO_MANY_INSTANCES: 'too-large',
      E_MODEL_TOO_MANY_OBJECTS: 'too-large',
      E_MODEL_TOO_MANY_TRIANGLES: 'too-large',
      E_MODEL_TOO_MANY_VERTICES: 'too-large',
      E_MODEL_UNSUPPORTED_KIND: 'unsupported',
      E_NO_RETAINED_SOURCE: 'fault',
      E_PARSE_OPTION: 'fault',
      E_POST_FAILED: 'fault',
      E_PREVIEW_BUILD: 'fault',
      E_PROTOCOL: 'fault',
      E_RENDERER_LOAD: 'fault',
      E_RENDERER_UNSUPPORTED: 'fault',
      E_UNKNOWN: 'fault',
      E_WORKER_CRASHED: 'fault',
      E_WORKER_CREATE_FAILED: 'fault',
      E_WORKER_TERMINATED: 'fault',
      E_WORKER_UNAVAILABLE: 'fault'
    });
  });

  it('the table and the code list are frozen, so no caller can change classification for everyone', () => {
    expect(Object.isFrozen(ERROR_CODE_CATEGORY)).toBe(true);
    expect(Object.isFrozen(ERROR_CODES)).toBe(true);
  });

  it('ERROR_CODES lists exactly the keys of the category map, sorted', () => {
    expect([...ERROR_CODES]).toEqual(Object.keys(ERROR_CODE_CATEGORY).sort());
    expect(ERROR_CODES.length).toBe(65);
  });
});
