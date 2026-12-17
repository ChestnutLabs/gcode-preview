/**
 * `.gcode.3mf` `filament_colour` is file data: each colour is lowercase `#rrggbb` or `undefined`, the filament
 * entry stays, and one `container-metadata-invalid` warning is raised. Literal expected values.
 */
import { describe, expect, it } from 'vitest';
import { filamentColoursFromSettings, openGcode3mf } from '../index';
import { buildZip } from './zip-builder';

const MSG = 'filament_colour is not a hex colour (#rgb, #rrggbb or #rrggbbaa); ignored';
const INPUTS = ['red', '#zzz', '#12345', '', '#ff00ff80', '#ABC', '#AbCdEf'];

const project = (settings: unknown): Uint8Array =>
  buildZip([
    { name: 'Metadata/plate_1.gcode', data: 'G1 X1 Y1\n', deflate: true },
    { name: 'Metadata/project_settings.config', data: JSON.stringify(settings), deflate: true }
  ]).bytes;

describe('3MF filament_colour normalisation', () => {
  it('filamentColoursFromSettings returns #rrggbb or undefined per slot', () => {
    expect(filamentColoursFromSettings({ filament_colour: [...INPUTS, 5, null] })).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      '#ff00ff',
      '#aabbcc',
      '#abcdef',
      undefined,
      undefined
    ]);
  });

  it('filaments keep slot and type; bad colours are undefined; one warning', async () => {
    const opened = await openGcode3mf(project({ filament_type: INPUTS.map(() => 'PLA'), filament_colour: INPUTS }));
    expect(opened.metadata.filaments).toEqual([
      { slot: 0, type: 'PLA', color: undefined },
      { slot: 1, type: 'PLA', color: undefined },
      { slot: 2, type: 'PLA', color: undefined },
      { slot: 3, type: 'PLA', color: undefined },
      { slot: 4, type: 'PLA', color: '#ff00ff' },
      { slot: 5, type: 'PLA', color: '#aabbcc' },
      { slot: 6, type: 'PLA', color: '#abcdef' }
    ]);
    expect(opened.metadata.warnings.filter((w) => w.message === MSG)).toEqual([
      { code: 'container-metadata-invalid', message: MSG }
    ]);
    // The raw whitelist echo is left as the file wrote it.
    expect(opened.metadata.raw['filament_colour']).toBe('red,#zzz,#12345,,#ff00ff80,#ABC,#AbCdEf');
  });

  it('valid colours, and no filament_colour key, raise no warning', async () => {
    const ok = await openGcode3mf(project({ filament_type: ['PLA', 'PETG'], filament_colour: ['#FF0000', '#0f0'] }));
    expect(ok.metadata.filaments).toEqual([
      { slot: 0, type: 'PLA', color: '#ff0000' },
      { slot: 1, type: 'PETG', color: '#00ff00' }
    ]);
    expect(ok.metadata.warnings.filter((w) => w.message === MSG)).toEqual([]);
    const none = await openGcode3mf(project({ filament_type: ['PLA'] }));
    expect(none.metadata.filaments).toEqual([{ slot: 0, type: 'PLA', color: undefined }]);
    expect(none.metadata.warnings.filter((w) => w.message === MSG)).toEqual([]);
  });
});
