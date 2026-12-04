// @vitest-environment happy-dom
/**
 * #634: the renderer-options parity case run against `createPreviewController` itself (the surface every adapter
 * wraps), plus the exported key list: its literal contents, its freeze, and its `/testing` export.
 */
import { describe, expect, it } from 'vitest';
import { createPreviewController } from '../index';
import * as testing from '../testing';
import {
  PREVIEW_RENDERER_OPTION_KEYS,
  SuiteStubWorker,
  makeSuiteStubGL,
  runRendererOptionsSuite,
  type RendererOptionsHarness
} from '../testing';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

const controllerHarness: RendererOptionsHarness = {
  create(rendererOptions) {
    const canvas = document.createElement('canvas');
    const c = createPreviewController({
      createWorker: () => new SuiteStubWorker(),
      renderer: {
        createRenderer: () => makeSuiteStubGL(canvas),
        scheduleFrame: (cb) => cb(),
        ...rendererOptions
      }
    });
    c.bindCanvas(canvas);
    return {
      parse: (bytes) => c.parse(bytes),
      getState: () => c.getState(),
      controls: c.controls,
      settle,
      dispose: () => c.dispose()
    };
  }
};

runRendererOptionsSuite({ describe, it, expect }, controllerHarness);

describe('PREVIEW_RENDERER_OPTION_KEYS (#634)', () => {
  it('lists the pass-through renderer options, literally and in order', () => {
    expect([...PREVIEW_RENDERER_OPTION_KEYS]).toEqual([
      'mode',
      'adjacentLayers',
      'ghostOpacity',
      'geometryConcurrency',
      'geometryMemoryBudgetBytes',
      'createGeometryWorker',
      'createRenderer',
      'scheduleFrame',
      'chunksPerTick'
    ]);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(PREVIEW_RENDERER_OPTION_KEYS)).toBe(true);
    expect(() => (PREVIEW_RENDERER_OPTION_KEYS as unknown as string[]).push('x')).toThrow(TypeError);
  });

  it('the runner registers one case per probed key, and skips only chunksPerTick (construct-only)', () => {
    const names: string[] = [];
    runRendererOptionsSuite(
      {
        describe: (_name, fn) => fn(),
        it: (name) => {
          names.push(name);
        },
        expect
      },
      controllerHarness
    );
    expect(names).toEqual([
      'mode',
      'adjacentLayers',
      'ghostOpacity',
      'geometryConcurrency',
      'geometryMemoryBudgetBytes',
      'createGeometryWorker',
      'createRenderer',
      'scheduleFrame'
    ]);
  });

  it('a worker count from a build that never ran fails loudly, never as a pass or a bare 0', async () => {
    // A 3D renderer that can't start makes no worker either: the probes must say so, not read the 0 as a result.
    const neverBuilds: RendererOptionsHarness = {
      create: (opts) =>
        controllerHarness.create({
          createRenderer: () => {
            throw new Error('no WebGL in this harness');
          },
          ...opts
        })
    };
    const cases = new Map<string, () => Promise<void> | void>();
    runRendererOptionsSuite(
      { describe: (_name, fn) => fn(), it: (name, fn) => void cases.set(name, fn), expect },
      neverBuilds
    );
    for (const key of ['geometryConcurrency', 'createGeometryWorker']) {
      await expect(Promise.resolve().then(() => cases.get(key)!())).rejects.toThrow(
        'suite: the 3D build never finished, so the worker count proves nothing'
      );
    }
  }, 60_000); // the probes wait out their bounded settle loop for a build that never comes

  it('is exported from /testing with the suite runner', () => {
    expect(testing.PREVIEW_RENDERER_OPTION_KEYS).toBe(PREVIEW_RENDERER_OPTION_KEYS);
    expect(typeof testing.runRendererOptionsSuite).toBe('function');
  });
});
