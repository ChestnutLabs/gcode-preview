/**
 * Binary G-code (`.bgcode`) decoder — spec **version 1** (DD-011; format audited in RR-003).
 *
 * Clean-room from the published Prusa block-format spec — NO code is derived from the AGPL
 * `libbgcode` reference or the AGPL OctoPrint-MeatPack (RR-003 §6). In-memory only, no fs/net.
 *
 * `.bgcode` is a *container* of ordinary G-code: this walks the block structure, verifies per-block
 * CRC32, decompresses, decodes, and concatenates the GCode blocks into a plain-G-code buffer the
 * existing parser consumes unchanged. **Decode-only** — never writes `.bgcode`.
 *
 * Supports every v1 codec: **None / DEFLATE / heatshrink 11 & 12** compression (`heatshrink.ts`) and
 * **None / MeatPack / MeatPack-with-comments** encoding (`meatpack.ts`). Only an id outside the spec
 * is rejected, with a structured `E_BGCODE_UNSUPPORTED_COMPRESSION` / `_ENCODING` error.
 */
import { ContainerError, crc32, crc32Final } from '@chestnutlabs/gcode-containers';
import { meatpackDecode } from './meatpack.js';
import { heatshrinkDecode } from './heatshrink.js';

/** ASCII magic at the start of every `.bgcode` file: "GCDE". */
export const BGCODE_MAGIC = 'GCDE';
/** The only file format version this decoder accepts (DD-011 pins v1). */
export const BGCODE_VERSION = 1;

/** Block type IDs (spec §5.2). */
export const BgcodeBlockType = {
  FileMetadata: 0,
  GCode: 1,
  SlicerMetadata: 2,
  PrinterMetadata: 3,
  PrintMetadata: 4,
  Thumbnail: 5
} as const;

/** Compression algorithm IDs (spec §5.2). */
export const BgcodeCompression = {
  None: 0,
  Deflate: 1,
  Heatshrink11: 2, // window 11, lookahead 4
  Heatshrink12: 3 // window 12, lookahead 4
} as const;

/** GCode-block encoding IDs (spec §5.2). */
export const BgcodeEncoding = {
  None: 0,
  MeatPack: 1,
  MeatPackComments: 2
} as const;

/** Metadata read off a walked block header (no payload for non-GCode blocks in phase 1). */
export interface BgcodeBlockInfo {
  type: number;
  compression: number;
  /** GCode/metadata encoding param; 0 for thumbnails. */
  encoding: number;
  uncompressedSize: number;
  compressedSize: number;
}

/** A thumbnail decoded from a `.bgcode` Thumbnail block (#188 phase 4c). */
export interface BgcodeThumbnail {
  format: 'png' | 'jpg' | 'qoi' | 'unknown';
  width: number;
  height: number;
  bytes: Uint8Array;
}

export interface BgcodeDecodeResult {
  /** The decoded plain G-code (all GCode blocks concatenated in file order). */
  gcode: Uint8Array;
  /** Every block walked, in file order (for diagnostics / phase-4 metadata). */
  blocks: BgcodeBlockInfo[];
  /** Whether the file declared per-block CRC32. */
  checksum: 'none' | 'crc32';
  /**
   * Merged INI key/values from the File/Printer/Print/Slicer metadata blocks (#188 phase 4c) — only
   * populated when `metadata: true`. Later blocks win on key conflicts. Empty otherwise.
   */
  settings: Record<string, string>;
  /** Thumbnails from Thumbnail blocks (#188 phase 4c) — only when `metadata: true`. */
  thumbnails: BgcodeThumbnail[];
  /** Thumbnail blocks left out of `thumbnails` because their width or height is 0 (only when `metadata: true`). */
  droppedThumbnails: number;
  /**
   * Metadata or thumbnail blocks that were skipped because they are damaged or over budget (code
   * `bgcode-metadata-invalid`). The G-code is still decoded. Empty when every block was good.
   */
  warnings: BgcodeWarning[];
}

/** A non-fatal problem found in a metadata or thumbnail block; the block is skipped and the G-code kept. */
export interface BgcodeWarning {
  code: 'bgcode-metadata-invalid';
  message: string;
}

export interface BgcodeDecodeOptions {
  /**
   * Hard cap on total decoded G-code bytes — decompression-bomb defense (default 512 MiB). Must be a
   * non-negative safe integer; anything else (`NaN`, `Infinity`, negative, fractional, non-number)
   * throws `E_BGCODE_OPTION` before any decoding.
   */
  maxOutputBytes?: number;
  /**
   * Also decode the metadata (INI) + thumbnail blocks into `settings`/`thumbnails` (default false).
   * These blocks share a fixed 32 MiB internal budget, separate from `maxOutputBytes`; once a block
   * would exceed it, that block and every later metadata/thumbnail block is skipped with a warning.
   * A damaged metadata or thumbnail block (bad CRC, unknown compression, size disagreement) is skipped
   * the same way. Only a damaged G-code block, or a damaged block header, rejects the file.
   */
  metadata?: boolean;
}

const THUMB_FORMAT: Record<number, BgcodeThumbnail['format']> = { 0: 'png', 1: 'jpg', 2: 'qoi' };

/** Parse a PrusaSlicer-style INI block (`key = value` lines) into a record. */
function parseIni(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const eq = line.indexOf('=');
    if (eq === -1) continue; // a leading '=' (eq 0) gives an empty key, which the next check skips
    const key = line.slice(0, eq).trim();
    if (key.length === 0 || key.startsWith(';') || key.startsWith('#') || key.startsWith('[')) continue;
    out[key] = line.slice(eq + 1).trim();
  }
  return out;
}

const DEFAULT_MAX_OUTPUT = 512 * 1024 * 1024;

/**
 * Internal, non-configurable aggregate budget for every metadata + thumbnail block (#450). PrusaSlicer
 * caps each thumbnail below 1000x1000, so one is at most ~5 MB (QOI, all-RGBA); 32 MiB fits six of
 * those plus the INI blocks. A real PrusaSlicer 2.9 file carries ~125 KB in total.
 */
const META_BUDGET = 32 * 1024 * 1024;

/**
 * Hard cap on the number of blocks walked. Each walked block costs ~90 bytes of heap in `blocks`
 * (measured), so a file of empty 10-byte blocks would cost ~9x its own size. A real PrusaSlicer file
 * writes 64 KiB G-code blocks: even a 512 MiB decode is ~8,200 blocks. One million is far above that.
 */
const MAX_BLOCKS = 1_000_000;

function readU16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}
function readU32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

/** True if `prefix`/`name` look like a `.bgcode` file (magic "GCDE", or a `.bgcode` name). */
export function sniffBgcode(prefix: Uint8Array, name?: string): boolean {
  if (name !== undefined && /\.bgcode$/i.test(name)) return true;
  return (
    prefix.length >= 4 &&
    prefix[0] === 0x47 /* G */ &&
    prefix[1] === 0x43 /* C */ &&
    prefix[2] === 0x44 /* D */ &&
    prefix[3] === 0x45 /* E */
  );
}

/** DEFLATE-decode `data` to at most `limit` bytes via the platform stream (bounded — bomb-safe). */
async function inflate(data: Uint8Array, expected: number, limit: number): Promise<Uint8Array> {
  // Flavor: zlib-wrapped DEFLATE. Confirmed against a real Prusa XL `.bgcode` (phase 4) — its
  // DEFLATE metadata blocks decode with the zlib header, and fail as raw. (bgcode GCode blocks use
  // heatshrink, not DEFLATE; only Slicer/Print metadata blocks are DEFLATE.)
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  // The writer promise must never float unobserved: a corrupt stream errors BOTH ends, and an
  // unawaited writer rejection crashes the process (the #131 fuzzer lesson from gcode-containers).
  // Captured here (never rejects); a writer error seen after a clean read end is re-thrown below.
  let writeError: unknown;
  const writeAll = (async () => {
    await writer.write(data);
    await writer.close();
  })().catch((e: unknown) => {
    writeError = e;
  });
  const chunks: Uint8Array[] = [];
  let total = 0;
  // `done` is set only once the reader drained AND the writer settled. Any other exit (the BOMB guard,
  // corrupt deflate) reaches the `finally` with `done` false, and the reader MUST be cancelled before
  // awaiting writeAll: once nobody reads, the writer is parked on backpressure and writeAll never
  // settles (a hostile block that inflates past the cap froze the load — same bug as #452 in zip.ts).
  // Cancelling the readable errors the writable, which releases the writer.
  let done = false;
  try {
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      const value = r.value;
      if (value !== undefined && value.byteLength > 0) {
        total += value.byteLength;
        if (total > expected || total > limit) {
          throw new ContainerError('E_BGCODE_BOMB', `deflate output exceeds the declared/limit size (${total})`);
        }
        chunks.push(value);
      }
    }
    await writeAll;
    done = true; // both ends settled: nothing left to cancel
    if (writeError !== undefined) throw writeError;
  } catch (err) {
    if (err instanceof ContainerError) throw err;
    throw new ContainerError('E_BGCODE_INFLATE', `deflate failed: ${err instanceof Error ? err.message : err}`);
  } finally {
    if (!done) {
      await reader.cancel().catch(() => undefined);
      await writeAll; // never rejects (see its .catch above)
    }
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}

/** Decompress one block's data by its compression ID, clamped to the declared/limit size. */
async function decompress(
  compression: number,
  data: Uint8Array,
  uncompressed: number,
  limit: number
): Promise<Uint8Array> {
  // None: the walker slices exactly `uncompressedSize` bytes (bounds-checked), so the sizes always agree.
  if (compression === BgcodeCompression.None) return data;
  if (compression === BgcodeCompression.Deflate) {
    const out = await inflate(data, uncompressed, limit);
    if (out.length !== uncompressed) {
      throw new ContainerError('E_BGCODE_SIZE', `deflate size disagreement (${out.length} vs ${uncompressed})`);
    }
    return out;
  }
  if (compression === BgcodeCompression.Heatshrink11 || compression === BgcodeCompression.Heatshrink12) {
    const windowBits = compression === BgcodeCompression.Heatshrink11 ? 11 : 12;
    const out = heatshrinkDecode(data, windowBits, 4, limit);
    if (out.length !== uncompressed) {
      throw new ContainerError('E_BGCODE_SIZE', `heatshrink size disagreement (${out.length} vs ${uncompressed})`);
    }
    return out;
  }
  throw new ContainerError('E_BGCODE_UNSUPPORTED_COMPRESSION', `unknown compression id ${compression}`);
}

/** Decode a GCode block's post-decompression bytes by its encoding ID, bounded to `limit` output bytes. */
function decode(encoding: number, bytes: Uint8Array, limit: number): Uint8Array {
  if (encoding === BgcodeEncoding.None) return bytes;
  // Both MeatPack variants decode identically — comment stripping is an encoder choice (#188 phase 2).
  if (encoding === BgcodeEncoding.MeatPack || encoding === BgcodeEncoding.MeatPackComments) {
    return meatpackDecode(bytes, limit);
  }
  throw new ContainerError('E_BGCODE_UNSUPPORTED_ENCODING', `unknown gcode encoding id ${encoding}`);
}

/**
 * Decode a `.bgcode` v1 buffer to plain G-code. Walks every block, verifies per-block CRC32 (when the
 * file declares it), decompresses + decodes the GCode blocks, and concatenates them in file order.
 * Non-GCode blocks are walked past unless `metadata: true` decodes them into `settings`/`thumbnails`. Every failure
 * is a structured, bounded `ContainerError` (from `@chestnutlabs/gcode-containers`) — never a crash or
 * an unbounded read/allocation.
 */
export async function openBgcode(bytes: Uint8Array, opts: BgcodeDecodeOptions = {}): Promise<BgcodeDecodeResult> {
  const max = opts.maxOutputBytes;
  // NaN/Infinity would silently disable every cap (`total > NaN` is never true) — reject, never clamp.
  if (max !== undefined && !(Number.isSafeInteger(max) && max >= 0)) {
    throw new ContainerError('E_BGCODE_OPTION', `maxOutputBytes must be a non-negative integer (got ${String(max)})`);
  }
  const limit = max ?? DEFAULT_MAX_OUTPUT;
  const len = bytes.length;
  if (len < 10) throw new ContainerError('E_BGCODE_TRUNCATED', 'file shorter than the 10-byte header');
  if (!sniffBgcode(bytes)) throw new ContainerError('E_BGCODE_MAGIC', 'missing "GCDE" magic');
  const version = readU32(bytes, 4);
  if (version !== BGCODE_VERSION)
    throw new ContainerError('E_BGCODE_VERSION', `unsupported file version ${version} (expected 1)`);
  const checksumType = readU16(bytes, 8);
  if (checksumType > 1) throw new ContainerError('E_BGCODE_CHECKSUM', `unknown checksum type ${checksumType}`);
  const hasCrc = checksumType === 1;

  const wantMeta = opts.metadata === true;
  const blocks: BgcodeBlockInfo[] = [];
  const gcodeParts: Uint8Array[] = [];
  const settings: Record<string, string> = {};
  const thumbnails: BgcodeThumbnail[] = [];
  let droppedThumbnails = 0;
  const warnings: BgcodeWarning[] = [];
  const skip = (blockStart: number, why: string): void => {
    warnings.push({ code: 'bgcode-metadata-invalid', message: `block at offset ${blockStart} skipped: ${why}` });
  };
  let metaStopped = false; // the budget ran out: no further metadata/thumbnail block is decoded
  let totalOut = 0;
  let metaUsed = 0; // bytes decoded so far from metadata + thumbnail blocks, against META_BUDGET
  let off = 10;

  while (off < len) {
    const blockStart = off;
    if (blocks.length >= MAX_BLOCKS) {
      throw new ContainerError('E_BGCODE_BOMB', `file has more than ${MAX_BLOCKS} blocks`);
    }
    if (off + 8 > len) throw new ContainerError('E_BGCODE_TRUNCATED', 'truncated block header');
    const type = readU16(bytes, off);
    const compression = readU16(bytes, off + 2);
    const uncompressedSize = readU32(bytes, off + 4);
    off += 8;

    let compressedSize = uncompressedSize;
    if (compression !== BgcodeCompression.None) {
      if (off + 4 > len) throw new ContainerError('E_BGCODE_TRUNCATED', 'truncated block header (compressed size)');
      compressedSize = readU32(bytes, off);
      off += 4;
    }

    // Block parameters: 2 bytes (encoding u16) for metadata/GCode; 6 bytes (format+w+h) for thumbnails.
    const isThumb = type === BgcodeBlockType.Thumbnail;
    const paramLen = isThumb ? 6 : 2;
    if (off + paramLen > len) throw new ContainerError('E_BGCODE_TRUNCATED', 'truncated block parameters');
    const encoding = isThumb ? 0 : readU16(bytes, off);
    const thumbFormat = isThumb ? readU16(bytes, off) : 0;
    const thumbWidth = isThumb ? readU16(bytes, off + 2) : 0;
    const thumbHeight = isThumb ? readU16(bytes, off + 4) : 0;
    off += paramLen;

    const dataLen = compression === BgcodeCompression.None ? uncompressedSize : compressedSize;
    if (off + dataLen > len) throw new ContainerError('E_BGCODE_TRUNCATED', 'truncated block data');
    const data = bytes.subarray(off, off + dataLen);
    off += dataLen;

    if (hasCrc) {
      if (off + 4 > len) throw new ContainerError('E_BGCODE_TRUNCATED', 'truncated block checksum');
      const stored = readU32(bytes, off);
      const calc = crc32Final(crc32(bytes.subarray(blockStart, off))); // over header + params + data
      off += 4;
      if (stored !== calc) {
        // Only the G-code blocks are the payload: a bad checksum there rejects the file. Any other
        // block is metadata (or a type this decoder does not know): skip it, keep the print.
        if (type === BgcodeBlockType.GCode) {
          throw new ContainerError('E_BGCODE_CRC', `block CRC32 mismatch at offset ${blockStart}`);
        }
        blocks.push({ type, compression, encoding, uncompressedSize, compressedSize });
        skip(blockStart, 'CRC32 mismatch');
        continue;
      }
    }

    blocks.push({ type, compression, encoding, uncompressedSize, compressedSize });

    if (type === BgcodeBlockType.GCode) {
      const decompressed = await decompress(compression, data, uncompressedSize, limit - totalOut);
      const decoded = decode(encoding, decompressed, limit - totalOut);
      totalOut += decoded.length;
      if (totalOut > limit)
        throw new ContainerError('E_BGCODE_BOMB', `decoded G-code exceeds the output limit (${totalOut})`);
      gcodeParts.push(decoded);
    } else if (wantMeta && !metaStopped && (isThumb || type === 0 || type === 2 || type === 3 || type === 4)) {
      // Thumbnail or File/Printer/Print/Slicer metadata. Checked against the shared budget on the
      // DECLARED size before any allocation; decompress enforces output === declared size.
      const metaLeft = META_BUDGET - metaUsed;
      if (uncompressedSize > metaLeft) {
        metaStopped = true;
        skip(blockStart, `metadata/thumbnail blocks exceed the internal budget (${metaUsed + uncompressedSize})`);
        continue;
      }
      let raw: Uint8Array;
      try {
        raw = await decompress(compression, data, uncompressedSize, metaLeft);
      } catch (err) {
        // A structured decode failure (unknown compression, size disagreement, bad stream, over the
        // declared size) costs this block only. Anything else is a bug and still propagates.
        if (err instanceof ContainerError) {
          skip(blockStart, err.message);
          continue;
        }
        throw err;
      }
      metaUsed += raw.length;
      if (isThumb) {
        // Thumbnails are stored as image bytes (PrusaSlicer uses None compression); decompress if flagged.
        // A zero width or height is not a real image: drop it (its bytes still counted against the budget).
        if (thumbWidth === 0 || thumbHeight === 0) {
          droppedThumbnails++;
          continue;
        }
        thumbnails.push({
          format: THUMB_FORMAT[thumbFormat] ?? 'unknown',
          width: thumbWidth,
          height: thumbHeight,
          bytes: raw.slice()
        });
      } else {
        // An INI block (encoding 0), maybe DEFLATE-compressed — only ever within the budget.
        Object.assign(settings, parseIni(new TextDecoder().decode(raw)));
      }
    }
  }

  const gcode = new Uint8Array(totalOut);
  let o = 0;
  for (const part of gcodeParts) {
    gcode.set(part, o);
    o += part.length;
  }
  return { gcode, blocks, checksum: hasCrc ? 'crc32' : 'none', settings, thumbnails, droppedThumbnails, warnings };
}
