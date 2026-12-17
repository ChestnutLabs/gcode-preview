/**
 * A damaged metadata or thumbnail block costs that block only (owner rule 2026-12-17: a bad value from a
 * FILE is dropped with a warning, never a throw). The G-code is kept and a `bgcode-metadata-invalid`
 * warning names the block. A damaged G-code block still rejects: it is the payload. Literal block ids,
 * offsets, codes and messages throughout.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContainerError } from '@chestnutlabs/gcode-containers';
import { openBgcode, openBgcodeContainer } from '../index.js';
import { assembleBgcode, type AssembleBlock } from './assemble.js';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const dec = (b: Uint8Array): string => new TextDecoder().decode(b);

const GCODE = 1;
const PRINTER_META = 3;
const THUMB = 5;
const NONE = 0;
const HS11 = 2;

// With CRC: 10-byte file header, then this block is 8 (header) + 2 (encoding) + 6 (data) + 4 (CRC) = 20 bytes.
const gcode: AssembleBlock = { type: GCODE, compression: NONE, encoding: 0, data: enc('G1 X1\n') };
const ini = (text: string): AssembleBlock => ({ type: PRINTER_META, compression: NONE, encoding: 0, data: enc(text) });
const SECOND_BLOCK = 30; // 10 + 20

/** Flip one byte at `at`. */
function flip(f: Uint8Array, at: number): Uint8Array {
  const c = f.slice();
  c[at] ^= 0xff;
  return c;
}

const invalid = (offset: number, why: string) => ({
  code: 'bgcode-metadata-invalid',
  message: `block at offset ${offset} skipped: ${why}`
});

describe('a metadata block with a bad CRC32 is skipped, the G-code is kept', () => {
  it('an INI block: its settings are dropped, the later good block and the G-code survive', async () => {
    const f = await assembleBgcode([gcode, ini('bad_key = 1'), ini('good_key = 2')]);
    const bad = flip(f, SECOND_BLOCK + 10); // first data byte of the INI block
    const r = await openBgcode(bad, { metadata: true });
    expect(dec(r.gcode)).toBe('G1 X1\n');
    expect(r.settings).toEqual({ good_key: '2' });
    expect(r.warnings).toEqual([invalid(30, 'CRC32 mismatch')]);
    expect(r.blocks.map((b) => b.type)).toEqual([1, 3, 3]);
  });

  it('a thumbnail block: no thumbnail, the G-code survives', async () => {
    const thumb: AssembleBlock = {
      type: THUMB,
      compression: NONE,
      thumbnail: { format: 0, width: 4, height: 4 },
      data: new Uint8Array(16).fill(7)
    };
    const f = await assembleBgcode([gcode, thumb]);
    const r = await openBgcode(flip(f, SECOND_BLOCK + 14), { metadata: true });
    expect(dec(r.gcode)).toBe('G1 X1\n');
    expect(r.thumbnails).toEqual([]);
    expect(r.droppedThumbnails).toBe(0);
    expect(r.warnings).toEqual([invalid(30, 'CRC32 mismatch')]);
  });

  it('is reported even with metadata off (the CRC is read for every block)', async () => {
    const f = await assembleBgcode([gcode, ini('bad_key = 1')]);
    const r = await openBgcode(flip(f, SECOND_BLOCK + 10));
    expect(dec(r.gcode)).toBe('G1 X1\n');
    expect(r.warnings).toEqual([invalid(30, 'CRC32 mismatch')]);
  });

  it('a block of an unknown type with a bad CRC is skipped too', async () => {
    const odd: AssembleBlock = { type: 9, compression: NONE, encoding: 0, data: enc('xx') };
    const f = await assembleBgcode([gcode, odd, ini('k = v')]);
    const r = await openBgcode(flip(f, SECOND_BLOCK + 10), { metadata: true });
    expect(dec(r.gcode)).toBe('G1 X1\n');
    expect(r.settings).toEqual({ k: 'v' });
    expect(r.warnings).toEqual([invalid(30, 'CRC32 mismatch')]);
  });

  it('a good file has no warnings', async () => {
    const f = await assembleBgcode([gcode, ini('k = v')]);
    expect((await openBgcode(f, { metadata: true })).warnings).toEqual([]);
  });

  it('a G-code block with a bad CRC still rejects with E_BGCODE_CRC', async () => {
    const f = await assembleBgcode([gcode, ini('k = v')]);
    const e = await openBgcode(flip(f, 10 + 10), { metadata: true }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ContainerError);
    expect((e as ContainerError).code).toBe('E_BGCODE_CRC');
    expect((e as ContainerError).message).toBe('block CRC32 mismatch at offset 10');
  });
});

describe('a metadata block that cannot be decompressed is skipped, the G-code is kept', () => {
  it('an unknown compression id on a metadata block', async () => {
    const f = await assembleBgcode(
      [
        gcode,
        { ...ini('k = v'), compression: 7, preCompressed: { stored: enc('k = v'), uncompressedSize: 5 } },
        ini('k2 = v2')
      ],
      {
        checksum: 'none'
      }
    );
    const r = await openBgcode(f, { metadata: true });
    expect(dec(r.gcode)).toBe('G1 X1\n');
    expect(r.settings).toEqual({ k2: 'v2' });
    expect(r.warnings).toEqual([invalid(26, 'unknown compression id 7')]);
  });

  it('a heatshrink metadata block whose output is shorter than declared', async () => {
    // 'A' literal only: 1 01000001 -> 0xA0 0x80 (one output byte), declared as 2.
    const bad: AssembleBlock = {
      type: PRINTER_META,
      compression: HS11,
      encoding: 0,
      data: enc('A'),
      preCompressed: { stored: Uint8Array.of(0xa0, 0x80), uncompressedSize: 2 }
    };
    const f = await assembleBgcode([gcode, bad], { checksum: 'none' });
    const r = await openBgcode(f, { metadata: true });
    expect(dec(r.gcode)).toBe('G1 X1\n');
    expect(r.warnings).toEqual([invalid(26, 'heatshrink size disagreement (1 vs 2)')]);
  });

  it('a G-code block with an unknown compression id still rejects', async () => {
    const f = await assembleBgcode(
      [{ ...gcode, compression: 7, preCompressed: { stored: enc('G1 X1\n'), uncompressedSize: 6 } }],
      { checksum: 'none' }
    );
    const e = await openBgcode(f).catch((x: unknown) => x);
    expect((e as ContainerError).code).toBe('E_BGCODE_UNSUPPORTED_COMPRESSION');
  });
});

describe('openBgcodeContainer carries the block warnings', () => {
  it('keeps the machine from a good block and lists the skipped block beside the other warnings', async () => {
    const f = await assembleBgcode([
      gcode,
      ini('bad_key = 1'),
      ini('bed_shape = 0x0,250x0,250x210,0x210\nmax_print_height = 0\n')
    ]);
    const o = await openBgcodeContainer(flip(f, SECOND_BLOCK + 10));
    expect(o.metadata.warnings).toEqual([
      invalid(30, 'CRC32 mismatch'),
      { code: 'bgcode-metadata-invalid', message: 'print height is not a positive number; dropped' }
    ]);
    expect(o.metadata.machine?.bed).toEqual({ kind: 'rect', min: { x: 0, y: 0 }, max: { x: 250, y: 210 } });
    const reader = o.openPlate(0).getReader();
    expect(dec((await reader.read()).value ?? new Uint8Array())).toBe('G1 X1\n');
  });
});

describe('only a structured decode failure is swallowed', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('an unexpected error while decoding a metadata block still propagates', async () => {
    const deflated: AssembleBlock = { type: PRINTER_META, compression: 1, encoding: 0, data: enc('k = v') };
    const f = await assembleBgcode([gcode, deflated], { checksum: 'none' });
    vi.stubGlobal(
      'DecompressionStream',
      class {
        constructor() {
          throw new TypeError('no inflater');
        }
      }
    );
    await expect(openBgcode(f, { metadata: true })).rejects.toThrow(new TypeError('no inflater'));
  });
});
