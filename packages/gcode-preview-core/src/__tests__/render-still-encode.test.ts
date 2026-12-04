/*
 * renderStill `encode` contract (#612b): image bytes out of the still, PNG or WebP + quality, refusing
 * (never substituting) a type the browser cannot produce. Headless: a stub canvas stands in for the
 * encoder, a stub GL for the renderer.
 */
import { describe, it, expect } from 'vitest';
import type { GLRendererLike, RenderTargetCanvas } from '@chestnutlabs/gcode-renderer-three';
import { renderStill, RenderStillError, type RenderStillOptions } from '../index.js';
import { makeTestIR } from '../testing.js';

const PNG_BYTES = [137, 80, 78, 71];
const WEBP_BYTES = [82, 73, 70, 70];

interface EncodeCall {
  type: string;
  quality: number | undefined;
}

/** `convertToBlob` canvas (OffscreenCanvas-shaped): returns `produce(type)` as the blob type. */
function makeConvertCanvas(opts: { produce?: (type: string) => string; fail?: 'null' | 'throw' } = {}): {
  canvas: RenderTargetCanvas;
  calls: EncodeCall[];
} {
  const calls: EncodeCall[] = [];
  const canvas = {
    width: 64,
    height: 48,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    convertToBlob: (o: { type: string; quality?: number }) => {
      calls.push({ type: o.type, quality: o.quality });
      if (opts.fail === 'throw') return Promise.reject(new Error('encoder boom'));
      const type = (opts.produce ?? ((t: string) => t))(o.type);
      return Promise.resolve(new Blob([new Uint8Array(o.type === 'image/webp' ? WEBP_BYTES : PNG_BYTES)], { type }));
    }
  };
  return { canvas: canvas as unknown as RenderTargetCanvas, calls };
}

/** `toBlob` canvas (DOM-canvas-shaped, no `convertToBlob`). */
function makeToBlobCanvas(opts: { produce?: (type: string) => string; fail?: 'null' } = {}): {
  canvas: RenderTargetCanvas;
  calls: EncodeCall[];
} {
  const calls: EncodeCall[] = [];
  const canvas = {
    width: 64,
    height: 48,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    toBlob: (cb: (b: Blob | null) => void, type: string, quality?: number) => {
      calls.push({ type, quality });
      if (opts.fail === 'null') {
        cb(null);
        return;
      }
      const t = (opts.produce ?? ((x: string) => x))(type);
      cb(new Blob([new Uint8Array(type === 'image/webp' ? WEBP_BYTES : PNG_BYTES)], { type: t }));
    }
  };
  return { canvas: canvas as unknown as RenderTargetCanvas, calls };
}

function gl(canvas: RenderTargetCanvas): GLRendererLike {
  return { render: () => undefined, setSize: () => undefined, dispose: () => undefined, domElement: canvas };
}

function still(canvas: RenderTargetCanvas, encode?: RenderStillOptions['encode']) {
  return renderStill(makeTestIR(), { canvas, createRenderer: gl, ...(encode === undefined ? {} : { encode }) });
}

describe('renderStill encode (#612b)', () => {
  it('has no image when encode is not given', async () => {
    const { canvas, calls } = makeConvertCanvas();
    const result = await still(canvas);
    expect('image' in result).toBe(false);
    expect(calls).toEqual([]);
  });

  it('defaults to image/png and returns the encoded bytes (convertToBlob path)', async () => {
    const { canvas, calls } = makeConvertCanvas();
    const result = await still(canvas, {});
    expect(result.image?.type).toBe('image/png');
    expect([...(result.image?.bytes ?? [])]).toEqual(PNG_BYTES);
    expect(result.image?.bytes).toBeInstanceOf(Uint8Array);
    expect(calls).toEqual([{ type: 'image/png', quality: undefined }]);
  });

  it('encodes webp with the quality (convertToBlob path)', async () => {
    const { canvas, calls } = makeConvertCanvas();
    const result = await still(canvas, { type: 'image/webp', quality: 0.8 });
    expect(result.image?.type).toBe('image/webp');
    expect([...(result.image?.bytes ?? [])]).toEqual(WEBP_BYTES);
    expect(calls).toEqual([{ type: 'image/webp', quality: 0.8 }]);
  });

  it('uses toBlob when the canvas has no convertToBlob', async () => {
    const { canvas, calls } = makeToBlobCanvas();
    const png = await still(canvas, { type: 'image/png' });
    expect([...(png.image?.bytes ?? [])]).toEqual(PNG_BYTES);
    const webp = await still(canvas, { type: 'image/webp', quality: 0.5 });
    expect(webp.image?.type).toBe('image/webp');
    expect(calls).toEqual([
      { type: 'image/png', quality: undefined },
      { type: 'image/webp', quality: 0.5 }
    ]);
  });

  it('accepts the quality bounds 0 and 1', async () => {
    for (const quality of [0, 1]) {
      const { canvas, calls } = makeConvertCanvas();
      await still(canvas, { type: 'image/webp', quality });
      expect(calls[0]?.quality).toBe(quality);
    }
  });

  it('treats quality null exactly like an absent quality', async () => {
    const a = makeConvertCanvas();
    const b = makeConvertCanvas();
    await still(a.canvas, { type: 'image/webp', quality: null });
    await still(b.canvas, { type: 'image/webp' });
    expect(a.calls).toEqual([{ type: 'image/webp', quality: undefined }]);
    expect(a.calls).toEqual(b.calls);
    // null with png is "absent" too, so it is not the quality-with-png error.
    const c = makeConvertCanvas();
    const png = await still(c.canvas, { type: 'image/png', quality: null });
    expect(png.image?.type).toBe('image/png');
  });

  it.each([
    ['NaN', Number.NaN],
    ['below 0', -0.1],
    ['above 1', 1.01],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['a string', '0.5' as unknown as number]
  ])('rejects quality %s with RangeError before any GL work', async (_name, quality) => {
    let glCreated = 0;
    const { canvas } = makeConvertCanvas();
    const p = renderStill(makeTestIR(), {
      canvas,
      createRenderer: (c) => {
        glCreated++;
        return gl(c);
      },
      encode: { type: 'image/webp', quality }
    });
    await expect(p).rejects.toBeInstanceOf(RangeError);
    await expect(p).rejects.toThrow(/encode\.quality must be a number in \[0, 1\]/);
    expect(glCreated).toBe(0);
  });

  it('rejects a quality given with png', async () => {
    const { canvas, calls } = makeConvertCanvas();
    const p = still(canvas, { type: 'image/png', quality: 0.5 });
    await expect(p).rejects.toBeInstanceOf(RangeError);
    await expect(p).rejects.toThrow('encode.quality only applies to image/webp');
    expect(calls).toEqual([]);
    // the default type is png too
    await expect(still(canvas, { quality: 0.5 })).rejects.toThrow('only applies to image/webp');
  });

  it('rejects any type other than exactly png or webp', async () => {
    for (const type of ['image/jpeg', 'png', 'IMAGE/PNG', '']) {
      const { canvas } = makeConvertCanvas();
      const p = still(canvas, { type: type as 'image/png' });
      await expect(p).rejects.toBeInstanceOf(RangeError);
      await expect(p).rejects.toThrow('encode.type must be');
    }
  });

  it('refuses with E_ENCODE_UNSUPPORTED when the browser produces another type (convertToBlob)', async () => {
    const { canvas } = makeConvertCanvas({ produce: () => 'image/png' });
    const err = (await still(canvas, { type: 'image/webp' }).catch((e: unknown) => e)) as RenderStillError;
    expect(err).toBeInstanceOf(RenderStillError);
    expect(err.code).toBe('E_ENCODE_UNSUPPORTED');
    expect(err.message).toBe('this browser cannot encode image/webp (it produced image/png)');
  });

  it('refuses with E_ENCODE_UNSUPPORTED on the toBlob path too, and on an empty blob type', async () => {
    const a = makeToBlobCanvas({ produce: () => 'image/png' });
    const errA = (await still(a.canvas, { type: 'image/webp' }).catch((e: unknown) => e)) as RenderStillError;
    expect(errA.code).toBe('E_ENCODE_UNSUPPORTED');
    const b = makeConvertCanvas({ produce: () => '' });
    const errB = (await still(b.canvas, { type: 'image/png' }).catch((e: unknown) => e)) as RenderStillError;
    expect(errB.code).toBe('E_ENCODE_UNSUPPORTED');
    expect(errB.message).toBe('this browser cannot encode image/png (it produced an unknown type)');
  });

  it('fails with E_ENCODE_FAILED on a null blob (toBlob)', async () => {
    const { canvas } = makeToBlobCanvas({ fail: 'null' });
    const err = (await still(canvas, {}).catch((e: unknown) => e)) as RenderStillError;
    expect(err).toBeInstanceOf(RenderStillError);
    expect(err.code).toBe('E_ENCODE_FAILED');
    expect(err.message).toBe('renderStill encode produced no image');
  });

  it('fails with E_ENCODE_FAILED when the encoder throws', async () => {
    const { canvas } = makeConvertCanvas({ fail: 'throw' });
    const err = (await still(canvas, {}).catch((e: unknown) => e)) as RenderStillError;
    expect(err.code).toBe('E_ENCODE_FAILED');
    expect(err.message).toBe('renderStill could not encode the still: Error: encoder boom');
  });

  it('fails with E_ENCODE_FAILED when the canvas cannot encode at all', async () => {
    const canvas = { width: 8, height: 8, addEventListener: () => undefined, removeEventListener: () => undefined };
    const err = (await still(canvas as unknown as RenderTargetCanvas, {}).catch((e: unknown) => e)) as RenderStillError;
    expect(err.code).toBe('E_ENCODE_FAILED');
    expect(err.message).toContain('neither convertToBlob nor toBlob');
  });

  it('disposes the renderer once even when the encode fails', async () => {
    let disposes = 0;
    const { canvas } = makeConvertCanvas({ fail: 'throw' });
    await renderStill(makeTestIR(), {
      canvas,
      createRenderer: (c) => ({ ...gl(c), dispose: () => void disposes++ }),
      encode: {}
    }).catch(() => undefined);
    expect(disposes).toBe(1);
  });
});

describe('renderStill encode ordering and null (#629 R2)', () => {
  it('encodes after the final render, so a camera pose is what the bytes show', async () => {
    const log: string[] = [];
    const base = makeConvertCanvas();
    const canvas = base.canvas as unknown as { convertToBlob: (o: { type: string }) => Promise<Blob> };
    const realConvert = canvas.convertToBlob.bind(canvas);
    canvas.convertToBlob = (o) => {
      log.push('encode');
      return realConvert(o);
    };
    const result = await renderStill(makeTestIR(), {
      canvas: base.canvas,
      createRenderer: (c) => ({ ...gl(c), render: () => void log.push('render') }),
      camera: { position: [50, -80, 60], target: [50, 50, 0] },
      encode: {}
    });
    expect(result.image?.type).toBe('image/png');
    expect(log.filter((l) => l === 'encode')).toEqual(['encode']);
    expect(log.lastIndexOf('render')).toBeGreaterThanOrEqual(0);
    expect(log.indexOf('encode')).toBe(log.length - 1);
    expect(log.lastIndexOf('render')).toBe(log.length - 2);
  });

  it('encode: null is absent: no image, no throw, no encoder call', async () => {
    const { canvas, calls } = makeConvertCanvas();
    const result = await renderStill(makeTestIR(), {
      canvas,
      createRenderer: gl,
      encode: null
    });
    expect('image' in result).toBe(false);
    expect(calls).toEqual([]);
  });
});
