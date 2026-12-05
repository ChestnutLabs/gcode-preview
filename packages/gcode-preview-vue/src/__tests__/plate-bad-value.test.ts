// @vitest-environment happy-dom
/** #613 F3: a bad `plate` prop riding a source surfaces as a parse-error event; nothing throws in the watcher. */
import { describe, expect, it } from 'vitest';
import { createApp, defineComponent, h, nextTick, ref } from 'vue';
import { SuiteStubWorker, makeSuiteStubGL } from '@chestnutlabs/gcode-preview-core/testing';
import { GcodePreview } from '../index';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  await nextTick();
};

describe('vue <GcodePreview plate> with a bad value (#613 F3)', () => {
  it('plate 1.5 with a source emits parse-error, throws nothing, and the next plate-less source parses', async () => {
    const canvas = document.createElement('canvas');
    const source = ref<Uint8Array | null>(null);
    const plate = ref<number | null>(1.5);
    const container = document.body.appendChild(document.createElement('div'));
    const parseErrors: { code: string; message: string }[] = [];
    const ready: unknown[] = [];
    const app = createApp(
      defineComponent({
        setup: () => () =>
          h(GcodePreview, {
            source: source.value,
            plate: plate.value,
            quality: 'lines',
            createWorker: () => new SuiteStubWorker(),
            rendererOptions: {
              createRenderer: () => makeSuiteStubGL(canvas),
              scheduleFrame: (f: () => void) => f(),
              chunksPerTick: 8
            },
            onParseError: (e: { code: string; message: string }) => parseErrors.push(e),
            onReady: (r: unknown) => ready.push(r)
          })
      })
    );
    const errors: unknown[] = [];
    app.config.errorHandler = (e) => errors.push(e);
    app.mount(container);
    SuiteStubWorker.plates.length = 0;
    source.value = new Uint8Array(1_000);
    await settle();
    expect(errors).toEqual([]);
    expect(parseErrors.map((e) => `${e.code}:${e.message}`)).toEqual([
      'E_PARSE_OPTION:the plate parse option must be a whole number >= 0 (got 1.5)'
    ]);
    expect(SuiteStubWorker.plates).toHaveLength(0);
    expect(ready).toHaveLength(0);
    plate.value = null;
    source.value = new Uint8Array(1_000);
    await settle();
    expect(ready).toHaveLength(1);
    expect(errors).toEqual([]);
    app.unmount();
    container.remove();
  });
});
