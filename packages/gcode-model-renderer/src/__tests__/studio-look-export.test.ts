/** DD-032 §4.4: the model renderer re-exports the versioned Studio look, so a model-viewer consumer needs one import. */
import { describe, expect, it } from 'vitest';
import { studioTheme, STUDIO_CAMERA_FOV, STUDIO_LOOK_VERSION } from '../index.js';

describe('studio look re-export', () => {
  it('studio@2 by default; { version: 1 } keeps the v0.22.0 plate; an unknown version throws', () => {
    expect(STUDIO_CAMERA_FOV).toBe(32);
    expect(STUDIO_LOOK_VERSION).toBe(2);
    expect(studioTheme('light').bedSurface).toEqual({
      mode: 'solid',
      color: '#6f7378',
      thickness: 2,
      edgeColor: '#55595e'
    });
    expect(studioTheme('dark', { version: 1 }).bedSurface).toEqual({
      mode: 'solid',
      color: '#7c8086',
      thickness: 4,
      edgeColor: '#585c61'
    });
    expect(() => studioTheme('dark', { version: 0 as never })).toThrow(RangeError);
  });
});
