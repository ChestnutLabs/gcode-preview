// #634: every pass-through renderer option reaches the renderer through the `.svelte` component's
// `rendererOptions` prop, under ONE svelte major. `vitest` and `svelte` are injected by the leg's
// renderer-options.test.mjs so both are the leg's own install.
import { SuiteStubWorker, makeSuiteStubGL, runRendererOptionsSuite } from '@chestnutlabs/gcode-preview-core/testing';
import GcodePreview from '../../../packages/gcode-preview-svelte/src/GcodePreview.svelte';
import { mountComponent } from './mount-api.mjs';

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

export function registerRendererOptions({ describe, it, expect, svelte, expectedMajor }) {
  describe(`svelte ${expectedMajor}: <GcodePreview rendererOptions>`, () => {
    runRendererOptionsSuite(
      { describe, it, expect },
      {
        create(rendererOptions, ir) {
          const target = document.body.appendChild(document.createElement('div'));
          const handle = mountComponent(svelte, GcodePreview, {
            target,
            props: {
              createWorker: () => new SuiteStubWorker(undefined, ir),
              rendererOptions: {
                createRenderer: (canvas) => makeSuiteStubGL(canvas),
                scheduleFrame: (cb) => cb(),
                ...rendererOptions
              }
            }
          });
          const preview = handle.instance.preview;
          return {
            parse: (bytes) => preview.parse(bytes),
            getState: () => {
              let state;
              preview.state.subscribe((s) => (state = s))();
              return state;
            },
            controls: preview.controls,
            settle,
            dispose: () => {
              handle.destroy();
              target.remove();
            }
          };
        }
      }
    );
  });
}
