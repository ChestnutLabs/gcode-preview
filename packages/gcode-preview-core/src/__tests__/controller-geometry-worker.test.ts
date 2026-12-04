// @vitest-environment happy-dom
/**
 * #634: the controller's `renderer.createGeometryWorker` reaches the 3D renderer. The renderer module is mocked
 * with a subclass that records its constructor options, so the forwarded factory (or its absence) is asserted
 * literally for every case: a factory, `null` / `undefined` (the default), `'off'`, and no `Worker` global.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GeometryWorkerLike, GLRendererLike, ToolpathRendererOptions } from '@chestnutlabs/gcode-renderer-three';

const captured: ToolpathRendererOptions[] = [];

vi.mock('@chestnutlabs/gcode-renderer-three', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@chestnutlabs/gcode-renderer-three')>();
  class CapturingRenderer extends mod.ToolpathRenderer {
    constructor(opts: ToolpathRendererOptions) {
      captured.push(opts);
      super(opts);
    }
  }
  return { ...mod, ToolpathRenderer: CapturingRenderer };
});

const { createPreviewController } = await import('../index');
const { SuiteStubWorker, makeSuiteStubGL } = await import('../testing');
const three = await import('@chestnutlabs/gcode-renderer-three');

type RendererOpts = NonNullable<Parameters<typeof createPreviewController>[0]>['renderer'];

const factory = (): GeometryWorkerLike => {
  throw new Error('not built in this test');
};

/** Bind a controller with `renderer` and return the options the 3D renderer was constructed with. */
async function optsFor(renderer: RendererOpts): Promise<ToolpathRendererOptions> {
  captured.length = 0;
  const c = createPreviewController({
    createWorker: () => new SuiteStubWorker(),
    renderer: {
      createRenderer: (canvas) => makeSuiteStubGL(canvas as HTMLCanvasElement) as GLRendererLike,
      scheduleFrame: (cb) => cb(),
      ...renderer
    }
  });
  c.bindCanvas(document.createElement('canvas'));
  await vi.waitFor(() => expect(captured.length).toBe(1));
  expect(c.getState().error).toBeNull();
  c.dispose();
  return captured[0]!;
}

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('renderer.createGeometryWorker reaches the 3D renderer (#634)', () => {
  it('a supplied factory is forwarded as-is, with no Worker global', async () => {
    vi.stubGlobal('Worker', undefined);
    const o = await optsFor({ createGeometryWorker: factory, geometryConcurrency: 2 });
    expect(o.createGeometryWorker).toBe(factory);
    expect(o.geometryConcurrency).toBe(2);
  });

  it('a supplied factory wins over the browser default when Worker exists', async () => {
    vi.stubGlobal('Worker', class {});
    const o = await optsFor({ createGeometryWorker: factory });
    expect(o.createGeometryWorker).toBe(factory);
    expect(o.createGeometryWorker).not.toBe(three.createBrowserGeometryWorker);
  });

  it('null and undefined keep the browser default when Worker exists', async () => {
    vi.stubGlobal('Worker', class {});
    for (const createGeometryWorker of [null, undefined]) {
      const o = await optsFor({ createGeometryWorker });
      expect(o.createGeometryWorker).toBe(three.createBrowserGeometryWorker);
    }
    const unset = await optsFor({});
    expect(unset.createGeometryWorker).toBe(three.createBrowserGeometryWorker);
  });

  it('null and undefined send no factory without a Worker global', async () => {
    vi.stubGlobal('Worker', undefined);
    for (const createGeometryWorker of [null, undefined]) {
      const o = await optsFor({ createGeometryWorker });
      expect(has(o, 'createGeometryWorker')).toBe(false);
    }
  });

  it("'off' sends no factory, even a supplied one with a Worker global", async () => {
    vi.stubGlobal('Worker', class {});
    const o = await optsFor({ createGeometryWorker: factory, geometryConcurrency: 'off' });
    expect(has(o, 'createGeometryWorker')).toBe(false);
    expect(o.geometryConcurrency).toBe('off');
  });

  it('a non-function throws TypeError from createPreviewController, naming the option', () => {
    for (const bad of ['inline', 3, {}, true]) {
      expect(() =>
        createPreviewController({
          createWorker: () => new SuiteStubWorker(),
          renderer: { createGeometryWorker: bad as unknown as () => GeometryWorkerLike }
        })
      ).toThrow(new TypeError(`renderer.createGeometryWorker must be a function or unset (got ${typeof bad})`));
    }
  });

  it('null, undefined and a function construct without throwing', () => {
    for (const ok of [null, undefined, factory]) {
      const c = createPreviewController({
        createWorker: () => new SuiteStubWorker(),
        renderer: { createGeometryWorker: ok }
      });
      expect(c.getState().error).toBeNull();
      c.dispose();
    }
  });
});
