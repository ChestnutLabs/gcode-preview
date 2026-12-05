// @vitest-environment happy-dom
/** #613 F3: the `plate` PROPERTY throws RangeError for a bad value (as cameraFov/pixelRatio do); markup is lenient. */
import { describe, expect, it } from 'vitest';
import { SuiteStubWorker, makeSuiteStubGL } from '@chestnutlabs/gcode-preview-core/testing';
import { type GcodePreviewElement, defineGcodePreview } from '../index';

function mount(): GcodePreviewElement {
  defineGcodePreview();
  const canvas = document.createElement('canvas');
  const el = document.createElement('gcode-preview') as GcodePreviewElement;
  el.createWorker = () => new SuiteStubWorker();
  el.quality = 'lines';
  el.rendererOptions = { createRenderer: () => makeSuiteStubGL(canvas), scheduleFrame: (f) => f(), chunksPerTick: 8 };
  document.body.appendChild(el);
  return el;
}

describe('<gcode-preview>.plate property (#613 F3)', () => {
  it('throws RangeError for anything but a whole number >= 0 or null, leaving the attribute unchanged', () => {
    const el = mount();
    el.plate = 2;
    for (const bad of [1.5, -1, Number.NaN, Number.POSITIVE_INFINITY, '1', undefined]) {
      expect(() => {
        el.plate = bad as unknown as number;
      }).toThrow(RangeError);
      expect(el.getAttribute('plate')).toBe('2');
    }
    expect(() => {
      el.plate = 1.5;
    }).toThrow('plate must be a whole number >= 0 or null (got 1.5)');
    el.plate = 0;
    expect(el.getAttribute('plate')).toBe('0');
    el.plate = null;
    expect(el.hasAttribute('plate')).toBe(false);
    el.remove();
  });

  it('a bad plate attribute riding a source parses plate-less and throws nothing', async () => {
    const el = mount();
    el.setAttribute('plate', '1.5');
    SuiteStubWorker.plates.length = 0;
    el.source = new Uint8Array(1_000);
    await new Promise((r) => setTimeout(r, 20));
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[null]');
    expect(el.state.parsing).toBe(false);
    expect(el.state.error).toBeNull();
    el.remove();
  });
});
