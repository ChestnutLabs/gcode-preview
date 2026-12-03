/**
 * Guard (#611): every `'E_…'` string literal in the packages' non-test source is a classified code, and
 * every classified code is still emitted somewhere. A new code can't ship unclassified, and a removed
 * one can't linger in the table.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_CODE_CATEGORY } from '../index.js';

const PACKAGES = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * `'E_…'` literals in package source that are NOT error codes. Keep it short; one line of reason each.
 * (Empty today: every such literal in packages/src is a real code.)
 */
const NOT_ERROR_CODES: ReadonlyMap<string, string> = new Map<string, string>([]);

const CATEGORIES = new Set(['empty', 'damaged', 'unsupported', 'encrypted', 'too-large', 'memory-budget', 'cancelled', 'fault']);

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

function emittedCodes(): Map<string, string> {
  const found = new Map<string, string>();
  for (const pkg of readdirSync(PACKAGES)) {
    const src = join(PACKAGES, pkg, 'src');
    let isDir = false;
    try {
      isDir = statSync(src).isDirectory();
    } catch {
      isDir = false;
    }
    if (!isDir) continue;
    for (const file of sourceFiles(src)) {
      for (const m of readFileSync(file, 'utf8').matchAll(/['"](E_[A-Z][A-Z0-9_]*)['"]/g)) {
        if (!found.has(m[1])) found.set(m[1], `${pkg}/${file.slice(src.length + 1).replace(/\\/g, '/')}`);
      }
    }
  }
  return found;
}

describe('error-code guard (#611)', () => {
  const emitted = emittedCodes();

  it('scans the real package sources', () => {
    // Sanity: the scan found the parser's, the containers' and core's codes.
    expect(emitted.has('E_WORKER_CRASHED')).toBe(true);
    expect(emitted.has('E_CONTAINER_ENCRYPTED')).toBe(true);
    expect(emitted.has('E_RENDERER_LOAD')).toBe(true);
  });

  it('every E_ literal in package source is classified (or allowlisted)', () => {
    const unclassified = [...emitted]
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

  it('the allowlist holds no real code', () => {
    expect([...NOT_ERROR_CODES.keys()].filter((code) => code in ERROR_CODE_CATEGORY)).toEqual([]);
  });
});
