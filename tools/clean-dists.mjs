#!/usr/bin/env node
// Deletes every workspace package's `dist`, so the gate's tests run in CI's dist state: CI's `build` job
// has no package dists at test time except those `npm ci` builds through a `prepare` script (#618).
// The gate rebuilds the prepare set right after this step, and every dist after the tests.
//
//   node tools/clean-dists.mjs             # delete <root>/packages/<dir>/dist for each workspace package
//   node tools/clean-dists.mjs --dry-run   # list what would be deleted, delete nothing
//
// It runs on a shared machine, so it is deliberately narrow:
// - The root is `git rev-parse --show-toplevel` from the current directory, and it must be this script's
//   own repository. Outside a git worktree, or in another repository, it refuses.
// - It deletes only `<root>/packages/<dir>/dist`, for the dirs of the root manifest's `packages/*`
//   workspace that hold a package.json. Nothing above packages/, no other globbing.
// - It never follows a link. If `packages`, a package dir, a `dist`, or anything inside a `dist` is a
//   symlink or a junction (lstat reports both as symbolic links), it deletes NOTHING and fails.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WORKSPACE = 'packages/*';

/** The git worktree root for `cwd`, or null when `cwd` is not inside one. `git` is injectable for tests. */
export function findRoot(cwd, git = spawnSync) {
  const r = git('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' });
  if (r.status !== 0 || typeof r.stdout !== 'string') return null;
  const top = r.stdout.trim();
  return top === '' ? null : path.resolve(top);
}

/** Same directory? (case-insensitive on Windows, where git prints `C:/x` and Node `C:\x`). */
export function samePath(a, b, platform = process.platform) {
  const norm = (p) => (platform === 'win32' ? path.win32.resolve(p).toLowerCase() : path.posix.resolve(p));
  return norm(a) === norm(b);
}

/** Workspace package dirs (names under packages/) from the root manifest. Only `packages/*` is supported. */
export function workspaceDirs(root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const ws = Array.isArray(manifest.workspaces) ? manifest.workspaces : [];
  if (!ws.includes(WORKSPACE)) throw new Error(`clean-dists: root package.json has no '${WORKSPACE}' workspace`);
  const dir = path.join(root, 'packages');
  return (
    fs
      .readdirSync(dir, { withFileTypes: true })
      // A linked package dir is kept here so main() reports it instead of silently skipping it.
      .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && fs.existsSync(path.join(dir, e.name, 'package.json')))
      .map((e) => e.name)
      .sort()
  );
}

/** Every symlink or junction at or under `p` (lstat only, never followed). `p` must exist. */
export function findLinks(p, lstat = fs.lstatSync, readdir = fs.readdirSync) {
  const st = lstat(p);
  if (st.isSymbolicLink()) return [p];
  if (!st.isDirectory()) return [];
  return readdir(p).flatMap((name) => findLinks(path.join(p, name), lstat, readdir));
}

/**
 * Re-check one planned dist right before it is deleted: `packages/`, the package dir and the dist must still be
 * real directories (no link), and the dist must still resolve to `expected` (its real path at planning time).
 * Returns a problem string, or null when it is safe. rmSync does not follow a link that IS the target, but it
 * DOES resolve one in a parent path, so a parent swapped for a junction after planning would redirect it.
 * This narrows that window to the gap between this check and the rm (on POSIX, the rm's own duration too); only
 * handle-based deletes could close it.
 */
export function recheck(dist, expected, { lstat = fs.lstatSync, realpath = fs.realpathSync.native } = {}) {
  const pkgDir = path.dirname(dist);
  for (const p of [path.dirname(pkgDir), pkgDir, dist]) {
    let st;
    try {
      st = lstat(p);
    } catch (e) {
      return `${p} could not be checked (${e && e.code ? e.code : e})`;
    }
    if (st.isSymbolicLink()) return `${p} became a link`;
    if (!st.isDirectory()) return `${p} is no longer a directory`;
  }
  let real;
  try {
    real = realpath(dist);
  } catch (e) {
    return `${dist} could not be resolved (${e && e.code ? e.code : e})`;
  }
  if (!samePath(real, expected)) return `${dist} now resolves to ${real}, not ${expected}`;
  return null;
}

/**
 * Plan and run the deletion. Returns 0 (done), 1 (a link or a non-directory was found: nothing deleted; or a
 * planned dist changed before its turn: the remaining ones were not deleted), or 2 (refused: no root, or not
 * this repository). Everything touching the disk is injectable.
 */
export function main(
  argv,
  {
    cwd = process.cwd(),
    self = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    git = spawnSync,
    lstat = fs.lstatSync,
    readdir = fs.readdirSync,
    rm = fs.rmSync,
    realpath = fs.realpathSync.native,
    dirs = workspaceDirs,
    log = console.log,
    err = console.error
  } = {}
) {
  const bad = argv.filter((a) => a !== '--dry-run');
  if (bad.length > 0) {
    err(`clean-dists: unknown option ${bad.join(' ')} (expected --dry-run)`);
    return 2;
  }
  const dryRun = argv.includes('--dry-run');
  const root = findRoot(cwd, git);
  if (root === null) {
    err(`clean-dists: ${cwd} is not inside a git worktree; refusing to delete anything`);
    return 2;
  }
  if (!samePath(root, self)) {
    err(`clean-dists: git root ${root} is not this repository (${self}); refusing to delete anything`);
    return 2;
  }
  const packagesDir = path.join(root, 'packages');
  const problems = [];
  const targets = [];
  // The chain above each dist must be real directories too: a linked `packages` or package dir would put
  // the dist somewhere else.
  if (lstat(packagesDir).isSymbolicLink()) problems.push(`${packagesDir} is a link`);
  else {
    for (const name of dirs(root)) {
      const pkgDir = path.join(packagesDir, name);
      if (lstat(pkgDir).isSymbolicLink()) {
        problems.push(`${pkgDir} is a link`);
        continue;
      }
      const dist = path.join(pkgDir, 'dist');
      let st;
      try {
        st = lstat(dist);
      } catch (e) {
        if (e && e.code === 'ENOENT') continue;
        throw e;
      }
      if (!st.isSymbolicLink() && !st.isDirectory()) {
        problems.push(`${dist} is not a directory`);
        continue;
      }
      const links = findLinks(dist, lstat, readdir);
      if (links.length > 0) {
        problems.push(...links.map((l) => `${l} is a link`));
        continue;
      }
      targets.push({ dist, expected: realpath(dist) });
    }
  }
  if (problems.length > 0) {
    for (const p of problems) err(`clean-dists: ${p} (symlink/junction); not following it`);
    err('clean-dists: deleted nothing. Remove the link by hand after checking what it points to.');
    return 1;
  }
  for (const [i, { dist, expected }] of targets.entries()) {
    if (dryRun) {
      log(`clean-dists: would delete ${dist}`);
      continue;
    }
    // Planning and deleting are separate passes: re-check right before each rm (see recheck).
    const changed = recheck(dist, expected, { lstat, realpath });
    if (changed !== null) {
      err(`clean-dists: ${changed}; stopped before deleting it`);
      err(`clean-dists: ${targets.length - i} planned dist(s) not deleted. Check what changed under packages/.`);
      return 1;
    }
    log(`clean-dists: deleting ${dist}`);
    rm(dist, { recursive: true });
  }
  log(`clean-dists: ${targets.length} dist${targets.length === 1 ? '' : 's'} ${dryRun ? 'to delete' : 'deleted'}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
