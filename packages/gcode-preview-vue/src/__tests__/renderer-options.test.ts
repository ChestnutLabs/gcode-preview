// @vitest-environment happy-dom
/**
 * #634: every pass-through renderer option reaches the renderer through Vue, on both public surfaces:
 * `<GcodePreview :renderer-options>` and `useGcodePreview({ renderer })`.
 */
import { describe, expect, it } from 'vitest';
import { createApp, defineComponent, effectScope, h, nextTick, ref } from 'vue';
import {
  SuiteStubWorker,
  makeSuiteStubGL,
  runRendererOptionsSuite,
  type PreviewRendererOptionKey
} from '@chestnutlabs/gcode-preview-core/testing';
import type { GcodePreviewControls, GcodePreviewState } from '@chestnutlabs/gcode-preview-core';
import { GcodePreview, useGcodePreview } from '../index';

// The component's `rendererOptions` prop takes exactly the listed keys: a key it drops or adds fails to compile.
type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type VueRendererOptions = NonNullable<InstanceType<typeof GcodePreview>['$props']['rendererOptions']>;
const typedKeys: SameKeys<keyof VueRendererOptions, PreviewRendererOptionKey> = true;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  await nextTick();
};

describe('vue <GcodePreview :renderer-options>', () => {
  it('types rendererOptions with exactly the listed keys', () => {
    expect(typedKeys).toBe(true);
  });
  runRendererOptionsSuite(
    { describe, it, expect },
    {
      async create(rendererOptions, ir) {
        const canvas = document.createElement('canvas');
        const comp = ref<{
          preview: {
            state: GcodePreviewState;
            controls: GcodePreviewControls;
            parse(bytes: Uint8Array): Promise<unknown>;
          };
        } | null>(null);
        const container = document.body.appendChild(document.createElement('div'));
        const app = createApp(
          defineComponent({
            setup: () => () =>
              h(GcodePreview, {
                ref: comp,
                createWorker: () => new SuiteStubWorker(undefined, ir),
                rendererOptions: {
                  createRenderer: () => makeSuiteStubGL(canvas),
                  scheduleFrame: (f: () => void) => f(),
                  ...rendererOptions
                }
              })
          })
        );
        app.mount(container);
        await settle();
        const preview = () => comp.value!.preview;
        return {
          parse: (bytes) => preview().parse(bytes),
          getState: () => preview().state,
          get controls() {
            return preview().controls;
          },
          settle,
          dispose: () => {
            app.unmount();
            container.remove();
          }
        };
      }
    }
  );
});

describe('vue useGcodePreview({ renderer })', () => {
  runRendererOptionsSuite(
    { describe, it, expect },
    {
      async create(rendererOptions, ir) {
        const canvas = document.createElement('canvas');
        const scope = effectScope();
        const preview = scope.run(() =>
          useGcodePreview({
            createWorker: () => new SuiteStubWorker(undefined, ir),
            renderer: {
              createRenderer: () => makeSuiteStubGL(canvas),
              scheduleFrame: (cb) => cb(),
              ...rendererOptions
            }
          })
        )!;
        preview.canvasRef.value = canvas;
        await nextTick();
        return {
          parse: (bytes) => preview.parse(bytes),
          getState: () => preview.state,
          controls: preview.controls,
          settle,
          dispose: () => scope.stop()
        };
      }
    }
  );
});
