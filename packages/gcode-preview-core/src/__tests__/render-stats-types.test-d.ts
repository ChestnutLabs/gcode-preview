/**
 * The `RenderStats` snapshot (adapters import the type from `@chestnutlabs/gcode-renderer-three`) is deep-frozen
 * at runtime, and its type says so too: every field is `readonly`. Code that only reads it must keep compiling, so
 * the arrays keep their mutable element types (a `readonly string[]` would not fit a `string[]` parameter). Checked
 * by vitest's typecheck (tsconfig.typecheck.json): the package tsconfig excludes __tests__, so tsc would never see
 * this file.
 */
import { expectTypeOf, test } from 'vitest';
import type { RenderStats } from '@chestnutlabs/gcode-renderer-three';
import type { DisclosureRecord } from '../index';

declare const stats: RenderStats;

test('every RenderStats field is readonly', () => {
  // expect-type compares readonly modifiers: one mutable field makes these two types differ.
  expectTypeOf<RenderStats>().toEqualTypeOf<Readonly<RenderStats>>();
  // @ts-expect-error a write to the frozen snapshot does not compile
  stats.backend = '2d-canvas';
  // @ts-expect-error a write to the frozen snapshot does not compile
  stats.disclosures = [];
});

test('readers still compile: the snapshot and its arrays fit mutable types', () => {
  type Mutable<T> = { -readonly [K in keyof T]: T[K] };
  expectTypeOf(stats).toMatchTypeOf<Mutable<RenderStats>>();
  expectTypeOf(stats.disclosures).toEqualTypeOf<string[]>();
  expectTypeOf(stats.disclosureRecords).toEqualTypeOf<DisclosureRecord[]>();
});
