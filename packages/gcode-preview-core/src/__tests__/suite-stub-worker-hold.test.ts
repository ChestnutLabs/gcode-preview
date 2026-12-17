import { afterEach, describe, expect, it } from 'vitest';
import { SuiteStubWorker } from '../testing';

/** Two previews on the page each have a worker whose parse ids start at 1: hold mode must keep them apart. */
function pair() {
  const a = new SuiteStubWorker();
  const b = new SuiteStubWorker();
  const seen = { a: [] as unknown[], b: [] as unknown[] };
  a.onmessage = (ev) => seen.a.push((ev.data as { type: string }).type);
  b.onmessage = (ev) => seen.b.push((ev.data as { type: string }).type);
  return { a, b, seen };
}

describe('SuiteStubWorker hold mode with two workers (same parse id)', () => {
  afterEach(() => {
    SuiteStubWorker.holdParses = false;
    SuiteStubWorker.holdCancels = false;
    SuiteStubWorker.finishHeld();
  });

  it("a cancel on one worker does not acknowledge or drop the other worker's held parse", async () => {
    SuiteStubWorker.holdParses = true;
    const { a, b, seen } = pair();
    a.postMessage({ type: 'parse', id: 1 });
    b.postMessage({ type: 'parse', id: 1 });
    expect(SuiteStubWorker.heldCount()).toBe(2);
    a.postMessage({ type: 'cancel', id: 1 });
    await Promise.resolve();
    expect(seen).toEqual({ a: ['cancelled'], b: [] });
    expect(SuiteStubWorker.heldCount()).toBe(1);
    SuiteStubWorker.finishHeld();
    expect(seen).toEqual({ a: ['cancelled'], b: ['done'] });
  });

  it('a cancel for an id only ANOTHER worker holds leaves that held parse alone', async () => {
    SuiteStubWorker.holdParses = true;
    const { a, b, seen } = pair();
    a.postMessage({ type: 'parse', id: 1 });
    b.postMessage({ type: 'cancel', id: 1 }); // b holds nothing
    await Promise.resolve();
    expect(SuiteStubWorker.heldCount()).toBe(1);
    expect(seen.a).toEqual([]);
    SuiteStubWorker.finishHeld();
    expect(seen.a).toEqual(['done']);
  });

  it('held cancels are acknowledged per worker by finishHeld', async () => {
    SuiteStubWorker.holdParses = true;
    SuiteStubWorker.holdCancels = true;
    const { a, b, seen } = pair();
    a.postMessage({ type: 'parse', id: 1 });
    b.postMessage({ type: 'parse', id: 1 });
    a.postMessage({ type: 'cancel', id: 1 });
    SuiteStubWorker.finishHeld();
    await Promise.resolve();
    expect(seen).toEqual({ a: ['cancelled'], b: ['done'] });
  });

  it('with held cancels, a cancel from a worker that holds nothing is answered at once, not queued behind another worker', async () => {
    SuiteStubWorker.holdParses = true;
    SuiteStubWorker.holdCancels = true;
    const { a, b, seen } = pair();
    a.postMessage({ type: 'parse', id: 1 });
    b.postMessage({ type: 'cancel', id: 1 }); // b holds nothing: the default acknowledgement
    await Promise.resolve();
    expect(seen).toEqual({ a: [], b: ['cancelled'] });
    expect(SuiteStubWorker.heldCount()).toBe(1);
  });

  it("acknowledging one held parse keeps the same worker's other held parse", async () => {
    SuiteStubWorker.holdParses = true;
    const { a, seen } = pair();
    a.postMessage({ type: 'parse', id: 1 });
    a.postMessage({ type: 'parse', id: 2 });
    a.postMessage({ type: 'cancel', id: 1 });
    await Promise.resolve();
    expect(seen.a).toEqual(['cancelled']);
    expect(SuiteStubWorker.heldCount()).toBe(1);
    SuiteStubWorker.finishHeld();
    expect(seen.a).toEqual(['cancelled', 'done']);
  });

  it('with held cancels, a cancel for an id the worker does not hold is answered at once and holds nothing back', async () => {
    SuiteStubWorker.holdParses = true;
    SuiteStubWorker.holdCancels = true;
    const { a, seen } = pair();
    a.postMessage({ type: 'parse', id: 1 });
    a.postMessage({ type: 'cancel', id: 2 });
    await Promise.resolve();
    expect(seen.a).toEqual(['cancelled']);
    expect(SuiteStubWorker.heldCount()).toBe(1);
  });
});
