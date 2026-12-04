/**
 * #611 error contract, parser side (the wording itself is tested with describeWorkerError in toolpath-core): a readable worker-crash message (never `[object Event]`, never a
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
