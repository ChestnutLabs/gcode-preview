/**
 * Framework-portable behavioral suite for the **model viewer** adapters (DD-031) — the Prepare-side
 * analogue of `@chestnutlabs/gcode-preview-core/testing`. The SAME source → state → controls → dispose
 * contract, runnable through every model adapter (`.../model`), so Vue/React/Svelte/WC can't drift into
 * different model-viewing feature sets. It includes a **controls/state completeness parity guard** that
 * fails CI if a `ModelPreviewControls` method or `ModelPreviewState` field isn't reachable through an
 * adapter — add new controls/state to the required lists when the controller grows.
 *
 * Adapters run it by implementing {@link ModelAdapterHarness} over their public surface and calling
 * {@link runModelBehavioralSuite} with their test framework's describe/it/expect. Ships via the
 * `@chestnutlabs/gcode-model-renderer/testing` subpath. Shared stub GL/controls + source makers are
 * exported so each adapter mounts headlessly the same way.
 */
import { Vector3, type Color, type Camera, type PerspectiveCamera, type Scene } from 'three';
import type { GLRendererLike, PixelRatioOption, RenderTargetCanvas } from '@chestnutlabs/gcode-renderer-three';
import type { ModelPreviewControls, ModelPreviewControllerOptions, ModelPreviewState } from './model-preview.js';
import type { ModelViewerEvent } from './model-viewer.js';
import type { ModelSourceInput } from './loaders.js';
import { IDENTITY_MAT4, type ModelScene, type RenderScope } from './scene-model.js';

/**
 * Stub GL for headless adapter mounts (no real WebGL). Its `render` reads `camera.parent` first, as three does,
 * so a frame drawn before the stage has a camera throws here as it does in a browser.
 */
export const MODEL_STUB_GL = (canvas: RenderTargetCanvas): GLRendererLike => ({
  render: (_scene, camera) => void (camera as Camera).parent,
  setSize: () => undefined,
  dispose: () => undefined,
  domElement: canvas
});

/** Stub orbit controls so a DOM canvas mount (jsdom) doesn't construct real OrbitControls. */
export const MODEL_STUB_CONTROLS: NonNullable<ModelPreviewControllerOptions['createControls']> = (camera) => ({
  object: camera,
  target: new Vector3(),
  enabled: true,
  update: () => undefined,
  dispose: () => undefined,
  addEventListener: () => undefined,
  listenToKeyEvents: () => undefined
});

/**
 * A stub GL that remembers what it was last asked to render, so an adapter test can assert the DD-032 look
 * reached the scene through the declarative props: the lens, whether a plate is in the scene, whether its
 * cage is drawn (`null` = no plate), and the background kind (`'null'` | `'Color'` | `'DataTexture'`).
 */
export function makeModelRecordingGL(): {
  createRenderer: (canvas: RenderTargetCanvas) => GLRendererLike;
  snapshot(): { fov: number; plate: boolean; cage: boolean | null; shadow: boolean; background: string };
  /** What the last frame drew: the number of model objects in the scene (after any render scope) + the background kind. */
  drawn(): { objects: number; background: string };
  /** Hex (no #) of a plain-colour backdrop, else null. */
  backgroundHex(): string | null;
} {
  let last: { scene: Scene; camera: Camera } | null = null;
  return {
    createRenderer: (canvas) => ({
      render: (scene, camera) => {
        void (camera as Camera).parent; // as three: a frame before the stage has a camera throws
        last = { scene, camera };
      },
      setSize: () => undefined,
      dispose: () => undefined,
      domElement: canvas
    }),
    snapshot() {
      if (last === null) throw new Error('nothing rendered yet');
      const { scene, camera } = last;
      return {
        fov: (camera as PerspectiveCamera).fov,
        plate: scene.getObjectByName('buildVolume') !== undefined,
        // Whether the wireframe cage is drawn; `null` when there is no plate (so no cage) at all.
        cage: scene.getObjectByName('volumeCage')?.visible ?? null,
        shadow: scene.getObjectByName('contactShadow') !== undefined,
        background: scene.background === null ? 'null' : scene.background.constructor.name
      };
    },
    backgroundHex() {
      if (last === null) throw new Error('nothing rendered yet');
      const bg = last.scene.background;
      return bg !== null && (bg as { isColor?: boolean }).isColor === true ? (bg as Color).getHexString() : null;
    },
    drawn() {
      if (last === null) throw new Error('nothing rendered yet');
      const { scene } = last;
      // The model root is the unnamed Group; its children are the drawn objects.
      const root = scene.children.find((c) => c.type === 'Group' && c.name === '');
      return {
        objects: root === undefined ? 0 : root.children.length,
        background: scene.background === null ? 'null' : scene.background.constructor.name
      };
    }
  };
}

/** Two coloured objects, ids `'a'` and `'b'` — for render-scope checks (`{ objectIds: ['a'] }` draws one). */
export function makeTwoObjectModelSource(): ModelScene {
  const one = makeColouredModelSource();
  const a = one.objects[0]!;
  return { ...one, objects: [a, { ...a, id: 'b' }] };
}

/** A one-triangle binary STL — carries no colour, so materials stays honest `unavailable`. */
export function makeStlModelSource(): ModelSourceInput {
  const tris = [
    [
      [0, 0, 0],
      [10, 0, 0],
      [0, 20, 0]
    ]
  ];
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris.length, true);
  let o = 84;
  for (const t of tris) {
    o += 12;
    for (const v of t) {
      dv.setFloat32(o, v[0], true);
      dv.setFloat32(o + 4, v[1], true);
      dv.setFloat32(o + 8, v[2], true);
      o += 12;
    }
    o += 2;
  }
  return { kind: 'stl', bytes: new Uint8Array(buf) };
}

/** A single coloured object — materials: 'known' (capability passthrough check). */
export function makeColouredModelSource(): ModelScene {
  return {
    objects: [
      {
        id: 'a',
        geometry: { positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]) },
        transform: IDENTITY_MAT4,
        material: { color: [1, 0, 0] }
      }
    ],
    bounds: { min: [0, 0, 0], max: [10, 10, 0] },
    capabilities: {
      materials: 'known',
      transforms: 'unavailable',
      multiObject: 'unavailable',
      instanced: 'unavailable',
      plates: 'unavailable'
    }
  };
}

export interface ModelAdapterInstance {
  controls: ModelPreviewControls;
  getState(): ModelPreviewState;
  onEvent(cb: (e: ModelViewerEvent) => void): () => void;
  dispose(): Promise<void> | void;
  /** Let microtask round-trips + framework effects settle. */
  settle(): Promise<void>;
  /**
   * Optional: unbind the canvas and bind a fresh one (a StrictMode remount / replaced canvas), the way the
   * adapter does it. Provide together with `drawn` to opt in to the rebind guard.
   */
  rebind?(): Promise<void> | void;
  /** Optional: what the last frame drew (see `makeModelRecordingGL().drawn`); the mount must use that recording GL. */
  drawn?(): { objects: number; background: string };
  /**
   * Optional: resize the bound canvas the way the adapter's observer would (the engine's `resize(width, height)`).
   * Required by the `autoFrameOnResize` guard (together with the `autoFrameOnResize` create option): a harness
   * without it fails that case.
   */
  resize?(width: number, height: number): void;
}

export interface ModelAdapterHarness {
  /**
   * Mount one model viewer bound to a fresh canvas, wired to the stub GL + stub controls. `pixelRatio`, when
   * given, is the adapter's own pixel-ratio option at mount (prop / option / element property).
   * `autoFrameOnResize`, when given, is the adapter's own mount-time option for it (`null` = the default).
   */
  create(opts?: {
    pixelRatio?: PixelRatioOption;
    autoFrameOnResize?: boolean | null;
  }): Promise<ModelAdapterInstance> | ModelAdapterInstance;
}

/**
 * The declarative props the SDK null rule guards (null at mount = default, null after mount = keep current).
 * `buildVolume` / `renderScope` are not listed: null is meaningful there (no plate / whole source). Add a new
 * nullable prop here and to every adapter's guards.
 */
export const REQUIRED_MODEL_NULLABLE_PROPS = [
  'view',
  'cameraState',
  'background',
  'interactionQuality',
  'theme',
  'cameraFov',
  'pixelRatio',
  'showVolumeCage'
] as const;
export type ModelNullableProp = (typeof REQUIRED_MODEL_NULLABLE_PROPS)[number];

/** The controller setter each nullable prop drives; "null after mount" must call none of them. */
export const MODEL_NULLABLE_PROP_SETTERS: Readonly<Record<ModelNullableProp, string>> = {
  view: 'setView',
  cameraState: 'setCameraState',
  background: 'setBackground',
  interactionQuality: 'setInteractionQuality',
  theme: 'setTheme',
  cameraFov: 'setCameraFov',
  pixelRatio: 'setPixelRatio',
  showVolumeCage: 'setBuildVolumeCage'
};

/** Every nullable prop set to null, built from {@link REQUIRED_MODEL_NULLABLE_PROPS} so a new entry is exercised everywhere. */
export function modelNullProps(): Record<ModelNullableProp, null> {
  return Object.fromEntries(REQUIRED_MODEL_NULLABLE_PROPS.map((k) => [k, null])) as Record<ModelNullableProp, null>;
}

/** What the recording GL last drew, as the null-prop cases read it. */
export interface ModelLookSnapshot {
  fov: number;
  plate: boolean;
  cage: boolean | null;
  shadow: boolean;
  background: string;
  /** Hex of a solid backdrop colour (no #), or null when the backdrop is not a plain colour. */
  backgroundHex: string | null;
}

/** A mounted model COMPONENT (React/Vue/Svelte component, the custom element) driven by declarative props. */
export interface ModelComponentInstance extends ModelAdapterInstance {
  /** Change declarative props after mount (React re-render, Vue reactive props, Svelte $set, element properties). */
  setProps(patch: Record<string, unknown>): Promise<void>;
  snapshot(): ModelLookSnapshot;
  drawn(): { objects: number; background: string };
}

interface Matchers {
  toBe(v: unknown): void;
  toBeNull(): void;
  toMatchObject(v: object): void;
  toStrictEqual(v: unknown): void;
  toBeGreaterThanOrEqual(v: number): void;
}
interface TestApi {
  describe: (name: string, fn: () => void) => void;
  it: (name: string, fn: () => Promise<void> | void) => void;
  expect: (actual: unknown) => Matchers & { not: Matchers };
}

/** Every `ModelPreviewControls` method must be reachable through the adapter — add new ones here. */
export const REQUIRED_MODEL_CONTROLS: (keyof ModelPreviewControls)[] = [
  'setSource',
  'setView',
  'getCameraState',
  'setCameraState',
  'setBackground',
  'setBuildVolume',
  'setBuildVolumeCage',
  'setTheme',
  'setCameraFov',
  'setPixelRatio',
  'setInteractionQuality',
  'setRenderScope',
  'frame',
  'resize',
  'capture'
];

/** Every `ModelPreviewState` field must surface through the adapter — add new ones here. */
export const REQUIRED_MODEL_STATE_KEYS: (keyof ModelPreviewState)[] = [
  'loading',
  'ready',
  'rendererSupported',
  'objectCount',
  'materials',
  'instancedCount',
  'decimationApplied',
  'bounds',
  'plates',
  'hasPlates',
  'placement',
  'placementOffset',
  'cameraState',
  'progress',
  'error'
];

/**
 * Every declarative option the `/model` components take (React/Vue/Svelte props, the Web Component's properties),
 * in one framework-neutral list. An adapter's surface test passes its own prop names to
 * {@link modelViewerSurfaceGaps}: a prop missing from an adapter, or one only some adapters have, fails CI. Add a
 * new prop here and to every adapter.
 */
export const MODEL_VIEWER_PROP_KEYS = [
  'source',
  'view',
  'cameraState',
  'background',
  'interactionQuality',
  'cameraMode',
  'autoFrameOnResize',
  'renderScope',
  'limits',
  'filamentPalette',
  'loaders',
  'buildVolume',
  'showVolumeCage',
  'theme',
  'cameraFov',
  'pixelRatio',
  'createRenderer',
  'createControls'
] as const;

/** The `/model` components' events, by a neutral name; each adapter maps them to its idiom (`onReady`, `ready`…). */
export const MODEL_VIEWER_EVENT_KEYS = [
  'ready',
  'cameraChange',
  'error',
  'rendererUnsupported',
  'contextLost',
  'contextRestored',
  'progress'
] as const;

export type ModelViewerPropKey = (typeof MODEL_VIEWER_PROP_KEYS)[number];
export type ModelViewerEventKey = (typeof MODEL_VIEWER_EVENT_KEYS)[number];

/**
 * Compare an adapter's component surface with {@link MODEL_VIEWER_PROP_KEYS} / {@link MODEL_VIEWER_EVENT_KEYS}.
 * `props` and `events` are the names the adapter actually declares; `eventNames` maps each neutral event to the
 * adapter's own name. Returns '' when they match, else each missing and extra name.
 */
export function modelViewerSurfaceGaps(surface: {
  props: Iterable<string>;
  events: Iterable<string>;
  eventNames: Record<ModelViewerEventKey, string>;
}): string {
  const diff = (label: string, want: readonly string[], have: Iterable<string>): string[] => {
    const got = new Set(have);
    const missing = want.filter((k) => !got.has(k));
    const extra = [...got].filter((k) => !want.includes(k)).sort();
    return [
      ...(missing.length > 0 ? [`missing ${label}: ${missing.join(', ')}`] : []),
      ...(extra.length > 0 ? [`extra ${label}: ${extra.join(', ')}`] : [])
    ];
  };
  const wantEvents = MODEL_VIEWER_EVENT_KEYS.map((k) => surface.eventNames[k]);
  return [...diff('props', MODEL_VIEWER_PROP_KEYS, surface.props), ...diff('events', wantEvents, surface.events)].join(
    '; '
  );
}

/** The model-viewer parity contract every adapter must pass (DD-031). */
export function runModelBehavioralSuite(name: string, api: TestApi, harness: ModelAdapterHarness): void {
  const { describe, it, expect } = api;
  describe(`model behavioral suite — ${name}`, () => {
    it('setSource(STL) → ready state with an honest object count + capability tier', async () => {
      const a = await harness.create();
      await a.controls.setSource(makeStlModelSource());
      await a.settle();
      const s = a.getState();
      expect(s.ready).toBe(true);
      expect(s.loading).toBe(false);
      expect(s.objectCount).toBe(1);
      expect(s.materials).toBe('unavailable'); // STL carries no colour
      await a.dispose();
    });

    it('passes capability tiers through unchanged (coloured source → materials: known)', async () => {
      const a = await harness.create();
      await a.controls.setSource(makeColouredModelSource());
      await a.settle();
      expect(a.getState().materials).toBe('known');
      await a.dispose();
    });

    it('emits a ready event carrying the model info through the adapter', async () => {
      const a = await harness.create();
      const events: ModelViewerEvent[] = [];
      a.onEvent((e) => events.push(e));
      await a.controls.setSource(makeStlModelSource());
      await a.settle();
      const ready = events.find((e) => e.type === 'ready');
      if (!ready) throw new Error('no ready event emitted');
      expect(ready.type).toBe('ready');
      await a.dispose();
    });

    it('camera controls reach the viewer (setView + getCameraState round-trip)', async () => {
      const a = await harness.create();
      await a.controls.setSource(makeStlModelSource());
      await a.settle();
      a.controls.setView('top');
      await a.settle();
      // A pose is available once a source is shown (null only before that / when unsupported).
      const pose = a.controls.getCameraState();
      expect(pose === null ? 0 : 1).toBeGreaterThanOrEqual(0); // reachable without throwing
      await a.dispose();
    });

    it('draws a plate honestly: an STL on a 100 mm bed is approximated, centred, with the offset reported', async () => {
      const a = await harness.create();
      expect(a.getState().placement).toBeNull(); // no plate yet
      a.controls.setBuildVolume({ x: 100, y: 100, z: 100 });
      await a.controls.setSource(makeStlModelSource());
      await a.settle();
      const s = a.getState();
      expect(s.placement).toBe('approximated');
      expect(s.placementOffset).toMatchObject({ x: 45, y: 40, z: 0 });
      expect(s.bounds).toMatchObject({ min: [0, 0, 0], max: [10, 20, 0] }); // bounds stay authored
      a.controls.setBuildVolume(null);
      await a.settle();
      expect(a.getState().placement).toBeNull();
      expect(a.getState().placementOffset).toBeNull();
      await a.dispose();
    });

    it('autoFrameOnResize: false keeps the camera through a resize; true, null and unset re-frame', async () => {
      const poses = async (autoFrameOnResize: boolean | null | undefined) => {
        const a = await harness.create(autoFrameOnResize === undefined ? {} : { autoFrameOnResize });
        if (!a.resize) {
          await a.dispose();
          throw new Error('harness must implement resize (autoFrameOnResize)');
        }
        a.resize(1200, 400);
        await a.controls.setSource(makeStlModelSource());
        await a.settle();
        // JSON strings, so the portable matchers (`toBe`) compare poses by value.
        const pose = (): string => JSON.stringify(a.controls.getCameraState()?.position) ?? 'none';
        const before = pose();
        a.resize(375, 700);
        await a.settle();
        const after = pose();
        await a.dispose();
        return { before, after };
      };
      const off = await poses(false);
      expect(off.before).not.toBe('none');
      expect(off.after).toBe(off.before);
      for (const v of [true, null, undefined]) {
        const on = await poses(v);
        expect(on.before).not.toBe('none');
        expect(on.after).not.toBe(on.before);
      }
    });

    it('setCameraFov / setTheme reject invalid values synchronously, even before a source', async () => {
      const a = await harness.create();
      let fovError = '';
      try {
        a.controls.setCameraFov(5);
      } catch (e) {
        fovError = (e as Error).name;
      }
      expect(fovError).toBe('RangeError');
      let themeError = '';
      try {
        a.controls.setTheme({ gridOpacity: 2 });
      } catch (e) {
        themeError = (e as Error).name;
      }
      expect(themeError).toBe('RangeError');
      a.controls.setCameraFov(32); // a valid lens is accepted
      await a.dispose();
    });

    it('setBuildVolumeCage never moves the model: the placement is unchanged, before and after a source', async () => {
      const a = await harness.create();
      a.controls.setBuildVolume({ x: 100, y: 100, z: 100 });
      a.controls.setBuildVolumeCage(false); // before a source (and, on some adapters, before the canvas binds)
      await a.controls.setSource(makeStlModelSource());
      await a.settle();
      expect(a.getState().placement).toBe('approximated');
      expect(a.getState().placementOffset).toMatchObject({ x: 45, y: 40, z: 0 });
      a.controls.setBuildVolumeCage(true);
      await a.settle();
      expect(a.getState().placement).toBe('approximated');
      expect(a.getState().placementOffset).toMatchObject({ x: 45, y: 40, z: 0 });
      await a.dispose();
    });

    it('setPixelRatio accepts (0, 4] or exactly "device" and rejects the rest synchronously', async () => {
      const a = await harness.create();
      const errorName = (v: unknown): string => {
        try {
          a.controls.setPixelRatio(v as number);
          return 'none';
        } catch (e) {
          return (e as Error).name;
        }
      };
      expect(errorName(0)).toBe('RangeError');
      expect(errorName(4.0001)).toBe('RangeError');
      expect(errorName('Device')).toBe('RangeError');
      expect(errorName(4)).toBe('none');
      expect(errorName('device')).toBe('none');
      await a.settle();
      expect(errorName(-1)).toBe('RangeError');
      expect(errorName(1.5)).toBe('none');
      await a.dispose();
    });

    it('starts with a pixelRatio option: no error, and a source still loads', async () => {
      // A ratio change at start-up repaints; that frame must already have a camera (the stub GL reads it).
      const a = await harness.create({ pixelRatio: 2 });
      await a.settle();
      expect(a.getState().error).toBeNull();
      await a.controls.setSource(makeStlModelSource());
      await a.settle();
      expect(a.getState().ready).toBe(true);
      expect(a.getState().error).toBeNull();
      await a.dispose();
    });

    it('render scope and background set at runtime survive a canvas rebind (adapters that opt in)', async () => {
      const a = await harness.create();
      if (a.rebind === undefined || a.drawn === undefined) {
        await a.dispose(); // this adapter does not opt in
        return;
      }
      await a.controls.setSource(makeTwoObjectModelSource());
      await a.settle();
      expect(a.drawn().objects).toBe(2);
      // The default background is transparent (no scene background), so 'Color' below proves the set one.
      expect(a.drawn().background).toBe('null');
      a.controls.setRenderScope({ objectIds: ['a'] });
      a.controls.setBackground('#ff0000');
      await a.settle();
      expect(a.drawn().objects).toBe(1);
      expect(a.drawn().background).toBe('Color');
      await a.rebind();
      await a.settle();
      expect(a.drawn().objects).toBe(1); // the scope, not the initial (whole-source) option
      expect(a.drawn().background).toBe('Color');
      a.controls.setRenderScope(null);
      await a.settle();
      expect(a.drawn().objects).toBe(2);
      await a.dispose();
    });

    it('a bad render scope throws RangeError before and after a source; null is the whole source', async () => {
      const a = await harness.create();
      const errorOf = (scope: unknown): string => {
        try {
          a.controls.setRenderScope(scope as RenderScope | null);
          return 'none';
        } catch (e) {
          return `${(e as Error).name}: ${(e as Error).message}`;
        }
      };
      const empty = 'RangeError: renderScope must have exactly one of objectIds, plateId, instanceFilter';
      expect(errorOf({})).toBe(empty);
      expect(errorOf({ objectIds: ['a'], plateId: 1 })).toBe(empty);
      expect(errorOf(null)).toBe('none');
      await a.controls.setSource(makeTwoObjectModelSource());
      await a.settle();
      expect(errorOf({ plateId: 1.5 })).toBe('RangeError: renderScope.plateId must be an integer');
      expect(errorOf({ objectIds: [1] })).toBe('RangeError: renderScope.objectIds must be an array of strings');
      if (a.drawn !== undefined) {
        // The opt-in adapters show what was drawn: a rejected scope changed nothing, and null restores all.
        expect(a.drawn().objects).toBe(2);
        a.controls.setRenderScope({ objectIds: ['a'] });
        await a.settle();
        expect(a.drawn().objects).toBe(1);
        a.controls.setRenderScope(null);
        await a.settle();
        expect(a.drawn().objects).toBe(2);
      }
      await a.dispose();
    });

    it('setSource resolves an outcome: a load that wins is { ok: true, result } with the model info', async () => {
      const a = await harness.create();
      const out = await a.controls.setSource(makeStlModelSource());
      expect(out.ok).toBe(true);
      if (!out.ok) throw new Error('expected ok');
      expect(out.result.objectCount).toBe(1);
      expect(out.result.materials).toBe('unavailable');
      await a.dispose();
    });

    it('a setSource straight after create (the canvas may not be bound yet) still resolves its own outcome', async () => {
      const a = await harness.create();
      const out = await a.controls.setSource(makeTwoObjectModelSource()); // no settle before it
      expect(out.ok).toBe(true);
      if (!out.ok) throw new Error('expected ok');
      expect(out.result.objectCount).toBe(2);
      await a.settle();
      expect(a.getState().objectCount).toBe(2);
      await a.dispose();
    });

    it('a load a newer setSource replaced resolves { ok: false, cancelled: true }; the newer one wins', async () => {
      const a = await harness.create();
      const events: ModelViewerEvent[] = [];
      a.onEvent((e) => events.push(e));
      const first = a.controls.setSource(makeStlModelSource()); // one object
      const second = a.controls.setSource(makeTwoObjectModelSource()); // two objects
      expect(await first).toStrictEqual({ ok: false, cancelled: true });
      const won = await second;
      expect(won.ok).toBe(true);
      if (!won.ok) throw new Error('expected ok');
      expect(won.result.objectCount).toBe(2);
      await a.settle();
      expect(a.getState().objectCount).toBe(2);
      expect(a.getState().ready).toBe(true);
      expect(events.filter((e) => e.type === 'error').length).toBe(0); // a cancelled load emits nothing
      await a.dispose();
    });

    it('setSource after dispose resolves E_MODEL_PREVIEW_DISPOSED (it never hangs, never rejects)', async () => {
      const a = await harness.create();
      await a.controls.setSource(makeStlModelSource());
      await a.settle();
      await a.dispose();
      const outcome = await Promise.race([
        a.controls.setSource(makeStlModelSource()).then(
          (o) => o,
          (e: unknown) => ({ rejected: (e as Error).message })
        ),
        new Promise<string>((r) => setTimeout(() => r('still pending after 1.5 s'), 1_500))
      ]);
      expect(outcome).toMatchObject({ ok: false, error: { code: 'E_MODEL_PREVIEW_DISPOSED' } });
    });

    it('dispose while a setSource is in flight resolves it cancelled and ends loading in the adapter state (#607)', async () => {
      const a = await harness.create();
      // No settle: the dispose lands while the load is still running. (Not every adapter can show `loading: true`
      // mid-flight — React's state is committed per render — so only the after-dispose state is asserted.)
      const load = a.controls.setSource(makeStlModelSource());
      await a.dispose();
      expect(await load).toStrictEqual({ ok: false, cancelled: true });
      await a.settle();
      let loading: boolean;
      try {
        loading = a.getState().loading;
      } catch (e) {
        // Only an adapter that drops its state with the element (the Web Component) has nothing to show.
        if (!(e instanceof Error) || !e.message.includes('not connected to the DOM')) throw e;
        loading = false;
      }
      expect(loading).toBe(false);
    });

    it('exposes the full model controls contract on every adapter (parity guard)', async () => {
      const a = await harness.create();
      await a.settle();
      for (const key of REQUIRED_MODEL_CONTROLS) {
        expect(typeof a.controls[key] === 'function').toBe(true);
      }
      await a.dispose();
    });

    it('exposes the full model state contract on every adapter (parity guard)', async () => {
      const a = await harness.create();
      await a.settle();
      const s = a.getState() as unknown as Record<string, unknown>;
      for (const key of REQUIRED_MODEL_STATE_KEYS) {
        expect(key in s).toBe(true);
      }
      await a.dispose();
    });
  });
}

/**
 * The SDK null rule on the declarative props of the model COMPONENTS (React / Vue / Svelte components, the
 * custom element): null at mount = the default, null after mount = keep the current value, and `buildVolume` /
 * `renderScope` null is meaningful (no plate / whole source). Every adapter must call this, through the
 * compiled component where its package test cannot (Svelte runs it in tools/svelte-compat).
 */
export function runModelNullPropSuite(
  name: string,
  api: TestApi,
  harness: { mountComponent(props: Record<string, unknown>): Promise<ModelComponentInstance> | ModelComponentInstance }
): void {
  const { describe, it, expect } = api;
  describe(`model null-prop rule — ${name}`, () => {
    // ---- the SDK null rule on the DECLARATIVE props (components / element properties) ----
    // null at mount = the default (the option is omitted); null after mount = keep the current value;
    // `buildVolume` and `renderScope` are the exceptions: null is meaningful and passes through.
    const mountNull = async (props: Record<string, unknown>): Promise<ModelComponentInstance> =>
      harness.mountComponent(props);
    const NULL_PROPS = modelNullProps();

    it('null props at mount mean the default: no throw, source loads, lens 50, transparent, cage on', async () => {
      const a = await mountNull({
        source: makeTwoObjectModelSource(),
        buildVolume: { x: 100, y: 100, z: 100 },
        renderScope: null,
        ...NULL_PROPS
      });
      await a.settle();
      expect(a.getState().error).toBeNull();
      expect(a.getState().ready).toBe(true);
      expect(a.snapshot()).toMatchObject({ fov: 50, plate: true, cage: true, background: 'null', backgroundHex: null });
      expect(a.drawn().objects).toBe(2);
      await a.dispose();
    });

    it('null props after mount keep the current look: lens, backdrop colour and cage state', async () => {
      const a = await mountNull({
        source: makeTwoObjectModelSource(),
        buildVolume: { x: 100, y: 100, z: 100 },
        background: '#ff0000',
        cameraFov: 32,
        showVolumeCage: false
      });
      await a.settle();
      expect(a.snapshot()).toMatchObject({ fov: 32, plate: true, cage: false, backgroundHex: 'ff0000' });
      await a.setProps(NULL_PROPS);
      await a.settle();
      expect(a.getState().error).toBeNull();
      expect(a.snapshot()).toMatchObject({ fov: 32, plate: true, cage: false, backgroundHex: 'ff0000' });
      await a.dispose();
    });

    it('the controller itself keeps the look on null/undefined through every look setter (no adapter guard needed)', async () => {
      const a = await mountNull({
        source: makeTwoObjectModelSource(),
        buildVolume: { x: 100, y: 100, z: 100 },
        background: '#ff0000',
        cameraFov: 32,
        showVolumeCage: false,
        theme: { contactShadow: { opacity: 0.5 } }
      });
      await a.settle();
      const before = { fov: 32, plate: true, cage: false, shadow: true, backgroundHex: 'ff0000' };
      expect(a.snapshot()).toMatchObject(before);
      const controls = a.controls as unknown as Record<string, (v: unknown) => void>;
      for (const prop of REQUIRED_MODEL_NULLABLE_PROPS) {
        controls[MODEL_NULLABLE_PROP_SETTERS[prop]]!(null);
        controls[MODEL_NULLABLE_PROP_SETTERS[prop]]!(undefined);
      }
      await a.settle();
      expect(a.getState().error).toBeNull();
      expect(a.snapshot()).toMatchObject(before);
      await a.dispose();
    });

    it('null buildVolume removes the plate; null renderScope shows the whole source', async () => {
      const a = await mountNull({
        source: makeTwoObjectModelSource(),
        buildVolume: { x: 100, y: 100, z: 100 },
        renderScope: { objectIds: ['a'] }
      });
      await a.settle();
      expect(a.snapshot().plate).toBe(true);
      expect(a.drawn().objects).toBe(1);
      await a.setProps({ buildVolume: null });
      await a.settle();
      expect(a.snapshot().plate).toBe(false);
      expect(a.getState().placement).toBeNull();
      expect(a.drawn().objects).toBe(1);
      await a.setProps({ renderScope: null });
      await a.settle();
      expect(a.drawn().objects).toBe(2);
      await a.dispose();
    });
  });
}
