// @vitest-environment happy-dom
/**
 * #613 F3: the `plate` parse option follows the same rule as `selectPlate(n)` (a whole number >= 0), but ends
 * like any bad parse input does: parse-error and `{ ok: false }`, never a throw. The adapters call parse() from
 * watchers and effects, where a throw would be uncaught.
 */
import { describe, expect, it } from 'vitest';
import { createPreviewController, type PreviewEvent } from '../index';
import { SuiteStubWorker } from '../testing';

function make(parseDefaults?: { plate?: number }) {
  const c = createPreviewController({
    createWorker: () => new SuiteStubWorker(),
    ...(parseDefaults && { parseDefaults })
  });
  const events: string[] = [];
  c.onEvent((e: PreviewEvent) => {
    if (e.type === 'parse-error') events.push(`parse-error:${e.code}:${e.message}`);
    else if (e.type === 'parse-complete') events.push('parse-complete');
  });
  return { c, events };
}

describe('controller: the plate parse option', () => {
  it.each([
    [1.5, '1.5'],
    [-1, '-1'],
    [Number.NaN, 'NaN'],
    [Number.POSITIVE_INFINITY, 'Infinity'],
    ['1', '1']
  ])('plate %s ends in parse-error and { ok: false }, without throwing', async (bad, shown) => {
    SuiteStubWorker.plates.length = 0;
    const { c, events } = make();
    const out = await c.parse(new Uint8Array(1_000), { plate: bad as unknown as number });
    const message = `the plate parse option must be a whole number >= 0 (got ${shown})`;
    expect(out.ok === false && !out.cancelled && out.error.code).toBe('E_PARSE_OPTION');
    expect(out.ok === false && !out.cancelled && out.error.message).toBe(message);
    expect(out.ok === false && !out.cancelled && out.error.cause instanceof RangeError).toBe(true);
    expect(events).toEqual([`parse-error:E_PARSE_OPTION:${message}`]);
    expect(c.getState().parsing).toBe(false);
    expect(SuiteStubWorker.plates).toHaveLength(0);
    // The session is not wedged: the next parse completes.
    expect((await c.parse(new Uint8Array(1_000), { plate: 0 })).ok).toBe(true);
    c.dispose();
  });

  it('a bad plate from parseDefaults is refused the same way', async () => {
    const { c, events } = make({ plate: 2.5 });
    const out = await c.parse(new Uint8Array(1_000));
    expect(out.ok).toBe(false);
    expect(events).toEqual(['parse-error:E_PARSE_OPTION:the plate parse option must be a whole number >= 0 (got 2.5)']);
    c.dispose();
  });

  it('null and unset mean no plate asked for, and 0 and 2 are passed on', async () => {
    SuiteStubWorker.plates.length = 0;
    const { c } = make();
    expect((await c.parse(new Uint8Array(1_000), { plate: null as unknown as number })).ok).toBe(true);
    expect((await c.parse(new Uint8Array(1_000))).ok).toBe(true);
    expect((await c.parse(new Uint8Array(1_000), { plate: 0 })).ok).toBe(true);
    expect((await c.parse(new Uint8Array(1_000), { plate: 2 })).ok).toBe(true);
    expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[null,null,0,2]');
    c.dispose();
  });
});
