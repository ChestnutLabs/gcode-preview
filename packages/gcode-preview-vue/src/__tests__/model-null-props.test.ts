// @vitest-environment happy-dom
/**
 * The SDK null rule on the Vue `<ModelViewer>` props: null at mount = the default (omitted), null after
 * mount = keep the current value; `buildVolume` / `renderScope` null is meaningful and passes through.
 */
import { describe, expect, it } from 'vitest';
import { createApp, h, nextTick, reactive, ref } from 'vue';
import {
  makeModelRecordingGL,
  MODEL_STUB_CONTROLS,
  makeStlModelSource,
  MODEL_NULLABLE_PROP_SETTERS,
  modelNullProps,
  REQUIRED_MODEL_NULLABLE_PROPS,
  runModelNullPropSuite,
  type ModelComponentInstance
} from '@chestnutlabs/gcode-model-renderer/testing';
import { ModelViewer, useModelViewer } from '../model/index';

const settle = async (): Promise<void> => {
  await nextTick();
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

function mount(initial: Record<string, unknown>) {
  const gl = makeModelRecordingGL();
  const props = reactive<Record<string, unknown>>({ ...initial });
  const comp = ref<{ viewer: ReturnType<typeof useModelViewer> } | null>(null);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = createApp({
    render: () =>
      h(ModelViewer, {
        ref: comp,
        ...props,
        createRenderer: gl.createRenderer,
        createControls: MODEL_STUB_CONTROLS
      } as never)
  });
  app.mount(host);
  return { gl, props, comp, app, host };
}

runModelNullPropSuite(
  'vue <ModelViewer>',
  { describe, it, expect },
  {
    async mountComponent(initial) {
      const m = mount(initial);
      await settle();
      const instance: ModelComponentInstance = {
        get controls() {
          return m.comp.value!.viewer.controls;
        },
        getState: () => m.comp.value!.viewer.state,
        onEvent: (cb) => m.comp.value!.viewer.onEvent(cb),
        dispose: () => {
          m.app.unmount();
          m.host.remove();
        },
        settle,
        drawn: () => m.gl.drawn(),
        snapshot: () => ({ ...m.gl.snapshot(), backgroundHex: m.gl.backgroundHex() }),
        setProps: async (patch) => {
          Object.assign(m.props, patch);
          await settle();
        }
      };
      return instance;
    }
  }
);

describe('vue <ModelViewer> — null after mount calls nothing on the controller', () => {
  it('a real value then null: no controls call for any guarded prop (the current value stays)', async () => {
    const m = mount({
      source: makeStlModelSource(),
      view: 'top',
      background: '#00ff00',
      interactionQuality: 'off',
      theme: { gridOpacity: 0.5 },
      cameraFov: 40,
      pixelRatio: 1,
      showVolumeCage: false
    });
    await settle();
    const controls = m.comp.value!.viewer.controls as unknown as Record<string, (...a: unknown[]) => unknown>;
    m.props.cameraState = m.comp.value!.viewer.controls.getCameraState();
    await settle();
    const calls: string[] = [];
    const spied: string[] = [];
    for (const prop of REQUIRED_MODEL_NULLABLE_PROPS) {
      const name = MODEL_NULLABLE_PROP_SETTERS[prop];
      spied.push(name);
      const orig = controls[name]!.bind(controls);
      controls[name] = (...a: unknown[]) => {
        calls.push(name);
        return orig(...a);
      };
    }
    expect(spied).toEqual([
      'setView',
      'setCameraState',
      'setBackground',
      'setInteractionQuality',
      'setTheme',
      'setCameraFov',
      'setPixelRatio',
      'setBuildVolumeCage'
    ]);
    Object.assign(m.props, modelNullProps());
    await settle();
    expect(calls).toEqual([]);
    m.app.unmount();
    m.host.remove();
  });
});
