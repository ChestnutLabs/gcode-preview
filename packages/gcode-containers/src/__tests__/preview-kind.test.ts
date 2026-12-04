import { describe, expect, it } from 'vitest';
import { detectPreviewKind, previewHint, locateModelPart, readDirectory, DEFAULT_CONTAINER_LIMITS } from '../index.js';
import { readDirectoryAt } from '../zip.js';
import { buildZip, putU32 } from './zip-builder.js';

const enc = new TextEncoder();
const MODEL = '<model><resources><object id="1"><mesh/></object></resources></model>';
const RELS_TO_3D = '<Relationships><Relationship Target="/3D/main.model" Id="rel0" Type="x"/></Relationships>';

const zip = (entries: { name: string; data: string; deflate?: boolean }[]) =>
  buildZip(entries.map((e) => ({ deflate: true, ...e }))).bytes;

/** A real-shaped Bambu/Orca sliced project: plate G-code, the 3D model part, rels, settings. */
const bambuSliced = () =>
  zip([
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: '_rels/.rels', data: RELS_TO_3D.replace('/3D/main.model', '/3D/3dmodel.model') },
    { name: '3D/3dmodel.model', data: MODEL },
    { name: 'Metadata/plate_1.gcode', data: 'G1 X1\n' },
    { name: 'Metadata/plate_2.gcode', data: 'G1 X2\n' },
    { name: 'Metadata/project_settings.config', data: '{}' }
  ]);

const blobOf = (b: Uint8Array) => new Blob([b]);

/** Binary STL with `n` triangles; the 80-byte header text is caller-chosen. */
function binaryStl(n: number, header = 'binary'): Uint8Array {
  const out = new Uint8Array(84 + 50 * n);
  out.set(enc.encode(header));
  putU32(out, 80, n);
  return out;
}

describe('previewHint (sync, non-authoritative)', () => {
  const pk = Uint8Array.of(0x50, 0x4b, 0x03, 0x04);
  const none = new Uint8Array(0);
  it.each([
    ['a.gcode', none, 'toolpath'],
    ['a.GCO', none, 'toolpath'],
    ['a.nc', none, 'toolpath'],
    ['a.gc', none, 'toolpath'],
    ['a.ngc', none, 'toolpath'],
    ['a.bgcode', none, 'toolpath'],
    ['noext', Uint8Array.of(0x47, 0x43, 0x44, 0x45), 'toolpath'],
    ['a.stl', none, 'model'],
    ['noext', enc.encode('solid x'), 'model'],
    ['a.3mf', pk, 'archive'],
    ['a.gcode.3mf', pk, 'archive'],
    ['a.stl', pk, 'archive'],
    ['readme.txt', none, null],
    ['a.gcode.bak', none, null]
  ])('%s -> %s', (name, prefix, want) => {
    expect(previewHint(name as string, prefix as Uint8Array)).toBe(want);
  });
});

describe('detectPreviewKind: plain files', () => {
  it('plain .gcode is a toolpath by name', async () => {
    expect(await detectPreviewKind('part.gcode', enc.encode('G1 X1\n'))).toEqual({
      kind: 'toolpath',
      evidence: { toolpath: { format: 'gcode' } },
      via: 'name',
      warnings: []
    });
  });

  it.each(['a.gcode', 'a.GCO', 'a.gc', 'a.nc', 'a.ngc'])(
    '%s is a toolpath by name, every listed extension',
    async (n) => {
      expect((await detectPreviewKind(n, enc.encode('G1\n'))).kind).toBe('toolpath');
    }
  );

  it.each(['a.gcode.bak', 'a.g', 'a.txt', 'gcode'])('%s is not a G-code name', async (n) => {
    expect((await detectPreviewKind(n, enc.encode('G1\n'))).kind).toBeNull();
  });

  it('null and undefined options both mean the default caps', async () => {
    const src = enc.encode('G1\n');
    expect((await detectPreviewKind('a.gcode', src, undefined)).kind).toBe('toolpath');
    expect((await detectPreviewKind('a.gcode', src, null as never)).kind).toBe('toolpath');
    expect((await detectPreviewKind('a.gcode', src, { limits: undefined })).kind).toBe('toolpath');
    expect((await detectPreviewKind('a.gcode', src, { limits: null as never })).kind).toBe('toolpath');
  });

  it('.bgcode is a toolpath by its GCDE magic, whatever the name', async () => {
    const bytes = Uint8Array.of(0x47, 0x43, 0x44, 0x45, 1, 0, 0, 0);
    expect(await detectPreviewKind('whatever.bin', bytes)).toEqual({
      kind: 'toolpath',
      evidence: { toolpath: { format: 'bgcode' } },
      via: 'magic',
      warnings: []
    });
  });

  it('a .bgcode name without the magic is null with a warning', async () => {
    const r = await detectPreviewKind('x.bgcode', enc.encode('G1 X1\n'));
    expect(r.kind).toBeNull();
    expect(r.warnings.map((w) => w.code)).toEqual(['preview-kind-name-mismatch']);
  });

  it('an unknown file is null with no evidence', async () => {
    expect(await detectPreviewKind('notes.txt', enc.encode('hello'))).toEqual({
      kind: null,
      evidence: {},
      via: 'name',
      warnings: []
    });
  });

  it('ascii STL is a model', async () => {
    const r = await detectPreviewKind('a.stl', enc.encode('solid cube\nendsolid cube\n'));
    expect(r).toMatchObject({ kind: 'model', evidence: { model: { format: 'stl-ascii' } }, via: 'magic' });
  });

  it('ascii STL behind a BOM-sized prefix (solid at offset 3)', async () => {
    const bytes = Uint8Array.of(0xef, 0xbb, 0xbf, ...enc.encode('solid x'));
    expect((await detectPreviewKind('a.stl', bytes)).evidence.model?.format).toBe('stl-ascii');
  });

  it('"solid" at byte offset 4 (the highest accepted) is an ASCII STL, by bytes and by hint', async () => {
    const bytes = enc.encode('    solid x');
    expect((await detectPreviewKind('a.dat', bytes)).evidence).toEqual({ model: { format: 'stl-ascii' } });
    expect(previewHint('a.dat', bytes)).toBe('model');
  });

  it('"solid" at offset 5 is not an STL', async () => {
    expect((await detectPreviewKind('a.txt', enc.encode('12345solid'))).kind).toBeNull();
  });

  it('binary STL by the size rule 84 + 50n', async () => {
    const r = await detectPreviewKind('a.stl', binaryStl(2));
    expect(r).toMatchObject({ kind: 'model', evidence: { model: { format: 'stl-binary' } }, via: 'magic' });
  });

  it('a binary STL whose header starts with "solid" is binary, not ascii', async () => {
    const r = await detectPreviewKind('a.stl', binaryStl(3, 'solid exported by CAD'));
    expect(r.evidence.model?.format).toBe('stl-binary');
  });

  // The model loader (parseStl) takes its binary path for a non-"solid" header at ANY size >= 84 + 50n - 2
  // (trailing bytes are fine), and for a "solid" header only at exactly 84 + 50n. detectPreviewKind must agree.
  it.each([
    ['exact', 0],
    ['2 bytes short (the loader never reads the last attribute word)', -2],
    ['100 bytes of trailing data', 100],
    ['1 byte of trailing data', 1]
  ])(
    'non-solid header, 84 + 50n %s: binary STL, by bytes and by Blob, with or without a .stl name',
    async (_l, delta) => {
      const bytes = new Uint8Array(84 + 50 * 2 + delta);
      putU32(bytes, 80, 2);
      for (const name of ['part.stl', 'part.dat']) {
        for (const src of [bytes, blobOf(bytes)]) {
          expect(await detectPreviewKind(name, src)).toEqual({
            kind: 'model',
            evidence: { model: { format: 'stl-binary' } },
            via: 'magic',
            warnings: []
          });
        }
      }
    }
  );

  it('non-solid header, 3 bytes short of 84 + 50n: not a binary STL; only the .stl name still routes it', async () => {
    const bytes = new Uint8Array(84 + 50 * 2 - 3);
    putU32(bytes, 80, 2);
    expect(await detectPreviewKind('part.dat', bytes)).toEqual({ kind: null, evidence: {}, via: 'name', warnings: [] });
    expect(await detectPreviewKind('part.stl', bytes)).toEqual({
      kind: 'model',
      evidence: { model: { format: 'stl' } },
      via: 'name',
      warnings: []
    });
  });

  it('a "solid" header with trailing bytes (or 2 short) is ASCII, not binary; only the exact size makes it binary', async () => {
    const bytes = new Uint8Array(84 + 50 * 2 + 1);
    bytes.set(enc.encode('solid x'));
    putU32(bytes, 80, 2);
    expect((await detectPreviewKind('a.stl', bytes)).evidence).toEqual({ model: { format: 'stl-ascii' } });
    const short = new Uint8Array(84 + 50 * 2 - 2);
    short.set(enc.encode('solid x'));
    putU32(short, 80, 2);
    expect((await detectPreviewKind('a.stl', short)).evidence).toEqual({ model: { format: 'stl-ascii' } });
  });

  it('an unnamed 100-byte non-STL file with a count that does not fit is not an STL', async () => {
    const bytes = new Uint8Array(100);
    putU32(bytes, 80, 5);
    expect((await detectPreviewKind('a.dat', bytes)).kind).toBeNull();
  });

  it('an 84-byte file with a zero triangle count is not an STL', async () => {
    expect((await detectPreviewKind('a.dat', new Uint8Array(84))).kind).toBeNull();
  });

  it('a Blob gives the same answers as bytes for plain files', async () => {
    expect((await detectPreviewKind('a.stl', blobOf(binaryStl(1)))).evidence.model?.format).toBe('stl-binary');
    expect((await detectPreviewKind('a.gcode', blobOf(enc.encode('G1\n')))).kind).toBe('toolpath');
  });
});

describe('detectPreviewKind: 3MF archives', () => {
  const sources = (bytes: Uint8Array) =>
    [
      ['bytes', bytes],
      ['blob', blobOf(bytes)]
    ] as const;

  it.each(sources(bambuSliced()))(
    'Bambu-style sliced project (plates + model + rels) routes to toolpath [%s]',
    async (_l, src) => {
      const r = await detectPreviewKind('benchy.gcode.3mf', src);
      expect(r).toEqual({
        kind: 'toolpath',
        evidence: { toolpath: { format: 'gcode-3mf', plates: 2 }, model: { format: '3mf', part: '3d/3dmodel.model' } },
        via: 'archive',
        warnings: []
      });
    }
  );

  it.each(
    sources(
      zip([
        { name: '[Content_Types].xml', data: '<Types/>' },
        { name: '3D/3dmodel.model', data: MODEL }
      ])
    )
  )('source 3MF at the conventional path is a model [%s]', async (_l, src) => {
    expect(await detectPreviewKind('cube.3mf', src)).toEqual({
      kind: 'model',
      evidence: { model: { format: '3mf', part: '3d/3dmodel.model' } },
      via: 'archive',
      warnings: []
    });
  });

  it.each(
    sources(
      zip([
        { name: '_rels/.rels', data: RELS_TO_3D },
        { name: '3D/Main.model', data: MODEL }
      ])
    )
  )('source 3MF found through the OPC root relationship [%s]', async (_l, src) => {
    const r = await detectPreviewKind('cube.3mf', src);
    expect(r.kind).toBe('model');
    expect(r.evidence).toEqual({ model: { format: '3mf', part: '3d/main.model' } });
  });

  it('OPC relationship wins over an earlier unrelated .model entry', async () => {
    const src = zip([
      { name: 'Other/a.model', data: MODEL },
      { name: '_rels/.rels', data: RELS_TO_3D },
      { name: '3D/main.model', data: MODEL }
    ]);
    expect((await detectPreviewKind('x.3mf', src)).evidence.model?.part).toBe('3d/main.model');
  });

  it('falls back to any *.model entry', async () => {
    const src = zip([{ name: 'Models/thing.model', data: MODEL }]);
    expect((await detectPreviewKind('x.3mf', src)).evidence.model?.part).toBe('models/thing.model');
  });

  it('a sliced archive with plates but no model part is a toolpath with no model evidence', async () => {
    const src = zip([{ name: 'Metadata/plate_3.gcode', data: 'G1\n' }]);
    expect(await detectPreviewKind('x.gcode.3mf', src)).toEqual({
      kind: 'toolpath',
      evidence: { toolpath: { format: 'gcode-3mf', plates: 1 } },
      via: 'archive',
      warnings: []
    });
  });

  it('plate-like names that are not plate payloads do not count', async () => {
    const src = zip([
      { name: 'Metadata/plate_1.png', data: 'x' },
      { name: 'Metadata/plate_1.gcode.md5', data: 'x' },
      { name: 'Other/plate_1.gcode', data: 'x' },
      { name: '3D/3dmodel.model', data: MODEL }
    ]);
    expect((await detectPreviewKind('x.3mf', src)).kind).toBe('model');
  });

  it('a non-3MF zip is null with an unrecognized warning', async () => {
    const r = await detectPreviewKind('photos.zip', zip([{ name: 'a.txt', data: 'hello' }]));
    expect(r).toEqual({
      kind: null,
      evidence: {},
      via: 'archive',
      warnings: [
        { code: 'preview-kind-archive-unrecognized', message: 'archive has neither plate G-code nor a 3MF model part' }
      ]
    });
  });

  it('a corrupt _rels/.rels keeps the plate G-code answer and warns about the model side', async () => {
    const built = buildZip([
      { name: '_rels/.rels', data: RELS_TO_3D, deflate: true, payload: Uint8Array.of(0xff, 0xff, 0xff, 0xff) },
      { name: 'Metadata/plate_1.gcode', data: 'G1\n', deflate: true }
    ]);
    const r = await detectPreviewKind('x.gcode.3mf', built.bytes);
    expect(r.kind).toBe('toolpath');
    expect(r.evidence).toEqual({ toolpath: { format: 'gcode-3mf', plates: 1 } });
    expect(r.warnings.map((w) => w.code)).toEqual(['preview-kind-model-part-unreadable']);
  });

  it('hostile entry names are reported by the directory read and never counted', async () => {
    const src = zip([
      { name: '../Metadata/plate_1.gcode', data: 'x' },
      { name: '3D/3dmodel.model', data: MODEL }
    ]);
    const r = await detectPreviewKind('x.3mf', src);
    expect(r.kind).toBe('model');
    expect(r.warnings.map((w) => w.code)).toEqual(['container-entry-hostile-name']);
  });
});

describe('detectPreviewKind: caps and hostile archives', () => {
  it('too many entries -> null, E_CONTAINER_LIMIT_ENTRIES in the warning', async () => {
    const src = zip([
      { name: 'a.txt', data: '1' },
      { name: 'b.txt', data: '2' },
      { name: 'c.txt', data: '3' }
    ]);
    for (const s of [src, blobOf(src)]) {
      const r = await detectPreviewKind('x.3mf', s, { limits: { maxEntries: 2 } });
      expect(r.kind).toBeNull();
      expect(r.warnings).toEqual([
        { code: 'preview-kind-archive-unreadable', message: 'E_CONTAINER_LIMIT_ENTRIES: archive has 3 entries (> 2)' }
      ]);
    }
  });

  it('an entry name over maxEntryNameBytes -> null with E_CONTAINER_LIMIT_NAME', async () => {
    const src = zip([{ name: 'a'.repeat(20), data: '1' }]);
    const r = await detectPreviewKind('x.3mf', src, { limits: { maxEntryNameBytes: 10 } });
    expect(r.warnings[0].message.startsWith('E_CONTAINER_LIMIT_NAME:')).toBe(true);
    expect(r.kind).toBeNull();
  });

  it('a ZIP64 EOCD sentinel -> null with E_CONTAINER_ZIP64, for bytes and Blob', async () => {
    const bytes = zip([{ name: '3D/3dmodel.model', data: MODEL }]);
    putU32(bytes, bytes.length - 6, 0xffffffff); // cdOffset sentinel
    for (const s of [bytes, blobOf(bytes)]) {
      const r = await detectPreviewKind('x.3mf', s);
      expect(r.kind).toBeNull();
      expect(r.warnings[0].message.startsWith('E_CONTAINER_ZIP64:')).toBe(true);
    }
  });

  it('a rels entry past maxMetadataBytes is refused, not read (Blob and bytes)', async () => {
    const big = RELS_TO_3D + ' '.repeat(2000);
    const src = zip([
      { name: '_rels/.rels', data: big },
      { name: '3D/main.model', data: MODEL },
      { name: 'Metadata/plate_1.gcode', data: 'G1\n' }
    ]);
    for (const s of [src, blobOf(src)]) {
      const r = await detectPreviewKind('x.3mf', s, { limits: { maxMetadataBytes: 1000 } });
      expect(r.kind).toBe('toolpath');
      expect(r.evidence.model).toBeUndefined();
      expect(r.warnings[0].code).toBe('preview-kind-model-part-unreadable');
      expect(r.warnings[0].message.startsWith('E_CONTAINER_LIMIT_EXPANDED:')).toBe(true);
    }
  });

  it('the archive-wide expanded total also bounds the rels read', async () => {
    const src = zip([
      { name: '_rels/.rels', data: RELS_TO_3D },
      { name: '3D/main.model', data: MODEL }
    ]);
    const r = await detectPreviewKind('x.3mf', src, { limits: { maxExpandedBytesTotal: 10 } });
    expect(r.evidence.model).toBeUndefined();
    expect(r.warnings[0].message.startsWith('E_CONTAINER_LIMIT_TOTAL:')).toBe(true);
  });

  it('a Blob whose central directory starts before the 64 KiB tail reads it with its own bounded slice', async () => {
    // ~900 entries with 100-byte names: central directory ~ 130 KB, bigger than the 64 KiB tail window.
    const entries = Array.from({ length: 900 }, (_, i) => ({
      name: `Metadata/pad_${String(i).padStart(4, '0')}_${'x'.repeat(80)}.txt`,
      data: 'p'
    }));
    entries.push({ name: 'Metadata/plate_1.gcode', data: 'G1\n' });
    entries.push({ name: '3D/3dmodel.model', data: MODEL });
    const built = buildZip(entries.map((e) => ({ deflate: true, ...e })));
    const bytes = built.bytes;
    const cdStart = built.cdOffset;
    const r = await detectPreviewKind('x.gcode.3mf', blobOf(bytes));
    expect(r.evidence).toEqual({
      toolpath: { format: 'gcode-3mf', plates: 1 },
      model: { format: '3mf', part: '3d/3dmodel.model' }
    });
    // ...and a cap below the directory size refuses it rather than reading it.
    const capped = await detectPreviewKind('x.gcode.3mf', blobOf(bytes), { limits: { maxMetadataBytes: 50_000 } });
    expect(capped.kind).toBeNull();
    expect(capped.warnings).toEqual([
      {
        code: 'preview-kind-archive-unreadable',
        message: `E_CONTAINER_LIMIT_EXPANDED: central directory region of ${bytes.length - cdStart} B exceeds maxMetadataBytes (50000)`
      }
    ]);
  });

  it('a central directory that starts EXACTLY at the tail window is read from the tail, uncapped by maxMetadataBytes', async () => {
    const entries = [
      { name: 'Metadata/plate_1.gcode', data: 'G1\n', deflate: true },
      { name: '3D/3dmodel.model', data: MODEL, deflate: true }
    ];
    const probe = buildZip(entries);
    // Pad between the directory and the EOCD so the directory starts at exactly size - 65558 (64 KiB + 22).
    const gap = new Uint8Array(65558 - probe.cdSize - 22);
    const built = buildZip(entries, { gapBeforeEocd: gap });
    expect(built.bytes.length - built.cdOffset).toBe(65558);
    // The 65 558-byte region exceeds a 50 000-byte cap, but it is the tail window, which is always read.
    const r = await detectPreviewKind('x.gcode.3mf', blobOf(built.bytes), { limits: { maxMetadataBytes: 50_000 } });
    expect(r).toEqual({
      kind: 'toolpath',
      evidence: { toolpath: { format: 'gcode-3mf', plates: 1 }, model: { format: '3mf', part: '3d/3dmodel.model' } },
      via: 'archive',
      warnings: []
    });
    // One byte earlier it IS a spill and the cap applies.
    const spill = buildZip(entries, { gapBeforeEocd: new Uint8Array(gap.length + 1) });
    const capped = await detectPreviewKind('x.gcode.3mf', blobOf(spill.bytes), {
      limits: { maxMetadataBytes: 50_000 }
    });
    expect(capped.kind).toBeNull();
    expect(capped.warnings[0].message).toBe(
      'E_CONTAINER_LIMIT_EXPANDED: central directory region of 65559 B exceeds maxMetadataBytes (50000)'
    );
  });

  it('a Blob read touches only the head and the tail, never the middle', async () => {
    const payload = 'G1 X1\n'.repeat(60000); // ~360 KB deflates small, but make it stored-size relevant
    const bytes = buildZip([
      { name: 'Metadata/plate_1.gcode', data: payload },
      { name: '3D/3dmodel.model', data: MODEL }
    ]).bytes;
    const ranges: [number, number][] = [];
    const spy = {
      size: bytes.length,
      slice: (s = 0, e = bytes.length) => {
        ranges.push([s, e]);
        return { arrayBuffer: async () => bytes.slice(s, e).buffer };
      }
    };
    const r = await detectPreviewKind('x.gcode.3mf', spy);
    expect(r.kind).toBe('toolpath');
    expect(bytes.length).toBeGreaterThan(300_000);
    expect(ranges[0]).toEqual([0, 128]);
    // The second read starts at the tail window: the last 64 KiB + 22 bytes, not the 360 KB payload.
    expect(ranges[1]).toEqual([bytes.length - (64 * 1024 + 22), bytes.length]);
    expect(ranges).toHaveLength(2);
  });

  /** A Blob stand-in that records every slice range asked for. */
  const spyBlob = (bytes: Uint8Array) => {
    const ranges: [number, number][] = [];
    return {
      ranges,
      blob: {
        size: bytes.length,
        slice: (s = 0, e = bytes.length) => {
          ranges.push([s, e]);
          return { arrayBuffer: async () => bytes.slice(s, e).buffer };
        }
      }
    };
  };

  it('a STORED rels entry that claims more than maxMetadataBytes is refused BEFORE its slice is read', async () => {
    const built = buildZip([
      { name: '_rels/.rels', data: RELS_TO_3D + ' '.repeat(5000) }, // stored: compressedSize ~5.1 KB
      { name: '3D/main.model', data: MODEL },
      { name: 'Metadata/plate_1.gcode', data: 'G1\n' }
    ]);
    const { blob, ranges } = spyBlob(built.bytes);
    const r = await detectPreviewKind('x.gcode.3mf', blob, { limits: { maxMetadataBytes: 1000 } });
    expect(r.kind).toBe('toolpath');
    expect(r.warnings.map((w) => w.code)).toEqual(['preview-kind-model-part-unreadable']);
    expect(r.warnings[0].message.startsWith('E_CONTAINER_LIMIT_EXPANDED:')).toBe(true);
    // Only the head and the (whole, because the file is small) tail were read: no slice for the rels payload.
    expect(ranges).toEqual([
      [0, 128],
      [0, built.bytes.length]
    ]);
  });

  it('the OPC relationship fallback works through a Blob when the rels is NOT the first entry', async () => {
    const built = buildZip([
      { name: 'Metadata/plate_1.gcode', data: 'G1 X1\n', deflate: true },
      { name: 'Metadata/pad.txt', data: 'padding padding padding' },
      { name: '_rels/.rels', data: RELS_TO_3D, deflate: true, localExtra: Uint8Array.of(1, 2, 3, 4, 5, 6, 7) },
      { name: '3D/Main.model', data: MODEL, deflate: true }
    ]);
    expect(built.locals[2].offset).toBeGreaterThan(0);
    const { blob, ranges } = spyBlob(built.bytes);
    const r = await detectPreviewKind('x.gcode.3mf', blob);
    expect(r.evidence).toEqual({
      toolpath: { format: 'gcode-3mf', plates: 1 },
      model: { format: '3mf', part: '3d/main.model' }
    });
    // head, tail, then the 30-byte local header and the rels entry's own local record at its real offset.
    expect(ranges[2]).toEqual([built.locals[2].offset, built.locals[2].offset + 30]);
    expect(ranges[3]).toEqual([built.locals[2].offset, built.locals[3].offset]);
    expect(ranges).toHaveLength(4);
  });

  it('a central directory whose size runs past the end of a large Blob is E_CONTAINER_FORMAT "extends past"', async () => {
    const entries = Array.from({ length: 900 }, (_, i) => ({
      name: `Metadata/pad_${String(i).padStart(4, '0')}_${'x'.repeat(80)}.txt`,
      data: 'p'
    }));
    const built = buildZip(entries);
    putU32(built.bytes, built.eocdOffset + 12, built.cdSize + 5000);
    for (const s of [built.bytes, blobOf(built.bytes)]) {
      const r = await detectPreviewKind('x.3mf', s);
      expect(r.warnings).toEqual([
        {
          code: 'preview-kind-archive-unreadable',
          message: 'E_CONTAINER_FORMAT: central directory extends past the archive'
        }
      ]);
    }
  });

  it('a rels whose local header offset is past the end reports the bad local header, by bytes and by Blob', async () => {
    const built = buildZip([
      { name: '_rels/.rels', data: RELS_TO_3D, deflate: true, central: { localHeaderOffset: 5_000_000 } },
      { name: 'Metadata/plate_1.gcode', data: 'G1\n', deflate: true }
    ]);
    for (const s of [built.bytes, blobOf(built.bytes)]) {
      const r = await detectPreviewKind('x.gcode.3mf', s);
      expect(r.kind).toBe('toolpath');
      expect(r.warnings).toEqual([
        {
          code: 'preview-kind-model-part-unreadable',
          message: "E_CONTAINER_FORMAT: bad local header for '_rels/.rels'"
        }
      ]);
    }
  });

  it('an archive with no plates and an unreadable rels is null with ONLY the unreadable warning', async () => {
    const built = buildZip([
      { name: '_rels/.rels', data: RELS_TO_3D, deflate: true, payload: Uint8Array.of(0xff, 0xff, 0xff, 0xff) },
      { name: 'a.txt', data: 'x' }
    ]);
    const r = await detectPreviewKind('x.3mf', built.bytes);
    expect(r.kind).toBeNull();
    expect(r.warnings.map((w) => w.code)).toEqual(['preview-kind-model-part-unreadable']);
  });

  it('truncated archives (no EOCD) are null, never a throw', async () => {
    const bytes = bambuSliced();
    const cut = bytes.subarray(0, bytes.length - 30);
    for (const s of [cut, blobOf(cut)]) {
      const r = await detectPreviewKind('x.3mf', s);
      expect(r.kind).toBeNull();
      expect(r.warnings[0].message.startsWith('E_CONTAINER_FORMAT:')).toBe(true);
    }
  });

  it('invalid limits throw E_CONTAINER_OPTION', async () => {
    await expect(detectPreviewKind('a.gcode', enc.encode('G1'), { limits: { maxEntries: NaN } })).rejects.toMatchObject(
      {
        code: 'E_CONTAINER_OPTION'
      }
    );
  });
});

describe('readDirectoryAt / readDirectory stay equivalent', () => {
  it('readDirectory returns exactly what readDirectoryAt(bytes, 0) returns, hostile names and duplicates included', () => {
    const bytes = zip([
      { name: 'A.txt', data: '1' },
      { name: 'a.txt', data: '2' },
      { name: '../evil', data: '3' },
      { name: 'dir/', data: '' },
      { name: 'Metadata/plate_1.gcode', data: 'G1\n' }
    ]);
    const a = readDirectory(bytes, DEFAULT_CONTAINER_LIMITS);
    expect(a).toEqual(readDirectoryAt(bytes, 0, DEFAULT_CONTAINER_LIMITS));
    expect(a.entries.map((e) => e.name)).toEqual(['a.txt', 'metadata/plate_1.gcode']);
    expect(a.warnings.map((w) => w.code)).toEqual(['container-duplicate-entry', 'container-entry-hostile-name']);
  });

  it('a tail window starting at the central directory gives the same entries as the whole archive', () => {
    const built = buildZip([
      { name: 'Metadata/plate_1.gcode', data: 'G1\n', deflate: true },
      { name: '3D/3dmodel.model', data: MODEL, deflate: true }
    ]);
    const whole = readDirectory(built.bytes, DEFAULT_CONTAINER_LIMITS);
    expect(readDirectoryAt(built.bytes.subarray(built.cdOffset), built.cdOffset, DEFAULT_CONTAINER_LIMITS)).toEqual(
      whole
    );
    expect(whole.entries.map((e) => e.name)).toEqual(['metadata/plate_1.gcode', '3d/3dmodel.model']);
  });

  it('a window that starts after the central directory start is E_CONTAINER_FORMAT', () => {
    const bytes = bambuSliced();
    const base = bytes.length - 30;
    expect(() => readDirectoryAt(bytes.subarray(base), base, DEFAULT_CONTAINER_LIMITS)).toThrowError(
      /starts before the bytes that were read/
    );
  });
});

describe('locateModelPart', () => {
  const entry = (name: string) => ({ name }) as never;
  it('does not read the rels when the conventional path exists', async () => {
    let reads = 0;
    const part = await locateModelPart([entry('_rels/.rels'), entry('3d/3dmodel.model')], async () => {
      reads++;
      return '';
    });
    expect(part?.name).toBe('3d/3dmodel.model');
    expect(reads).toBe(0);
  });
  it('propagates a rels read failure', async () => {
    await expect(
      locateModelPart([entry('_rels/.rels')], async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
  });
  it('returns undefined when there is no model part', async () => {
    expect(await locateModelPart([entry('a.txt')], async () => '')).toBeUndefined();
  });
});
