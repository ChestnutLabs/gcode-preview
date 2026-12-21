/**
 * Differential check of `parseStl` against three's `STLLoader` on 216 generated headers and bodies (binary and
 * ASCII, well-formed and damaged). Deterministic: a fixed-seed mulberry32 PRNG, no Math.random. For every case
 * the loader is the oracle for the triangle count and the bounds, and a loader failure must be a parseStl failure.
 *
 * "Triangles" is position count / 9 UNFLOORED on both sides: a damaged ASCII file (one misspelt vertex keyword)
 * makes the loader emit a trailing partial triangle (2 stray vertices), and parseStl passes it through unchanged,
 * so the two agree on it. Pinned below as a distinct count of fractional results.
 *
 * Cases the loader accepts and `parseStl` rejects BY DESIGN are not compared (and the generator only produces
 * them through the three families below, which are skipped explicitly rather than silently):
 *  - zero triangles: the loader returns an empty geometry, parseStl throws E_MODEL_EMPTY;
 *  - NOT generated, so not compared: non-finite or out-of-float32 coordinates (the loader accepts them, parseStl
 *    throws E_MODEL_PARSE) and the caps (maxSourceBytes, maxTriangles; the generator stays far below the defaults).
 *    Both are pinned elsewhere (stl-sweep.test.ts).
 * The skip, agree and both-rejected counts are asserted, so a generator change that shifts them fails.
 */
import { describe, expect, it, vi } from 'vitest';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { parseStl } from '../stl.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

interface Case {
  name: string;
  bytes: Uint8Array;
}

function generate(): Case[] {
  const rnd = mulberry32(0x5eed1234);
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1));
  const pick = <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)];
  const coord = (): number => Math.fround((rnd() - 0.5) * 200);
  const cases: Case[] = [];

  const binary = (header: string, n: number, claimed: number, tail: number, trim: number): Uint8Array => {
    const b = new Uint8Array(Math.max(0, 84 + 50 * n + tail - trim));
    b.set(enc(header).subarray(0, Math.min(80, b.length)));
    const dv = new DataView(b.buffer);
    if (b.length >= 84) dv.setUint32(80, claimed, true);
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < 12; i++) {
        const at = 84 + k * 50 + i * 4;
        if (at + 4 <= b.length) dv.setFloat32(at, coord(), true);
      }
    }
    return b;
  };

  const ascii = (prefix: string, n: number, damage: number): Uint8Array => {
    const ws = (): string => pick([' ', '  ', '\t', ' \t ']);
    const nl = (): string => pick(['\n', '\r\n', '\n  ']);
    const num = (): string => pick([coord().toString(), coord().toExponential(3), coord().toFixed(2)]);
    let s = `${prefix}solid t${nl()}`;
    for (let k = 0; k < n; k++) {
      s += `facet normal${ws()}${num()}${ws()}${num()}${ws()}${num()}${nl()}outer loop${nl()}`;
      for (let v = 0; v < 3; v++) s += `vertex${ws()}${num()}${ws()}${num()}${ws()}${num()}${nl()}`;
      s += `endloop${nl()}endfacet${nl()}`;
    }
    s += 'endsolid t\n';
    if (damage === 1) s = s.slice(0, Math.max(1, s.length - int(1, 40))); // cut inside the last facet
    if (damage === 2) s = s.replace('vertex', 'vertx'); // one misspelt keyword
    return enc(s);
  };

  // 1) binary, exact size, 1..6 facets, assorted non-"solid" headers (72)
  for (let i = 0; i < 72; i++) {
    const n = int(1, 6);
    cases.push({
      name: `bin-exact-${i}`,
      bytes: binary(pick(['', 'bin', 'x'.repeat(80), 'Exported by x']), n, n, 0, 0)
    });
  }
  // 2) binary with trailing bytes or 1..3 bytes short (the loader reads 48 of each facet's 50) (48)
  for (let i = 0; i < 48; i++) {
    const n = int(1, 5);
    const tail = pick([0, 0, int(1, 120)]);
    const trim = tail === 0 ? int(1, 3) : 0;
    cases.push({ name: `bin-size-${i}`, bytes: binary('bin', n, n, tail, trim) });
  }
  // 3) binary that lies about its count, either direction, plus a "solid" header at offsets 0..6 (48)
  for (let i = 0; i < 48; i++) {
    const n = int(1, 4);
    const claimed = pick([n + int(1, 3), Math.max(0, n - int(1, 2))]);
    const header = pick(['bin', 'solid bin', ' solid', '   solid', '      solid', '﻿solid']);
    cases.push({ name: `bin-claim-${i}`, bytes: binary(header, n, claimed, 0, 0) });
  }
  // 4) ASCII, well-formed and damaged, with a BOM or spaces before "solid" (48)
  for (let i = 0; i < 48; i++) {
    const n = int(0, 4);
    const prefix = pick(['', '', ' ', '﻿', '    ']);
    cases.push({ name: `ascii-${i}`, bytes: ascii(prefix, n, pick([0, 0, 1, 2])) });
  }
  return cases;
}

interface Outcome {
  ok: boolean;
  triangles: number;
  min: number[];
  max: number[];
}

function bounds(p: ArrayLike<number>): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    min[i % 3] = Math.min(min[i % 3], p[i]);
    max[i % 3] = Math.max(max[i % 3], p[i]);
  }
  return { min, max };
}

function viaLoader(bytes: Uint8Array): Outcome {
  try {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const g = new STLLoader().parse(ab);
    const pos = g.getAttribute('position');
    const arr = pos === undefined ? [] : Array.from(pos.array as ArrayLike<number>);
    return { ok: true, triangles: arr.length / 9, ...bounds(arr) };
  } catch {
    return { ok: false, triangles: 0, min: [], max: [] };
  }
}

describe('parseStl vs three STLLoader (seeded differential)', () => {
  const cases = generate();
  it('generates exactly 216 distinct deterministic cases', () => {
    expect(cases).toHaveLength(216);
    expect(new Set(cases.map((c) => c.name)).size).toBe(216);
    // Determinism pin: a literal fingerprint of the generated bytes, so a PRNG or generator change is visible.
    let h = 0;
    for (const c of cases) for (const byte of c.bytes) h = (Math.imul(h, 31) + byte) >>> 0;
    expect(h).toBe(FINGERPRINT);
  });

  it('agrees on acceptance, triangle count and bounds for every case (design exclusions counted)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined); // the loader warns on degenerate facets
    const skipped = { empty: 0 };
    let partial = 0;
    let compared = 0;
    let bothRejected = 0;
    const disagreements: string[] = [];
    for (const c of cases) {
      const ref = viaLoader(c.bytes);
      let ours: { ok: true; triangles: number; min: number[]; max: number[] } | { ok: false; code: string };
      try {
        const s = parseStl(c.bytes);
        const p = s.objects[0].geometry.positions;
        ours = { ok: true, triangles: p.length / 9, min: s.bounds.min, max: s.bounds.max };
      } catch (e) {
        ours = { ok: false, code: (e as { code?: string }).code ?? 'throw' };
      }
      if (ref.ok && !ours.ok) {
        if (ref.triangles === 0 && ours.code === 'E_MODEL_EMPTY') {
          skipped.empty++;
          continue;
        }
        disagreements.push(`${c.name}: loader accepted ${ref.triangles} triangles, parseStl threw ${ours.code}`);
      } else if (!ref.ok && ours.ok) {
        disagreements.push(`${c.name}: loader threw, parseStl accepted ${ours.triangles} triangles`);
      } else if (!ref.ok && !ours.ok) {
        bothRejected++;
      } else if (ref.ok && ours.ok) {
        compared++;
        if (!Number.isInteger(ours.triangles)) partial++;
        if (ref.triangles !== ours.triangles) {
          disagreements.push(`${c.name}: triangles ${ref.triangles} vs ${ours.triangles}`);
        } else if (
          JSON.stringify(ref.min) !== JSON.stringify(ours.min) ||
          JSON.stringify(ref.max) !== JSON.stringify(ours.max)
        ) {
          disagreements.push(`${c.name}: bounds differ`);
        }
      }
    }
    expect(disagreements).toEqual([]);
    vi.restoreAllMocks();
    expect({ compared, bothRejected, skipped, partial }).toEqual(EXPECTED_COUNTS);
  });
});

// Literals from the seeded run (216 = 142 compared + 31 both rejected + 43 empty-by-design).
const FINGERPRINT = 3121400333;
const EXPECTED_COUNTS = { compared: 142, bothRejected: 31, skipped: { empty: 43 }, partial: 13 };
