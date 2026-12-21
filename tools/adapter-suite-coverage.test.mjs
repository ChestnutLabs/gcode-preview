/**
 * Surface guard: every portable `run*Suite` exported by the two testing modules must be CALLED by every
 * framework adapter's tests. The controls/state parity guards live inside the suites, so an adapter that
 * never calls a suite silently opts out of its guards; this is the only place that notices.
 * Source scan, root test pass, no build. Lives under tools/ because the model renderer must not know the adapters.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// path.resolve, not new URL(): the root suite runs under happy-dom, whose URL is not file-scheme aware.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const TESTING_MODULES = [
  'packages/gcode-preview-core/src/testing.ts',
  'packages/gcode-model-renderer/src/model-testing.ts'
];

/** Where each adapter's tests live. Svelte also runs suites through the compiled-component harness. */
const ADAPTERS = {
  vue: ['packages/gcode-preview-vue/src/__tests__'],
  react: ['packages/gcode-preview-react/src/__tests__'],
  element: ['packages/gcode-preview-element/src/__tests__'],
  svelte: ['packages/gcode-preview-svelte/src/__tests__', 'tools/svelte-compat/shared/compat.mjs']
};

/** Intended exceptions, as `adapter: [suite names]`. Empty: every adapter runs every suite. */
const ALLOW = {};

const stripComments = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/[ \t]\/\/.*$/gm, '');

function filesUnder(path) {
  const full = join(root, path);
  if (!statSync(full).isDirectory()) return [full];
  const out = [];
  for (const name of readdirSync(full)) out.push(...filesUnder(join(path, name)));
  return out;
}

const read = (file) => stripComments(readFileSync(file, 'utf8'));

function exportedSuites() {
  const names = [];
  for (const mod of TESTING_MODULES) {
    const src = read(join(root, mod));
    for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(run\w+Suite)\b/g)) names.push(m[1]);
  }
  return names;
}

const suites = exportedSuites();

describe('adapter test coverage of the portable suites', () => {
  it('finds the exported suites (the scan is not vacuous)', () => {
    expect([...suites].sort()).toEqual([
      'runBehavioralSuite',
      'runComponentConformanceSuite',
      'runModelBehavioralSuite',
      'runModelNullPropSuite',
      'runRendererOptionsSuite'
    ]);
  });

  it('allowlist entries name real adapters and suites', () => {
    for (const [adapter, names] of Object.entries(ALLOW)) {
      expect(Object.keys(ADAPTERS)).toContain(adapter);
      for (const n of names) expect(suites).toContain(n);
    }
  });

  for (const [adapter, locations] of Object.entries(ADAPTERS)) {
    it(`${adapter} calls every portable suite`, () => {
      const text = locations
        .flatMap(filesUnder)
        .filter((f) => /\.(ts|tsx|mjs|js)$/.test(f))
        .map(read)
        .join('\n');
      const missing = suites.filter(
        (s) => !(ALLOW[adapter] ?? []).includes(s) && !new RegExp(`\\b${s}\\s*\\(`).test(text)
      );
      expect(missing).toEqual([]);
    });
  }
});
