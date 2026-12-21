/**
 * Prop-reactivity invariant for the Svelte shell (#274). `buildVolume` shipped as a one-time init
 * call with no `$:` statement, so post-mount changes were a silent no-op — a parity break vs Vue's
 * `watch` and React's `useEffect`. The portable behavioral suite drives `createGcodePreview` (the
 * store), not the `.svelte` component, and this package is browser-only (DD-007 §7 — no Node imports)
 * with no component-mount harness, so this static invariant is the enforceable guard: **every writable
 * prop must be wired into a reactive `$:` block** (or be a documented init-only renderer option that
 * genuinely cannot change after mount). The component source is read via a Vite `?raw` import (no Node
 * `fs`), keeping the package browser-clean.
 */
import { describe, expect, it } from 'vitest';
import SOURCE from '../GcodePreview.svelte?raw';

/**
 * Props fixed at construction (passed into `createGcodePreview` / renderer options) — they cannot be
 * re-applied after mount, so they are intentionally not reactive. Keep this list tight: a new
 * consumer-facing option that *can* change at runtime must be reactive, not added here.
 */
const INIT_ONLY = new Set([
  'renderer',
  'createWorker',
  'retainSource', // #613: read once at creation, like createWorker
  'rendererOptions',
  'adjacentLayers',
  'tube',
  // #614: the stale tick's threshold and clock are controller construction options (one interval, one time base);
  // changing either mid-run would need a restart, so they are read once, as in the other adapters.
  'progressStaleAfterMs',
  'progressClock',
  // Read when `source` changes (and as the parse default at construction), deliberately NOT tracked: an inline
  // object must not re-parse an unchanged file (#435). Behavior pinned in tools/svelte-compat/shared/compat.mjs.
  'parseOptions'
]);

describe('Svelte shell prop reactivity (#274)', () => {
  const props = [...SOURCE.matchAll(/export let (\w+)/g)].map((m) => m[1]);
  // Names referenced in a reactive statement: a `$:` line, or the `else` continuation of a
  // `$: if (…) …; else …` pair. Deliberately NOT arbitrary `preview.*` calls — an init-time call
  // (like the old one-time `setBuildVolume`) must not count as reactive, or the guard is toothless.
  const reactiveNames = new Set(
    SOURCE.split('\n')
      .filter((line) => {
        const t = line.trimStart();
        return t.startsWith('$:') || t.startsWith('else ');
      })
      .join('\n')
      .match(/\b\w+\b/g) ?? []
  );

  it('discovers the full prop surface', () => {
    expect(props).toContain('buildVolume');
    expect(props.length).toBeGreaterThan(10);
  });

  it('every writable prop is reactively wired (or a documented init-only option)', () => {
    const nonReactive = props.filter((p) => !INIT_ONLY.has(p) && !reactiveNames.has(p));
    expect(nonReactive).toEqual([]);
  });

  it('buildVolume specifically is reactive (the #274 regression)', () => {
    expect(SOURCE).toMatch(/\$:[^\n]*buildVolume[^\n]*setBuildVolume/);
  });
});
