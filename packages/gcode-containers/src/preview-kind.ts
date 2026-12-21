/**
 * Which viewer a file belongs in: the toolpath viewer (G-code) or the model viewer (a mesh).
 *
 * Two layers, so a consumer can stay cheap when a cheap answer is enough:
 *  - {@link previewHint}: synchronous, looks at the file name and the first bytes only. A 3MF cannot be
 *    told apart this way (sliced and source projects are both ZIP archives), so it answers `'archive'`.
 *  - {@link detectPreviewKind}: the same checks, then — for an archive — a bounded read of the ZIP central
 *    directory (the entry list at the END of the file), so a `Blob` is never read whole. At most one small
 *    entry (`_rels/.rels`, only when the conventional model path is absent) is inflated, under the container
 *    caps. Nothing here parses G-code or a mesh.
 *
 * Hostile or unreadable input never throws: the result is `kind: null` with a warning. Only an unusable
 * `limits` option throws (`E_CONTAINER_OPTION`).
 */
import {
  ContainerError,
  EOCD_SEARCH_BYTES,
  ExpansionBudget,
  extractEntry,
  readCentralDirectoryLocation,
  readDirectoryAt,
  resolveContainerLimits,
  type ContainerLimits,
  type ZipDirectory,
  type ZipEntry
} from './zip.js';
import { locateModelPart } from './model-part.js';
import { PLATE_RE } from './gcode-3mf.js';

export type PreviewKind = 'toolpath' | 'model';

/** What the file looks like to the toolpath viewer. `plates` is set for `'gcode-3mf'` only. */
export interface ToolpathEvidence {
  format: 'gcode' | 'bgcode' | 'gcode-3mf';
  plates?: number;
}

/**
 * What the file looks like to the model viewer. For `'3mf'`, `part` is the canonical (lower-case) name of the
 * primary model part; its mesh content is NOT inspected, so a 3MF with an empty model part still reports it.
 */
export interface ModelEvidence {
  /** `'stl'`: recognised by the `.stl` name only (the bytes match neither STL layout, e.g. a truncated file). */
  format: 'stl-ascii' | 'stl-binary' | 'stl' | '3mf';
  part?: string;
}

export interface PreviewDetection {
  /**
   * The routing answer. A 3MF with plate G-code is `'toolpath'` EVEN WHEN it also holds a model part (every
   * Bambu/Orca sliced project does): the sliced file is what the user asked to preview. A consumer that wants
   * the mesh instead can check `evidence.model`. A 3MF with only a model part is `'model'`. `null` when
   * neither viewer fits.
   */
  kind: PreviewKind | null;
  /** Both sides are reported independently; either, both, or neither may be present. */
  evidence: { toolpath?: ToolpathEvidence; model?: ModelEvidence };
  /** What settled it: the file name alone, the file's leading bytes, or the archive's entry list. */
  via: 'name' | 'magic' | 'archive';
  warnings: { code: string; message: string }[];
}

/** The part of `Blob` that is read: its size and byte ranges. Structural, so no DOM lib is needed. */
export interface BlobLike {
  readonly size: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

export interface DetectPreviewKindOptions {
  /** Container caps; the same fields and defaults as the 3MF reader. */
  limits?: Partial<ContainerLimits>;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
/** "GCDE". Re-checked here because gcode-bgcode depends on this package (a cycle), so `sniffBgcode` can't be imported. */
const BGCODE_MAGIC = [0x47, 0x43, 0x44, 0x45];
const TOOLPATH_EXT = /\.(gcode|gco|gc|nc|ngc)$/i;
const STL_EXT = /\.stl$/i;
const HEAD_BYTES = 128;
const STL_HEADER = 84;
const STL_TRIANGLE = 50;

const startsWith = (b: Uint8Array, magic: number[]): boolean => magic.every((m, i) => b[i] === m);

/**
 * Binary STL, by the SAME rule as the model loader's `parseStl` (gcode-model-renderer/src/stl.ts — it cannot be
 * imported: that package depends on this one). An 80-byte header, a u32 triangle count `n`, then `n` 50-byte
 * records; the loader takes its binary path when the size is exactly 84 + 50n (checked BEFORE the ASCII "solid"
 * prefix, since many binary STLs write a header that starts with "solid") or when the file does not start with
 * "solid", and then accepts any size of at least 84 + 50n - 2 (it never reads a last record's 2-byte attribute
 * word, and trailing bytes are fine). An empty file (`n` = 0) does not count: it would match any 84-byte file.
 */
function isBinaryStl(head: Uint8Array, size: number): boolean {
  // A file shorter than 84 bytes has a partial count (bytes past the end read as undefined, i.e. 0), so n may be
  // non-zero for sizes 81-83. The size check below still refuses it: 84 + 50n - 2 >= 132 is more than any such size.
  const n = (head[80] | (head[81] << 8) | (head[82] << 16) | (head[83] << 24)) >>> 0;
  if (n === 0) return false;
  const full = STL_HEADER + STL_TRIANGLE * n;
  return size >= full - 2 && (size === full || !isAsciiStl(head));
}

/** ASCII STL: "solid" at one of the first five byte offsets (a BOM may precede it). */
function isAsciiStl(head: Uint8Array): boolean {
  const solid = [0x73, 0x6f, 0x6c, 0x69, 0x64];
  for (let off = 0; off < 5; off++) if (solid.every((c, i) => head[off + i] === c)) return true;
  return false;
}

/**
 * A cheap, NON-authoritative guess from the file name and its first bytes (pass at least 4; 128 lets the
 * STL checks see the header). `'archive'` means a ZIP: a 3MF project, sliced or source — call
 * {@link detectPreviewKind} to find out which. Magic bytes outrank the name.
 */
export function previewHint(name: string, prefix: Uint8Array): PreviewKind | 'archive' | null {
  if (startsWith(prefix, BGCODE_MAGIC)) return 'toolpath';
  if (startsWith(prefix, ZIP_MAGIC)) return 'archive';
  if (isAsciiStl(prefix)) return 'model';
  if (STL_EXT.test(name)) return 'model';
  if (TOOLPATH_EXT.test(name) || /\.bgcode$/i.test(name)) return 'toolpath';
  return null;
}

const u16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);

const warn = (code: string, message: string): { code: string; message: string } => ({ code, message });

/**
 * Decide which viewer `source` belongs in. See {@link PreviewDetection.kind} for the 3MF routing rule.
 *
 * `source` is the whole file as bytes, or a `Blob` (a `File`): for a `Blob` only its first 128 bytes and the
 * archive tail are read, never the whole file.
 */
export async function detectPreviewKind(
  name: string,
  source: Uint8Array | BlobLike,
  options?: DetectPreviewKindOptions
): Promise<PreviewDetection> {
  // `?.` and `?? undefined`: null means "not given", like undefined (resolveContainerLimits only accepts undefined).
  const limits = resolveContainerLimits(options?.limits ?? undefined);
  const size = source instanceof Uint8Array ? source.length : source.size;
  const read = async (start: number, end: number): Promise<Uint8Array> =>
    source instanceof Uint8Array
      ? source.subarray(start, end)
      : new Uint8Array(await source.slice(start, end).arrayBuffer());
  const none = (extra: { code: string; message: string }[] = []): PreviewDetection => ({
    kind: null,
    evidence: {},
    via: 'name',
    warnings: extra
  });

  const head = await read(0, Math.min(HEAD_BYTES, size));
  if (startsWith(head, BGCODE_MAGIC)) {
    return { kind: 'toolpath', evidence: { toolpath: { format: 'bgcode' } }, via: 'magic', warnings: [] };
  }
  if (startsWith(head, ZIP_MAGIC)) return inspectArchive(source, size, read, limits);
  if (isBinaryStl(head, size)) {
    return { kind: 'model', evidence: { model: { format: 'stl-binary' } }, via: 'magic', warnings: [] };
  }
  if (isAsciiStl(head)) {
    return { kind: 'model', evidence: { model: { format: 'stl-ascii' } }, via: 'magic', warnings: [] };
  }
  if (STL_EXT.test(name)) {
    // Neither STL rule matched (e.g. a truncated binary STL), but the name says STL: let the model loader judge it.
    return { kind: 'model', evidence: { model: { format: 'stl' } }, via: 'name', warnings: [] };
  }
  if (/\.bgcode$/i.test(name)) {
    return none([warn('preview-kind-name-mismatch', `'${name}' is named .bgcode but does not start with GCDE`)]);
  }
  if (TOOLPATH_EXT.test(name)) {
    return { kind: 'toolpath', evidence: { toolpath: { format: 'gcode' } }, via: 'name', warnings: [] };
  }
  return none();
}

async function inspectArchive(
  source: Uint8Array | BlobLike,
  size: number,
  read: (start: number, end: number) => Promise<Uint8Array>,
  limits: ContainerLimits
): Promise<PreviewDetection> {
  const unreadable = (e: unknown): PreviewDetection => ({
    kind: null,
    evidence: {},
    via: 'archive',
    warnings: [
      warn(
        'preview-kind-archive-unreadable',
        e instanceof ContainerError ? `${e.code}: ${e.message}` : `archive could not be read: ${String(e)}`
      )
    ]
  });

  let dir: ZipDirectory;
  let readEntryText: (entry: ZipEntry, budget: ExpansionBudget) => Promise<string>;
  try {
    if (source instanceof Uint8Array) {
      dir = readDirectoryAt(source, 0, limits);
      readEntryText = async (entry, budget) =>
        new TextDecoder().decode(await extractEntry(source, entry, limits.maxMetadataBytes, budget));
    } else {
      const tailStart = Math.max(0, size - EOCD_SEARCH_BYTES);
      const tail = await read(tailStart, size);
      const where = readCentralDirectoryLocation(tail);
      // A directory that begins before the tail window needs its own bounded read. An absent EOCD, a ZIP64
      // sentinel or an offset past the end falls through to readDirectoryAt, which names the problem.
      const spills = where !== null && where.cdOffset < tailStart;
      if (spills && size - where.cdOffset > limits.maxMetadataBytes) {
        // The bytes cap the metadata reads use (extractEntry raises the same code at it), not the entry-COUNT code.
        throw new ContainerError(
          'E_CONTAINER_LIMIT_EXPANDED',
          `central directory region of ${size - where.cdOffset} B exceeds maxMetadataBytes (${limits.maxMetadataBytes})`
        );
      }
      dir = spills
        ? readDirectoryAt(await read(where.cdOffset, size), where.cdOffset, limits)
        : readDirectoryAt(tail, tailStart, limits);
      readEntryText = async (entry, budget) => {
        // Local header (30 B) + name + extra + payload, as its own small buffer; the entry is re-based to 0.
        const start = entry.localHeaderOffset;
        // Bound the slice BEFORE reading it: this is the only thing that stops a lying compressedSize from
        // pulling the whole Blob into memory (extractEntry's own cap would only refuse it afterwards).
        if (entry.compressedSize > limits.maxMetadataBytes) {
          throw new ContainerError(
            'E_CONTAINER_LIMIT_EXPANDED',
            `entry '${entry.name}' is ${entry.compressedSize} B (> cap ${limits.maxMetadataBytes})`
          );
        }
        // A short header (offset past the end) reads as zero lengths; locatePayload then reports the bad header.
        const header = await read(start, Math.min(start + 30, size));
        const total = 30 + u16(header, 26) + u16(header, 28) + entry.compressedSize;
        const local = await read(start, Math.min(start + total, size));
        return new TextDecoder().decode(
          await extractEntry(local, { ...entry, localHeaderOffset: 0 }, limits.maxMetadataBytes, budget)
        );
      };
    }
  } catch (e) {
    return unreadable(e);
  }

  const warnings = [...dir.warnings];
  const evidence: PreviewDetection['evidence'] = {};
  const plates = dir.entries.filter((e) => PLATE_RE.test(e.name)).length;
  if (plates > 0) evidence.toolpath = { format: 'gcode-3mf', plates };

  // This budget bounds only the one `_rels/.rels` read, and only when `3d/3dmodel.model` is absent:
  // maxMetadataBytes per entry, maxExpandedBytesTotal overall. Detection never extracts plate G-code. A shared
  // budget and a fresh one with the same total can't be told apart (#646), so the bound is pinned by the test
  // "the archive-wide expanded total also bounds the rels read", not by a sharing test.
  const budget = new ExpansionBudget(limits.maxExpandedBytesTotal);
  try {
    const part = await locateModelPart(dir.entries, (rels) => readEntryText(rels, budget));
    if (part !== undefined) evidence.model = { format: '3mf', part: part.name };
  } catch (e) {
    // The plate G-code (if any) stands; only the model side is unknown.
    warnings.push(
      warn(
        'preview-kind-model-part-unreadable',
        e instanceof ContainerError ? `${e.code}: ${e.message}` : `model part could not be located: ${String(e)}`
      )
    );
  }

  const kind: PreviewKind | null = evidence.toolpath ? 'toolpath' : evidence.model ? 'model' : null;
  if (kind === null && warnings.length === dir.warnings.length) {
    warnings.push(warn('preview-kind-archive-unrecognized', 'archive has neither plate G-code nor a 3MF model part'));
  }
  return { kind, evidence, via: 'archive', warnings };
}
