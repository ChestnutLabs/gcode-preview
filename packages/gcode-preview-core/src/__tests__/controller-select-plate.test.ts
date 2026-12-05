// @vitest-environment happy-dom
/**
 * #613 `controls.selectPlate(n)`: re-parse the retained source with the last parse options and `plate: n`,
 * through the same last-wins path as `parse()`. A File is retained for free; bytes only with
 * `retainSource: 'copy'` (the worker detaches the caller's buffer); otherwise E_NO_RETAINED_SOURCE.
 */
import { describe, expect, it } from 'vitest';
import type { WireParseOptions } from '@chestnutlabs/gcode-parser';
import { createPreviewController, type PreviewEvent } from '../index';
import { SuiteStubWorker, makeSuiteStubGL, makeTestIR } from '../testing';

interface Posted {
  input: unknown;
  opts: Record<string, unknown> | undefined;
  /** The byte length the worker was handed (before the transfer detached it). */
  bytes: number;
}

/** A worker that records each parse, detaches transferred bytes like a real Worker, and reports 3 plates. */
class PlateWorker extends SuiteStubWorker {
  static posted: Posted[] = [];
  override postMessage(msg: { type: string; id: number; input?: unknown; opts?: Record<string, unknown> }): void {
    if (msg.type === 'parse') {
      const input = msg.input;
      PlateWorker.posted.push({
        input,
        opts: msg.opts,
        bytes: input instanceof Uint8Array ? input.byteLength : input instanceof Blob ? input.size : -1
      });
      const plate = typeof msg.opts?.plate === 'number' ? msg.opts.plate : 0;
      queueMicrotask(() => {
        this.onmessage?.({
          data: {
            v: 1,
            type: 'done',
            id: msg.id,
            ir: makeTestIR(),
            stats: { bytes: 1_000, wallMs: 1 },
            metadata: {
              plates: {
                list: [
                  { index: 0, name: 'plate_1' },
                  { index: 1, name: 'plate_2' },
                  { index: 2, name: 'plate_3' }
                ],
                parsed: plate
              }
            }
          }
        });
      });
      if (input instanceof Uint8Array) structuredClone(input.buffer, { transfer: [input.buffer] });
      return;
    }
    super.postMessage(msg);
  }
}

function make(retainSource?: 'copy') {
  PlateWorker.posted = [];
  const canvas = document.createElement('canvas');
  const controller = createPreviewController({
    createWorker: () => new PlateWorker(),
    ...(retainSource === undefined ? {} : { retainSource }),
    renderer: { quality: 'lines', createRenderer: () => makeSuiteStubGL(canvas), scheduleFrame: (cb) => cb() }
  });
  controller.bindCanvas(canvas);
  return controller;
}

const file = (): File => new File([new Uint8Array(64)], 'x.gcode.3mf');
const plateOf = (i: number): unknown => PlateWorker.posted[i]?.opts?.plate;

describe('controls.selectPlate (#613)', () => {
  it('re-parses a retained File with plate n, without sending new bytes', async () => {
    const c = make();
    const f = file();
    expect((await c.parse(f)).ok).toBe(true);
    expect(c.getState().plates).toMatchObject({ parsed: 0 });
    const out = await c.controls.selectPlate(2);
    expect(out.ok).toBe(true);
    expect(PlateWorker.posted).toHaveLength(2);
    expect(PlateWorker.posted[1]?.input).toBe(f);
    expect(plateOf(1)).toBe(2);
    expect(c.getState().plates?.parsed).toBe(2);
    expect(c.getState().plates?.list.map((p) => p.name)).toEqual(['plate_1', 'plate_2', 'plate_3']);
    c.dispose();
  });

  it('keeps the last parse options and swaps only the plate, each time', async () => {
    const c = make();
    const opts = { plate: 0, marker: 7 } as unknown as WireParseOptions;
    await c.parse(file(), opts);
    await c.controls.selectPlate(2);
    expect(PlateWorker.posted[1]?.opts).toEqual({ plate: 2, marker: 7 });
    await c.controls.selectPlate(1);
    expect(PlateWorker.posted[2]?.opts).toEqual({ plate: 1, marker: 7 });
    c.dispose();
  });

  it('a byte source with no opt-in resolves E_NO_RETAINED_SOURCE and starts no parse', async () => {
    const c = make();
    const events: string[] = [];
    c.onEvent((e: PreviewEvent) => events.push(e.type));
    await c.parse(new Uint8Array(100));
    const before = c.getState();
    events.length = 0;
    const out = await c.controls.selectPlate(1);
    expect(out).toMatchObject({ ok: false, error: { code: 'E_NO_RETAINED_SOURCE' } });
    expect(PlateWorker.posted).toHaveLength(1);
    expect(events).toEqual([]);
    expect(c.getState()).toBe(before);
    c.dispose();
  });

  it('selectPlate before any parse resolves E_NO_RETAINED_SOURCE', async () => {
    const c = make();
    expect(await c.controls.selectPlate(0)).toMatchObject({ ok: false, error: { code: 'E_NO_RETAINED_SOURCE' } });
    expect(PlateWorker.posted).toHaveLength(0);
    c.dispose();
  });

  it("retainSource: 'copy' keeps a private copy of bytes and hands the worker a fresh one each time", async () => {
    const c = make('copy');
    const bytes = new Uint8Array(100).fill(7);
    await c.parse(bytes);
    expect(bytes.byteLength).toBe(0); // the worker took the caller's buffer
    expect((await c.controls.selectPlate(1)).ok).toBe(true);
    expect((await c.controls.selectPlate(2)).ok).toBe(true); // the retained copy survived the first transfer
    const [first, second, third] = PlateWorker.posted;
    expect(second?.bytes).toBe(100);
    expect(third?.bytes).toBe(100);
    expect(Object.is(second?.input, first?.input)).toBe(false);
    expect(Object.is(third?.input, second?.input)).toBe(false);
    expect(plateOf(2)).toBe(2);
    c.dispose();
  });

  it("retainSource: 'copy' copies an ArrayBuffer source too, and only the viewed bytes of a subarray", async () => {
    const c = make('copy');
    await c.parse(new ArrayBuffer(50));
    expect((await c.controls.selectPlate(1)).ok).toBe(true);
    expect(PlateWorker.posted[1]?.bytes).toBe(50);
    const big = new Uint8Array(200);
    await c.parse(big.subarray(10, 40));
    expect((await c.controls.selectPlate(1)).ok).toBe(true);
    expect(PlateWorker.posted[3]?.bytes).toBe(30);
    c.dispose();
  });

  it("retainSource: 'copy' re-parsing an already-used buffer resolves E_POST_FAILED instead of throwing, and keeps nothing", async () => {
    const c = make('copy');
    const bytes = new Uint8Array(40);
    await c.parse(bytes);
    expect(await c.parse(bytes)).toMatchObject({ ok: false, error: { code: 'E_POST_FAILED' } });
    expect(await c.controls.selectPlate(0)).toMatchObject({ ok: false, error: { code: 'E_NO_RETAINED_SOURCE' } });
    const buf = new ArrayBuffer(40);
    await c.parse(buf);
    expect(buf.byteLength).toBe(0); // the first parse's transfer detached it
    // The reused ArrayBuffer is the same post failure as a reused Uint8Array.
    expect(await c.parse(buf)).toMatchObject({ ok: false, error: { code: 'E_POST_FAILED' } });
    expect(await c.controls.selectPlate(0)).toMatchObject({ ok: false, error: { code: 'E_NO_RETAINED_SOURCE' } });
    c.dispose();
  });

  it('a plain Blob (not a File) is retained for free and re-parsed with plate n, as is, without a copy', async () => {
    const c = make();
    const blob = new Blob([new Uint8Array(64)]);
    expect(blob instanceof File).toBe(false);
    expect((await c.parse(blob)).ok).toBe(true);
    expect(PlateWorker.posted[0]?.bytes).toBe(64);
    expect((await c.controls.selectPlate(2)).ok).toBe(true);
    expect(PlateWorker.posted).toHaveLength(2);
    expect(PlateWorker.posted[1]?.input).toBe(blob);
    expect(plateOf(1)).toBe(2);
    c.dispose();
  });

  it('a Blob reports its size in parse-started', async () => {
    const c = make();
    const started: number[] = [];
    c.onEvent((e: PreviewEvent) => {
      if (e.type === 'parse-started') started.push(e.bytes);
    });
    await c.parse(new Blob([new Uint8Array(321)]));
    expect(started).toEqual([321]);
    c.dispose();
  });

  it('the latest parse decides what is retained: bytes after a File drop the File', async () => {
    const c = make();
    await c.parse(file());
    await c.parse(new Uint8Array(10));
    expect(await c.controls.selectPlate(1)).toMatchObject({ ok: false, error: { code: 'E_NO_RETAINED_SOURCE' } });
    await c.parse(file());
    expect((await c.controls.selectPlate(1)).ok).toBe(true);
    c.dispose();
  });

  it('is last-wins with parse(): a newer selectPlate supersedes an older one', async () => {
    const c = make();
    await c.parse(file());
    const a = c.controls.selectPlate(1);
    const b = c.controls.selectPlate(2);
    expect(await a).toEqual({ ok: false, cancelled: true });
    expect((await b).ok).toBe(true);
    expect(c.getState().plates?.parsed).toBe(2);
    expect(c.getState().parsing).toBe(false);
    c.dispose();
  });

  it('plates is null for a file without plates', async () => {
    const canvas = document.createElement('canvas');
    const c = createPreviewController({
      createWorker: () => new SuiteStubWorker(),
      renderer: { quality: 'lines', createRenderer: () => makeSuiteStubGL(canvas), scheduleFrame: (cb) => cb() }
    });
    expect(c.getState().plates).toBeNull();
    await c.parse(new Uint8Array(10));
    expect(c.getState().plates).toBeNull();
    c.dispose();
  });

  it('plates goes back to null when the next file has none, not the old file plates', async () => {
    const canvas = document.createElement('canvas');
    let withPlates = true;
    class W extends PlateWorker {
      override postMessage(msg: { type: string; id: number; input?: unknown; opts?: Record<string, unknown> }): void {
        if (msg.type === 'parse' && !withPlates) {
          queueMicrotask(() => {
            this.onmessage?.({
              data: { v: 1, type: 'done', id: msg.id, ir: makeTestIR(), stats: { bytes: 1_000, wallMs: 1 } }
            });
          });
          return;
        }
        super.postMessage(msg);
      }
    }
    const c = createPreviewController({
      createWorker: () => new W(),
      renderer: { quality: 'lines', createRenderer: () => makeSuiteStubGL(canvas), scheduleFrame: (cb) => cb() }
    });
    c.bindCanvas(canvas);
    await c.parse(file());
    expect(c.getState().plates?.list).toHaveLength(3);
    withPlates = false;
    await c.parse(file());
    expect(c.getState().plates).toBeNull();
    c.dispose();
  });

  it('throws RangeError at once for anything but a whole number >= 0', () => {
    const c = make();
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, null, undefined, '1']) {
      expect(() => void c.controls.selectPlate(bad as unknown as number)).toThrow(RangeError);
    }
    expect(PlateWorker.posted).toHaveLength(0);
    c.dispose();
  });

  it('resolves E_DISPOSED after dispose', async () => {
    const c = make();
    await c.parse(file());
    c.dispose();
    expect(await c.controls.selectPlate(1)).toMatchObject({ ok: false, error: { code: 'E_DISPOSED' } });
    expect(PlateWorker.posted).toHaveLength(1);
  });
});
