// @vitest-environment happy-dom
/**
 * AnyBridge ask 1 (v0.26.0): switching the source (or the plate) while a parse runs. The consumer must not need
 * its own queue: the last call wins, every older call reports cancelled, the worker is never asked for a second
 * parse while one is active (no E_BUSY), and nothing throws.
 */
import { describe, expect, it } from 'vitest';
import { createPreviewController, type ParseOutcome, type PreviewEvent } from '../index';
import { makeSuiteStubGL, makeTestIR } from '../testing';

interface Held {
  id: number;
  plate: number | undefined;
}

/** A worker whose parses stay open until `finish()`; a cancel is acknowledged on `ackCancel` (or at once). */
class HoldWorker {
  static posted: Held[] = [];
  static open: Held[] = [];
  static ackCancelAtOnce = true;
  static doneBeatsCancel = false;
  static live: HoldWorker | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;
  constructor() {
    HoldWorker.live = this;
  }
  postMessage(msg: { type: string; id: number; opts?: { plate?: number } }): void {
    if (msg.type === 'parse') {
      const h = { id: msg.id, plate: msg.opts?.plate };
      HoldWorker.posted.push(h);
      HoldWorker.open.push(h);
    } else if (msg.type === 'cancel' && HoldWorker.ackCancelAtOnce) {
      queueMicrotask(() => {
        if (HoldWorker.doneBeatsCancel) HoldWorker.finish(msg.id);
        else HoldWorker.reply(msg.id, { type: 'cancelled' });
      });
    }
  }
  terminate(): void {}
  static reply(id: number, body: Record<string, unknown>): void {
    HoldWorker.open = HoldWorker.open.filter((h) => h.id !== id);
    HoldWorker.live?.onmessage?.({ data: { v: 1, id, ...body } });
  }
  static finish(id: number): void {
    HoldWorker.reply(id, { type: 'done', ir: makeTestIR(), stats: { bytes: 1_000, wallMs: 1 } });
  }
}

function make() {
  HoldWorker.posted = [];
  HoldWorker.open = [];
  HoldWorker.ackCancelAtOnce = true;
  HoldWorker.doneBeatsCancel = false;
  const canvas = document.createElement('canvas');
  const c = createPreviewController({
    createWorker: () => new HoldWorker(),
    retainSource: 'copy',
    renderer: { quality: 'lines', createRenderer: () => makeSuiteStubGL(canvas), scheduleFrame: (cb) => cb() }
  });
  c.bindCanvas(canvas);
  const events: string[] = [];
  c.onEvent((e: PreviewEvent) => events.push(e.type));
  return { c, events };
}
const tick = async (n = 5): Promise<void> => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};
const summary = (o: ParseOutcome): string =>
  o.ok ? 'ok' : 'cancelled' in o && o.cancelled ? 'cancelled' : `error ${o.error.code}`;

describe('switching the source or plate during a parse (AnyBridge ask 1)', () => {
  for (const variant of ['cancel acknowledged', 'done beats the cancel'] as const) {
    describe(variant, () => {
      it('three parse() calls in separate ticks: only the last parses; older ones cancelled; no E_BUSY', async () => {
        const { c } = make();
        HoldWorker.doneBeatsCancel = variant === 'done beats the cancel';
        const a = c.parse(new Uint8Array(10), { plate: 0 });
        await tick();
        const b = c.parse(new Uint8Array(10), { plate: 1 });
        await tick();
        const d = c.parse(new Uint8Array(10), { plate: 2 });
        await tick();
        // the last parse is the only one still open
        expect(HoldWorker.open.map((h) => h.plate)).toEqual([2]);
        HoldWorker.finish(HoldWorker.open[0]!.id);
        expect((await Promise.all([a, b, d])).map(summary)).toEqual(['cancelled', 'cancelled', 'ok']);
        expect(c.getState().parsing).toBe(false);
        expect(c.getState().error).toBeNull();
        c.dispose();
      });

      it('parse() then selectPlate() x3 mid-parse: the last plate wins', async () => {
        const { c } = make();
        HoldWorker.doneBeatsCancel = variant === 'done beats the cancel';
        const first = c.parse(new Uint8Array(10), { plate: 0 });
        await tick();
        const p1 = c.controls.selectPlate(1);
        const p2 = c.controls.selectPlate(2);
        await tick();
        const p3 = c.controls.selectPlate(3);
        await tick();
        expect(HoldWorker.open.map((h) => h.plate)).toEqual([3]);
        HoldWorker.finish(HoldWorker.open[0]!.id);
        expect((await Promise.all([first, p1, p2, p3])).map(summary)).toEqual([
          'cancelled',
          'cancelled',
          'cancelled',
          'ok'
        ]);
        // plate 1 was superseded before it began; plate 2 began after the tick and was cancelled by plate 3
        expect(HoldWorker.posted.map((h) => h.plate)).toEqual([0, 2, 3]);
        c.dispose();
      });

      it('a parse-cancelled / parse-complete listener that switches again never double-parses', async () => {
        const { c } = make();
        HoldWorker.doneBeatsCancel = variant === 'done beats the cancel';
        const outcomes: Promise<ParseOutcome>[] = [];
        let n = 0;
        c.onEvent((e: PreviewEvent) => {
          if (e.type === 'parse-cancelled' && n++ === 0) outcomes.push(c.parse(new Uint8Array(10), { plate: 9 }));
        });
        const a = c.parse(new Uint8Array(10), { plate: 0 });
        await tick();
        const b = c.parse(new Uint8Array(10), { plate: 1 });
        await tick(20);
        while (HoldWorker.open.length > 0) {
          expect(HoldWorker.open).toHaveLength(1);
          HoldWorker.finish(HoldWorker.open[0]!.id);
          await tick(20);
        }
        const all = (await Promise.all([a, b, ...outcomes])).map(summary);
        expect(all.filter((s) => s.startsWith('error'))).toEqual([]);
        expect(all[all.length - 1]).toBe('ok');
        c.dispose();
      });
    });
  }

  it('the old parse failing after the cancel is reported cancelled, not as an error (no parse-error event)', async () => {
    const { c, events } = make();
    HoldWorker.ackCancelAtOnce = false;
    const a = c.parse(new Uint8Array(10), { plate: 0 });
    await tick();
    const b = c.parse(new Uint8Array(10), { plate: 1 });
    await tick();
    HoldWorker.reply(HoldWorker.open[0]!.id, { type: 'error', error: { code: 'E_PARSE_FAILED', message: 'boom' } });
    await tick(20);
    HoldWorker.finish(HoldWorker.open[0]!.id);
    expect((await Promise.all([a, b])).map(summary)).toEqual(['cancelled', 'ok']);
    expect(events.filter((t) => t === 'parse-error')).toEqual([]);
    expect(c.getState().error).toBeNull();
    c.dispose();
  });

  it('a cancel that is never acknowledged: the newest still parses once the backstop settles the old one, no E_BUSY', async () => {
    const { c } = make();
    HoldWorker.ackCancelAtOnce = false;
    const a = c.parse(new Uint8Array(10), { plate: 0 });
    await tick();
    const b = c.parse(new Uint8Array(10), { plate: 1 });
    const d = c.parse(new Uint8Array(10), { plate: 2 });
    await tick();
    // the old parse is still the only one open; the newer calls wait for it
    expect(HoldWorker.open.map((h) => h.plate)).toEqual([0]);
    HoldWorker.reply(HoldWorker.open[0]!.id, { type: 'cancelled' });
    await tick(20);
    expect(HoldWorker.open.map((h) => h.plate)).toEqual([2]);
    HoldWorker.finish(HoldWorker.open[0]!.id);
    expect((await Promise.all([a, b, d])).map(summary)).toEqual(['cancelled', 'cancelled', 'ok']);
    c.dispose();
  });
});
