/**
 * #615/#622 follow-up: parse3mf picks its primary model part with gcode-containers' `locateModelPart`, the
 * rule `detectPreviewKind` uses. Part 1 pins which part the loader loads across the `_rels/.rels` layouts;
 * part 2 asserts the detector names the same part for every layout, so the two sides cannot drift apart
 * (a file detected as a model that fails to load, or loads a different part).
 *
 * Each candidate part is a one-triangle mesh with its own width, so the scene bounds identify the part
 * that was loaded.
 */
import { describe, expect, it } from 'vitest';
import { detectPreviewKind } from '@chestnutlabs/gcode-containers';
import { parse3mf } from '../three-mf.js';
import { ModelParseError } from '../limits.js';
import { buildZip, type BuildEntry } from '../../../gcode-containers/src/__tests__/zip-builder';

const mesh = (w: number): string =>
  `<?xml version="1.0"?><model unit="millimeter"><resources><object id="1"><mesh><vertices>` +
  `<vertex x="0" y="0" z="0"/><vertex x="${w}" y="0" z="0"/><vertex x="0" y="${w}" z="0"/></vertices>` +
  `<triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources>` +
  `<build><item objectid="1"/></build></model>`;
const rels = (...targets: string[]): string =>
  `<Relationships>${targets.map((t) => `<Relationship Target="${t}" Type="x"/>`).join('')}</Relationships>`;

interface Layout {
  entries: BuildEntry[];
  /** Width of the part the loader must load (and the detector must name), or the loader's error. */
  expect: { width: number; part: string } | { code: string; message: string };
}

const METADATA_CAP = 8 * 1024 * 1024;

const LAYOUTS: Record<string, Layout> = {
  'conventional path': {
    entries: [{ name: '3D/3dmodel.model', data: mesh(1) }],
    expect: { width: 1, part: '3d/3dmodel.model' }
  },
  'rels target with a leading slash': {
    entries: [
      { name: '_rels/.rels', data: rels('/3D/main.model') },
      { name: 'a/other.model', data: mesh(9) },
      { name: '3D/main.model', data: mesh(2) }
    ],
    expect: { width: 2, part: '3d/main.model' }
  },
  'rels target without a leading slash': {
    entries: [
      { name: '_rels/.rels', data: rels('3D/main.model') },
      { name: 'a/other.model', data: mesh(9) },
      { name: '3D/main.model', data: mesh(3) }
    ],
    expect: { width: 3, part: '3d/main.model' }
  },
  'rels target in a different letter case': {
    entries: [
      { name: '_rels/.rels', data: rels('/3d/MAIN.MODEL') },
      { name: 'a/other.model', data: mesh(9) },
      { name: '3D/Main.model', data: mesh(4) }
    ],
    expect: { width: 4, part: '3d/main.model' }
  },
  'rels target that does not exist → first *.model': {
    entries: [
      { name: '_rels/.rels', data: rels('/3D/nope.model') },
      { name: 'a/first.model', data: mesh(5) },
      { name: '3D/second.model', data: mesh(9) }
    ],
    expect: { width: 5, part: 'a/first.model' }
  },
  'garbage rels → first *.model': {
    entries: [
      { name: '_rels/.rels', data: '\u0000\u0001not xml at all <<<"' },
      { name: 'a/first.model', data: mesh(6) }
    ],
    expect: { width: 6, part: 'a/first.model' }
  },
  'rels lists a non-model target first': {
    entries: [
      { name: '_rels/.rels', data: rels('/Metadata/thumb.png', '/3D/main.model') },
      { name: 'a/other.model', data: mesh(9) },
      { name: '3D/main.model', data: mesh(7) }
    ],
    expect: { width: 7, part: '3d/main.model' }
  },
  'no rels, two *.model entries → first in directory order': {
    entries: [
      { name: 'b/one.model', data: mesh(8) },
      { name: 'a/two.model', data: mesh(9) }
    ],
    expect: { width: 8, part: 'b/one.model' }
  },
  'conventional path wins over the rels target': {
    entries: [
      { name: '_rels/.rels', data: rels('/3D/main.model') },
      { name: '3D/main.model', data: mesh(9) },
      { name: '3D/3DModel.model', data: mesh(10) }
    ],
    expect: { width: 10, part: '3d/3dmodel.model' }
  },
  'upper-case rels entry name': {
    entries: [
      { name: '_RELS/.RELS', data: rels('/3D/main.model') },
      { name: 'a/other.model', data: mesh(9) },
      { name: '3D/main.model', data: mesh(13) }
    ],
    expect: { width: 13, part: '3d/main.model' }
  },
  'unterminated Target spanning the whole rels (regex shape probe)': {
    entries: [
      { name: '_rels/.rels', data: 'Target="' + 'a'.repeat(METADATA_CAP - 16) },
      { name: 'a/other.model', data: mesh(9) },
      { name: '3D/main.model', data: mesh(14) }
    ],
    expect: { width: 9, part: 'a/other.model' }
  },
  'many near-miss Targets (regex shape probe)': {
    entries: [
      { name: '_rels/.rels', data: 'Target="a.mode"'.repeat(500_000) + rels('/3D/main.model') },
      { name: 'a/other.model', data: mesh(9) },
      { name: '3D/main.model', data: mesh(15) }
    ],
    expect: { width: 15, part: '3d/main.model' }
  },
  'no model part': {
    entries: [
      { name: '_rels/.rels', data: rels('/3D/main.model') },
      { name: 'Metadata/x.txt', data: 'x' }
    ],
    expect: { code: 'E_MODEL_PARSE', message: '3MF contains no 3D model part' }
  },
  'rels with a bad CRC': {
    entries: [
      { name: '_rels/.rels', data: rels('/3D/main.model'), local: { crc: 1 }, central: { crc: 1 } },
      { name: '3D/main.model', data: mesh(11) }
    ],
    expect: { code: 'E_MODEL_PARSE', message: "3MF unzip failed: CRC mismatch for '_rels/.rels'" }
  },
  'rels one byte over the metadata cap': {
    entries: [
      { name: '_rels/.rels', data: 'x'.repeat(METADATA_CAP + 1) },
      { name: '3D/main.model', data: mesh(12) }
    ],
    expect: {
      code: 'E_MODEL_TOO_LARGE',
      message: `3MF part is too large: entry '_rels/.rels' claims ${METADATA_CAP + 1} B (> cap ${METADATA_CAP})`
    }
  }
};

const zipOf = (l: Layout): Uint8Array => buildZip(l.entries).bytes;

describe('parse3mf: primary model part across _rels/.rels layouts', () => {
  for (const [name, layout] of Object.entries(LAYOUTS)) {
    it(
      name,
      async () => {
        const want = layout.expect;
        if ('width' in want) {
          const scene = await parse3mf(zipOf(layout));
          expect(scene.bounds.max).toEqual([want.width, want.width, 0]);
        } else {
          const e = await parse3mf(zipOf(layout)).then(
            () => null,
            (err: unknown) => err
          );
          expect(e).toBeInstanceOf(ModelParseError);
          expect((e as ModelParseError).code).toBe(want.code);
          expect((e as ModelParseError).message).toBe(want.message);
        }
      },
      60_000
    );
  }
});

describe('detectPreviewKind names the part parse3mf loads, for every layout', () => {
  for (const [name, layout] of Object.entries(LAYOUTS)) {
    it(
      name,
      async () => {
        const bytes = zipOf(layout);
        const detection = await detectPreviewKind('x.3mf', bytes);
        const want = layout.expect;
        if ('width' in want) {
          expect(detection.kind).toBe('model');
          expect(detection.evidence.model).toEqual({ format: '3mf', part: want.part });
          // The loader really loads that part (not just some part).
          const scene = await parse3mf(bytes);
          expect(scene.bounds.max).toEqual([want.width, want.width, 0]);
        } else {
          // The loader fails → the detector does not route the file to the model viewer.
          expect(detection.kind).toBeNull();
          expect(detection.evidence.model).toBeUndefined();
          await expect(parse3mf(bytes)).rejects.toBeInstanceOf(ModelParseError);
        }
      },
      60_000
    );
  }
});
