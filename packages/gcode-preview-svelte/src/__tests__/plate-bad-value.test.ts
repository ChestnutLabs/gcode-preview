// @vitest-environment happy-dom
/**
 * #613 F3: GcodePreview.svelte parses a new source with `{ ...parseOptions, plate }` through the store's own
 * `parse` (this package has no component-mount harness, see prop-reactivity.test.ts). A bad plate there must
 * resolve `{ ok: false }` and emit parse-error rather than throw out of the `$:` block.
 */
import { describe, expect, it } from 'vitest';
import { SuiteStubWorker } from '@chestnutlabs/gcode-preview-core/testing';
import { createGcodePreview } from '../index';

describe('svelte parse with a bad plate (#613 F3)', () => {
  it('resolves { ok: false } with E_PARSE_OPTION and does not throw; the store stays usable', async () => {
    const preview = createGcodePreview({ createWorker: () => new SuiteStubWorker() });
    const seen: string[] = [];
    preview.onEvent((e) => {
      if (e.type === 'parse-error') seen.push(`${e.code}:${e.message}`);
    });
    SuiteStubWorker.plates.length = 0;
    const out = await preview.parse(new Uint8Array(1_000), { plate: 1.5 });
    expect(out.ok).toBe(false);
    expect(seen).toEqual(['E_PARSE_OPTION:the plate parse option must be a whole number >= 0 (got 1.5)']);
    expect(SuiteStubWorker.plates).toHaveLength(0);
    expect((await preview.parse(new Uint8Array(1_000))).ok).toBe(true);
  });
});
