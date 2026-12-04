/**
 * WARNING_PARAM_KEYS (#628 follow-up) is the one list of which warning codes carry `params` and with which
 * keys. The manual's table (docs/manual/recipes.md, between the warning-params markers) must say exactly
 * the same, so the docs can't drift from the code. The parser's warning-params test pins the values.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WARNING_PARAM_KEYS } from '../index.js';

const RECIPES = fileURLToPath(new URL('../../../../docs/manual/recipes.md', import.meta.url));

/** The table rows between the markers, as code → keys. */
function docsTable(md: string): Record<string, string[]> {
  const start = md.indexOf('<!-- warning-params:start');
  const end = md.indexOf('<!-- warning-params:end -->');
  if (start === -1 || end === -1 || end < start) throw new Error('warning-params markers missing in recipes.md');
  const rows: Record<string, string[]> = {};
  for (const line of md.slice(start, end).split(/\r?\n/)) {
    const m = /^\| `([a-z0-9-]+)` \| (.+) \|$/.exec(line.trim());
    if (m) rows[m[1]] = m[2].split(',').map((k) => k.trim().replace(/^`|`$/g, ''));
  }
  return rows;
}

describe('WARNING_PARAM_KEYS', () => {
  it('lists the five codes with these keys', () => {
    expect(WARNING_PARAM_KEYS).toEqual({
      'canned-cycle-repeat-limit': ['l', 'limit', 'left', 'repeats'],
      'unsupported-command': ['command'],
      'pen-state-conflict': ['trigger'],
      'line-too-long': ['length', 'limit'],
      'layers-partially-inferred': ['paths']
    });
  });

  it('is frozen, the table and every key list', () => {
    expect(Object.isFrozen(WARNING_PARAM_KEYS)).toBe(true);
    for (const [code, keys] of Object.entries(WARNING_PARAM_KEYS)) {
      expect([code, Object.isFrozen(keys)]).toEqual([code, true]);
    }
  });

  it('the manual table in recipes.md matches it exactly', () => {
    const table = docsTable(readFileSync(RECIPES, 'utf8'));
    expect(Object.keys(table).length).toBeGreaterThan(0);
    const fromCode = Object.fromEntries(Object.entries(WARNING_PARAM_KEYS).map(([c, k]) => [c, [...k]]));
    expect(table).toEqual(fromCode);
  });

  it('the table parser reads a row and ignores everything outside the markers', () => {
    const md =
      '| `x-y` | `a` |\n<!-- warning-params:start -->\n| Code | `params` |\n| --- | --- |\n| `a-b` | `c`, `d` |\n<!-- warning-params:end -->\n| `z` | `q` |';
    expect(docsTable(md)).toEqual({ 'a-b': ['c', 'd'] });
    expect(() => docsTable('no markers')).toThrow('markers missing');
  });
});
