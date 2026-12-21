/** The portable model suite's own guards: a harness that lacks a required member FAILS the case; it never skips. */
import { describe, expect, it } from 'vitest';
import { runModelBehavioralSuite, type ModelAdapterInstance } from '../model-testing';

/** Collect the suite's cases without running them, so one can be driven against a stand-in harness. */
function collectCases(create: () => ModelAdapterInstance): Map<string, () => Promise<void> | void> {
  const cases = new Map<string, () => Promise<void> | void>();
  runModelBehavioralSuite(
    'stand-in',
    {
      describe: (_n, fn) => fn(),
      it: (n, fn) => void cases.set(n, fn),
      expect: expect as never
    },
    { create }
  );
  return cases;
}

const AUTOFRAME = 'autoFrameOnResize: false keeps the camera through a resize; true, null and unset re-frame';

describe('runModelBehavioralSuite — autoFrameOnResize guard', () => {
  it('a harness without resize fails the case with a named error (it is not skipped)', async () => {
    let disposed = 0;
    const bare = {
      dispose: () => void disposed++,
      settle: async () => undefined
    } as unknown as ModelAdapterInstance;
    const cases = collectCases(() => bare);
    const run = cases.get(AUTOFRAME);
    expect(run).toBeDefined();
    await expect(Promise.resolve().then(run)).rejects.toThrow('harness must implement resize (autoFrameOnResize)');
    expect(disposed).toBe(1); // the instance it created is still disposed
  });
});
