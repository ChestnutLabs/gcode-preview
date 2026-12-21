/**
 * #520: the renderer-unsupported conformance cases need the harness's optional `onRendererUnsupported`.
 * A harness that never wires it must fail with an explicit message, not pass vacuously or with a bare diff.
 */
import { describe, expect, it } from 'vitest';
import { runComponentConformanceSuite, type ComponentHarness, type MountedComponent } from '../testing';

type Case = () => Promise<void> | void;

/** Run the suite against `harness` with a recording `it`, and return each case's body by title. */
function collect(harness: ComponentHarness): Map<string, Case> {
  const cases = new Map<string, Case>();
  const api = {
    describe: (_name: string, fn: () => void) => fn(),
    it: (name: string, fn: Case) => {
      cases.set(name, fn);
    },
    expect
  };
  runComponentConformanceSuite('guard', api as Parameters<typeof runComponentConformanceSuite>[1], harness);
  return cases;
}

/** Mounts fine, but never calls back: a harness written before #520. */
const unwired: ComponentHarness = {
  mount: () => ({
    emitBuild: () => undefined,
    parse: async () => undefined,
    setCameraMode: () => undefined,
    settle: async () => undefined,
    unmount: () => undefined
  })
};

describe('component conformance: an unwired renderer-unsupported harness (#520)', () => {
  const cases = [...collect(unwired)].filter(([title]) => title.includes('(#520)'));

  it('there are two #520 cases', () => {
    expect(cases.length).toBe(2);
  });

  for (const [title, run] of cases) {
    it(`fails with the explicit message: ${title}`, async () => {
      await expect(Promise.resolve().then(run)).rejects.toThrow(
        'harness must implement onRendererUnsupported (#520): no renderer-unsupported reached it from a 2D mount'
      );
    });
  }
});

describe('component conformance: a harness without the Part C seams', () => {
  const partC = (h: ComponentHarness) => [...collect(h)].filter(([title]) => title.includes('(Part C)'));

  it('there are four Part C cases', () => {
    expect(partC(unwired).length).toBe(4);
  });

  for (const [title, run] of partC(unwired)) {
    const message = title.startsWith('a ready-time')
      ? 'harness must implement setSource and firstChunkDrawCount and controls (Part C)'
      : 'harness must implement setSource and firstChunkDrawCount (Part C)';
    it(`fails with the explicit message: ${title}`, async () => {
      await expect(Promise.resolve().then(run)).rejects.toThrow(message);
    });
  }

  it('the ready-time case also names controls alone when only it is missing', async () => {
    const noControls: ComponentHarness = {
      mount: () => ({
        ...(unwired.mount({} as never) as MountedComponent),
        setSource: () => undefined,
        firstChunkDrawCount: () => 0
      })
    };
    const [, run] = partC(noControls).find(([title]) => title.startsWith('a ready-time'))!;
    await expect(Promise.resolve().then(run)).rejects.toThrow('harness must implement controls (Part C)');
  });
});

describe('component conformance: the #589 cases need the onError / onParseError / createGL seams', () => {
  const cases = [...collect(unwired)].filter(([title]) => title.includes('(#589)'));

  it('there are two #589 cases', () => {
    expect(cases.length).toBe(2);
  });

  for (const [title, run] of cases) {
    const message = title.startsWith('a renderer')
      ? 'harness must implement createGL and onError (#589): no E_RENDERER_LOAD reached onError'
      : 'harness must implement onParseError (#589): no parse error reached it';
    it(`fails with the explicit message: ${title}`, async () => {
      await expect(Promise.resolve().then(run)).rejects.toThrow(message);
    });
  }
});

describe('component conformance: the re-parse case needs setSource and setParseOptions', () => {
  const reparse = (h: ComponentHarness) => [...collect(h)].filter(([title]) => title.includes('(re-parse)'));

  it('there is one re-parse case', () => {
    expect(reparse(unwired).length).toBe(1);
  });

  const variants: Array<[string, Partial<MountedComponent>]> = [
    ['neither', {}],
    ['setSource only', { setSource: () => undefined }],
    ['setParseOptions only', { setParseOptions: () => undefined }]
  ];
  for (const [label, extra] of variants) {
    it(`fails with the explicit message (${label})`, async () => {
      const h: ComponentHarness = {
        mount: () => ({ ...(unwired.mount({} as never) as MountedComponent), ...extra })
      };
      const [, run] = reparse(h)[0]!;
      await expect(Promise.resolve().then(run)).rejects.toThrow(
        'harness must implement setSource and setParseOptions (re-parse)'
      );
    });
  }
});

describe('component conformance: the #611 case needs the onDisclosures seam', () => {
  const cases = [...collect(unwired)].filter(([title]) => title.includes('(#611)'));

  it('there is one #611 case', () => {
    expect(cases.length).toBe(1);
  });

  for (const [title, run] of cases) {
    it(`fails with the explicit message: ${title}`, async () => {
      await expect(Promise.resolve().then(run)).rejects.toThrow(
        'harness must implement onDisclosures (#611): no disclosure records reached it'
      );
    });
  }

  it('also fails explicitly when builds reach the harness but records do not', async () => {
    // Wires build-complete (so the log is not empty) but drops onDisclosures, like an adapter that forgot it.
    const buildsOnly: ComponentHarness = {
      mount: (cb) => {
        const base = unwired.mount(cb) as MountedComponent;
        return { ...base, emitBuild: (_d: number, segments: number) => cb.onBuildComplete(segments) };
      }
    };
    const [, run] = [...collect(buildsOnly)].find(([title]) => title.includes('(#611)'))!;
    await expect(Promise.resolve().then(run)).rejects.toThrow(
      'harness must implement onDisclosures (#611): no disclosure records reached it'
    );
  });
});

describe('component conformance: the #614 cases need the render-stats and mapped-progress seams', () => {
  const cases = (h: ComponentHarness) => [...collect(h)].filter(([title]) => title.includes('(#614)'));

  it('there are three #614 cases', () => {
    expect(cases(unwired).length).toBe(3);
  });

  it.each([
    ['the render stats', 'harness must implement controls (#614)'],
    ['a mapped position', 'harness must implement observeProgress and tickProgress (#614)'],
    ['progressStaleAfterMs', 'harness must implement observeProgress and tickProgress (#614)']
  ])('an unwired harness fails with the explicit message: %s', async (prefix, message) => {
    const [, run] = cases(unwired).find(([title]) => title.startsWith(prefix))!;
    await expect(Promise.resolve().then(run)).rejects.toThrow(message);
  });

  it('a harness with controls but no onRenderStats fails explicitly', async () => {
    const noCallback: ComponentHarness = {
      mount: () => ({ ...(unwired.mount({} as never) as MountedComponent), controls: () => ({}) as never })
    };
    const [, run] = cases(noCallback).find(([title]) => title.startsWith('the render stats'))!;
    await expect(Promise.resolve().then(run)).rejects.toThrow(
      'harness must implement onRenderStats (#614): no render stats reached it'
    );
  });

  it('a harness with the seams but no onMappedProgress fails explicitly', async () => {
    const noCallback: ComponentHarness = {
      mount: () => ({
        ...(unwired.mount({} as never) as MountedComponent),
        observeProgress: () => null,
        tickProgress: () => null
      })
    };
    const [, run] = cases(noCallback).find(([title]) => title.startsWith('a mapped position'))!;
    await expect(Promise.resolve().then(run)).rejects.toThrow(
      'harness must implement onMappedProgress (#614): none reached it'
    );
  });
});
