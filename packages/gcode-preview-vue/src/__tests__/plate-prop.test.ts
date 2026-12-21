// @vitest-environment happy-dom
/** #613: the `plate` prop. A new source and a new plate in ONE update parse once, with the new plate. */
import { describe, expect, it } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref } from 'vue';
import { SuiteStubWorker, makeSuiteStubGL } from '@chestnutlabs/gcode-preview-core/testing';
import { GcodePreview } from '../index';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  await nextTick();
};

function mount(retainSource?: 'copy') {
  const canvas = document.createElement('canvas');
  const source = ref<Uint8Array | null>(null);
  const plate = ref<number | null>(null);
  const container = document.body.appendChild(document.createElement('div'));
  const app = createApp(
    defineComponent({
      setup: () => () =>
        h(GcodePreview, {
          source: source.value,
          plate: plate.value,
          retainSource,
          quality: 'lines',
          createWorker: () => new SuiteStubWorker(),
          rendererOptions: {
            createRenderer: () => makeSuiteStubGL(canvas),
            scheduleFrame: (f: () => void) => f(),
            chunksPerTick: 8
          }
        })
    })
  );
  const errors: unknown[] = [];
  app.config.errorHandler = (e) => errors.push(e);
  app.mount(container);
  SuiteStubWorker.plates.length = 0;
  return {
    source,
    plate,
    errors,
    unmount: () => {
      app.unmount();
      container.remove();
    }
  };
}

describe('vue <GcodePreview plate> (#613)', () => {
  it('a new source and a new plate in one update parse once, with the new plate', async () => {
    const m = mount('copy');
    m.plate.value = 1;
    m.source.value = new Uint8Array(1_000);
    await settle();
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[1]');
    m.source.value = new Uint8Array(1_000);
    m.plate.value = 2;
    await settle();
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[1,2]');
    m.unmount();
  });

  it('a null or unset plate leaves the plate to parseOptions, and a plate with no source parses nothing', async () => {
    const m = mount('copy');
    m.plate.value = 3;
    await settle();
    expect(SuiteStubWorker.plates).toHaveLength(0);
    m.plate.value = null;
    m.source.value = new Uint8Array(1_000);
    await settle();
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[null]'); // undefined serialises as null
    m.plate.value = 0; // a real plate, index 0, is not "unset"
    await settle();
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[null,0]');
    m.plate.value = null; // cleared: nothing is selected, and nothing throws
    await settle();
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[null,0]');
    expect(m.errors).toEqual([]);
    m.unmount();
  });
});
