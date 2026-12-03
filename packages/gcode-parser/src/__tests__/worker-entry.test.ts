// @vitest-environment node
/**
 * The batteries Web Worker entry (`worker.ts`) wired to `self` (#612a): it must use the shared
 * composition — containers and dialects live — not a bare handler.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROTOCOL_VERSION, type WorkerResponse } from '../protocol';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../test-data/fixtures');

describe('worker.ts entry', () => {
  it('answers a .gcode.3mf parse with plates, machine and dialect metadata', async () => {
    const posted: WorkerResponse[] = [];
    const self = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage: (msg: WorkerResponse) => posted.push(msg)
    };
    (globalThis as { self?: unknown }).self = self;
    try {
      await import('../worker');
      expect(self.onmessage).toBeTypeOf('function');
      const input = new Uint8Array(fs.readFileSync(path.join(root, 'containers/mini-project.gcode.3mf')));
      self.onmessage!({ data: { v: PROTOCOL_VERSION, type: 'parse', id: 4, input, opts: { partialPreview: false } } });
      const done = await new Promise<WorkerResponse>((resolve, reject) => {
        const t = setInterval(() => {
          const last = posted.at(-1);
          if (last !== undefined && last.type !== 'progress') {
            clearInterval(t);
            if (last.type === 'done') resolve(last);
            else reject(new Error(JSON.stringify(last)));
          }
        }, 5);
      });
      if (done.type !== 'done') throw new Error('unreachable');
      expect(done.id).toBe(4);
      expect(done.metadata?.plates?.list.length).toBe(2);
      expect(done.metadata?.machine?.confidence).toBe('known');
      const bg = new Uint8Array(fs.readFileSync(path.join(root, 'bgcode/prim-cube.bgcode')));
      posted.length = 0;
      self.onmessage!({
        data: { v: PROTOCOL_VERSION, type: 'parse', id: 5, input: bg, opts: { partialPreview: false } }
      });
      await new Promise<void>((resolve) => {
        const t = setInterval(() => {
          if (posted.some((m) => m.type === 'done' || m.type === 'error')) {
            clearInterval(t);
            resolve();
          }
        }, 5);
      });
      const bgDone = posted.find((m) => m.type === 'done');
      expect(bgDone?.type === 'done' && bgDone.ir.header.complete).toBe(true);
      expect(bgDone?.type === 'done' && (bgDone.metadata?.thumbnails?.length ?? 0) > 0).toBe(true);
    } finally {
      delete (globalThis as { self?: unknown }).self;
    }
  });
});
