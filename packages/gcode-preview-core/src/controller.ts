/**
 * createPreviewController — the framework-neutral engine glue (DD-007 §4.6, phase 5,
 * issue #112): GcodeParseSession (worker parse) + ToolpathRenderer (scene) +
 * createProgressMapper (DD-006), extracted from the Vue composable so every framework
 * adapter is a pure reactivity bridge over ONE implementation.
 *
 * State model: immutable snapshots. Every change replaces `getState()`'s return value
 * and notifies subscribers — exactly what React's useSyncExternalStore, Svelte stores,
 * and Vue reactive mirrors all consume without adaptation. Snapshots carry summaries
 * only (numbers/strings): IR/typed arrays NEVER enter the state model.
 */
import {
  GcodeParseSession,
  CancelledError,
  ParseSessionError,
  type ParseProgress,
  type ParseResult,
  type SessionOptions,
  type WireParseOptions
} from '@chestnutlabs/gcode-parser';
import type {
  BuildVolumeDef,
  CameraMode,
  CameraState,
  CameraView,
  CaptureOptions,
  ColorMode,
  GeometryWorkerLike,
  GLRendererLike,
  PixelRatioOption,
  ProgressPresentationMode,
  ProgressivePreview,
  QualityMode,
  QualityPolicy,
  RenderStats,
  RenderTargetCanvas,
  Theme,
  TubeOptions
} from '@chestnutlabs/gcode-renderer-three';
// Static value imports come from the three-free `./lite` entry only; the main entry is reached through
// import() (bindCanvas, renderStill) so a 2D-only bundle never ships three.js (DD-014 D4).
import {
  CaptureUnsupportedError,
  checkBuildVolume,
  checkCameraFov,
  checkCameraMode,
  checkCameraState,
  checkCameraView,
  checkFrameContent,
  checkInteractionQuality,
  checkPixelRatio,
  checkProgressivePreview,
  checkQualityMode,
  checkRendererMode,
  checkTheme
} from '@chestnutlabs/gcode-renderer-three/lite';
import { LayerView2DRenderer } from './renderer-2d-adapter.js';
import { checkColorMode } from '@chestnutlabs/gcode-renderer-2d';
import type { MoveKindToggle, PreviewRenderer, PreviewRendererEvent, RendererMode } from './renderer-interface.js';
import {
  createProgressMapper,
  computeToolpathTime,
  segmentsCompletedAtTime,
  type Confidence,
  type DialectMetadata,
  type DisclosureRecord,
  type FeatureRoleValue,
  type MachineGeometry,
  type MappedProgress,
  type PlateSummary,
  type ProgressMapper,
  type ProgressObservation,
  type ToolpathIR,
  type ToolpathTime,
  type Warning
} from '@chestnutlabs/toolpath-core';
import { resolveColorMode } from './color-resolve.js';

/** Session/renderer events, re-emitted, plus the controller's own lifecycle events. */
export type PreviewEvent =
  | Exclude<PreviewRendererEvent, { type: 'error' }>
  | ({ type: 'error' } & PreviewError)
  | { type: 'parse-started'; bytes: number }
  | { type: 'parse-progress'; progress: ParseProgress }
  | {
      type: 'parse-complete';
      segments: number;
      layers: number;
      complete: boolean;
      /** Per-field capability confidence (DD-001) — lets consumers gate their own UI honestly (#275/M3). */
      capabilities: Record<string, Confidence>;
      /** Parse warnings (codes/messages), so consumers can surface disclosures without the raw handle. */
      warnings: readonly Warning[];
      /**
       * Slicer-reported metadata (per-tool `filaments`, `filamentUsage`, `printEstimate`, `thumbnails`,
       * `dialects`, whitelisted `raw`) — for a consumer "Slice details" panel without the raw handle
       * (#306/#4). Capability-honest: `undefined` when the file carried none; individual fields are
       * absent (not fabricated) when a slicer didn't emit them. Purge/tower/cost are not parsed.
       */
      metadata: DialectMetadata | undefined;
    }
  | { type: 'parse-cancelled' }
  | ({ type: 'parse-error' } & PreviewError)
  | {
      /**
       * A live-progress observation (or a stale tick) was mapped onto the toolpath (DD-006): the very
       * {@link MappedProgress} that `observeProgress()` / `tickProgress()` return, fired from both, and from the
       * opt-in internal stale tick ({@link PreviewControllerOptions.progressStaleAfterMs}). Not fired by
       * `clearProgress()`; the overlay's hidden state arrives as `progress-presentation-changed`.
       */
      type: 'mapped-progress';
      progress: MappedProgress;
    }
  | {
      /** File-discovered geometry NOT auto-applied because the consumer configured a
       *  volume (DD-005 consumer-wins precedence) — the host decides. */
      type: 'machine-geometry-discovered';
      machine: MachineGeometry;
    };

export interface PreviewControllerOptions {
  /** Custom worker factory (DD-005 slim/custom entries). Default: the batteries worker. */
  createWorker?: SessionOptions['worker'];
  /**
   * What `controls.selectPlate(n)` re-parses (#613). A `Blob` (or `File`) source is always kept (a handle, no copy). Bytes
   * (`Uint8Array` / `ArrayBuffer`) are handed to the worker and detached, so they are kept only on request:
   * `'copy'` keeps one private copy of each byte source (it holds the file's size in memory until the next
   * parse). Unset, `selectPlate` on a byte source resolves `E_NO_RETAINED_SOURCE`.
   */
  retainSource?: 'copy';
  renderer?: {
    /**
     * Renderer implementation (DD-014 D5): `'3d'` (default) is the Three.js renderer; `'2d'` is the
     * low-resource Canvas 2D layer view. The 3D renderer is loaded on demand, so a `'2d'` consumer's
     * bundle never pulls Three.js. 3D-only options below are ignored (and disclosed) in `'2d'`, but they
     * are still checked: {@link createPreviewController} throws `RangeError` for a bad `mode`, `buildVolume`,
     * `qualityMode`, `progressivePreview`, `cameraMode`, `cameraFov`, `pixelRatio`, `frameContent`,
     * `interactionQuality` or `theme`, in every mode, with the 3D renderer's own message.
     */
    mode?: RendererMode;
    buildVolume?: BuildVolumeDef;
    quality?: QualityMode | 'auto';
    /**
     * Fidelity policy (DD-023 §4 D6): 'full' (complete representation, no auto-decimation / no tubes→lines),
     * 'adaptive' (default; capability-aware auto reduction, disclosed), 'fast' (flat lines). Distinct from
     * the geometry `quality` tier. 3D only.
     */
    qualityMode?: QualityPolicy;
    /**
     * During-parse preview presentation (#60 curtain): 'lines' (default, stream the progressive line
     * preview), 'hold' (keep progress events but reveal only the final coloured build — a single clean
     * reveal), or 'off' (no progressive geometry or preview progress; drive your own loading treatment).
     * `parse-progress` events flow in every mode. 3D only.
     */
    progressivePreview?: ProgressivePreview;
    /** Camera projection (#150, DD-009 D3); default 'perspective'. 3D only. */
    cameraMode?: CameraMode;
    /**
     * Perspective lens: vertical field of view in degrees (DD-032 §4.2), default 50. Framing reads it,
     * so the framed content fits at any lens. Must be in [10, 120]: anything else throws `RangeError`
     * from {@link createPreviewController} (never clamped). Kept across canvas rebinds. 3D only.
     */
    cameraFov?: number;
    /**
     * Resting pixel ratio of the interactive canvas (drawing-buffer pixels per CSS pixel). Unset keeps
     * the renderer's own ratio (1). A number in (0, 4], or `'device'`: the display's `devicePixelRatio`
     * capped at 2, followed live as it changes (another monitor, browser zoom). Sharper on HiDPI screens,
     * at a fill cost: a ratio of 2 shades 4× the fragments of 1. Anything else throws `RangeError` from
     * {@link createPreviewController} (never clamped). Interaction quality still reduces it while the
     * camera moves. The default `capture()` size does not change. Kept across canvas rebinds. 3D only.
     */
    pixelRatio?: PixelRatioOption;
    /** Framing target (#306/#6): 'all' extrusion (default) or the printed 'object'. 3D only. */
    frameContent?: 'object' | 'all';
    /** Interaction-aware quality (#306/2, DD-020): 'auto' reduces detail while moving. 3D only. */
    interactionQuality?: 'off' | 'auto';
    colorMode?: ColorMode;
    tube?: TubeOptions;
    /** Bounded declarative theme (#153, DD-009 D4). 3D only. */
    theme?: Theme;
    /** 2D only: preceding "ghost" layers drawn beneath the active one (default 1, floor 0). */
    adjacentLayers?: number;
    /** 2D only: ghost-layer opacity (default 0.25). */
    ghostOpacity?: number;
    /** Parallel tube-geometry build (DD-028). Default `'auto'` (engages a capability+memory-aware pool
     *  for large tube builds in a browser); `'off'` forces the synchronous path. 3D only. */
    geometryConcurrency?: 'auto' | 'off' | number;
    /** Max in-flight tube-geometry bytes for the parallel build (DD-028 memory backpressure). 3D only. */
    geometryMemoryBudgetBytes?: number;
    /**
     * Geometry-worker factory for the parallel tube build (DD-028). Unset (`null` / `undefined`) keeps the
     * default: the batteries-included browser Web Worker when `Worker` exists, none otherwise. Pass
     * `createInlineGeometryWorker` (from `@chestnutlabs/gcode-renderer-three/inline-worker`) on bundlers that can't resolve
     * the default worker URL (esbuild, Rollup). `geometryConcurrency: 'off'` still wins: no worker is made.
     * Anything other than a function or unset throws `TypeError` from {@link createPreviewController}. 3D only.
     */
    createGeometryWorker?: (() => GeometryWorkerLike) | null;
    /** Advanced/test injectables — pass-throughs of the renderer's own contract (3D only). */
    createRenderer?: (canvas: RenderTargetCanvas) => GLRendererLike;
    scheduleFrame?: (cb: () => void) => void;
    chunksPerTick?: number;
  };
  /** Applied to every parse unless overridden per-call. */
  parseDefaults?: WireParseOptions;
  /**
   * Opt-in stale tick for live progress (DD-006 §5). Unset (or `null`): no timer exists and staleness is only
   * recomputed when you call `tickProgress(now)`. A finite number >= 0 (ms): the mapper's `staleAfterMs`
   * (default 10 000), and the controller runs ONE internal interval that calls the mapper's `tick` while
   * observations are arriving, fires a `mapped-progress` event for each tick, and stops once the position is
   * stale (the next observation restarts it). The interval is cleared by `clearProgress()`, a new `parse()`
   * and `dispose()`. Anything else throws `RangeError` from {@link createPreviewController}.
   */
  progressStaleAfterMs?: number | null;
  /**
   * The clock the internal stale tick reads (ms), on the SAME time base as your observations' `timestampMs`.
   * Default `Date.now`. Pass `() => performance.now()` if you stamp observations that way. On the first
   * observation after the tick would start, a clock that disagrees with the observation (it reads more than
   * 5 s behind it, or more than a day ahead) keeps the tick off and records a `progress-clock-mismatch`
   * disclosure in `state.disclosures`, rather than reporting everything stale (or never stale). `null` is the
   * default. Anything but a function throws `RangeError`.
   */
  progressClock?: (() => number) | null;
}

/** An observation may lead the tick clock by this much (ms) before the clocks are judged to differ. */
const PROGRESS_CLOCK_SKEW_MS = 5000;
/** An observation older than this (ms) on the tick clock is judged to be on another time base. */
const PROGRESS_CLOCK_MAX_AGE_MS = 86_400_000;

/** The progress options the controller takes itself, checked up front like the renderer ones. `null` is unset. */
function checkProgressOptions(o: PreviewControllerOptions): void {
  const stale = o.progressStaleAfterMs;
  // `Number.isFinite` is false for a string or an object, so no separate typeof check is needed.
  if (stale != null && !(Number.isFinite(stale) && stale >= 0)) {
    throw new RangeError(`progressStaleAfterMs must be a finite number >= 0 (got ${String(stale)})`);
  }
  const clock = o.progressClock;
  if (clock != null && typeof clock !== 'function') {
    throw new RangeError(`progressClock must be a function returning milliseconds (got ${String(clock)})`);
  }
}

/** `parse()` never rejects from prop/event-driven flows (DD-007 §6): inspect the outcome. */
/**
 * What `parse()` (and a component's `source`) accepts: bytes, which the worker takes over and detaches, or a
 * `Blob` (a `File` is one), which is a handle that stays usable and that `selectPlate` keeps.
 */
export type ParseInput = Uint8Array | ArrayBuffer | Blob;

export type ParseOutcome =
  | { ok: true; result: ParseResult }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled?: false; error: PreviewError };

/**
 * Why the 3D renderer failed, on an `E_RENDERER_LOAD` error:
 * - `'load'`: its code could not be downloaded (offline, or a stale deploy whose chunk now returns 404).
 *   Reloading the page can help.
 * - `'start'`: it was downloaded but could not start, usually because the device or browser has no WebGL.
 *   Read `cause` for the browser's own error. Falling back to `renderer: { mode: '2d' }` helps; reloading doesn't.
 */
export type RendererFailureReason = 'load' | 'start';

/** An error as the preview reports it: on `state.error`, the `error` / `parse-error` events and a failed {@link ParseOutcome}. */
export interface PreviewError {
  /** A stable code such as `E_WORKER_CREATE_FAILED` or `E_RENDERER_LOAD`: match on this, not on `message`. */
  code: string;
  /** Human-readable detail, including the original error's message. */
  message: string;
  /**
   * The original error, when there is one: for example the browser's `SecurityError` behind
   * `E_WORKER_CREATE_FAILED`, or the error the WebGL renderer threw behind `E_RENDERER_LOAD`. For reading, not
   * persisting: it may not survive `structuredClone`, and `structuredClone(state)` throws `DataCloneError` when
   * it can't be cloned. Absent when there is no underlying error.
   */
  cause?: unknown;
  /** Set on `E_RENDERER_LOAD` only. See {@link RendererFailureReason}. */
  reason?: RendererFailureReason;
}

/** Build a {@link PreviewError}, leaving out `cause` / `reason` when they don't apply. */
function previewError(code: string, message: string, cause?: unknown, reason?: RendererFailureReason): PreviewError {
  const e: PreviewError = { code, message };
  if (cause !== undefined) e.cause = cause;
  if (reason !== undefined) e.reason = reason;
  return e;
}

export interface GcodePreviewState {
  parsing: boolean;
  parseProgress: ParseProgress | null;
  /** Summary of the last successful parse — plain numbers/strings, never typed arrays. */
  summary: {
    segments: number;
    layers: number;
    complete: boolean;
    stopReason: string | undefined;
    capabilities: Record<string, Confidence>;
    warnings: number;
  } | null;
  metadata: DialectMetadata | undefined;
  /**
   * The plates of the loaded multi-plate container (`.gcode.3mf`): `list` is every plate found and `parsed` the
   * index into it that this preview shows (the `plate` parse option, `selectPlate(n)`'s `n`). `null` before a
   * parse and for a file without plates. Same data as `metadata.plates`, for a plate picker.
   */
  plates: { list: readonly PlateSummary[]; parsed: number } | null;
  activeQuality: QualityMode | null;
  presentation: ProgressPresentationMode;
  layerCount: number;
  segmentCount: number;
  /**
   * User-presentable disclosure of what the current build leaves out (empty when it draws everything):
   * decimation (3D), then the count of segments skipped for a non-finite coordinate (#518), e.g.
   * `"3 segments with a non-finite coordinate were not drawn."`. Updated on every `buildComplete`.
   */
  disclosure: string;
  /**
   * The same disclosure as structured records (#611), for consumers that write their own (translated)
   * sentence; empty when the build draws everything. In order:
   * - `{ code: 'decimated', params: { every, segments } }`: every `every`-th drawn segment is shown
   *   (layer boundaries kept, travel hidden); `segments` were drawn.
   * - `{ code: 'non-finite-skipped', params: { count } }`: `count` segments with a non-finite
   *   coordinate were not drawn.
   * More codes may be added in a minor release; skip codes you don't know.
   */
  disclosures: readonly DisclosureRecord[];
  /**
   * Estimated total print time in ms (#181), or null before a parse. `timeEstimateSource` says whether
   * it's the slicer's own estimate (`'slicer'`, trustworthy) or a kinematic approximation
   * (`'kinematic'`, constant-velocity, slightly low — disclose when shown).
   */
  totalTimeMs: number | null;
  timeEstimateSource: 'slicer' | 'kinematic' | null;
  /**
   * Which color modes the current file can actually support (DD-031 G6) — the capability-aware list a
   * consumer UI should offer, so it can gray out (and explain) the rest rather than fabricating colors.
   * Empty before a parse / before the renderer is ready. `single`/`tool`/`moveKind` are always present.
   */
  availableColorModes: ColorModeName[];
  /** True when the current file carries retraction/deretraction events the markers can show (DD-031 G6). */
  hasRetractions: boolean;
  /** True when the current file carries M600 color-change boundaries (DD-031 G6). */
  hasColorChanges: boolean;
  error: PreviewError | null;
}

/** The discriminant of {@link ColorMode} — the color-mode identifiers, for capability lists. */
export type ColorModeName = ColorMode['mode'];

/** Every color mode the engine can render, in menu order — the domain `availableColorModes` filters. */
export const ALL_COLOR_MODES: readonly ColorModeName[] = [
  'single',
  'tool',
  'feature',
  'colorChange',
  'filament',
  'feedrate',
  'object',
  'layerHeight',
  'power',
  'moveKind'
];

/**
 * Preview controls. A call made before the renderer is ready (the 3D renderer loads on demand) is queued
 * and replayed in order once it binds. Every control that takes a value core can check (the layer, scrub,
 * lens, pixel-ratio, colour-mode, theme, build-volume, camera, view, quality, progressive-preview, frame-content
 * and interaction-quality controls) throws `RangeError` to the caller at once for a bad one, queued or not,
 * in every mode, with the 3D renderer's own message (its `/lite` checks). A queued call the renderer still
 * rejects when it binds is reported as `state.error` plus an `error` event with code `E_CONTROL_REJECTED`
 * (the message names the control), and the calls queued after it still apply.
 *
 * Scrub and layer-range calls made before a file is shown (before the first parse completes, or while a
 * parse is in flight) apply to the file that parse loads: loading a file does not wipe them. The latest
 * call wins, and a clear (`null`) counts as a call. They wait through a failed, cancelled or superseded
 * parse for the next successful one. A call made once a file is shown applies to that file only: the
 * next file starts with the whole toolpath visible, as before.
 */
export interface GcodePreviewControls {
  /**
   * Show another plate of the loaded multi-plate container (`.gcode.3mf`) without re-sending the file (#613):
   * re-parses the retained source with the last parse options and `plate: n` (an index into
   * `state.plates.list`). It goes through the same last-wins path as `parse()`, so a newer call supersedes
   * it (`{ ok: false, cancelled: true }`), and it costs one plate parse. A `Blob` (or `File`) source is kept
   * automatically; a byte source only with the controller option `retainSource: 'copy'`. With nothing kept
   * it resolves `{ ok: false, error: { code: 'E_NO_RETAINED_SOURCE' } }` and changes nothing. Throws
   * `RangeError` at once for anything but a whole number >= 0.
   */
  selectPlate(plate: number): Promise<ParseOutcome>;
  /**
   * Clip to an inclusive layer range. Throws `RangeError` for a non-number or NaN end (±Infinity is an
   * open end). A call made before a file is shown applies to the file being loaded (see above).
   */
  setLayerRange(startLayer: number, endLayer: number): void;
  /**
   * Cut the toolpath after segment `segIndex` (inclusive); null clears. Throws `RangeError` for NaN. A call
   * made before a file is shown applies to the file being loaded (see above).
   */
  setScrubPosition(segIndex: number | null): void;
  /**
   * Time-based scrub (#181): cut the toolpath at print time `ms` (kinematic axis). null clears the
   * cut. Resolves to a segment-index scrub. A call made before a file is shown (no time axis yet, or a
   * parse in flight) is resolved on the loaded file's own time axis when that parse completes. Throws
   * `RangeError` for a non-number or NaN.
   */
  setScrubTime(ms: number | null): void;
  setKindVisible(kind: MoveKindToggle, visible: boolean): void;
  /**
   * Show/hide a single feature role — e.g. hide `Skirt`/`Brim` to declutter a part preview. Gate the
   * UI on `capabilities.featureRoles === 'known'` (like the feature color mode); a no-op on the 2D
   * renderer and on files without feature annotations. Import `FeatureRole` from `@chestnutlabs/toolpath-core`.
   */
  setFeatureRoleVisible(role: FeatureRoleValue, visible: boolean): void;
  /** Opt-in retraction/deretraction markers (DD-009 D1, #148). Off by default. */
  setShowRetractions(visible: boolean): void;
  setColorMode(mode: ColorMode): boolean;
  setQuality(quality: QualityMode | 'auto'): void;
  /** Set the fidelity policy (DD-023 §4 D6): 'full' | 'adaptive' | 'fast'. 3D only. */
  setQualityMode(mode: QualityPolicy): void;
  /** Set the during-parse preview curtain (#60): 'lines' | 'hold' | 'off'. Applies to the next parse. 3D only. */
  setProgressivePreview(mode: ProgressivePreview): void;
  /** Switch camera projection (#150, DD-009 D3). */
  setCameraMode(mode: CameraMode): void;
  /**
   * Change the perspective lens (DD-032 §4.2), degrees. The camera dollies to keep the framing, without
   * a re-fit and without a `camera-changed` event; while orthographic the lens is remembered and
   * applied on the switch back. Throws `RangeError` synchronously outside [10, 120] (never clamped),
   * even before the 3D renderer has loaded. Kept across canvas rebinds. The 2D renderer discloses
   * this via `renderer-unsupported`.
   */
  setCameraFov(fov: number): void;
  /**
   * Change the resting pixel ratio: a number in (0, 4], or `'device'` (DPR capped at 2, followed live).
   * A gesture in progress keeps its interaction-quality reduction and settles on the new ratio. Throws
   * `RangeError` synchronously otherwise (never clamped), even before the 3D renderer has loaded. Kept
   * across canvas rebinds. The default `capture()` size does not change; pass `width`/`height` for a
   * crisper image. The 2D renderer discloses this via `renderer-unsupported`.
   */
  setPixelRatio(ratio: PixelRatioOption): void;
  /** Snap to a preset orientation — top/front/iso/… (#268). Instant; preserves the projection.
   *  The 2D renderer discloses this via `renderer-unsupported` rather than moving. */
  setView(view: CameraView): void;
  /** Read the current camera as a serializable snapshot (#268), or null before the renderer is ready
   *  / on the 2D renderer (which has no 3D pose). */
  getCameraState(): CameraState | null;
  /**
   * Restore a camera snapshot verbatim (#268) — no re-fit to the current model. Throws `RangeError` at once
   * for a non-finite pose, a `zoom` that is not > 0, or a bad `cameraMode`. 2D discloses.
   */
  setCameraState(state: CameraState): void;
  /**
   * Apply a bounded declarative theme (#153, DD-009 D4). Throws `RangeError` at once (even before the 3D
   * renderer has loaded, and in 2D) for an out-of-range opacity, `gridMajor.every`, light intensity or plate
   * thickness, or an unknown `materialPreset` / `bedSurface.mode`.
   */
  setTheme(theme: Theme): void;
  /**
   * Marks the volume consumer-configured: file-discovered geometry stops auto-applying. Throws `RangeError`
   * at once for a volume the grid cannot draw (even before the 3D renderer has loaded, and in 2D); a rejected
   * volume does not count as configured. A `MachineGeometry` is left to the renderer. `null` or `undefined` does
   * nothing: the current plate stays (there is no "remove the plate" on the toolpath viewer). That differs on
   * purpose from the model viewer, whose `setBuildVolume(null)` removes its plate (DD-031).
   */
  setBuildVolume(def: BuildVolumeDef | MachineGeometry): void;
  /** Show/hide the build-volume wireframe cage independently of the bed/plate (#306/#6). */
  setBuildVolumeCage(visible: boolean): void;
  /** Frame the printed 'object' (excl. skirt/prime) vs 'all' extrusion, and re-frame (#306/#6). */
  setFrameContent(mode: 'object' | 'all'): void;
  /** Interaction-aware quality: 'auto' reduces detail while the camera moves (#306/2, DD-020). */
  setInteractionQuality(mode: 'off' | 'auto'): void;
  frame(): void;
  /**
   * Capture the currently displayed view as an image `Blob` (DD-030 D1) — for a user-selected thumbnail,
   * a large-file fallback, or a screenshot. Rejects with `E_CAPTURE_UNSUPPORTED` before the 3D renderer
   * is ready or on the 2D renderer (which cannot render-to-target). The caller owns the `Blob`.
   */
  capture(opts?: CaptureOptions): Promise<Blob>;
  /**
   * Render diagnostics snapshot (DD-027, DD-031 G1) — backend, WebGL version, GPU (hardware/software),
   * geometry mode, build parallelism + worker count, draw calls, tube-byte budget, and parse/build/
   * first-frame timings — or null before the first render and on the 2D renderer (which produces none).
   * Reachable through the public surface so a diagnostics panel needs no `raw.renderer()`.
   */
  getRenderStats(): RenderStats | null;
  /**
   * Pick the IR segment under a pointer in normalized device coords ([-1, 1], y up), or null (DD-031 G2,
   * #184). Powers source-mapping/inspection UI. The 3D renderer raycasts the toolpath; the 2D renderer
   * returns null (no picking yet). `threshold` widens the hit test (world units).
   */
  pickSegment(ndcX: number, ndcY: number, threshold?: number): number | null;
  /**
   * Capability gate for a color mode against the current file (DD-031 G6) — mirrors
   * {@link GcodePreviewState.availableColorModes} for a one-off query. `false` when the file lacks the
   * channel the mode reads; always `true` before a parse (optimistic, like `setColorMode`).
   */
  isColorModeAvailable(mode: ColorModeName): boolean;
}

export interface PreviewController {
  /** Bind/rebind the renderer to a canvas (null unbinds). Rebinding disposes safely. */
  bindCanvas(canvas: HTMLCanvasElement | null): void;
  /**
   * Parse a file. Event contract: every `parse-started` is followed by exactly one terminal event
   * (`parse-complete`, `parse-error` or `parse-cancelled`). A call superseded by a newer `parse()` is
   * `parse-cancelled` (even if it failed or finished first) and resolves `{ ok: false, cancelled: true }`;
   * a superseded call that never started (it was waiting on the running parse) emits no event.
   */
  parse(input: ParseInput, opts?: WireParseOptions): Promise<ParseOutcome>;
  cancel(): void;
  /** DD-006: map one observation and drive the overlay. Null before a successful parse. */
  observeProgress(obs: ProgressObservation): MappedProgress | null;
  /** Recompute staleness (DD-006 §4.4.3) — call at ~1 Hz while telemetry may go quiet. */
  tickProgress(nowMs: number): MappedProgress | null;
  clearProgress(): void;
  /** Current immutable state snapshot (identity changes on every state change). */
  getState(): GcodePreviewState;
  /**
   * Subscribe to snapshot replacements. Returns the unsubscriber. A subscriber that throws does not
   * stop the other subscribers or change a parse outcome: its error is re-thrown from a microtask.
   */
  onStateChange(cb: (state: GcodePreviewState) => void): () => void;
  controls: GcodePreviewControls;
  /**
   * Escape hatches — the neutral objects themselves (advanced use). `renderer()` returns the active
   * {@link PreviewRenderer} (the 3D `ToolpathRenderer` or the 2D `LayerView2DRenderer`), or null
   * before bind / during the 3D renderer's on-demand load.
   */
  raw: { session: GcodeParseSession; renderer: () => PreviewRenderer | null };
  /** Subscribe to events. Returns the unsubscriber. A throwing subscriber is isolated like {@link onStateChange}'s. */
  onEvent(cb: (e: PreviewEvent) => void): () => void;
  dispose(): void;
}

const INITIAL_STATE: GcodePreviewState = {
  parsing: false,
  parseProgress: null,
  summary: null,
  metadata: undefined,
  plates: null,
  activeQuality: null,
  presentation: 'hidden',
  layerCount: 0,
  segmentCount: 0,
  disclosure: '',
  disclosures: [],
  totalTimeMs: null,
  timeEstimateSource: null,
  availableColorModes: [],
  hasRetractions: false,
  hasColorChanges: false,
  error: null
};

/**
 * The input's size for `parse-started`: a Blob's (File's) `size`, else `byteLength`; 0 when there is none or reading it
 * throws (a null input, a hostile getter). Never throws, so it can run before the parse's try.
 */
function inputSize(input: unknown): number {
  try {
    const n =
      typeof Blob !== 'undefined' && input instanceof Blob
        ? input.size
        : (input as { byteLength?: unknown }).byteLength;
    return typeof n === 'number' ? n : 0;
  } catch {
    return 0;
  }
}

function toBytes(input: Uint8Array | ArrayBuffer): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

/** English ordinal for the decimation disclosure ("every 3rd", not "every 3th"). */
function ordinal(n: number): string {
  const rem100 = n % 100;
  const rem10 = n % 10;
  const suffix =
    rem100 >= 11 && rem100 <= 13 ? 'th' : rem10 === 1 ? 'st' : rem10 === 2 ? 'nd' : rem10 === 3 ? 'rd' : 'th';
  return `${n}${suffix}`;
}

/**
 * Call every subscriber with `value`. A subscriber that throws cannot stop the others or the controller's
 * own work (a parse's outcome, the rest of an event sequence): its error is re-thrown from a microtask, so
 * it surfaces as an uncaught error and is never swallowed.
 */
function notifyAll<T>(subscribers: Set<(value: T) => void>, value: T): void {
  for (const cb of subscribers) {
    try {
      cb(value);
    } catch (err) {
      queueMicrotask(() => {
        throw err;
      });
    }
  }
}

/**
 * The renderer options the 3D renderer would reject, checked up front in EVERY mode (2D included) with the
 * renderer's own rules and messages (`validate.ts`, reached through the three-free `/lite` entry). A bad one
 * throws `RangeError` from the constructor instead of failing the on-demand 3D load later. A volume shaped
 * like a file-discovered `MachineGeometry` (`bed`) is left to the renderer, which reports a bad one as an
 * event instead of throwing.
 *
 * `null` and `undefined` both mean "unset" (the renderer default), as they did before these checks: a Vue
 * prop or Svelte binding can hand over `null` for an option the consumer left empty.
 */
function checkRendererOptions(r: PreviewControllerOptions['renderer']): void {
  if (r == null) return;
  if (r.mode != null) checkRendererMode(r.mode);
  if (r.buildVolume != null && !isDiscoveredVolume(r.buildVolume)) checkBuildVolume(r.buildVolume);
  if (r.qualityMode != null) checkQualityMode(r.qualityMode);
  if (r.progressivePreview != null) checkProgressivePreview(r.progressivePreview);
  if (r.cameraMode != null) checkCameraMode(r.cameraMode);
  if (r.cameraFov != null) checkCameraFov(r.cameraFov);
  if (r.pixelRatio != null) checkPixelRatio(r.pixelRatio);
  if (r.frameContent != null) checkFrameContent(r.frameContent);
  if (r.interactionQuality != null) checkInteractionQuality(r.interactionQuality);
  if (r.createGeometryWorker != null && typeof r.createGeometryWorker !== 'function') {
    throw new TypeError(
      `renderer.createGeometryWorker must be a function or unset (got ${typeof r.createGeometryWorker})`
    );
  }
  // Unconditional: null / undefined are the default theme (checkTheme reads `theme ?? {}`).
  checkTheme(r.theme);
}

/**
 * A `MachineGeometry` (the renderer's setBuildVolume also takes one) rather than a consumer volume. Callers
 * handle `null` first; a non-object reaches `checkBuildVolume` (a `RangeError`), never `'bed' in` (a `TypeError`).
 */
function isDiscoveredVolume(def: BuildVolumeDef | MachineGeometry): def is MachineGeometry {
  return typeof def === 'object' && 'bed' in def;
}

/** A plate index: a whole number >= 0. The one rule behind `selectPlate(n)` and the `plate` parse option (#613). */
function assertPlateIndex(plate: unknown, what: string): asserts plate is number {
  if (!Number.isInteger(plate) || (plate as number) < 0) {
    throw new RangeError(`${what} must be a whole number >= 0 (got ${String(plate)})`);
  }
}

/**
 * A layer index, segment index or print time: any number but NaN (±Infinity is an open end). Checked
 * before anything is stored or queued, so a call made before the renderer is ready throws to its caller.
 */
function checkPosition(control: string, value: unknown): void {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new RangeError(`${control} needs a number that is not NaN (got ${String(value)})`);
  }
}

/**
 * Resolve a print time to a segment-index scrub cut via the kinematic axis (#181). `completed` segments are
 * done, and the renderer's scrub index is INCLUSIVE (draws indices <= it), so the cut is completed - 1
 * (-1 draws nothing: no segment has finished at that time).
 */
function scrubCutAt(axis: ToolpathTime, ms: number): number {
  return segmentsCompletedAtTime(axis.cumulativeMs, ms) - 1;
}

export function createPreviewController(options: PreviewControllerOptions = {}): PreviewController {
  let snapshot: GcodePreviewState = { ...INITIAL_STATE };
  const stateListeners = new Set<(s: GcodePreviewState) => void>();
  const mutate = (patch: Partial<GcodePreviewState>): void => {
    snapshot = { ...snapshot, ...patch };
    notifyAll(stateListeners, snapshot);
  };

  const session = new GcodeParseSession(options.createWorker === undefined ? {} : { worker: options.createWorker });
  // Non-reactive engine state: plain lets — snapshots carry summaries only.
  let renderer: PreviewRenderer | null = null;
  let unbindRendererEvents: (() => void) | null = null;
  let lastIR: ToolpathIR | null = null;
  let timeAxis: ToolpathTime | null = null;
  let lastMachine: MachineGeometry | undefined;
  let mapper: ProgressMapper | null = null;
  checkProgressOptions(options);
  const progressStaleAfterMs: number | undefined = options.progressStaleAfterMs ?? undefined;
  const progressClock: () => number = options.progressClock ?? Date.now;
  // The one internal stale-tick interval (opt-in; null when off, stopped or never started).
  let progressTimer: ReturnType<typeof setInterval> | null = null;
  let progressEpoch = 0;
  // Set while the tick clock disagrees with the observations' timestamps (see progressClock): kept in state.
  let clockMismatch: { record: DisclosureRecord; sentence: string } | null = null;
  // The consumer's requested colour mode, kept so a `filament` request (colour by the file's own filament
  // colours) can be resolved against the parse metadata as each file loads (DD-024 flash fix).
  // Validated up front (a bad `range` / `only` throws a RangeError here), so no renderer ever gets it.
  if (options.renderer?.colorMode !== undefined) checkColorMode(options.renderer.colorMode);
  let requestedColorMode: ColorMode | undefined = options.renderer?.colorMode;
  let lastMetadata: DialectMetadata | undefined;
  // `buildVolume: null` is "no consumer volume", so a bed discovered in a file still applies.
  let consumerVolumeSet = options.renderer?.buildVolume != null;
  // Every renderer option the 3D renderer checks (lens and pixel ratio included), checked here first.
  checkRendererOptions(options.renderer);
  // The lens (DD-032): passed to every 3D renderer this controller binds, so a canvas rebind or renderer
  // reload keeps the last lens the consumer set.
  let cameraFov: number | undefined = options.renderer?.cameraFov ?? undefined;
  // The pixel ratio, kept the same way (passed to every 3D renderer bound).
  let pixelRatio: PixelRatioOption | undefined = options.renderer?.pixelRatio ?? undefined;
  let activeParse: Promise<unknown> | null = null;
  // Bumped by every parse() call: a call that is no longer the newest after an await was superseded (#529).
  let parseGen = 0;
  let resizeObserver: { disconnect(): void } | null = null;
  let windowResize: (() => void) | null = null;
  let disposed = false;
  // The 3D renderer is loaded on demand (DD-014: a 2D-only bundle never pulls Three.js), so binding
  // can resolve asynchronously. `bindGen` invalidates a slow load superseded by rebind/dispose;
  // `pendingOps` replays control calls made before the renderer is ready.
  let bindGen = 0;
  // Each queued call keeps its control name, so a call the renderer rejects on replay is reported by name.
  const pendingOps: Array<{ control: string; run: (r: PreviewRenderer) => void }> = [];
  // Scrub and layer-range calls made before a file is shown (no file yet, or a parse in flight). A renderer
  // resets its clipping when it is given a new IR, so these would be lost if they reached it first. The
  // latest request of each kind wins (null, a clear, is a request too); the IR the next successful parse
  // applies consumes them. A failed, cancelled or superseded parse leaves them for the next one.
  let requestedRange: { start: number; end: number } | null = null;
  let requestedScrub: { kind: 'segment'; seg: number | null } | { kind: 'time'; ms: number } | null = null;
  // True from a parse's start until its file takes the requests above (or it fails or is cancelled). Not
  // `snapshot.parsing`: that stays true through the parse-complete emit and its state changes, so a call a
  // listener makes there would be kept for the NEXT file too.
  let awaitingFile = false;
  /** A call made now is for the incoming file: there is no file yet, or one is loading. */
  const forIncomingFile = (): boolean => lastIR === null || awaitingFile;
  const withRenderer = (control: string, fn: (r: PreviewRenderer) => void): void => {
    if (renderer !== null) fn(renderer);
    else pendingOps.push({ control, run: fn });
  };

  const listeners = new Set<(e: PreviewEvent) => void>();
  const emit = (e: PreviewEvent): void => notifyAll(listeners, e);

  function onRendererEvent(e: PreviewRendererEvent): void {
    if (e.type === 'buildComplete') {
      const decimated =
        e.decimationApplied > 1
          ? `Showing every ${ordinal(e.decimationApplied)} drawn segment (layer boundaries kept); ` +
            `travel hidden. ${e.segments.toLocaleString()} segments drawn.`
          : '';
      // #518: segments a renderer skipped for an Infinity/NaN coordinate (2D: x/y; 3D: x/y/z), named by count.
      const skipped = e.skippedNonFinite ?? 0;
      const nonFinite =
        skipped > 0
          ? skipped === 1
            ? '1 segment with a non-finite coordinate was not drawn.'
            : `${skipped.toLocaleString()} segments with a non-finite coordinate were not drawn.`
          : '';
      const disclosures: DisclosureRecord[] = [];
      if (e.decimationApplied > 1) {
        disclosures.push({ code: 'decimated', params: { every: e.decimationApplied, segments: e.segments } });
      }
      if (skipped > 0) disclosures.push({ code: 'non-finite-skipped', params: { count: skipped } });
      if (clockMismatch !== null) disclosures.push(clockMismatch.record);
      const buildSentence = decimated !== '' && nonFinite !== '' ? `${decimated} ${nonFinite}` : decimated + nonFinite;
      mutate({
        activeQuality: e.quality,
        disclosure: clockMismatch === null ? buildSentence : joinSentences(buildSentence, clockMismatch.sentence),
        disclosures
      });
    } else if (e.type === 'qualityFallback') {
      mutate({ activeQuality: e.to });
    } else if (e.type === 'progress-presentation-changed') {
      mutate({ presentation: e.mode });
    } else if (e.type === 'error') {
      mutate({ error: { code: e.code, message: e.message } });
    }
    emit(e);
  }

  const joinSentences = (a: string, b: string): string => (a === '' ? b : `${a} ${b}`);

  function stopProgressTick(): void {
    if (progressTimer !== null) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
  }

  /** Remove the clock-mismatch disclosure from state (the tick stopped, restarted fine, or the file changed). */
  function dropClockMismatch(): void {
    if (clockMismatch === null) return;
    const dropped = clockMismatch;
    clockMismatch = null;
    mutate({
      disclosures: snapshot.disclosures.filter((r) => r !== dropped.record),
      disclosure:
        snapshot.disclosure === dropped.sentence ? '' : snapshot.disclosure.replace(` ${dropped.sentence}`, '')
    });
  }

  /** Hand a mapped position to the overlay and to listeners (observe, tick and the internal tick all end here). */
  function publishProgress(mapped: MappedProgress): void {
    renderer?.setProgress(mapped);
    emit({ type: 'mapped-progress', progress: mapped });
  }

  /**
   * After an observation: start the internal stale tick (once) when it is opted into. The clock is checked
   * against this observation first; a mismatch keeps the tick off and records a disclosure instead.
   */
  function startProgressTick(obs: ProgressObservation, owner: ProgressMapper): void {
    // (observeProgress returns before this when a listener disposed the controller.)
    if (progressStaleAfterMs === undefined || progressTimer !== null) return;
    const skew = progressClock() - obs.timestampMs;
    if (!(skew >= -PROGRESS_CLOCK_SKEW_MS && skew <= PROGRESS_CLOCK_MAX_AGE_MS)) {
      if (clockMismatch === null) {
        const off = Number.isFinite(skew) ? Math.round(skew) : 'unknown';
        const sentence =
          `Progress timestamps are not on the progressClock time base (clock minus timestamp: ${off} ms); ` +
          'the automatic stale tick is off.';
        clockMismatch = { record: { code: 'progress-clock-mismatch', params: { skewMs: off } }, sentence };
        mutate({
          disclosures: [...snapshot.disclosures, clockMismatch.record],
          disclosure: joinSentences(snapshot.disclosure, sentence)
        });
      }
      return;
    }
    dropClockMismatch();
    const period = Math.min(1000, Math.max(250, progressStaleAfterMs / 4));
    // Bound to the mapper it started on. Every place that replaces or drops the mapper (parse() before it
    // swaps, dispose()) stops the tick first, so the timer never outlives `owner` and needs no identity check.
    progressTimer = setInterval(() => {
      const mapped = owner.tick(progressClock());
      publishProgress(mapped);
      if (mapped.stale && owner.tick(progressClock()).stale) stopProgressTick();
    }, period);
  }

  function disposeRenderer(): void {
    unbindRendererEvents?.();
    unbindRendererEvents = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (windowResize !== null && typeof window !== 'undefined') {
      window.removeEventListener('resize', windowResize);
      windowResize = null;
    }
    renderer?.dispose();
    renderer = null;
  }

  function fitToCanvas(canvas: HTMLCanvasElement): void {
    const w = canvas.clientWidth || canvas.width || 1;
    const h = canvas.clientHeight || canvas.height || 1;
    renderer?.resize(w, h);
  }

  /** Wire a freshly-constructed renderer: events, sizing, replay of IR + queued control ops. */
  function applyRendererReady(canvas: HTMLCanvasElement, r: PreviewRenderer): void {
    renderer = r;
    unbindRendererEvents = r.onEvent(onRendererEvent);
    // Sizing (§4.2): explicit initial fit; ResizeObserver where available; window-resize
    // fallback because observers may never fire in embedded panes.
    fitToCanvas(canvas);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => fitToCanvas(canvas));
      ro.observe(canvas);
      resizeObserver = ro;
    }
    if (typeof window !== 'undefined') {
      windowResize = () => fitToCanvas(canvas);
      window.addEventListener('resize', windowResize);
    }
    if (lastIR !== null) {
      r.setIR(lastIR);
      // DD-005 consumer-wins: only auto-apply file geometry when the consumer set no volume.
      if (lastMachine !== undefined && !consumerVolumeSet) r.setBuildVolume(lastMachine);
    }
    // setIR can emit synchronously (2D `renderer-unsupported`, or a 3D build on a synchronous scheduleFrame),
    // so a subscriber may already have rebound or disposed: then leave the queue to the new renderer.
    if (renderer !== r) return;
    // Replay control calls made during the (async) load, in order. The queue is taken first, so a rebind
    // never replays a call twice. A call the renderer rejects (e.g. a theme opacity outside [0, 1]) is
    // reported as E_CONTROL_REJECTED and the rest still apply: the renderer IS bound, so it is neither
    // a load failure nor a reason to drop later calls. A subscriber may dispose or rebind mid-replay (an
    // `error` listener, or a renderer event): then `r` is no longer the bound renderer, so stop rather
    // than drive a disposed one (dispose() also unbinds, so this covers it). Checked after every call, the
    // last one included, so neither the remaining calls nor the counts below come from the stale renderer.
    // The new renderer, if any, does its own wiring; the calls not yet run are dropped.
    for (const op of pendingOps.splice(0)) {
      try {
        op.run(r);
      } catch (err) {
        const error = previewError(
          'E_CONTROL_REJECTED',
          `${op.control} rejected: ${err instanceof Error ? err.message : String(err)}`,
          err
        );
        mutate({ error });
        emit({ type: 'error', ...error });
      }
      if (renderer !== r) return;
    }
    if (lastIR !== null) {
      mutate({ layerCount: r.layerCount, segmentCount: r.segmentCount });
      // The renderer bound after a parse already completed (on-demand 3D load) — refresh capability
      // state so a UI that mounted pre-render still gets accurate available-mode data (DD-031 G6).
      refreshCapabilityState();
    }
  }

  function bindCanvas(canvas: HTMLCanvasElement | null): void {
    if (disposed) return;
    disposeRenderer();
    if (canvas === null) return;
    const gen = ++bindGen;
    const r = options.renderer ?? {};
    if ((r.mode ?? '3d') === '2d') {
      // The 2D renderer is a static (three-free) import — construct synchronously.
      applyRendererReady(
        canvas,
        new LayerView2DRenderer(canvas, {
          colorMode: resolveColorMode(requestedColorMode, lastMetadata, lastIR),
          adjacentLayers: r.adjacentLayers,
          ghostOpacity: r.ghostOpacity
        })
      );
      return;
    }
    // 3D: load Three.js on demand so a 2D-only bundle never ships it (DD-014 D4).
    import('@chestnutlabs/gcode-renderer-three')
      .then((mod) => {
        if (disposed || gen !== bindGen) return; // superseded by a rebind/dispose during the load
        const r3d: PreviewRenderer = new mod.ToolpathRenderer({
          canvas,
          buildVolume: r.buildVolume,
          quality: r.quality ?? 'auto',
          // An unset (`null`) option reaches the renderer as `undefined`: its own checks treat only `undefined`
          // as unset (the rest already default a `null` with `??` or a truthiness test).
          qualityMode: r.qualityMode ?? undefined,
          progressivePreview: r.progressivePreview ?? undefined,
          cameraMode: r.cameraMode ?? undefined,
          cameraFov,
          ...(pixelRatio !== undefined ? { pixelRatio } : {}),
          frameContent: r.frameContent,
          interactionQuality: r.interactionQuality,
          colorMode: resolveColorMode(requestedColorMode, lastMetadata, lastIR),
          tube: r.tube,
          theme: r.theme,
          createRenderer: r.createRenderer,
          scheduleFrame: r.scheduleFrame,
          chunksPerTick: r.chunksPerTick,
          // DD-028: parallel tube build. Default to the batteries-included browser Web Worker in a
          // browser; Node/headless (no `Worker`) stays synchronous. A consumer can force `'off'`.
          geometryConcurrency: r.geometryConcurrency,
          geometryMemoryBudgetBytes: r.geometryMemoryBudgetBytes,
          ...(typeof navigator !== 'undefined' && Number.isFinite(navigator.hardwareConcurrency)
            ? { coreBudget: navigator.hardwareConcurrency }
            : {}),
          // A consumer factory (e.g. createInlineGeometryWorker, #634) wins over the browser default; an
          // unset (`null`) one falls back to it. 'off' makes no worker either way.
          ...(r.geometryConcurrency !== 'off' && (r.createGeometryWorker != null || typeof Worker !== 'undefined')
            ? { createGeometryWorker: r.createGeometryWorker ?? mod.createBrowserGeometryWorker }
            : {})
        });
        applyRendererReady(canvas, r3d);
      }, rendererFailed('load'))
      // Anything that throws once the code is here (constructing the renderer and its WebGL context, or
      // binding it) is a failure to start, not to load.
      .catch(rendererFailed('start'));

    function rendererFailed(reason: RendererFailureReason): (err: unknown) => void {
      return (err) => {
        if (disposed || gen !== bindGen) return;
        const error = previewError('E_RENDERER_LOAD', err instanceof Error ? err.message : String(err), err, reason);
        mutate({ error });
        emit({ type: 'error', ...error });
      };
    }
  }

  const offProgress = session.onProgress((p) => {
    mutate({ parseProgress: p });
    emit({ type: 'parse-progress', progress: p });
    // DD-029 staged progress: the parser's own phase maps to the preparation stage — `parsing` carries
    // the real byte fraction; `finalizing` (where dialect annotation settles) surfaces as `classifying`.
    // The renderer emits the later `building-geometry`/`preparing-gpu`/`ready` stages (forwarded below).
    const fraction = p.totalBytes > 0 ? p.bytesProcessed / p.totalBytes : undefined;
    emit({ type: 'stage', stage: p.phase === 'finalizing' ? 'classifying' : 'parsing', progress: fraction });
  });
  const offPartial = session.onPartial((slice) => {
    renderer?.appendPartial(slice);
  });

  // #613: what selectPlate re-parses. A File or Blob is a handle (free to keep); bytes are kept only as an opt-in private
  // copy (`retainSource: 'copy'`), because the worker takes the caller's buffer. The last parse options always.
  let retained: Blob | Uint8Array | null = null;
  let lastParseOpts: WireParseOptions | undefined;

  function parse(input: ParseInput, opts?: WireParseOptions): Promise<ParseOutcome> {
    if (!disposed) {
      lastParseOpts = opts;
      if (typeof Blob !== 'undefined' && input instanceof Blob) retained = input;
      else if (options.retainSource === 'copy' && (input instanceof Uint8Array || input instanceof ArrayBuffer)) {
        // An already-used (detached) buffer cannot be copied: keep nothing and let runParse report E_POST_FAILED.
        try {
          retained = toBytes(input).slice();
        } catch {
          retained = null;
        }
      } else retained = null;
    }
    return runParse(input, opts);
  }

  function selectPlate(plate: number): Promise<ParseOutcome> {
    assertPlateIndex(plate, 'the plate passed to selectPlate');
    if (disposed) return runParse(new Uint8Array(0));
    const source = retained;
    if (source === null) {
      return Promise.resolve({
        ok: false,
        error: previewError(
          'E_NO_RETAINED_SOURCE',
          "selectPlate has no source to re-parse: pass a File or Blob, or create the preview with retainSource: 'copy' for bytes"
        )
      });
    }
    lastParseOpts = { ...lastParseOpts, plate };
    // The worker takes (detaches) the buffer it is given, so a byte source goes in as a fresh copy.
    return runParse(source instanceof Uint8Array ? source.slice() : source, lastParseOpts);
  }

  async function runParse(input: ParseInput, opts?: WireParseOptions): Promise<ParseOutcome> {
    if (disposed) return { ok: false, error: { code: 'E_DISPOSED', message: 'preview disposed' } };
    const gen = ++parseGen;
    // Set before the wait below: a parse started while another is still settling (a parse-complete handler
    // calling parse()) owns the calls made in the same tick, which would otherwise reach the outgoing file.
    awaitingFile = true;
    if (snapshot.parsing) {
      // §5: parse-during-parse cancels then restarts (session semantics preserved).
      session.cancel();
      await activeParse?.catch(() => undefined);
      // #529: several calls can wait on the same running parse (a; b; c in one tick). Only the newest may
      // start; an older one was superseded before it began, so it reports cancelled (no event: it never ran).
      if (gen !== parseGen || disposed) return { ok: false, cancelled: true };
    }
    mutate({ parsing: true, parseProgress: null, error: null });
    stopProgressTick();
    dropClockMismatch();
    const bytes = inputSize(input);
    emit({ type: 'parse-started', bytes });
    // Everything after parse-started runs inside the try: a synchronous throw (a null input, a hostile
    // getter) still ends in exactly one terminal event, and the finally resets `parsing`.
    let run: Promise<ParseResult> | null = null;
    try {
      if (typeof input !== 'object' || input === null) {
        throw new TypeError(`parse input must be a Uint8Array, ArrayBuffer or Blob (got ${String(input)})`);
      }
      const wire = { ...options.parseDefaults, ...opts };
      // A bad `plate` ends like a bad input does (parse-error, `{ ok: false }`), never a throw: the adapters
      // call this from watchers and effects, where a throw would be uncaught. null/unset = no plate asked for.
      if (wire.plate != null) {
        try {
          assertPlateIndex(wire.plate, 'the plate parse option');
        } catch (cause) {
          throw new ParseSessionError(
            'E_PARSE_OPTION',
            cause instanceof Error ? cause.message : String(cause),
            undefined,
            { cause }
          );
        }
      }
      let toSend: Uint8Array | Blob;
      if (!(input instanceof ArrayBuffer)) toSend = input;
      else {
        // An already-used (detached) buffer cannot be viewed: report it as the post failure it is, as for a Uint8Array.
        try {
          toSend = toBytes(input);
        } catch (cause) {
          throw new ParseSessionError(
            'E_POST_FAILED',
            `could not send the parse to the worker: ${cause instanceof Error ? cause.message : String(cause)}`,
            undefined,
            { cause }
          );
        }
      }
      run = session.parse(toSend, wire);
      activeParse = run;
      const result = await run;
      // #529: a newer parse() was issued while this one ran (its cancel can lose the race to completion).
      // Its result is for a file the caller has replaced: never apply it.
      if (gen !== parseGen) throw new CancelledError('superseded by a newer parse');
      lastIR = result.ir;
      lastMetadata = result.metadata;
      lastMachine = result.metadata?.machine;
      // An observation that arrived during this parse started a tick bound to the OLD mapper. Stop it before
      // the swap: left running it would keep ticking the old mapper, and the first observation on the new
      // mapper would find a timer and not start one.
      stopProgressTick();
      mapper = createProgressMapper(
        result.ir,
        progressStaleAfterMs === undefined
          ? { fileSizeBytes: bytes }
          : { fileSizeBytes: bytes, staleAfterMs: progressStaleAfterMs }
      );
      // Time axis (#181): prefer the slicer's own estimate (#183) for the total; the kinematic axis
      // always backs time-scrub. `hasUnknownFeedrate` means the kinematic total is a lower bound.
      timeAxis = computeToolpathTime(result.ir);
      const axis = timeAxis;
      const slicerSeconds = result.metadata?.printEstimate?.seconds;
      const totalTimeMs = slicerSeconds !== undefined ? slicerSeconds * 1000 : timeAxis.totalMs;
      const timeEstimateSource: 'slicer' | 'kinematic' = slicerSeconds !== undefined ? 'slicer' : 'kinematic';
      const counts =
        renderer !== null
          ? { layerCount: renderer.layerCount, segmentCount: renderer.segmentCount }
          : { layerCount: result.ir.layers.length, segmentCount: result.ir.segments.count };
      if (renderer !== null) {
        // Resolve a `filament` colour request against THIS file's metadata BEFORE the build, so the first
        // visible pass is already coloured from the source's own filament colours — no neutral-then-recolor
        // flash (DD-024). A pass-through mode is unchanged.
        if (requestedColorMode?.mode === 'filament') {
          renderer.setColorMode(resolveColorMode(requestedColorMode, result.metadata, result.ir) as ColorMode);
        }
        renderer.setIR(result.ir);
      }
      // Re-apply the scrub / layer-range requests made for this file, after its setIR reset the clipping.
      // An unbound renderer queues them behind the earlier calls, so they replay after its own setIR.
      const range = requestedRange;
      const scrub = requestedScrub;
      requestedRange = null;
      requestedScrub = null;
      // This file is shown from here on: a call a parse-complete or state listener makes is for it only.
      awaitingFile = false;
      if (range !== null) withRenderer('setLayerRange', (r) => r.setLayerRange(range.start, range.end));
      if (scrub !== null) {
        const cut = scrub.kind === 'segment' ? scrub.seg : scrubCutAt(axis, scrub.ms);
        withRenderer(scrub.kind === 'segment' ? 'setScrubPosition' : 'setScrubTime', (r) => r.setScrubPosition(cut));
      }
      mutate({
        summary: {
          segments: result.ir.segments.count,
          layers: result.ir.layers.length,
          complete: result.ir.header.complete,
          stopReason: result.stats.stopReason?.code,
          capabilities: { ...result.ir.header.capabilities },
          warnings: result.ir.header.warnings.length
        },
        metadata: result.metadata,
        plates: result.metadata?.plates ?? null,
        presentation: 'hidden',
        totalTimeMs,
        timeEstimateSource,
        ...(renderer !== null ? { layerCount: renderer.layerCount, segmentCount: renderer.segmentCount } : counts)
      });
      // DD-005 consumer-wins precedence: a consumer-configured volume blocks auto-apply.
      if (lastMachine !== undefined) {
        if (consumerVolumeSet) emit({ type: 'machine-geometry-discovered', machine: lastMachine });
        else renderer?.setBuildVolume(lastMachine);
      }
      emit({
        type: 'parse-complete',
        segments: result.ir.segments.count,
        layers: result.ir.layers.length,
        complete: result.ir.header.complete,
        capabilities: { ...result.ir.header.capabilities },
        warnings: result.ir.header.warnings,
        metadata: result.metadata
      });
      // DD-031 G6: populate the capability-aware state (available color modes, retraction/color-change
      // presence) now the renderer holds this file's IR. No-op if the (async 3D) renderer isn't ready
      // yet — applyRendererReady refreshes it when the renderer binds.
      refreshCapabilityState();
      return { ok: true, result };
    } catch (err) {
      // #529: a superseded run is cancelled whatever way it settled (a worker error or crash that beat the
      // cancel included): its failure belongs to a file the caller already replaced.
      if (err instanceof CancelledError || gen !== parseGen) {
        emit({ type: 'parse-cancelled' });
        return { ok: false, cancelled: true };
      }
      // The original error: a ParseSessionError carries it on `cause` (e.g. the browser's SecurityError behind
      // E_WORKER_CREATE_FAILED); anything else thrown here is itself the original.
      const error =
        err instanceof ParseSessionError
          ? previewError(err.code, err.message, err.cause)
          : previewError('E_UNKNOWN', err instanceof Error ? err.message : String(err), err);
      mutate({ error });
      emit({ type: 'parse-error', ...error });
      return { ok: false, error };
    } finally {
      // A failed or cancelled parse brings no file. A superseded one leaves the flag to the newer parse
      // (#531), which is still loading; a state listener below may also have started one.
      if (gen === parseGen) awaitingFile = false;
      mutate({ parsing: false, parseProgress: null });
      if (activeParse === run) activeParse = null;
    }
  }

  // DD-031 G6: refresh the capability-aware state a consumer UI reads to offer/explain controls
  // (available color modes, retraction/color-change presence). Derived from the renderer, which owns
  // the honest IR capability gates. No-op until the renderer is bound and has the IR.
  function refreshCapabilityState(): void {
    if (renderer === null) return;
    const r = renderer;
    mutate({
      availableColorModes: ALL_COLOR_MODES.filter((m) => r.isColorModeAvailable(m)),
      hasRetractions: r.hasRetractions,
      hasColorChanges: r.hasColorChanges
    });
  }

  const controls: GcodePreviewControls = {
    selectPlate,
    // Controls queue when the (async) renderer isn't ready yet, then replay in order on bind.
    setLayerRange: (a, b) => {
      checkPosition('setLayerRange startLayer', a);
      checkPosition('setLayerRange endLayer', b);
      requestedRange = forIncomingFile() ? { start: a, end: b } : null;
      withRenderer('setLayerRange', (r) => r.setLayerRange(a, b));
    },
    setScrubPosition: (s) => {
      if (s !== null) checkPosition('setScrubPosition', s);
      requestedScrub = forIncomingFile() ? { kind: 'segment', seg: s } : null;
      withRenderer('setScrubPosition', (r) => r.setScrubPosition(s));
    },
    setScrubTime: (ms) => {
      if (ms !== null) checkPosition('setScrubTime', ms);
      requestedScrub = forIncomingFile() ? (ms === null ? { kind: 'segment', seg: null } : { kind: 'time', ms }) : null;
      if (ms === null) {
        withRenderer('setScrubTime', (r) => r.setScrubPosition(null));
        return;
      }
      // Before a successful parse there is no time axis: the request waits for the file (recorded above).
      if (timeAxis === null) return;
      const cut = scrubCutAt(timeAxis, ms);
      withRenderer('setScrubTime', (r) => r.setScrubPosition(cut));
    },
    setKindVisible: (k, v) => withRenderer('setKindVisible', (r) => r.setKindVisible(k, v)),
    setFeatureRoleVisible: (role, v) =>
      withRenderer('setFeatureRoleVisible', (r) => r.setFeatureRoleVisible?.(role, v)),
    setShowRetractions: (v) => withRenderer('setShowRetractions', (r) => r.setShowRetractions(v)),
    // Availability is IR/renderer-dependent; before the renderer is ready we optimistically queue
    // and report true (the mode applies once bound). Callers can re-check after `parse-complete`.
    setColorMode: (m) => {
      // Synchronous, before anything is stored or queued: a bad mode throws here, the previous mode stays
      // in effect, and nothing reaches a renderer bound later.
      checkColorMode(m);
      // Remember the request so a `filament` mode re-resolves per file; resolve it against the current
      // metadata before handing the concrete mode to the renderer (DD-024).
      requestedColorMode = m;
      const resolved = (resolveColorMode(m, lastMetadata, lastIR) ?? m) as ColorMode;
      if (renderer !== null) return renderer.setColorMode(resolved);
      pendingOps.push({ control: 'setColorMode', run: (r) => r.setColorMode(resolved) });
      return true;
    },
    setQuality: (q) => withRenderer('setQuality', (r) => r.setQuality(q)),
    // The checks below run synchronously, before anything is stored or queued (as for setCameraFov): a call
    // made before the on-demand 3D load throws to its caller, not later as E_CONTROL_REJECTED.
    setQualityMode: (m) => {
      checkQualityMode(m);
      withRenderer('setQualityMode', (r) => r.setQualityMode(m));
    },
    setProgressivePreview: (m) => {
      checkProgressivePreview(m);
      withRenderer('setProgressivePreview', (r) => r.setProgressivePreview(m));
    },
    setCameraMode: (m) => {
      checkCameraMode(m);
      withRenderer('setCameraMode', (r) => r.setCameraMode(m));
    },
    setCameraFov: (fov) => {
      checkCameraFov(fov);
      cameraFov = fov;
      withRenderer('setCameraFov', (r) => r.setCameraFov?.(fov));
    },
    setPixelRatio: (ratio) => {
      checkPixelRatio(ratio);
      pixelRatio = ratio;
      withRenderer('setPixelRatio', (r) => r.setPixelRatio?.(ratio));
    },
    setView: (v) => {
      checkCameraView(v);
      withRenderer('setView', (r) => r.setView(v));
    },
    // Returns a value, so it can't queue: before the renderer is ready (or on 2D) there is no pose → null.
    getCameraState: () => (renderer !== null ? renderer.getCameraState() : null),
    capture: (opts) =>
      renderer !== null && typeof renderer.capture === 'function'
        ? renderer.capture(opts)
        : Promise.reject(new CaptureUnsupportedError('capture unavailable: renderer not ready or unsupported')),
    // Value-returning queries can't queue: before the renderer is ready they answer honestly
    // (null diagnostics/pick; optimistic color-mode availability, re-checkable after parse-complete).
    getRenderStats: () => (renderer !== null ? renderer.getRenderStats() : null),
    pickSegment: (ndcX, ndcY, threshold) => (renderer !== null ? renderer.pickSegment(ndcX, ndcY, threshold) : null),
    isColorModeAvailable: (mode) => (renderer !== null ? renderer.isColorModeAvailable(mode) : true),
    setCameraState: (s) => {
      checkCameraState(s);
      withRenderer('setCameraState', (r) => r.setCameraState(s));
    },
    setTheme: (t) => {
      checkTheme(t);
      withRenderer('setTheme', (r) => r.setTheme(t));
    },
    setBuildVolume: (def) => {
      // Unset (`null` / `undefined`, e.g. a Vue prop or Svelte binding cleared): nothing to apply, and it does
      // not count as a consumer volume. Before these checks the renderer threw a TypeError (`'bed' in null`).
      if (def == null) return;
      // A bad volume throws before it counts as consumer-set, so a later discovered bed still applies.
      if (!isDiscoveredVolume(def)) checkBuildVolume(def);
      consumerVolumeSet = true;
      withRenderer('setBuildVolume', (r) => r.setBuildVolume(def));
    },
    setBuildVolumeCage: (v) => withRenderer('setBuildVolumeCage', (r) => r.setBuildVolumeCage(v)),
    // Unset (`null` / `undefined`) is the default, as before these checks (a stored unset value framed all
    // and never reduced detail), so a Vue watcher or Svelte reactive statement that clears it keeps working.
    setFrameContent: (m) => {
      const mode = m ?? 'all';
      checkFrameContent(mode);
      withRenderer('setFrameContent', (r) => r.setFrameContent(mode));
    },
    setInteractionQuality: (m) => {
      const mode = m ?? 'off';
      checkInteractionQuality(mode);
      withRenderer('setInteractionQuality', (r) => r.setInteractionQuality(mode));
    },
    frame: () => withRenderer('frame', (r) => r.frame())
  };

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    session.cancel();
    stopProgressTick();
    offProgress();
    offPartial();
    session.dispose();
    // No queue clear: once disposed, nothing replays it (bindCanvas and an in-flight 3D load both return).
    disposeRenderer();
    lastIR = null;
    retained = null;
    timeAxis = null;
    mapper = null;
    listeners.clear();
    stateListeners.clear();
  }

  return {
    bindCanvas,
    parse,
    cancel: () => session.cancel(),
    observeProgress: (obs) => {
      if (mapper === null) return null;
      const epoch = progressEpoch;
      const mapped = mapper.observe(obs);
      publishProgress(mapped);
      // A listener can dispose() synchronously (a Web Component calling el.remove()); dispose() cleared the
      // mapper and stopped the tick, so starting one now would leave an orphan timer.
      if (disposed || epoch !== progressEpoch) return mapped;
      // A running tick has no clock to check a stamp-less observation against, and the mapper stops going
      // stale without a timestamp: end the tick (a later valid observation restarts it).
      if (!Number.isFinite(obs.timestampMs)) stopProgressTick();
      startProgressTick(obs, mapper);
      return mapped;
    },
    tickProgress: (nowMs) => {
      if (mapper === null) return null;
      const mapped = mapper.tick(nowMs);
      publishProgress(mapped);
      return mapped;
    },
    clearProgress: () => {
      stopProgressTick();
      progressEpoch++;
      dropClockMismatch();
      mapper?.reset();
      renderer?.setProgress(null);
      mutate({ presentation: 'hidden' });
    },
    getState: () => snapshot,
    onStateChange: (cb) => {
      stateListeners.add(cb);
      return () => stateListeners.delete(cb);
    },
    controls,
    raw: { session, renderer: () => renderer },
    onEvent: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose
  };
}
