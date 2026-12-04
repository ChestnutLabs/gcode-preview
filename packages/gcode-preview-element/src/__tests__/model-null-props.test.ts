// @vitest-environment happy-dom
/**
 * The SDK null rule on the `<gcode-model-viewer>` properties: null before connect = the default,
 * null after = keep the current value; `buildVolume` / `renderScope` null is meaningful and passes through.
 */
import { describe, expect, it } from 'vitest';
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
import { GcodeModelViewerElement, defineGcodeModelViewer } from '../model/index';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

function make(gl: ReturnType<typeof makeModelRecordingGL>): GcodeModelViewerElement {
  defineGcodeModelViewer();
  const el = document.createElement('gcode-model-viewer') as GcodeModelViewerElement;
  el.createRenderer = gl.createRenderer;
  el.createControls = MODEL_STUB_CONTROLS;
  return el;
}

const assign = (el: GcodeModelViewerElement, props: Record<string, unknown>): void => {
  for (const [k, v] of Object.entries(props)) (el as unknown as Record<string, unknown>)[k] = v;
};

runModelNullPropSuite(
  'element <gcode-model-viewer>',
  { describe, it, expect },
  {
    async mountComponent(initial) {
      const gl = makeModelRecordingGL();
      const el = make(gl);
      assign(el, initial);
      document.body.appendChild(el);
      await settle();
      const instance: ModelComponentInstance = {
        get controls() {
          return el.controls;
        },
        getState: () => el.state,
        onEvent: (cb) => {
          const types = ['ready', 'error'];
          const subs = types.map((t) => {
            const fn = (e: Event) => cb({ type: t, ...(e as CustomEvent).detail } as never);
            el.addEventListener(t, fn);
            return () => el.removeEventListener(t, fn);
          });
          return () => subs.forEach((f) => f());
        },
        dispose: () => {
          el.remove();
        },
        settle,
        drawn: () => gl.drawn(),
        snapshot: () => ({ ...gl.snapshot(), backgroundHex: gl.backgroundHex() }),
        setProps: async (patch) => {
          assign(el, patch);
          await settle();
        }
      };
      return instance;
    }
  }
);

describe('<gcode-model-viewer> — null after connect calls nothing on the controller', () => {
  it('a real value then null: no controls call for any guarded property (the current value stays)', async () => {
    const gl = makeModelRecordingGL();
    const el = make(gl);
    el.setAttribute('view', 'top');
    el.setAttribute('interaction-quality', 'off');
    assign(el, {
      background: '#00ff00',
      theme: { gridOpacity: 0.5 },
      cameraFov: 40,
      pixelRatio: 1,
      showVolumeCage: false
    });
    document.body.appendChild(el);
    await el.setSource(makeStlModelSource());
    await settle();
    el.cameraState = el.controls.getCameraState();
    const controls = el.controls as unknown as Record<string, (...a: unknown[]) => unknown>;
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
    assign(el, modelNullProps());
    await settle();
    expect(calls).toEqual([]);
    expect(el.showVolumeCage).toBe(false);
    expect(el.background).toBe('#00ff00');
    expect(el.cameraFov).toBe(40);
    expect(el.pixelRatio).toBe(1);
    el.remove();
  });
});
