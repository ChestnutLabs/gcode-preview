// @vitest-environment happy-dom
/**
 * Mutation-sweep triage (Vue adapter, survivors of the 2026-11 base sweep): construction options that no other
 * test pinned, the 2D-only mount application, watchers cleared to undefined/null, an in-place edited
 * `hiddenFeatureRoles` array, the `ready` payload with real warnings/metadata, the canvas attributes, the
 * component name, and the composable's handle identity / scope behaviour. Literal expected values throughout.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, effectScope, h, shallowReactive, type App } from 'vue';
import { GcodePreview, useGcodePreview, type GcodePreviewHandle } from '../index';
import { StubWorker, makeStubGL, settle } from './helpers';
import { created, fire, log, reset } from './spy-core';

const controllers: Array<{ controls: unknown; raw: unknown; onEvent: unknown }> = [];

vi.mock('@chestnutlabs/gcode-preview-core', async (importOriginal) => {
  const spy = await import('./spy-core');
  const wrapped = spy.wrapCore(await importOriginal<typeof import('@chestnutlabs/gcode-preview-core')>());
  const make = wrapped.createPreviewController;
  return {
    ...wrapped,
    createPreviewController: (options?: Parameters<typeof make>[0]) => {
      const c = make(options);
      controllers.push(c as never);
      return c;
    }
  };
});

type Props = Record<string, unknown>;

async function mount(initial: Props = {}) {
  const { gl } = makeStubGL();
  const state = shallowReactive<Props>({ ...initial });
  let exposed: unknown = null;
  const Parent = defineComponent({
    setup: () => () =>
      h(GcodePreview, {
        ref: (i: unknown) => {
          exposed = i;
        },
        createWorker: () => new StubWorker(),
        rendererOptions: { createRenderer: () => gl, scheduleFrame: (cb: () => void) => cb() },
        ...state
      } as never)
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const app: App = createApp(Parent);
  app.mount(container);
  await settle();
  return {
    container,
    handle: () => (exposed as { preview: GcodePreviewHandle }).preview,
    async set(patch: Props) {
      Object.assign(state, patch);
      await settle();
    },
    unmount: () => app.unmount()
  };
}

const calls = (prefix: string) => log.filter((l) => l.startsWith(prefix));

beforeEach(() => {
  reset();
  controllers.length = 0;
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('<GcodePreview> (vue) sweep: construction options', () => {
  it('qualityMode, progressivePreview, theme, colorMode and tube reach the controller as construction options', async () => {
    const theme = { background: '#101010' };
    const colorMode = { mode: 'single', color: [1, 0, 0] };
    const tube = { radialSegments: 5 };
    const m = await mount({ qualityMode: 'full', progressivePreview: 'hold', theme, colorMode, tube });
    expect(created[0].options.renderer).toMatchObject({
      qualityMode: 'full',
      progressivePreview: 'hold',
      theme: { background: '#101010' },
      colorMode: { mode: 'single', color: [1, 0, 0] },
      tube: { radialSegments: 5 }
    });
    m.unmount();
  });

  it('a null colorMode at mount is the unset default: no throw, option undefined, nothing applied', async () => {
    const m = await mount({ colorMode: null });
    expect(created[0].options.renderer).toMatchObject({ colorMode: undefined });
    expect(log.filter((l) => l.startsWith('setColorMode'))).toEqual([]);
    m.unmount();
  });

  it('rendererOptions pass through and, being spread last, win over the named construction options (mode)', async () => {
    const m = await mount({ renderer: '3d', rendererOptions: { mode: '2d', chunksPerTick: 3 } });
    expect(created[0].options.renderer).toMatchObject({ mode: '2d', chunksPerTick: 3 });
    m.unmount();
  });
});

describe('<GcodePreview> (vue) sweep: 2D-only mount application (#520)', () => {
  const PROPS = { quality: 'lines', cameraMode: 'orthographic', cameraFov: 40, pixelRatio: 2 };

  it('renderer="2d": the four 3D-only props are applied once through controls at mount', async () => {
    const m = await mount({ renderer: '2d', ...PROPS });
    expect(log.filter((l) => /^set(Quality|CameraMode|CameraFov|PixelRatio)\(/.test(l))).toEqual([
      'setQuality("lines")',
      'setCameraMode("orthographic")',
      'setCameraFov(40)',
      'setPixelRatio(2)'
    ]);
    m.unmount();
  });

  it('renderer="3d" (set explicitly): they are construction options only, never re-applied at mount', async () => {
    const m = await mount({ renderer: '3d', ...PROPS });
    expect(log.filter((l) => /^set(Quality|CameraMode|CameraFov|PixelRatio)\(/.test(l))).toEqual([]);
    expect(created[0].options.renderer).toMatchObject(PROPS);
    m.unmount();
  });
});

describe('<GcodePreview> (vue) sweep: watchers', () => {
  it('quality changes after mount reach setQuality', async () => {
    const m = await mount();
    log.length = 0;
    await m.set({ quality: 'lines' });
    expect(log).toEqual(['setQuality("lines")']);
    m.unmount();
  });

  it('cameraMode changes after mount reach setCameraMode', async () => {
    const m = await mount();
    log.length = 0;
    await m.set({ cameraMode: 'orthographic' });
    expect(log).toEqual(['setCameraMode("orthographic")']);
    m.unmount();
  });

  it('colorMode / qualityMode / progressivePreview / cameraMode set to undefined or null apply nothing', async () => {
    const m = await mount({
      colorMode: { mode: 'single', color: [0, 0, 1] },
      qualityMode: 'full',
      progressivePreview: 'off',
      cameraMode: 'orthographic'
    });
    log.length = 0;
    await m.set({ colorMode: undefined, qualityMode: undefined, progressivePreview: undefined, cameraMode: undefined });
    // cameraMode has a prop default ('perspective'), so undefined re-applies that default, nothing else.
    expect(log).toEqual(['setCameraMode("perspective")']);
    log.length = 0;
    await m.set({ colorMode: null, qualityMode: null, progressivePreview: null, cameraMode: null });
    expect(log).toEqual([]);
    m.unmount();
  });

  it('colorMode cleared to null sends nothing; a real value after the clear is sent', async () => {
    const m = await mount({ colorMode: { mode: 'single', color: [0, 0, 1] } });
    log.length = 0;
    await m.set({ colorMode: null });
    expect(calls('setColorMode')).toEqual([]);
    await m.set({ colorMode: { mode: 'single', color: [1, 0, 0] } });
    expect(calls('setColorMode')).toEqual(['setColorMode({"mode":"single","color":[1,0,0]})']);
    m.unmount();
  });

  it('theme cleared to null sends nothing; a real value after the clear is sent', async () => {
    const m = await mount({ theme: { background: '#000' } });
    log.length = 0;
    await m.set({ theme: null });
    expect(calls('setTheme')).toEqual([]);
    await m.set({ theme: { background: '#fff' } });
    expect(calls('setTheme')).toEqual(['setTheme({"background":"#fff"})']);
    m.unmount();
  });

  it('buildVolume cleared to null sends nothing; a real value after the clear is sent', async () => {
    const m = await mount({ buildVolume: { x: 1, y: 2, z: 3 } });
    log.length = 0;
    await m.set({ buildVolume: null });
    expect(calls('setBuildVolume')).toEqual([]);
    await m.set({ buildVolume: { x: 4, y: 5, z: 6 } });
    expect(calls('setBuildVolume')).toEqual(['setBuildVolume({"x":4,"y":5,"z":6})']);
    m.unmount();
  });

  it('hiddenFeatureRoles: an array edited in place, then replaced, is diffed against the roles actually sent', async () => {
    const roles = ['skirt'];
    const m = await mount({ hiddenFeatureRoles: roles });
    expect(calls('setFeatureRoleVisible')).toEqual(['setFeatureRoleVisible("skirt",false)']);
    roles.push('brim'); // in place: the watcher does not fire, nothing is sent for brim
    log.length = 0;
    await m.set({ hiddenFeatureRoles: ['brim'] });
    expect(log).toEqual(['setFeatureRoleVisible("skirt",true)', 'setFeatureRoleVisible("brim",false)']);
    m.unmount();
  });
});

describe('<GcodePreview> (vue) sweep: ready payload, canvas, name', () => {
  it('ready carries the literal warnings and metadata of the parse-complete event', async () => {
    const got: unknown[] = [];
    const m = await mount({ onReady: (e: unknown) => got.push(e) });
    const warnings = [{ code: 'W1', message: 'careful' }];
    const metadata = { slicer: 'prusa' };
    fire({ type: 'parse-complete', segments: 1, layers: 1, complete: true, capabilities: {}, warnings, metadata });
    expect(got).toStrictEqual([
      {
        segments: 1,
        layers: 1,
        complete: true,
        capabilities: {},
        warnings: [{ code: 'W1', message: 'careful' }],
        metadata: { slicer: 'prusa' }
      }
    ]);
    m.unmount();
  });

  it('the canvas fills its host, is focusable, and is labelled', async () => {
    const m = await mount();
    const canvas = m.container.querySelector('canvas')!;
    expect(canvas.style.width).toBe('100%');
    expect(canvas.style.height).toBe('100%');
    expect(canvas.style.display).toBe('block');
    expect(canvas.getAttribute('style')).toContain('touch-action: none');
    expect(canvas.getAttribute('tabindex')).toBe('0');
    expect(canvas.getAttribute('aria-label')).toBe('3D G-code toolpath preview');
    m.unmount();
  });

  it('the component is named GcodePreview', () => {
    expect((GcodePreview as { name?: string }).name).toBe('GcodePreview');
  });
});

describe('useGcodePreview (vue) sweep: handle identity and scope', () => {
  it('controls, raw and onEvent are the controller own members, not copies', async () => {
    const m = await mount();
    const h2 = m.handle();
    expect(h2.controls).toBe(controllers[0].controls);
    expect(h2.raw).toBe(controllers[0].raw);
    expect(h2.onEvent).toBe(controllers[0].onEvent);
    m.unmount();
  });

  it('outside any effect scope it registers no disposer (no Vue warning); inside one it disposes on stop', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bare = useGcodePreview();
    expect(warn).not.toHaveBeenCalled();
    bare.dispose();
    warn.mockRestore();
    reset();
    const scope = effectScope();
    scope.run(() => useGcodePreview());
    expect(calls('ctl.dispose')).toEqual([]);
    scope.stop();
    expect(calls('ctl.dispose')).toEqual(['ctl.dispose()']);
  });
});
