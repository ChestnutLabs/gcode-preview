// @vitest-environment happy-dom
/**
 * `autoFrameOnResize` through the SVELTE `/model` adapter's compiler-free surface (`createModelViewer`): the
 * option keeps the camera through a resize when false and re-fits by default. The `.svelte` shell's prop
 * (`autoFrameOnResize ?? undefined`) is not compiled in this suite; the svelte-compat jobs cover that.
 */
import { describe, expect, it } from 'vitest';
import {
  MODEL_STUB_CONTROLS,
  makeModelRecordingGL,
  makeStlModelSource
} from '@chestnutlabs/gcode-model-renderer/testing';
import { createModelViewer } from '../model/index';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

async function resizeAfterLoad(autoFrameOnResize: boolean | undefined) {
  const viewer = createModelViewer({
    createRenderer: makeModelRecordingGL().createRenderer,
    createControls: MODEL_STUB_CONTROLS,
    ...(autoFrameOnResize !== undefined ? { autoFrameOnResize } : {})
  });
  const action = viewer.canvas(document.createElement('canvas'));
  await settle();
  const engine = viewer.raw.viewer()!;
  engine.resize(1200, 400);
  await viewer.setSource(makeStlModelSource());
  const before = engine.getCameraState()!.position;
  engine.resize(375, 700);
  const after = engine.getCameraState()!.position;
  action.destroy();
  viewer.dispose();
  return { before, after };
}

describe('svelte createModelViewer — autoFrameOnResize', () => {
  it('false keeps the camera through a resize', async () => {
    const { before, after } = await resizeAfterLoad(false);
    expect(after).toEqual(before);
  });

  it('true and unset re-fit the model on resize', async () => {
    for (const v of [true, undefined]) {
      const { before, after } = await resizeAfterLoad(v);
      expect(after).not.toEqual(before);
    }
  });
});
