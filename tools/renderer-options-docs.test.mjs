/**
 * #634: the docs can't drift from the code. The adapters guide's `rendererOptions` table names exactly the
 * options in PREVIEW_RENDERER_OPTION_KEYS (no more, no fewer, same order), and the workers guide shows the
 * interactive viewer taking `createGeometryWorker` (the line v0.25.0 had to withdraw). Lives at the root because
 * gcode-preview-core's own tests may not read files (browser-only package, DD-007 §7).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * The key list, read from the source: the root suite runs before any package dist is built. testing.ts pins the
 * list against the controller's types, and core's own test pins its literal contents.
 */
function sourceKeys() {
  const src = readFileSync(resolve(HERE, '../packages/gcode-preview-core/src/testing.ts'), 'utf8');
  const head = 'export const PREVIEW_RENDERER_OPTION_KEYS = Object.freeze([';
  const start = src.indexOf(head);
  const end = src.indexOf('] as const);', start);
  if (start < 0 || end < 0) throw new Error('testing.ts: PREVIEW_RENDERER_OPTION_KEYS not found in its expected form');
  return [...src.slice(start + head.length, end).matchAll(/'([A-Za-z]+)'/g)].map((k) => k[1]);
}
const PREVIEW_RENDERER_OPTION_KEYS = sourceKeys();

const doc = (name) => readFileSync(resolve(HERE, '../docs/manual', name), 'utf8');

/** The first-column keys of the table under the `### Renderer options` heading (up to the next heading). */
function tableKeys(md) {
  const start = md.indexOf('### Renderer options\n');
  if (start < 0) throw new Error('adapters.md has no "### Renderer options" section');
  const rest = md.slice(start + 1);
  const end = rest.search(/\n#{2,3} /);
  const section = end < 0 ? rest : rest.slice(0, end);
  return [...section.matchAll(/^\| `([A-Za-z]+)` \|/gm)].map((m) => m[1]);
}

describe('rendererOptions docs (#634)', () => {
  it('the adapters guide table lists every option, once, in the key-list order', () => {
    expect(tableKeys(doc('adapters.md'))).toEqual([...PREVIEW_RENDERER_OPTION_KEYS]);
  });

  it('the workers guide passes the inline factory to the interactive viewer', () => {
    const md = doc('concept-workers.md');
    expect(md).toContain('rendererOptions={{ createGeometryWorker: createInlineGeometryWorker }}');
    expect(md).toContain('createPreviewController({ renderer: { createGeometryWorker: createInlineGeometryWorker }');
    expect(md).not.toContain('does not take `createGeometryWorker`');
  });

  it('reads all nine keys from the source', () => {
    expect(PREVIEW_RENDERER_OPTION_KEYS.length).toBe(9);
    expect(PREVIEW_RENDERER_OPTION_KEYS[5]).toBe('createGeometryWorker');
  });

  it('tableKeys reads only its own section', () => {
    const md = '### Renderer options\n\n| `a` | x |\n| `b` | y |\n\n## Next\n\n| `c` | z |\n';
    expect(tableKeys(md)).toEqual(['a', 'b']);
    expect(() => tableKeys('## Other\n| `a` | x |\n')).toThrow('no "### Renderer options');
  });
});
