/**
 * Mutation-sweep tests for the Cut chunk kind (#597) and Cut auto-decimation (#601): kinds that carry both the
 * Extrude and Cut bits, a non-finite first/last cut, and chunk closing/reset across layers. Literal values only.
 */
import { describe, expect, it } from 'vitest';
import { ToolpathIRBuilder, type ToolpathIR } from '@chestnutlabs/toolpath-core';
import { buildChunks } from '../index.js';
import { countDrawnSegments } from '../chunks.js';

interface Seg {
  kind: number;
  layer?: number;
  nan?: boolean;
}

/** One segment per entry, in order, laid out along x. */
function irOf(segs: Seg[]): ToolpathIR {
  const b = new ToolpathIRBuilder({ parserVersion: 'test', units: 'mm', unitsSource: 'known' });
  segs.forEach((s, n) => {
    b.addSegment({
      x0: n,
      y0: 0,
      z0: 0,
      x1: s.nan === true ? Number.NaN : n + 1,
      y1: 0,
      z1: 0,
      e: (s.kind & 1) !== 0 ? 1 : 0,
      kind: s.kind,
      tool: 0,
      layer: s.layer ?? 0,
      srcByte: n
    });
  });
  return b.finalize();
}

const idx = (r: ReturnType<typeof buildChunks>, kind: string): number[] =>
  r.chunks.filter((c) => c.kind === kind).flatMap((c) => Array.from(c.segIndices));

describe('Cut chunks: sweep gaps (#597/#601)', () => {
  it.each([
    ['Cut', 128, 0, 3],
    ['Cut|ArcSegment', 160, 0, 3],
    ['Cut|Seam', 192, 0, 3],
    ['Extrude|Cut', 129, 3, 0],
    ['Travel|ArcSegment', 34, 0, 0]
  ])('countDrawnSegments counts three %s (%i) segments as extrude %i / cut %i', (_n, kind, ex, cut) => {
    const c = countDrawnSegments(irOf([{ kind }, { kind }, { kind }]));
    expect(c).toEqual({ extrudeCount: ex, cutCount: cut, skippedNonFinite: 0 });
  });

  it('a travel arc (Travel|ArcSegment, 34) is not a cut: it stays out of the cut chunk and the layer-boundary protection', () => {
    const r = buildChunks(irOf([{ kind: 34 }, { kind: 128 }, { kind: 34 }]), { decimation: 1 });
    expect(idx(r, 'cut')).toEqual([1]);
    expect(idx(r, 'travel')).toEqual([0, 2]);
    // decimation 4: the travel arcs around the cuts must not take the boundary protection from cuts 1 and 4
    const d = buildChunks(irOf([{ kind: 34 }, ...Array.from({ length: 4 }, () => ({ kind: 128 })), { kind: 34 }]), {
      decimation: 4
    });
    expect(idx(d, 'cut')).toEqual([1, 4]);
  });

  it('a segment with both the Extrude and Cut bits (129) counts once, toward extrude, and stays in the extrude chunk', () => {
    const base = irOf([{ kind: 129 }]);
    const n = 1_500_000;
    const kind = new Uint8Array(n).fill(129);
    const segments = { ...base.segments, count: n, kind } as ToolpathIR['segments'];
    for (const key of ['x0', 'y0', 'z0', 'x1', 'y1', 'z1'] as const) segments[key] = new Float32Array(n);
    const ir = { ...base, segments, layers: [{ ...base.layers[0], segStart: 0, segEnd: n - 1 }] };
    // Counted twice this would be 3,000,000 (> 2,000,000) and thin to 2.
    const r = buildChunks(ir);
    expect(r.decimationApplied).toBe(1);
    expect(r.chunks.filter((c) => c.kind === 'cut')).toEqual([]);
    expect(r.totalSegmentsIncluded).toBe(1_500_000);
  }, 60_000);

  it('an Extrude|Cut segment inside an extrude layer is not protected as a cut boundary', () => {
    // 0 Extrude, 1 and 2 Extrude|Cut, 3 Extrude; decimation 4 keeps only the extrude boundary 0 and 3.
    const r = buildChunks(irOf([{ kind: 1 }, { kind: 129 }, { kind: 129 }, { kind: 1 }]), { decimation: 4 });
    expect(idx(r, 'extrude')).toEqual([0, 3]);
    expect(idx(r, 'cut')).toEqual([]);
  });

  it('a non-finite FIRST cut does not steal the layer-boundary protection from the first finite cut', () => {
    const segs: Seg[] = Array.from({ length: 10 }, () => ({ kind: 128 }));
    segs[0].nan = true;
    const r = buildChunks(irOf(segs), { decimation: 4 });
    expect(r.skippedNonFinite).toBe(1);
    expect(idx(r, 'cut')).toEqual([1, 4, 8, 9]);
  });

  it('a non-finite LAST cut does not steal the layer-boundary protection from the last finite cut', () => {
    const segs: Seg[] = Array.from({ length: 10 }, () => ({ kind: 128 }));
    segs[9].nan = true;
    const r = buildChunks(irOf(segs), { decimation: 3 });
    expect(r.skippedNonFinite).toBe(1);
    expect(idx(r, 'cut')).toEqual([0, 3, 6, 8]);
  });

  it('closes a chunk when cuts reach the target and starts the next one empty (3 layers x 2 cuts, target 2)', () => {
    const segs: Seg[] = [0, 0, 1, 1, 2, 2].map((layer) => ({ kind: 128, layer }));
    const r = buildChunks(irOf(segs), { decimation: 1, targetSegmentsPerChunk: 2 });
    expect(r.chunks.map((c) => [c.kind, c.layerStart, c.layerEnd, c.count])).toEqual([
      ['cut', 0, 0, 2],
      ['cut', 1, 1, 2],
      ['cut', 2, 2, 2]
    ]);
    expect(r.chunks.map((c) => Array.from(c.segIndices))).toEqual([
      [0, 1],
      [2, 3],
      [4, 5]
    ]);
    expect(r.totalSegmentsIncluded).toBe(6);
  });

  it('the tube budget ignores cuts even when they outnumber it (3 extrudes, 10 cuts, budget 4)', () => {
    const segs: Seg[] = [
      ...Array.from({ length: 10 }, () => ({ kind: 128 })),
      ...Array.from({ length: 3 }, () => ({ kind: 1 }))
    ];
    expect(buildChunks(irOf(segs), { tubeSegmentBudget: 4 }).decimationApplied).toBe(1);
  });
});
