// @vitest-environment happy-dom
/**
 * `<gcode-preview>` `theme` / `colorMode` properties cleared to null: the controls' setters do not accept null, so a
 * cleared property must send NO controls call (only a real value does). Same bug class as the React/Svelte prop guards.
 */
import { describe, expect, it, vi } from 'vitest';
import { SuiteStubWorker, makeSuiteStubGL } from '@chestnutlabs/gcode-preview-core/testing';
import { GcodePreviewElement, defineGcodePreview } from '../index';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

async function connected(): Promise<GcodePreviewElement> {
  defineGcodePreview();
  const canvas = document.createElement('canvas');
  const el = document.createElement('gcode-preview') as GcodePreviewElement;
  el.createWorker = () => new SuiteStubWorker();
  el.quality = 'lines';
  el.rendererOptions = { createRenderer: () => makeSuiteStubGL(canvas), scheduleFrame: (cb) => cb() };
  document.body.appendChild(el);
  await settle();
  return el;
}

const controlsOf = (el: GcodePreviewElement) =>
  (el as unknown as { controller: { controls: { setTheme(v: unknown): void; setColorMode(v: unknown): void } } })
    .controller.controls;

describe('<gcode-preview> null set before connect', () => {
  it('a null colorMode / theme property connects and loads without throwing', async () => {
    defineGcodePreview();
    const canvas = document.createElement('canvas');
    const el = document.createElement('gcode-preview') as GcodePreviewElement;
    el.createWorker = () => new SuiteStubWorker();
    el.quality = 'lines';
    el.rendererOptions = { createRenderer: () => makeSuiteStubGL(canvas), scheduleFrame: (cb) => cb() };
    el.colorMode = null as never;
    el.theme = null as never;
    expect(() => document.body.appendChild(el)).not.toThrow();
    await settle();
    expect(controlsOf(el)).toBeDefined();
    el.remove();
  });
});

describe('<gcode-preview> null-clear guards', () => {
  it('theme set to null sends no setTheme; a real value then applies', async () => {
    const el = await connected();
    const spy = vi.spyOn(controlsOf(el), 'setTheme').mockImplementation(() => undefined);
    el.theme = { background: '#101010' };
    expect(spy.mock.calls).toEqual([[{ background: '#101010' }]]);
    spy.mockClear();
    el.theme = null as never;
    expect(spy.mock.calls).toEqual([]);
    el.theme = { background: '#fff' };
    expect(spy.mock.calls).toEqual([[{ background: '#fff' }]]);
    el.remove();
  });

  it('colorMode set to null sends no setColorMode; a real value then applies', async () => {
    const el = await connected();
    const spy = vi.spyOn(controlsOf(el), 'setColorMode').mockImplementation(() => undefined);
    el.colorMode = { mode: 'single', color: [1, 0, 0] } as never;
    expect(spy.mock.calls).toEqual([[{ mode: 'single', color: [1, 0, 0] }]]);
    spy.mockClear();
    el.colorMode = null as never;
    expect(spy.mock.calls).toEqual([]);
    el.colorMode = { mode: 'single', color: [0, 1, 0] } as never;
    expect(spy.mock.calls).toEqual([[{ mode: 'single', color: [0, 1, 0] }]]);
    el.remove();
  });
});
