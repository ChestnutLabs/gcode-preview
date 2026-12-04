/**
 * Which part of a 3MF archive is its primary model. One rule, shared by the preview-kind detector and
 * (via the follow-up switch) the 3MF model loader: the conventional path, then the OPC root relationship
 * target, then any `*.model` entry.
 */
import type { ZipEntry } from './zip.js';

/**
 * Locate the primary 3MF model part among `entries` (central-directory entries, canonical lower-case names).
 *
 * 1. `3d/3dmodel.model` — the conventional path; no archive read is needed.
 * 2. The first `Target="….model"` of `_rels/.rels` (the OPC root relationship). `readRels` is called only when
 *    step 1 found nothing and a `_rels/.rels` entry exists; it must return that entry's text and is where the
 *    caller applies its own caps (a throw propagates unchanged).
 * 3. The first entry whose name ends in `.model`.
 *
 * Returns undefined when the archive has no model part.
 * @internal
 */
export async function locateModelPart(
  entries: readonly ZipEntry[],
  readRels: (rels: ZipEntry) => Promise<string>
): Promise<ZipEntry | undefined> {
  const byName = (nameLower: string): ZipEntry | undefined => entries.find((e) => e.name.toLowerCase() === nameLower);
  let main = byName('3d/3dmodel.model');
  if (main === undefined) {
    const rels = byName('_rels/.rels');
    if (rels !== undefined) {
      const relXml = await readRels(rels);
      const target = /Target="\/?([^"]+\.model)"/i.exec(relXml)?.[1];
      if (target !== undefined) main = byName(target.toLowerCase());
    }
  }
  return main ?? entries.find((e) => e.name.toLowerCase().endsWith('.model'));
}
