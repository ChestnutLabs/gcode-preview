/**
 * Guard for the duplicated binary-STL rule: `detectPreviewKind` (gcode-containers) mirrors `parseStl`'s choice
 * between its binary and ASCII paths because the two packages cannot share code (this one depends on the other).
 * This runs both over a matrix and pins literal rows, so a change to either side fails here.
 */
import { describe, expect, it } from 'vitest';
import { detectPreviewKind } from '@chestnutlabs/gcode-containers';
import { parseStl } from '../stl.js';

const TRI = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0]; // normal, then three vertices

function stl(header: string, n: number, delta: number): Uint8Array {
  const b = new Uint8Array(84 + 50 * n + delta);
  b.set(new TextEncoder().encode(header).subarray(0, 80));
  const dv = new DataView(b.buffer);
  dv.setUint32(80, n, true);
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < 12; i++) {
      const at = 84 + k * 50 + i * 4;
      if (at + 4 <= b.length) dv.setFloat32(at, TRI[i] + k, true);
    }
  }
  return b;
}

async function loaderOutcome(b: Uint8Array): Promise<string> {
  try {
    parseStl(b);
    return 'ok';
  } catch (e) {
    return (e as { code?: string }).code ?? 'throw';
  }
}

const DELTAS = [-3, -2, -1, 0, 1, 2, 50, 100];
// A header with no "solid" in its first five offsets takes the loader's binary path at any size >= 84 + 50n - 2.
const NON_SOLID = ['binary-exp'];
// "solid" at offset 0..4 (a BOM or spaces may precede it): binary ONLY at exactly 84 + 50n.
const SOLID = ['solid binary', '﻿solid x', 'xsolid', '   solid', '    solid']; // the last has "solid" at byte offset 4, the highest the loader accepts

describe('detectPreviewKind agrees with parseStl on binary vs ASCII STL', () => {
  for (const header of NON_SOLID) {
    for (const n of [1, 3]) {
      it(`non-solid header ${JSON.stringify(header)}, n=${n}`, async () => {
        const rows: string[] = [];
        for (const d of DELTAS) {
          const b = stl(header, n, d);
          const det = await detectPreviewKind('f.bin', b);
          rows.push(`${d}: ${det.evidence.model?.format ?? '-'} / ${await loaderOutcome(b)}`);
        }
        expect(rows).toEqual([
          '-3: - / E_MODEL_PARSE',
          '-2: stl-binary / ok',
          '-1: stl-binary / ok',
          '0: stl-binary / ok',
          '1: stl-binary / ok',
          '2: stl-binary / ok',
          '50: stl-binary / ok',
          '100: stl-binary / ok'
        ]);
      });
    }
  }

  for (const header of SOLID) {
    for (const n of [1, 3]) {
      it(`solid header ${JSON.stringify(header)}, n=${n}`, async () => {
        const rows: string[] = [];
        for (const d of DELTAS) {
          const b = stl(header, n, d);
          const det = await detectPreviewKind('f.bin', b);
          rows.push(`${d}: ${det.evidence.model?.format ?? '-'} / ${await loaderOutcome(b)}`);
        }
        // Only the exact size is binary. Every other size routes to the ASCII path, where the loader then fails
        // (an honest route-then-fail: the bytes are not a readable ASCII STL either).
        expect(rows).toEqual([
          '-3: stl-ascii / E_MODEL_EMPTY',
          '-2: stl-ascii / E_MODEL_EMPTY',
          '-1: stl-ascii / E_MODEL_EMPTY',
          '0: stl-binary / ok',
          '1: stl-ascii / E_MODEL_EMPTY',
          '2: stl-ascii / E_MODEL_EMPTY',
          '50: stl-ascii / E_MODEL_EMPTY',
          '100: stl-ascii / E_MODEL_EMPTY'
        ]);
      });
    }
  }
});

describe('a declared triangle count at or above 2^31 (the high bit of the uint32)', () => {
  // A tiny file claiming 2^31 / 2^32-1 facets: 84 + 50 * declared exceeds 2^32, so a signed or 32-bit-wrapped
  // size check would call it exact-size binary or read it as negative. Both sides must treat it as a truncated
  // binary file (non-"solid" header) or as ASCII (a "solid" header), never as an allocation request.
  const claim = (header: string, declared: number, total: number): Uint8Array => {
    const b = new Uint8Array(total);
    b.set(new TextEncoder().encode(header).subarray(0, 80));
    new DataView(b.buffer).setUint32(80, declared, true);
    return b;
  };

  it.each([2 ** 31, 2 ** 31 + 1, 0xfffffffe, 0xffffffff])('non-solid header, declared %d', async (declared) => {
    const b = claim('binary-exp', declared, 184);
    const det = await detectPreviewKind('f.bin', b);
    // Same row as the -3 delta above: detection declines (no model format) and the loader reports a parse error.
    expect(det.evidence.model?.format ?? '-').toBe('-');
    expect(await loaderOutcome(b)).toBe('E_MODEL_PARSE');
  });

  it.each([2 ** 31, 0xffffffff])('solid header, declared %d', async (declared) => {
    const b = claim('solid x', declared, 184);
    const det = await detectPreviewKind('f.bin', b);
    expect(det.evidence.model?.format).toBe('stl-ascii');
    expect(await loaderOutcome(b)).toBe('E_MODEL_EMPTY');
  });
});
