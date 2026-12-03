/**
 * `createInlineGeometryWorker` (`./inline-worker`): a geometry-pool worker built from a bundled source string, so it
 * needs no bundler support for `new URL(..., import.meta.url)`. The generated source is checked for staleness,
 * executed for real (in a `vm` with a fake worker scope) against the shared kernel, and the factory's blob/worker
 * lifecycle and failure modes are pinned with literal values.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runInNewContext } from 'node:vm';
import { GEOMETRY_WORKER_SOURCE } from '../geometry-worker-source.js';
import { createInlineGeometryWorker, WorkerUnavailableError } from '../inline-worker.js';
import { handleGeometryMessage } from '../geometry-worker-core.js';
import { createBrowserGeometryWorker } from '../geometry-pool.js';

afterEach(() => vi.unstubAllGlobals());

describe('generated geometry worker source', () => {
  it('is up to date with src/geometry-worker.ts (run scripts/gen-inline-worker.mjs)', async () => {
    const script = '../../scripts/gen-inline-worker.mjs';
    const { generate } = (await import(/* @vite-ignore */ script)) as { generate(): Promise<string> };
    const { readFileSync } = await import('node:fs');
    const committed = readFileSync(new URL('../geometry-worker-source.ts', import.meta.url), 'utf8');
    expect(committed).toBe(await generate());
  });

  it('is a self-contained classic script (no import/export/new URL) under 8 KB', () => {
    expect(GEOMETRY_WORKER_SOURCE.length).toBeLessThan(8192);
    expect(GEOMETRY_WORKER_SOURCE).not.toMatch(/\bimport\s*[({"']|\bexport\s|import\.meta|new URL/);
  });

  it('runs: a build request returns the same geometry as handleGeometryMessage, id-tagged, transfer list intact', () => {
    const posted: Array<{ msg: { id: number } & Record<string, unknown>; transfer: ArrayBuffer[] | undefined }> = [];
    const scope: {
      postMessage(msg: unknown, transfer?: ArrayBuffer[]): void;
      onmessage: ((ev: { data: unknown }) => void) | null;
    } = {
      postMessage: (msg, transfer) => posted.push({ msg: msg as never, transfer }),
      onmessage: null
    };
    runInNewContext(GEOMETRY_WORKER_SOURCE, { self: scope });
    expect(typeof scope.onmessage).toBe('function');

    const segs = [0, 0, 0, 10, 0, 0];
    const mk = (id: number) => ({ id, positions: new Float32Array(segs).buffer, count: 1, radialSegments: 3 });
    scope.onmessage!({ data: mk(41) });
    const expected = handleGeometryMessage(mk(41));

    expect(posted).toHaveLength(1);
    const got = posted[0]!.msg as Record<string, unknown>;
    expect(got.id).toBe(41);
    expect(got.vertexCount).toBe(8);
    expect(got.vertexCount).toBe((expected.response as { vertexCount: number }).vertexCount);
    for (const k of ['positions', 'normals', 'indices', 'vertexSegment'] as const) {
      const a = Array.from(new Uint8Array(got[k] as ArrayBuffer));
      const b = Array.from(new Uint8Array((expected.response as unknown as Record<string, ArrayBuffer>)[k]!));
      expect(a).toEqual(b);
      expect(a.length).toBeGreaterThan(0);
    }
    expect(posted[0]!.transfer).toHaveLength(4);
  });

  it('runs: a request the kernel rejects comes back as an id-tagged error, not a throw', () => {
    const posted: unknown[] = [];
    const scope = {
      postMessage: (msg: unknown) => posted.push(msg),
      onmessage: null as ((ev: { data: unknown }) => void) | null
    };
    runInNewContext(GEOMETRY_WORKER_SOURCE, { self: scope });
    scope.onmessage!({ data: { id: 7, positions: new ArrayBuffer(24), count: 1, radialSegments: 1 } });
    expect(posted).toHaveLength(1);
    expect((posted[0] as { id: number }).id).toBe(7);
    expect(typeof (posted[0] as { error: unknown }).error).toBe('string');
  });
});

interface Calls {
  blobs: Array<{ parts: unknown[]; type: string | undefined }>;
  workers: string[];
  revoked: string[];
  terminated: number;
}

function stubHost(opts: { workerThrows?: Error } = {}): Calls {
  const calls: Calls = { blobs: [], workers: [], revoked: [], terminated: 0 };
  class FakeBlob {
    constructor(parts: unknown[], init?: { type?: string }) {
      calls.blobs.push({ parts, type: init?.type });
    }
  }
  class FakeWorker {
    constructor(url: string) {
      if (opts.workerThrows !== undefined) throw opts.workerThrows;
      calls.workers.push(url);
    }
    postMessage(): void {}
    terminate(): void {
      calls.terminated++;
    }
  }
  vi.stubGlobal('Blob', FakeBlob);
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:fake-1',
    revokeObjectURL: (u: string) => calls.revoked.push(u)
  });
  return calls;
}

describe('createInlineGeometryWorker', () => {
  it('failures are WorkerUnavailableError: code E_WORKER_UNAVAILABLE, category unsupported', () => {
    vi.stubGlobal('Worker', undefined);
    let caught: unknown;
    try {
      createInlineGeometryWorker();
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(WorkerUnavailableError);
    expect((caught as WorkerUnavailableError).code).toBe('E_WORKER_UNAVAILABLE');
    expect((caught as WorkerUnavailableError).category).toBe('unsupported');
    expect((caught as WorkerUnavailableError).name).toBe('WorkerUnavailableError');
    stubHost({ workerThrows: new Error('x') });
    expect(() => createInlineGeometryWorker()).toThrow(WorkerUnavailableError);
  });

  it('builds one text/javascript blob from the bundled source and starts a Worker on its URL', () => {
    const calls = stubHost();
    const w = createInlineGeometryWorker();
    expect(calls.blobs).toEqual([{ parts: [GEOMETRY_WORKER_SOURCE], type: 'text/javascript' }]);
    expect(calls.workers).toEqual(['blob:fake-1']);
    expect(calls.revoked).toEqual([]);
    expect(typeof w.postMessage).toBe('function');
  });

  it('terminate() terminates the worker once, then revokes the blob URL', () => {
    const calls = stubHost();
    const w = createInlineGeometryWorker();
    w.terminate();
    expect(calls.terminated).toBe(1);
    expect(calls.revoked).toEqual(['blob:fake-1']);
  });

  it('a blocked blob: worker (constructor throws) revokes the URL and says so, naming CSP and the cause', () => {
    const calls = stubHost({ workerThrows: new Error('SecurityError: refused') });
    expect(() => createInlineGeometryWorker()).toThrow(
      'createInlineGeometryWorker could not start a blob: worker (a CSP worker-src without blob: blocks it): SecurityError: refused'
    );
    expect(calls.revoked).toEqual(['blob:fake-1']);
  });

  it('a non-browser host (no Worker) throws instead of building a blob', () => {
    vi.stubGlobal('Worker', undefined);
    expect(() => createInlineGeometryWorker()).toThrow(
      'createInlineGeometryWorker needs a browser-class host with Worker, Blob and URL.createObjectURL; pass your own createGeometryWorker here.'
    );
  });

  it('no Blob and no URL.createObjectURL each throw the same host message', () => {
    stubHost();
    vi.stubGlobal('Blob', undefined);
    expect(() => createInlineGeometryWorker()).toThrow(/needs a browser-class host/);
    stubHost();
    vi.stubGlobal('URL', {});
    expect(() => createInlineGeometryWorker()).toThrow(/needs a browser-class host/);
  });

  it('is a different factory from the bundler-URL default, and takes no arguments', () => {
    expect(createInlineGeometryWorker).not.toBe(createBrowserGeometryWorker);
    expect(createInlineGeometryWorker.length).toBe(0);
  });
});

describe('bundler independence (esbuild, which does not emit `new URL` workers)', () => {
  const bundle = async (entry: string): Promise<string> => {
    const { build } = await import('esbuild');
    const out = await build({
      entryPoints: [new URL(entry, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')],
      bundle: true,
      format: 'esm',
      write: false,
      logLevel: 'silent'
    });
    return out.outputFiles[0]!.text;
  };

  it('the inline factory bundles with the worker source inside and no worker URL to resolve', async () => {
    const text = await bundle('../inline-worker.ts');
    expect(text).toContain('createObjectURL');
    expect(text).not.toContain('new URL(');
    expect(text).not.toContain('import.meta.url');
  });

  it('the default factory leaves a `new URL(./geometry-worker.js)` that esbuild cannot emit (why this exists)', async () => {
    const text = await bundle('../geometry-pool.ts');
    expect(text).toContain('new URL("./geometry-worker.js", import.meta.url)');
  });
});

describe('package exports', () => {
  it('the inline-worker and geometry-worker subpaths are exported with types and import conditions', async () => {
    const { readFileSync } = await import('node:fs');
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      exports: Record<string, unknown>;
    };
    expect(pkg.exports['./inline-worker']).toEqual({
      types: './dist/inline-worker.d.ts',
      import: './dist/inline-worker.js'
    });
    expect(pkg.exports['./geometry-worker']).toEqual({
      types: './dist/geometry-worker.d.ts',
      import: './dist/geometry-worker.js'
    });
  });
});
