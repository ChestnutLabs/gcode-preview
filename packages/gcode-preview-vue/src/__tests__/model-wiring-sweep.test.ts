// @vitest-environment happy-dom
/**
 * Mutation-sweep triage for the `/model` adapter (survivors of the 2026-11 base sweep): runtime props cleared
 * to undefined apply nothing, the canvas style, the component name, and the composable's handle identity,
 * read-only state and scope behaviour. Literal expected values throughout.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, effectScope, h, nextTick, reactive, ref } from 'vue';
import { ModelViewer, useModelViewer, type ModelViewerHandle } from '../model/index';
import { MODEL_STUB_CONTROLS, MODEL_STUB_GL } from '@chestnutlabs/gcode-model-renderer/testing';
import { fire, log, reset } from './spy-model';

const controllers: Array<{ controls: unknown; raw: unknown; onEvent: unknown }> = [];

vi.mock('@chestnutlabs/gcode-model-renderer', async (importOriginal) => {
  const spy = await import('./spy-model');
  const wrapped = spy.wrapModel(await importOriginal<typeof import('@chestnutlabs/gcode-model-renderer')>());
  const make = wrapped.createModelPreviewController;
  return {
    ...wrapped,
    createModelPreviewController: (options?: Parameters<typeof make>[0]) => {
      const c = make(options);
      controllers.push(c as never);
      return c;
    }
  };
});

const settle = async (): Promise<void> => {
  await nextTick();
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};

type Props = Record<string, unknown>;

async function mount(initial: Props = {}) {
  const props = reactive<Props>({ createRenderer: MODEL_STUB_GL, createControls: MODEL_STUB_CONTROLS, ...initial });
  const comp = ref<{ viewer: ModelViewerHandle } | null>(null);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = createApp({ render: () => h(ModelViewer, { ref: comp, ...props } as never) });
  app.mount(host);
  await settle();
  return {
    comp,
    host,
    async set(patch: Props) {
      Object.assign(props, patch);
      await settle();
    },
    async unmount() {
      app.unmount();
      await settle();
      host.remove();
    }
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

describe('<ModelViewer> (vue) sweep', () => {
  it('source, renderScope and buildVolume cleared to undefined apply nothing (only null clears)', async () => {
    const m = await mount({
      source: { kind: 'stl', bytes: new Uint8Array(2) },
      renderScope: { plateId: 1 },
      buildVolume: { x: 1, y: 2, z: 3 }
    });
    log.length = 0;
    await m.set({ source: undefined, renderScope: undefined, buildVolume: undefined });
    expect(log).toEqual([]);
    await m.set({ source: null });
    expect(log).toEqual([]);
    await m.unmount();
  });

  it('the canvas fills its host and is not touch-scrolled', async () => {
    const m = await mount();
    const canvas = m.host.querySelector('canvas')!;
    expect(canvas.style.width).toBe('100%');
    expect(canvas.style.height).toBe('100%');
    expect(canvas.style.display).toBe('block');
    expect(canvas.getAttribute('style')).toContain('touch-action: none');
    await m.unmount();
  });

  it('the component is named ModelViewer', () => {
    expect((ModelViewer as { name?: string }).name).toBe('ModelViewer');
  });
});

describe('useModelViewer (vue) sweep: handle identity, state and scope', () => {
  it('setSource, controls, raw and onEvent are the controller own members, not copies', () => {
    const scope = effectScope();
    const handle = scope.run(() =>
      useModelViewer({ createRenderer: MODEL_STUB_GL, createControls: MODEL_STUB_CONTROLS })
    )!;
    const c = controllers[0] as unknown as { controls: { setSource: unknown } };
    expect(handle.controls).toBe(c.controls);
    expect(handle.raw).toBe(controllers[0].raw);
    expect(handle.onEvent).toBe(controllers[0].onEvent);
    scope.stop();
  });

  it('state is read-only to the consumer; onEvent subscribes', () => {
    const scope = effectScope();
    const handle = scope.run(() =>
      useModelViewer({ createRenderer: MODEL_STUB_GL, createControls: MODEL_STUB_CONTROLS })
    )!;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const st = handle.state as unknown as Record<string, unknown>;
    const key = Object.keys(st)[0]!;
    const before = st[key];
    st[key] = 'hacked';
    expect(st[key]).toBe(before);
    expect(warn).toHaveBeenCalled(); // Vue's readonly proxy refuses the write and says so
    warn.mockRestore();
    const seen: unknown[] = [];
    handle.onEvent((e) => seen.push(e));
    fire({ type: 'context-lost' });
    expect(seen).toEqual([{ type: 'context-lost' }]);
    scope.stop();
  });

  it('outside any effect scope it registers no disposer (no Vue warning); inside one it disposes on stop', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bare = useModelViewer({ createRenderer: MODEL_STUB_GL, createControls: MODEL_STUB_CONTROLS });
    expect(warn).not.toHaveBeenCalled();
    bare.dispose();
    warn.mockRestore();
    reset();
    const scope = effectScope();
    scope.run(() => useModelViewer({ createRenderer: MODEL_STUB_GL, createControls: MODEL_STUB_CONTROLS }));
    expect(calls('ctl.dispose')).toEqual([]);
    scope.stop();
    expect(calls('ctl.dispose')).toEqual(['ctl.dispose()']);
  });
});
