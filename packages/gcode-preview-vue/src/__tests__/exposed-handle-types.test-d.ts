/**
 * #614: the type of what `<GcodePreview>` exposes to a template ref is exported from the package entry, so a
 * consumer's `ref<GcodePreviewExposed | null>` needs no cast. Checked by vitest's typecheck
 * (tsconfig.typecheck.json): the package tsconfig excludes __tests__, so tsc would never see this file.
 */
import { expectTypeOf, test } from 'vitest';
import { useGcodePreview, type GcodePreviewExposed, type GcodePreviewHandle } from '../index';

test('GcodePreviewExposed is exported and wraps the composable handle', () => {
  expectTypeOf<GcodePreviewExposed>().toEqualTypeOf<{ preview: GcodePreviewHandle }>();
  expectTypeOf<GcodePreviewExposed['preview']>().toEqualTypeOf<ReturnType<typeof useGcodePreview>>();
});
