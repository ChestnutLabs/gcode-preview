// @vitest-environment happy-dom
/**
 * The SDK null rule on the React `<ModelViewer>` props: null at mount = the default (omitted), null after
 * mount = keep the current value; `buildVolume` / `renderScope` null is meaningful and passes through.
 * The portable cases run through the real component; the spy cases pin the literal controller calls.
 */
import { describe, expect, it } from 'vitest';
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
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
import { ModelViewer, type ModelViewerHandle, type ModelViewerProps } from '../model/index';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const settle = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  });
};

runModelNullPropSuite(
  'react <ModelViewer>',
  { describe, it, expect },
  {
    async mountComponent(initial) {
      const gl = makeModelRecordingGL();
      const handle = createRef<ModelViewerHandle>();
      const render = (props: Record<string, unknown>) =>
        createElement(ModelViewer, {
          ref: handle,
          createRenderer: gl.createRenderer,
          createControls: MODEL_STUB_CONTROLS,
          ...props
        } as ModelViewerProps);
      let current = { ...initial };
      const host = document.createElement('div');
      document.body.appendChild(host);
      const root = createRoot(host);
      await act(async () => {
        root.render(render(current));
      });
      const instance: ModelComponentInstance = {
        get controls() {
          return handle.current!.controls;
        },
        getState: () => handle.current!.state,
        onEvent: (cb) => handle.current!.onEvent(cb),
        dispose: async () => {
          await act(async () => {
            root.unmount();
          });
          host.remove();
        },
        settle,
        drawn: () => gl.drawn(),
        snapshot: () => ({ ...gl.snapshot(), backgroundHex: gl.backgroundHex() }),
        setProps: async (patch) => {
          current = { ...current, ...patch };
          await act(async () => {
            root.render(render(current));
          });
        }
      };
      return instance;
    }
  }
);

describe('react <ModelViewer> — null after mount calls nothing on the controller', () => {
  it('a real value then null: no controls call for any guarded prop (the current value stays)', async () => {
    const gl = makeModelRecordingGL();
    const handle = createRef<ModelViewerHandle>();
    const render = (props: Record<string, unknown>) =>
      createElement(ModelViewer, {
        ref: handle,
        source: makeStlModelSource(),
        createRenderer: gl.createRenderer,
        createControls: MODEL_STUB_CONTROLS,
        ...props
      } as ModelViewerProps);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const first = {
      view: 'top',
      background: '#00ff00',
      interactionQuality: 'off',
      theme: { gridOpacity: 0.5 },
      cameraFov: 40,
      pixelRatio: 1,
      showVolumeCage: false
    };
    await act(async () => {
      root.render(render(first));
    });
    await settle();
    const pose = handle.current!.controls.getCameraState()!;
    await act(async () => {
      root.render(render({ ...first, cameraState: pose }));
    });
    await settle();
    const controls = handle.current!.controls as unknown as Record<string, (...a: unknown[]) => unknown>;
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
    await act(async () => {
      root.render(render(modelNullProps()));
    });
    await settle();
    expect(calls).toEqual([]);
    await act(async () => {
      root.unmount();
    });
    host.remove();
  });
});

describe('react <ModelViewer> — source undefined never reaches the effect (the destructure default is null)', () => {
  it('source={undefined} and source={null} both load nothing and raise no error', async () => {
    for (const source of [undefined, null]) {
      const gl = makeModelRecordingGL();
      const handle = createRef<ModelViewerHandle>();
      const host = document.createElement('div');
      document.body.appendChild(host);
      const root = createRoot(host);
      await act(async () => {
        root.render(
          createElement(ModelViewer, {
            ref: handle,
            source,
            createRenderer: gl.createRenderer,
            createControls: MODEL_STUB_CONTROLS
          } as ModelViewerProps)
        );
      });
      await settle();
      expect(handle.current!.state.error).toBeNull();
      expect(handle.current!.state.loading).toBe(false);
      expect(handle.current!.state.ready).toBe(false);
      await act(async () => {
        root.unmount();
      });
      host.remove();
    }
  });
});
