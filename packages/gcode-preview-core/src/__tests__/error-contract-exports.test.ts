/**
 * #611: the error contract is part of core's public surface (the docs' headline import), and it is the
 * very same table and function toolpath-core exports, not a copy that could drift.
 */
import { describe, expect, it } from 'vitest';
import * as toolpath from '@chestnutlabs/toolpath-core';
import * as core from '../index';

describe('core re-exports the error contract (#611)', () => {
  it('classifyError, ERROR_CODES and ERROR_CODE_CATEGORY are toolpath-core’s own', () => {
    expect(typeof core.classifyError).toBe('function');
    expect(core.classifyError).toBe(toolpath.classifyError);
    expect(core.ERROR_CODES).toBe(toolpath.ERROR_CODES);
    expect(core.ERROR_CODE_CATEGORY).toBe(toolpath.ERROR_CODE_CATEGORY);
  });

  it('classifies through the core import', () => {
    expect(core.classifyError({ code: 'E_CONTAINER_ENCRYPTED' })).toEqual({
      code: 'E_CONTAINER_ENCRYPTED',
      category: 'encrypted',
      inputRefusal: true
    });
    expect(core.ERROR_CODES.length).toBe(64);
  });
});
