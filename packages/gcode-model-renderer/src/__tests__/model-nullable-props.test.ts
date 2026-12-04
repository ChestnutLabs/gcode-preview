import { describe, expect, it } from 'vitest';
import { MODEL_NULLABLE_PROP_SETTERS, modelNullProps, REQUIRED_MODEL_NULLABLE_PROPS } from '../model-testing';

describe('the model null-rule prop list drives every adapter guard', () => {
  it('lists exactly the guarded declarative props', () => {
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
  });

  it('maps each prop to its controller setter', () => {
    expect(MODEL_NULLABLE_PROP_SETTERS).toEqual({
      view: 'setView',
      cameraState: 'setCameraState',
      background: 'setBackground',
      interactionQuality: 'setInteractionQuality',
      theme: 'setTheme',
      cameraFov: 'setCameraFov',
      pixelRatio: 'setPixelRatio',
      showVolumeCage: 'setBuildVolumeCage'
    });
  });

  it('builds the all-null patch from the list', () => {
    expect(modelNullProps()).toStrictEqual({
      view: null,
      cameraState: null,
      background: null,
      interactionQuality: null,
      theme: null,
      cameraFov: null,
      pixelRatio: null,
      showVolumeCage: null
    });
  });
});
