/**
 * DD-032 §4.4: the versioned Studio look's TYPES are re-exported from this package's entry. Checked by vitest's
 * typecheck (tsconfig.typecheck.json): the package tsconfig excludes __tests__, so tsc would never see this file.
 */
import { expectTypeOf, test } from 'vitest';
import { studioTheme, type StudioLookVersion, type StudioThemeOptions } from '../index';

test('StudioLookVersion and StudioThemeOptions come from this package', () => {
  expectTypeOf<StudioLookVersion>().toEqualTypeOf<1 | 2>();
  expectTypeOf<StudioThemeOptions>().toEqualTypeOf<{ version?: 1 | 2 | null }>();
  expectTypeOf(studioTheme).parameter(1).toEqualTypeOf<StudioThemeOptions | undefined>();
});
