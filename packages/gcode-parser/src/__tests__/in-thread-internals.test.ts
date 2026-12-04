// @vitest-environment node
/**
 * In-thread internals (#612a) that a caller cannot see in a result: terminate() stops the running parse
 * (no wasted CPU after a cancel backstop), and parseInThread turns progressive-preview partials off unless
 * asked (nothing listens to them).
 */
import { describe, expect, it, vi } from 'vitest';
import type { AsyncParseHooks, AsyncParseResult } from '../parse';

const seen: { hooks: AsyncParseHooks; result: Promise<AsyncParseResult> }[] = [];

vi.mock('../parse', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../parse')>();
  return {
    ...orig,
    parseGcodeToIRAsync: (...args: Parameters<typeof orig.parseGcodeToIRAsync>) => {
      const result = orig.parseGcodeToIRAsync(...args);
      seen.push({ hooks: args[2] as AsyncParseHooks, result });
      return result;
    }
  };
});

// parseInThread builds its own session: count dispose() calls on every instance it makes.
const disposals: number[] = [];
vi.mock('../session', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../session')>();
  class CountingSession extends orig.GcodeParseSession {
    private readonly slot = disposals.push(0) - 1;
    override dispose(): void {
      disposals[this.slot]++;
      super.dispose();
    }
  }
  return { ...orig, GcodeParseSession: CountingSession };
});

const { createInThreadWorker, parseInThread } = await import('../in-thread');
const { PROTOCOL_VERSION } = await import('../protocol');

function bigGcode(lines: number): string {
  const out: string[] = ['G21', 'G90', 'M83'];
  for (let i = 0; i < lines; i++) out.push(`G1 X${(i % 200) + 0.5} Y${(i % 97) + 0.25} E0.01 F1800`);
  return out.join('\n');
}

describe('in-thread internals', () => {
  it('terminate() mid-parse cancels the running parse cooperatively', async () => {
    seen.length = 0;
    const w = createInThreadWorker();
    let terminated = false;
    w.onmessage = () => {
      if (!terminated) {
        terminated = true;
        w.terminate();
      }
    };
    w.postMessage({
      v: PROTOCOL_VERSION,
      type: 'parse',
      id: 3,
      input: bigGcode(400_000),
      opts: { partialPreview: false, yieldIntervalMs: 1 }
    });
    await vi.waitFor(() => expect(seen.length).toBe(1));
    const r = await seen[0].result;
    expect(terminated).toBe(true);
    expect(r.cancelled).toBe(true);
  });

  it('terminate() cancels the LATEST parse id', async () => {
    seen.length = 0;
    const w = createInThreadWorker();
    w.onmessage = (ev) => {
      if ((ev.data as { id: number }).id === 9) w.terminate();
    };
    w.postMessage({ v: PROTOCOL_VERSION, type: 'parse', id: 8, input: 'G1 X1 E1\n', opts: { partialPreview: false } });
    await vi.waitFor(() => expect(seen.length).toBe(1));
    await seen[0].result;
    await new Promise((r) => setTimeout(r, 20));
    w.postMessage({
      v: PROTOCOL_VERSION,
      type: 'parse',
      id: 9,
      input: bigGcode(400_000),
      opts: { partialPreview: false, yieldIntervalMs: 1 }
    });
    w.postMessage({ v: PROTOCOL_VERSION, type: 'bogus', id: 42 }); // not a parse: must not become the cancel target
    await vi.waitFor(() => expect(seen.length).toBe(2));
    expect((await seen[1].result).cancelled).toBe(true);
  });

  it('nothing posted before terminate() runs once terminated', async () => {
    seen.length = 0;
    const w = createInThreadWorker();
    w.postMessage({ v: PROTOCOL_VERSION, type: 'parse', id: 1, input: 'G1 X1 E1\n', opts: { partialPreview: false } });
    w.terminate();
    await new Promise((r) => setTimeout(r, 30));
    expect(seen.length).toBe(0);
  });

  it('parseInThread: a throwing onProgress cancels the running parse', async () => {
    seen.length = 0;
    await parseInThread(bigGcode(400_000), {
      yieldIntervalMs: 1,
      onProgress: () => {
        throw new Error('boom');
      }
    }).catch(() => undefined);
    expect((await seen[0].result).cancelled).toBe(true);
  });

  it('parseInThread: partials off by default, an explicit partialPreview is kept', async () => {
    seen.length = 0;
    await parseInThread('G1 X1 E1\n');
    expect(seen[0].hooks.onPartial).toBeUndefined();
    await parseInThread('G1 X1 E1\n', { partialPreview: { minInputBytes: 0 } });
    expect(seen[1].hooks.onPartial).toBeTypeOf('function');
    expect(seen[1].hooks.partialMinBytes).toBe(0);
    await parseInThread('G1 X1 E1\n', { partialPreview: null } as unknown as Parameters<typeof parseInThread>[1]);
    expect(seen[2].hooks.onPartial).toBeUndefined();
  });
});

describe('parseInThread disposes its session on every exit', () => {
  it('after a result', async () => {
    disposals.length = 0;
    const r = await parseInThread('G1 X1 E1\n');
    expect(r.ir.segments.count).toBe(1);
    expect(disposals).toEqual([1]);
  });

  it('after the parse rejects (an invalid option)', async () => {
    disposals.length = 0;
    const err = await parseInThread('G1 X1 E1\n', { limits: { maxSegments: -1 } }).catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe('E_PARSE_OPTION');
    expect(disposals).toEqual([1]);
  });

  it('after an abort mid-parse', async () => {
    disposals.length = 0;
    const ac = new AbortController();
    const err = await parseInThread(bigGcode(400_000), {
      signal: ac.signal,
      yieldIntervalMs: 1,
      onProgress: () => ac.abort()
    }).catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe('E_CANCELLED');
    expect(disposals).toEqual([1]);
  });

  it('after a throwing onProgress, including one that throws after the parse finished', async () => {
    disposals.length = 0;
    const boom = new Error('late');
    const err = await parseInThread('G1 X1 E1\n', {
      onProgress: () => {
        throw boom;
      }
    }).catch((e: unknown) => e);
    expect(err).toBe(boom);
    expect(disposals).toEqual([1]);
  });

  it('an already-aborted signal rejects before any session exists', async () => {
    disposals.length = 0;
    const ac = new AbortController();
    ac.abort();
    await parseInThread('G1 X1 E1\n', { signal: ac.signal }).catch(() => undefined);
    expect(disposals).toEqual([]);
  });
});
