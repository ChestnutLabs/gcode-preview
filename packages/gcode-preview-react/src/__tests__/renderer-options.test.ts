// @vitest-environment happy-dom
/**
 * #634: every pass-through renderer option reaches the renderer through React, on both public surfaces:
 * `<GcodePreview rendererOptions>` and `useGcodePreview({ renderer })`.
 */
import { describe, expect, it } from 'vitest';
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  PREVIEW_RENDERER_OPTION_KEYS,
  SuiteStubWorker,
  makeSuiteStubGL,
  runRendererOptionsSuite,
  type PreviewRendererOptionKey,
  type RendererOptionsInstance
} from '@chestnutlabs/gcode-preview-core/testing';
import {
  GcodePreview,
  useGcodePreview,
  type GcodePreviewHandle,
  type GcodePreviewProps,
  type UseGcodePreviewOptions
} from '../index';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

// The component's `rendererOptions` type takes exactly the listed keys: a key it drops or adds fails to compile.
type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const typedKeys: SameKeys<keyof NonNullable<GcodePreviewProps['rendererOptions']>, PreviewRendererOptionKey> = true;

const settle = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  });
};

async function render(node: () => ReturnType<typeof createElement>): Promise<Root> {
  const host = document.body.appendChild(document.createElement('div'));
  let root: Root | null = null;
  await act(async () => {
    root = createRoot(host);
    root.render(node());
  });
  return root as unknown as Root;
}

function instance(latest: () => GcodePreviewHandle, root: Root): RendererOptionsInstance {
  return {
    parse: async (bytes) => {
      let out: unknown;
      await act(async () => {
        out = await latest().parse(bytes);
      });
      return out;
    },
    getState: () => latest().state,
    get controls() {
      return latest().controls;
    },
    settle,
    dispose: async () => {
      await act(async () => root.unmount());
    }
  };
}

describe('react <GcodePreview rendererOptions>', () => {
  it('types rendererOptions with exactly the listed keys', () => {
    expect(typedKeys).toBe(true);
    expect(PREVIEW_RENDERER_OPTION_KEYS.length).toBe(9);
  });
  runRendererOptionsSuite(
    { describe, it, expect },
    {
      async create(rendererOptions, ir) {
        const canvas = document.createElement('canvas');
        const ref = createRef<GcodePreviewHandle>();
        const root = await render(() =>
          createElement(GcodePreview, {
            ref,
            createWorker: () => new SuiteStubWorker(undefined, ir),
            rendererOptions: {
              createRenderer: () => makeSuiteStubGL(canvas),
              scheduleFrame: (f: () => void) => f(),
              ...rendererOptions
            }
          })
        );
        return instance(() => ref.current as GcodePreviewHandle, root);
      }
    }
  );
});

function Probe(props: { options: UseGcodePreviewOptions; grab: (h: GcodePreviewHandle) => void }) {
  const preview = useGcodePreview(props.options);
  props.grab(preview);
  return createElement('canvas', { ref: preview.canvasRef });
}

describe('react useGcodePreview({ renderer })', () => {
  runRendererOptionsSuite(
    { describe, it, expect },
    {
      async create(rendererOptions, ir) {
        const canvas = document.createElement('canvas');
        let handle: GcodePreviewHandle | null = null;
        const options: UseGcodePreviewOptions = {
          createWorker: () => new SuiteStubWorker(undefined, ir),
          renderer: {
            createRenderer: () => makeSuiteStubGL(canvas),
            scheduleFrame: (cb) => cb(),
            ...rendererOptions
          }
        };
        const root = await render(() =>
          createElement(Probe, {
            options,
            grab: (h) => {
              handle = h;
            }
          })
        );
        return instance(() => handle as GcodePreviewHandle, root);
      }
    }
  );
});
