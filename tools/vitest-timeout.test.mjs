/**
 * Every package vitest suite runs with a 30 s test timeout. vitest's 5 s default fails slow tests (a full
 * `ts.createProgram`, a big fixture parse) under shared-machine load, one test at a time (#652). Setting it
 * once per package config covers the gate, CI (`npm run test:packages`) and local runs alike; this guard
 * stops a new or edited package config from falling back to the default.
 * Runs in the root test pass (no build needed).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// path.resolve, not new URL(): the root suite runs under happy-dom, whose URL is not file-scheme aware.
const packagesDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'packages');

/** Packages that run a vitest suite: the ones with a `test` script. */
const tested = readdirSync(packagesDir).filter((name) => {
  const pkg = join(packagesDir, name, 'package.json');
  return existsSync(pkg) && Boolean(JSON.parse(readFileSync(pkg, 'utf8')).scripts?.test);
});

/** The `testTimeout` literal in a config, with `//` comments stripped first; undefined when absent. */
function testTimeout(source) {
  const code = source.replace(/\/\/.*$/gm, '');
  const m = /\btestTimeout\s*:\s*([\d_]+)/.exec(code);
  return m ? Number(m[1].replace(/_/g, '')) : undefined;
}

describe('package vitest configs set a 30 s testTimeout', () => {
  it('finds every package suite', () => {
    expect(tested.length).toBe(14);
  });

  it.each(tested)('%s', (name) => {
    const config = join(packagesDir, name, 'vitest.config.mts');
    expect(existsSync(config), `${name} has no vitest.config.mts`).toBe(true);
    expect(testTimeout(readFileSync(config, 'utf8'))).toBe(30000);
  });

  it('reads the literal and ignores a commented-out one', () => {
    expect(testTimeout('test: {\n  testTimeout: 30_000\n}')).toBe(30000);
    expect(testTimeout('test: {\n  // testTimeout: 30000\n}')).toBeUndefined();
  });
});
