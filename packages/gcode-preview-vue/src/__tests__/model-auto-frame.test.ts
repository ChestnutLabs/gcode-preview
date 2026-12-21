// @vitest-environment happy-dom
/**
 * `autoFrameOnResize` on the vue `<ModelViewer>`: a mount-time prop that reaches the controller as the literal
 * value. Unset / `null` is the default (not passed at all, and Vue must not cast an absent Boolean prop to
 * `false`); a change after mount does nothing. The controller is the recording stand-in from spy-model.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, reactive } from 'vue';
import { ModelViewer } from '../model/index';
import { MODEL_STUB_CONTROLS, MODEL_STUB_GL } from '@chestnutlabs/gcode-model-renderer/testing';
import { created, log, reset } from './spy-model';

vi.mock('@chestnutlabs/gcode-model-renderer', async (importOriginal) => {
  const spy = await import('./spy-model');
  return spy.wrapModel(await importOriginal<typeof import('@chestnutlabs/gcode-model-renderer')>());
});

const settle = async (): Promise<void> => {
  await nextTick();
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};

async function mount(initial: Record<string, unknown>) {
  const props = reactive<Record<string, unknown>>({
    createRenderer: MODEL_STUB_GL,
    createControls: MODEL_STUB_CONTROLS,
    ...initial
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = createApp({ render: () => h(ModelViewer, { ...props } as never) });
  app.mount(host);
  await settle();
  return {
    async set(patch: Record<string, unknown>) {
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

beforeEach(reset);
afterEach(() => {
  document.body.innerHTML = '';
});

describe('<ModelViewer> (vue) autoFrameOnResize', () => {
  it('false and true at mount reach the controller as the literal value', async () => {
    const off = await mount({ autoFrameOnResize: false });
    expect(created[0]!.options.autoFrameOnResize).toBe(false);
    await off.unmount();
    const on = await mount({ autoFrameOnResize: true });
    expect(created[1]!.options.autoFrameOnResize).toBe(true);
    await on.unmount();
  });

  it('null and unset at mount are the default: the option is not passed', async () => {
    const a = await mount({ autoFrameOnResize: null });
    expect(created[0]!.options).not.toHaveProperty('autoFrameOnResize');
    await a.unmount();
    const b = await mount({});
    expect(created[1]!.options).not.toHaveProperty('autoFrameOnResize');
    await b.unmount();
  });

  it('a change after mount does nothing: no controls call, no second controller', async () => {
    const m = await mount({ autoFrameOnResize: false });
    const before = log.length;
    await m.set({ autoFrameOnResize: true });
    await m.set({ autoFrameOnResize: null });
    expect(log.length).toBe(before);
    expect(created).toHaveLength(1);
    expect(created[0]!.options.autoFrameOnResize).toBe(false);
    await m.unmount();
  });
});
