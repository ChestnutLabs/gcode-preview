// @vitest-environment happy-dom
/** #613: the `plate` prop. A new source and a new plate in ONE render parse once, with the new plate. */
import { describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SuiteStubWorker, makeSuiteStubGL } from '@chestnutlabs/gcode-preview-core/testing';
import { GcodePreview } from '../index';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const settle = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  });
};

async function mount() {
  const canvas = document.createElement('canvas');
  const host = document.body.appendChild(document.createElement('div'));
  let root: Root | null = null;
  const el = (source: Uint8Array | null, plate: number | null) =>
    createElement(GcodePreview, {
      source,
      plate,
      retainSource: 'copy',
      quality: 'lines',
      createWorker: () => new SuiteStubWorker(),
      rendererOptions: {
        createRenderer: () => makeSuiteStubGL(canvas),
        scheduleFrame: (f: () => void) => f(),
        chunksPerTick: 8
      }
    });
  await act(async () => {
    root = createRoot(host);
    root.render(el(null, null));
  });
  SuiteStubWorker.plates.length = 0;
  return {
    render: async (source: Uint8Array | null, plate: number | null) => {
      await act(async () => root?.render(el(source, plate)));
      await settle();
    },
    unmount: async () => {
      await act(async () => root?.unmount());
      host.remove();
    }
  };
}

describe('react <GcodePreview plate> (#613)', () => {
  it('a new source and a new plate in one render parse once, with the new plate', async () => {
    const m = await mount();
    await m.render(new Uint8Array(1_000), 1);
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[1]');
    await m.render(new Uint8Array(1_000), 2);
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[1,2]');
    await m.unmount();
  });

  it('a plate with no source parses nothing; a null plate leaves the plate to parseOptions; plate 0 is a plate', async () => {
    const m = await mount();
    await m.render(null, 3);
    expect(SuiteStubWorker.plates).toHaveLength(0);
    const bytes = new Uint8Array(1_000);
    await m.render(bytes, null);
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[null]'); // undefined serialises as null
    await m.render(bytes, 0);
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[null,0]');
    await m.render(bytes, null); // cleared: nothing is selected, and nothing throws
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[null,0]');
    await m.unmount();
  });
});
