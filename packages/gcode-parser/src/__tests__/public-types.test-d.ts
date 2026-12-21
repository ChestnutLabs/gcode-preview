/**
 * Public option types are importable BY NAME from the package entry (#619 follow-up: `PenOptions` was reachable
 * only structurally, through `ParseOptions['pen']`). Checked by vitest's typecheck (tsconfig.typecheck.json): the
 * package tsconfig excludes __tests__, so tsc would never see this file.
 */
import { expectTypeOf, test } from 'vitest';
import type { ParseOptions, PenOptions } from '../index';

test('PenOptions is exported from the entry and is the type of ParseOptions.pen', () => {
  expectTypeOf<PenOptions>().toEqualTypeOf<
    | { servo: { pin?: number; downAngles: readonly [number, number] }; z?: never }
    | { z: { downAtOrBelow: number }; servo?: never }
  >();
  expectTypeOf<ParseOptions['pen']>().toEqualTypeOf<PenOptions | undefined>();
});
