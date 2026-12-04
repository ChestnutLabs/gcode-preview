// @vitest-environment happy-dom
/**
 * DD-028 — the renderer build path uses the worker pool for tube builds (geometryConcurrency), producing
 * the same scene as the synchronous path. Uses an injected synchronous geometry worker (the real kernel
 * on a microtask), so no real threads are needed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MoveKind, ToolpathIRBuilder, type ToolpathIR } from '@chestnutlabs/toolpath-core';
import { ToolpathRenderer, type GLRendererLike, type GeometryWorkerLike } from '../index.js';
import { createInlineGeometryWorker } from '../inline-worker.js';
import { handleGeometryRequest, type GeometryBuildRequest } from '../geometry-worker-core.js';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
};

function makeTubeIR(layers: number, perLayer: number): ToolpathIR {
  const b = new ToolpathIRBuilder({ parserVersion: 'test', units: 'mm', unitsSource: 'known' });
  let src = 0;
  for (let l = 0; l < layers; l++) {
    for (let s = 0; s < perLayer; s++) {
      // Continuous within a layer so tubes form real polylines.
      b.addSegment({
        x0: 100 + s,
        y0: 100 + l,
        z0: 0.2 * (l + 1),
        x1: 101 + s,
        y1: 100 + l,
        z1: 0.2 * (l + 1),
        e: 1,
        kind: MoveKind.Extrude,
        layer: l,
        srcByte: src++ * 10
      });
    }
  }
  return b.finalize();
}

/** The real kernel on a microtask (async, like a real worker). */
function syncGeometryWorker(): GeometryWorkerLike {
  const w: GeometryWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(msg: GeometryBuildRequest) {
      const { response } = handleGeometryRequest(msg);
      queueMicrotask(() => w.onmessage?.({ data: response }));
    },
    terminate() {}
  };
  return w;
}

/** A worker whose construction throws synchronously (e.g. `new URL(…, import.meta.url)` in an IIFE). */
function throwingConstructorWorker(): GeometryWorkerLike {
  throw new Error('worker construction failed (import.meta.url undefined)');
}

/** A worker that reports a runtime error (module 404 / kernel throw) via onerror after dispatch. */
function runtimeFailWorker(): GeometryWorkerLike {
  const w: GeometryWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage() {
      queueMicrotask(() => w.onerror?.(new Error('worker runtime failure (module fetch 404)')));
    },
    terminate() {}
  };
  return w;
}

function makeRenderer(opts: {
  concurrency: 'auto' | 'off' | number;
  withWorker?: boolean;
  workerFactory?: () => GeometryWorkerLike;
}) {
  const canvas = document.createElement('canvas');
  const stub: GLRendererLike = {
    render: () => undefined,
    setSize: () => undefined,
    dispose: () => undefined,
    domElement: canvas
  };
  return new ToolpathRenderer({
    canvas,
    quality: 'tubes',
    chunksPerTick: 8,
    geometryConcurrency: opts.concurrency,
    ...(opts.withWorker === false ? {} : { createGeometryWorker: opts.workerFactory ?? syncGeometryWorker }),
    createRenderer: () => stub,
    scheduleFrame: (cb) => queueMicrotask(cb)
  });
}

function tubeVertexTotal(r: ToolpathRenderer): number {
  let v = 0;
  for (const m of r.chunkMeshes) v += (m.geometry.getAttribute('position')?.count as number) ?? 0;
  return v;
}

afterEach(() => vi.unstubAllGlobals());

describe('DD-028 renderer pool wiring', () => {
  it('a forced pool build produces the same scene as the synchronous build (byte-equivalent geometry)', async () => {
    // geometryConcurrency:2 forces the pool (bypassing the size threshold) over a multi-chunk tube build.
    const pooled = makeRenderer({ concurrency: 2 });
    const statsEvents: unknown[] = [];
    pooled.onEvent((e) => {
      if (e.type === 'renderStats') statsEvents.push(e.stats);
    });
    pooled.setIR(makeTubeIR(6, 800)); // 4800 extrude segs → multiple tube chunks
    await settle();
    // The pool path's event carries the very frozen snapshot getRenderStats() returns, not an equal copy.
    expect(statsEvents.length).toBe(1);
    expect(statsEvents[0]).toBe(pooled.getRenderStats());
    expect(Object.isFrozen(statsEvents[0])).toBe(true);

    const serial = makeRenderer({ concurrency: 'off' });
    serial.setIR(makeTubeIR(6, 800));
    await settle();

    // The pool was actually used, with the requested worker count.
    const stats = pooled.getRenderStats();
    expect(stats?.buildParallelism).toBe('pool');
    expect(stats?.workerCount).toBe(2);
    expect(stats?.geometryMode).toBe('tubes');

    // Same scene: identical mesh count and identical total tube vertices as the serial build.
    expect(pooled.chunkMeshes.length).toBe(serial.chunkMeshes.length);
    expect(pooled.chunkMeshes.length).toBeGreaterThan(1);
    expect(tubeVertexTotal(pooled)).toBe(tubeVertexTotal(serial));
    expect(serial.getRenderStats()?.buildParallelism).toBe('main');

    pooled.dispose();
    serial.dispose();
  });

  it("stays on the main thread for 'auto' below the cost threshold, and when no worker factory is given", async () => {
    const small = makeRenderer({ concurrency: 'auto' }); // tiny build → below threshold
    small.setIR(makeTubeIR(4, 20));
    await settle();
    expect(small.getRenderStats()?.buildParallelism).toBe('main');
    small.dispose();

    const noWorker = makeRenderer({ concurrency: 2, withWorker: false }); // no factory → can't pool
    noWorker.setIR(makeTubeIR(6, 800));
    await settle();
    expect(noWorker.getRenderStats()?.buildParallelism).toBe('main');
    noWorker.dispose();
  });

  it('worker CONSTRUCTION failure degrades to serial tubes (not lines), same scene, no unhandled rejection', async () => {
    // The AnyBridge/esbuild-IIFE case: `import.meta.url` is undefined, so `new Worker(new URL(...))`
    // throws synchronously. The build must degrade to a serial main-thread TUBE build, not lines.
    const failed = makeRenderer({ concurrency: 2, workerFactory: throwingConstructorWorker });
    failed.setIR(makeTubeIR(6, 800));
    await settle();

    const serial = makeRenderer({ concurrency: 'off' });
    serial.setIR(makeTubeIR(6, 800));
    await settle();

    const stats = failed.getRenderStats();
    expect(stats?.buildParallelism).toBe('main'); // degraded off the pool
    expect(stats?.geometryMode).toBe('tubes'); // TUBES preserved, NOT lines
    expect(stats?.disclosures.some((d) => /pool→serial-tubes/.test(d))).toBe(true);
    // #611: the same disclosure as a record, in step with the strings.
    expect(stats?.disclosureRecords.map((r) => r.code)).toEqual(['pool-serial-tubes']);
    expect(typeof stats?.disclosureRecords[0].params.reason).toBe('string');
    expect(stats?.disclosures).toEqual([`pool→serial-tubes: ${stats?.disclosureRecords[0].params.reason}`]);
    // Same scene as the serial build: identical mesh count + total tube vertices.
    expect(failed.chunkMeshes.length).toBe(serial.chunkMeshes.length);
    expect(failed.chunkMeshes.length).toBeGreaterThan(1);
    expect(tubeVertexTotal(failed)).toBe(tubeVertexTotal(serial));

    failed.dispose();
    serial.dispose();
  });

  it('worker RUNTIME failure (404/kernel throw) degrades to serial tubes, same scene', async () => {
    const failed = makeRenderer({ concurrency: 2, workerFactory: runtimeFailWorker });
    failed.setIR(makeTubeIR(6, 800));
    await settle();

    const serial = makeRenderer({ concurrency: 'off' });
    serial.setIR(makeTubeIR(6, 800));
    await settle();

    const stats = failed.getRenderStats();
    expect(stats?.buildParallelism).toBe('main');
    expect(stats?.geometryMode).toBe('tubes');
    expect(stats?.disclosures.some((d) => /pool→serial-tubes/.test(d))).toBe(true);
    // #611: the same disclosure as a record, in step with the strings.
    expect(stats?.disclosureRecords.map((r) => r.code)).toEqual(['pool-serial-tubes']);
    expect(typeof stats?.disclosureRecords[0].params.reason).toBe('string');
    expect(stats?.disclosures).toEqual([`pool→serial-tubes: ${stats?.disclosureRecords[0].params.reason}`]);
    expect(tubeVertexTotal(failed)).toBe(tubeVertexTotal(serial));

    failed.dispose();
    serial.dispose();
  });

  it('createInlineGeometryWorker under a CSP that blocks blob: workers degrades to serial tubes, same scene (#612c)', async () => {
    // The browser refuses `new Worker(blobUrl)`: the inline factory throws WorkerUnavailableError out of the pool.
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new Error('Refused to create a worker from blob: (CSP worker-src)');
        }
      }
    );
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:csp-1', revokeObjectURL: () => undefined });
    const failed = makeRenderer({ concurrency: 2, workerFactory: createInlineGeometryWorker });
    failed.setIR(makeTubeIR(6, 800));
    await settle();
    vi.unstubAllGlobals();

    const serial = makeRenderer({ concurrency: 'off' });
    serial.setIR(makeTubeIR(6, 800));
    await settle();

    const stats = failed.getRenderStats();
    expect(stats?.buildParallelism).toBe('main');
    expect(stats?.geometryMode).toBe('tubes');
    expect(stats?.disclosures.some((d) => /pool→serial-tubes: .*could not start a blob: worker/.test(d))).toBe(true);
    expect(failed.chunkMeshes.length).toBe(serial.chunkMeshes.length);
    expect(tubeVertexTotal(failed)).toBe(tubeVertexTotal(serial));
    failed.dispose();
    serial.dispose();
  });

  it('createInlineGeometryWorker whose worker fails ASYNCHRONOUSLY (CSP enforced at script fetch) degrades to serial tubes and revokes every blob URL (#612c)', async () => {
    // The constructor returns; the browser then refuses the worker script and fires an error event instead of throwing.
    const revoked: string[] = [];
    let n = 0;
    vi.stubGlobal(
      'Worker',
      class {
        onerror: ((e: unknown) => void) | null = null;
        postMessage(): void {
          queueMicrotask(() => this.onerror?.(new Event('error')));
        }
        terminate(): void {}
      }
    );
    vi.stubGlobal('URL', {
      createObjectURL: () => `blob:async-${++n}`,
      revokeObjectURL: (u: string) => revoked.push(u)
    });
    const failed = makeRenderer({ concurrency: 2, workerFactory: createInlineGeometryWorker });
    failed.setIR(makeTubeIR(6, 800));
    await settle();
    const serial = makeRenderer({ concurrency: 'off' });
    serial.setIR(makeTubeIR(6, 800));
    await settle();

    const stats = failed.getRenderStats();
    expect(stats?.buildParallelism).toBe('main');
    expect(stats?.geometryMode).toBe('tubes');
    expect(stats?.disclosures).toEqual(['pool→serial-tubes: the browser gave no detail']);
    expect(stats?.disclosureRecords).toEqual([
      { code: 'pool-serial-tubes', params: { reason: 'the browser gave no detail' } }
    ]);
    expect(failed.chunkMeshes.length).toBe(serial.chunkMeshes.length);
    expect(tubeVertexTotal(failed)).toBe(tubeVertexTotal(serial));
    failed.dispose();
    vi.unstubAllGlobals();
    expect([...revoked].sort()).toEqual(['blob:async-1', 'blob:async-2']);
    serial.dispose();
  });

  it("'auto' engages the pool once the cost estimate crosses the threshold", async () => {
    // ~80k extrude segments — over the render-cost engage threshold (DD-028 D4), so 'auto' fans out.
    const big = makeRenderer({ concurrency: 'auto' });
    big.setIR(makeTubeIR(100, 800));
    await settle();
    const stats = big.getRenderStats();
    expect(stats?.buildParallelism).toBe('pool');
    expect(stats?.workerCount).toBeGreaterThanOrEqual(1);
    expect(stats?.geometryMode).toBe('tubes');
    big.dispose();
  });

  it('buildComplete carries skippedNonFinite on the pool path and the serial path (#518)', async () => {
    for (const concurrency of [2, 'off'] as const) {
      const ir = makeTubeIR(6, 800);
      ir.segments.z1[1234] = Number.POSITIVE_INFINITY;
      ir.segments.x0[2345] = Number.NaN;
      const r = makeRenderer({ concurrency });
      const counts: Array<number | undefined> = [];
      r.onEvent((e) => {
        if (e.type === 'buildComplete') counts.push(e.skippedNonFinite);
      });
      r.setIR(ir);
      await settle();
      expect(r.getRenderStats()?.buildParallelism).toBe(concurrency === 2 ? 'pool' : 'main');
      expect(JSON.stringify(counts)).toBe('[2]');
      r.dispose();
    }
  });
});
