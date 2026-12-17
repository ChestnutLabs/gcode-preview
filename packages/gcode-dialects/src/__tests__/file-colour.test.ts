/**
 * File colours at the annotation sink: a filament / tool colour read from a file is lowercase `#rrggbb` or
 * `undefined`. A bad one keeps its entry (slot and type), is dropped, and raises one aggregated
 * `dialect-metadata-invalid` warning. Literal expected values.
 */
import { describe, expect, it } from 'vitest';
import { orcaBambu } from '../orca-bambu';
import { ORCA, G, annotate, applied, must } from './sweep-4-helpers';

const MSG = 'filament_colour is not a hex colour (#rgb, #rrggbb or #rrggbbaa); ignored';
const CODE = 'dialect-metadata-invalid';

describe('sink.setFilament / setToolInfo normalise file colours', () => {
  it('setFilament: good colours are lowercased #rrggbb, bad ones are undefined, every entry stays', () => {
    const inputs = ['red', '#zzz', '#12345', '', '#ff00ff80', '#ABC', '#AbCdEf'];
    const r = applied((s) => inputs.forEach((c, i) => s.setFilament({ slot: i, type: 'PLA', color: c })));
    expect(r.md.filaments).toEqual([
      { slot: 0, type: 'PLA', color: undefined },
      { slot: 1, type: 'PLA', color: undefined },
      { slot: 2, type: 'PLA', color: undefined },
      { slot: 3, type: 'PLA', color: undefined },
      { slot: 4, type: 'PLA', color: '#ff00ff' },
      { slot: 5, type: 'PLA', color: '#aabbcc' },
      { slot: 6, type: 'PLA', color: '#abcdef' }
    ]);
    expect(r.warn(CODE).map((w) => [w.message, w.count])).toEqual([[MSG, 4]]);
  });

  it('setToolInfo: the same inputs reach the tool colour only when valid', () => {
    const inputs = ['red', '#zzz', '#12345', '', '#ff00ff80', '#ABC', '#AbCdEf'];
    const r = applied((s) => inputs.forEach((c, i) => s.setToolInfo(i, { material: 'PLA', colorHex: c })));
    expect(r.ir.tools.map((t) => [t.id, t.material, t.color])).toEqual([
      [0, 'PLA', undefined],
      [1, 'PLA', undefined],
      [2, 'PLA', undefined],
      [3, 'PLA', undefined],
      [4, 'PLA', { r: 1, g: 0, b: 1, a: 1 }],
      [5, 'PLA', { r: 170 / 255, g: 187 / 255, b: 204 / 255, a: 1 }],
      [6, 'PLA', { r: 171 / 255, g: 205 / 255, b: 239 / 255, a: 1 }]
    ]);
    expect(r.warn(CODE).map((w) => [w.message, w.count])).toEqual([[MSG, 4]]);
  });

  it('forms the sink accepted before stay accepted: alpha dropped, # optional on six digits, trimmed', () => {
    const r = applied((s) => {
      s.setFilament({ slot: 0, color: '#FF000080' });
      s.setFilament({ slot: 1, color: '336699' });
      s.setFilament({ slot: 2, color: ' #0000FF ' });
      s.setFilament({ slot: 3, color: 'bad' });
    });
    expect(r.md.filaments?.map((f) => f.color)).toEqual(['#ff0000', '#336699', '#0000ff', undefined]);
    expect(r.warn(CODE).map((w) => w.count)).toEqual([1]);
  });

  it('a slot set through both setters counts once', () => {
    const r = applied((s) => {
      s.setFilament({ slot: 0, color: 'red' });
      s.setToolInfo(0, { colorHex: 'red' });
      s.setFilament({ slot: 1, color: 'blue' });
      s.setToolInfo(1, { colorHex: 'blue' });
    });
    expect(r.warn(CODE).map((w) => w.count)).toEqual([2]);
  });

  it('a filament without a colour, and valid colours, raise no warning', () => {
    const r = applied((s) => {
      s.setFilament({ slot: 0, type: 'PETG' });
      s.setFilament({ slot: 1, color: '#00ff00' });
      s.setToolInfo(1, { colorHex: '#00ff00' });
    });
    expect(r.md.filaments).toEqual([
      { slot: 0, type: 'PETG' },
      { slot: 1, color: '#00ff00' }
    ]);
    expect(r.warn(CODE)).toEqual([]);
  });
});

describe('Orca/Bambu header: filament_colour', () => {
  it('keeps every slot, drops bad colours, and warns once with the count', () => {
    const r = must(
      annotate(
        [orcaBambu()],
        [ORCA, ...G, '; filament_colour = #FF0000;red;#abc;#12345;#00ff0080', '; filament_type = PLA;PETG;ABS;TPU;PA']
      )
    );
    expect(r.metadata.filaments?.map((f) => [f.slot, f.type, f.color])).toEqual([
      [0, 'PLA', '#ff0000'],
      [1, 'PETG', undefined],
      [2, 'ABS', '#aabbcc'],
      [3, 'TPU', undefined],
      [4, 'PA', '#00ff00']
    ]);
    expect(r.ir.tools.map((t) => [t.id, t.color !== undefined])).toEqual([
      [0, true],
      [1, false],
      [2, true],
      [3, false],
      [4, true]
    ]);
    expect(r.ir.header.warnings.filter((w) => w.code === CODE).map((w) => [w.message, w.count])).toEqual([[MSG, 2]]);
  });
});
