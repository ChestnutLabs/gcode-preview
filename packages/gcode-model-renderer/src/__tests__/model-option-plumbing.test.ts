import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModelPreviewControllerOptions } from '../model-preview';

/**
 * Key-list guard: every `ModelPreviewControllerOptions` key must be decided here. `Record<keyof ...>` makes a
 * new option a compile error (typeCheck) until it is classified; a `plumbed` option must then appear in all four
 * adapters' model viewer source, so an option added to the controller cannot silently miss an adapter.
 * `controller-only` is a deliberate, reasoned omission (DD-031 parity decision), never a default.
 */
const OPTION_PLUMBING: Record<keyof ModelPreviewControllerOptions, 'plumbed' | 'controller-only'> = {
  loaders: 'plumbed',
  background: 'plumbed',
  interactionQuality: 'plumbed',
  cameraMode: 'plumbed',
  limits: 'plumbed',
  filamentPalette: 'plumbed',
  renderScope: 'plumbed',
  onProgress: 'plumbed',
  createRenderer: 'plumbed',
  createControls: 'plumbed',
  // Not a declarative prop or attribute (the controller default `true` applies); reachable via useModelViewer /
  // createModelViewer. Exposing it on the components and <gcode-model-viewer> is a parity decision.
  autoFrameOnResize: 'controller-only',
  buildVolume: 'plumbed',
  showVolumeCage: 'plumbed',
  theme: 'plumbed',
  cameraFov: 'plumbed',
  pixelRatio: 'plumbed'
};

const ADAPTER_MODEL_FILES: Record<string, string> = {
  react: '../../../gcode-preview-react/src/model/model-viewer-component.ts',
  vue: '../../../gcode-preview-vue/src/model/model-viewer-component.ts',
  svelte: '../../../gcode-preview-svelte/src/model/ModelViewer.svelte',
  element: '../../../gcode-preview-element/src/model/gcode-model-viewer-element.ts'
};

describe('every ModelViewer renderer option is plumbed through the adapters (key-list guard)', () => {
  for (const [adapter, rel] of Object.entries(ADAPTER_MODEL_FILES)) {
    const source = readFileSync(resolve(__dirname, rel), 'utf8');
    for (const [key, kind] of Object.entries(OPTION_PLUMBING)) {
      if (kind !== 'plumbed') continue;
      it(`${adapter} exposes ${key}`, () => {
        expect(new RegExp(`\\b${key}\\b`).test(source)).toBe(true);
      });
    }
  }

  it('the controller-only list is exactly the reviewed one', () => {
    expect(
      Object.entries(OPTION_PLUMBING)
        .filter(([, kind]) => kind === 'controller-only')
        .map(([key]) => key)
    ).toEqual(['autoFrameOnResize']);
  });
});
