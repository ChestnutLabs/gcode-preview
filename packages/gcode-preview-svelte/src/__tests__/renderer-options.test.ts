// @vitest-environment happy-dom
/**
 * #634: every pass-through renderer option reaches the renderer through `createGcodePreview({ renderer })`. The
 * `.svelte` component's `rendererOptions` prop runs the same suite in tools/svelte-compat (both Svelte majors).
 */
import { describe, expect, it } from 'vitest';
import {
  SuiteStubWorker,
  makeSuiteStubGL,
  runRendererOptionsSuite,
  type RendererOptionsInstance
} from '@chestnutlabs/gcode-preview-core/testing';
import { createGcodePreview, type SvelteGcodePreview } from '../index';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

/** Read the current store value the Svelte way (subscribe → capture → unsubscribe). */
function current(preview: SvelteGcodePreview): ReturnType<RendererOptionsInstance['getState']> {
  let value!: ReturnType<RendererOptionsInstance['getState']>;
  preview.state.subscribe((s) => {
    value = s;
  })();
  return value;
}

describe('svelte createGcodePreview({ renderer })', () => {
  runRendererOptionsSuite(
    { describe, it, expect },
    {
      create(rendererOptions, ir) {
        const canvas = document.createElement('canvas');
        const preview = createGcodePreview({
          createWorker: () => new SuiteStubWorker(undefined, ir),
          renderer: {
            createRenderer: () => makeSuiteStubGL(canvas),
            scheduleFrame: (cb) => cb(),
            ...rendererOptions
          }
        });
        const action = preview.canvas(canvas); // `use:preview.canvas`
        return {
          parse: (bytes) => preview.parse(bytes),
          getState: () => current(preview),
          controls: preview.controls,
          settle,
          dispose: () => {
            action.destroy();
            preview.dispose();
          }
        };
      }
    }
  );
});
