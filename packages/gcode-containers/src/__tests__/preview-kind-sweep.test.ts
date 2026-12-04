/**
 * Mutation-sweep cases for preview-kind.ts / model-part.ts: each block kills survivors of a per-clause sweep
 * (literal expectations only). The STL count bytes, name regexes, cap boundaries and read ranges are the
 * clauses the original suite pinned only at one value.
 */
import { describe, expect, it } from 'vitest';
import { detectPreviewKind, previewHint, locateModelPart } from '../index.js';
import { readCentralDirectoryLocation } from '../zip.js';
import { buildZip, putU32 } from './zip-builder.js';

const enc = new TextEncoder();
const MODEL = '<model><resources><object id="1"><mesh/></object></resources></model>';
const RELS_TO_3D = '<Relationships><Relationship Target="/3D/main.model" Id="rel0" Type="x"/></Relationships>';
const none = new Uint8Array(0);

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

describe('file-name regexes: anchors and case', () => {
  it('previewHint: ".stl" must end the name and is case-insensitive', () => {
    expect(previewHint('part.stl.bak', none)).toBeNull();
    expect(previewHint('PART.STL', none)).toBe('model');
  });

  it('detectPreviewKind: a ".stl.bak" name is not an STL; ".STL" is, by name', async () => {
    expect(await detectPreviewKind('part.stl.bak', enc.encode('hello'))).toEqual({
      kind: null,
      evidence: {},
      via: 'name',
      warnings: []
    });
    expect(await detectPreviewKind('PART.STL', enc.encode('hello'))).toEqual({
      kind: 'model',
      evidence: { model: { format: 'stl' } },
      via: 'name',
      warnings: []
    });
  });

  it('previewHint: ".bgcode" must end the name and is case-insensitive', () => {
    expect(previewHint('x.bgcode.bak', none)).toBeNull();
    expect(previewHint('X.BGCODE', none)).toBe('toolpath');
  });

  it('detectPreviewKind: a ".bgcode.bak" name raises no mismatch; ".BGCODE" without GCDE does, with its exact text', async () => {
    expect(await detectPreviewKind('x.bgcode.bak', enc.encode('G1 X1\n'))).toEqual({
      kind: null,
      evidence: {},
      via: 'name',
      warnings: []
    });
    expect(await detectPreviewKind('x.BGCODE', enc.encode('G1 X1\n'))).toEqual({
      kind: null,
      evidence: {},
      via: 'name',
      warnings: [
        { code: 'preview-kind-name-mismatch', message: "'x.BGCODE' is named .bgcode but does not start with GCDE" }
      ]
    });
  });
});

describe('binary STL: every byte of the triangle count counts', () => {
  /** A Blob that only ever serves its first bytes, with a claimed size (detect reads 128 head bytes for a non-ZIP). */
  const claimed = (head: Uint8Array, size: number) => ({
    size,
    slice: (s = 0, e = size) => ({
      arrayBuffer: async () => head.slice(s, Math.min(e, head.length)).buffer
    })
  });
  const solidHead = (n: number): Uint8Array => {
    const h = new Uint8Array(128);
    h.set(enc.encode('solid x'));
    putU32(h, 80, n);
    return h;
  };

  // A "solid" header is binary only at EXACTLY 84 + 50n, so the exact size proves the count was read in full.
  it.each([
    ['byte 81 (n = 256)', 256],
    ['byte 82 (n = 65536)', 65536],
    ['byte 83 (n = 2^24)', 16777216],
    ['the top bit of byte 83 (n = 2^31, unsigned)', 2147483648]
  ])('count in %s: exact size is binary', async (_l, n) => {
    const r = await detectPreviewKind('a.stl', claimed(solidHead(n), 84 + 50 * n));
    expect(r).toEqual({ kind: 'model', evidence: { model: { format: 'stl-binary' } }, via: 'magic', warnings: [] });
  });

  it('a small non-STL file whose count has the top bit set is not a binary STL (n is unsigned)', async () => {
    const bytes = new Uint8Array(200);
    putU32(bytes, 80, 0x80000000);
    for (const src of [bytes, spyBlob(bytes).blob]) {
      expect(await detectPreviewKind('a.dat', src)).toEqual({ kind: null, evidence: {}, via: 'name', warnings: [] });
    }
  });
});

describe('Blob reads: ranges and failure text', () => {
  it('a Blob smaller than 128 bytes is read as [0, size], not past it', async () => {
    const { blob, ranges } = spyBlob(enc.encode('G1 X1\n'));
    expect((await detectPreviewKind('a.gcode', blob)).kind).toBe('toolpath');
    expect(ranges).toEqual([[0, 6]]);
  });

  it('an archive that cannot be parsed is reported with via "archive" and the container message', async () => {
    const bytes = Uint8Array.of(0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4);
    expect(await detectPreviewKind('x.3mf', bytes)).toEqual({
      kind: null,
      evidence: {},
      via: 'archive',
      warnings: [
        {
          code: 'preview-kind-archive-unreadable',
          message: 'E_CONTAINER_FORMAT: not a ZIP archive (no end-of-central-directory)'
        }
      ]
    });
  });

  it('a Blob whose tail read rejects: null, "archive could not be read: <error>", never a throw', async () => {
    const head = Uint8Array.of(0x50, 0x4b, 0x03, 0x04);
    const blob = {
      size: 1000,
      slice: (s = 0, e = 1000) => ({
        arrayBuffer: async () => {
          if (s === 0 && e === 128) return head.slice().buffer;
          throw new Error('disk gone');
        }
      })
    };
    expect(await detectPreviewKind('x.3mf', blob)).toEqual({
      kind: null,
      evidence: {},
      via: 'archive',
      warnings: [{ code: 'preview-kind-archive-unreadable', message: 'archive could not be read: Error: disk gone' }]
    });
  });

  it('a Blob whose rels read rejects keeps the plate answer and says why, as "model part could not be located"', async () => {
    const built = buildZip([
      { name: 'Metadata/plate_1.gcode', data: 'G1 X1\n', deflate: true },
      { name: '_rels/.rels', data: RELS_TO_3D.replace('main', 'Main'), deflate: true },
      { name: '3D/Main.model', data: MODEL, deflate: true }
    ]);
    const relsAt = built.locals[1].offset;
    const blob = {
      size: built.bytes.length,
      slice: (s = 0, e = built.bytes.length) => ({
        arrayBuffer: async () => {
          if (s === relsAt) throw new Error('flaky');
          return built.bytes.slice(s, e).buffer;
        }
      })
    };
    expect(await detectPreviewKind('x.gcode.3mf', blob)).toEqual({
      kind: 'toolpath',
      evidence: { toolpath: { format: 'gcode-3mf', plates: 1 } },
      via: 'archive',
      warnings: [
        { code: 'preview-kind-model-part-unreadable', message: 'model part could not be located: Error: flaky' }
      ]
    });
  });
});

describe('Blob caps: exactly at the limit', () => {
  const padded = () => {
    const entries = Array.from({ length: 900 }, (_, i) => ({
      name: `Metadata/pad_${String(i).padStart(4, '0')}_${'x'.repeat(80)}.txt`,
      data: 'p'
    }));
    entries.push({ name: 'Metadata/plate_1.gcode', data: 'G1\n' });
    entries.push({ name: '3D/3dmodel.model', data: MODEL });
    return buildZip(entries.map((e) => ({ deflate: true, ...e })));
  };

  it('a central directory region of EXACTLY maxMetadataBytes is read; one byte over is refused', async () => {
    const built = padded();
    const region = built.bytes.length - built.cdOffset;
    expect(region).toBeGreaterThan(64 * 1024 + 22);
    const ok = await detectPreviewKind('x.gcode.3mf', new Blob([built.bytes]), {
      limits: { maxMetadataBytes: region }
    });
    expect(ok.kind).toBe('toolpath');
    expect(ok.warnings).toEqual([]);
    const over = await detectPreviewKind('x.gcode.3mf', new Blob([built.bytes]), {
      limits: { maxMetadataBytes: region - 1 }
    });
    expect(over.warnings).toEqual([
      {
        code: 'preview-kind-archive-unreadable',
        message: `E_CONTAINER_LIMIT_EXPANDED: central directory region of ${region} B exceeds maxMetadataBytes (${region - 1})`
      }
    ]);
  });

  it('a STORED rels of EXACTLY maxMetadataBytes is read through a Blob', async () => {
    const rels = RELS_TO_3D.replace('3dmodel', 'Main');
    const built = buildZip([
      { name: 'Metadata/plate_1.gcode', data: 'G1\n' },
      { name: '_rels/.rels', data: rels },
      { name: '3D/main.model', data: MODEL }
    ]);
    const cap = enc.encode(rels).length;
    const r = await detectPreviewKind('x.gcode.3mf', spyBlob(built.bytes).blob, { limits: { maxMetadataBytes: cap } });
    expect(r.evidence.model).toEqual({ format: '3mf', part: '3d/main.model' });
    expect(r.warnings).toEqual([]);
  });

  it('the pre-check names the entry and both sizes', async () => {
    const data = RELS_TO_3D + ' '.repeat(5000);
    const built = buildZip([
      // The directory claims a different uncompressed size, so the message can only be quoting the COMPRESSED size.
      { name: '_rels/.rels', data, central: { uncompressedSize: 123 } },
      { name: '3D/main.model', data: MODEL },
      { name: 'Metadata/plate_1.gcode', data: 'G1\n' }
    ]);
    const r = await detectPreviewKind('x.gcode.3mf', spyBlob(built.bytes).blob, { limits: { maxMetadataBytes: 1000 } });
    expect(r.warnings).toEqual([
      {
        code: 'preview-kind-model-part-unreadable',
        message: `E_CONTAINER_LIMIT_EXPANDED: entry '_rels/.rels' is ${enc.encode(data).length} B (> cap 1000)`
      }
    ]);
  });

  it('the pre-check bounds COMPRESSED bytes: a small deflated rels that inflates past the cap is read, then refused by the inflate cap', async () => {
    const built = buildZip([
      { name: 'Metadata/plate_1.gcode', data: 'G1\n' },
      { name: '_rels/.rels', data: RELS_TO_3D + ' '.repeat(5000), deflate: true },
      { name: '3D/main.model', data: MODEL }
    ]);
    const { blob, ranges } = spyBlob(built.bytes);
    const r = await detectPreviewKind('x.gcode.3mf', blob, { limits: { maxMetadataBytes: 1000 } });
    expect(r.warnings.map((w) => w.code)).toEqual(['preview-kind-model-part-unreadable']);
    expect(r.warnings[0].message.startsWith('E_CONTAINER_LIMIT_EXPANDED:')).toBe(true);
    expect(r.warnings[0].message).toBe(
      `E_CONTAINER_LIMIT_EXPANDED: entry '_rels/.rels' claims ${RELS_TO_3D.length + 5000} B (> cap 1000)`
    );
    // head, tail, header slice and local-record slice: the entry WAS read.
    expect(ranges).toHaveLength(4);
  });

  it('a rels whose local header starts within 30 bytes of the end is read as [offset, size], not past it', async () => {
    const probe = buildZip([
      { name: '_rels/.rels', data: RELS_TO_3D, deflate: true },
      { name: 'Metadata/plate_1.gcode', data: 'G1\n', deflate: true }
    ]);
    const size = probe.bytes.length;
    const built = buildZip([
      { name: '_rels/.rels', data: RELS_TO_3D, deflate: true, central: { localHeaderOffset: size - 10 } },
      { name: 'Metadata/plate_1.gcode', data: 'G1\n', deflate: true }
    ]);
    expect(built.bytes.length).toBe(size);
    const { blob, ranges } = spyBlob(built.bytes);
    const r = await detectPreviewKind('x.gcode.3mf', blob);
    expect(r.warnings).toEqual([
      {
        code: 'preview-kind-model-part-unreadable',
        message: "E_CONTAINER_FORMAT: bad local header for '_rels/.rels'"
      }
    ]);
    expect(ranges.slice(2)).toEqual([
      [size - 10, size],
      [size - 10, size]
    ]);
  });
});

describe('locateModelPart: rels target matching', () => {
  const e = (name: string) => ({ name }) as never;
  const rel = (target: string) => async () => `<Relationship Target="${target}"/>`;

  it('a target with an upper-case ".MODEL" extension still resolves to the (lower-cased) entry, ahead of the fallback', async () => {
    const part = await locateModelPart(
      [e('_rels/.rels'), e('other/a.model'), e('3d/main.model')],
      rel('/3D/main.MODEL')
    );
    expect(part?.name).toBe('3d/main.model');
  });

  it('a target that does not end in ".model" is not followed, even when an entry has that name', async () => {
    const part = await locateModelPart([e('_rels/.rels'), e('z/a.model'), e('3d/amodel')], rel('/3D/amodel'));
    expect(part?.name).toBe('z/a.model');
  });

  it('a target with an empty stem ("/.model") is not followed', async () => {
    const part = await locateModelPart([e('_rels/.rels'), e('z/a.model'), e('.model')], rel('/.model'));
    expect(part?.name).toBe('z/a.model');
  });

  // The documented contract is canonical lower-case entry names (readDirectory guarantees it); these pin that the
  // lookups still fold case, so a caller that passes raw names (the three-mf.ts follow-up) gets the same answer.
  it('entry names are compared case-insensitively (rels entry and fallback)', async () => {
    const viaRels = await locateModelPart(
      [e('A/first.model'), e('_RELS/.RELS'), e('Other/Z.model')],
      rel('/other/z.model')
    );
    expect(viaRels?.name).toBe('Other/Z.model');
    const viaFallback = await locateModelPart([e('X/Y.MODEL')], async () => '');
    expect(viaFallback?.name).toBe('X/Y.MODEL');
  });
});

describe('readCentralDirectoryLocation', () => {
  it('reads cdSize and cdOffset from the EOCD, as written', () => {
    const built = buildZip([
      { name: 'Metadata/plate_1.gcode', data: 'G1\n', deflate: true },
      { name: '3D/3dmodel.model', data: MODEL, deflate: true }
    ]);
    expect(built.cdSize).not.toBe(built.cdOffset);
    expect(readCentralDirectoryLocation(built.bytes)).toEqual({ cdSize: built.cdSize, cdOffset: built.cdOffset });
  });

  it('is null (not a made-up location) when the tail holds no EOCD', () => {
    expect(readCentralDirectoryLocation(new Uint8Array(100))).toBeNull();
    expect(readCentralDirectoryLocation(new Uint8Array(0))).toBeNull();
  });
});
