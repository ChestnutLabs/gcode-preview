/**
 * #611 error contract, parser side: a readable worker-crash message (never `[object Event]`, never a
 * guessed cause), a code on BudgetExceededError, and a partial budget result that classifies as a
 * non-refusal.
 */
import { describe, expect, it } from 'vitest';
import { classifyError } from '@chestnutlabs/toolpath-core';
import { BudgetExceededError } from '../growable';
import { parseGcodeToIR } from '../parse';
import { GcodeParseSession, ParseSessionError, type WorkerLike } from '../session';

/** A worker that accepts a parse and never answers, so the test drives its `onerror`. */
function silentWorker(): WorkerLike {
  return { onmessage: null, onerror: null, postMessage: () => undefined, terminate: () => undefined };
}

async function crashWith(err: unknown): Promise<ParseSessionError> {
  const w = silentWorker();
  const session = new GcodeParseSession({ worker: w });
  const p = session.parse('G0 X0 Y0 Z1');
  w.onerror?.(err);
  try {
    await p;
  } catch (e) {
    session.dispose();
    return e as ParseSessionError;
  }
  throw new Error('parse resolved');
}

describe('worker crash message (#611)', () => {
  it('a plain worker error Event (no detail) is readable, not [object Event]', async () => {
    const ev = new Event('error');
    const e = await crashWith(ev);
    expect(e).toBeInstanceOf(ParseSessionError);
    expect(e.code).toBe('E_WORKER_CRASHED');
    expect(e.message).toBe('worker crashed: the browser gave no detail');
    expect(e.cause).toBe(ev);
    expect(classifyError(e)).toEqual({ code: 'E_WORKER_CRASHED', category: 'fault', inputRefusal: false });
  });

  it('an ErrorEvent-shaped event names its message and where', async () => {
    const e = await crashWith({ type: 'error', message: 'Uncaught RangeError: x', filename: 'w.js', lineno: 3 });
    expect(e.message).toBe('worker crashed: Uncaught RangeError: x (w.js:3)');
  });

  it('a message with a filename but no line number names the file only', async () => {
    const e = await crashWith({ message: 'm', filename: 'w.js', lineno: 0 });
    expect(e.message).toBe('worker crashed: m (w.js)');
  });

  it('a message with no filename is the message alone', async () => {
    const e = await crashWith({ message: 'm', filename: '', lineno: 5 });
    expect(e.message).toBe('worker crashed: m');
  });

  it('no message but a location', async () => {
    const e = await crashWith({ message: '', filename: 'w.js', lineno: 9 });
    expect(e.message).toBe('worker crashed: error at w.js:9');
  });

  it('an Error keeps its message; an empty Error gives its name', async () => {
    expect((await crashWith(new Error('boom'))).message).toBe('worker crashed: boom');
    expect((await crashWith(new RangeError(''))).message).toBe('worker crashed: RangeError');
  });

  it('a string or an own toString() is used as is; the [object …] placeholder is not', async () => {
    expect((await crashWith('gone')).message).toBe('worker crashed: gone');
    expect((await crashWith({ toString: () => 'custom' })).message).toBe('worker crashed: custom');
    expect((await crashWith({ toString: () => '[object Thing]' })).message).toBe(
      'worker crashed: the browser gave no detail'
    );
    expect((await crashWith('')).message).toBe('worker crashed: the browser gave no detail');
  });

  it('null, undefined and an unprintable value have no detail', async () => {
    expect((await crashWith(null)).message).toBe('worker crashed: the browser gave no detail');
    expect((await crashWith(undefined)).message).toBe('worker crashed: the browser gave no detail');
    expect((await crashWith(Object.create(null))).message).toBe('worker crashed: the browser gave no detail');
    const throwing = {
      toString: () => {
        throw new Error('nope');
      }
    };
    expect((await crashWith(throwing)).message).toBe('worker crashed: the browser gave no detail');
  });
});

describe('budget code (#611)', () => {
  it('BudgetExceededError carries E_LIMIT_BUFFER_BYTES and is not a refusal', () => {
    const err = new BudgetExceededError(10, 20, 30);
    expect(err.code).toBe('E_LIMIT_BUFFER_BYTES');
    expect(classifyError(err)).toEqual({
      code: 'E_LIMIT_BUFFER_BYTES',
      category: 'memory-budget',
      inputRefusal: false
    });
  });

  it('a partial budget parse result classifies as memory-budget, not a refusal', () => {
    const lines = ['G0 X0 Y0 Z0.2'];
    for (let i = 1; i <= 100000; i++) lines.push(`G1 X${i % 100} Y${i % 77} E${i}`);
    const { ir, stats } = parseGcodeToIR(lines.join('\n'), { limits: { maxBufferBytes: 400_000 } });
    expect(ir.header.complete).toBe(false);
    expect(ir.segments.count).toBeGreaterThan(0);
    expect(classifyError(stats.stopReason)).toEqual({
      code: 'E_LIMIT_BUFFER_BYTES',
      category: 'memory-budget',
      inputRefusal: false
    });
  });
});
