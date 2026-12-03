import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findLinks, findRoot, main, samePath, workspaceDirs } from './clean-dists.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(repoRoot, 'tools', 'clean-dists.mjs');
// A tree shipped without .git (the mutation box) can't run the two real-repository checks; CI's checkout can.
const inGit = findRoot(repoRoot) !== null;

// Each fixture is a fake repo in a temp dir: main() gets a stub git that reports it as the root, and
// `self` set to it, so nothing here can reach the real worktree's dists.
let tmp;
let root;
let outside;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clean-dists-'));
  root = path.join(tmp, 'repo');
  outside = path.join(tmp, 'outside');
  fs.mkdirSync(path.join(root, 'packages'), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'keep.txt'), 'target of a link');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }));
});
// unlinkSync removes a symlink or a Windows junction itself; rmdirSync is the fallback for a junction.
const unlinkOnly = (q) => {
  try {
    fs.unlinkSync(q);
  } catch {
    fs.rmdirSync(q);
  }
};
afterEach(() => {
  // Unlink every link first (lstat, never followed), so the cleanup cannot reach through one either.
  const unlinkLinks = (p) => {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const q = path.join(p, e.name);
      if (fs.lstatSync(q).isSymbolicLink()) unlinkOnly(q);
      else if (e.isDirectory()) unlinkLinks(q);
    }
  };
  if (fs.existsSync(root)) unlinkLinks(root);
  fs.rmSync(tmp, { recursive: true, force: true });
});

function pkg(name, { dist = true } = {}) {
  const dir = path.join(root, 'packages', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: `@chestnutlabs/${name}` }));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'index.ts'), 'export {};');
  if (dist) {
    fs.mkdirSync(path.join(dir, 'dist', 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dist', 'index.js'), '');
    fs.writeFileSync(path.join(dir, 'dist', 'sub', 'x.js'), '');
  }
  return dir;
}

// 'junction' needs no privilege on Windows; elsewhere Node ignores the type and makes a dir symlink.
const link = (target, at) => fs.symlinkSync(target, at, 'junction');

function run(argv = [], over = {}) {
  const out = [];
  const errs = [];
  const status = main(argv, {
    cwd: root,
    self: root,
    git: () => ({ status: 0, stdout: `${root}\n` }),
    log: (m) => out.push(m),
    err: (m) => errs.push(m),
    ...over
  });
  return { status, out: out.join('\n'), errs: errs.join('\n') };
}

const exists = (...p) => fs.existsSync(path.join(...p));

describe('clean-dists', () => {
  it('deletes each package dist and nothing else, logging each path first', () => {
    const a = pkg('a');
    const b = pkg('b', { dist: false });
    const c = pkg('c');
    const rmCalls = [];
    const r = run([], {
      rm: (p, o) => {
        rmCalls.push(p);
        fs.rmSync(p, o);
      }
    });
    expect(r.status).toBe(0);
    expect(rmCalls).toEqual([path.join(a, 'dist'), path.join(c, 'dist')]);
    expect(exists(a, 'dist')).toBe(false);
    expect(exists(c, 'dist')).toBe(false);
    expect(exists(a, 'src', 'index.ts')).toBe(true);
    expect(exists(a, 'package.json')).toBe(true);
    expect(exists(b, 'src', 'index.ts')).toBe(true);
    expect(exists(outside, 'keep.txt')).toBe(true);
    expect(r.out).toBe(
      [
        `clean-dists: deleting ${path.join(a, 'dist')}`,
        `clean-dists: deleting ${path.join(c, 'dist')}`,
        'clean-dists: 2 dists deleted'
      ].join('\n')
    );
    expect(r.errs).toBe('');
  });

  it('--dry-run lists the paths and deletes nothing', () => {
    const a = pkg('a');
    const r = run(['--dry-run'], {
      rm: () => {
        throw new Error('rm in a dry run');
      }
    });
    expect(r.status).toBe(0);
    expect(exists(a, 'dist', 'index.js')).toBe(true);
    expect(r.out).toBe(`clean-dists: would delete ${path.join(a, 'dist')}\nclean-dists: 1 dist to delete`);
  });

  it('fails and deletes nothing when a dist is a junction or symlink; the target survives', () => {
    const a = pkg('a');
    const b = pkg('b', { dist: false });
    link(outside, path.join(b, 'dist'));
    const r = run();
    expect(r.status).toBe(1);
    expect(exists(outside, 'keep.txt')).toBe(true);
    expect(fs.lstatSync(path.join(b, 'dist')).isSymbolicLink()).toBe(true);
    expect(exists(a, 'dist', 'index.js')).toBe(true);
    expect(r.errs).toContain(`clean-dists: ${path.join(b, 'dist')} is a link (symlink/junction); not following it`);
    expect(r.errs).toContain('clean-dists: deleted nothing.');
    expect(r.out).toBe('');
  });

  it('fails and deletes nothing when a link sits anywhere inside a dist; the target survives', () => {
    const a = pkg('a');
    link(outside, path.join(a, 'dist', 'sub', 'escape'));
    const r = run();
    expect(r.status).toBe(1);
    expect(exists(outside, 'keep.txt')).toBe(true);
    expect(exists(a, 'dist', 'index.js')).toBe(true);
    expect(r.errs).toContain(`${path.join(a, 'dist', 'sub', 'escape')} is a link`);
  });

  it('fails when a package dir is a link, without touching its target', () => {
    pkg('a');
    const real = path.join(outside, 'pkg');
    fs.mkdirSync(path.join(real, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(real, 'package.json'), '{}');
    fs.writeFileSync(path.join(real, 'dist', 'index.js'), '');
    link(real, path.join(root, 'packages', 'linked'));
    const r = run();
    expect(r.status).toBe(1);
    expect(exists(real, 'dist', 'index.js')).toBe(true);
    expect(r.errs).toContain(`${path.join(root, 'packages', 'linked')} is a link`);
  });

  it('fails when packages/ itself is a link', () => {
    const real = path.join(outside, 'packages');
    fs.mkdirSync(path.join(real, 'a', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(real, 'a', 'package.json'), '{}');
    fs.rmSync(path.join(root, 'packages'), { recursive: true });
    link(real, path.join(root, 'packages'));
    const r = run();
    expect(r.status).toBe(1);
    expect(exists(real, 'a', 'dist')).toBe(true);
    expect(r.errs).toContain(`${path.join(root, 'packages')} is a link`);
  });

  it('fails when a dist is a file', () => {
    const a = pkg('a', { dist: false });
    fs.writeFileSync(path.join(a, 'dist'), 'not a dir');
    const r = run();
    expect(r.status).toBe(1);
    expect(exists(a, 'dist')).toBe(true);
    expect(r.errs).toContain(`${path.join(a, 'dist')} is not a directory`);
  });

  it('refuses outside a git worktree', () => {
    pkg('a');
    const r = run([], { git: () => ({ status: 128, stdout: '' }) });
    expect(r.status).toBe(2);
    expect(r.errs).toBe(`clean-dists: ${root} is not inside a git worktree; refusing to delete anything`);
    expect(exists(root, 'packages', 'a', 'dist')).toBe(true);
  });

  it('refuses when the git root is not its own repository', () => {
    pkg('a');
    const r = run([], { self: outside });
    expect(r.status).toBe(2);
    expect(r.errs).toBe(
      `clean-dists: git root ${root} is not this repository (${outside}); refusing to delete anything`
    );
    expect(exists(root, 'packages', 'a', 'dist')).toBe(true);
  });

  it('rejects an unknown option before doing anything', () => {
    pkg('a');
    const r = run(['--force'], {
      git: () => {
        throw new Error('git called');
      }
    });
    expect(r.status).toBe(2);
    expect(r.errs).toBe('clean-dists: unknown option --force (expected --dry-run)');
  });
});

describe('helpers', () => {
  it('workspaceDirs lists package dirs under packages/ only, and needs the packages/* workspace', () => {
    pkg('b');
    pkg('a');
    fs.mkdirSync(path.join(root, 'packages', 'nopkg'));
    fs.writeFileSync(path.join(root, 'packages', 'README.md'), '');
    expect(workspaceDirs(root)).toEqual(['a', 'b']);
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ workspaces: ['libs/*'] }));
    expect(() => workspaceDirs(root)).toThrow("clean-dists: root package.json has no 'packages/*' workspace");
  });

  it('findLinks reports links without following them', () => {
    const a = pkg('a');
    expect(findLinks(path.join(a, 'dist'))).toEqual([]);
    link(outside, path.join(a, 'dist', 'l'));
    expect(findLinks(path.join(a, 'dist'))).toEqual([path.join(a, 'dist', 'l')]);
  });

  it('findRoot is null outside a worktree and samePath ignores case only on Windows', () => {
    expect(findRoot(root, () => ({ status: 128, stdout: '' }))).toBeNull();
    // A failed git is no root even if it printed something.
    expect(findRoot(root, () => ({ status: 128, stdout: `${root}\n` }))).toBeNull();
    expect(findRoot(root, () => ({ status: 0, stdout: `${root}\n` }))).toBe(path.resolve(root));
    expect(findRoot(root, () => ({ status: 0, stdout: '\n' }))).toBeNull();
    expect(samePath('C:/A/b', 'c:\\a\\B', 'win32')).toBe(true);
    expect(samePath('/a/b', '/A/b', 'linux')).toBe(false);
  });
});

describe('CLI', () => {
  it('refuses for real outside a git worktree', () => {
    pkg('a');
    const r = spawnSync(process.execPath, [script], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, GIT_CEILING_DIRECTORIES: tmp }
    });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('is not inside a git worktree; refusing to delete anything');
    expect(exists(root, 'packages', 'a', 'dist')).toBe(true);
  });

  it.skipIf(!inGit)('finds this repository as its own root', () => {
    expect(samePath(findRoot(repoRoot), repoRoot)).toBe(true);
  });

  it.skipIf(!inGit)('dry-runs against this repository without deleting', () => {
    const r = spawnSync(process.execPath, [script, '--dry-run'], { cwd: repoRoot, encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/clean-dists: \d+ dists? to delete/);
  });
});
