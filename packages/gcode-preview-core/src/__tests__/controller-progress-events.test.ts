// @vitest-environment happy-dom
/**
 * #614: the `mapped-progress` event and the opt-in internal stale tick (`progressStaleAfterMs` /
 * `progressClock`) — one interval at most, cleared on clear/parse/dispose, no timer at all when off, and a clock
 * that disagrees with the observations' timestamps keeps the tick off and says so in `state.disclosures`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MappedProgress, ProgressObservation } from '@chestnutlabs/toolpath-core';
import { createPreviewController, type PreviewControllerOptions, type PreviewEvent } from '../index';
import { SuiteStubWorker, emitSuiteBuild, makeSuiteStubGL } from '../testing';

const obs = (timestampMs: number): ProgressObservation => ({
  v: 1,
  timestampMs,
  state: 'printing',
  position: { byte: 10 }
});

async function make(extra: Partial<PreviewControllerOptions> = {}, bind = false) {
  const controller = createPreviewController({
    createWorker: (() => new SuiteStubWorker()) as never,
    renderer: {
      quality: 'lines',
      chunksPerTick: 8,
      createRenderer: (c: unknown) => makeSuiteStubGL(c as HTMLCanvasElement),
      scheduleFrame: (cb: () => void) => cb()
    } as never,
    ...extra
  });
  const events: PreviewEvent[] = [];
  controller.onEvent((e) => events.push(e));
  if (bind) {
    controller.bindCanvas(document.createElement('canvas'));
    await new Promise((r) => setTimeout(r, 0));
  }
  await controller.parse(new Uint8Array(1_000));
  return { controller, events };
}
const mapped = (events: PreviewEvent[]): MappedProgress[] =>
  events.flatMap((e) => (e.type === 'mapped-progress' ? [e.progress] : []));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('mapped-progress event', () => {
  it('fires from observeProgress and tickProgress with the very object they return', async () => {
    const { controller, events } = await make();
    const a = controller.observeProgress(obs(0));
    const b = controller.tickProgress(1e9);
    const got = mapped(events);
    expect(got).toHaveLength(2);
    expect(got[0]).toBe(a);
    expect(got[1]).toBe(b);
    expect(got[1].stale).toBe(true);
    controller.dispose();
  });

  it('does not fire before a file is parsed, or from clearProgress', async () => {
    const controller = createPreviewController({ createWorker: (() => new SuiteStubWorker()) as never });
    const events: PreviewEvent[] = [];
    controller.onEvent((e) => events.push(e));
    expect(controller.observeProgress(obs(0))).toBeNull();
    expect(controller.tickProgress(0)).toBeNull();
    expect(mapped(events)).toEqual([]);
    await controller.parse(new Uint8Array(1_000));
    controller.observeProgress(obs(0));
    controller.clearProgress();
    expect(mapped(events)).toHaveLength(1);
    controller.dispose();
  });
});

describe('progressStaleAfterMs: the opt-in internal tick', () => {
  it('creates no timer at all when the option is absent or null', async () => {
    for (const extra of [{}, { progressStaleAfterMs: null }] as Partial<PreviewControllerOptions>[]) {
      const { controller } = await make(extra);
      const base = vi.getTimerCount();
      controller.observeProgress(obs(0));
      controller.observeProgress(obs(1));
      expect(vi.getTimerCount()).toBe(base);
      expect(base).toBe(0);
      controller.dispose();
    }
  });

  it('starts ONE interval on the first observation, ticks it, and stops once the position is stale', async () => {
    let now = 1000;
    const { controller, events } = await make({ progressStaleAfterMs: 4000, progressClock: () => now });
    expect(vi.getTimerCount()).toBe(0);
    controller.observeProgress(obs(1000));
    expect(vi.getTimerCount()).toBe(1);
    controller.observeProgress(obs(1000)); // a second observation does not add a second interval
    expect(vi.getTimerCount()).toBe(1);
    expect(mapped(events)).toHaveLength(2);

    // Period is staleAfterMs / 4 = 1000 ms. Stale means now - timestamp > 4000: now = 6000.
    const seen: boolean[] = [];
    for (let i = 0; i < 5; i++) {
      now += 1000;
      vi.advanceTimersByTime(1000);
      seen.push(mapped(events).at(-1)!.stale);
    }
    expect(seen).toEqual([false, false, false, false, true]);
    expect(mapped(events)).toHaveLength(7); // 2 observations + 5 ticks
    expect(vi.getTimerCount()).toBe(0); // stale: the tick has nothing left to do

    // The next observation restarts it.
    controller.observeProgress(obs(6000));
    expect(vi.getTimerCount()).toBe(1);
    controller.dispose();
  });

  it.each([
    ['120 ms', 120, 250],
    ['4 s', 4000, 1000],
    ['2 s', 2000, 500],
    ['an hour', 3_600_000, 1000]
  ])('ticks every clamp(staleAfterMs / 4, 250, 1000) ms (%s)', async (_label, staleAfterMs, periodMs) => {
    const { controller, events } = await make({ progressStaleAfterMs: staleAfterMs, progressClock: () => 0 });
    controller.observeProgress(obs(0));
    const before = mapped(events).length;
    vi.advanceTimersByTime(periodMs - 1);
    expect(mapped(events)).toHaveLength(before);
    vi.advanceTimersByTime(1);
    expect(mapped(events)).toHaveLength(before + 1);
    controller.dispose();
  });

  it('passes staleAfterMs to the mapper (and the default stays 10 s without it)', async () => {
    const on = await make({ progressStaleAfterMs: 2000, progressClock: () => 0 });
    on.controller.observeProgress(obs(0));
    expect(on.controller.tickProgress(2001)?.stale).toBe(true);
    expect(on.controller.tickProgress(2000)?.stale).toBe(false);
    on.controller.dispose();
    const off = await make();
    off.controller.observeProgress(obs(0));
    expect(off.controller.tickProgress(9999)?.stale).toBe(false);
    expect(off.controller.tickProgress(10_001)?.stale).toBe(true);
    off.controller.dispose();
  });

  it('is cleared by clearProgress, by a new parse() and by dispose()', async () => {
    const opts = { progressStaleAfterMs: 4000, progressClock: () => 0 };
    const a = await make(opts);
    a.controller.observeProgress(obs(0));
    expect(vi.getTimerCount()).toBe(1);
    a.controller.clearProgress();
    expect(vi.getTimerCount()).toBe(0);

    a.controller.observeProgress(obs(0));
    expect(vi.getTimerCount()).toBe(1);
    await a.controller.parse(new Uint8Array(1_000));
    expect(vi.getTimerCount()).toBe(0);

    a.controller.observeProgress(obs(0));
    expect(vi.getTimerCount()).toBe(1);
    a.controller.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads Date.now when no progressClock is given', async () => {
    const { controller } = await make({ progressStaleAfterMs: 4000 });
    controller.observeProgress(obs(Date.now()));
    expect(vi.getTimerCount()).toBe(1);
    expect(controller.getState().disclosures).toEqual([]);
    controller.dispose();
  });

  it('starts no timer for an observation made after dispose()', async () => {
    const { controller } = await make({ progressStaleAfterMs: 4000, progressClock: () => 0 });
    controller.dispose();
    controller.observeProgress(obs(0));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a listener that disposes during observeProgress leaves no timer behind and nothing throws later', async () => {
    const { controller } = await make({ progressStaleAfterMs: 1000, progressClock: () => 0 });
    controller.onEvent((e) => {
      if (e.type === 'mapped-progress') controller.dispose();
    });
    const returned = controller.observeProgress(obs(0));
    expect(returned).not.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    expect(() => vi.advanceTimersByTime(10_000)).not.toThrow();
  });

  it('(P-g) a listener that calls clearProgress() during observeProgress leaves no timer and no later events', async () => {
    const { controller, events } = await make({ progressStaleAfterMs: 1000, progressClock: () => 0 });
    controller.onEvent((e) => {
      if (e.type === 'mapped-progress') controller.clearProgress();
    });
    controller.observeProgress(obs(0));
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(600_000);
    expect(mapped(events)).toHaveLength(1); // the observation only; no tick ever fires
    controller.dispose();
  });

  it('(P-h) a listener that observes again inside the stale tick event keeps the tick alive until it is truly stale', async () => {
    let now = 1000;
    const { controller, events } = await make({ progressStaleAfterMs: 4000, progressClock: () => now });
    controller.observeProgress(obs(1000));
    let reentered = false;
    controller.onEvent((e) => {
      if (e.type === 'mapped-progress' && e.progress.stale && !reentered) {
        reentered = true;
        controller.observeProgress(obs(now)); // a fresh stamp: not stale any more
      }
    });
    for (let i = 0; i < 5; i++) {
      now += 1000; // now = 6000 on the fifth step: the first stale tick
      vi.advanceTimersByTime(1000);
    }
    expect(reentered).toBe(true);
    expect(mapped(events).at(-1)!.stale).toBe(false); // the re-observation is fresh...
    expect(vi.getTimerCount()).toBe(1); // ...so the tick must still be running
    for (let i = 0; i < 5; i++) {
      now += 1000;
      vi.advanceTimersByTime(1000);
    }
    expect(mapped(events).at(-1)!.stale).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    controller.dispose();
  });

  it('a parse that fails still stops a live tick', async () => {
    const { controller } = await make({ progressStaleAfterMs: 1000, progressClock: () => 0 });
    controller.observeProgress(obs(0));
    expect(vi.getTimerCount()).toBe(1);
    await controller.parse(null as never).catch(() => undefined);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10_000);
    expect(vi.getTimerCount()).toBe(0);
    controller.dispose();
  });

  it('a parse that is cancelled still stops a live tick (no swap happens on that path)', async () => {
    const { controller } = await make({ progressStaleAfterMs: 1000, progressClock: () => 0 });
    controller.observeProgress(obs(0));
    expect(vi.getTimerCount()).toBe(1);
    const p = controller.parse(new Uint8Array(2_000));
    controller.cancel();
    await p.catch(() => undefined);
    expect(vi.getTimerCount()).toBe(0);
    controller.dispose();
  });

  it('a parse superseded by a newer one still stops a live tick', async () => {
    const { controller } = await make({ progressStaleAfterMs: 1000, progressClock: () => 0 });
    controller.observeProgress(obs(0));
    const first = controller.parse(new Uint8Array(2_000));
    const second = controller.parse(null as never); // supersedes `first`, then fails: no swap anywhere
    controller.observeProgress(obs(0)); // a tick on the old mapper while both are pending
    await Promise.all([first.catch(() => undefined), second.catch(() => undefined)]);
    expect(vi.getTimerCount()).toBe(0);
    controller.dispose();
  });

  it('does not tick into a parse that replaced the mapper (no stray events after clearProgress)', async () => {
    const { controller, events } = await make({ progressStaleAfterMs: 1000, progressClock: () => 0 });
    controller.observeProgress(obs(0));
    controller.clearProgress();
    const before = mapped(events).length;
    vi.advanceTimersByTime(10_000);
    expect(mapped(events)).toHaveLength(before);
    controller.dispose();
  });

  it('(a) stops when a later observation has no usable timestamp: no endless ticking', async () => {
    const { controller, events } = await make({ progressStaleAfterMs: 1000, progressClock: () => 0 });
    controller.observeProgress(obs(0));
    expect(vi.getTimerCount()).toBe(1);
    controller.observeProgress({ v: 1, state: 'printing', position: { byte: 20 } } as never);
    expect(vi.getTimerCount()).toBe(0);
    const before = mapped(events).length;
    vi.advanceTimersByTime(600_000);
    expect(mapped(events)).toHaveLength(before);
    controller.observeProgress(obs(0));
    expect(vi.getTimerCount()).toBe(1); // a valid observation restarts it
    controller.dispose();
  });

  it('(a) a NaN timestamp stops the tick the same way', async () => {
    const { controller } = await make({ progressStaleAfterMs: 1000, progressClock: () => 0 });
    controller.observeProgress(obs(0));
    controller.observeProgress(obs(Number.NaN));
    expect(vi.getTimerCount()).toBe(0);
    controller.dispose();
  });

  it('(b) an observation during a re-parse does not leave a tick on the fresh mapper', async () => {
    const { controller, events } = await make({ progressStaleAfterMs: 1000, progressClock: () => 0 });
    const reparse = controller.parse(new Uint8Array(2_000));
    controller.observeProgress(obs(0)); // lands on the OLD mapper and starts a tick
    expect(vi.getTimerCount()).toBe(1);
    await reparse; // swaps in a fresh mapper (no timestamp: it can never go stale)
    const before = mapped(events).length;
    vi.advanceTimersByTime(600_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(mapped(events)).toHaveLength(before);
    controller.dispose();
  });

  it('(d) the first observation on the fresh mapper, made before the old timer fires, gets its own tick', async () => {
    let now = 0;
    const { controller, events } = await make({ progressStaleAfterMs: 1000, progressClock: () => now });
    const reparse = controller.parse(new Uint8Array(2_000));
    controller.observeProgress(obs(0)); // OLD mapper: starts a tick owned by it
    expect(vi.getTimerCount()).toBe(1);
    await reparse; // the swap stops the old tick
    expect(vi.getTimerCount()).toBe(0);
    controller.observeProgress(obs(0)); // first observation on the NEW mapper, before any old timer could fire
    expect(vi.getTimerCount()).toBe(1);
    now = 60_000;
    vi.advanceTimersByTime(60_000); // the stream ends here: only the tick can mark it stale
    expect(mapped(events).at(-1)?.stale).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    controller.dispose();
  });
});

describe('progressClock mismatch', () => {
  const disclosureCodes = (c: { getState(): { disclosures: readonly { code: string }[] } }) =>
    c.getState().disclosures.map((d) => d.code);

  it('a wall clock against performance.now() stamps (clock far AHEAD): no tick, a disclosure', async () => {
    const { controller, events } = await make({
      progressStaleAfterMs: 4000,
      progressClock: () => 5_000_000_000
    });
    controller.observeProgress(obs(1000));
    expect(vi.getTimerCount()).toBe(0);
    expect(controller.getState().disclosures).toEqual([
      { code: 'progress-clock-mismatch', params: { skewMs: 4_999_999_000 } }
    ]);
    expect(controller.getState().disclosure).toBe(
      'Progress timestamps are not on the progressClock time base (clock minus timestamp: 4999999000 ms); ' +
        'the automatic stale tick is off.'
    );
    expect(mapped(events)).toHaveLength(1); // the observation itself still maps
    controller.dispose();
  });

  it('a clock far BEHIND the stamps: no tick, a disclosure with the negative skew', async () => {
    const { controller } = await make({ progressStaleAfterMs: 4000, progressClock: () => 0 });
    controller.observeProgress(obs(10_000));
    expect(vi.getTimerCount()).toBe(0);
    expect(controller.getState().disclosures).toEqual([
      { code: 'progress-clock-mismatch', params: { skewMs: -10_000 } }
    ]);
    controller.dispose();
  });

  it.each([
    ['5 s behind (the limit)', -5000, true],
    ['5.001 s behind', -5001, false],
    ['exactly one day ahead (the limit)', 86_400_000, true],
    ['one day and 1 ms ahead', 86_400_001, false],
    ['in step', 0, true]
  ])('boundary: clock %s', async (_label, skew, ticks) => {
    const { controller } = await make({ progressStaleAfterMs: 4000, progressClock: () => 100_000_000 + skew });
    controller.observeProgress(obs(100_000_000));
    expect(vi.getTimerCount()).toBe(ticks ? 1 : 0);
    expect(disclosureCodes(controller)).toEqual(ticks ? [] : ['progress-clock-mismatch']);
    controller.dispose();
  });

  it('a non-finite timestamp counts as a mismatch with skew "unknown"', async () => {
    const { controller } = await make({ progressStaleAfterMs: 4000, progressClock: () => 5 });
    controller.observeProgress(obs(Number.NaN));
    expect(vi.getTimerCount()).toBe(0);
    expect(controller.getState().disclosures).toEqual([
      { code: 'progress-clock-mismatch', params: { skewMs: 'unknown' } }
    ]);
    controller.dispose();
  });

  it('is recorded once, not per observation, and with no option the clock is never read', async () => {
    const clock = vi.fn(() => 5_000_000_000);
    const { controller } = await make({ progressStaleAfterMs: 4000, progressClock: clock });
    controller.observeProgress(obs(1000));
    controller.observeProgress(obs(1001));
    controller.observeProgress(obs(1002));
    expect(disclosureCodes(controller)).toEqual(['progress-clock-mismatch']);
    controller.dispose();
    const spy = vi.fn(() => 0);
    const off = await make({ progressClock: spy });
    off.controller.observeProgress(obs(0));
    expect(spy).not.toHaveBeenCalled();
    off.controller.dispose();
  });

  it('is dropped by clearProgress and by a new parse, and by a later observation that is on the clock', async () => {
    let clockValue = 5_000_000_000;
    const { controller } = await make({ progressStaleAfterMs: 4000, progressClock: () => clockValue });
    controller.observeProgress(obs(1000));
    expect(disclosureCodes(controller)).toEqual(['progress-clock-mismatch']);
    controller.clearProgress();
    expect(controller.getState().disclosures).toEqual([]);
    expect(controller.getState().disclosure).toBe('');

    controller.observeProgress(obs(1000));
    await controller.parse(new Uint8Array(1_000));
    expect(controller.getState().disclosures).toEqual([]);

    controller.observeProgress(obs(1000));
    expect(disclosureCodes(controller)).toEqual(['progress-clock-mismatch']);
    clockValue = 1000; // the host fixes its clock: the next observation starts the tick and drops the notice
    controller.observeProgress(obs(1000));
    expect(controller.getState().disclosures).toEqual([]);
    expect(controller.getState().disclosure).toBe('');
    expect(vi.getTimerCount()).toBe(1);
    controller.dispose();
  });

  it('survives a rebuild: the build-complete disclosures keep the clock notice next to their own', async () => {
    const { controller } = await make({ progressStaleAfterMs: 4000, progressClock: () => 5_000_000_000 }, true);
    controller.observeProgress(obs(1000));
    emitSuiteBuild(controller.raw.renderer(), 3, 120);
    expect(controller.getState().disclosures.map((d) => d.code)).toEqual(['decimated', 'progress-clock-mismatch']);
    expect(controller.getState().disclosure).toBe(
      'Showing every 3rd drawn segment (layer boundaries kept); travel hidden. 120 segments drawn. ' +
        'Progress timestamps are not on the progressClock time base (clock minus timestamp: 4999999000 ms); ' +
        'the automatic stale tick is off.'
    );
    controller.dispose();
  });
});

describe('option validation', () => {
  const make1 = (o: Partial<PreviewControllerOptions>) => () => createPreviewController(o);
  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, '5', {}])('progressStaleAfterMs %j throws RangeError', (v) => {
    expect(make1({ progressStaleAfterMs: v as never })).toThrow(RangeError);
  });
  it('accepts 0, a positive number, null and undefined for progressStaleAfterMs', () => {
    for (const v of [0, 1, 4000, null, undefined]) {
      expect(make1({ progressStaleAfterMs: v })).not.toThrow();
    }
  });
  it.each([5, 'now', {}])('progressClock %j throws RangeError', (v) => {
    expect(make1({ progressClock: v as never })).toThrow(RangeError);
  });
  it('accepts a function, null and undefined for progressClock', () => {
    for (const v of [() => 0, null, undefined]) {
      expect(make1({ progressClock: v })).not.toThrow();
    }
  });
});
