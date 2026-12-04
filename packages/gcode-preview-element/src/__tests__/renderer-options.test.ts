// @vitest-environment happy-dom
/**
 * #634: every pass-through renderer option reaches the renderer through `<gcode-preview>`'s `rendererOptions`
 * property. The element has no lower-level API of its own: it wraps `createPreviewController`, whose run of the
 * same suite is in gcode-preview-core.
 */
import { describe, expect, it } from 'vitest';
import {
  SuiteStubWorker,
  makeSuiteStubGL,
  runRendererOptionsSuite,
  type PreviewRendererOptionKey
} from '@chestnutlabs/gcode-preview-core/testing';
import { GcodePreviewElement, defineGcodePreview, type ElementRendererOptions } from '../index';

// The `rendererOptions` property takes exactly the listed keys: a key it drops or adds fails to compile.
type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const typedKeys: SameKeys<keyof ElementRendererOptions, PreviewRendererOptionKey> = true;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('<gcode-preview> rendererOptions', () => {
  it('types rendererOptions with exactly the listed keys', () => {
    expect(typedKeys).toBe(true);
  });
  runRendererOptionsSuite(
    { describe, it, expect },
    {
      create(rendererOptions, ir) {
        defineGcodePreview();
        const canvas = document.createElement('canvas');
        const el = document.createElement('gcode-preview') as GcodePreviewElement;
        el.createWorker = () => new SuiteStubWorker(undefined, ir);
        // Construction-time: set before connectedCallback creates the controller.
        el.rendererOptions = {
          createRenderer: () => makeSuiteStubGL(canvas),
          scheduleFrame: (cb) => cb(),
          ...rendererOptions
        };
        document.body.appendChild(el);
        return {
          parse: (bytes) => el.parse(bytes),
          getState: () => el.state,
          controls: el.controls,
          settle,
          dispose: () => el.remove()
        };
      }
    }
  );
});
