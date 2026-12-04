/**
 * STL parser sweep (mutation survivors): the last coordinate is range-checked, repairFacetNormals walks whole
 * facets and keeps a zero-area facet's zero normal, and the scene's single object has the identity transform.
 */
import { describe, expect, it } from 'vitest';
import { parseStl, repairFacetNormals } from '../stl.js';

/** A binary STL: 80-byte header, count, then 50 bytes per facet (normal, 3 vertices, 2-byte attribute). */
function binaryStl(facets: { normal: number[]; verts: number[] }[]): Uint8Array {
  const buf = new ArrayBuffer(84 + facets.length * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, facets.length, true);
  facets.forEach((f, i) => {
    const o = 84 + i * 50;
    [...f.normal, ...f.verts].forEach((v, k) => dv.setFloat32(o + k * 4, v, true));
  });
  return new Uint8Array(buf);
}

const TRI = [0, 0, 0, 1, 0, 0, 0, 1, 0];

describe('parseStl non-finite coordinates', () => {
  it('rejects a NaN in the LAST coordinate of the last vertex (vertex 2)', () => {
    const verts = [...TRI];
    verts[8] = NaN;
    expect(() => parseStl(binaryStl([{ normal: [0, 0, 1], verts }]))).toThrowError(
      expect.objectContaining({
        code: 'E_MODEL_PARSE',
        message: 'STL vertex 2 has a non-finite coordinate (NaN)'
      })
    );
  });

  it('names the vertex by index / 3 (the second facet starts at vertex 3)', () => {
    const verts = [...TRI];
    verts[4] = Infinity;
    expect(() =>
      parseStl(
        binaryStl([
          { normal: [0, 0, 1], verts: TRI },
          { normal: [0, 0, 1], verts }
        ])
      )
    ).toThrowError(
      expect.objectContaining({
        code: 'E_MODEL_PARSE',
        message: 'STL vertex 4 has a non-finite coordinate (Infinity)'
      })
    );
  });
});

describe('parseStl scene shape', () => {
  it('one object with the identity transform', () => {
    const s = parseStl(binaryStl([{ normal: [0, 0, 1], verts: TRI }]));
    expect(s.objects).toHaveLength(1);
    expect(s.objects[0].id).toBe('stl');
    expect(s.objects[0].transform).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });
});

describe('repairFacetNormals walks whole facets', () => {
  it('a zero-area facet keeps its zero normal; the next facet gets its own face normal', () => {
    // Facet 0 is collinear (no area). Facet 1 is the unit right triangle at z = 1 (normal +Z).
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1]);
    const normals = repairFacetNormals(positions, new Float32Array(18));
    expect(Array.from(normals)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  });

  it('a valid file normal is kept verbatim; a zero normal is replaced by the winding normal', () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0]);
    const normals = repairFacetNormals(
      positions,
      new Float32Array([0, 0, 5, 0, 0, 5, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    );
    expect(Array.from(normals)).toEqual([0, 0, 5, 0, 0, 5, 0, 0, 5, 0, 0, -1, 0, 0, -1, 0, 0, -1]);
  });
});
