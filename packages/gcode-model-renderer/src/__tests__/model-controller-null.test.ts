import { describe, it, expect, vi } from 'vitest';
import type { RenderTargetCanvas } from '@chestnutlabs/gcode-renderer-three';
import type { ModelViewerOptions } from '../model-viewer.js';
import { MODEL_NULLABLE_PROP_SETTERS, REQUIRED_MODEL_NULLABLE_PROPS } from '../model-testing.js';

// Direct controller use (no adapter): null at mount = default, null after mount = keep the current value,
// buildVolume / renderScope pass null through. The engine is faked so call counts are literal.
const seen: ModelViewerOptions[] = [];
const engines: Array<Record<string, ReturnType<typeof vi.fn>>> = [];
vi.mock('../model-viewer.js', () => ({
  createModelViewer: (_c: unknown, o: ModelViewerOptions) => {
    seen.push(o);
    const e: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const m of [
      'setView',
      'setCameraState',
      'setBackground',
      'setBuildVolume',
      'setBuildVolumeCage',
      'setTheme',
      'setCameraFov',
      'setPixelRatio',
      'setInteractionQuality',
      'setRenderScope',
      'setSource',
      'frame',
      'resize',
      'onEvent',
      'dispose'
    ]) {
      e[m] = vi.fn();
    }
    e.getPlacement = vi.fn(() => ({ placement: null, placementOffset: null }));
    engines.push(e);
    return e;
  }
}));
const { createModelPreviewController } = await import('../model-preview.js');

const canvas = (): RenderTargetCanvas => ({ width: 8, height: 8 }) as unknown as RenderTargetCanvas;
const last = (): ModelViewerOptions => seen[seen.length - 1];
const lastEngine = (): Record<string, ReturnType<typeof vi.fn>> => engines[engines.length - 1];
const reset = (): void => {
  seen.length = 0;
  engines.length = 0;
};

/** A valid value per prop, to prove a later null keeps it. */
const VALID: Record<string, unknown> = {
  view: 'iso',
  cameraState: { position: [1, 2, 3], target: [0, 0, 0], zoom: 1 },
  background: '#112233',
  interactionQuality: 'off',
  theme: { background: '#101010' },
  cameraFov: 40,
  pixelRatio: 2,
  showVolumeCage: false
};
/** The engine option each option-backed prop lands in, and its value when unset. */
const OPTION_PROPS = [
  'background',
  'interactionQuality',
  'theme',
  'cameraFov',
  'pixelRatio',
  'showVolumeCage'
] as const;
type Ctl = ReturnType<typeof createModelPreviewController>;
const call = (c: Ctl, prop: string, v: unknown): void => {
  (c.controls as unknown as Record<string, (a: unknown) => void>)[MODEL_NULLABLE_PROP_SETTERS[prop as 'view']](v);
};

describe('model controller null handling (direct use)', () => {
  it('pins the nullable prop set and its setters (a new entry must be covered here)', () => {
    expect([...REQUIRED_MODEL_NULLABLE_PROPS]).toEqual([
      'view',
      'cameraState',
      'background',
      'interactionQuality',
      'theme',
      'cameraFov',
      'pixelRatio',
      'showVolumeCage'
    ]);
    expect(REQUIRED_MODEL_NULLABLE_PROPS.map((p) => MODEL_NULLABLE_PROP_SETTERS[p])).toEqual([
      'setView',
      'setCameraState',
      'setBackground',
      'setInteractionQuality',
      'setTheme',
      'setCameraFov',
      'setPixelRatio',
      'setBuildVolumeCage'
    ]);
  });

  for (const prop of REQUIRED_MODEL_NULLABLE_PROPS) {
    const setter = MODEL_NULLABLE_PROP_SETTERS[prop];

    it(`${setter}(null) after mount is a no-op (bound): no throw, no engine call`, () => {
      reset();
      const c = createModelPreviewController({});
      c.bindCanvas(canvas());
      expect(() => call(c, prop, null)).not.toThrow();
      expect(lastEngine()[setter]).toHaveBeenCalledTimes(0);
      c.dispose();
    });

    it(`${setter}(null) before a canvas binds queues nothing and stores nothing`, () => {
      reset();
      const c = createModelPreviewController({});
      expect(() => call(c, prop, null)).not.toThrow();
      c.bindCanvas(canvas());
      expect(lastEngine()[setter]).toHaveBeenCalledTimes(0);
      const o = last() as unknown as Record<string, unknown>;
      // showVolumeCage is the one option whose unset value is true, not undefined.
      expect(o[prop]).toBe(prop === 'showVolumeCage' ? true : undefined);
      c.dispose();
    });

    it(`${setter}(null) keeps a previously set value across a rebind`, () => {
      reset();
      const c = createModelPreviewController({});
      call(c, prop, VALID[prop]);
      call(c, prop, null);
      c.bindCanvas(canvas());
      const o = last() as unknown as Record<string, unknown>;
      if ((OPTION_PROPS as readonly string[]).includes(prop)) {
        expect(o[prop]).toEqual(VALID[prop]);
        c.bindCanvas(canvas());
        call(c, prop, null);
        c.bindCanvas(canvas());
        expect((last() as unknown as Record<string, unknown>)[prop]).toEqual(VALID[prop]);
      } else {
        // view / cameraState are one-shot poses: replayed once, and the null added nothing.
        expect(lastEngine()[setter]).toHaveBeenCalledTimes(1);
        expect(lastEngine()[setter]).toHaveBeenCalledWith(VALID[prop]);
      }
      c.dispose();
    });
  }

  it('mount-time null is the default for every option-backed prop', () => {
    reset();
    const nulls = Object.fromEntries(OPTION_PROPS.map((p) => [p, null]));
    const c = createModelPreviewController({
      ...nulls,
      cameraMode: null,
      autoFrameOnResize: null,
      interactionQuality: null
    } as never);
    c.bindCanvas(canvas());
    const o = last();
    expect(o.background).toBeUndefined();
    expect(o.interactionQuality).toBeUndefined();
    expect(o.theme).toBeUndefined();
    expect(o.cameraFov).toBeUndefined();
    expect(o.pixelRatio).toBeUndefined();
    expect(o.showVolumeCage).toBe(true);
    expect(o.cameraMode).toBeUndefined();
    expect(o.autoFrameOnResize).toBeUndefined();
    c.dispose();
  });

  for (const key of [
    'background',
    'interactionQuality',
    'theme',
    'cameraFov',
    'pixelRatio',
    'cameraMode',
    'autoFrameOnResize'
  ]) {
    it(`mount ${key}: null does not throw and is not forwarded`, () => {
      reset();
      expect(() => {
        const c = createModelPreviewController({ [key]: null } as never);
        c.bindCanvas(canvas());
        c.dispose();
      }).not.toThrow();
      expect(key in last()).toBe(false);
    });
  }

  it('buildVolume null and renderScope null pass through (null is meaningful)', () => {
    reset();
    const c = createModelPreviewController({ buildVolume: null, renderScope: null } as never);
    c.bindCanvas(canvas());
    expect('buildVolume' in last()).toBe(false);
    expect('renderScope' in last()).toBe(false);
    c.controls.setBuildVolume(null);
    c.controls.setRenderScope(null);
    expect(lastEngine().setBuildVolume).toHaveBeenCalledTimes(1);
    expect(lastEngine().setBuildVolume).toHaveBeenCalledWith(null);
    expect(lastEngine().setRenderScope).toHaveBeenCalledTimes(1);
    expect(lastEngine().setRenderScope).toHaveBeenCalledWith(null);
    c.dispose();
  });

  it('a valid value after a null still applies', () => {
    reset();
    const c = createModelPreviewController({});
    c.bindCanvas(canvas());
    c.controls.setBackground(null as never);
    c.controls.setBackground('#abcdef');
    expect(lastEngine().setBackground).toHaveBeenCalledTimes(1);
    expect(lastEngine().setBackground).toHaveBeenCalledWith('#abcdef');
    c.dispose();
  });
});
