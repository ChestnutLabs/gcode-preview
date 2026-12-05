// @vitest-environment happy-dom
/**
 * `autoFrameOnResize` through `<gcode-model-viewer>`: the `auto-frame-on-resize` attribute + `autoFrameOnResize`
 * property. Absent or anything but `"false"` re-fits the model when the canvas resizes (the default); `"false"`
 * keeps the camera where it is. Read once at connect, so changing it later does nothing.
 */
import { describe, expect, it } from 'vitest';
import {
  MODEL_STUB_CONTROLS,
  makeModelRecordingGL,
  makeStlModelSource
} from '@chestnutlabs/gcode-model-renderer/testing';
import { GcodeModelViewerElement, defineGcodeModelViewer } from '../model/index';

function make(): GcodeModelViewerElement {
  defineGcodeModelViewer();
  const el = document.createElement('gcode-model-viewer') as GcodeModelViewerElement;
  el.createRenderer = makeModelRecordingGL().createRenderer;
  el.createControls = MODEL_STUB_CONTROLS;
  return el;
}

/** Load a model at a wide size, then resize to a narrow one; returns the camera position before and after. */
async function resizeAfterLoad(el: GcodeModelViewerElement) {
  document.body.appendChild(el);
  const viewer = el.raw.viewer()!;
  viewer.resize(1200, 400);
  await el.setSource(makeStlModelSource());
  const before = viewer.getCameraState()!.position;
  viewer.resize(375, 700);
  const after = viewer.getCameraState()!.position;
  return { before, after };
}

describe('<gcode-model-viewer> — auto-frame-on-resize', () => {
  it('absent: the property reads true and a resize re-fits the model', async () => {
    const el = make();
    expect(el.autoFrameOnResize).toBe(true);
    const { before, after } = await resizeAfterLoad(el);
    expect(after).not.toEqual(before);
    el.remove();
  });

  it('auto-frame-on-resize="false" set before connect keeps the camera through a resize', async () => {
    const el = make();
    el.setAttribute('auto-frame-on-resize', 'false');
    expect(el.autoFrameOnResize).toBe(false);
    const { before, after } = await resizeAfterLoad(el);
    expect(after).toEqual(before);
    el.remove();
  });

  it('any other attribute value ("", "true", "0") is the default: still re-fits', async () => {
    for (const v of ['', 'true', '0']) {
      const el = make();
      el.setAttribute('auto-frame-on-resize', v);
      expect(el.autoFrameOnResize).toBe(true);
      const { before, after } = await resizeAfterLoad(el);
      expect(after).not.toEqual(before);
      el.remove();
    }
  });

  it('the property reflects to the attribute and drives the first connect; null keeps the current state', async () => {
    const el = make();
    el.autoFrameOnResize = false;
    expect(el.getAttribute('auto-frame-on-resize')).toBe('false');
    el.autoFrameOnResize = null;
    expect(el.autoFrameOnResize).toBe(false);
    const { before, after } = await resizeAfterLoad(el);
    expect(after).toEqual(before);
    el.remove();

    const on = make();
    on.autoFrameOnResize = true;
    expect(on.getAttribute('auto-frame-on-resize')).toBe('true');
    on.autoFrameOnResize = null; // null at mount = default (true)
    expect(on.autoFrameOnResize).toBe(true);
    on.remove();
  });

  it('is construction-time only: changing the attribute after connect does not change resize behaviour', async () => {
    const el = make();
    document.body.appendChild(el);
    const viewer = el.raw.viewer()!;
    viewer.resize(1200, 400);
    await el.setSource(makeStlModelSource());
    el.setAttribute('auto-frame-on-resize', 'false'); // too late: connected with the default (on)
    const before = viewer.getCameraState()!.position;
    viewer.resize(375, 700);
    expect(viewer.getCameraState()!.position).not.toEqual(before);
    el.remove();
  });

  it('survives a disconnect/reconnect', async () => {
    const el = make();
    el.autoFrameOnResize = false;
    document.body.appendChild(el);
    el.remove();
    const { before, after } = await resizeAfterLoad(el);
    expect(after).toEqual(before);
    el.remove();
  });
});
