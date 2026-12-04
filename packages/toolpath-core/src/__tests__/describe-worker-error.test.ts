/** describeWorkerError (#611): a readable reason for a worker `error` value; never `[object Event]`. */
import { describe, expect, it } from 'vitest';
import { describeWorkerError } from '../errors.js';

describe('describeWorkerError', () => {
  it('a plain Event (no detail) is readable, not [object Event]', () => {
    expect(describeWorkerError(new Event('error'))).toBe('the browser gave no detail');
  });

  it('an ErrorEvent-shaped event names its message and where', () => {
    expect(describeWorkerError({ type: 'error', message: 'Uncaught RangeError: x', filename: 'w.js', lineno: 3 })).toBe(
      'Uncaught RangeError: x (w.js:3)'
    );
  });

  it('a message with a filename but no line number names the file only', () => {
    expect(describeWorkerError({ message: 'm', filename: 'w.js', lineno: 0 })).toBe('m (w.js)');
  });

  it('a message with no filename is the message alone', () => {
    expect(describeWorkerError({ message: 'm', filename: '', lineno: 5 })).toBe('m');
  });

  it('no message but a location', () => {
    expect(describeWorkerError({ message: '', filename: 'w.js', lineno: 9 })).toBe('error at w.js:9');
    expect(describeWorkerError({ filename: 'w.js' })).toBe('error at w.js');
  });

  it('an Error keeps its message; an empty Error gives its name', () => {
    expect(describeWorkerError(new Error('boom'))).toBe('boom');
    expect(describeWorkerError(new RangeError(''))).toBe('RangeError');
  });

  it('a string or an own toString() is used as is; the [object …] placeholder is not', () => {
    expect(describeWorkerError('gone')).toBe('gone');
    expect(describeWorkerError({ toString: () => 'custom' })).toBe('custom');
    expect(describeWorkerError({ toString: () => '[object Thing]' })).toBe('the browser gave no detail');
    expect(describeWorkerError('')).toBe('the browser gave no detail');
    expect(describeWorkerError(42)).toBe('42');
  });

  it('an Error with a message is described by that message alone, even if it carries a filename', () => {
    expect(describeWorkerError(Object.assign(new Error('m'), { filename: 'w.js', lineno: 2 }))).toBe('m');
  });

  it('a non-numeric lineno is ignored; only the placeholder shape itself is suppressed', () => {
    expect(describeWorkerError({ message: 'm', filename: 'w.js', lineno: '7' })).toBe('m (w.js)');
    expect(describeWorkerError({ toString: () => '[object Thing] extra' })).toBe('[object Thing] extra');
    expect(describeWorkerError({ toString: () => 'see [object Thing]' })).toBe('see [object Thing]');
    expect(describeWorkerError({ toString: () => '[object ]' })).toBe('the browser gave no detail');
  });

  it('null, undefined and an unprintable value have no detail', () => {
    expect(describeWorkerError(null)).toBe('the browser gave no detail');
    expect(describeWorkerError(undefined)).toBe('the browser gave no detail');
    expect(describeWorkerError(Object.create(null))).toBe('the browser gave no detail');
    const throwing = {
      toString: () => {
        throw new Error('nope');
      }
    };
    expect(describeWorkerError(throwing)).toBe('the browser gave no detail');
  });
});
