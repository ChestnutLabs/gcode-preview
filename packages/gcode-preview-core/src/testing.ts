/**
 * Framework-portable behavioral suite (DD-007 §4.6, phase 5): the SAME parse → state →
 * controls → progress → dispose contract, runnable through every adapter — the parity
 * lock that keeps Vue/React/Svelte from drifting into different feature sets.
 *
 * Adapters run it by implementing {@link AdapterHarness} over their public surface and
 * calling {@link runBehavioralSuite} with their test framework's describe/it/expect
 * (vitest-compatible shapes). Exported via `@chestnutlabs/gcode-preview-core/testing`.
 */
import {
  MoveKind,
  ToolpathIRBuilder,
  type DisclosureRecord,
  type MachineGeometry,
  type MappedProgress,
  type ProgressObservation,
  type ToolpathIR
} from '@chestnutlabs/toolpath-core';
import type { ColorMode, GLRendererLike, RenderTargetCanvas } from '@chestnutlabs/gcode-renderer-three';
import type { WireParseOptions } from '@chestnutlabs/gcode-parser';
import type {
  GcodePreviewControls,
  GcodePreviewState,
  ParseOutcome,
  PreviewControllerOptions,
  PreviewEvent
} from './controller.js';

/** 2 layers × 6 extrude segments; srcByte = i*10; source byteLength 1000. */
export function makeTestIR(): ToolpathIR {
  const b = new ToolpathIRBuilder({
    parserVersion: 'behavioral-suite',
    units: 'mm',
    unitsSource: 'known',
    source: { byteLength: 1_000 }
  });
  let src = 0;
  for (let l = 0; l < 2; l++) {
    for (let s = 0; s < 6; s++) {
      b.addSegment({
        x0: 100 + s,
        y0: 100,
        z0: 0.2 * (l + 1),
        x1: 101 + s,
        y1: 100,
        z1: 0.2 * (l + 1),
        e: 1,
        kind: MoveKind.Extrude,
        layer: l,
        srcByte: src++ * 10
      });
    }
  }
  return b.finalize();
}

/**
 * {@link makeTestIR}'s 12 extrusion segments plus one wipe move on layer 1 (srcByte 120; source byteLength 1000).
 * The 3D renderer chunks per move kind, so this IR builds as two chunks (extrude + wipe) where {@link makeTestIR}
 * builds as one: a build paced at one chunk per frame takes two frames.
 */
export function makeTwoKindTestIR(): ToolpathIR {
  const b = new ToolpathIRBuilder({
    parserVersion: 'behavioral-suite',
    units: 'mm',
    unitsSource: 'known',
    source: { byteLength: 1_000 }
  });
  let src = 0;
  for (let l = 0; l < 2; l++) {
    for (let s = 0; s < 6; s++) {
      b.addSegment({
        x0: 100 + s,
        y0: 100,
        z0: 0.2 * (l + 1),
        x1: 101 + s,
        y1: 100,
        z1: 0.2 * (l + 1),
        e: 1,
        kind: MoveKind.Extrude,
        layer: l,
        srcByte: src++ * 10
      });
    }
  }
  b.addSegment({
    x0: 106,
    y0: 100,
    z0: 0.4,
    x1: 106,
    y1: 102,
    z1: 0.4,
    e: 0,
    kind: MoveKind.Wipe,
    layer: 1,
    srcByte: src * 10
  });
  return b.finalize();
}

/**
 * A CNC-shaped IR for the 2D Cut case (#588): one layer of one travel and four Cut moves, one of them a
 * cut arc (`Cut | ArcSegment`, kind 160). Source byteLength 1000.
 */
function makeCutTestIR(): ToolpathIR {
  const b = new ToolpathIRBuilder({
    parserVersion: 'behavioral-suite',
    units: 'mm',
    unitsSource: 'known',
    source: { byteLength: 1_000 }
  });
  const kinds = [MoveKind.Travel, MoveKind.Cut, MoveKind.Cut | MoveKind.ArcSegment, MoveKind.Cut, MoveKind.Cut];
  kinds.forEach((kind, s) => {
    b.addSegment({ x0: 100 + s, y0: 100, z0: -1, x1: 101 + s, y1: 101, z1: -1, e: 0, kind, layer: 0, srcByte: s * 10 });
  });
  return b.finalize();
}

/**
 * {@link makeTestIR}'s 12 extrusion segments plus one travel, with non-finite coordinates (#518), for
 * the renderers' skip-and-disclose path. Three segments have a non-finite x/y (layer 0 extrusion 1 with
 * `x1: Infinity`, the travel with `y0: NaN`, layer 1 extrusion 2 with `x0: -Infinity`), so both renderers
 * skip them. A fourth (layer 1 extrusion 4) has only `z1: Infinity`: the flat 2D view still draws it,
 * the 3D renderer skips it. So 2D draws 10 of 13 and skips 3; 3D builds 9 and skips 4.
 */
export function makeNonFiniteTestIR(): ToolpathIR {
  const b = new ToolpathIRBuilder({
    parserVersion: 'behavioral-suite',
    units: 'mm',
    unitsSource: 'known',
    source: { byteLength: 1_000 }
  });
  let src = 0;
  for (let l = 0; l < 2; l++) {
    const z = 0.2 * (l + 1);
    for (let s = 0; s < 6; s++) {
      b.addSegment({
        x0: l === 1 && s === 2 ? -Infinity : 100 + s,
        y0: 100,
        z0: z,
        x1: l === 0 && s === 1 ? Infinity : 101 + s,
        y1: 100,
        z1: l === 1 && s === 4 ? Infinity : z,
        e: 1,
        kind: MoveKind.Extrude,
        layer: l,
        srcByte: src++ * 10
      });
    }
    if (l === 0) {
      b.addSegment({
        x0: 106,
        y0: Number.NaN,
        z0: z,
        x1: 100,
        y1: 110,
        z1: z,
        e: 0,
        kind: MoveKind.Travel,
        layer: 0,
        srcByte: src++ * 10
      });
    }
  }
  return b.finalize();
}

export const TEST_MACHINE: MachineGeometry = {
  bed: { kind: 'rect', min: { x: 0, y: 0 }, max: { x: 256, y: 256 } },
  heightMm: 256,
  origin: { x: 0, y: 0 },
  confidence: 'known',
  source: { adapterId: 'behavioral-suite', evidence: 'stub' }
};

/** Protocol-v1-shaped stub worker: parse → done, cancel → cancelled. Counts lifecycles. */
export class SuiteStubWorker {
  static created = 0;
  static terminated = 0;
  /** The `plate` option of each parse any SuiteStubWorker was sent, in order (`undefined` when none was set). */
  static plates: (number | undefined)[] = [];
  /** The `input` of each parse any SuiteStubWorker was sent, in order, as the session posted it (a Blob stays a Blob). */
  static inputs: unknown[] = [];
  /**
   * Hold mode: a parse stays open until {@link SuiteStubWorker.finishHeld}; a cancel is still acknowledged. Lets a case
   * switch the source or plate while a parse runs. Reset it with `holdParses = false` (and `finishHeld()`) after.
   */
  static holdParses = false;
  private static held: Array<{ worker: SuiteStubWorker; id: number }> = [];
  /** Parses open right now in hold mode: more than one means the controller let two run at once. */
  static heldCount(): number {
    return SuiteStubWorker.held.length;
  }
  /** With {@link holdParses}: a cancel is acknowledged only by the next {@link finishHeld}, so later calls pile up behind it. */
  static holdCancels = false;
  private static heldCancels: Array<{ worker: SuiteStubWorker; id: number }> = [];
  /** Acknowledge every held cancel, then complete every held parse with `done`. */
  static finishHeld(): void {
    const cancels = SuiteStubWorker.heldCancels;
    SuiteStubWorker.heldCancels = [];
    for (const { worker, id } of cancels) worker.ackCancel(id);
    const open = SuiteStubWorker.held;
    SuiteStubWorker.held = [];
    for (const { worker, id } of open) worker.done(id);
  }
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;
  /** `ir` overrides the IR every parse returns (default {@link makeTestIR}). */
  constructor(
    private readonly machine?: MachineGeometry,
    private readonly ir?: () => ToolpathIR
  ) {
    SuiteStubWorker.created++;
  }
  private ackCancel(id: number): void {
    SuiteStubWorker.held = SuiteStubWorker.held.filter((h) => !(h.worker === this && h.id === id));
    queueMicrotask(() => this.onmessage?.({ data: { v: 1, type: 'cancelled', id } }));
  }
  private done(id: number): void {
    this.onmessage?.({
      data: {
        v: 1,
        type: 'done',
        id,
        ir: this.ir === undefined ? makeTestIR() : this.ir(),
        stats: { bytes: 1_000, wallMs: 1 },
        metadata: this.machine === undefined ? undefined : { machine: this.machine }
      }
    });
  }
  postMessage(msg: { type: string; id: number; input?: unknown; opts?: { plate?: number } }): void {
    if (msg.type === 'parse' && SuiteStubWorker.holdParses) {
      SuiteStubWorker.plates.push(msg.opts?.plate);
      SuiteStubWorker.inputs.push(msg.input);
      SuiteStubWorker.held.push({ worker: this, id: msg.id });
      return;
    }
    if (msg.type === 'cancel' && SuiteStubWorker.held.some((h) => h.worker === this && h.id === msg.id)) {
      if (SuiteStubWorker.holdCancels) SuiteStubWorker.heldCancels.push({ worker: this, id: msg.id });
      else this.ackCancel(msg.id);
      return;
    }
    if (msg.type === 'parse') {
      SuiteStubWorker.plates.push(msg.opts?.plate);
      SuiteStubWorker.inputs.push(msg.input);
      queueMicrotask(() => {
        this.onmessage?.({
          data: {
            v: 1,
            type: 'done',
            id: msg.id,
            ir: this.ir === undefined ? makeTestIR() : this.ir(),
            stats: { bytes: 1_000, wallMs: 1 },
            metadata: this.machine === undefined ? undefined : { machine: this.machine }
          }
        });
      });
    } else if (msg.type === 'cancel') {
      queueMicrotask(() => this.onmessage?.({ data: { v: 1, type: 'cancelled', id: msg.id } }));
    }
  }
  terminate(): void {
    SuiteStubWorker.terminated++;
  }
}

/**
 * The suite's stub GL. Its `render` reads `camera.parent` first, as three's `WebGLRenderer.render` does, so a
 * frame drawn before the stage has a camera throws here as it does in a browser (the pixelRatio start-up bug).
 */
export function makeSuiteStubGL(canvas: HTMLCanvasElement): GLRendererLike {
  return {
    render: (_scene, camera) => void (camera as { parent: unknown }).parent,
    setSize: () => undefined,
    dispose: () => undefined,
    domElement: canvas
  };
}

/** A recording Canvas 2D context for the 2D cases; see {@link installSuite2DProbe}. */
export interface Suite2DProbe {
  /** `stroke()` calls since the last `clearRect()`: one per segment the last 2D frame drew. */
  strokes(): number;
  /** True once any canvas asked for a `'2d'` context, i.e. a 2D renderer is bound. */
  used(): boolean;
  /** Put the original `HTMLCanvasElement.prototype.getContext` back. */
  restore(): void;
}

/**
 * Route every canvas's `getContext('2d')` to one recording context until `restore()`. DOM shims such as
 * happy-dom have no Canvas 2D, and the 2D renderer draws nothing without one, so the 2D cases count strokes
 * here. It patches the prototype because some adapters (the custom element) create their canvas themselves.
 */
export function installSuite2DProbe(): Suite2DProbe {
  const proto = HTMLCanvasElement.prototype;
  const original = proto.getContext;
  let strokes = 0;
  let used = false;
  const ctx = {
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    stroke: () => {
      strokes++;
    },
    clearRect: () => {
      strokes = 0;
    }
  };
  proto.getContext = function (this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
    if (id !== '2d') return (original as (...a: unknown[]) => unknown).call(this, id, ...rest);
    used = true;
    return ctx;
  } as unknown as typeof proto.getContext;
  return {
    strokes: () => strokes,
    used: () => used,
    restore: () => {
      proto.getContext = original;
    }
  };
}

/**
 * Exhaustive by construction, like {@link REQUIRED_STATE_KEYS}: adding a `GcodePreviewControls`
 * method without listing it here fails the type check.
 */
const CONTROL_KEYS: Record<keyof GcodePreviewControls, true> = {
  selectPlate: true,
  setLayerRange: true,
  setScrubPosition: true,
  setScrubTime: true,
  setKindVisible: true,
  setFeatureRoleVisible: true,
  setShowRetractions: true,
  setColorMode: true,
  isColorModeAvailable: true,
  setQuality: true,
  setQualityMode: true,
  setProgressivePreview: true,
  setCameraMode: true,
  setCameraFov: true,
  setPixelRatio: true,
  setView: true,
  getCameraState: true,
  setCameraState: true,
  setTheme: true,
  setBuildVolume: true,
  setBuildVolumeCage: true,
  setFrameContent: true,
  setInteractionQuality: true,
  frame: true,
  capture: true,
  getRenderStats: true,
  pickSegment: true
};

/** Every `GcodePreviewControls` method must be callable through the adapter (parity guard). */
export const REQUIRED_CONTROLS: (keyof GcodePreviewControls)[] = Object.keys(
  CONTROL_KEYS
) as (keyof GcodePreviewControls)[];

/**
 * Exhaustive by construction: a `Record` over every `GcodePreviewState` key, so adding a state field
 * without listing it here fails the type check (and a stale key fails the excess-property check).
 */
const STATE_KEYS: Record<keyof GcodePreviewState, true> = {
  parsing: true,
  parseProgress: true,
  summary: true,
  metadata: true,
  plates: true,
  activeQuality: true,
  presentation: true,
  layerCount: true,
  segmentCount: true,
  disclosure: true,
  disclosures: true,
  totalTimeMs: true,
  timeEstimateSource: true,
  availableColorModes: true,
  hasRetractions: true,
  hasColorChanges: true,
  error: true
};

/** Every `GcodePreviewState` field must surface through the adapter (parity guard). */
export const REQUIRED_STATE_KEYS: (keyof GcodePreviewState)[] = Object.keys(STATE_KEYS) as (keyof GcodePreviewState)[];

/** What every adapter must expose to the suite — its PUBLIC surface, uniformly shaped. */
export interface AdapterHarness {
  /**
   * Construct one preview bound to a fresh canvas, wired to a SuiteStubWorker + stub GL. `renderer: '2d'`
   * selects the 2D renderer (the adapter's own renderer-mode option); omitted means the 3D default.
   * `createWorker`, when given, replaces the SuiteStubWorker factory (passed through the adapter's own
   * `createWorker` option), e.g. a factory that throws. `createGL`, when given, replaces {@link makeSuiteStubGL} as
   * the 3D renderer's GL factory (the adapter's `createRenderer` renderer option), e.g. one that throws.
   */
  create(opts?: {
    machine?: MachineGeometry;
    consumerVolume?: boolean;
    renderer?: '2d';
    createWorker?: () => SuiteStubWorker;
    createGL?: (canvas: RenderTargetCanvas) => GLRendererLike;
  }): Promise<AdapterInstance> | AdapterInstance;
}

export interface AdapterInstance {
  parse(bytes: Uint8Array): Promise<unknown>;
  getState(): GcodePreviewState;
  controls: GcodePreviewControls;
  observeProgress(obs: ProgressObservation): MappedProgress | null;
  clearProgress(): void;
  onEvent(cb: (e: PreviewEvent) => void): () => void;
  /** Chunk draw-range probe (renderer-level effect check). */
  firstChunkDrawCount(): number;
  dispose(): Promise<void> | void;
  /** Let microtask round-trips + framework effects settle. */
  settle(): Promise<void>;
}

/** The subset of matchers the parity suite uses — structurally satisfied by any vitest/jest `expect`. */
interface Matchers {
  toBe(v: unknown): void;
  toBeNull(): void;
  toMatchObject(v: object): void;
  toStrictEqual(v: unknown): void;
  toBeGreaterThan(v: number): void;
  toBeLessThan(v: number): void;
  toBeCloseTo(v: number, numDigits?: number): void;
}

interface TestApi {
  describe: (name: string, fn: () => void) => void;
  it: (name: string, fn: () => Promise<void> | void) => void;
  expect: (actual: unknown) => Matchers & { not: Matchers };
}

/**
 * Check the parse event contract on one instance's event log: every `parse-started` is followed by exactly
 * one terminal event (`parse-complete` / `parse-error` / `parse-cancelled`) before the next `parse-started`,
 * and no terminal comes without one. Returns '' when it holds, else what went wrong (with the sequence).
 */
export function parseLifecycleViolation(types: readonly string[]): string {
  const seq = types.filter((t) => t === 'parse-started' || TERMINAL_PARSE_EVENTS.includes(t));
  let open = false;
  for (const t of seq) {
    if (t === 'parse-started') {
      if (open) return `parse-started before the previous parse ended: ${seq.join(',')}`;
      open = true;
    } else {
      if (!open) return `${t} without a parse-started: ${seq.join(',')}`;
      open = false;
    }
  }
  return open ? `a parse-started never ended: ${seq.join(',')}` : '';
}

const TERMINAL_PARSE_EVENTS: readonly string[] = ['parse-complete', 'parse-error', 'parse-cancelled'];

/**
 * Wrap a harness so every instance records its events from creation, and its dispose first checks the parse
 * event contract ({@link parseLifecycleViolation}) and that `state.parsing` is false. {@link runBehavioralSuite}
 * applies it to every case; an adapter's own suites can wrap their harness the same way.
 */
export function withParseLifecycleGuard(harness: AdapterHarness): AdapterHarness {
  return {
    async create(opts) {
      const a = await harness.create(opts);
      const types: string[] = [];
      a.onEvent((e) => types.push(e.type));
      return {
        parse: (bytes) => a.parse(bytes),
        getState: () => a.getState(),
        // A getter, so an adapter that re-reads its latest handle (React) keeps doing so.
        get controls() {
          return a.controls;
        },
        observeProgress: (obs) => a.observeProgress(obs),
        clearProgress: () => a.clearProgress(),
        onEvent: (cb) => a.onEvent(cb),
        firstChunkDrawCount: () => a.firstChunkDrawCount(),
        settle: () => a.settle(),
        async dispose() {
          // Read before disposing: an adapter may reset its state on dispose.
          const violation = parseLifecycleViolation(types);
          const parsing = a.getState().parsing;
          await a.dispose();
          if (violation !== '') throw new Error(`parse lifecycle: ${violation}`);
          if (parsing) throw new Error(`parse lifecycle: state.parsing still true after ${types.join(',')}`);
        }
      };
    }
  };
}

/** The parity contract every adapter must pass (DD-007 §4.6 amendment). */
export function runBehavioralSuite(name: string, api: TestApi, rawHarness: AdapterHarness): void {
  const { describe, it, expect } = api;
  const harness = withParseLifecycleGuard(rawHarness);
  describe(`behavioral suite — ${name}`, () => {
    it('parses and reports the standard state summary', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(a.getState().summary).toMatchObject({ segments: 12, layers: 2, complete: true });
      expect(a.getState().segmentCount).toBe(12);
      await a.dispose();
    });

    it('controls reach the renderer: scrub cuts and restores draw ranges', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(a.firstChunkDrawCount()).toBe(24);
      a.controls.setScrubPosition(5);
      await a.settle();
      expect(a.firstChunkDrawCount()).toBe(12);
      a.controls.setScrubPosition(null);
      await a.settle();
      expect(a.firstChunkDrawCount()).toBe(24);
      await a.dispose();
    });

    it('scrub, scrub-time and layer-range calls made before the parse apply to the file it loads', async () => {
      // Latest call wins: the 5 below replaces the earlier null. The next file still starts uncut.
      const a = await harness.create();
      a.controls.setScrubPosition(null);
      a.controls.setScrubPosition(5);
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(a.firstChunkDrawCount()).toBe(12);
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(a.firstChunkDrawCount()).toBe(24);
      await a.dispose();
      // The suite IR has no feedrate, so every segment finishes at 0 ms: -1 ms is before the first one.
      const b = await harness.create();
      b.controls.setScrubTime(-1);
      await b.parse(new Uint8Array(1_000));
      await b.settle();
      expect(b.firstChunkDrawCount()).toBe(0);
      await b.dispose();
      const c = await harness.create();
      c.controls.setLayerRange(0, 0);
      await c.parse(new Uint8Array(1_000));
      await c.settle();
      expect(c.firstChunkDrawCount()).toBe(12);
      await c.dispose();
    });

    it('the parse-complete (ready) event carries capabilities + warnings + metadata (#275/M3, #306/#4)', async () => {
      const a = await harness.create();
      const events: PreviewEvent[] = [];
      a.onEvent((e) => events.push(e));
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      const done = events.find(
        (e): e is Extract<PreviewEvent, { type: 'parse-complete' }> => e.type === 'parse-complete'
      );
      if (!done) throw new Error('no parse-complete event emitted');
      // All surfaced on the event so a consumer builds its own capability/disclosure/slice-detail UI
      // without the raw handle. metadata is present but may be undefined (the file carried none).
      expect(typeof done.capabilities).toBe('object');
      expect(Array.isArray(done.warnings)).toBe(true);
      expect('metadata' in done).toBe(true);
      await a.dispose();
    });

    it("a warning's params reach the parse-complete (ready) event unchanged (Warning.params)", async () => {
      const withWarning = (): ToolpathIR => {
        const ir = makeTestIR();
        ir.header.warnings.push({
          code: 'unsupported-command',
          message: "unsupported command 'm701' preserved as metadata",
          severity: 'warn',
          srcByte: 10,
          count: 2,
          params: { command: 'm701' }
        });
        return ir;
      };
      const a = await harness.create({ createWorker: () => new SuiteStubWorker(undefined, withWarning) });
      const events: PreviewEvent[] = [];
      a.onEvent((e) => events.push(e));
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      const done = events.find(
        (e): e is Extract<PreviewEvent, { type: 'parse-complete' }> => e.type === 'parse-complete'
      );
      if (!done) throw new Error('no parse-complete event emitted');
      // The portable Matchers have no deep equality: compare the exact JSON (keys, order and values).
      expect(JSON.stringify(done.warnings.find((w) => w.code === 'unsupported-command'))).toBe(
        JSON.stringify({
          code: 'unsupported-command',
          message: "unsupported command 'm701' preserved as metadata",
          severity: 'warn',
          srcByte: 10,
          count: 2,
          params: { command: 'm701' }
        })
      );
      await a.dispose();
    });

    it('camera preset views + state round-trip reach the renderer (#268)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();

      const initial = a.controls.getCameraState();
      expect(initial).not.toBeNull();
      expect(initial!.cameraMode).toBe('perspective');

      // A preset snaps deterministically and preserves the projection. 'top' looks straight down
      // scene +Y, so the camera sits above the target on Y and level in X/Z.
      a.controls.setView('top');
      await a.settle();
      const top = a.controls.getCameraState()!;
      expect(top.cameraMode).toBe('perspective');
      expect(top.position.y).toBeGreaterThan(top.target.y);
      expect(Math.abs(top.position.x - top.target.x)).toBeLessThan(1e-3);
      expect(Math.abs(top.position.z - top.target.z)).toBeLessThan(1e-3);

      // getCameraState → setCameraState restores the same view even after moving away.
      const saved = a.controls.getCameraState()!;
      a.controls.setView('front');
      await a.settle();
      a.controls.setCameraState(saved);
      await a.settle();
      const restored = a.controls.getCameraState()!;
      expect(restored.position.x).toBeCloseTo(saved.position.x, 3);
      expect(restored.position.y).toBeCloseTo(saved.position.y, 3);
      expect(restored.position.z).toBeCloseTo(saved.position.z, 3);
      expect(restored.target.x).toBeCloseTo(saved.target.x, 3);
      expect(restored.target.y).toBeCloseTo(saved.target.y, 3);
      expect(restored.target.z).toBeCloseTo(saved.target.z, 3);
      expect(restored.cameraMode).toBe(saved.cameraMode);

      await a.dispose();
    });

    it('the camera lens reaches the renderer: dolly, no camera-changed, RangeError (DD-032)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      const types: string[] = [];
      a.onEvent((e) => types.push(e.type));
      const dist = (): number => {
        const s = a.controls.getCameraState()!;
        return Math.hypot(s.position.x - s.target.x, s.position.y - s.target.y, s.position.z - s.target.z);
      };
      const d50 = dist();
      a.controls.setCameraFov(32);
      await a.settle();
      // The target stays; the camera backs off by tan(25°)/tan(16°) so the framing is kept.
      expect(dist() / d50).toBeCloseTo(1.626208, 5);
      expect(types.includes('camera-changed')).toBe(false);
      let err: unknown = null;
      try {
        a.controls.setCameraFov(121);
      } catch (e) {
        err = e;
      }
      expect(err instanceof RangeError).toBe(true);
      expect(dist() / d50).toBeCloseTo(1.626208, 5);
      await a.dispose();
    });

    it('the pixel ratio: (0, 4] or exactly "device", RangeError otherwise, before and after a load', async () => {
      const a = await harness.create();
      const errorName = (v: unknown): string => {
        try {
          a.controls.setPixelRatio(v as number);
          return 'none';
        } catch (e) {
          return (e as Error).name;
        }
      };
      // Before the renderer is ready: validated synchronously, never clamped.
      expect(errorName(0)).toBe('RangeError');
      expect(errorName(4.0001)).toBe('RangeError');
      expect(errorName('Device')).toBe('RangeError');
      expect(errorName(4)).toBe('none');
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(errorName(-1)).toBe('RangeError');
      expect(errorName(' device')).toBe('RangeError');
      expect(errorName('device')).toBe('none');
      expect(errorName(1.5)).toBe('none');
      await a.dispose();
    });

    it('drives the DD-006 progress chain honestly (exact → cleared)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      const mapped = a.observeProgress({ v: 1, timestampMs: 1_000, position: { byte: 55 } });
      await a.settle();
      expect(mapped).toMatchObject({ basis: 'byte', confidence: 'known', segIndex: 5 });
      expect(a.getState().presentation).toBe('exact');
      a.clearProgress();
      await a.settle();
      expect(a.getState().presentation).toBe('hidden');
      await a.dispose();
    });

    it('progress is unavailable before a parse (no fabricated mapping)', async () => {
      const a = await harness.create();
      expect(a.observeProgress({ v: 1, timestampMs: 1, position: { percent: 0.5 } })).toBeNull();
      await a.dispose();
    });

    it('layer range clips and restores draw ranges (DD-031 parity)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      // Test IR is 2 layers × 6 extrude segments (24 draw verts). Clipping to layer 0 leaves 12.
      expect(a.firstChunkDrawCount()).toBe(24);
      a.controls.setLayerRange(0, 0);
      await a.settle();
      expect(a.firstChunkDrawCount()).toBe(12);
      a.controls.setLayerRange(0, Number.POSITIVE_INFINITY);
      await a.settle();
      expect(a.firstChunkDrawCount()).toBe(24);
      await a.dispose();
    });

    it('2D: layer range shows the top requested layer, and "show all" (Infinity) restores it', async () => {
      const probe = installSuite2DProbe();
      try {
        const a = await harness.create({ renderer: '2d' });
        await a.parse(new Uint8Array(1_000));
        await a.settle();
        if (!probe.used()) throw new Error("harness.create must honour opts.renderer '2d' (no 2D renderer drew)");
        // Test IR: 2 layers × 6 extrusions. The 2D view draws the top layer of the range plus one ghost
        // layer beneath it, so layer 0 is 6 strokes and layer 1 is 12.
        const strokesAt = async (end: number): Promise<number> => {
          a.controls.setLayerRange(0, end);
          await a.settle();
          return probe.strokes();
        };
        expect(await strokesAt(0)).toBe(6);
        // Every framework adapter sends Infinity when its layerRange is cleared: the top layer, never blank.
        expect(await strokesAt(Number.POSITIVE_INFINITY)).toBe(12);
        expect(await strokesAt(0)).toBe(6);
        expect(await strokesAt(7)).toBe(12); // past the last layer: the top layer
        expect(await strokesAt(0.5)).toBe(6); // a fractional end is floored, like 3D
        expect(await strokesAt(1.5)).toBe(12);
        await a.dispose();
      } finally {
        probe.restore();
      }
    });

    it('color-mode gating is honest and reachable through controls (DD-031 G6)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      // The test IR carries no feature roles → feature coloring is unavailable (never fabricated),
      // while single/tool/moveKind are always available.
      expect(a.controls.isColorModeAvailable('single')).toBe(true);
      expect(a.controls.isColorModeAvailable('moveKind')).toBe(true);
      expect(a.controls.isColorModeAvailable('feature')).toBe(false);
      // setColorMode reports the same gate: single applies (true), gated feature is refused (false).
      expect(a.controls.setColorMode({ mode: 'single', color: [1, 1, 1] } as ColorMode)).toBe(true);
      expect(
        a.controls.setColorMode({ mode: 'feature', palette: [[1, 0, 0]], fallback: [0.5, 0.5, 0.5] } as ColorMode)
      ).toBe(false);
      // The capability-aware state list mirrors the gates for capability-driven UI.
      const modes = a.getState().availableColorModes;
      expect(modes.includes('single')).toBe(true);
      expect(modes.includes('tool')).toBe(true);
      expect(modes.includes('moveKind')).toBe(true);
      expect(modes.includes('feature')).toBe(false);
      // Retraction/color-change presence are booleans a UI can gate on (this IR has neither).
      expect(a.getState().hasRetractions).toBe(false);
      expect(a.getState().hasColorChanges).toBe(false);
      await a.dispose();
    });

    it('render diagnostics + segment picking are reachable through controls, not raw-only (DD-031 G1/G2)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      // Reachable through the public controls surface (no raw.renderer()). Honest shapes: a RenderStats
      // object or null; a segment index or null — never a throw, never fabricated.
      const stats = a.controls.getRenderStats();
      expect(stats === null || typeof stats === 'object').toBe(true);
      const hit = a.controls.pickSegment(0, 0);
      expect(hit === null || typeof hit === 'number').toBe(true);
      await a.dispose();
    });

    it('exposes the full controls contract on every adapter (DD-031 parity guard)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      // A capability that ships in core must not silently vanish from an adapter: assert each
      // GcodePreviewControls method is callable here (the list is exhaustive by construction).
      expect(REQUIRED_CONTROLS.filter((k) => typeof a.controls[k] !== 'function').join(',')).toBe('');
      await a.dispose();
    });

    it('exposes the full state contract on every adapter (parity guard)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      // `in`, not a truthiness check: `metadata` is legitimately undefined but the key must be present.
      const s = a.getState() as unknown as Record<string, unknown>;
      expect(REQUIRED_STATE_KEYS.filter((k) => !(k in s)).join(',')).toBe('');
      await a.dispose();
    });

    it('selectPlate on a byte source with no retained copy resolves E_NO_RETAINED_SOURCE and changes nothing (#613)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      const before = a.getState();
      const out = (await a.controls.selectPlate(1)) as { ok: boolean; error?: { code: string } };
      await a.settle();
      expect(out.ok).toBe(false);
      expect(out.error?.code).toBe('E_NO_RETAINED_SOURCE');
      // No parse ran: the file shown, the plate list (null for a single-plate file) and `parsing` are as they were.
      const after = a.getState();
      expect(after.parsing).toBe(false);
      expect(after.segmentCount).toBe(before.segmentCount);
      expect(after.plates).toBeNull();
      await a.dispose();
    });

    it('selectPlate on a plain Blob (not a File) source re-parses it with that plate and completes (#613)', async () => {
      const a = await harness.create();
      const blob = new Blob([new Uint8Array(1_000)]);
      expect(blob instanceof File).toBe(false);
      SuiteStubWorker.plates.length = 0;
      await a.parse(blob as unknown as Uint8Array);
      await a.settle();
      const out = (await a.controls.selectPlate(1)) as { ok: boolean; error?: { code: string } };
      await a.settle();
      expect(out.ok).toBe(true);
      expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[null,1]'); // the first parse set no plate; the re-parse rode plate 1
      expect(a.getState().parsing).toBe(false);
      expect(a.getState().summary).toMatchObject({ complete: true });
      await a.dispose();
    });

    it('selectPlate rejects a plate that is not a whole number >= 0 at once, with a RangeError (#613)', async () => {
      const a = await harness.create();
      let caught = '';
      for (const bad of [-1, 1.5, Number.NaN, null as unknown as number, undefined as unknown as number]) {
        try {
          void a.controls.selectPlate(bad);
        } catch (err) {
          caught += err instanceof RangeError ? 'R' : '?';
        }
      }
      expect(caught).toBe('RRRRR');
      await a.dispose();
    });

    it('honors DD-005 bed precedence: consumer volume blocks auto-apply, discovery is evented', async () => {
      const a = await harness.create({ machine: TEST_MACHINE, consumerVolume: true });
      const events: PreviewEvent[] = [];
      a.onEvent((e) => events.push(e));
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(events.filter((e) => e.type === 'machine-geometry-discovered').length).toBe(1);
      await a.dispose();
    });

    it('a worker factory that throws ends the parse with parse-error E_WORKER_CREATE_FAILED; the next parse works (#566)', async () => {
      let calls = 0;
      const a = await harness.create({
        createWorker: () => {
          calls++;
          if (calls === 1) throw new Error('worker blocked');
          return new SuiteStubWorker();
        }
      });
      const events: PreviewEvent[] = [];
      a.onEvent((e) => events.push(e));
      let threw = false;
      try {
        await a.parse(new Uint8Array(1_000));
      } catch {
        threw = true;
      }
      await a.settle();
      expect(threw).toBe(false);
      expect(calls).toBe(1);
      const lifecycle = (es: PreviewEvent[]) =>
        es
          .filter((e) => e.type.startsWith('parse-'))
          .map((e) => (e.type === 'parse-error' ? `parse-error:${e.code}` : e.type))
          .join(',');
      expect(lifecycle(events)).toBe('parse-started,parse-error:E_WORKER_CREATE_FAILED');
      expect(a.getState().parsing).toBe(false);
      expect(a.getState().error).toMatchObject({
        code: 'E_WORKER_CREATE_FAILED',
        message: 'could not start the parse worker: worker blocked'
      });
      events.length = 0;
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(calls).toBe(2);
      expect(lifecycle(events)).toBe('parse-started,parse-complete');
      expect(a.getState().parsing).toBe(false);
      expect(a.getState().error).toBeNull();
      expect(a.getState().summary).toMatchObject({ segments: 12, layers: 2, complete: true });
      await a.dispose();
    });

    // The parse event contract on inputs that throw (the harness wrapper above also checks it on every case).
    const parseLog = (a: AdapterInstance): string[] => {
      const log: string[] = [];
      a.onEvent((e) => {
        if (e.type === 'parse-error') log.push(`parse-error:${e.code}`);
        else if (e.type.startsWith('parse-') && e.type !== 'parse-progress') log.push(e.type);
      });
      return log;
    };

    it('parse(null) ends with parse-error and parsing false, and the next parse completes', async () => {
      const a = await harness.create();
      const log = parseLog(a);
      await a.parse(null as unknown as Uint8Array);
      await a.settle();
      expect(log.join(',')).toBe('parse-started,parse-error:E_UNKNOWN');
      expect(a.getState().parsing).toBe(false);
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(log.join(',')).toBe('parse-started,parse-error:E_UNKNOWN,parse-started,parse-complete');
      expect(a.getState().summary).toMatchObject({ segments: 12, layers: 2, complete: true });
      await a.dispose();
    });

    it('an input whose getReader getter throws fails that parse only: the next one completes (no E_BUSY)', async () => {
      const a = await harness.create();
      const log = parseLog(a);
      const hostile = {
        byteLength: 10,
        get getReader(): never {
          throw new Error('hostile getter');
        }
      };
      await a.parse(hostile as unknown as Uint8Array);
      await a.settle();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(log.join(',')).toBe('parse-started,parse-error:E_POST_FAILED,parse-started,parse-complete');
      expect(a.getState().parsing).toBe(false);
      expect(a.getState().error).toBeNull();
      await a.dispose();
    });

    it('a plain Blob is accepted as parse input and completes', async () => {
      const a = await harness.create();
      const log = parseLog(a);
      await a.parse(new Blob([new Uint8Array(1_000)]) as unknown as Uint8Array);
      await a.settle();
      expect(log.join(',')).toBe('parse-started,parse-complete');
      expect(a.getState().summary).toMatchObject({ segments: 12, layers: 2, complete: true });
      await a.dispose();
    });

    it('an already-used (detached) ArrayBuffer fails that parse with E_POST_FAILED only: the next one completes', async () => {
      const a = await harness.create();
      const log = parseLog(a);
      const used = new ArrayBuffer(1_000);
      structuredClone(used, { transfer: [used] }); // detaches `used`, as handing it to a worker once would
      await a.parse(used as unknown as Uint8Array);
      await a.settle();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(log.join(',')).toBe('parse-started,parse-error:E_POST_FAILED,parse-started,parse-complete');
      expect(a.getState().parsing).toBe(false);
      expect(a.getState().error).toBeNull();
      await a.dispose();
    });

    it('a parse error keeps the original error on cause: in state, on the event and in the outcome (#589)', async () => {
      const a = await harness.create();
      const original = new Error('hostile getter');
      const hostile = {
        byteLength: 10,
        get getReader(): never {
          throw original;
        }
      };
      const seen: unknown[] = [];
      a.onEvent((e) => {
        if (e.type === 'parse-error') seen.push(e.cause, 'reason' in e);
      });
      const out = (await a.parse(hostile as unknown as Uint8Array)) as ParseOutcome;
      await a.settle();
      const error = a.getState().error;
      expect(error?.code).toBe('E_POST_FAILED');
      expect(error?.cause).toBe(original);
      expect(error !== null && 'reason' in error).toBe(false);
      expect(seen.length).toBe(2);
      expect(seen[0]).toBe(original);
      expect(seen[1]).toBe(false);
      expect(out.ok === false && !out.cancelled ? out.error.cause : null).toBe(original);
      await a.dispose();
    });

    it('a renderer-checked bad control is reported exactly one way: a RangeError, or E_CONTROL_REJECTED when queued', async () => {
      // A call made before the renderer binds is queued and replayed; whether an adapter has bound by the time
      // create() returns is its own timing (React's act() flushes the 3D load). Either path is the contract,
      // never both and never neither.
      const a = await harness.create();
      const errors: string[] = [];
      a.onEvent((e) => {
        if (e.type === 'error') errors.push(`${e.code}: ${e.message}`);
      });
      let thrown: unknown = null;
      try {
        a.controls.setTheme({ gridOpacity: 2 });
      } catch (e) {
        thrown = e;
      }
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      const reason = 'theme gridOpacity must be a number in [0,1] (got 2)';
      if (thrown !== null) {
        expect(thrown instanceof RangeError).toBe(true);
        expect((thrown as Error).message).toBe(reason);
        expect(errors.join('|')).toBe('');
        expect(a.getState().error).toBeNull();
      } else {
        expect(errors.join('|')).toBe(`E_CONTROL_REJECTED: setTheme rejected: ${reason}`);
        expect(a.getState().error).toMatchObject({
          code: 'E_CONTROL_REJECTED',
          message: `setTheme rejected: ${reason}`
        });
        // #589: the renderer's own RangeError is the cause.
        const cause = a.getState().error?.cause;
        expect(cause instanceof RangeError && cause.message).toBe(reason);
      }
      // The file still loaded: a rejected control is not a load failure.
      expect(a.getState().summary).toMatchObject({ segments: 12, layers: 2, complete: true });
      await a.dispose();
    });

    it('bad control values after bind throw RangeError and leave state.error alone (#542, #547, #559)', async () => {
      const a = await harness.create();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      const thrown = (fn: () => unknown): string => {
        try {
          fn();
          return 'none';
        } catch (e) {
          return (e as Error).name;
        }
      };
      const c = a.controls;
      const results = {
        layerEndNaN: thrown(() => c.setLayerRange(0, Number.NaN)),
        layerStartNaN: thrown(() => c.setLayerRange(Number.NaN, 1)),
        scrubNaN: thrown(() => c.setScrubPosition(Number.NaN)),
        scrubTimeNaN: thrown(() => c.setScrubTime(Number.NaN)),
        lensNaN: thrown(() => c.setCameraFov(Number.NaN)),
        themeOpacity: thrown(() => c.setTheme({ gridOpacity: 2 })),
        themeIntensity: thrown(() => c.setTheme({ hemisphereIntensity: Number.NaN })),
        colourNaN: thrown(() => c.setColorMode({ mode: 'single', color: [Number.NaN, 0, 0] } as ColorMode)),
        colourShort: thrown(() => c.setColorMode({ mode: 'single', color: [1, 0] } as unknown as ColorMode))
      };
      expect(JSON.stringify(results)).toBe(
        JSON.stringify({
          layerEndNaN: 'RangeError',
          layerStartNaN: 'RangeError',
          scrubNaN: 'RangeError',
          scrubTimeNaN: 'RangeError',
          lensNaN: 'RangeError',
          themeOpacity: 'RangeError',
          themeIntensity: 'RangeError',
          colourNaN: 'RangeError',
          colourShort: 'RangeError'
        })
      );
      expect(a.getState().error).toBeNull();
      // The draw is untouched: none of the rejected calls reached the renderer.
      expect(a.firstChunkDrawCount()).toBe(24);
      await a.dispose();
    });

    it('a 3D renderer that fails to load is E_RENDERER_LOAD in state and on the error event (#576)', async () => {
      const noWebGL = new Error('no webgl');
      const a = await harness.create({
        createGL: () => {
          throw noWebGL;
        }
      });
      // React's act() finishes the on-demand 3D load inside create(), before anyone can subscribe. So: when the
      // failure is already in state at subscribe time, no further event may follow; otherwise exactly one does.
      const failedBeforeSubscribe = a.getState().error !== null;
      const errors: string[] = [];
      const causes: unknown[] = [];
      a.onEvent((e) => {
        if (e.type === 'error') {
          errors.push(`${e.code}: ${e.message} (${e.reason})`);
          causes.push(e.cause);
        }
      });
      await a.settle();
      expect(a.getState().error).toMatchObject({ code: 'E_RENDERER_LOAD', message: 'no webgl', reason: 'start' });
      // #589: the code loaded but the renderer could not start; the thrown error is the cause, the same object.
      expect(a.getState().error?.cause).toBe(noWebGL);
      expect(errors.join('|')).toBe(failedBeforeSubscribe ? '' : 'E_RENDERER_LOAD: no webgl (start)');
      expect(causes.every((c) => c === noWebGL)).toBe(true);
      // A file still parses without a renderer; its parse clears the stale load error.
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(a.getState().summary).toMatchObject({ segments: 12, layers: 2, complete: true });
      expect(a.getState().error).toBeNull();
      await a.dispose();
    });

    it('disposes cleanly: 10 lifecycles leak no workers', async () => {
      const created0 = SuiteStubWorker.created;
      const terminated0 = SuiteStubWorker.terminated;
      for (let i = 0; i < 10; i++) {
        const a = await harness.create();
        await a.parse(new Uint8Array(8));
        await a.settle();
        await a.dispose();
      }
      expect(SuiteStubWorker.created - created0).toBe(10);
      expect(SuiteStubWorker.terminated - terminated0).toBe(10);
    });
  });
}

/**
 * What every adapter's COMPONENT must expose to {@link runComponentConformanceSuite} (#502).
 * The behavioral suite drives hooks/controllers; this one mounts the component itself, so
 * event → callback wiring (props, emits, dispatched/DOM events) is covered on every adapter.
 */
export interface ComponentHarness {
  /**
   * Mount the adapter's component, wired to a SuiteStubWorker + stub GL, with these callbacks bound in its
   * own idiom. `opts.renderer` is the component's renderer prop/attribute (omitted = the 3D default), and
   * `opts.ir` is passed to the SuiteStubWorker as the IR each parse returns.
   */
  mount(
    callbacks: {
      /** The component's parse-complete callback (`onReady` / `ready`), with its `segments`. */
      onReady: (segments: number) => void;
      onBuildComplete: (segments: number) => void;
      onDisclosure: (text: string) => void;
      /**
       * The component's structured disclosure records (#611), as its idiom delivers them: React's
       * `onDisclosure` second argument, Vue's `disclosure` emit second argument, the element's
       * `disclosure` event `detail.records`, Svelte's `disclosures` event. Optional so existing harnesses
       * keep compiling; the #611 case fails with an explicit message without it.
       */
      onDisclosures?: (records: readonly DisclosureRecord[]) => void;
      /**
       * The component's renderer-unsupported callback/event (#520), with its `feature` and `message`. Optional
       * so existing harnesses keep compiling; the #520 cases fail with an explicit message without it.
       */
      onRendererUnsupported?: (feature: string, message: string) => void;
      /**
       * The component's error callback/event (`onError` / `error`), with its payload exactly as the consumer gets
       * it (#589). Optional like `onRendererUnsupported`; the #589 cases fail with an explicit message without it.
       */
      onError?: (payload: unknown) => void;
      /** The component's parse-error callback/event (`onParseError` / `parse-error` / `parseerror`), as delivered (#589). */
      onParseError?: (payload: unknown) => void;
      /**
       * The component's render-stats callback/event (`onRenderStats` / `render-stats` / `renderstats`), with the
       * snapshot exactly as delivered (#614). Optional like `onError`; the #614 cases fail with an explicit message.
       */
      onRenderStats?: (stats: unknown) => void;
      /** The component's mapped-progress callback/event (`onMappedProgress` / `mapped-progress` / `mappedprogress`), as delivered (#614). */
      onMappedProgress?: (progress: unknown) => void;
    },
    opts?: ComponentMountOptions
  ): Promise<MountedComponent> | MountedComponent;
}

/**
 * What a {@link ComponentHarness} mount configures beyond the callbacks (#518). Every mount also sets the
 * component's quality to `'lines'` (the stub GL has no tube path); the #520 cases expect that.
 */
export interface ComponentMountOptions {
  renderer?: '2d';
  ir?: () => ToolpathIR;
  /** The component's lens prop/attribute at mount (#520). */
  cameraFov?: number;
  /** The component's pixel-ratio prop/attribute at mount (#520). */
  pixelRatio?: number;
  /** The component's `scrub` prop/attribute at mount (Part C). */
  scrub?: number;
  /** The component's `scrubTime` prop / `scrub-time` attribute at mount (Part C). */
  scrubTime?: number;
  /** The component's `layerRange` prop / `layer-range` attribute at mount (Part C). */
  layerRange?: [number, number];
  /** The component's `progressStaleAfterMs` prop/property at mount (#614). */
  progressStaleAfterMs?: number;
  /** The component's `progressClock` prop/property at mount (#614). */
  progressClock?: () => number;
  /** The component's `plate` prop / attribute at mount (#613). */
  plate?: number;
  /** The component's `retainSource` prop / `retain-source` attribute at mount (#613). */
  retainSource?: 'copy';
  /**
   * Replaces the harness's stub GL factory in the component's renderer options (#589): a factory that throws is a
   * renderer that loaded but could not start.
   */
  createGL?: (canvas: RenderTargetCanvas) => GLRendererLike;
}

export interface MountedComponent {
  /**
   * Emit a `buildComplete` from the component's bound renderer (`raw.renderer().emit(...)`), inside the
   * framework's update scope. This is the decimation seam: real decimation needs over 2M segments, and the
   * controller derives its disclosure from the event's `decimationApplied`.
   */
  emitBuild(decimationApplied: number, segments: number): Promise<void> | void;
  /** Parse through the component's own preview handle (`parse(bytes)`), inside the framework's update scope. */
  parse(bytes: Uint8Array): Promise<unknown>;
  /**
   * Call `controls.setCameraMode(mode)` on the component's own preview handle, inside the framework's update
   * scope (#520). Optional like `onRendererUnsupported`.
   */
  setCameraMode?(mode: 'perspective' | 'orthographic'): Promise<void> | void;
  /**
   * Set the component's `source` prop/property to `bytes` (a declarative source change, not `parse()`), inside
   * the framework's update scope (Part C). Optional in the type so older harnesses compile; the Part C cases
   * fail with an explicit message without it. A plain `Blob` must reach the component's `source` unchanged.
   */
  setSource?(bytes: Uint8Array | Blob): Promise<void> | void;
  /** Set the component's `parseOptions` prop/property, inside the framework's update scope (re-parse parity). */
  setParseOptions?(opts: WireParseOptions | undefined): Promise<void> | void;
  /** Set the component's `plate` prop / attribute, inside the framework's update scope (#613). */
  setPlate?(plate: number): Promise<void> | void;
  /** The bound renderer's first chunk draw count, as {@link AdapterInstance.firstChunkDrawCount} (Part C). */
  firstChunkDrawCount?(): number;
  /** The component's own preview handle's `controls` (Part C: a ready-time call, as a consumer makes it). */
  controls?(): GcodePreviewControls;
  /**
   * `observeProgress(obs)` on the component's own preview handle, inside the framework's update scope, returning
   * what the handle returned (#614). Optional like `controls`; the #614 cases fail with an explicit message.
   */
  observeProgress?(obs: ProgressObservation): MappedProgress | null;
  /** `tickProgress(nowMs)` on the component's own preview handle (#614). */
  tickProgress?(nowMs: number): MappedProgress | null;
  /** Let microtask round-trips + framework effects settle. */
  settle(): Promise<void>;
  unmount(): Promise<void> | void;
}

/** What the Part C cases need from a mount; a harness without it fails with this, not a bare diff. */
function requireViewSeams(
  m: MountedComponent,
  needControls = false
): Required<Pick<MountedComponent, 'setSource' | 'firstChunkDrawCount' | 'controls'>> {
  const seams: Array<'setSource' | 'firstChunkDrawCount' | 'controls'> = ['setSource', 'firstChunkDrawCount'];
  if (needControls) seams.push('controls');
  const missing = seams.filter((k) => m[k] === undefined);
  if (missing.length > 0) throw new Error(`harness must implement ${missing.join(' and ')} (Part C)`);
  return {
    setSource: (bytes) => m.setSource!(bytes),
    firstChunkDrawCount: () => m.firstChunkDrawCount!(),
    controls: () => m.controls!()
  };
}

/** Emit `buildComplete` from a bound renderer; for {@link MountedComponent.emitBuild} implementations. */
export function emitSuiteBuild(renderer: unknown, decimationApplied: number, segments: number): void {
  if (renderer === null || renderer === undefined) throw new Error('emitSuiteBuild: renderer not bound');
  (renderer as { emit(e: unknown): void }).emit({
    type: 'buildComplete',
    segments,
    decimationApplied,
    travelHidden: true,
    quality: 'lines'
  });
}

/** Component-level callback conformance every adapter must pass (#502). */
export function runComponentConformanceSuite(name: string, api: TestApi, harness: ComponentHarness): void {
  const { describe, it, expect } = api;
  const quietCallbacks = { onReady: () => undefined, onBuildComplete: () => undefined, onDisclosure: () => undefined };
  describe(`component conformance — ${name}`, () => {
    it('the disclosure callback reports the CURRENT build, after build-complete (#430)', async () => {
      const log: string[] = [];
      const m = await harness.mount({
        onReady: (segments) => log.push(`ready ${segments}`),
        onBuildComplete: (segments) => log.push(`build ${segments}`),
        onDisclosure: (text) => log.push(`disclosure ${text}`)
      });
      await m.settle();
      expect(JSON.stringify(log)).toBe('[]');

      // First build: the new text, not ''.
      await m.emitBuild(3, 9);
      await m.settle();
      expect(JSON.stringify(log)).toBe(
        JSON.stringify([
          'build 9',
          'disclosure Showing every 3rd drawn segment (layer boundaries kept); travel hidden. 9 segments drawn.'
        ])
      );

      // Next build with a different disclosure: the new text, not the previous build's.
      await m.emitBuild(2, 7);
      await m.settle();
      expect(JSON.stringify(log.slice(2))).toBe(
        JSON.stringify([
          'build 7',
          'disclosure Showing every 2nd drawn segment (layer boundaries kept); travel hidden. 7 segments drawn.'
        ])
      );

      // An undecimated build clears it, again without lagging a build behind.
      await m.emitBuild(1, 12);
      await m.settle();
      expect(JSON.stringify(log.slice(4))).toBe(JSON.stringify(['build 12', 'disclosure ']));

      await m.unmount();
    });

    it('2D: one build-complete per parse, and the disclosure names the non-finite count (#518)', async () => {
      const log: string[] = [];
      const m = await harness.mount(
        {
          onReady: (segments) => log.push(`ready ${segments}`),
          onBuildComplete: (segments) => log.push(`build ${segments}`),
          onDisclosure: (text) => log.push(`disclosure ${text}`)
        },
        { renderer: '2d', ir: makeNonFiniteTestIR }
      );
      await m.settle();
      expect(JSON.stringify(log)).toBe('[]');
      // ready (parse-complete) first, then build-complete, as in 3D: a build-complete handler sees the new file.
      const expected = JSON.stringify([
        'ready 13',
        'build 10',
        'disclosure 3 segments with a non-finite coordinate were not drawn.'
      ]);

      await m.parse(new Uint8Array(1_000));
      await m.settle();
      expect(JSON.stringify(log)).toBe(expected);

      // A second parse is a second setIR: exactly one more build, not zero and not two.
      await m.parse(new Uint8Array(1_000));
      await m.settle();
      expect(JSON.stringify(log.slice(3))).toBe(expected);

      await m.unmount();
    });

    it('3D: the disclosure names the non-finite count, z included (#518)', async () => {
      const log: string[] = [];
      const m = await harness.mount(
        {
          onReady: (segments) => log.push(`ready ${segments}`),
          onBuildComplete: (segments) => log.push(`build ${segments}`),
          onDisclosure: (text) => log.push(`disclosure ${text}`)
        },
        { ir: makeNonFiniteTestIR }
      );
      await m.settle();
      await m.parse(new Uint8Array(1_000));
      await m.settle();
      // The order is not pinned here: harnesses pass a synchronous scheduleFrame, so the stubbed 3D build
      // completes inside setIR, before parse-complete. In production it runs on later frames, after it.
      expect(JSON.stringify(log.filter((l) => !l.startsWith('ready ')))).toBe(
        JSON.stringify(['build 9', 'disclosure 4 segments with a non-finite coordinate were not drawn.'])
      );
      expect(JSON.stringify(log.filter((l) => l.startsWith('ready ')))).toBe('["ready 13"]');
      await m.unmount();
    });

    it('the disclosure records reach the consumer in its own idiom, per build (#611)', async () => {
      const log: string[] = [];
      const m = await harness.mount({
        onReady: () => undefined,
        onBuildComplete: (segments) => log.push(`build ${segments}`),
        onDisclosure: () => undefined,
        onDisclosures: (records) => log.push(`records ${JSON.stringify(records)}`)
      });
      await m.settle();
      await m.emitBuild(3, 9);
      await m.settle();
      await m.emitBuild(1, 12);
      await m.settle();
      requireDisclosuresWired(log);
      expect(JSON.stringify(log)).toBe(
        JSON.stringify([
          'build 9',
          'records [{"code":"decimated","params":{"every":3,"segments":9}}]',
          'build 12',
          'records []'
        ])
      );
      await m.unmount();

      // 2D, a file with non-finite segments: the count as a record.
      const log2: string[] = [];
      const m2 = await harness.mount(
        {
          onReady: () => undefined,
          onBuildComplete: () => undefined,
          onDisclosure: () => undefined,
          onDisclosures: (records) => log2.push(JSON.stringify(records))
        },
        { renderer: '2d', ir: makeNonFiniteTestIR }
      );
      await m2.settle();
      await m2.parse(new Uint8Array(1_000));
      await m2.settle();
      expect(JSON.stringify(log2)).toBe(JSON.stringify(['[{"code":"non-finite-skipped","params":{"count":3}}]']));
      await m2.unmount();
    });

    // #614: the render-stats and mapped-progress events reach the consumer in its own idiom, as values equal to the
    // ones the handle returns; the two stale-tick options reach the controller.
    it('the render stats reach the consumer, frozen and equal to what getRenderStats returns (#614)', async () => {
      const stats: unknown[] = [];
      const m = await harness.mount({
        ...quietCallbacks,
        onRenderStats: (s) => stats.push(s)
      });
      if (m.controls === undefined) throw new Error('harness must implement controls (#614)');
      await m.settle();
      expect(stats.length).toBe(0);
      await m.parse(new Uint8Array(1_000));
      await m.settle();
      if (stats.length === 0)
        throw new Error('harness must implement onRenderStats (#614): no render stats reached it');
      expect(stats.length).toBe(1);
      const live = m.controls().getRenderStats();
      expect(live).not.toBeNull();
      // Equal and frozen, not `toBe`: a framework may wrap what it hands on (a Svelte 5 $state proxy), so the
      // adapters promise no object identity. The controller and renderer event do (controller-progress-events).
      expect(JSON.stringify(stats[0])).toBe(JSON.stringify(live));
      expect(Object.isFrozen(stats[0])).toBe(true);
      await m.unmount();
    });

    it('a mapped position reaches the consumer, equal to what observeProgress and tickProgress return (#614)', async () => {
      const mapped: unknown[] = [];
      const m = await harness.mount({
        ...quietCallbacks,
        onMappedProgress: (p) => mapped.push(p)
      });
      if (m.observeProgress === undefined || m.tickProgress === undefined) {
        throw new Error('harness must implement observeProgress and tickProgress (#614)');
      }
      await m.parse(new Uint8Array(1_000));
      await m.settle();
      const a = m.observeProgress({ v: 1, timestampMs: 0, state: 'printing', position: { byte: 10 } });
      const b = m.tickProgress(1e9);
      await m.settle();
      if (mapped.length === 0) throw new Error('harness must implement onMappedProgress (#614): none reached it');
      expect(mapped.length).toBe(2);
      expect(a).not.toBeNull();
      expect(JSON.stringify(mapped[0])).toBe(JSON.stringify(a));
      expect(JSON.stringify(mapped[1])).toBe(JSON.stringify(b));
      expect((mapped[1] as MappedProgress).stale).toBe(true);
      await m.unmount();
    });

    it('progressStaleAfterMs reaches the mapper, and progressClock reaches the stale tick (#614)', async () => {
      const obs: ProgressObservation = { v: 1, timestampMs: 1000, state: 'printing', position: { byte: 10 } };
      // Stale after 2 s: 2001 ms later it is stale; the default (10 s) keeps it live at the same instant.
      const on = await harness.mount(quietCallbacks, { progressStaleAfterMs: 2000, progressClock: () => 1000 });
      if (on.observeProgress === undefined || on.tickProgress === undefined) {
        throw new Error('harness must implement observeProgress and tickProgress (#614)');
      }
      await on.parse(new Uint8Array(1_000));
      await on.settle();
      on.observeProgress(obs);
      expect(on.tickProgress(3001)?.stale).toBe(true);
      expect(on.tickProgress(3000)?.stale).toBe(false);
      await on.unmount();
      const off = await harness.mount(quietCallbacks);
      await off.parse(new Uint8Array(1_000));
      await off.settle();
      off.observeProgress!(obs);
      expect(off.tickProgress!(3001)?.stale).toBe(false);
      await off.unmount();

      // A clock far ahead of the observations is on another time base: a disclosure record at the next build.
      const records: string[] = [];
      const wrong = await harness.mount(
        { ...quietCallbacks, onDisclosures: (r) => records.push(JSON.stringify(r)) },
        { progressStaleAfterMs: 4000, progressClock: () => 5_000_000_000 }
      );
      await wrong.parse(new Uint8Array(1_000));
      await wrong.settle();
      wrong.observeProgress!(obs);
      await wrong.emitBuild(1, 12);
      await wrong.settle();
      requireDisclosuresWired(records.map((r) => `records ${r}`));
      expect(records[records.length - 1]).toBe('[{"code":"progress-clock-mismatch","params":{"skewMs":4999999000}}]');
      await wrong.unmount();
    });

    it("2D: a Cut-only (CNC) file draws its Cut moves, and the 'cut' toggle hides and restores them (#588)", async () => {
      const probe = installSuite2DProbe();
      try {
        const builds: number[] = [];
        const m = await harness.mount(
          {
            onReady: () => undefined,
            onBuildComplete: (segments) => builds.push(segments),
            onDisclosure: () => undefined
          },
          { renderer: '2d', ir: makeCutTestIR }
        );
        if (m.controls === undefined) throw new Error('harness must implement controls (#588)');
        await m.parse(new Uint8Array(1_000));
        await m.settle();
        if (!probe.used()) throw new Error("harness.mount must honour opts.renderer '2d' (no 2D renderer drew)");
        // The components show travel by default; hide it so the count is the 4 Cut strokes alone.
        m.controls().setKindVisible('travel', false);
        await m.settle();
        // build-complete counts all 5 drawable segments, travel included, whether or not it is shown.
        expect(probe.strokes()).toBe(4);
        expect(JSON.stringify(builds)).toBe('[5]');
        m.controls().setKindVisible('cut', false);
        await m.settle();
        expect(probe.strokes()).toBe(0);
        m.controls().setKindVisible('cut', true);
        await m.settle();
        expect(probe.strokes()).toBe(4);
        await m.unmount();
      } finally {
        probe.restore();
      }
    });

    it('2D: 3D-only settings at mount each report renderer-unsupported once; 3D reports none (#520)', async () => {
      const log: string[] = [];
      const callbacks = {
        onReady: (segments: number) => log.push(`ready ${segments}`),
        onBuildComplete: (segments: number) => log.push(`build ${segments}`),
        onDisclosure: (text: string) => log.push(`disclosure ${text}`),
        onRendererUnsupported: (feature: string, message: string) => log.push(`unsupported ${feature} ${message}`)
      };
      const m2d = await harness.mount(callbacks, { renderer: '2d', cameraFov: 32, pixelRatio: 2 });
      await m2d.settle();
      requireUnsupportedWired(log);
      expect(JSON.stringify(log)).toBe(
        JSON.stringify([
          'unsupported quality Quality/geometry modes apply only to the 3D renderer; the 2D view has none.',
          'unsupported camera The camera lens applies only to the 3D renderer; the 2D view is flat top-down.',
          'unsupported quality The pixel ratio applies only to the 3D renderer; the 2D view keeps its own resolution.'
        ])
      );
      await m2d.unmount();

      log.length = 0;
      const m3d = await harness.mount(callbacks, { cameraFov: 32, pixelRatio: 2 });
      await m3d.settle();
      expect(JSON.stringify(log)).toBe('[]');
      // One parse, one build: the mount pass re-applied nothing to 3D (a re-applied quality rebuilds).
      await m3d.parse(new Uint8Array(1_000));
      await m3d.settle();
      expect(JSON.stringify(log.filter((l) => !l.startsWith('ready ')))).toBe('["build 12","disclosure "]');
      await m3d.unmount();
    });

    it('2D: a control call after mount reports renderer-unsupported once per call, with no dedupe (#520)', async () => {
      const log: string[] = [];
      const m = await harness.mount(
        {
          onReady: () => undefined,
          onBuildComplete: () => undefined,
          onDisclosure: () => undefined,
          onRendererUnsupported: (feature, message) => log.push(`unsupported ${feature} ${message}`)
        },
        { renderer: '2d' }
      );
      await m.settle();
      requireUnsupportedWired(log);
      log.length = 0; // the harness's mount-time quality notice is covered above
      if (m.setCameraMode === undefined) throw new Error('harness must implement setCameraMode (#520)');
      const line =
        'unsupported camera Camera projection applies only to the 3D renderer; the 2D view is flat top-down.';
      await m.setCameraMode('orthographic');
      await m.settle();
      expect(JSON.stringify(log)).toBe(JSON.stringify([line]));
      // The same request again is a second request: a second event, not deduplicated.
      await m.setCameraMode('orthographic');
      await m.settle();
      expect(JSON.stringify(log)).toBe(JSON.stringify([line, line]));
      await m.unmount();
    });

    // #589: each adapter builds its own error payload; the original error (`cause`) and E_RENDERER_LOAD's
    // `reason` must reach the consumer's callback, the cause as the very object that was thrown.
    it('a renderer that cannot start reaches the error callback with reason start and the same cause (#589)', async () => {
      const noWebGL = new Error('no webgl');
      const payloads: unknown[] = [];
      const m = await harness.mount(
        {
          onReady: () => undefined,
          onBuildComplete: () => undefined,
          onDisclosure: () => undefined,
          onError: (payload) => payloads.push(payload)
        },
        {
          createGL: () => {
            throw noWebGL;
          }
        }
      );
      await m.settle();
      if (payloads.length === 0) {
        throw new Error('harness must implement createGL and onError (#589): no E_RENDERER_LOAD reached onError');
      }
      expect(payloads.length).toBe(1);
      const p = payloads[0] as { code?: unknown; message?: unknown; reason?: unknown; cause?: unknown };
      expect(JSON.stringify(p)).toBe(
        JSON.stringify({ code: 'E_RENDERER_LOAD', message: 'no webgl', cause: {}, reason: 'start' })
      );
      expect(p.cause).toBe(noWebGL);
      await m.unmount();
    });

    it('a parse error reaches the parse-error callback with the same cause and no reason (#589)', async () => {
      const original = new Error('hostile getter');
      const payloads: unknown[] = [];
      const m = await harness.mount({
        onReady: () => undefined,
        onBuildComplete: () => undefined,
        onDisclosure: () => undefined,
        onParseError: (payload) => payloads.push(payload)
      });
      await m.settle();
      const hostile = {
        byteLength: 10,
        get getReader(): never {
          throw original;
        }
      };
      await m.parse(hostile as unknown as Uint8Array);
      await m.settle();
      if (payloads.length === 0) {
        throw new Error('harness must implement onParseError (#589): no parse error reached it');
      }
      expect(payloads.length).toBe(1);
      const p = payloads[0] as { cause?: unknown };
      expect(JSON.stringify(p)).toBe(
        JSON.stringify({
          code: 'E_POST_FAILED',
          message: 'could not send the parse to the worker: hostile getter',
          cause: {}
        })
      );
      expect(p.cause).toBe(original);
      await m.unmount();
    });

    // Part C. The suite IR is 2 layers x 6 extrusions in one chunk: 24 vertices drawn in full, 12 for one layer
    // or a cut after segment 5, 0 for a time cut before the first segment (the IR has no feedrate, so every
    // segment ends at 0 ms). Each setSource passes a new array, so a framework sees a changed prop.
    const quiet = { onReady: () => undefined, onBuildComplete: () => undefined, onDisclosure: () => undefined };

    it('a scrub prop set at mount survives it, and a scrubTime prop set with it wins after the parse (Part C)', async () => {
      const a = await harness.mount(quiet, { scrub: 5 });
      const av = requireViewSeams(a);
      await a.settle();
      await a.parse(new Uint8Array(1_000));
      await a.settle();
      expect(av.firstChunkDrawCount()).toBe(12);
      await a.unmount();
      const b = await harness.mount(quiet, { scrub: 5, scrubTime: -1 });
      const bv = requireViewSeams(b);
      await b.settle();
      await b.parse(new Uint8Array(1_000));
      await b.settle();
      expect(bv.firstChunkDrawCount()).toBe(0);
      await b.unmount();
    });

    it('a scrub or scrubTime prop still applies to the next file when the source changes (Part C)', async () => {
      const a = await harness.mount(quiet, { scrub: 5 });
      const av = requireViewSeams(a);
      await av.setSource(new Uint8Array(1_000));
      await a.settle();
      expect(av.firstChunkDrawCount()).toBe(12);
      await av.setSource(new Uint8Array(1_000));
      await a.settle();
      expect(av.firstChunkDrawCount()).toBe(12);
      await a.unmount();
      const b = await harness.mount(quiet, { scrub: 5, scrubTime: -1 });
      const bv = requireViewSeams(b);
      await bv.setSource(new Uint8Array(1_000));
      await b.settle();
      await bv.setSource(new Uint8Array(1_000));
      await b.settle();
      expect(bv.firstChunkDrawCount()).toBe(0);
      await b.unmount();
    });

    it('a layerRange prop still applies to the next file when the source changes (Part C)', async () => {
      const m = await harness.mount(quiet, { layerRange: [0, 0] });
      const v = requireViewSeams(m);
      await v.setSource(new Uint8Array(1_000));
      await m.settle();
      expect(v.firstChunkDrawCount()).toBe(12);
      await v.setSource(new Uint8Array(1_000));
      await m.settle();
      expect(v.firstChunkDrawCount()).toBe(12);
      await m.unmount();
    });

    it('a ready-time setLayerRange wins over the layerRange prop re-sent on a source change (Part C)', async () => {
      // A consumer that resets its range to the new file in its ready handler ends on that range.
      let armed = false;
      let calls = 0;
      let view: ReturnType<typeof requireViewSeams> | null = null;
      const m = await harness.mount(
        {
          ...quiet,
          onReady: () => {
            if (!armed || view === null) return;
            armed = false;
            calls++;
            view.controls().setLayerRange(0, Number.POSITIVE_INFINITY);
          }
        },
        { layerRange: [0, 0] }
      );
      view = requireViewSeams(m, true);
      await view.setSource(new Uint8Array(1_000));
      await m.settle();
      expect(view.firstChunkDrawCount()).toBe(12);
      armed = true;
      await view.setSource(new Uint8Array(1_000));
      await m.settle();
      expect(calls).toBe(1);
      expect(view.firstChunkDrawCount()).toBe(24);
      await m.unmount();
    });

    it('only a new source re-parses: the same source again or a parseOptions change alone does not (re-parse)', async () => {
      let ready = 0;
      const m = await harness.mount({ ...quiet, onReady: () => ready++ });
      if (m.setSource === undefined || m.setParseOptions === undefined) {
        throw new Error('harness must implement setSource and setParseOptions (re-parse)');
      }
      const file = new Uint8Array(1_000);
      await m.setSource(file);
      await m.settle();
      expect(ready).toBe(1);
      await m.setSource(file); // the same array again: nothing changed, so no parse
      await m.settle();
      expect(ready).toBe(1);
      await m.setParseOptions({ dialects: false }); // options apply to the next parse only (#557)
      await m.settle();
      expect(ready).toBe(1);
      await m.setSource(new Uint8Array(1_000));
      await m.settle();
      expect(ready).toBe(2);
      await m.unmount();
    });

    it('a plain Blob through the declarative source prop parses and completes; a new Blob re-parses (#655)', async () => {
      const done: number[] = [];
      const errors: unknown[] = [];
      const m = await harness.mount({
        ...quiet,
        onReady: (segments) => done.push(segments),
        onError: (p) => errors.push(p)
      });
      if (m.setSource === undefined) throw new Error('harness must implement setSource (Blob source)');
      const first = SuiteStubWorker.inputs.length;
      await m.setSource(new Blob([new Uint8Array(1_000)]));
      await m.settle();
      expect(JSON.stringify(done)).toBe('[12]');
      await m.setSource(new Blob([new Uint8Array(2_000)]));
      await m.settle();
      expect(JSON.stringify(done)).toBe('[12,12]');
      expect(errors.length).toBe(0);
      // The worker was handed the Blob itself (a handle), not bytes the component made of it.
      expect(JSON.stringify(SuiteStubWorker.inputs.slice(first).map((i) => i instanceof Blob))).toBe('[true,true]');
      await m.unmount();
    });

    it('the plate prop: the source parses with it, a change re-parses the retained source once, the same value does not (#613)', async () => {
      let ready = 0;
      const m = await harness.mount({ ...quiet, onReady: () => ready++ }, { plate: 1, retainSource: 'copy' });
      if (m.setSource === undefined || m.setPlate === undefined) {
        throw new Error('harness must implement setSource and setPlate (#613)');
      }
      SuiteStubWorker.plates.length = 0;
      await m.setSource(new Uint8Array(1_000));
      await m.settle();
      expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[1]'); // the mount-time plate rides the source's parse
      expect(ready).toBe(1);
      await m.setPlate(2); // no bytes sent: the retained copy is re-parsed
      await m.settle();
      expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[1,2]');
      expect(ready).toBe(2);
      await m.setPlate(2); // unchanged: no parse
      await m.settle();
      expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[1,2]');
      expect(ready).toBe(2);
      await m.setSource(new Uint8Array(1_000)); // a new file keeps the plate the prop holds
      await m.settle();
      expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[1,2,2]');
      await m.unmount();
    });

    // AnyBridge ask 1 (v0.26.0): a consumer needs no queue of its own. Changing the source or the plate while a parse runs
    // cancels it; the last change wins and parses once; no second parse starts while one is open (that is E_BUSY).
    it('source and plate changed during a parse: the last one wins, one parse at a time, no error', async () => {
      let ready = 0;
      const failures: unknown[] = [];
      const m = await harness.mount(
        { ...quiet, onReady: () => ready++, onError: (p) => failures.push(p), onParseError: (p) => failures.push(p) },
        { plate: 0, retainSource: 'copy' }
      );
      if (m.setSource === undefined || m.setPlate === undefined) {
        throw new Error('harness must implement setSource and setPlate (#613)');
      }
      SuiteStubWorker.plates.length = 0;
      SuiteStubWorker.holdParses = true;
      SuiteStubWorker.holdCancels = true; // the worker is slow to acknowledge, so every later change waits on the same cancel
      try {
        await m.setSource(new Uint8Array(1_000)); // starts a parse that stays open
        await m.settle();
        expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[0]');
        expect(SuiteStubWorker.heldCount()).toBe(1);
        await m.setPlate(1); // mid-parse: cancels it, then re-parses the retained source with plate 1
        await m.settle();
        await m.setSource(new Uint8Array(1_000)); // mid-parse again: a new file, which keeps the plate the prop holds
        await m.settle();
        await m.setPlate(2);
        await m.settle();
        await m.setPlate(3);
        await m.settle();
        expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[0]'); // four changes are waiting; none has started
        SuiteStubWorker.finishHeld(); // the cancel is acknowledged: only the last change starts
        await m.settle();
        expect(JSON.stringify(SuiteStubWorker.plates)).toBe('[0,3]');
        expect(SuiteStubWorker.heldCount()).toBe(1);
        SuiteStubWorker.finishHeld();
        await m.settle();
        expect(ready).toBe(1); // only the last change loaded a file
        expect(JSON.stringify(failures)).toBe('[]'); // nothing surfaced as an error (E_BUSY)
      } finally {
        SuiteStubWorker.holdParses = false;
        SuiteStubWorker.holdCancels = false;
        SuiteStubWorker.finishHeld();
        await m.unmount();
      }
    });
  });
}

/** The #611 case needs `onDisclosures` wired; a harness without it fails with this, not a bare diff. */
function requireDisclosuresWired(log: readonly string[]): void {
  if (!log.some((l) => l.startsWith('records '))) {
    throw new Error('harness must implement onDisclosures (#611): no disclosure records reached it');
  }
}

/** The #520 cases need the optional callback wired; a harness without it fails with this, not a bare diff. */
function requireUnsupportedWired(log: readonly string[]): void {
  if (!log.some((l) => l.startsWith('unsupported '))) {
    throw new Error(
      'harness must implement onRendererUnsupported (#520): no renderer-unsupported reached it from a 2D mount'
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------
// #634: every renderer option an adapter passes through reaches the renderer.
// ---------------------------------------------------------------------------------------------------------------

/**
 * The renderer options every adapter passes through untouched: its `rendererOptions` (Vue, React, Svelte, the
 * Web Component), or `renderer` on the lower-level APIs (`useGcodePreview`, `createGcodePreview`,
 * `createPreviewController`). The adapters' own props and attributes cover the rest. Frozen, and checked both
 * ways against the controller's `renderer` type below, so a new option fails to compile until it is listed here,
 * given a probe in {@link runRendererOptionsSuite} and named in the adapters guide.
 */
export const PREVIEW_RENDERER_OPTION_KEYS = Object.freeze([
  'mode',
  'adjacentLayers',
  'ghostOpacity',
  'geometryConcurrency',
  'geometryMemoryBudgetBytes',
  'createGeometryWorker',
  'createRenderer',
  'scheduleFrame',
  'chunksPerTick'
] as const);

/** One of {@link PREVIEW_RENDERER_OPTION_KEYS}. */
export type PreviewRendererOptionKey = (typeof PREVIEW_RENDERER_OPTION_KEYS)[number];

type ControllerRendererOptions = NonNullable<PreviewControllerOptions['renderer']>;
/** The options every adapter exposes as its own prop or attribute, so its `rendererOptions` type omits them. */
type DeclarativeRendererKey =
  | 'buildVolume'
  | 'quality'
  | 'qualityMode'
  | 'progressivePreview'
  | 'cameraMode'
  | 'cameraFov'
  | 'pixelRatio'
  | 'frameContent'
  | 'interactionQuality'
  | 'theme'
  | 'colorMode'
  | 'tube';
type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
// Two-way: a controller option missing from the list, or a listed key the controller lacks, is a compile error.
const rendererOptionKeysMatch: SameKeys<
  PreviewRendererOptionKey,
  Exclude<keyof ControllerRendererOptions, DeclarativeRendererKey>
> = true;
void rendererOptionKeysMatch;

/** What an adapter gives {@link runRendererOptionsSuite}: one preview per call, built from its public surface. */
export interface RendererOptionsHarness {
  /**
   * Mount one preview on a fresh canvas with a {@link SuiteStubWorker}, {@link makeSuiteStubGL} as `createRenderer`
   * and a synchronous `scheduleFrame`, then spread `rendererOptions` LAST into the adapter's own `rendererOptions`
   * (or `renderer`, for a lower-level API), so a probe's values win. Leave every other option at its default:
   * the geometry probes need the default quality, which builds tubes. Pass `ir` on to the worker as
   * `new SuiteStubWorker(undefined, ir)`: a probe that needs a different IR supplies it (default {@link makeTestIR}).
   */
  create(
    rendererOptions: Record<string, unknown>,
    ir?: () => ToolpathIR
  ): Promise<RendererOptionsInstance> | RendererOptionsInstance;
}

export interface RendererOptionsInstance {
  parse(bytes: Uint8Array): Promise<unknown>;
  getState(): GcodePreviewState;
  controls: GcodePreviewControls;
  /** Let microtask round-trips + framework effects settle. */
  settle(): Promise<void>;
  dispose(): Promise<void> | void;
}

/** A probe shows its option reached the renderer. */
interface RendererOptionProbe {
  run(h: RendererOptionsHarness, expect: TestApi['expect']): Promise<void>;
}

/** Mount with `opts`, parse the suite IR and let it settle; the caller reads the instance, then disposes it. */
async function mountAndParse(
  h: RendererOptionsHarness,
  opts: Record<string, unknown>,
  ir?: () => ToolpathIR
): Promise<RendererOptionsInstance> {
  const a = await h.create(opts, ir);
  await a.settle();
  await a.parse(new Uint8Array(1_000));
  await a.settle();
  return a;
}

/**
 * Settle until `done()` (bounded). The 3D renderer loads through a dynamic import, which a cold run (a fresh
 * transform of three.js) can take many ticks to resolve.
 */
async function settleUntil(a: RendererOptionsInstance, done: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !done(); i++) await a.settle();
}

/** Mount and parse with `opts`, then wait for the 3D build to finish (or the renderer to fail). */
async function mountAndBuild3D(
  h: RendererOptionsHarness,
  opts: Record<string, unknown>,
  ir?: () => ToolpathIR
): Promise<RendererOptionsInstance> {
  const a = await mountAndParse(h, opts, ir);
  await settleUntil(a, () => a.getState().activeQuality !== null || a.getState().error !== null);
  return a;
}

/** Route `getContext('2d')` to a context that records the `globalAlpha` of every stroke since the last clear. */
function record2DStrokeAlphas(): { alphas(): number[]; restore(): void } {
  const proto = HTMLCanvasElement.prototype;
  const original = proto.getContext;
  let alphas: number[] = [];
  const ctx = {
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    stroke: () => {
      alphas.push(ctx.globalAlpha);
    },
    clearRect: () => {
      alphas = [];
    }
  };
  proto.getContext = function (this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
    if (id !== '2d') return (original as (...a: unknown[]) => unknown).call(this, id, ...rest);
    return ctx;
  } as unknown as typeof proto.getContext;
  return {
    alphas: () => alphas,
    restore: () => {
      proto.getContext = original;
    }
  };
}

/**
 * The 2D stroke alphas after a parse with `opts` (mode '2d' is added), showing layers 0–1: the top layer is
 * active, so the bottom one is its ghost.
 */
async function strokeAlphas2D(h: RendererOptionsHarness, opts: Record<string, unknown>): Promise<number[]> {
  const rec = record2DStrokeAlphas();
  try {
    const a = await mountAndParse(h, { mode: '2d', ...opts });
    a.controls.setLayerRange(0, 1);
    await a.settle();
    const alphas = [...rec.alphas()];
    await a.dispose();
    return alphas;
  } finally {
    rec.restore();
  }
}

/** How many times a geometry-worker factory ran for a parse with `opts`; the factory throws (serial fallback). */
async function geometryWorkersMade(h: RendererOptionsHarness, opts: Record<string, unknown>): Promise<number> {
  let made = 0;
  const a = await mountAndBuild3D(h, {
    createGeometryWorker: () => {
      made++;
      throw new Error('suite geometry worker: refused (the build falls back to serial)');
    },
    ...opts
  });
  // A count of 0 only means something once the build ran: a renderer that never bound makes no worker either.
  const built = a.getState().activeQuality !== null;
  await a.dispose();
  if (!built) throw new Error('suite: the 3D build never finished, so the worker count proves nothing');
  return made;
}

/** How many frames a 3D build of {@link makeTwoKindTestIR} (two chunks) asks `scheduleFrame` for, with `opts`. */
async function buildFrames(h: RendererOptionsHarness, opts: Record<string, unknown>): Promise<number> {
  let frames = 0;
  const a = await mountAndBuild3D(
    h,
    {
      scheduleFrame: (cb: () => void) => {
        frames++;
        cb();
      },
      ...opts
    },
    makeTwoKindTestIR
  );
  const built = a.getState().activeQuality !== null && a.getState().segmentCount === 13;
  await a.dispose();
  if (!built) throw new Error('suite: the two-kind 3D build never finished, so the frame count proves nothing');
  return frames;
}

// `satisfies` the full key record: a listed option without a probe is a compile error.
const RENDERER_OPTION_PROBES = {
  mode: {
    async run(h, expect) {
      // A 2D mount strokes through a 2D context; the 3D default never asks for one.
      expect((await strokeAlphas2D(h, {})).length).toBeGreaterThan(0);
    }
  },
  adjacentLayers: {
    async run(h, expect) {
      // The default (1) dims the layer below the active one; 0 draws the active layer only, all at full alpha.
      const alphas = await strokeAlphas2D(h, { adjacentLayers: 0 });
      expect(alphas.length).toBeGreaterThan(0);
      expect(alphas.every((x) => x === 1)).toBe(true);
    }
  },
  ghostOpacity: {
    async run(h, expect) {
      // The ghost layer is drawn at the requested opacity (default 0.25).
      expect((await strokeAlphas2D(h, { ghostOpacity: 0.5 })).includes(0.5)).toBe(true);
    }
  },
  geometryConcurrency: {
    async run(h, expect) {
      // A number forces the pool for this small IR ('auto' would stay serial); 'off' makes no worker.
      expect(await geometryWorkersMade(h, { geometryConcurrency: 1 })).toBeGreaterThan(0);
      expect(await geometryWorkersMade(h, { geometryConcurrency: 'off' })).toBe(0);
    }
  },
  geometryMemoryBudgetBytes: {
    async run(h, expect) {
      // The renderer rejects a budget of 0 at construction: a failure to start, in state. Read before any
      // parse, which clears the error. The 3D renderer loads on demand, so allow a few settles.
      const a = await h.create({ geometryMemoryBudgetBytes: 0 });
      await settleUntil(a, () => a.getState().error !== null);
      expect(a.getState().error?.code).toBe('E_RENDERER_LOAD');
      expect(a.getState().error?.message).toBe('geometryMemoryBudgetBytes must be a finite number > 0 (got 0)');
      await a.dispose();
    }
  },
  createGeometryWorker: {
    async run(h, expect) {
      expect(await geometryWorkersMade(h, { geometryConcurrency: 1 })).toBeGreaterThan(0);
      // null is unset: the default factory, which this DOM shim has no Worker for, so the build stays serial.
      const a = await mountAndBuild3D(h, { geometryConcurrency: 1, createGeometryWorker: null });
      expect(a.getState().activeQuality).toBe('tubes');
      expect(a.getState().error).toBeNull();
      expect(a.getState().segmentCount).toBe(12);
      await a.dispose();
    }
  },
  createRenderer: {
    async run(h, expect) {
      let made = 0;
      const a = await mountAndBuild3D(h, {
        createRenderer: (canvas: HTMLCanvasElement) => {
          made++;
          return makeSuiteStubGL(canvas);
        }
      });
      expect(made).toBe(1);
      await a.dispose();
    }
  },
  scheduleFrame: {
    async run(h, expect) {
      let frames = 0;
      const a = await mountAndBuild3D(h, {
        scheduleFrame: (cb: () => void) => {
          frames++;
          cb();
        }
      });
      expect(frames).toBeGreaterThan(0);
      await a.dispose();
    }
  },
  chunksPerTick: {
    async run(h, expect) {
      // Count mode: the two-kind IR is two chunks (extrude + wipe), so one chunk per tick takes one frame more
      // than two per tick. (Unset is time-budget mode, which is not deterministic, so it is not compared.)
      const one = await buildFrames(h, { chunksPerTick: 1 });
      const two = await buildFrames(h, { chunksPerTick: 2 });
      expect(one - two).toBe(1);
    }
  }
} satisfies Record<PreviewRendererOptionKey, RendererOptionProbe>;

/**
 * #634 parity case: each {@link PREVIEW_RENDERER_OPTION_KEYS} option, passed through the adapter, reaches the
 * renderer. Run it once per public surface (the component and the lower-level API).
 */
export function runRendererOptionsSuite(api: TestApi, harness: RendererOptionsHarness): void {
  const { describe, it, expect } = api;
  describe('renderer options reach the renderer (#634)', () => {
    for (const key of PREVIEW_RENDERER_OPTION_KEYS) {
      const probe: RendererOptionProbe = RENDERER_OPTION_PROBES[key];
      it(key, () => probe.run(harness, expect));
    }
  });
}
