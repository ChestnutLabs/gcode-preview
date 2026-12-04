// @vitest-environment happy-dom
/** #613: the `plate` attribute reads only a whole number >= 0; bad markup is ignored, never thrown. */
import { describe, expect, it } from 'vitest';
import { SuiteStubWorker, makeSuiteStubGL } from '@chestnutlabs/gcode-preview-core/testing';
import { type GcodePreviewElement, defineGcodePreview } from '../index';

describe('<gcode-preview plate> (#613)', () => {
  it('ignores a plate attribute that is not a whole number >= 0', async () => {
    defineGcodePreview();
    const canvas = document.createElement('canvas');
    const el = document.createElement('gcode-preview') as GcodePreviewElement;
    el.createWorker = () => new SuiteStubWorker();
    el.quality = 'lines';
    el.retainSource = 'copy';
    el.rendererOptions = { createRenderer: () => makeSuiteStubGL(canvas), scheduleFrame: (f) => f(), chunksPerTick: 8 };
    document.body.appendChild(el);
    el.source = new Uint8Array(1_000);
    await new Promise((r) => setTimeout(r, 20));
    SuiteStubWorker.plates.length = 0;
    for (const bad of ['abc', '-1', '1.5', '', ' 2', '1e1']) {
      el.setAttribute('plate', bad);
      expect(el.plate).toBeNull();
    }
    await new Promise((r) => setTimeout(r, 20));
    expect(SuiteStubWorker.plates).toHaveLength(0);
    el.setAttribute('plate', '2');
    expect(el.plate).toBe(2);
    await new Promise((r) => setTimeout(r, 20));
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[2]');
    el.remove();
  });
});
