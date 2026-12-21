// @vitest-environment node
/**
 * In-thread batteries-included parsing (#612a): one shared composition behind both the Web Worker entry
 * and `@chestnutlabs/gcode-parser/in-thread`. Runs in the plain Node environment (no Worker, no DOM) —
 * the sidecar / Node-host case (#612d).
 */
import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDialectRunner,
  cura,
  grblLaser,
  grblMill,
  ideaMaker,
  klipper,
  linuxCnc,
  marlin,
  orcaBambu,
  prusaSlicer,
  repRap,
  simplify3d
} from '@chestnutlabs/gcode-dialects';
import { openGcode3mf, sniffGcode3mf } from '@chestnutlabs/gcode-containers';
import { openBgcodeContainer, sniffBgcode } from '@chestnutlabs/gcode-bgcode';
import { createBatteriesHandlerOptions } from '../batteries';
import { createInThreadWorker, parseInThread, type AbortSignalLike, type ParseInThreadOptions } from '../in-thread';
import { createWorkerHandler, type WorkerHandlerOptions } from '../worker-core';
import { CancelledError, GcodeParseSession, ParseSessionError } from '../session';
import { PROTOCOL_VERSION, type WireParseOptions, type WorkerRequest, type WorkerResponse } from '../protocol';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../test-data/fixtures');
const load = (rel: string): Uint8Array => new Uint8Array(fs.readFileSync(path.join(root, rel)));

const CORPUS: { name: string; file: string; opts?: WireParseOptions }[] = [
  { name: '.gcode.3mf plate 0', file: 'containers/mini-project.gcode.3mf' },
  { name: '.gcode.3mf plate 1', file: 'containers/mini-project.gcode.3mf', opts: { plate: 1 } },
  { name: '.gcode.3mf per-plate thumbnails', file: 'containers/mini-thumbs.gcode.3mf' },
  { name: '.bgcode', file: 'bgcode/prim-cube.bgcode' },
  { name: 'prusa', file: 'dialects/prusa-style-sample.gcode' },
  { name: 'orca', file: 'dialects/orca-bambu-style-sample.gcode' },
  { name: 'cura', file: 'dialects/cura-style-sample.gcode' },
  { name: 'klipper', file: 'dialects/klipper-prusa-sample.gcode' },
  { name: 'multitool', file: 'dialects/multitool-ams-sample.gcode' },
  { name: 'cnc', file: 'cnc/router-inch-g20.gcode' }
];

/** Stable digest of a whole result: every typed array by content, everything else as JSON. */
function digest(value: unknown): string {
  const json = JSON.stringify(value, (_k, v: unknown) =>
    ArrayBuffer.isView(v)
      ? `#${createHash('sha256')
          .update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))
          .digest('hex')}`
      : v
  );
  return createHash('sha256').update(json).digest('hex');
}

/** The worker path: the handler driven directly, the terminal response returned. */
function viaHandler(
  opts: WorkerHandlerOptions,
  input: Uint8Array,
  wire: WireParseOptions = {}
): Promise<WorkerResponse> {
  return new Promise((resolve) => {
    const handle = createWorkerHandler((msg) => {
      if (msg.type !== 'progress' && msg.type !== 'partial') resolve(msg);
    }, opts);
    handle({ v: PROTOCOL_VERSION, type: 'parse', id: 1, input, opts: { partialPreview: false, ...wire } });
  });
}

/** worker.ts's composition as it stood before #612a, verbatim — the byte-identity reference. */
function preRefactorComposition(): WorkerHandlerOptions {
  return {
    dialects: createDialectRunner([
      prusaSlicer(),
      orcaBambu(),
      cura(),
      ideaMaker(),
      simplify3d(),
      klipper(),
      marlin(),
      repRap(),
      grblLaser(),
      grblMill(),
      linuxCnc()
    ]),
    containers: [
      { id: 'gcode-3mf', sniff: sniffGcode3mf, open: (bytes) => openGcode3mf(bytes) },
      { id: 'bgcode', sniff: (prefix) => sniffBgcode(prefix), open: (bytes) => openBgcodeContainer(bytes) }
    ]
  };
}

function bigGcode(lines: number): string {
  const out: string[] = ['G21', 'G90', 'M83'];
  for (let i = 0; i < lines; i++) out.push(`G1 X${(i % 200) + 0.5} Y${(i % 97) + 0.25} E0.01 F1800`);
  return out.join('\n');
}

const tick = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('environment', () => {
  it('runs with no Worker and no DOM globals (sidecar / Node host)', () => {
    expect(typeof (globalThis as { Worker?: unknown }).Worker).toBe('undefined');
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined');
  });
});

describe('batteries composition (#612a)', () => {
  it('is the full built-in set, in order — one list for the worker entry and in-thread', () => {
    const o = createBatteriesHandlerOptions();
    expect(o.dialects?.adapterIds).toEqual([
      'prusaslicer',
      'orca-bambu',
      'cura',
      'ideamaker',
      'simplify3d',
      'klipper',
      'marlin',
      'reprap',
      'grbl-laser',
      'grbl-mill',
      'linuxcnc'
    ]);
    expect(o.containers?.map((c) => c.id)).toEqual(['gcode-3mf', 'bgcode']);
  });

  it('wires each container to its own format', () => {
    const [threeMf, bgcode] = createBatteriesHandlerOptions().containers!;
    const zip = load('containers/mini-project.gcode.3mf');
    const bg = load('bgcode/prim-cube.bgcode');
    expect(threeMf.sniff(zip.subarray(0, 8))).toBe(true);
    expect(threeMf.sniff(bg.subarray(0, 8))).toBe(false);
    expect(bgcode.sniff(bg.subarray(0, 8))).toBe(true);
    expect(bgcode.sniff(zip.subarray(0, 8))).toBe(false);
  });

  it('returns fresh containers each call (no state shared between handlers)', () => {
    expect(createBatteriesHandlerOptions().containers).not.toBe(createBatteriesHandlerOptions().containers);
  });

  it.each(CORPUS)('worker path is byte-identical to the pre-#612a composition: $name', async ({ file, opts }) => {
    const before = await viaHandler(preRefactorComposition(), load(file), opts);
    const after = await viaHandler(createBatteriesHandlerOptions(), load(file), opts);
    expect(after.type).toBe('done');
    expect(digest(after)).toBe(digest(before));
  });
});

describe('parseInThread equals the worker path (#612a)', () => {
  it.each(CORPUS)('$name', async ({ file, opts }) => {
    const ref = await viaHandler(createBatteriesHandlerOptions(), load(file), opts);
    if (ref.type !== 'done') throw new Error(`reference failed: ${JSON.stringify(ref)}`);
    const got = await parseInThread(load(file), opts);
    expect(digest({ ir: got.ir, stats: got.stats, metadata: got.metadata })).toBe(
      digest({ ir: ref.ir, stats: ref.stats, metadata: ref.metadata })
    );
  });

  it('containers and dialects are live in-thread (literal checks)', async () => {
    const threeMf = await parseInThread(load('containers/mini-project.gcode.3mf'), { plate: 1 });
    expect(threeMf.metadata?.plates).toEqual({
      list: [
        { index: 0, name: 'Metadata/plate_1.gcode', number: 1 },
        { index: 1, name: 'Metadata/plate_2.gcode', number: 2 }
      ],
      parsed: 1
    });
    expect(threeMf.metadata?.machine?.confidence).toBe('known');
    const thumbs = await parseInThread(load('containers/mini-thumbs.gcode.3mf'));
    expect(thumbs.metadata?.thumbnails?.[0]?.mime).toBe('image/png');
    const bg = await parseInThread(load('bgcode/prim-cube.bgcode'));
    expect(bg.ir.header.complete).toBe(true);
    expect(bg.ir.segments.count).toBeGreaterThan(1000);
    expect((bg.metadata?.thumbnails?.length ?? 0) > 0).toBe(true);
    const prusa = await parseInThread(load('dialects/prusa-style-sample.gcode'));
    expect(prusa.metadata?.dialects?.map((d) => d.dialectId)).toContain('prusaslicer');
  });

  it('a missing plate rejects with the worker path code', async () => {
    const err = await parseInThread(load('containers/mini-project.gcode.3mf'), { plate: 5 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ParseSessionError);
    expect((err as ParseSessionError).code).toBe('E_CONTAINER_NO_PAYLOAD');
  });

  it('does not detach or empty the caller input (a real worker empties a transferred Uint8Array)', async () => {
    const bytes = load('bgcode/prim-cube.bgcode');
    const copy = bytes.slice();
    await parseInThread(bytes);
    expect(bytes.byteLength).toBe(copy.byteLength);
    expect(Buffer.from(bytes).equals(Buffer.from(copy))).toBe(true);
    // …so the same bytes parse again.
    const again = await parseInThread(bytes);
    expect(again.ir.header.complete).toBe(true);
  });

  it('accepts a string input', async () => {
    const r = await parseInThread('G1 X10 Y0 E1\nG1 X10 Y10 E1\n');
    expect(r.ir.segments.count).toBe(2);
  });
});

describe('public surface', () => {
  it('package.json maps the ./in-thread subpath to the built entry', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../package.json'), 'utf8')
    ) as {
      exports: Record<string, unknown>;
    };
    expect(pkg.exports['./in-thread']).toEqual({ types: './dist/in-thread.d.ts', import: './dist/in-thread.js' });
  });

  it('the in-thread entry exports the three functions', async () => {
    const mod = await import('../in-thread');
    expect(Object.keys(mod).sort()).toEqual(['createBatteriesHandlerOptions', 'createInThreadWorker', 'parseInThread']);
    expect(mod.createBatteriesHandlerOptions).toBe(createBatteriesHandlerOptions);
  });

  it('null options and null option fields mean "not set"', async () => {
    const a = await parseInThread('G1 X1 E1\n', null);
    expect(a.ir.segments.count).toBe(1);
    const b = await parseInThread('G1 X1 E1\n', {
      signal: null,
      onProgress: null,
      partialPreview: null
    } as unknown as ParseInThreadOptions);
    expect(b.ir.segments.count).toBe(1);
  });
});

describe('cancellation', () => {
  it('an already-aborted signal rejects with CancelledError before any work', async () => {
    const ac = new AbortController();
    ac.abort();
    const err = await parseInThread('G1 X1 E1\n', { signal: ac.signal }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CancelledError);
  });

  it('aborting mid-parse rejects with CancelledError carrying the bounded partial', async () => {
    const ac = new AbortController();
    const text = bigGcode(400_000);
    const err = await parseInThread(text, {
      signal: ac.signal,
      partialOnCancel: true,
      yieldIntervalMs: 1,
      onProgress: () => ac.abort()
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CancelledError);
    const partial = (err as CancelledError).partial;
    expect(partial).toBeDefined();
    expect(partial!.ir.segments.count).toBeLessThan(400_000);
  });

  it('removes its abort listener once settled', async () => {
    const calls: string[] = [];
    const signal: AbortSignalLike = {
      aborted: false,
      addEventListener: (type) => calls.push(`add:${type}`),
      removeEventListener: (type) => calls.push(`remove:${type}`)
    };
    await parseInThread('G1 X1 E1\n', { signal });
    expect(calls).toEqual(['add:abort', 'remove:abort']);
  });
});

describe('errors never escape as uncaught exceptions', () => {
  it('a throwing onProgress cancels the parse and rejects with that error (mid-parse)', async () => {
    const boom = new Error('progress boom');
    let calls = 0;
    const err = await parseInThread(bigGcode(400_000), {
      yieldIntervalMs: 1,
      onProgress: () => {
        calls++;
        throw boom;
      }
    }).catch((e: unknown) => e);
    expect(err).toBe(boom);
    expect(calls).toBe(1);
  });

  it('a throwing onProgress is not called again while the cancel lands', async () => {
    // Defeat the 100 ms progress throttle so progress messages queue up behind the first throw.
    let now = 0;
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
    try {
      const boom = new Error('first');
      let calls = 0;
      const err = await parseInThread(bigGcode(200_000), {
        yieldIntervalMs: 0,
        onProgress: () => {
          calls++;
          throw calls === 1 ? boom : new Error('again');
        }
      }).catch((e: unknown) => e);
      expect(err).toBe(boom);
      expect(calls).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('a throwing onProgress rejects even when the parse finished first', async () => {
    const boom = new Error('late boom');
    const err = await parseInThread('G1 X1 E1\n', {
      onProgress: () => {
        throw boom;
      }
    }).catch((e: unknown) => e);
    expect(err).toBe(boom);
  });

  it('a synchronous throw inside the handler becomes an error response for that parse', async () => {
    const hostile = {};
    Object.defineProperty(hostile, 'dialects', {
      enumerable: true,
      get() {
        throw new Error('hostile getter');
      }
    });
    const session = new GcodeParseSession({ worker: createInThreadWorker });
    const err = await session.parse('G1 X1 E1\n', hostile as WireParseOptions).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ParseSessionError);
    expect((err as ParseSessionError).code).toBe('E_INTERNAL');
    expect((err as ParseSessionError).message).toBe('hostile getter');
    // The session and the in-thread worker stay usable.
    const ok = await session.parse('G1 X1 E1\n');
    expect(ok.ir.segments.count).toBe(1);
    session.dispose();
  });

  it('a malformed request is answered with id -1 (no parse id to attribute)', async () => {
    const w = createInThreadWorker();
    const seen: unknown[] = [];
    w.onmessage = (ev) => seen.push(ev.data);
    w.postMessage(null);
    await tick();
    expect(seen).toEqual([
      {
        v: PROTOCOL_VERSION,
        type: 'error',
        id: -1,
        error: {
          code: 'E_PROTOCOL',
          message: `unsupported message or protocol version (expected v${PROTOCOL_VERSION})`
        }
      }
    ]);
  });

  it('a message whose getter throws is answered, never thrown (id kept when readable)', async () => {
    const w = createInThreadWorker();
    const seen: WorkerResponse[] = [];
    w.onmessage = (ev) => seen.push(ev.data as WorkerResponse);
    const typeThrows = { v: PROTOCOL_VERSION, id: 12 };
    Object.defineProperty(typeThrows, 'type', {
      get() {
        throw new Error('type getter');
      }
    });
    const idThrows = { v: PROTOCOL_VERSION, type: 'parse' };
    Object.defineProperty(idThrows, 'id', {
      get() {
        throw new Error('id getter');
      }
    });
    w.postMessage(typeThrows);
    w.postMessage(idThrows);
    await tick();
    expect(seen).toEqual([
      { v: PROTOCOL_VERSION, type: 'error', id: 12, error: { code: 'E_INTERNAL', message: 'type getter' } },
      { v: PROTOCOL_VERSION, type: 'error', id: -1, error: { code: 'E_INTERNAL', message: 'id getter' } }
    ]);
  });

  it('a throw in onmessage goes to onerror, not to the event loop', async () => {
    const w = createInThreadWorker();
    const onerror = vi.fn();
    const boom = new Error('listener boom');
    w.onmessage = () => {
      throw boom;
    };
    w.onerror = onerror;
    w.postMessage({ v: PROTOCOL_VERSION, type: 'parse', id: 7, input: 'G1 X1 E1\n', opts: { partialPreview: false } });
    await tick(50);
    expect(onerror).toHaveBeenCalledWith(boom);
  });

  it('a throwing session progress listener settles the parse as E_WORKER_CRASHED', async () => {
    const session = new GcodeParseSession({ worker: createInThreadWorker });
    session.onProgress(() => {
      throw new Error('listener boom');
    });
    const err = await session.parse('G1 X1 E1\n').catch((e: unknown) => e);
    expect((err as ParseSessionError).code).toBe('E_WORKER_CRASHED');
    expect((err as ParseSessionError).message).toBe('worker crashed: listener boom');
    session.dispose();
  });
});

describe('createInThreadWorker transport', () => {
  it('delivers asynchronously (a macrotask hop, like a worker), never inside postMessage', async () => {
    const w = createInThreadWorker();
    const seen: string[] = [];
    w.onmessage = (ev) => seen.push((ev.data as WorkerResponse).type);
    w.postMessage({ v: PROTOCOL_VERSION, type: 'parse', id: 1, input: 'G1 X1 E1\n', opts: { partialPreview: false } });
    expect(seen).toEqual([]);
    await Promise.resolve();
    expect(seen).toEqual([]);
    await tick();
    expect(seen.at(-1)).toBe('done');
  });

  it('after terminate() nothing is handled or delivered', async () => {
    const w = createInThreadWorker();
    const seen: unknown[] = [];
    w.onmessage = (ev) => seen.push(ev.data);
    w.postMessage({ v: PROTOCOL_VERSION, type: 'parse', id: 1, input: 'G1 X1 E1\n', opts: { partialPreview: false } });
    w.terminate();
    w.postMessage(null);
    await tick(50);
    expect(seen).toEqual([]);
  });

  it('terminate() mid-parse drops later responses; onerror is not called for them', async () => {
    const w = createInThreadWorker();
    const seen: string[] = [];
    const onerror = vi.fn();
    w.onerror = onerror;
    w.onmessage = (ev) => {
      seen.push((ev.data as WorkerResponse).type);
      w.terminate();
      throw new Error('after terminate');
    };
    w.postMessage({
      v: PROTOCOL_VERSION,
      type: 'parse',
      id: 1,
      input: bigGcode(100_000),
      opts: { partialPreview: false, yieldIntervalMs: 1 }
    } satisfies WorkerRequest);
    await tick(300);
    expect(seen).toEqual(['progress']);
    expect(onerror).not.toHaveBeenCalled();
  });
});

describe('parseInThread carries the pen option (#579)', () => {
  it('pen.z reaches the engine: the stroke is Cut and penState is known; without pen it is Travel', async () => {
    const gcode = 'G0 Z0\nG1 X10 F600\n';
    const withPen = await parseInThread(gcode, { pen: { z: { downAtOrBelow: 0 } } });
    expect(Array.from(withPen.ir.segments.kind.subarray(0, withPen.ir.segments.count))).toEqual([2, 128]);
    expect((withPen.ir.header.capabilities as unknown as Record<string, unknown>).penState).toBe('known');
    const plain = await parseInThread(gcode, {});
    expect(Array.from(plain.ir.segments.kind.subarray(0, plain.ir.segments.count))).toEqual([2, 2]);
  });
});
