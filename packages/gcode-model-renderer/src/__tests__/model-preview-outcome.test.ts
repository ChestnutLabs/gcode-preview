/**
 * `controls.setSource` resolves a `ModelLoadOutcome` and never rejects (#607, #613 phase 2): win, supersede,
 * dispose in flight, after dispose, pre-bind, rebind, and the error mapping. Headless: stub GL, gated loaders.
 */
import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import type { GLRendererLike, RenderTargetCanvas } from '@chestnutlabs/gcode-renderer-three';
import { createModelPreviewController, type ModelLoadOutcome } from '../model-preview.js';
import type { ModelViewerEvent } from '../model-viewer.js';
import type { ModelLoadOutcome as ExportedOutcome, ModelPreviewError as ExportedError } from '../index.js';
import type { ModelLoader } from '../loaders.js';
import { ModelParseError } from '../limits.js';
import { IDENTITY_MAT4, type ModelScene } from '../scene-model.js';

const canvas = (): RenderTargetCanvas => ({ width: 8, height: 8 }) as unknown as RenderTargetCanvas;
const gl = (d: RenderTargetCanvas): GLRendererLike => ({
  render: () => undefined,
  setSize: () => undefined,
  dispose: () => undefined,
  domElement: d
});
const scene = (objects: number): ModelScene => ({
  objects: Array.from({ length: objects }, (_, i) => ({
    id: `o${i}`,
    geometry: { positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]) },
    transform: IDENTITY_MAT4
  })),
  bounds: { min: [0, 0, 0], max: [10, 10, 0] },
  capabilities: {
    materials: 'unavailable',
    transforms: 'unavailable',
    multiObject: 'unavailable',
    instanced: 'unavailable',
    plates: 'unavailable'
  }
});

/** A loader whose parse waits on a gate per call; `bytes[0]` is the object count to produce. */
function gated() {
  const releases: Array<() => void> = [];
  let calls = 0;
  const loader: ModelLoader = {
    kind: 'g',
    parse: async (bytes: Uint8Array) => {
      calls++;
      await new Promise<void>((res) => releases.push(res));
      return scene(bytes[0]);
    }
  };
  return { loader, releases, calls: () => calls };
}
const src = (n: number) => ({ kind: 'g', bytes: new Uint8Array([n]) });
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const PENDING = Symbol('pending');
const raceTick = (p: Promise<ModelLoadOutcome>): Promise<ModelLoadOutcome | typeof PENDING> =>
  Promise.race([
    p,
    tick()
      .then(() => tick())
      .then(() => PENDING)
  ]);

describe('setSource resolves a ModelLoadOutcome', () => {
  it('a load that wins is { ok: true, result } carrying the model info', async () => {
    const c = createModelPreviewController({ createRenderer: gl });
    c.bindCanvas(canvas());
    const out = await c.controls.setSource({ kind: 'stl', bytes: stl() });
    expect(out.ok).toBe(true);
    if (!out.ok) throw new Error('expected ok');
    expect(out.result.objectCount).toBe(1);
    expect(out.result.bounds).toEqual({ min: [0, 0, 0], max: [10, 20, 0] });
    c.dispose();
  });

  it('a superseded load resolves { ok: false, cancelled: true } with no event, even when it finishes last', async () => {
    const g = gated();
    const c = createModelPreviewController({ createRenderer: gl, loaders: [g.loader] });
    const events: ModelViewerEvent[] = [];
    c.onEvent((e) => events.push(e));
    c.bindCanvas(canvas());
    const first = c.controls.setSource(src(1));
    const second = c.controls.setSource(src(2));
    expect(await first).toStrictEqual({ ok: false, cancelled: true }); // at once, before either load ends
    await tick();
    g.releases[1](); // the NEWER load finishes first
    const won = await second;
    expect(won.ok && won.result.objectCount).toBe(2);
    g.releases[0](); // the older one finishes last: it must not touch anything
    await tick();
    await tick();
    expect(c.getState().objectCount).toBe(2);
    expect(c.getState().ready).toBe(true);
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    c.dispose();
  });

  it('a replaced load that fails late does not settle the newer caller', async () => {
    const releases: Array<(fail: boolean) => void> = [];
    const loader: ModelLoader = {
      kind: 'g',
      parse: (bytes: Uint8Array) =>
        new Promise((resolve, reject) => {
          releases.push((fail) => (fail ? reject(new Error('late failure')) : resolve(scene(bytes[0]))));
        })
    };
    const c = createModelPreviewController({ createRenderer: gl, loaders: [loader] });
    c.bindCanvas(canvas());
    const first = c.controls.setSource(src(1));
    const second = c.controls.setSource(src(2));
    await first;
    await tick();
    releases[0](true); // the replaced load fails while the newer one is still running
    await tick();
    await tick();
    expect(await raceTick(second)).toBe(PENDING);
    releases[1](false);
    const out = await second;
    expect(out.ok && out.result.objectCount).toBe(2);
    expect(c.getState().error).toBeNull();
    c.dispose();
  });

  it('superseded before the canvas binds: the first caller is cancelled, the second settles from the replay', async () => {
    const c = createModelPreviewController({ createRenderer: gl });
    const first = c.controls.setSource({ kind: 'stl', bytes: stl() });
    const second = c.controls.setSource({ kind: 'stl', bytes: stl() });
    expect(await first).toStrictEqual({ ok: false, cancelled: true });
    expect(await raceTick(second)).toBe(PENDING); // still waiting for a canvas
    c.bindCanvas(canvas());
    const out = await second;
    expect(out.ok && out.result.objectCount).toBe(1);
    c.dispose();
  });

  it('a call before bind resolves the replay failure as an error outcome', async () => {
    const bad: ModelLoader = { kind: 'g', parse: () => Promise.reject(new Error('boom')) };
    const c = createModelPreviewController({ createRenderer: gl, loaders: [bad] });
    const pending = c.controls.setSource(src(1));
    c.bindCanvas(canvas());
    expect(await pending).toMatchObject({ ok: false, error: { code: 'E_MODEL_PARSE', message: 'boom' } });
    c.dispose();
  });

  it('a canvas rebind mid-load settles the caller once, from the replay', async () => {
    const g = gated();
    const c = createModelPreviewController({ createRenderer: gl, loaders: [g.loader] });
    c.bindCanvas(canvas());
    const p = c.controls.setSource(src(3));
    await tick();
    c.bindCanvas(canvas()); // new engine, replays the source
    await tick();
    expect(g.calls()).toBe(2);
    g.releases[0](); // the dead engine's load ends first: ignored
    await tick();
    expect(await raceTick(p)).toBe(PENDING);
    g.releases[1]();
    const out = await p;
    expect(out.ok && out.result.objectCount).toBe(3);
    c.dispose();
  });

  it('unbinding mid-load leaves the caller waiting (the dead engine result is ignored) until a canvas binds again', async () => {
    const g = gated();
    const c = createModelPreviewController({ createRenderer: gl, loaders: [g.loader] });
    c.bindCanvas(canvas());
    const p = c.controls.setSource(src(2));
    await tick();
    c.bindCanvas(null);
    g.releases[0]();
    expect(await raceTick(p)).toBe(PENDING);
    c.bindCanvas(canvas());
    await tick();
    g.releases[1]();
    const out = await p;
    expect(out.ok && out.result.objectCount).toBe(2);
    c.dispose();
  });

  it('dispose with a load in flight resolves it cancelled, emits nothing and ends loading', async () => {
    const g = gated();
    const c = createModelPreviewController({ createRenderer: gl, loaders: [g.loader] });
    const events: ModelViewerEvent[] = [];
    c.onEvent((e) => events.push(e));
    c.bindCanvas(canvas());
    const p = c.controls.setSource(src(1));
    await tick();
    expect(c.getState().loading).toBe(true);
    c.dispose();
    expect(await p).toStrictEqual({ ok: false, cancelled: true });
    g.releases[0]();
    await tick();
    expect(c.getState().loading).toBe(false);
    expect(c.getState().ready).toBe(false);
    expect(events).toEqual([]);
  });

  it('setSource after dispose resolves E_MODEL_PREVIEW_DISPOSED and starts no load', async () => {
    const g = gated();
    const c = createModelPreviewController({ createRenderer: gl, loaders: [g.loader] });
    c.bindCanvas(canvas());
    c.dispose();
    expect(await c.controls.setSource(src(1))).toStrictEqual({
      ok: false,
      error: { code: 'E_MODEL_PREVIEW_DISPOSED', message: 'model preview is disposed' }
    });
    expect(g.calls()).toBe(0);
    expect(c.getState().loading).toBe(false);
  });
});

describe('a failed load maps to an error outcome and never rejects', () => {
  const run = async (thrown: unknown): Promise<ModelLoadOutcome> => {
    const bad: ModelLoader = {
      kind: 'g',
      parse: () => {
        throw thrown;
      }
    };
    const c = createModelPreviewController({ createRenderer: gl, loaders: [bad] });
    c.bindCanvas(canvas());
    const out = await c.controls.setSource(src(1));
    c.dispose();
    return out;
  };

  it('keeps a ModelParseError code, its message, and the original as cause', async () => {
    const err = new ModelParseError('E_MODEL_EMPTY', 'nothing to show');
    const out = await run(err);
    expect(out).toStrictEqual({ ok: false, error: { code: 'E_MODEL_EMPTY', message: 'nothing to show', cause: err } });
  });

  it('falls back to E_MODEL_PARSE for a plain Error', async () => {
    const err = new Error('plain');
    expect(await run(err)).toStrictEqual({ ok: false, error: { code: 'E_MODEL_PARSE', message: 'plain', cause: err } });
  });

  it('falls back to E_MODEL_PARSE and String(err) for a thrown non-Error, and ignores a non-string code', async () => {
    expect(await run('just text')).toStrictEqual({
      ok: false,
      error: { code: 'E_MODEL_PARSE', message: 'just text', cause: 'just text' }
    });
    const odd = { code: 5, toString: () => 'odd' };
    expect(await run(odd)).toMatchObject({ ok: false, error: { code: 'E_MODEL_PARSE', message: 'odd' } });
  });

  it('a null throw still maps (no property read on null)', async () => {
    expect(await run(null)).toStrictEqual({
      ok: false,
      error: { code: 'E_MODEL_PARSE', message: 'null', cause: null }
    });
  });
});

/** Minimal binary STL, one triangle (10 × 20). */
function stl(): Uint8Array {
  const buf = new ArrayBuffer(84 + 50);
  const dv = new DataView(buf);
  dv.setUint32(80, 1, true);
  const v = [0, 0, 0, 10, 0, 0, 0, 20, 0];
  v.forEach((n, i) => dv.setFloat32(96 + i * 4, n, true));
  return new Uint8Array(buf);
}

describe('the package index exports the outcome types', () => {
  // builds a full ts program; slow under load
  it('ModelLoadOutcome and ModelPreviewError are exported names of the entry point', () => {
    const entry = fileURLToPath(new URL('../index.ts', import.meta.url));
    const program = ts.createProgram([entry], {
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler
    });
    const checker = program.getTypeChecker();
    const sf = program.getSourceFile(entry)!;
    const names = checker.getExportsOfModule(checker.getSymbolAtLocation(sf)!).map((s) => s.name);
    expect(names).toContain('ModelLoadOutcome');
    expect(names).toContain('ModelPreviewError');
    const error: ExportedError = { code: 'E_X', message: 'x' };
    const out: ExportedOutcome = { ok: false, error };
    expect(out).toStrictEqual({ ok: false, error: { code: 'E_X', message: 'x' } });
  }, 30_000);
});
