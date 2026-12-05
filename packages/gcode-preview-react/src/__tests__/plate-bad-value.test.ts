// @vitest-environment happy-dom
/** #613 F3: a bad `plate` prop riding a source surfaces through onParseError; nothing throws in the effect. */
import { describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { SuiteStubWorker, makeSuiteStubGL } from '@chestnutlabs/gcode-preview-core/testing';
import { GcodePreview } from '../index';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('react <GcodePreview plate> with a bad value (#613 F3)', () => {
  it('plate 1.5 with a source calls onParseError, throws nothing, and the next plate-less source parses', async () => {
    const canvas = document.createElement('canvas');
    const host = document.body.appendChild(document.createElement('div'));
    const parseErrors: { code: string; message: string }[] = [];
    const ready: unknown[] = [];
    const el = (source: Uint8Array | null, plate: number | null) =>
      createElement(GcodePreview, {
        source,
        plate,
        quality: 'lines',
        createWorker: () => new SuiteStubWorker(),
        rendererOptions: {
          createRenderer: () => makeSuiteStubGL(canvas),
          scheduleFrame: (f: () => void) => f(),
          chunksPerTick: 8
        },
        onParseError: (e) => parseErrors.push(e),
        onReady: (r) => ready.push(r)
      });
    const settle = () =>
      act(async () => {
        for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
      });
    const root = createRoot(host);
    await act(async () => root.render(el(null, 1.5)));
    SuiteStubWorker.plates.length = 0;
    // A throw from the effect would reject this act (or unmount the tree).
    await act(async () => root.render(el(new Uint8Array(1_000), 1.5)));
    await settle();
    expect(parseErrors.map((e) => `${e.code}:${e.message}`)).toEqual([
      'E_PARSE_OPTION:the plate parse option must be a whole number >= 0 (got 1.5)'
    ]);
    expect(SuiteStubWorker.plates).toHaveLength(0);
    expect(ready).toHaveLength(0);
    await act(async () => root.render(el(new Uint8Array(1_000), null)));
    await settle();
    expect(ready).toHaveLength(1);
    await act(async () => root.unmount());
    host.remove();
  });
});
