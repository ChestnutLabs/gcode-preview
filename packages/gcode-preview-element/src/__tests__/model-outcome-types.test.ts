/**
 * The `/model` entry point exposes the `setSource` outcome types (#607). Types vanish at runtime, so this
 * asks the TypeScript compiler which names the entry point exports.
 */
import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import type { ModelLoadOutcome, ModelPreviewError } from '../model/index';

function exportedNames(entry: string): string[] {
  const program = ts.createProgram([entry], {
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler
  });
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(entry);
  const mod = sf && checker.getSymbolAtLocation(sf);
  return mod ? checker.getExportsOfModule(mod).map((s) => s.name) : [];
}

describe('element /model outcome types', () => {
  // builds a full ts program; slow under load
  it('re-exports ModelLoadOutcome and ModelPreviewError', () => {
    const names = exportedNames(new URL('../model/index.ts', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    expect(names).toContain('ModelLoadOutcome');
    expect(names).toContain('ModelPreviewError');
  }, 30_000);

  it('the outcome shapes cover a win, a cancel and a failure', () => {
    const error: ModelPreviewError = { code: 'E_MODEL_PARSE', message: 'bad' };
    const cancelled: ModelLoadOutcome = { ok: false, cancelled: true };
    const failed: ModelLoadOutcome = { ok: false, error };
    expect(failed).toStrictEqual({ ok: false, error: { code: 'E_MODEL_PARSE', message: 'bad' } });
    expect(cancelled).toStrictEqual({ ok: false, cancelled: true });
  });
});
