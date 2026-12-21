/**
 * 3MF parser sweep (mutation survivors of three-mf.ts, excluding TagScanner/ATTR_RE and locateModelPart):
 * unit table, palette/colour decode, paint_color nibble tree, transforms and bounds, extruder colours, plate
 * summaries, settings caps, the pre-walk estimate (margins, constants, depth, instance counting), the resolve
 * walk (depth, component keys, missing parts) and the error-code map. Every expectation is a literal.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTAINER_LIMITS } from '@chestnutlabs/gcode-containers';
import { parse3mf } from '../three-mf.js';
import type { ModelScene } from '../scene-model.js';
import { enc, makeZip } from './zip-fixture.js';

const NS = 'xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"';
const TRI3 = '<vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/>';

/** An object of `n` triangles over 3 shared vertices; `triAttrs[i]` is appended to triangle i. */
const mesh = (id: number | string, n = 1, triAttrs: string[] = [], objAttrs = ''): string =>
  `<object id="${id}" ${objAttrs}><mesh><vertices>${TRI3}</vertices><triangles>${Array.from(
    { length: n },
    (_, i) => `<triangle v1="0" v2="1" v3="2" ${triAttrs[i] ?? ''}/>`
  ).join('')}</triangles></mesh></object>`;
const model = (resources: string, build: string, attrs = 'unit="millimeter"'): string =>
  `<?xml version="1.0"?><model ${attrs} ${NS}><resources>${resources}</resources><build>${build}</build></model>`;
const item = (id: number | string, transform?: string): string =>
  `<item objectid="${id}"${transform !== undefined ? ` transform="${transform}"` : ''}/>`;
const zipOf = (
  xml: string,
  extra: { name: string; data: Uint8Array }[] = [],
  mainName = '3D/3dmodel.model'
): Uint8Array => makeZip([{ name: mainName, data: enc(xml) }, ...extra]);
const file = (name: string, text: string): { name: string; data: Uint8Array } => ({ name, data: enc(text) });
const single = (resources: string, build = item(1), attrs?: string): Promise<ModelScene> =>
  parse3mf(zipOf(model(resources, build, attrs)));
const corner = (s: ModelScene, vertex: number, object = 0): number[] =>
  Array.from((s.objects[object].geometry.colors as Float32Array).slice(vertex * 3, vertex * 3 + 3));
const RED = [1, 0, 0];
const GREEN = [0, 1, 0];
const BLUE = [0, 0, 1];
const FALLBACK = [0.8, 0.8, 0.82];
const close = (got: number[], want: number[], digits = 5): void => {
  expect(got).toHaveLength(want.length);
  want.forEach((w, i) => expect(got[i]).toBeCloseTo(w, digits));
};

describe('unit table', () => {
  it.each([
    ['micron', 0.001],
    ['millimeter', 1],
    ['centimeter', 10],
    ['meter', 1000],
    ['inch', 25.4],
    ['foot', 304.8],
    ['bogus', 1]
  ])('unit %s scales a 1-unit edge to %s mm (an unknown unit is ignored)', async (unit, mm) => {
    const s = await single(mesh(1), item(1), `unit="${unit}"`);
    expect(s.bounds.max[0]).toBeCloseTo(mm, 3);
    expect(s.bounds.max[1]).toBeCloseTo(mm, 3);
  });
});

describe('palette elements and colour decode', () => {
  it('namespaced materials-extension tags (m:colorgroup / m:color) build a palette', async () => {
    const s = await single(
      `<m:colorgroup id="5"><m:color color="#FF0000"/><m:color color="#00FF00"/></m:colorgroup>` +
        mesh(1, 1, ['p1="1"'], 'pid="5"')
    );
    expect(corner(s, 0)).toEqual(GREEN);
    expect(corner(s, 2)).toEqual(GREEN);
    expect(s.capabilities.materials).toBe('known');
  });

  it('displaycolor wins over color on a <base>; the value is trimmed', async () => {
    const s = await single(
      `<basematerials id="5"><base displaycolor="#00FF00" color="#FF0000"/><base displaycolor=" #0000FF"/></basematerials>` +
        mesh(1, 2, ['p1="0"', 'p1="1"'], 'pid="5"')
    );
    expect(corner(s, 0)).toEqual(GREEN);
    expect(corner(s, 3)).toEqual(BLUE);
  });

  it('a malformed colour (non-hex in any channel, or fewer than 6 digits) falls back to neutral grey', async () => {
    const bad = ['#GG0000', '#00GG00', '#0000GG', '#FF000'];
    const s = await single(
      `<basematerials id="5">${bad.map((c) => `<base displaycolor="${c}"/>`).join('')}</basematerials>` +
        mesh(1, 4, ['p1="0"', 'p1="1"', 'p1="2"', 'p1="3"'], 'pid="5"')
    );
    for (let t = 0; t < 4; t++) close(corner(s, t * 3), FALLBACK);
  });

  it('sRGB to linear: below and above the knee, literal values', async () => {
    const s = await single(
      `<basematerials id="5"><base displaycolor="#0A0A0A"/><base displaycolor="#808080"/></basematerials>` +
        mesh(1, 2, ['p1="0"', 'p1="1"'], 'pid="5"')
    );
    close(corner(s, 0), [0.0030352698, 0.0030352698, 0.0030352698], 8);
    close(corner(s, 3), [0.2158605, 0.2158605, 0.2158605], 7);
  });

  it('a <base> after </basematerials> is not part of the palette; an index past the palette uses entry 0', async () => {
    const s = await single(
      `<basematerials id="5"><base displaycolor="#FF0000"/></basematerials><base displaycolor="#00FF00"/>` +
        mesh(1, 1, ['p1="1"'], 'pid="5"')
    );
    expect(corner(s, 0)).toEqual(RED);
  });

  it('p2 and p3 default to p1 when absent; given p2 is honoured and p3 still defaults to p1', async () => {
    const s = await single(
      `<m:colorgroup id="5"><m:color color="#FF0000"/><m:color color="#00FF00"/><m:color color="#0000FF"/></m:colorgroup>` +
        mesh(1, 2, ['p1="1"', 'p1="1" p2="2"'], 'pid="5"')
    );
    expect([corner(s, 0), corner(s, 1), corner(s, 2)]).toEqual([GREEN, GREEN, GREEN]);
    expect([corner(s, 3), corner(s, 4), corner(s, 5)]).toEqual([GREEN, BLUE, GREEN]);
  });

  it('a given p3 is honoured', async () => {
    const s = await single(
      `<m:colorgroup id="5"><m:color color="#FF0000"/><m:color color="#00FF00"/><m:color color="#0000FF"/></m:colorgroup>` +
        mesh(1, 1, ['p1="0" p2="1" p3="2"'], 'pid="5"')
    );
    expect([corner(s, 0), corner(s, 1), corner(s, 2)]).toEqual([RED, GREEN, BLUE]);
  });

  it('a triangle pid wins over the object pid', async () => {
    const s = await single(
      `<m:colorgroup id="5"><m:color color="#FF0000"/></m:colorgroup><m:colorgroup id="6"><m:color color="#0000FF"/></m:colorgroup>` +
        mesh(1, 2, ['p1="0" pid="6"', 'p1="0"'], 'pid="5"')
    );
    expect(corner(s, 0)).toEqual(BLUE);
    expect(corner(s, 3)).toEqual(RED);
  });

  it('every triangle of a coloured object has its colours in a buffer of 9 floats per triangle', async () => {
    const s = await single(
      `<m:colorgroup id="5"><m:color color="#FF0000"/><m:color color="#00FF00"/></m:colorgroup>` +
        mesh(1, 2, ['p1="0"', 'p1="1"'], 'pid="5"')
    );
    expect((s.objects[0].geometry.colors as Float32Array).length).toBe(18);
    expect(corner(s, 5)).toEqual(GREEN);
  });
});

describe('object, build and stray elements', () => {
  it('the object name is carried', async () => {
    expect((await single(mesh(1, 1, [], 'name="Cube"'))).objects[0].name).toBe('Cube');
  });

  it('a self-closed <object/> does not adopt the elements after it (they do not count toward the caps)', async () => {
    const stray = `<object id="9"/><triangle v1="0" v2="1" v3="2"/><triangle v1="0" v2="1" v3="2"/>`;
    const s = await parse3mf(zipOf(model(stray + mesh(1), item(1))), { maxTriangles: 1 });
    expect(s.objects).toHaveLength(1);
  });

  it('an <item> outside <build> is ignored (before it and after it)', async () => {
    const xml = `<?xml version="1.0"?><model unit="millimeter"><resources>${mesh(1)}${mesh(2)}</resources>${item(1)}<build>${item(2)}</build>${item(1)}</model>`;
    const s = await parse3mf(zipOf(xml));
    expect(s.objects).toHaveLength(1);
    expect(s.objects[0].id).toBe('3d/3dmodel.model#2');
  });

  it('with no <build> every object is placed', async () => {
    const xml = `<?xml version="1.0"?><model unit="millimeter"><resources>${mesh(1)}${mesh(2)}</resources></model>`;
    expect((await parse3mf(zipOf(xml))).objects).toHaveLength(2);
  });
});

describe('transforms and bounds', () => {
  it('a composed component transform is outer(inner(p)) with literal matrix entries', async () => {
    const outer = '1 2 3 4 5 6 7 8 9 10 11 12';
    const inner = '2 0 1 0 3 0 1 0 4 5 6 7';
    const s = await single(
      mesh(2) + `<object id="1"><components><component objectid="2" transform="${inner}"/></components></object>`,
      item(1, outer)
    );
    expect(s.objects[0].transform).toEqual([9, 12, 15, 0, 12, 15, 18, 0, 29, 34, 39, 0, 88, 107, 126, 1]);
  });

  it('non-commuting rotation + translation: the component translation is rotated by the item matrix', async () => {
    const s = await single(
      mesh(2) +
        `<object id="1"><components><component objectid="2" transform="1 0 0 0 1 0 0 0 1 10 0 0"/></components></object>`,
      item(1, '0 1 0 -1 0 0 0 0 1 0 0 0')
    );
    const m = s.objects[0].transform;
    expect([m[12], m[13], m[14]]).toEqual([0, 10, 0]);
  });

  it('an object with no transform has the identity matrix', async () => {
    expect((await single(mesh(1))).objects[0].transform).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });

  it('a transform attribute with surrounding whitespace is read', async () => {
    const s = await single(mesh(1), item(1, '  1 0 0 0 1 0 0 0 1 5 0 0  '));
    expect(s.bounds.min[0]).toBeCloseTo(5, 5);
    expect(s.capabilities.transforms).toBe('known');
  });

  it('scene bounds are the 8 transformed corners of the master box', async () => {
    const box =
      '<object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="2" z="3"/><vertex x="1" y="0" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>';
    const s = await single(box, item(1, '0.6 0.8 0 -0.8 0.6 0 0 0 1 10 20 30'));
    close(s.bounds.min as number[], [8.4, 20, 30]);
    close(s.bounds.max as number[], [10.6, 22, 33]);
  });

  it.each([
    [
      'all-positive matrix: corner (1,2,3) is the unique max, (0,0,0) the min',
      '1 0.5 0.25 0.2 1 0.3 0.1 0.4 1 5 6 7',
      [5, 6, 7],
      [6.7, 9.7, 10.85]
    ],
    ['mixed signs: the extreme corner mixes low y with high z', '1 0 0 -1 1 0 1 0 1 0 0 0', [-2, 0, 0], [4, 2, 3]]
  ])('bounds of the 8 corners, %s', async (_n, m, min, max) => {
    const box =
      '<object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="2" z="3"/><vertex x="1" y="0" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>';
    const s = await single(box, item(1, m));
    close(s.bounds.min as number[], min);
    close(s.bounds.max as number[], max);
  });

  it('the same master placed twice without plates has no plateIds, and its instance matrices are both kept', async () => {
    const s = await single(mesh(1), item(1) + item(1, '1 0 0 0 1 0 0 0 1 5 0 0'));
    expect(s.objects[0].plateIds).toBeUndefined();
    expect(s.objects[0].instances).toHaveLength(2);
    expect(s.capabilities.instanced).toBe('known');
  });
});

describe('overflow message', () => {
  it('a vertex that overflows float32 only after unit scaling names the vertex', async () => {
    const big = `<object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1e36" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>`;
    await expect(single(big, item(1), 'unit="meter"')).rejects.toMatchObject({
      code: 'E_MODEL_PARSE',
      message: '3MF vertex 1 overflows float32 after unit scaling'
    });
  });
});

describe('paint_color facet-paint decode', () => {
  const PALETTE = ['#FF0000', '#00FF00', '#0000FF'];
  /** default extruder 3 = slot 2 = blue; so "unpainted / state 0 / unresolved" is BLUE, state 1 RED, state 2 GREEN. */
  const SETTINGS = '<config><metadata key="extruder" value="3"/></config>';
  const paint = (
    paints: (string | null)[],
    opts: { palette?: string[]; settings?: string | null } = {}
  ): Promise<ModelScene> => {
    const extra = opts.settings === null ? [] : [file('Metadata/model_settings.config', opts.settings ?? SETTINGS)];
    return parse3mf(
      zipOf(
        model(
          mesh(
            1,
            paints.length,
            paints.map((p) => (p === null ? '' : `paint_color="${p}"`))
          ),
          item(1)
        ),
        extra
      ),
      undefined,
      opts.palette === undefined ? { filamentPalette: PALETTE } : { filamentPalette: opts.palette }
    );
  };

  it('leaf states: 0 = default extruder, 1 = slot 0, 2 = slot 1, an unpainted facet = default', async () => {
    const s = await paint(['0', '4', '8', null]);
    expect([corner(s, 0), corner(s, 3), corner(s, 6), corner(s, 9)]).toEqual([BLUE, RED, GREEN, BLUE]);
    expect(s.capabilities.materials).toBe('known');
  });

  it('a split facet is flattened to its first most-common leaf state and disclosed approximated', async () => {
    // nibble stream (read right to left): 1 = split in 2, leaf 4 (state 1), leaf 8 (state 2): a tie, the first wins.
    const s = await paint(['841']);
    expect(corner(s, 0)).toEqual(RED);
    expect(s.capabilities.materials).toBe('approximated');
  });

  it('the majority leaf wins over the first', async () => {
    // 2 = split in 3, leaves 4, 8, 8.
    const s = await paint(['8842']);
    expect(corner(s, 0)).toEqual(GREEN);
    expect(s.capabilities.materials).toBe('approximated');
  });

  it('a state past the palette uses the default-extruder colour; the escape nibble adds 3', async () => {
    // "1C": C = state 3 escape, next nibble 1: state 4 = slot 3, absent -> default (blue). "0C": state 3 = slot 2 = blue.
    const s = await paint(['1C', '0C']);
    expect(corner(s, 0)).toEqual(BLUE);
    const t = await paint(['0C'], { palette: ['#FF0000', '#00FF00', '#0000FF', '#FFFFFF'] });
    expect(corner(t, 0)).toEqual(BLUE);
    const u = await paint(['1C'], { palette: ['#FF0000', '#00FF00', '#0000FF', '#00FF00', '#FF0000'] });
    expect(corner(u, 0)).toEqual(GREEN);
  });

  it('a non-hex character, a truncated stream and an empty value all fall back to the default extruder', async () => {
    const s = await paint(['z8', '41', '', ' ']);
    for (let t = 0; t < 4; t++) expect(corner(s, t * 3)).toEqual(BLUE);
    expect(s.capabilities.materials).toBe('known');
  });

  it('the split tree may be 16 deep and no deeper', async () => {
    const tree = (k: number): string => '4'.repeat(k + 1) + '1'.repeat(k);
    const ok = await paint([tree(16)]);
    expect(corner(ok, 0)).toEqual(RED);
    expect(ok.capabilities.materials).toBe('approximated');
    const deep = await paint([tree(17)]);
    expect(corner(deep, 0)).toEqual(BLUE);
    expect(deep.capabilities.materials).toBe('known');
  });

  it('extruder 0 in model_settings is ignored (slot 0 stays the default extruder)', async () => {
    const s = await paint(['8'], {
      palette: ['#FF0000'],
      settings: '<config><metadata key="extruder" value="0"/></config>'
    });
    expect(corner(s, 0)).toEqual(RED);
  });

  it('paint with no filament palette colours nothing and never reports approximated', async () => {
    const s = await paint(['841'], { palette: [], settings: null });
    expect(s.objects[0].geometry.colors).toBeUndefined();
    expect(s.capabilities.materials).toBe('unavailable');
  });
});

describe('extruder colours and palette sources', () => {
  const cfg = (...pairs: [number, number][]): string =>
    `<config>${pairs.map(([id, e]) => `<object id="${id}"><metadata key="extruder" value="${e}"/></object>`).join('')}</config>`;

  it('an unparsable or missing slot colour is neutral grey', async () => {
    const s = await parse3mf(
      zipOf(model(mesh(1) + mesh(2) + mesh(3), item(1) + item(2) + item(3)), [
        file('Metadata/model_settings.config', cfg([1, 1], [2, 2], [3, 3]))
      ]),
      undefined,
      { filamentPalette: ['#FF0000', 'zzzzzz', undefined] }
    );
    const col = (i: number): number[] => s.objects[i].material?.color as number[];
    close(col(0), RED);
    close(col(1), FALLBACK);
    close(col(2), FALLBACK);
  });

  it('an object that already has colours does not take the extruder colour', async () => {
    const s = await parse3mf(
      zipOf(
        model(
          `<m:colorgroup id="5"><m:color color="#00FF00"/></m:colorgroup>` + mesh(1, 1, ['p1="0"'], 'pid="5"'),
          item(1)
        ),
        [file('Metadata/model_settings.config', cfg([1, 1]))]
      ),
      undefined,
      { filamentPalette: ['#FF0000'] }
    );
    expect(s.objects[0].material).toBeUndefined();
    expect(corner(s, 0)).toEqual(GREEN);
  });

  it('the part id (not the object id) after the last # selects the extruder', async () => {
    const s = await parse3mf(
      zipOf(model(mesh(7), item(7)), [file('Metadata/model_settings.config', cfg([7, 2]))]),
      undefined,
      { filamentPalette: ['#FF0000', '#0000FF'] }
    );
    expect(s.objects[0].material?.color).toEqual(BLUE);
  });

  const project = (colours: string[]): { name: string; data: Uint8Array } =>
    file('Metadata/project_settings.config', JSON.stringify({ filament_colour: colours }));
  const withProject = (opts?: { filamentPalette?: string[] }): Promise<ModelScene> =>
    parse3mf(
      zipOf(model(mesh(1), item(1)), [project(['#FF0000']), file('Metadata/model_settings.config', cfg([1, 1]))]),
      undefined,
      opts
    );

  it("the file's own palette is read, an empty override changes nothing, a one-entry override wins", async () => {
    expect((await withProject()).objects[0].material?.color).toEqual(RED);
    expect((await withProject({ filamentPalette: [] })).objects[0].material?.color).toEqual(RED);
    expect((await withProject({ filamentPalette: ['#0000FF'] })).objects[0].material?.color).toEqual(BLUE);
  });

  it('project_settings.config over maxMetadataBytes is skipped: no palette, no bed, still a project', async () => {
    const pad = 'x'.repeat(DEFAULT_CONTAINER_LIMITS.maxMetadataBytes + 1);
    const settings = JSON.stringify({
      filament_colour: ['#FF0000'],
      printable_area: ['0x0', '10x0', '10x10', '0x10'],
      pad
    });
    const s = await parse3mf(
      zipOf(model(mesh(1), item(1)), [
        file('Metadata/project_settings.config', settings),
        file('Metadata/model_settings.config', cfg([1, 1]))
      ])
    );
    expect(s.objects[0].material).toBeUndefined();
    expect(s.source).toEqual({ slicerProject: 'bambu-orca' });
  });

  it('model_settings.config over maxMetadataBytes is skipped: no plates, no extruder colours', async () => {
    const pad = `<!--${'x'.repeat(DEFAULT_CONTAINER_LIMITS.maxMetadataBytes)}-->`;
    const s = await parse3mf(
      zipOf(model(mesh(10), item(10)), [
        file('Metadata/model_settings.config', plateXml([plate(1, [[10, 0]])]) + pad),
        project(['#FF0000'])
      ])
    );
    expect(s.capabilities.plates).toBe('unavailable');
    expect(s.plates).toBeUndefined();
  });
});

const plate = (id: number, insts: [number, number][]): string =>
  `<plate><metadata key="plater_id" value="${id}"/>${insts
    .map(
      ([o, i]) =>
        `<model_instance><metadata key="object_id" value="${o}"/><metadata key="instance_id" value="${i}"/></model_instance>`
    )
    .join('')}</plate>`;
const plateXml = (plates: string[]): string => `<config>${plates.join('')}</config>`;

describe('plate summaries and config', () => {
  it('counts distinct objects per plate; a declared plate with no placements has zero counts and zero bounds', async () => {
    const s = await parse3mf(
      zipOf(model(mesh(10) + mesh(11), item(10) + item(11, '1 0 0 0 1 0 0 0 1 5 0 0')), [
        file(
          'Metadata/model_settings.config',
          plateXml([
            plate(1, [
              [10, 0],
              [11, 0]
            ]),
            plate(2, [])
          ])
        )
      ])
    );
    expect(s.capabilities.plates).toBe('known');
    expect(s.plates?.list).toEqual([
      { id: 1, objectCount: 2, instanceCount: 2, bounds: { min: [0, 0, 0], max: [6, 1, 0] } },
      { id: 2, objectCount: 0, instanceCount: 0, bounds: { min: [0, 0, 0], max: [0, 0, 0] } }
    ]);
  });

  it('config keys are matched case-insensitively', async () => {
    const upper = `<config><plate><metadata KEY="PLATER_ID" VALUE="4"/><model_instance><metadata KEY="OBJECT_ID" VALUE="10"/><metadata KEY="INSTANCE_ID" VALUE="0"/></model_instance></plate></config>`;
    const s = await parse3mf(zipOf(model(mesh(10), item(10)), [file('Metadata/model_settings.config', upper)]));
    expect(s.plates?.list.map((p) => p.id)).toEqual([4]);
    expect(s.objects[0].plateIds).toEqual([4]);
  });

  it('a <plate> with no plater_id declares nothing: plates unavailable', async () => {
    const s = await parse3mf(
      zipOf(model(mesh(10), item(10)), [
        file(
          'Metadata/model_settings.config',
          '<config><plate><metadata key="plater_name" value="x"/></plate></config>'
        )
      ])
    );
    expect(s.capabilities.plates).toBe('unavailable');
    expect(s.plates).toBeUndefined();
  });
});

describe('instancing under fan-out (placed geometry is one buffer per master)', () => {
  it('50 items + nested 3 x 3 components of one 3-triangle master, at maxTriangles 3', async () => {
    const xml = model(
      mesh(1, 3) +
        `<object id="2"><components>${'<component objectid="1"/>'.repeat(3)}</components></object>` +
        `<object id="3"><components>${'<component objectid="2"/>'.repeat(3)}</components></object>`,
      item(1).repeat(10) + item(3).repeat(5)
    );
    const s = await parse3mf(zipOf(xml), { maxTriangles: 3 });
    expect(s.objects).toHaveLength(1);
    expect((s.objects[0].geometry.positions as Float32Array).length).toBe(27);
    expect(s.objects[0].instances).toHaveLength(55);
    expect(s.capabilities.instanced).toBe('known');
  });
});

describe('pre-walk estimate (external parts judged from the directory size)', () => {
  const corrupt =
    '<model><resources><object id="1"><mesh><vertices><vertex x="abc"/></vertices></mesh></object></resources></model>';
  const comp = (path: string, n = 1): string =>
    `<object id="9"><components>${`<component p:path="${path}" objectid="1"/>`.repeat(n)}</components></object>`;
  /** An external part with exactly one triangle, padded with trailing spaces to `bytes` bytes. */
  const sized = (bytes: number): string => {
    const base = `<model><resources>${mesh(1)}</resources></model>`;
    expect(base.length).toBeLessThan(bytes);
    return base + ' '.repeat(bytes - base.length);
  };
  const withExt = (text: string, opts: Parameters<typeof parse3mf>[1]): Promise<ModelScene> =>
    parse3mf(zipOf(model(comp('/3D/Objects/a.model'), item(9)), [file('3D/Objects/a.model', text)]), opts);

  it('component references to external parts count as instances before any part is decompressed', async () => {
    const xml = model(comp('/3D/Objects/a.model', 3), item(9));
    await expect(
      parse3mf(zipOf(xml, [file('3D/Objects/a.model', corrupt)]), { maxInstances: 2 })
    ).rejects.toMatchObject({
      code: 'E_MODEL_TOO_MANY_INSTANCES',
      message: '3MF declares more than 2 instance placements or component references'
    });
  });

  it('a container is not itself an instance; meshes and external references together are', async () => {
    const two = model(comp('/3D/Objects/a.model', 2), item(9));
    // 2 external references == the cap: the estimate passes, the corrupt part then fails the real parse.
    await expect(
      parse3mf(zipOf(two, [file('3D/Objects/a.model', corrupt)]), { maxInstances: 2 })
    ).rejects.toMatchObject({
      code: 'E_MODEL_PARSE'
    });
    // a mesh in the build as well: 3 > 2 (but only 2 node visits), so it is the estimate that rejects.
    const three = model(comp('/3D/Objects/a.model', 2) + mesh(2), item(9) + item(2));
    await expect(
      parse3mf(zipOf(three, [file('3D/Objects/a.model', corrupt)]), { maxInstances: 2 })
    ).rejects.toMatchObject({
      code: 'E_MODEL_TOO_MANY_INSTANCES'
    });
  });

  it('a master referenced many times is counted once toward the triangle estimate', async () => {
    const xml = model(mesh(1, 3), item(1).repeat(10));
    const s = await parse3mf(zipOf(xml), { maxTriangles: 3 });
    expect(s.objects[0].instances).toHaveLength(10);
  });

  it('boundary: an external part estimated at exactly 2 x maxTriangles passes, one byte over is rejected', async () => {
    // 512 bytes / 256 bytes per triangle = 2 == 2 x maxTriangles(1).
    expect((await withExt(sized(512), { maxTriangles: 1 })).objects).toHaveLength(1);
    await expect(withExt(sized(513), { maxTriangles: 1 })).rejects.toMatchObject({
      code: 'E_MODEL_TOO_MANY_TRIANGLES',
      message: "3MF's estimated 2 triangles exceed the limit 1"
    });
  });

  it('the estimate in the message is rounded, not floored (666 bytes -> 2.6 -> 3)', async () => {
    await expect(withExt(sized(666), { maxTriangles: 1 })).rejects.toMatchObject({
      code: 'E_MODEL_TOO_MANY_TRIANGLES',
      message: "3MF's estimated 3 triangles exceed the limit 1"
    });
  });

  it('a missing external part is skipped, the rest of the model still renders', async () => {
    const xml = model(mesh(1) + comp('/3D/Objects/missing.model'), item(9) + item(1));
    const s = await parse3mf(zipOf(xml));
    expect(s.objects).toHaveLength(1);
  });
});

describe('component graph resolution', () => {
  /** A chain of `n` objects, each with one component to the next; only the last has a mesh. */
  const chain = (n: number): string => {
    let out = '';
    for (let k = 1; k < n; k++)
      out += `<object id="${k}"><components><component objectid="${k + 1}"/></components></object>`;
    return out + mesh(n);
  };

  it('the 51st object of a chain (depth 50) is placed; the 52nd (depth 51) is not reached', async () => {
    expect((await parse3mf(zipOf(model(chain(51), item(1))))).objects).toHaveLength(1);
    await expect(parse3mf(zipOf(model(chain(52), item(1))))).rejects.toMatchObject({ code: 'E_MODEL_EMPTY' });
  });

  it('the pre-walk stops at depth 50 too: a 60-deep chain under maxInstances 55 does not trip the instance cap', async () => {
    const xml = model(
      `<object id="1"><mesh><vertices>${TRI3}</vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh><components><component objectid="2"/></components></object>` +
        chain(60)
          .replace(/^/, '')
          .replace(/<object id="1">[\s\S]*?<\/object>/, ''),
      item(1)
    );
    const s = await parse3mf(zipOf(xml), { maxInstances: 55 });
    expect(s.objects).toHaveLength(1);
  });

  it('plain `path` works as well as p:path, and p:path wins when both are present', async () => {
    const ext = (size: number): string =>
      `<model><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="${size}" y="0" z="0"/><vertex x="0" y="${size}" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources></model>`;
    const parts = [file('3D/Objects/a.model', ext(1)), file('3D/Objects/b.model', ext(5))];
    const plain = model(
      `<object id="9"><components><component path="/3D/Objects/a.model" objectid="1"/></components></object>`,
      item(9)
    );
    expect((await parse3mf(zipOf(plain, parts))).bounds.max[0]).toBe(1);
    const both = model(
      `<object id="9"><components><component p:path="/3D/Objects/a.model" path="/3D/Objects/b.model" objectid="1"/></components></object>`,
      item(9)
    );
    expect((await parse3mf(zipOf(both, parts))).bounds.max[0]).toBe(1);
  });

  it('part paths match without regard to case or a leading slash, and share one master', async () => {
    const xml = model(
      `<object id="9"><components><component p:path="/3D/Objects/A.model" objectid="1"/><component p:path="3d/objects/a.MODEL" objectid="1"/></components></object>`,
      item(9)
    );
    const s = await parse3mf(
      zipOf(xml, [file('3D/Objects/A.model', `<model><resources>${mesh(1)}</resources></model>`)])
    );
    expect(s.objects).toHaveLength(1);
    expect(s.objects[0].instances).toHaveLength(2);
  });

  it('a component pointing back into the main part by a differently-cased path reuses the main part master', async () => {
    const xml = model(
      mesh(1) + `<object id="2"><components><component p:path="/3D/3DModel.model" objectid="1"/></components></object>`,
      item(1) + item(2)
    );
    const s = await parse3mf(zipOf(xml, [], '3D/3DModel.model'));
    expect(s.objects).toHaveLength(1);
    expect(s.objects[0].instances).toHaveLength(2);
  });
});

describe('component referencing the main part by absolute path', () => {
  it.each(['/3D/3dmodel.model', '/3d/3DMODEL.model'])('p:path=%s shares the main part master', async (path) => {
    const xml = model(
      mesh(1) + `<object id="2"><components><component p:path="${path}" objectid="1"/></components></object>`,
      item(1) + item(2)
    );
    const s = await parse3mf(zipOf(xml));
    expect(s.objects).toHaveLength(1);
    expect(s.objects[0].id).toBe('3d/3dmodel.model#1');
    expect(s.objects[0].instances).toHaveLength(2);
  });
});

describe('source and error-code map', () => {
  it('an empty source is E_MODEL_EMPTY', async () => {
    await expect(parse3mf(new Uint8Array(0))).rejects.toMatchObject({
      code: 'E_MODEL_EMPTY',
      message: '3MF source is empty'
    });
  });

  it('maxSourceBytes: exactly the size passes, one under is E_MODEL_TOO_LARGE', async () => {
    const bytes = zipOf(model(mesh(1), item(1)));
    await expect(parse3mf(bytes, { maxSourceBytes: bytes.length })).resolves.toBeDefined();
    await expect(parse3mf(bytes, { maxSourceBytes: bytes.length - 1 })).rejects.toMatchObject({
      code: 'E_MODEL_TOO_LARGE',
      message: `3MF source ${bytes.length} bytes exceeds limit ${bytes.length - 1}`
    });
  });

  it('bytes that are not a ZIP are E_MODEL_PARSE "3MF unzip failed"', async () => {
    const err = await parse3mf(enc('not a zip at all, definitely not')).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'E_MODEL_PARSE' });
    expect((err as Error).message.startsWith('3MF unzip failed: ')).toBe(true);
  });

  it('a package without a model part is E_MODEL_PARSE', async () => {
    await expect(parse3mf(makeZip([file('readme.txt', 'x')]))).rejects.toMatchObject({
      code: 'E_MODEL_PARSE',
      message: '3MF contains no 3D model part'
    });
  });

  it('a part with no triangles is E_MODEL_EMPTY', async () => {
    await expect(
      parse3mf(zipOf(model('<object id="1"><mesh><vertices/><triangles/></mesh></object>', item(1))))
    ).rejects.toMatchObject({
      code: 'E_MODEL_EMPTY',
      message: '3MF contains no renderable geometry'
    });
  });
});

describe('scene capabilities literals', () => {
  it('plain single mesh: everything unavailable', async () => {
    expect((await single(mesh(1))).capabilities).toEqual({
      materials: 'unavailable',
      transforms: 'unavailable',
      multiObject: 'unavailable',
      instanced: 'unavailable',
      plates: 'unavailable'
    });
  });

  it('two objects, a transform, a colour, a repeat and plates: known across the board', async () => {
    const s = await parse3mf(
      zipOf(
        model(
          `<m:colorgroup id="5"><m:color color="#FF0000"/></m:colorgroup>` +
            mesh(1, 1, ['p1="0"'], 'pid="5"') +
            mesh(2),
          item(1, '1 0 0 0 1 0 0 0 1 1 0 0') + item(2) + item(2)
        ),
        [
          file(
            'Metadata/model_settings.config',
            plateXml([
              plate(1, [
                [1, 0],
                [2, 0],
                [2, 1]
              ])
            ])
          )
        ]
      )
    );
    expect(s.capabilities).toEqual({
      materials: 'known',
      transforms: 'known',
      multiObject: 'known',
      instanced: 'known',
      plates: 'known'
    });
  });

  it('exactly two masters and two placements is multiObject known but not instanced', async () => {
    const s = await single(mesh(1) + mesh(2), item(1) + item(2));
    expect(s.capabilities.multiObject).toBe('known');
    expect(s.capabilities.instanced).toBe('unavailable');
  });
});

describe('placement stays inside the parse-time triangle cap (hostile aliases, exactly at the limit)', () => {
  // One external part reached by 4 path spellings (case and leading slash), a case-duplicate ZIP entry (the first
  // entry wins, so its 9-triangle twin must never be parsed), and the main part reached by 2 absolute spellings.
  // The scene holds 6 distinct triangles (3 in the main part, 3 in the external part): the cap counts parsed
  // triangles, never placements, so it passes at 6 and rejects at 5. (The pre-walk estimate also charges a by-path reference to the main part by its byte size, so the parsed total is 3+3 to keep that estimate under 2 x the cap.)
  const ext = `<model><resources>${mesh(1, 3)}</resources></model>`;
  const twin = `<model><resources>${mesh(1, 9)}</resources></model>`;
  const alias = (p: string): string => `<component p:path="${p}" objectid="1"/>`;
  const xml = model(
    mesh(1, 3) +
      `<object id="2"><components>${[
        '/3D/Objects/A.model',
        '3d/objects/a.model',
        '/3D/OBJECTS/a.MODEL',
        '3D/Objects/a.model'
      ]
        .map(alias)
        .join('')}</components></object>` +
      `<object id="3"><components>${['/3D/3dmodel.model', '/3d/3DMODEL.model'].map(alias).join('')}</components></object>`,
    item(1) + item(2) + item(3)
  );
  const bytes = zipOf(xml, [file('3D/Objects/A.model', ext), file('3d/objects/a.model', twin)]);

  it('passes at maxTriangles 6 with one master per part and every alias folded into it', async () => {
    const s = await parse3mf(bytes, { maxTriangles: 6 });
    expect(s.objects.map((o) => o.geometry.positions.length)).toEqual([27, 27]);
    expect(s.objects.map((o) => o.instances?.length ?? 1).sort()).toEqual([3, 4]);
  });

  it('is rejected one under (maxTriangles 5)', async () => {
    await expect(parse3mf(bytes, { maxTriangles: 5 })).rejects.toMatchObject({ code: 'E_MODEL_TOO_MANY_TRIANGLES' });
  });
});
