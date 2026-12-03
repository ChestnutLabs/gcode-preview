/**
 * Guard (#611): every `E_…` token in the packages' non-test source (quoted, inside a longer string, a
 * template literal or a comment) is a classified code or allowlisted, and every classified code is still
 * emitted as a quoted literal somewhere. A new code can't ship unclassified, and a removed one can't
 * linger in the table.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_CODE_CATEGORY } from '../index.js';

const PACKAGES = fileURLToPath(new URL('../../../', import.meta.url));

/** `E_…` tokens in package source that are NOT error codes. Keep it short; one line of reason each. */
const NOT_ERROR_CODES: ReadonlyMap<string, string> = new Map<string, string>([
  ['E_POOL_SUPERSEDED', "geometry-pool.ts message prefix; reaches only a 'pool-serial-tubes' reason, never a code"],
  ['E_POOL_DISPOSED', "geometry-pool.ts message prefix; reaches only a 'pool-serial-tubes' reason, never a code"]
]);

const CATEGORIES = new Set([
  'empty',
  'damaged',
  'unsupported',
  'encrypted',
  'too-large',
  'memory-budget',
  'cancelled',
  'fault'
]);

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== '__tests__' && name !== 'node_modules') sourceFiles(p, out);
    } else if (/\.(ts|mts|tsx|svelte)$/.test(name) && !/\.(test|spec)\.[a-z]+$/.test(name) && !name.endsWith('.d.ts')) {
      out.push(p);
    }
  }
  return out;
}

/** Every match of `pattern` (group 1) in the packages' non-test source, with where it was first seen. */
function scan(pattern: RegExp): Map<string, string> {
  const found = new Map<string, string>();
  for (const pkg of readdirSync(PACKAGES)) {
    const src = join(PACKAGES, pkg, 'src');
    if (!existsSync(src) || !statSync(src).isDirectory()) continue;
    for (const file of sourceFiles(src)) {
      for (const m of readFileSync(file, 'utf8').matchAll(pattern)) {
        if (!found.has(m[1]))
          found.set(
            m[1],
            `${pkg}/${file
              .slice(src.length + 1)
              .split('\\')
              .join('/')}`
          );
      }
    }
  }
  return found;
}

describe('error-code guard (#611)', () => {
  /** Quoted literals: what the code actually emits. */
  const emitted = scan(/['"](E_[A-Z][A-Z0-9_]*)['"]/g);
  /** Every whole token, wherever it sits (a longer string, a template literal, a comment). */
  const tokens = scan(/\b(E_[A-Z][A-Z0-9_]*)\b/g);

  it('scans the real package sources', () => {
    // Sanity: the scan found the parser's, the containers' and core's codes.
    expect(emitted.has('E_WORKER_CRASHED')).toBe(true);
    expect(emitted.has('E_CONTAINER_ENCRYPTED')).toBe(true);
    expect(emitted.has('E_RENDERER_LOAD')).toBe(true);
    // The token scan also sees a code inside a longer string (the pool's message prefixes).
    expect(tokens.has('E_POOL_SUPERSEDED')).toBe(true);
  });

  it('every E_ token in package source is classified (or allowlisted)', () => {
    const unclassified = [...tokens]
      .filter(([code]) => !(code in ERROR_CODE_CATEGORY) && !NOT_ERROR_CODES.has(code))
      .map(([code, where]) => `${code} (${where})`);
    expect(unclassified).toEqual([]);
  });

  it('every classified code is still emitted somewhere', () => {
    expect(ERROR_CODES.filter((code) => !emitted.has(code))).toEqual([]);
  });

  it('every listed code sits under a known category', () => {
    const uncategorised = Object.entries(ERROR_CODE_CATEGORY)
      .filter(([, category]) => !CATEGORIES.has(category as string))
      .map(([code]) => code);
    expect(uncategorised).toEqual([]);
  });

  it('the allowlist holds no real code and nothing stale', () => {
    expect([...NOT_ERROR_CODES.keys()].filter((code) => code in ERROR_CODE_CATEGORY)).toEqual([]);
    expect([...NOT_ERROR_CODES.keys()].filter((code) => !tokens.has(code))).toEqual([]);
  });
});
