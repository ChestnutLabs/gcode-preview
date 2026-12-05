/**
 * ToolpathRenderer — scene, lifecycle, camera, incremental build (DD-004 §4.2/§5, phase 2, issue #57).
 *
 * Structure:
 *   scene
 *   └─ root (rotation.x = -π/2: the single Z-up→Y-up conversion, §6.2 — everything
 *      below speaks printer coordinates)
 *      ├─ buildVolume (grid/box/origin, printer space)
 *      └─ toolpath (positioned at ir.header.originOffset; children are chunk
 *         LineSegments whose geometry is the phase-1 origin-relative buffers)
 *
 * Lifecycle (§5): `setIR` retains the IR (the canonical source), builds geometry
 * chunks incrementally across scheduler ticks (§5.3 — bounded work per tick, the
 * DD-003 cooperative principle applied to uploads), renders on demand, recovers
 * from WebGL context loss by rebuilding from the retained IR (§5.2), and disposes
 * every GPU resource it created.
 *
 * Testability: the WebGL renderer and the frame scheduler are injectable; tests
 * drive ticks synchronously against a stub renderer (no GL needed — three's
 * scene graph and BufferGeometry are pure JS).
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3
} from 'three';
import { MoveKind } from '@chestnutlabs/toolpath-core';
import type {
  DisclosureRecord,
  FeatureRoleValue,
  MachineGeometry,
  MappedProgress,
  ToolpathIR
} from '@chestnutlabs/toolpath-core';
import { autoDecimation, buildChunks, type ChunkBuildResult, type GeometryChunk } from './chunks.js';
import { checkColorMode } from '@chestnutlabs/gcode-colors';
import { buildChunkColors, type ColorMode } from './colors.js';
import { computeDrawState, computeOverlayDrawStates } from './ranges.js';
import { createBuildVolume, disposeBuildVolume, type BuildVolumeDef, type BuildVolumeStyle } from './build-volume.js';
import { volumeStyle } from './volume-style.js';
import { createBackdrop, type Backdrop } from './backdrop.js';
import { createContactShadow, type ShadowFootprint } from './contact-shadow.js';
import {
  buildTubeChunk,
  checkBudgetOptions,
  checkQualityMode,
  checkTubeOptions,
  tubeRadialForBudget,
  tubeSegmentBytes,
  TUBE_CPU_BYTE_BUDGET,
  TUBES_AUTO_MAX_SEGMENTS,
  type TubeOptions
} from './tubes.js';
import { checkFov, type PixelRatioOption, type RenderTargetCanvas, type GLRendererLike } from './stage.js';
import type { QualityPolicy } from './capability.js';
import { freezeRenderStats, probeGpuInfo, type GpuInfo, type RenderStats } from './render-stats.js';
import { GeometryWorkerPool, resolvePoolSize, type GeometryWorkerLike } from './geometry-pool.js';
import type { GeometryBuildRequest, GeometryBuildResponse } from './geometry-worker-core.js';
import { estimateTubeBuildMs, POOL_ENGAGE_MS, SINGLE_REVEAL_MS } from './render-cost.js';
import { resolveTheme, type Theme, type ResolvedTheme } from './theme.js';
import { InteractiveStage, type CameraMode, type CameraView, type CameraState } from './interactive-stage.js';
import type { CaptureOptions } from './capture.js';
import { checkProgressivePreview } from './validate.js';

/** §4.3 quality tiers. `auto` picks by segment count (chooseQuality). */
export type QualityMode = 'lines' | 'tubes';

/**
 * How the transient preparation preview (#60, DD-029) is presented — what, if anything, shows WHILE the
 * file parses and the geometry builds. Orthogonal to `quality`/`qualityMode` (which govern the FINAL
 * representation): this NEVER drops extrusion segments or lowers final geometry — it only controls how
 * often incomplete work is drawn to the screen.
 *   - `'auto'` (the eventual default): the renderer chooses `'lines'` vs `'hold'` per build from the
 *     render-cost/capability estimate (DD-029 §4 D1) — cheap scenes stream lines, expensive scenes take
 *     the single-reveal `'hold'` path. Until that estimate lands it resolves to `'lines'`. An explicit
 *     `'lines'`/`'hold'`/`'off'` always overrides.
 *   - `'lines'`: stream the progressive line preview as it parses/builds, then replace it with the final
 *     build. (Backward-compatible; its intermediate redraws are budget-throttled in a later phase.)
 *   - `'hold'`: **single clean reveal** — keep emitting progress but reveal NOTHING incomplete: no line
 *     preview AND no intermediate renders of the growing build; the first thing shown is the finished,
 *     correctly-coloured build, revealed once at completion (DD-029 §4 D1).
 *   - `'off'`: suppress the progressive preview entirely and emit no preview progress — the consumer
 *     supplies its own loading/progress treatment until the final build is revealed.
 */
export type ProgressivePreview = 'auto' | 'lines' | 'hold' | 'off';

// Camera types + the preset-view table live in the shared interactive stage (DD-021 Phase 0);
// re-exported here so existing import paths (index re-exports them from './scene.js') keep working.
export type { CameraMode, CameraView, CameraState } from './interactive-stage.js';

/** §4.3 `auto` decision, exported for tests and consumers. */
export function chooseQuality(requested: QualityMode | 'auto', totalSegments: number): QualityMode {
  if (requested !== 'auto') return requested;
  return totalSegments <= TUBES_AUTO_MAX_SEGMENTS ? 'tubes' : 'lines';
}

/** How the live-progress overlay is currently presented (DD-006 §4.5). */
export type ProgressPresentationMode = 'exact' | 'band' | 'stale' | 'hidden';

/**
 * Honest preparation stages (DD-029 §4 D2). `parsing`/`classifying` are emitted by
 * `@chestnutlabs/gcode-preview-core` (the parse worker owns them); the renderer emits
 * `building-geometry` (with a real fraction + counts — the stage the user waits on), `preparing-gpu`,
 * and `ready`. `ready` coincides with `buildComplete` (never before it); a preparation failure
 * terminates through the existing `error` path instead — there is no stage failure variant.
 */
export type PreparationStage = 'parsing' | 'classifying' | 'building-geometry' | 'preparing-gpu' | 'ready';

export type RendererEvent =
  | { type: 'buildProgress'; chunksBuilt: number; chunksTotal: number }
  /** Staged preparation progress (DD-029). `progress` (0..1) + `detail` are present for
   *  `building-geometry`; `preparing-gpu`/`ready` are momentary (no fraction) in this renderer. */
  | { type: 'stage'; stage: PreparationStage; progress?: number; detail?: { built: number; total: number } }
  | { type: 'progress-presentation-changed'; mode: ProgressPresentationMode; reason?: string }
  | {
      type: 'buildComplete';
      segments: number;
      decimationApplied: number;
      travelHidden: boolean;
      quality: QualityMode;
      /** Segments left out for an Infinity/NaN x/y/z endpoint (`ChunkBuildResult.skippedNonFinite`, #518).
       *  Optional so a custom renderer that omits it still type-checks; core reads a missing value as 0. */
      skippedNonFinite?: number;
    }
  | { type: 'qualityFallback'; from: QualityMode; to: QualityMode; reason: string }
  | { type: 'previewAppend'; cumulativeSegments: number; decimationApplied: number }
  /** A fresh render-diagnostics snapshot settled (DD-027) — fires at build-complete. The snapshot is frozen and
   *  is the same object `getRenderStats()` returns; `parseMs`/`totalReadyMs` are null (core passes it through
   *  unchanged and does not fill them). */
  | { type: 'renderStats'; stats: RenderStats }
  | { type: 'contextlost' }
  | { type: 'restored' }
  /** The camera settled after a user interaction (orbit/pan/zoom/key) — carries the new serializable
   *  state so a consumer can persist "where the user was looking" (#275/M6). Programmatic setView /
   *  setCameraState do NOT emit this (they are consumer-driven already), so a bound prop can't loop. */
  | { type: 'camera-changed'; state: CameraState }
  | { type: 'error'; code: string; message: string };

// `RenderTargetCanvas` and `GLRendererLike` are shared stage contracts (DD-018 Phase 0): defined in
// stage.ts and re-exported here so existing import paths (index.ts re-exports them from './scene.js')
// keep working unchanged.
export type { RenderTargetCanvas, GLRendererLike } from './stage.js';

export interface ToolpathRendererOptions {
  canvas: RenderTargetCanvas;
  buildVolume?: BuildVolumeDef;
  /**
   * Count-based tick override (tests/deterministic hosts): exactly N chunks per
   * tick. Default (unset): TIME-budgeted ticks — chunks build until ~8 ms of
   * work has elapsed (§8: no main-thread stall > 16 ms during incremental build).
   */
  chunksPerTick?: number;
  colorMode?: ColorMode;
  /** §4.3 quality tier; 'auto' (default) picks tubes ≤ 1 M segments, else lines. */
  quality?: QualityMode | 'auto';
  /**
   * Fidelity POLICY (DD-023 §4 D6), distinct from the geometry `quality` tier (`lines`/`tubes`) — what the
   * user/admin WANTS, not what the client is running on (`capabilityHint`). Modulates the two large-file
   * ceilings within the chosen geometry mode:
   *   - `'full'`: render the COMPLETE representation — no every-Nth decimation, full-radial continuous tubes,
   *     no budget-driven tubes→lines fallback (only the per-chunk vertex safety net still applies, as an
   *     honest last-resort). The hard job of failing gracefully when a client genuinely can't is a later
   *     phase; today `'full'` attempts the full build.
   *   - `'adaptive'` (default): the capability-aware auto path — `auto` decimation + the `tubeByteBudget`
   *     cross-section coarsening, every reduction disclosed. Reproduces today's behaviour.
   *   - `'fast'`: explicitly trade fidelity for responsiveness — render as flat lines.
   */
  qualityMode?: QualityPolicy;
  /**
   * During-parse preview presentation (#60 curtain): `'lines'` (default, stream the progressive line
   * preview), `'hold'` (keep progress but reveal only the final coloured build — a single clean
   * reveal), or `'off'` (no progressive geometry or preview progress; consumer drives its own
   * loading treatment). Does not change the final representation.
   */
  progressivePreview?: ProgressivePreview;
  /** Camera projection (#150, DD-009 D3); default 'perspective'. */
  cameraMode?: CameraMode;
  /**
   * Perspective lens, vertical field of view in degrees (DD-032 §4.2); default 50. Framing reads it, so
   * the framed content fits at any lens. Throws `RangeError` outside [10, 120] (never clamped).
   */
  cameraFov?: number;
  /**
   * Resting pixel ratio of the interactive canvas: a number in (0, 4], or `'device'` (the display's
   * `devicePixelRatio` capped at 2, followed live). Unset keeps the renderer's ratio (1). A ratio of 2 fills
   * 4× the fragments of 1. Throws `RangeError` otherwise (never clamped).
   */
  pixelRatio?: PixelRatioOption;
  /** Framing target (#306/#6): 'all' extrusion (default) or the printed 'object' (excludes skirt/prime). */
  frameContent?: 'object' | 'all';
  /** Interaction-aware quality (#306/2, DD-020): 'auto' reduces detail while the camera moves. Default 'off'. */
  interactionQuality?: 'off' | 'auto';
  /** Tube profile parameters (tubes mode only). */
  tube?: TubeOptions;
  /**
   * @deprecated (v0.10.0) Superseded — this decimated tube geometry by dropping every-Nth segment, which
   * shredded tubes into disconnected spiky stubs on large files (RR-006 correction). Accepted but ignored;
   * use `tubeByteBudget`. Tube memory is now bounded by coarsening the cross-section at full continuity.
   */
  tubeSegmentBudget?: number;
  /**
   * CPU byte budget bounding tube memory (RR-006): above it the tube cross-section is coarsened (fewer
   * sides) — never dropping segments — and, only if the minimum cross-section still exceeds it, the build
   * degrades to flat lines. Default ~450 MB (safe in a 2 GB render cgroup). Raise on a memory-rich host
   * for higher-poly tubes on huge files.
   */
  tubeByteBudget?: number;
  /** Bounded declarative theme (#153, DD-009 D4); omitted fields keep the default look. */
  theme?: Theme;
  /**
   * Preserve the WebGL drawing buffer so the canvas can be read back after a
   * render returns (`toDataURL` / `convertToBlob` / `readPixels`). Off by
   * default (interactive rendering is faster without it); the headless
   * still-render path (#132) turns it on so a single render is capturable.
   */
  preserveDrawingBuffer?: boolean;
  /**
   * Render the scene after each incremental build tick (progressive-build feedback). Default `true`
   * — the interactive viewer wants to watch geometry appear. A headless one-shot still sets this
   * `false`: it builds geometry to completion and renders **once** at the end, avoiding the
   * dozens-to-hundreds of discarded full-scene renders a large build would otherwise do (each an
   * MSAA software rasterization of a growing tube mesh — the dominant cost of a big still in software
   * WebGL). No visual difference; `buildComplete` and all build events still fire.
   */
  renderDuringBuild?: boolean;
  /**
   * Parallel tube-geometry build across a worker pool (DD-028). `'auto'` (default) sizes a capability-
   * and memory-aware pool and engages it only for tube builds above a cost threshold (small builds and
   * lines stay on the synchronous main-thread path); `'off'` forces the synchronous path; a number pins
   * the worker count (still bounded by the memory budget). Geometry is byte-identical either way. No
   * effect without a `createGeometryWorker` factory (a bundler supplies one via the batteries-included
   * worker entry; tests inject a stub).
   */
  geometryConcurrency?: 'auto' | 'off' | number;
  /**
   * Max bytes of tube geometry the parallel build may hold *in flight* at once (DD-028 memory
   * backpressure). The pool shrinks so `workers × maxChunkBytes ≤ this`, bounding peak transient working
   * set **proactively** (a cgroup OOM is uncatchable). Defaults to a fraction of the tube byte budget.
   */
  geometryMemoryBudgetBytes?: number;
  /** Logical-core budget for pool sizing — `navigator.hardwareConcurrency` (browser) or the cgroup CPU
   *  quota (Node/sidecar). Injected so the renderer stays platform-free; omitted → conservative default. */
  coreBudget?: number;
  /** Factory for a geometry-build worker (DD-028). A bundler passes the batteries-included
   *  `geometry-worker.js`; tests inject a synchronous fake. Omitted → the pool never engages. */
  createGeometryWorker?: () => GeometryWorkerLike;
  /** Injectables for tests / exotic hosts. */
  createRenderer?: (canvas: RenderTargetCanvas) => GLRendererLike;
  scheduleFrame?: (cb: () => void) => void;
}

/**
 * True when all six components of an axis-aligned box are finite. An empty IR's bounds are ±Infinity
 * sentinels and a consumer-built or float32-overflowed IR can carry Infinity/NaN in any component, so the
 * old `min.x`-only test let a box with `max.x = Infinity` through into the camera (a NaN pose, blank canvas).
 */
function isFiniteBox(b: {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}): boolean {
  return Number.isFinite(b.min.x + b.min.y + b.min.z + b.max.x + b.max.y + b.max.z);
}

/** Plate opacity cap for files with no Extrude, so work below Z 0 shows through (#580). */
const SUBTRACTIVE_PLATE_OPACITY = 0.35;

/** The builder's empty-bounds sentinel (min +Infinity, max -Infinity on every axis): no productive move. */
function isEmptyBox(b: {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}): boolean {
  return (
    b.min.x === Infinity &&
    b.min.y === Infinity &&
    b.min.z === Infinity &&
    b.max.x === -Infinity &&
    b.max.y === -Infinity &&
    b.max.z === -Infinity
  );
}

const DEFAULT_COLOR: ColorMode = { mode: 'single', color: [0.9, 0.4, 0.7] };

/** Discovered machine geometry → renderable volume (bounding volume for circular/polygon beds, v1). */
export function machineToVolume(m: MachineGeometry): BuildVolumeDef {
  const bed = m.bed;
  const excludedRegions = m.excludedRegions;
  if (bed.kind === 'rect') {
    return {
      x: bed.max.x - bed.min.x,
      y: bed.max.y - bed.min.y,
      z: m.heightMm ?? 250,
      min: { ...bed.min },
      excludedRegions
    };
  }
  if (bed.kind === 'circular') {
    const r = bed.diameter / 2;
    return {
      x: bed.diameter,
      y: bed.diameter,
      z: m.heightMm ?? 250,
      min: { x: bed.center.x - r, y: bed.center.y - r },
      excludedRegions,
      // DD-030 D3: draw the true round outline instead of collapsing it to the bounding square.
      shape: { kind: 'circular', center: { ...bed.center }, diameter: bed.diameter }
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of bed.points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return {
    x: maxX - minX,
    y: maxY - minY,
    z: m.heightMm ?? 250,
    min: { x: minX, y: minY },
    excludedRegions,
    // DD-030 D3: draw the true (delta/irregular) outline instead of its bounding rectangle.
    shape: { kind: 'polygon', points: bed.points.map((p) => ({ x: p.x, y: p.y })) }
  };
}

/** §8-derived tick budget: half the 16 ms stall budget, leaving frame headroom. */
const TICK_BUDGET_MS = 8;
/** Tubes chunk target: ~2k segments keeps a single tube-chunk build under the stall budget. */
const TUBES_CHUNK_TARGET = 2048;

/**
 * Map a raycast hit on a toolpath chunk mesh — identified by its hit vertex index — back to the IR
 * segment index (#184, the "click a segment → source line" half). Lines mode has 2 vertices per
 * segment; tube meshes carry a `vertexSegment` table (vertex → in-chunk segment). Returns null when
 * the mesh isn't a pickable chunk or the index is out of range. Pure — testable without a GL context.
 */
export function resolveHitSegment(mesh: LineSegments | Mesh, vertexIndex: number): number | null {
  const chunk = mesh.userData.chunk as GeometryChunk | undefined;
  if (chunk === undefined) return null;
  const vertexSegment = mesh.userData.vertexSegment as Uint32Array | undefined;
  const inChunk = vertexSegment !== undefined ? vertexSegment[vertexIndex] : Math.floor(vertexIndex / 2);
  if (inChunk === undefined || inChunk < 0 || inChunk >= chunk.count) return null;
  return chunk.segIndices[inChunk];
}

export class ToolpathRenderer {
  private readonly scheduleFrame: (cb: () => void) => void;
  private readonly chunksPerTick: number | undefined;
  /** Render after each build tick (progressive feedback). False for headless stills → one final render. */
  private readonly renderDuringBuild: boolean;

  // The shared interactive viewport (DD-021 Phase 0): owns the GL renderer, camera, orbit controls,
  // context-loss recovery, resize, render, and interaction-aware quality. This renderer owns the scene
  // *content* (below) and drives the stage for everything camera/GL.
  private readonly stage: InteractiveStage;

  private readonly scene = new Scene();
  private readonly root = new Group();
  private readonly toolpathGroup = new Group();
  private volumeGroup: Group | null = null;
  /** Whether the build-volume wireframe cage is shown (#306/#6); the plate/grid is independent. */
  private cageVisible = true;
  /** Framing target (#306/#6): 'all' = full extrude bounds (default); 'object' = printed object only. */
  private frameContentMode: 'object' | 'all' = 'all';
  private volumeDef: BuildVolumeDef | null = null;
  /** The gradient scene background's texture (DD-032), owned here and disposed on theme change/dispose. */
  private backdrop: Backdrop | null = null;
  // Themeable scene objects (#153): lights + resolved theme, retained so setTheme
  // can restyle them live. Materials for tube geometry are made per-chunk.
  private readonly hemiLight: HemisphereLight;
  private readonly dirLight: DirectionalLight;
  private resolvedTheme: ResolvedTheme;

  private ir: ToolpathIR | null = null;
  /** Whether the retained IR has any Extrude move (computed in `setIR`); gates the subtractive plate look. */
  private irHasExtrude = false;
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();
  private buildResult: ChunkBuildResult | null = null;
  private pendingChunks: GeometryChunk[] = [];
  private builtCount = 0;
  private colorMode: ColorMode;
  // §4.3 quality state: what the consumer asked for vs what is actually built.
  private requestedQuality: QualityMode | 'auto';
  private active: QualityMode = 'lines';
  /** Fidelity policy (DD-023 §4 D6): 'adaptive' (default) | 'full' | 'fast'. */
  private qualityMode: QualityPolicy;
  /** During-parse preview presentation (#60 curtain): 'lines' (default) | 'hold' | 'off'. */
  private progressivePreview: ProgressivePreview;
  private readonly tubeOptions: TubeOptions;
  /** CPU byte budget that bounds tube memory by coarsening the cross-section (RR-006 correction). */
  private readonly tubeByteBudget: number;
  /** Effective tube cross-section sides after the memory budget (≤ requested); set per build. */
  private tubeRadialSegments = 8;
  // Progressive-preview state (#60): transient meshes replaced by the final IR.
  private previewSegments = 0;
  private previewBounds: { min: Vector3; max: Vector3 } | null = null;
  // Clipping state (§4.5): draw-range trims only — geometry is never rebuilt here.
  private startLayer = 0;
  private endLayer = Infinity;
  private scrubSegIndex: number | null = null;
  private kindVisible: Record<GeometryChunk['kind'], boolean> = { extrude: true, travel: true, wipe: true, cut: true };
  // Per-feature-role visibility (DD-009 extension): hidden roles are collapsed to NaN positions so the
  // GPU discards them, reversibly. Empty by default → no work, geometry byte-identical when unused.
  private hiddenFeatureRoles = new Set<number>();
  // Live-progress overlay state (DD-006 §4.5, phase 3): completed cut + ghost + marker/band.
  private progress: MappedProgress | null = null;
  private presentationMode: ProgressPresentationMode = 'hidden';
  private markerMesh: Mesh | null = null;
  // Shared overlay materials (created once; disposed with the renderer). The ghost is a
  // uniform desaturated translucent pass; the band is the "somewhere in here" emphasis.
  private readonly ghostMaterial = new LineBasicMaterial({
    color: 0x8a94a0,
    transparent: true,
    opacity: 0.22,
    depthWrite: false
  });
  private readonly bandMaterial = new LineBasicMaterial({ color: 0xffa000, transparent: true, opacity: 0.9 });
  private readonly staleBandMaterial = new LineBasicMaterial({ color: 0x9e9e9e, transparent: true, opacity: 0.5 });
  // Marker materials render on top (depthTest off, transparent pass + high renderOrder so
  // they draw AFTER the ghost lines): the marker is a position INDICATOR — half-buried in
  // the extrusion it sits on and behind nearer path lines, it would otherwise be invisible.
  private readonly markerMaterial = new MeshBasicMaterial({
    color: 0xff6d00,
    transparent: true, // joins the transparent pass — sorted after the ghost via renderOrder
    depthTest: false
  });
  private readonly staleMarkerMaterial = new MeshBasicMaterial({
    color: 0x9e9e9e,
    transparent: true,
    opacity: 0.7,
    depthTest: false
  });
  // Retraction markers (DD-009 D1, #148): opt-in points at retract/unretract events.
  // Always-on-top like the progress marker; retract vs unretract by vertex color.
  private showRetractions = false;
  private retractionPoints: Points | null = null;
  private retractionSegIndices: Uint32Array = new Uint32Array(0);
  private readonly retractionMaterial = new PointsMaterial({
    size: 6,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    depthTest: false
  });
  private listeners = new Set<(e: RendererEvent) => void>();
  private disposed = false;
  // ─── Render diagnostics (DD-027) ───
  /** GPU facts, probed once lazily from the stage's live context (cached — a context's renderer string
   *  never changes). `null` until first probed. */
  private gpuInfo: GpuInfo | null = null;
  /** Latest assembled snapshot, returned by {@link getRenderStats}; `null` before the first build. */
  private lastRenderStats: RenderStats | null = null;
  /** `performance.now()` at the start of the current build; `null` when no build has run. */
  private buildStartMs: number | null = null;
  /** ms from build start to first render for the current build; `null` until the first render lands. */
  private firstRenderMs: number | null = null;
  /** Honest degradation reasons accumulated during the current build (decimation, tubes→lines). */
  private buildDisclosures: string[] = [];
  private buildDisclosureRecords: DisclosureRecord[] = [];
  /** The tube byte budget that actually constrained this build (coarsened / forced lines); else null. */
  private constrainingTubeBudget: number | null = null;
  // ─── Parallel geometry build (DD-028) ───
  private readonly geometryConcurrency: 'auto' | 'off' | number;
  private readonly geometryMemoryBudgetBytes: number;
  private readonly coreBudget: number | undefined;
  private readonly createGeometryWorker: (() => GeometryWorkerLike) | undefined;
  /** Lazily-created pool, reused across builds; disposed with the renderer. */
  private geometryPool: GeometryWorkerPool | null = null;
  /** How this build's geometry was constructed (RenderStats); set per build. */
  private buildParallelism: 'main' | 'pool' = 'main';
  private poolWorkerCount = 0;
  /** Generation guard so a stale async pool build can't apply after a newer setIR/dispose. */
  private buildGeneration = 0;

  constructor(opts: ToolpathRendererOptions) {
    // Validate the lens before any GL/stage resource exists, so a bad value never leaks a context.
    if (opts.cameraFov !== undefined) checkFov(opts.cameraFov);
    // Same policy for the tube / pool options: junk throws a RangeError here instead of hanging or corrupting
    // a build later (an Infinity cross-section used to loop forever in tubeRadialForBudget).
    checkTubeOptions(opts.tube);
    checkBudgetOptions(opts);
    if (opts.progressivePreview !== undefined) checkProgressivePreview(opts.progressivePreview);
    if (opts.colorMode !== undefined) checkColorMode(opts.colorMode);
    this.chunksPerTick = opts.chunksPerTick;
    this.renderDuringBuild = opts.renderDuringBuild ?? true;
    this.colorMode = opts.colorMode ?? DEFAULT_COLOR;
    this.requestedQuality = opts.quality ?? 'auto';
    this.frameContentMode = opts.frameContent ?? 'all';
    this.tubeOptions = opts.tube ?? {};
    // `tubeSegmentBudget` (a segment count, v0.10.0) is superseded by the cross-section budget below:
    // decimating segments shredded tubes into spikes (RR-006 correction). A consumer that set it as a
    // rough memory knob still gets bounded memory; the mechanism just changed to be continuity-preserving.
    this.tubeByteBudget = opts.tubeByteBudget ?? TUBE_CPU_BYTE_BUDGET;
    this.geometryConcurrency = opts.geometryConcurrency ?? 'auto';
    // Default the parallel-build in-flight budget to half the tube byte budget: the final scene already
    // fills up to `tubeByteBudget`, so the transient parallel working set gets the remaining headroom.
    this.geometryMemoryBudgetBytes =
      opts.geometryMemoryBudgetBytes ?? Math.floor((opts.tubeByteBudget ?? TUBE_CPU_BYTE_BUDGET) / 2);
    this.coreBudget = opts.coreBudget;
    this.createGeometryWorker = opts.createGeometryWorker;
    this.qualityMode = opts.qualityMode ?? 'adaptive';
    this.progressivePreview = opts.progressivePreview ?? 'lines';
    // Default scheduler: rAF for frame alignment, with a timeout backstop so
    // work still progresses when rAF is suspended (hidden/throttled tabs —
    // otherwise a parse finishing in a background tab would never finish
    // uploading). Whichever fires first runs the callback exactly once.
    this.scheduleFrame =
      opts.scheduleFrame ??
      ((cb) => {
        let ran = false;
        const run = (): void => {
          if (ran) return;
          ran = true;
          cb();
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
        setTimeout(run, 50);
      });
    // Single Z-up→Y-up conversion (§6.2); everything below is printer coordinates.
    this.root.rotation.x = -Math.PI / 2;
    this.scene.add(this.root);
    this.root.add(this.toolpathGroup);
    // Theme (#153) resolved once; lights + background + volume derive from it.
    this.resolvedTheme = resolveTheme(opts.theme);
    const t = this.resolvedTheme;
    // Lights for tubes mode (lit MeshLambert); LineBasicMaterial ignores them.
    this.hemiLight = new HemisphereLight(t.hemisphereSky, t.hemisphereGround, t.hemisphereIntensity);
    this.scene.add(this.hemiLight);
    this.dirLight = new DirectionalLight(t.directionalColor, t.directionalIntensity);
    this.dirLight.position.set(1, 2, 1.5); // fixed scene-space key light; not themed
    this.scene.add(this.dirLight);
    this.applyBackground();
    if (opts.buildVolume) {
      this.volumeDef = opts.buildVolume;
      this.volumeGroup = createBuildVolume(opts.buildVolume, this.volumeStyle());
      this.root.add(this.volumeGroup);
    }

    // The shared interactive viewport (DD-021 Phase 0) owns the GL renderer, the dual camera, orbit
    // controls, WebGL context-loss recovery, resize, render, and DD-020 interaction-aware quality. It
    // renders this renderer's scene; context-restore rebuilds the toolpath from the retained IR.
    this.stage = new InteractiveStage({
      canvas: opts.canvas,
      scene: this.scene,
      cameraMode: opts.cameraMode,
      interactionQuality: opts.interactionQuality,
      ...(opts.pixelRatio !== undefined ? { pixelRatio: opts.pixelRatio } : {}),
      preserveDrawingBuffer: opts.preserveDrawingBuffer,
      createRenderer: opts.createRenderer,
      onCameraChanged: (state) => this.emit({ type: 'camera-changed', state }),
      onContextLost: () => this.emit({ type: 'contextlost' }),
      onContextRestored: () => {
        // Rebuild all GPU-facing resources from the retained IR — the canonical source (§5.2).
        if (this.ir !== null) this.startBuild(this.ir);
        this.emit({ type: 'restored' });
      }
    });
    // Lens before the first frame, so the initial framing is already for it (DD-032 §4.2).
    if (opts.cameraFov !== undefined) this.stage.setFov(opts.cameraFov);
    this.frame(); // sensible initial view (bed-centered until an IR arrives)
  }

  /**
   * The camera currently rendered/orbited (#150). Its concrete type follows
   * `cameraMode`, so external readers must treat it as the union — only
   * perspective cameras carry `.fov` (guard writes on `cameraMode`).
   */
  get camera(): PerspectiveCamera | OrthographicCamera {
    return this.stage.activeCamera;
  }

  /** The active camera projection (#150). */
  get cameraMode(): CameraMode {
    return this.stage.cameraMode;
  }

  onEvent(cb: (e: RendererEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(e: RendererEvent): void {
    for (const cb of this.listeners) cb(e);
  }

  /**
   * Progressive preview (#60): append a path-aligned partial slice as transient
   * geometry. Presentation is governed by `progressivePreview` (the #60 curtain):
   *   - `'lines'` (default): render the slice as lines (cheap, allocation-light) with
   *     cumulative every-Nth decimation past the §4.4 thresholds; the eventual
   *     `setIR(finalIR)` REPLACES the whole preview set. Preview meshes ignore
   *     layer-range/scrub clipping (their indices are slice-local); kind visibility
   *     still applies.
   *   - `'hold'`: track progress and emit `previewAppend`, but build/reveal NO preview
   *     geometry — the viewer sees nothing until the final, correctly-coloured build
   *     from `setIR`. A single clean reveal with a live progress signal.
   *   - `'off'`: no preview geometry and no `previewAppend` — the consumer drives its own
   *     loading treatment; the old scene (if any) persists until `setIR` replaces it.
   */
  appendPartial(slice: ToolpathIR): void {
    if (this.disposed || slice.segments.count === 0) return;
    // 'off': suppress the progressive preview entirely (no geometry, no progress event).
    if (this.effectivePreview() === 'off') return;
    if (this.ir !== null) {
      // Partials for a NEW parse while an old final IR is on screen: the old
      // scene is stale — drop it and start the preview fresh.
      this.ir = null;
      this.buildResult = null;
      this.clearToolpathGeometry();
      this.refreshContactShadow();
    }
    const firstPartial = this.previewSegments === 0;
    this.previewSegments += slice.segments.count;
    const decimation = autoDecimation(this.previewSegments);
    // 'hold' keeps the progress signal but reveals no incomplete/neutral geometry — skip the
    // line-preview build so the final coloured build (via setIR) is the first thing shown.
    if (this.effectivePreview() === 'lines') {
      let result: ChunkBuildResult;
      try {
        result = buildChunks(slice, { decimation });
      } catch (err) {
        this.emit({
          type: 'error',
          code: 'E_PREVIEW_BUILD',
          message: err instanceof Error ? err.message : String(err)
        });
        return;
      }
      for (const chunk of result.chunks) {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(chunk.positions, 3));
        geometry.setAttribute('color', new BufferAttribute(buildChunkColors(slice, chunk, this.colorMode), 3));
        const mesh = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true }));
        mesh.name = `preview:${chunk.kind}`;
        mesh.userData.chunk = chunk;
        mesh.userData.preview = true;
        mesh.visible = this.kindVisible[chunk.kind];
        this.toolpathGroup.add(mesh);
      }
      const o = slice.header.originOffset;
      this.toolpathGroup.position.set(o.x, o.y, o.z);
    }
    // Track bounds for camera framing before the final IR exists (both 'lines' and 'hold').
    const b = slice.boundsWithTravel;
    if (isFiniteBox(b)) {
      if (this.previewBounds === null) {
        this.previewBounds = {
          min: new Vector3(b.min.x, b.min.y, b.min.z),
          max: new Vector3(b.max.x, b.max.y, b.max.z)
        };
      } else {
        this.previewBounds.min.min(new Vector3(b.min.x, b.min.y, b.min.z));
        this.previewBounds.max.max(new Vector3(b.max.x, b.max.y, b.max.z));
      }
    }
    this.emit({ type: 'previewAppend', cumulativeSegments: this.previewSegments, decimationApplied: decimation });
    // 'hold' reveals nothing here — no frame/render until setIR builds the final representation.
    if (this.effectivePreview() === 'lines') {
      if (firstPartial) this.frame();
      else this.render();
    }
  }

  /** Retain the IR and (re)build the scene from it incrementally. */
  setIR(ir: ToolpathIR): void {
    if (this.disposed) return;
    this.ir = ir;
    // MoveKind is a bit set (an extruding arc is Extrude | ArcSegment), so test the bit, not the exact value.
    this.irHasExtrude = ir.segments.kind.some((k) => (k & MoveKind.Extrude) !== 0); // once per IR, not per frame
    // Layer/segment counts belong to the old IR — reset clipping to "show everything".
    this.startLayer = 0;
    this.endLayer = Infinity;
    this.scrubSegIndex = null;
    // A mapped progress refers to the OLD IR's segment indices — never carry it across.
    this.progress = null;
    if (this.presentationMode !== 'hidden') {
      this.presentationMode = 'hidden';
      this.emit({ type: 'progress-presentation-changed', mode: 'hidden', reason: 'new-ir' });
    }
    this.buildRetractionMarkers();
    this.updateRetractionMarkers();
    this.startBuild(ir);
    this.positionToolpath(ir);
    this.refreshContactShadow();
    this.frame();
  }

  private positionToolpath(ir: ToolpathIR): void {
    const o = ir.header.originOffset;
    this.toolpathGroup.position.set(o.x, o.y, o.z);
  }

  private startBuild(ir: ToolpathIR): void {
    this.clearToolpathGeometry();
    // DD-028: invalidate any in-flight parallel build — a stale pool response must not apply to the new one.
    this.buildGeneration++;
    // Render-diagnostics marks (DD-027): a fresh build resets the timing/disclosure accumulators.
    this.buildStartMs = performance.now();
    this.firstRenderMs = null;
    this.buildDisclosures = [];
    this.buildDisclosureRecords = [];
    this.constrainingTubeBudget = null;
    // Fidelity policy (DD-023 §4 D6). `full` renders the COMPLETE representation (never auto-decimate);
    // `fast` prefers flat lines; `adaptive` keeps the capability-aware `auto` decimation for the LINES
    // overview only. Crucially, TUBE geometry is NEVER segment-decimated in any policy — see the tube branch.
    const decimation: 'auto' | number = this.qualityMode === 'full' ? 1 : 'auto';
    try {
      this.buildResult = buildChunks(ir, { decimation });
    } catch (err) {
      this.emit({ type: 'error', code: 'E_GEOMETRY_BUILD', message: err instanceof Error ? err.message : String(err) });
      return;
    }
    this.active =
      this.qualityMode === 'fast'
        ? 'lines'
        : chooseQuality(this.requestedQuality, this.buildResult.totalSegmentsIncluded);
    if (this.active === 'tubes') {
      // Tube geometry is ~50× the build cost of lines: rebuild with a small chunk target so no single chunk
      // exceeds the §8 stall budget. Tubes are built with **decimation 1 (never drop segments)** regardless
      // of policy: dropping every-Nth extrusion segment leaves the survivors non-contiguous, so the tube
      // path-builder splits them into disconnected capped stubs (chopped tubes — the RR-006 continuity break,
      // via the autoDecimation lever). Tube memory is bounded ONLY by the continuity-preserving cross-section
      // budget below; if even a 3-sided tube can't fit, we fall back to continuous LINES, never chopped tubes.
      try {
        this.buildResult = buildChunks(ir, { decimation: 1, targetSegmentsPerChunk: TUBES_CHUNK_TARGET });
      } catch (err) {
        this.emit({
          type: 'error',
          code: 'E_GEOMETRY_BUILD',
          message: err instanceof Error ? err.message : String(err)
        });
        return;
      }
      // Bound tube memory by coarsening the CROSS-SECTION (fewer sides), NOT by dropping segments —
      // dropping segments breaks tube continuity into disconnected spiky stubs (the RR-006 correction).
      // Every segment is kept; the tube is just a bit lower-poly. If even the minimum cross-section
      // exceeds the budget, degrade to flat lines (continuous, honest) rather than a broken tube.
      //
      // The budget must count only the segments that actually become tubes — `makeChunkMesh` builds tube
      // geometry solely for `extrude` chunks; travel/wipe always render as flat lines. `totalSegmentsIncluded`
      // sums ALL kinds, so on a plate with heavy inter-part travel (e.g. an 814-part sheet) it wildly
      // over-counts tube memory and falls to lines prematurely. Count the extrude (tube-eligible) segments.
      const tubeSegments = this.buildResult.chunks.reduce((n, c) => (c.kind === 'extrude' ? n + c.count : n), 0);
      const requestedRadial = this.tubeOptions.radialSegments ?? 8;
      // `full` policy: render full-radial continuous tubes — no budget-driven cross-section coarsening or
      // tubes→lines fallback (only the per-chunk vertex safety net remains). `adaptive` uses the byte budget.
      const budget = this.qualityMode === 'full' ? Number.POSITIVE_INFINITY : this.tubeByteBudget;
      const radial = tubeRadialForBudget(tubeSegments, requestedRadial, budget);
      if (radial === null) {
        this.fallbackToLines(
          `tube memory budget: ${tubeSegments.toLocaleString()} extrusion segments exceed the budget even at minimum cross-section`
        );
        return;
      }
      // DD-027: record when the byte budget actually bit (coarsened the cross-section below what was
      // requested), so `RenderStats.tubeByteBudget` is set only when the budget genuinely constrained.
      if (Number.isFinite(budget) && radial < requestedRadial) this.constrainingTubeBudget = budget;
      this.tubeRadialSegments = radial;
    }
    // DD-028: build tube geometry across the worker pool when it's engaged and worth it; lines, small
    // builds, and non-extrude chunks stay on the synchronous main-thread path below.
    this.buildParallelism = 'main';
    this.poolWorkerCount = 0;
    if (this.active === 'tubes') {
      const extrude = this.buildResult.chunks.filter((c) => c.kind === 'extrude');
      const size = this.poolSizeFor(extrude);
      if (size >= 1) {
        this.buildParallelism = 'pool';
        this.poolWorkerCount = size;
        // Defense-in-depth: buildTubesViaPool degrades internally, but never let an unexpected escape
        // become an unhandled rejection — fall back to serial tubes (DD-028).
        void this.buildTubesViaPool(size).catch((err) => {
          if (!this.disposed) this.fallbackToSerialTubes(err instanceof Error ? err.message : String(err));
        });
        return;
      }
    }
    this.pendingChunks = [...this.buildResult.chunks];
    this.builtCount = 0;
    this.scheduleFrame(() => this.buildTick());
  }

  /**
   * Effective pool size for a tube build (DD-028 D3/D4), or 0 to stay on the synchronous path. Bounded
   * by BOTH the core budget and the memory budget (whichever is tighter), never oversubscribing either.
   * `'auto'` engages only above the cost threshold and only when ≥ 2 workers are useful; an explicit
   * number forces the pool (still memory-bounded).
   */
  private poolSizeFor(extrudeChunks: GeometryChunk[]): number {
    if (this.geometryConcurrency === 'off' || this.createGeometryWorker === undefined) return 0;
    const chunkCount = extrudeChunks.length;
    if (chunkCount === 0) return 0;
    const extrudeSegments = extrudeChunks.reduce((n, c) => n + c.count, 0);
    // 'auto' engages only when the estimated serial build would stall noticeably (DD-028 D4 / DD-029
    // Phase D — the cost/capability estimate, capability from the probed GL context); a number forces it.
    if (
      this.geometryConcurrency === 'auto' &&
      estimateTubeBuildMs(extrudeSegments, this.tubeRadialSegments, this.ensureGpuInfo().capability) < POOL_ENGAGE_MS
    ) {
      return 0;
    }
    const cores = this.coreBudget ?? (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined);
    const base =
      typeof this.geometryConcurrency === 'number'
        ? Math.max(1, Math.floor(this.geometryConcurrency))
        : resolvePoolSize(cores);
    // Memory bound (proactive — a cgroup OOM is uncatchable): the largest single chunk's tube bytes, so
    // `workers × maxChunkBytes ≤ budget`. Keeps parallelism from multiplying the transient working set.
    const bytesPerSeg = tubeSegmentBytes(this.tubeRadialSegments);
    const maxChunkBytes = extrudeChunks.reduce((m, c) => Math.max(m, bytesPerSeg * c.count), 1);
    const memCap = Math.max(1, Math.floor(this.geometryMemoryBudgetBytes / maxChunkBytes));
    const size = Math.max(1, Math.min(base, memCap, chunkCount));
    // 'auto' with only a single effective worker isn't worth the async/transfer overhead.
    if (this.geometryConcurrency === 'auto' && size < 2) return 0;
    return size;
  }

  /** Create/reuse the pool at `size` (disposed with the renderer). */
  private ensurePool(size: number): GeometryWorkerPool {
    if (this.geometryPool !== null && this.geometryPool.size === size) return this.geometryPool;
    this.geometryPool?.dispose();
    this.geometryPool = new GeometryWorkerPool(size, this.createGeometryWorker as () => GeometryWorkerLike);
    return this.geometryPool;
  }

  /**
   * Parallel tube build (DD-028). Non-extrude chunks build inline; extrude chunks build across the pool,
   * each response wrapped + uploaded on the main thread as it arrives (memory-bounded streaming). Output
   * is byte-identical to the serial path — it is the same kernel, same `positions`. A worker failure falls
   * back to lines, and a newer build (setIR) or dispose invalidates a stale in-flight run via `buildGeneration`.
   */
  private async buildTubesViaPool(size: number): Promise<void> {
    const gen = this.buildGeneration;
    const result = this.buildResult;
    if (this.ir === null || result === null) return;
    // Travel/wipe render as flat lines — cheap, build them inline up front.
    let nonExtrude = 0;
    for (const c of result.chunks) {
      if (c.kind === 'extrude') continue;
      const mesh = this.makeChunkMesh(c);
      mesh.name = `chunk:${c.kind}:${c.layerStart}-${c.layerEnd}`;
      mesh.userData.chunk = c;
      this.applyDrawStateToMesh(mesh, c);
      this.applyFeatureVisibilityToMesh(mesh, c);
      this.toolpathGroup.add(mesh);
      nonExtrude++;
    }
    const extrude = result.chunks.filter((c) => c.kind === 'extrude');
    const requests: GeometryBuildRequest[] = extrude.map((c, i) => ({
      id: i,
      // Copy the buffer — a real worker transfers it away, but the main thread keeps `chunk.positions`
      // for picking and the lines fallback.
      positions: c.positions.buffer.slice(0),
      count: c.count,
      radialSegments: this.tubeRadialSegments,
      lineWidth: this.tubeOptions.lineWidth,
      lineHeight: this.tubeOptions.lineHeight
    }));
    // Worker construction can fail synchronously (e.g. `new Worker(new URL(…, import.meta.url))` throwing
    // when a bundler leaves `import.meta.url` undefined). Catch it here so it degrades like a runtime
    // failure instead of rejecting this fire-and-forget promise (DD-028 robustness).
    let pool: GeometryWorkerPool;
    try {
      pool = this.ensurePool(size);
    } catch (err) {
      if (this.disposed || gen !== this.buildGeneration) return;
      this.fallbackToSerialTubes(err instanceof Error ? err.message : String(err));
      return;
    }
    const total = result.chunks.length;
    this.builtCount = nonExtrude;
    try {
      await pool.buildStreaming(requests, (i, response) => {
        if (this.disposed || gen !== this.buildGeneration) return;
        this.toolpathGroup.add(this.makeTubeMeshFromResponse(extrude[i], response));
        this.builtCount++;
        this.emit({ type: 'buildProgress', chunksBuilt: this.builtCount, chunksTotal: total });
        this.emit({
          type: 'stage',
          stage: 'building-geometry',
          progress: total > 0 ? this.builtCount / total : 1,
          detail: { built: this.builtCount, total }
        });
        if (this.renderDuringBuild && this.effectivePreview() !== 'hold') this.render();
      });
    } catch (err) {
      if (this.disposed || gen !== this.buildGeneration) return;
      // A worker failed mid-build → degrade to a SERIAL main-thread tube build, not lines: the tube
      // representation already fit the memory budget (the pool was sized against it), only the worker
      // couldn't run, so quality is preserved. A genuine memory/budget limit still degrades to lines
      // downstream via the serial build's own tube-budget path.
      this.fallbackToSerialTubes(err instanceof Error ? err.message : String(err));
      return;
    }
    if (this.disposed || gen !== this.buildGeneration) return;
    // Terminal sequence — mirrors buildTick's completion (DD-027/DD-029).
    this.emit({ type: 'stage', stage: 'preparing-gpu' });
    this.emit({
      type: 'buildComplete',
      segments: result.totalSegmentsIncluded,
      decimationApplied: result.decimationApplied,
      travelHidden: result.travelHidden,
      quality: this.active,
      skippedNonFinite: result.skippedNonFinite
    });
    this.lastRenderStats = this.assembleRenderStats();
    this.emit({ type: 'renderStats', stats: this.lastRenderStats });
    if (this.renderDuringBuild && this.effectivePreview() === 'hold') this.render();
    this.emit({ type: 'stage', stage: 'ready' });
  }

  /** Wrap a pool response's transferred buffers into a tube mesh (colour mapped on the main thread). */
  private makeTubeMeshFromResponse(chunk: GeometryChunk, response: GeometryBuildResponse): Mesh {
    const vertexSegment = new Uint32Array(response.vertexSegment);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(response.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(response.normals), 3));
    geometry.setAttribute('color', new BufferAttribute(this.tubeVertexColors(chunk, vertexSegment), 3));
    geometry.setIndex(new BufferAttribute(new Uint32Array(response.indices), 1));
    const mesh = new Mesh(geometry, this.makeExtrudeMaterial());
    mesh.name = `chunk:${chunk.kind}:${chunk.layerStart}-${chunk.layerEnd}`;
    mesh.userData.chunk = chunk;
    mesh.userData.drawUnitsPerSegment = response.indicesPerSegment;
    mesh.userData.vertexSegment = vertexSegment;
    this.applyDrawStateToMesh(mesh, chunk);
    this.applyFeatureVisibilityToMesh(mesh, chunk);
    return mesh;
  }

  /**
   * A failed POOL build (worker construction OR a runtime worker error) degrades to a SERIAL
   * main-thread tube build — the same TUBE representation, single-threaded. Deliberately NOT lines: the
   * pool was sized against the memory budget, so the tubes already fit; only the worker couldn't run, so
   * quality is preserved (this is what `geometryConcurrency:'off'` would have produced). The serial
   * rebuild keeps its own tube-budget path, so a genuine memory limit still degrades to lines downstream.
   * Recorded as a RenderStats disclosure (`buildParallelism` flips to `'main'`), never silent (DD-028).
   */
  private fallbackToSerialTubes(reason: string): void {
    this.buildDisclosures.push(`pool→serial-tubes: ${reason}`);
    this.buildDisclosureRecords.push({ code: 'pool-serial-tubes', params: { reason } });
    this.buildParallelism = 'main';
    this.poolWorkerCount = 0;
    this.geometryPool?.dispose();
    this.geometryPool = null;
    this.clearToolpathGeometry();
    if (this.buildResult !== null) {
      this.builtCount = 0;
      this.pendingChunks = [...this.buildResult.chunks];
      this.scheduleFrame(() => this.buildTick());
    }
  }

  /** A failed tubes build degrades to lines — evented, never silent (§6.1). */
  private fallbackToLines(reason: string): void {
    // DD-027: capture the honest degradation for the diagnostics snapshot. A budget-driven fallback
    // means the tube byte budget was the binding constraint that forced lines.
    this.buildDisclosures.push(`tubes→lines: ${reason}`);
    this.buildDisclosureRecords.push({ code: 'tubes-lines', params: { reason } });
    if (/budget/i.test(reason) && Number.isFinite(this.tubeByteBudget)) {
      this.constrainingTubeBudget = this.tubeByteBudget;
    }
    this.emit({ type: 'qualityFallback', from: 'tubes', to: 'lines', reason });
    this.active = 'lines';
    // The fallback rebuilds inline as lines — no longer a pool build (RenderStats reflects the truth).
    this.buildParallelism = 'main';
    this.poolWorkerCount = 0;
    this.clearToolpathGeometry();
    if (this.ir !== null) {
      // Re-chunk at the lines-mode target (the tubes build used small chunks). This is the honest tube→lines
      // fallback — the requested TUBE representation couldn't fit, so we degrade to **continuous lines**
      // (decimation 1), never segment-dropped: the maintainer's degradation order is full tubes → radial-
      // reduced tubes → continuous lines, and dropping extrusion segments here would reintroduce the chopped
      // look this fallback exists to avoid. Lines are position-only (cheap), so full segments are safe.
      try {
        this.buildResult = buildChunks(this.ir, { decimation: 1 });
      } catch {
        this.buildResult = null;
      }
    }
    if (this.buildResult !== null) {
      this.pendingChunks = [...this.buildResult.chunks];
      this.scheduleFrame(() => this.buildTick());
    }
  }

  /** Expand per-segment colors (6 floats/seg) to tube ring vertices. */
  private tubeVertexColors(chunk: GeometryChunk, vertexSegment: Uint32Array): Float32Array {
    if (this.ir === null) return new Float32Array(vertexSegment.length * 3);
    const perSeg = buildChunkColors(this.ir, chunk, this.colorMode);
    const colors = new Float32Array(vertexSegment.length * 3);
    for (let v = 0; v < vertexSegment.length; v++) {
      const s = vertexSegment[v] * 6;
      colors[v * 3] = perSeg[s];
      colors[v * 3 + 1] = perSeg[s + 1];
      colors[v * 3 + 2] = perSeg[s + 2];
    }
    return colors;
  }

  private makeChunkMesh(chunk: GeometryChunk): LineSegments | Mesh {
    if (this.active === 'tubes' && chunk.kind === 'extrude') {
      // Throws on budget overrun — caught by buildTick's fallback path.
      // Use the budget-resolved cross-section (RR-006): coarser tubes on large files, full continuity.
      const tube = buildTubeChunk(chunk, {
        ...this.tubeOptions,
        radialSegments: this.tubeRadialSegments
      });
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(tube.positions, 3));
      geometry.setAttribute('normal', new BufferAttribute(tube.normals, 3));
      geometry.setAttribute('color', new BufferAttribute(this.tubeVertexColors(chunk, tube.vertexSegment), 3));
      geometry.setIndex(new BufferAttribute(tube.indices, 1));
      const mesh = new Mesh(geometry, this.makeExtrudeMaterial());
      mesh.userData.drawUnitsPerSegment = tube.indicesPerSegment;
      mesh.userData.vertexSegment = tube.vertexSegment;
      return mesh;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(chunk.positions, 3));
    geometry.setAttribute(
      'color',
      new BufferAttribute(buildChunkColors(this.ir as ToolpathIR, chunk, this.colorMode), 3)
    );
    const mesh = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true }));
    mesh.userData.drawUnitsPerSegment = 2; // GL_LINES: 2 vertices per segment
    return mesh;
  }

  /** Upload a bounded amount of work, then reschedule (§5.3/§8). Public for tests. */
  buildTick(): void {
    if (this.disposed || this.ir === null || this.buildResult === null) return;
    // Count mode (explicit chunksPerTick — deterministic tests) or time-budget
    // mode (default): at least one chunk per tick, stopping once ~TICK_BUDGET_MS
    // of work has elapsed (§8: no >16 ms stall during incremental build).
    const tickStart = performance.now();
    let built = 0;
    while (this.pendingChunks.length > 0) {
      if (this.chunksPerTick !== undefined) {
        if (built >= this.chunksPerTick) break;
      } else if (built > 0 && performance.now() - tickStart >= TICK_BUDGET_MS) {
        break;
      }
      const chunk = this.pendingChunks.shift() as GeometryChunk;
      let mesh: LineSegments | Mesh;
      try {
        mesh = this.makeChunkMesh(chunk);
      } catch (err) {
        if (this.active === 'tubes') {
          this.fallbackToLines(err instanceof Error ? err.message : String(err));
        } else {
          this.emit({
            type: 'error',
            code: 'E_GEOMETRY_BUILD',
            message: err instanceof Error ? err.message : String(err)
          });
        }
        return;
      }
      mesh.name = `chunk:${chunk.kind}:${chunk.layerStart}-${chunk.layerEnd}`;
      mesh.userData.chunk = chunk;
      this.applyDrawStateToMesh(mesh, chunk); // honor clipping set during an in-flight build
      this.applyFeatureVisibilityToMesh(mesh, chunk); // honor a hidden feature role, too
      this.toolpathGroup.add(mesh);
      this.builtCount++;
      built++;
    }
    const chunkTotal = this.buildResult.chunks.length;
    this.emit({ type: 'buildProgress', chunksBuilt: this.builtCount, chunksTotal: chunkTotal });
    // DD-029: building-geometry is the stage the user waits on — carry a real fraction + counts.
    this.emit({
      type: 'stage',
      stage: 'building-geometry',
      progress: chunkTotal > 0 ? this.builtCount / chunkTotal : 1,
      detail: { built: this.builtCount, total: chunkTotal }
    });
    // Headless stills (renderDuringBuild=false) skip the per-tick render — only the final frame is
    // captured, so dozens-to-hundreds of intermediate full-scene software renders are pure waste.
    // DD-029: `'hold'` is a single clean reveal — no intermediate renders of the growing scene (the
    // ~187-render waste RR-008 §8.1 measured); the sole reveal happens at completion below. Headless
    // stills (renderDuringBuild=false) also skip per-tick renders and capture their own final frame.
    if (this.renderDuringBuild && this.effectivePreview() !== 'hold') this.render();
    if (this.pendingChunks.length > 0) {
      this.scheduleFrame(() => this.buildTick());
    } else {
      // DD-029: geometry done → GPU-prep stage, then the reveal-authoritative `buildComplete`, then
      // `ready` (which coincides with buildComplete, never precedes it).
      this.emit({ type: 'stage', stage: 'preparing-gpu' });
      this.emit({
        type: 'buildComplete',
        segments: this.buildResult.totalSegmentsIncluded,
        decimationApplied: this.buildResult.decimationApplied,
        travelHidden: this.buildResult.travelHidden,
        quality: this.active,
        skippedNonFinite: this.buildResult.skippedNonFinite
      });
      // DD-027: assemble + publish the render-diagnostics snapshot for this build.
      this.lastRenderStats = this.assembleRenderStats();
      this.emit({ type: 'renderStats', stats: this.lastRenderStats });
      // DD-029: `'hold'` single reveal — the one and only render of the completed scene (suppressed
      // per-tick above). Gated on renderDuringBuild so headless stills (false) still capture manually.
      if (this.renderDuringBuild && this.effectivePreview() === 'hold') this.render();
      // DD-029: terminal preparation stage — coincident with `buildComplete` above.
      this.emit({ type: 'stage', stage: 'ready' });
    }
  }

  /** Synchronously finish all pending uploads (tests; also useful before capture). */
  flushBuild(): void {
    while (this.pendingChunks.length > 0 && !this.disposed) {
      this.buildTick();
    }
  }

  /** Number of layers in the retained IR (slider bounds for consumers). */
  get layerCount(): number {
    return this.ir?.layers.length ?? 0;
  }

  /** Number of IR segments (scrub-slider bounds for consumers). */
  get segmentCount(): number {
    return this.ir?.segments.count ?? 0;
  }

  /**
   * Pick the IR segment under a pointer, or null (#184 — click a segment → its G-code source line via
   * `sourceLineOfSegment` in `@chestnutlabs/toolpath-core`). `ndcX`/`ndcY` are normalized device coords (each in [-1, 1]); a
   * consumer converts a canvas click with `(x/w)*2-1`, `-(y/h)*2+1`. `threshold` is the world-space
   * line hit radius — auto-derived from the model size when omitted. Lines mode; tube meshes resolve
   * when they carry a vertex→segment table.
   */
  pickSegment(ndcX: number, ndcY: number, threshold?: number): number | null {
    if (this.chunkMeshes.length === 0) return null;
    this.pointer.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointer, this.stage.activeCamera);
    this.raycaster.params.Line.threshold = threshold ?? this.pickThreshold();
    for (const hit of this.raycaster.intersectObjects(this.chunkMeshes, false)) {
      if (hit.index === undefined) continue;
      const seg = resolveHitSegment(hit.object as LineSegments, hit.index);
      if (seg !== null) return seg;
    }
    return null;
  }

  /** Forgiving click radius (~0.5% of the model diagonal) that scales with model size. */
  private pickThreshold(): number {
    const b = this.ir?.bounds;
    if (b === undefined || !isFiniteBox(b)) return 0.5;
    return Math.max(0.2, 0.005 * Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z));
  }

  /**
   * Clip rendering to an inclusive layer range (§4.5). Draw-range trims on the
   * existing chunk geometry only — no rebuild, no new allocations.
   */
  setLayerRange(startLayer: number, endLayer: number): void {
    if (this.disposed) return;
    this.startLayer = Math.max(0, Math.floor(startLayer));
    this.endLayer = Math.floor(endLayer);
    this.applyDrawState();
    this.render();
  }

  /**
   * Scrub: render only segments with IR index <= segIndex (within the layer
   * range). `null` clears the scrub cut.
   */
  setScrubPosition(segIndex: number | null): void {
    if (this.disposed) return;
    this.scrubSegIndex = segIndex === null ? null : Math.max(-1, Math.floor(segIndex));
    this.applyDrawState();
    this.render();
  }

  /**
   * Opt-in retraction/deretraction markers (DD-009 D1, #148). Points at each
   * retract (warm) / unretract (cool) event; clipped by the same layer/scrub
   * window as the toolpath. Capability-honest: no markers when the IR carries no
   * retraction events (`capabilities.retractions !== 'known'`).
   */
  setShowRetractions(visible: boolean): void {
    if (this.disposed) return;
    this.showRetractions = visible;
    this.updateRetractionMarkers();
    this.render();
  }

  /** True when the current IR actually carries positioned retraction events. */
  get hasRetractions(): boolean {
    return this.ir?.header.capabilities['retractions'] === 'known';
  }

  private buildRetractionMarkers(): void {
    if (this.retractionPoints !== null) {
      this.toolpathGroup.remove(this.retractionPoints);
      (this.retractionPoints.geometry as BufferGeometry).dispose();
      this.retractionPoints = null;
    }
    this.retractionSegIndices = new Uint32Array(0);
    const events = this.ir?.retractions ?? [];
    if (events.length === 0) return;
    const positions = new Float32Array(events.length * 3);
    const colors = new Float32Array(events.length * 3);
    const segIdx = new Uint32Array(events.length);
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      // Raw printer coords — the scene root's rotation handles Z-up→Y-up, like all
      // other geometry under toolpathGroup (cf. updateMarker).
      positions[i * 3] = e.x;
      positions[i * 3 + 1] = e.y;
      positions[i * 3 + 2] = e.z;
      // retract = warm (0xff6d00), unretract = cool (0x00b8d4)
      const warm = e.kind === 'retract';
      colors[i * 3] = warm ? 1.0 : 0.0;
      colors[i * 3 + 1] = warm ? 0.43 : 0.72;
      colors[i * 3 + 2] = warm ? 0.0 : 0.83;
      segIdx[i] = e.segIndex;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    const points = new Points(geometry, this.retractionMaterial);
    points.renderOrder = 11; // above the progress marker (10) and ghost
    points.frustumCulled = false;
    this.retractionSegIndices = segIdx;
    this.retractionPoints = points;
    this.toolpathGroup.add(points);
  }

  private updateRetractionMarkers(): void {
    const points = this.retractionPoints;
    if (points === null) return;
    if (!this.showRetractions || !this.hasRetractions) {
      points.visible = false;
      return;
    }
    points.visible = true;
    // Clip to the current visible segment window (events are recorded in segIndex order).
    const win = this.visibleSegWindow();
    const idx = this.retractionSegIndices;
    let start = 0;
    while (start < idx.length && idx[start] < win.lo) start++;
    let end = start;
    while (end < idx.length && idx[end] <= win.hi) end++;
    (points.geometry as BufferGeometry).setDrawRange(start, Math.max(0, end - start));
  }

  /** The [lo, hi] segment-index window currently drawn, from layer range + scrub. */
  private visibleSegWindow(): { lo: number; hi: number } {
    const ir = this.ir;
    if (ir === null || ir.layers.length === 0) return { lo: 0, hi: Infinity };
    const last = ir.layers.length - 1;
    const start = Math.min(Math.max(0, this.startLayer), last);
    const end = Math.min(Math.max(start, this.endLayer === Infinity ? last : this.endLayer), last);
    const lo = ir.layers[start].segStart;
    let hi = ir.layers[end].segEnd;
    if (this.scrubSegIndex !== null) hi = Math.min(hi, this.scrubSegIndex);
    return { lo, hi };
  }

  /** Toggle a move kind (extrusion/travel) on or off (whole-chunk visibility, §4.3). */
  setKindVisible(kind: GeometryChunk['kind'], visible: boolean): void {
    if (this.disposed) return;
    this.kindVisible[kind] = visible;
    this.applyDrawState();
    this.render();
  }

  /**
   * Show or hide a single `FeatureRole` — e.g. hide `Skirt`/`Brim` to declutter a part preview,
   * or isolate `Support`. Feature roles live per-segment inside the extrusion geometry (unlike move
   * kinds, which are whole chunks), so hidden segments are collapsed to NaN positions and the GPU
   * discards them; the original positions are restored when the role is shown again.
   *
   * Only meaningful when the file carried feature annotations (`capabilities.featureRoles === 'known'`
   * — gate the UI on it, like the feature color mode); on an unannotated file every segment is
   * `Unknown` and hiding a specific role is a no-op. Untouched geometry (no role hidden) is
   * byte-identical to before this call existed. Interacts cleanly with layer clip and scrub.
   */
  setFeatureRoleVisible(role: FeatureRoleValue, visible: boolean): void {
    if (this.disposed) return;
    if (visible) this.hiddenFeatureRoles.delete(role);
    else this.hiddenFeatureRoles.add(role);
    this.applyFeatureVisibility();
    this.render();
  }

  /** The feature roles currently hidden via {@link setFeatureRoleVisible} (for state persistence). */
  getHiddenFeatureRoles(): FeatureRoleValue[] {
    return [...this.hiddenFeatureRoles] as FeatureRoleValue[];
  }

  private applyFeatureVisibility(): void {
    for (const mesh of this.chunkMeshes) {
      const chunk = mesh.userData.chunk as GeometryChunk | undefined;
      if (chunk) this.applyFeatureVisibilityToMesh(mesh, chunk);
    }
  }

  /**
   * Collapse hidden-feature-role segments in one extrude mesh to NaN (GPU-discarded), restoring from a
   * lazily-saved base copy when nothing is hidden. No-op for travel/wipe chunks (feature roles are an
   * extrusion channel) and when no role is hidden and none ever was on this mesh — so unused = free.
   */
  private applyFeatureVisibilityToMesh(mesh: LineSegments | Mesh, chunk: GeometryChunk): void {
    if (this.ir === null || chunk.kind !== 'extrude') return;
    const posAttr = (mesh.geometry as BufferGeometry).getAttribute('position') as BufferAttribute;
    const arr = posAttr.array as Float32Array;
    let base = mesh.userData.baseFeaturePositions as Float32Array | undefined;
    if (this.hiddenFeatureRoles.size === 0) {
      if (base !== undefined) {
        arr.set(base); // restore, then release the base copy
        posAttr.needsUpdate = true;
        mesh.userData.baseFeaturePositions = undefined;
      }
      return;
    }
    if (base === undefined) {
      base = arr.slice();
      mesh.userData.baseFeaturePositions = base;
    }
    const feature = this.ir.segments.feature;
    const vertexSegment = mesh.userData.vertexSegment as Uint32Array | undefined;
    const vcount = arr.length / 3;
    for (let v = 0; v < vcount; v++) {
      const inChunk = vertexSegment !== undefined ? vertexSegment[v] : v >> 1;
      const globalSeg = chunk.segIndices[inChunk];
      if (this.hiddenFeatureRoles.has(feature[globalSeg])) {
        arr[v * 3] = NaN;
        arr[v * 3 + 1] = NaN;
        arr[v * 3 + 2] = NaN;
      } else {
        arr[v * 3] = base[v * 3];
        arr[v * 3 + 1] = base[v * 3 + 1];
        arr[v * 3 + 2] = base[v * 3 + 2];
      }
    }
    posAttr.needsUpdate = true;
  }

  /**
   * Capability gate (§4.6): feature coloring needs the IR to actually carry
   * feature roles — `featureRoles: 'unavailable'` means the UI must disable it,
   * not render fabricated colors. Single/tool modes are always available.
   */
  isColorModeAvailable(mode: ColorMode['mode']): boolean {
    if (mode === 'feature') {
      const conf = this.ir?.header.capabilities['featureRoles'];
      return conf !== undefined && conf !== 'unavailable';
    }
    if (mode === 'colorChange') {
      const conf = this.ir?.header.capabilities['colorChanges'];
      return conf !== undefined && conf !== 'unavailable';
    }
    if (mode === 'object') {
      // Color-by-object needs the object channel populated (#178) — M486/EXCLUDE_OBJECT files.
      const conf = this.ir?.header.capabilities['objects'];
      return conf !== undefined && conf !== 'unavailable';
    }
    if (mode === 'feedrate') {
      // Color-by-speed needs known feedrates (#177) — always populated by the parser, but honor a
      // consumer/adapter that reports it unavailable rather than fabricating a speed heatmap.
      const conf = this.ir?.header.capabilities['feedrate'];
      return conf !== 'unavailable';
    }
    if (mode === 'layerHeight') {
      // Color-by-layer-height needs a real planar layer table (#179); a non-planar/CNC IR
      // (`layers: 'unavailable'`) collapses every segment to one layer, so the mode is not meaningful.
      const conf = this.ir?.header.capabilities['layers'];
      return conf !== undefined && conf !== 'unavailable';
    }
    if (mode === 'power') {
      // Color-by-power needs the `toolPower` modal channel captured (#189) — present only when the parse
      // requested it and a tool-state was seen (or a CNC dialect reported it). Absent → not available.
      const conf = this.ir?.header.capabilities['toolPower'];
      return conf !== undefined && conf !== 'unavailable';
    }
    // 'moveKind' (cut-vs-rapid) reads the always-present kind channel → always available, like single/tool.
    return true;
  }

  /** True when the current IR carries M600 color-change boundaries (#147, DD-009 D2). */
  get hasColorChanges(): boolean {
    return this.ir?.header.capabilities['colorChanges'] === 'known';
  }

  private applyDrawState(): void {
    // No ir-null guard: preview meshes (which exist before any final IR) still
    // honor kind visibility; the per-mesh path guards the IR-dependent work.
    for (const mesh of this.chunkMeshes) {
      const chunk = mesh.userData.chunk as GeometryChunk | undefined;
      if (chunk) this.applyDrawStateToMesh(mesh, chunk);
    }
    this.updateMarker();
    this.updateRetractionMarkers();
  }

  /**
   * The overlay's completed/ghost cut segment indices, or null when the overlay is hidden.
   * The completed cut sits at the band's lower edge, the ghost starts after its upper edge
   * (DD-006 §4.5); a point position (`known`) collapses the band to nothing.
   */
  private overlayCuts(): { lo: number; hi: number } | null {
    if (this.presentationMode === 'hidden' || this.progress === null) return null;
    const p = this.progress;
    const lo = p.band !== null ? p.band[0] - 1 : (p.segIndex ?? -1);
    const hi = p.band !== null ? p.band[1] : (p.segIndex ?? -1);
    // A point band ([s, s]) means exact: completed through s, no emphasis segments.
    if (p.band !== null && p.band[0] === p.band[1]) return { lo: p.band[0], hi: p.band[1] };
    return { lo, hi };
  }

  private applyDrawStateToMesh(mesh: LineSegments | Mesh, chunk: GeometryChunk): void {
    if (mesh.userData.preview === true) {
      // Preview meshes: slice-local indices — kind visibility only, no clipping.
      mesh.visible = this.kindVisible[chunk.kind];
      return;
    }
    if (this.ir === null) return;
    if (!this.kindVisible[chunk.kind]) {
      mesh.visible = false;
      this.setOverlayMeshes(mesh, chunk, null, false);
      return;
    }
    // User scrub always wins the cut (D5); otherwise the overlay's completed cut applies.
    const scrubActive = this.scrubSegIndex !== null;
    const overlay = this.overlayCuts();
    const upper = scrubActive ? (this.scrubSegIndex as number) : overlay !== null ? overlay.lo : undefined;
    const state = computeDrawState(this.ir, chunk, this.startLayer, this.endLayer, upper);
    mesh.visible = state.visible;
    // Segment-uniform draw units (§4.5, identical contract in both quality modes):
    // lines = 2 vertices/segment; tubes = indicesPerSegment indices/segment.
    const units = (mesh.userData.drawUnitsPerSegment as number | undefined) ?? 2;
    (mesh.geometry as BufferGeometry).setDrawRange(state.drawStart * units, state.drawCount * units);
    this.setOverlayMeshes(mesh, chunk, overlay, scrubActive);
  }

  /**
   * Maintain the per-chunk ghost/band overlay passes (DD-006 §4.5). Both are LineSegments
   * over the chunk's LINE positions — in tubes mode this *is* the required line-style ghost
   * (§8), and no geometry is duplicated in lines mode (the position attribute is shared).
   * During user scrub the ghost is dropped (scrub owns the cut) but the band emphasis stays.
   */
  private setOverlayMeshes(
    mesh: LineSegments | Mesh,
    chunk: GeometryChunk,
    overlay: { lo: number; hi: number } | null,
    scrubActive: boolean
  ): void {
    let ghost = mesh.userData.overlayGhost as LineSegments | undefined;
    let band = mesh.userData.overlayBand as LineSegments | undefined;
    if (overlay === null) {
      if (ghost !== undefined) ghost.visible = false;
      if (band !== undefined) band.visible = false;
      return;
    }
    if (ghost === undefined) {
      // Lazy warm-up on the first live observation. Lines mode shares the main mesh's
      // position attribute; tubes mode wraps the chunk's (retained) line positions.
      const mainIsLines = (mesh.userData.drawUnitsPerSegment as number | undefined) === 2;
      const position = mainIsLines
        ? ((mesh.geometry as BufferGeometry).getAttribute('position') as BufferAttribute)
        : new BufferAttribute(chunk.positions, 3);
      const makePass = (material: LineBasicMaterial, name: string): LineSegments => {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', position);
        const pass = new LineSegments(geometry, material);
        pass.name = `${name}:${chunk.kind}:${chunk.layerStart}-${chunk.layerEnd}`;
        pass.userData.overlayFor = mesh;
        this.toolpathGroup.add(pass);
        return pass;
      };
      ghost = makePass(this.ghostMaterial, 'overlay-ghost');
      band = makePass(this.bandMaterial, 'overlay-band');
      mesh.userData.overlayGhost = ghost;
      mesh.userData.overlayBand = band;
    }
    const states = computeOverlayDrawStates(
      this.ir as ToolpathIR,
      chunk,
      this.startLayer,
      this.endLayer,
      overlay.lo,
      overlay.hi
    );
    ghost.visible = !scrubActive && states.ghost.visible;
    (ghost.geometry as BufferGeometry).setDrawRange(states.ghost.drawStart * 2, states.ghost.drawCount * 2);
    (band as LineSegments).visible = states.band.visible;
    (band as LineSegments).material = this.presentationMode === 'stale' ? this.staleBandMaterial : this.bandMaterial;
    ((band as LineSegments).geometry as BufferGeometry).setDrawRange(
      states.band.drawStart * 2,
      states.band.drawCount * 2
    );
  }

  /** Position marker: shown only for `known` positions — a point for an approximate tier
   *  would be false precision (DD-006 §4.5); approximate tiers get the band instead. */
  private updateMarker(): void {
    const p = this.progress;
    const show =
      this.ir !== null &&
      this.presentationMode !== 'hidden' &&
      p !== null &&
      p.confidence === 'known' &&
      p.segIndex !== null;
    if (!show) {
      if (this.markerMesh !== null) this.markerMesh.visible = false;
      return;
    }
    if (this.markerMesh === null) {
      this.markerMesh = new Mesh(new SphereGeometry(1.5, 16, 12), this.markerMaterial);
      this.markerMesh.name = 'overlay-marker';
      this.markerMesh.userData.overlayMarker = true;
      this.markerMesh.renderOrder = 10; // after the toolpath — depthTest is off
      this.toolpathGroup.add(this.markerMesh);
    }
    const ir = this.ir as ToolpathIR;
    // Model-relative size (fixed mm vanish on large models / small canvases), clamped sane.
    const b = ir.bounds;
    if (isFiniteBox(b)) {
      const modelRadius = Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 2;
      this.markerMesh.scale.setScalar(Math.max(1.5, Math.min(5, modelRadius * 0.035)) / 1.5);
    }
    const seg = (p as MappedProgress).segIndex as number;
    this.markerMesh.position.set(ir.segments.x1[seg], ir.segments.y1[seg], ir.segments.z1[seg]);
    this.markerMesh.material = this.presentationMode === 'stale' ? this.staleMarkerMaterial : this.markerMaterial;
    this.markerMesh.visible = true;
  }

  /**
   * Live-progress overlay input (DD-006 §4.5): a `MappedProgress` from the core mapper, or
   * null to hide the overlay entirely. Presentation is decided by confidence — exact gets a
   * marker, approximate gets an uncertainty band, stale grays out, unavailable hides — and
   * every mode change emits `progress-presentation-changed`.
   */
  setProgress(p: MappedProgress | null): void {
    if (this.disposed) return;
    this.progress = p;
    let mode: ProgressPresentationMode;
    let reason: string | undefined;
    if (p === null || p.confidence === 'unavailable') {
      mode = 'hidden';
      reason = p?.notes[0]?.code;
    } else if (p.stale) {
      mode = 'stale';
      reason = 'observation-stale';
    } else {
      mode = p.confidence === 'known' ? 'exact' : 'band';
    }
    if (mode !== this.presentationMode) {
      this.presentationMode = mode;
      this.emit(
        reason === undefined
          ? { type: 'progress-presentation-changed', mode }
          : { type: 'progress-presentation-changed', mode, reason }
      );
    }
    this.applyDrawState();
    this.render();
  }

  /** Current overlay presentation (DD-006 §4.5) — mirrors the last emitted mode. */
  get progressPresentation(): ProgressPresentationMode {
    return this.presentationMode;
  }

  /** The perspective lens, vertical field of view in degrees (DD-032 §4.2). */
  get cameraFov(): number {
    return this.stage.fov;
  }

  /**
   * Change the perspective lens live (DD-032 §4.2) — delegates to the shared stage, which dolly-compensates
   * (no re-fit, no `camera-changed`). While orthographic the value is remembered and applied on the switch
   * back. Throws `RangeError` outside [10, 120].
   */
  setCameraFov(fov: number): void {
    this.stage.setFov(fov);
  }

  /**
   * Set the resting pixel ratio live: a number in (0, 4], or `'device'` (DPR capped at 2, followed live).
   * A gesture in progress keeps its interaction-quality reduction and settles on the new ratio. Throws
   * `RangeError` otherwise. The default `capture()` size does not change.
   */
  setPixelRatio(ratio: PixelRatioOption): void {
    this.stage.setPixelRatio(ratio);
  }

  /** Switch the camera projection (#150, DD-009 D3) — delegates to the shared stage. */
  setCameraMode(mode: CameraMode): void {
    this.stage.setCameraMode(mode);
  }

  /** Snap to a preset orientation (#268) — delegates to the shared stage. */
  setView(view: CameraView): void {
    this.stage.setView(view);
  }

  /** Read the current camera as a serializable {@link CameraState} (scene coords, #268). */
  getCameraState(): CameraState {
    return this.stage.getCameraState();
  }

  /** Restore a {@link CameraState} verbatim (#268) — no re-fit to the current model's bounds. */
  setCameraState(state: CameraState): void {
    this.stage.setCameraState(state);
  }

  /**
   * Capture the current view as an image `Blob` (DD-030 D1) — delegates to the shared stage. With
   * `includeBuildVolume: false` the whole build-volume group (grid/bed/origin/cage) is hidden for the
   * off-screen render only, so `background:'transparent'` yields a clean toolpath-only cutout (parity
   * with `ModelRenderer` thumbnails). The live view is untouched: the visibility is restored
   * synchronously before control returns to the event loop, so no intermediate frame is ever painted.
   */
  async capture(opts?: CaptureOptions): Promise<Blob> {
    const group = this.volumeGroup;
    if (opts?.includeBuildVolume !== false || group === null) return this.stage.capture(opts);
    // The stage applies this around its synchronous render-to-target only (and undoes it before its live
    // repaint), so the hidden volume never spans the async encode: an interleaved live frame or a second
    // overlapping capture would otherwise see (and "restore" to) the hidden state.
    return this.stage.capture(opts, () => {
      const prevVisible = group.visible;
      group.visible = false;
      return () => {
        group.visible = prevVisible;
      };
    });
  }

  /**
   * Choose the bounds to frame to (#306/#6, DD-026 D5). `frameContent: 'object'` frames the printed
   * **model**, excluding skirt/prime/purge/tower, using the classifier's `modelBounds` when available,
   * then the object-channel `objectBounds`, then (or for `'all'`) the full extrude bounds. The
   * `modelBounds → objectBounds → bounds` precedence means a label-less file that still marks its
   * housekeeping frames the model, and a Bambu tower inside an object bracket no longer inflates the
   * frame. Returns null when nothing is finite (empty IR).
   */
  private frameBounds(): { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } | null {
    const ir = this.ir;
    if (ir === null) return null;
    if (this.frameContentMode === 'object') {
      if (isFiniteBox(ir.modelBounds)) return ir.modelBounds;
      if (isFiniteBox(ir.objectBounds)) return ir.objectBounds;
    }
    if (isFiniteBox(ir.bounds)) return ir.bounds;
    // A travel-only file (a pen plotter: no Extrude, no Cut) has EMPTY productive bounds; frame its
    // drawing, travel included, rather than the bed (#580). Only the empty sentinel qualifies: bounds
    // poisoned with Infinity/NaN keep the bed fallback (#501).
    return isEmptyBox(ir.bounds) && isFiniteBox(ir.boundsWithTravel) ? ir.boundsWithTravel : null;
  }

  /** Fit the camera to the toolpath bounds (falls back to the preview bounds, then the build volume). */
  frame(): void {
    if (this.disposed) return;
    const b = this.frameBounds();
    const center = new Vector3();
    let radius = 100;
    if (b) {
      center.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
      radius = Math.max(10, center.distanceTo(new Vector3(b.min.x, b.min.y, b.min.z)));
    } else if (this.previewBounds !== null) {
      // Progressive preview: frame what has streamed in so far.
      const p = this.previewBounds;
      center.set((p.min.x + p.max.x) / 2, (p.min.y + p.max.y) / 2, (p.min.z + p.max.z) / 2);
      radius = Math.max(10, center.distanceTo(p.min));
    } else if (this.volumeDef) {
      // No toolpath yet: the bed is corner-origin, so its center is (x/2, y/2).
      center.set(this.volumeDef.x / 2, this.volumeDef.y / 2, 0);
      radius = Math.max(10, Math.max(this.volumeDef.x, this.volumeDef.y) * 0.75);
    }
    // The shared stage applies the 3/4 framing pose, sizes the ortho frustum, and derives the
    // zoom-distance clamps from the radius (single-sourced so ModelRenderer frames identically).
    this.stage.frameTo(center, radius);
  }

  /**
   * Switch color mode (attribute rewrite, no geometry rebuild — §4.6). Returns
   * false (and emits an error event) when the mode is capability-gated off. Throws a `RangeError` for an
   * invalid mode (see `checkColorMode`); the previous mode stays in effect.
   */
  setColorMode(mode: ColorMode): boolean {
    checkColorMode(mode);
    if (!this.isColorModeAvailable(mode.mode)) {
      this.emit({
        type: 'error',
        code: 'E_COLOR_MODE_UNAVAILABLE',
        message: `color mode '${mode.mode}' is unavailable: the IR does not carry the required capability ('unavailable' or missing)`
      });
      return false;
    }
    this.colorMode = mode;
    if (this.ir === null) return true;
    // Recolor = attribute rewrite, no geometry rebuild (§4.6) — both quality modes.
    for (const mesh of this.chunkMeshes) {
      const chunk = mesh.userData.chunk as GeometryChunk | undefined;
      if (!chunk) continue;
      const vertexSegment = mesh.userData.vertexSegment as Uint32Array | undefined;
      const colors = vertexSegment
        ? this.tubeVertexColors(chunk, vertexSegment)
        : buildChunkColors(this.ir, chunk, mode);
      (mesh.geometry as BufferGeometry).setAttribute('color', new BufferAttribute(colors, 3));
    }
    this.render();
    return true;
  }

  /** Extrude (tube) material for the current theme preset (#153). Lines geometry is unlit. */
  private makeExtrudeMaterial(): MeshLambertMaterial | MeshStandardMaterial {
    return this.resolvedTheme.materialPreset === 'glossy'
      ? new MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.1 })
      : new MeshLambertMaterial({ vertexColors: true });
  }

  /** Grid/box styling for the build volume from the current theme (#153). */
  private volumeStyle(): BuildVolumeStyle {
    return volumeStyle(this.resolvedTheme, this.cageVisible);
  }

  /**
   * Show/hide the build-volume wireframe **cage** independently of the bed/plate (#306/#6). Toggles the
   * named `volumeCage` child in place (no geometry rebuild); persists so a later volume rebuild honors it.
   */
  setBuildVolumeCage(visible: boolean): void {
    if (this.disposed) return;
    this.cageVisible = visible;
    const cage = this.volumeGroup?.getObjectByName('volumeCage');
    if (cage !== undefined) cage.visible = visible;
    this.render();
  }

  /**
   * Frame the printed **model** vs. **all** extrusion (#306/#6, DD-026 D5/D6). `'object'` excludes
   * skirt/prime/purge/tower via the `modelBounds → objectBounds` precedence so housekeeping doesn't
   * shrink the model in view — but only when the file is classifiable; when neither is available (a
   * genuinely unclassifiable file, e.g. an unmarked prime with no object channel) it discloses an
   * honest `error` and frames all extrusion. Re-frames.
   */
  setFrameContent(mode: 'object' | 'all'): void {
    if (this.disposed) return;
    this.frameContentMode = mode;
    if (
      mode === 'object' &&
      this.ir !== null &&
      !isFiniteBox(this.ir.modelBounds) &&
      !isFiniteBox(this.ir.objectBounds)
    ) {
      const confidence = this.ir.header.capabilities.nonModelClassification ?? 'unavailable';
      this.emit({
        type: 'error',
        code: 'E_FRAME_CONTENT_UNAVAILABLE',
        message: `frameContent 'object' cannot isolate the model (nonModelClassification: ${confidence}); framing all productive moves (extrusion or cut)`
      });
    }
    this.frame();
  }

  /** Toggle interaction-aware quality (DD-020, #306/2) — delegates to the shared stage. */
  setInteractionQuality(mode: 'off' | 'auto'): void {
    this.stage.setInteractionQuality(mode);
  }

  /** OrbitControls 'change' (the stage wires this internally; retained for tests). */
  private onInteractionFrame(): void {
    this.stage.onInteractionFrame();
  }

  /** OrbitControls settle (the stage wires this internally; retained for tests). */
  private settleInteraction(): void {
    this.stage.settleInteraction();
  }

  /**
   * Set (or clear) the scene background from the theme. Null leaves three's default; a `{ top, bottom }`
   * gradient becomes an sRGB ramp texture (DD-032 §4.1), and the previous one is disposed first.
   */
  private applyBackground(): void {
    const bg = this.resolvedTheme.background;
    this.backdrop?.dispose();
    this.backdrop = null;
    if (bg !== null && typeof bg === 'object') {
      this.backdrop = createBackdrop(bg);
      this.scene.background = this.backdrop.texture;
    } else {
      this.scene.background = bg === null ? null : new Color(bg);
    }
  }

  /**
   * The contact-shadow footprint (DD-032 §4.1): the classifier's `modelBounds`, then `objectBounds`, then
   * all extrusion — the DD-026 precedence, independent of `frameContent`. Null with no final IR.
   */
  private shadowFootprint(): ShadowFootprint | null {
    const ir = this.ir;
    if (ir === null) return null;
    if (isFiniteBox(ir.modelBounds)) return ir.modelBounds;
    if (isFiniteBox(ir.objectBounds)) return ir.objectBounds;
    return isFiniteBox(ir.bounds) ? ir.bounds : null;
  }

  /**
   * (Re)build the contact shadow as a child of the build-volume group (DD-032 §4.1): it belongs to the
   * plate, so it is absent without a volume, hidden with it by `capture({ includeBuildVolume: false })`,
   * and freed by the volume's dispose walk. Absent when the theme sets no `contactShadow` or there is
   * no content.
   */
  private refreshContactShadow(): void {
    const group = this.volumeGroup;
    if (group === null) return;
    const old = group.getObjectByName('contactShadow');
    if (old !== undefined) {
      disposeBuildVolume(old); // frees geometry, material and its alpha map
      group.remove(old);
    }
    // A file with content but no Extrude (CNC, laser, plotter) works at or below Z 0, where an opaque plate
    // and a shadow decal would hide it (#580): the plate turns see-through and the shadow is dropped.
    const subtractive = this.ir !== null && this.ir.segments.count > 0 && !this.irHasExtrude;
    for (const name of ['bedSurface', 'bedSurfaceEdge']) {
      const mesh = group.getObjectByName(name) as Mesh | undefined;
      if (mesh === undefined) continue;
      const m = mesh.material as MeshBasicMaterial; // both plate factories (build-volume.ts) pass a MeshBasicMaterial
      // The themed look is remembered on first change, so a later FDM file on the same volume restores it.
      const base = (mesh.userData.plateBase ??= { opacity: m.opacity, transparent: m.transparent }) as {
        opacity: number;
        transparent: boolean;
      };
      m.opacity = subtractive ? Math.min(base.opacity, SUBTRACTIVE_PLATE_OPACITY) : base.opacity;
      const transparent = subtractive ? true : base.transparent;
      // three does not recompile a program when `transparent` flips; ask for it so an opaque-compiled plate
      // really turns see-through (and back).
      if (m.transparent !== transparent) m.needsUpdate = true;
      m.transparent = transparent;
    }
    const cs = this.resolvedTheme.contactShadow;
    if (cs === undefined || subtractive) return;
    const shadow = createContactShadow(this.shadowFootprint(), cs.opacity);
    if (shadow !== null) group.add(shadow);
  }

  /**
   * Apply a bounded declarative theme (#153, DD-009 D4), replacing the current one:
   * unspecified fields reset to {@link DEFAULT_THEME}. Restyles lights, background,
   * the build-volume grid/box, and swaps the extrude (tube) material preset live —
   * disposing replaced materials/geometry. Lines geometry and the semantic marker/
   * overlay/origin colors are unaffected.
   */
  setTheme(theme: Theme): void {
    if (this.disposed) return;
    const prevPreset = this.resolvedTheme.materialPreset;
    this.resolvedTheme = resolveTheme(theme);
    const t = this.resolvedTheme;
    this.hemiLight.color.set(t.hemisphereSky as string | number);
    this.hemiLight.groundColor.set(t.hemisphereGround as string | number);
    this.hemiLight.intensity = t.hemisphereIntensity;
    this.dirLight.color.set(t.directionalColor as string | number);
    this.dirLight.intensity = t.directionalIntensity;
    this.applyBackground();
    // Rebuild the build volume with the new grid/box styling (reuses the dispose walk).
    if (this.volumeDef !== null && this.volumeGroup !== null) {
      disposeBuildVolume(this.volumeGroup);
      this.root.remove(this.volumeGroup);
      this.volumeGroup = createBuildVolume(this.volumeDef, this.volumeStyle());
      this.root.add(this.volumeGroup);
      this.refreshContactShadow();
    }
    // Swap the tube material preset only when it actually changed (avoids churn/leaks).
    if (t.materialPreset !== prevPreset) {
      for (const mesh of this.chunkMeshes) {
        if (mesh.userData.vertexSegment === undefined) continue; // lines mesh: unaffected
        const old = (mesh as Mesh).material as MeshLambertMaterial | MeshStandardMaterial | undefined;
        (mesh as Mesh).material = this.makeExtrudeMaterial();
        old?.dispose();
      }
    }
    this.render();
  }

  resize(width: number, height: number): void {
    this.stage.resize(width, height);
  }

  render(): void {
    // DD-027: capture time-to-first-render for the current build (once, on the first frame after a build).
    if (this.firstRenderMs === null && this.buildStartMs !== null) {
      this.firstRenderMs = performance.now() - this.buildStartMs;
    }
    this.stage.render();
  }

  /**
   * The latest render-diagnostics snapshot (DD-027), or `null` before the first build. `parseMs` and
   * `totalReadyMs` are `null` on this renderer-produced snapshot, and stay `null`: the snapshot is frozen and
   * core passes it through unchanged.
   */
  getRenderStats(): RenderStats | null {
    return this.lastRenderStats;
  }

  /** Probe the stage's live GL context once (cached); the renderer string never changes for a context. */
  private ensureGpuInfo(): GpuInfo {
    if (this.gpuInfo === null) {
      this.gpuInfo = probeGpuInfo(this.stage.gl);
    }
    return this.gpuInfo;
  }

  /** Build a `RenderStats` snapshot from current build state + probed GPU info (DD-027 §4/§5). */
  private assembleRenderStats(): RenderStats {
    const gpu = this.gpuInfo ?? this.ensureGpuInfo();
    const build = this.buildResult;
    // Sum vertices + geometry bytes over the built chunk meshes (userData.chunk marks ours). This is the
    // ACTUAL uploaded geometry — in tubes mode the ring vertices, not the pre-tube line vertices.
    let vertexCount = 0;
    let geometryBytes = 0;
    let drawCalls = 0;
    for (const child of this.toolpathGroup.children) {
      const geom = (child as { geometry?: unknown }).geometry as
        | {
            attributes?: Record<string, { count?: number; array?: { byteLength?: number } }>;
            index?: { array?: { byteLength?: number } };
          }
        | undefined;
      if (geom === undefined || (child as { userData?: { chunk?: unknown } }).userData?.chunk === undefined) continue;
      drawCalls++;
      const pos = geom.attributes?.position;
      if (typeof pos?.count === 'number') vertexCount += pos.count;
      for (const key of Object.keys(geom.attributes ?? {})) {
        const bl = geom.attributes?.[key]?.array?.byteLength;
        if (typeof bl === 'number') geometryBytes += bl;
      }
      const idxBytes = geom.index?.array?.byteLength;
      if (typeof idxBytes === 'number') geometryBytes += idxBytes;
    }
    const isTubes = this.active === 'tubes';
    return freezeRenderStats({
      backend: '3d-webgl',
      webglVersion: gpu.webglVersion,
      capability: gpu.capability,
      gpuRenderer: gpu.gpuRenderer,
      gpuVendor: gpu.gpuVendor,
      geometryMode: this.active,
      sourceSegmentCount: this.ir?.segments.count ?? 0,
      renderedSegmentCount: build?.totalSegmentsIncluded ?? 0,
      decimationApplied: build?.decimationApplied ?? 1,
      vertexCount: drawCalls > 0 ? vertexCount : null,
      drawCalls,
      tubeBytes: isTubes ? geometryBytes : null,
      tubeByteBudget: this.constrainingTubeBudget,
      buildParallelism: this.buildParallelism,
      workerCount: this.poolWorkerCount,
      qualityMode: this.qualityMode,
      disclosures: [...this.buildDisclosures],
      disclosureRecords: this.buildDisclosureRecords.map((r) => ({ code: r.code, params: { ...r.params } })),
      // Renderer-side timings; parse-spanning ones are core's to fill (DD-027 Phase 2).
      parseMs: null,
      geometryBuildMs: this.buildStartMs === null ? null : performance.now() - this.buildStartMs,
      firstRenderMs: this.firstRenderMs,
      totalReadyMs: null
    });
  }

  /**
   * Apply a build volume after construction (DD-005 §4.2 amendment: parse →
   * discover machine geometry → apply, no renderer reconstruction). Accepts a
   * plain BuildVolumeDef or a discovered MachineGeometry (circular/polygon beds
   * render as their bounding volume in v1). Emits `machine-geometry-mismatch`
   * when a consumer-configured volume disagrees with a discovered one by >1 mm. Throws `RangeError` for a
   * volume that cannot be drawn (non-finite size/pitch, or over 10 000 grid lines per axis); the current
   * volume is left in place. A discovered `MachineGeometry` that cannot be drawn does NOT throw: it emits an
   * `error` event with code `machine-geometry-invalid` (before any `machine-geometry-mismatch`) and keeps the
   * current volume.
   */
  setBuildVolume(def: BuildVolumeDef | MachineGeometry): void {
    if (this.disposed) return;
    const discovered = 'bed' in def;
    const next = 'bed' in def ? machineToVolume(def) : def;
    // Build first: createBuildVolume throws RangeError for a volume it cannot draw, and the current volume
    // must survive that untouched (not be left disposed but still referenced). A consumer-passed def keeps
    // the typed throw. A bed DISCOVERED in a file is inferred data: a bad one must not lose the toolpath or
    // the renderer bind, so it is reported as an `error` event and the current volume is kept.
    let group: Group;
    try {
      group = createBuildVolume(next, this.volumeStyle());
    } catch (err) {
      if (!discovered || !(err instanceof RangeError)) throw err;
      this.emit({
        type: 'error',
        code: 'machine-geometry-invalid',
        message: `file-discovered bed rejected: ${err.message}`
      });
      return;
    }
    if (this.volumeDef !== null && discovered) {
      const dx = Math.abs(this.volumeDef.x - next.x);
      const dy = Math.abs(this.volumeDef.y - next.y);
      if (dx > 1 || dy > 1) {
        this.emit({
          type: 'error',
          code: 'machine-geometry-mismatch',
          message:
            `file-discovered bed ${next.x}×${next.y} differs from the configured ` +
            `${this.volumeDef.x}×${this.volumeDef.y} — this file may target a different printer`
        });
      }
    }
    if (this.volumeGroup !== null) {
      disposeBuildVolume(this.volumeGroup);
      this.root.remove(this.volumeGroup);
    }
    this.volumeDef = next;
    this.volumeGroup = group;
    this.root.add(this.volumeGroup);
    this.refreshContactShadow();
    this.render();
  }

  /** The quality tier actually built (may differ from requested via auto/fallback). */
  get activeQuality(): QualityMode {
    return this.active;
  }

  /** Change the quality tier; rebuilds from the retained IR when one is set. */
  setQuality(quality: QualityMode | 'auto'): void {
    if (this.disposed) return;
    this.requestedQuality = quality;
    if (this.ir !== null) {
      this.startBuild(this.ir);
      this.render();
    }
  }

  /** Set the fidelity policy (DD-023 §4 D6) and rebuild: 'full' | 'adaptive' | 'fast'. */
  setQualityMode(mode: QualityPolicy): void {
    // Same RangeError as the constructor option: an unknown mode used to be stored and silently built as 'adaptive'.
    checkQualityMode(mode);
    if (this.disposed) return;
    this.qualityMode = mode;
    if (this.ir !== null) {
      this.startBuild(this.ir);
      this.render();
    }
  }

  /**
   * Set the during-parse preview curtain (#60): 'lines' | 'hold' | 'off'. Governs only the transient
   * preview during the NEXT parse; no effect on an already-built scene, so no rebuild.
   */
  setProgressivePreview(mode: ProgressivePreview): void {
    checkProgressivePreview(mode);
    if (this.disposed) return;
    this.progressivePreview = mode;
  }

  /**
   * Resolve `progressivePreview` to a concrete `'lines' | 'hold' | 'off'` (DD-029 §4 D1). `'auto'` takes
   * the single-reveal `'hold'` path when a TUBE build is expensive enough (the ~187-render waste bites) —
   * decided from the shared render-cost/capability estimate, never byte size — and streams `'lines'`
   * otherwise (and always while parsing, before the build's size is known).
   */
  private effectivePreview(): 'lines' | 'hold' | 'off' {
    if (this.progressivePreview !== 'auto') return this.progressivePreview;
    if (this.active === 'tubes' && this.buildResult !== null) {
      const extrudeSegments = this.buildResult.chunks.reduce((n, c) => (c.kind === 'extrude' ? n + c.count : n), 0);
      const cap = (this.gpuInfo ?? this.ensureGpuInfo()).capability;
      if (estimateTubeBuildMs(extrudeSegments, this.tubeRadialSegments, cap) >= SINGLE_REVEAL_MS) return 'hold';
    }
    return 'lines';
  }

  /** Currently built chunk meshes: LineSegments (lines/travel) or Mesh (tubes). */
  get chunkMeshes(): (LineSegments | Mesh)[] {
    return this.toolpathGroup.children.filter(
      (c): c is LineSegments | Mesh => (c as LineSegments | Mesh).userData?.chunk !== undefined
    );
  }

  private clearToolpathGeometry(): void {
    for (const child of [...this.toolpathGroup.children]) {
      // The retraction marker layer (#148) owns its own lifecycle (rebuilt per IR);
      // it is not chunk geometry, so leave it alone here.
      if (child === this.retractionPoints) continue;
      const mesh = child as LineSegments;
      (mesh.geometry as BufferGeometry | undefined)?.dispose();
      const material = mesh.material as LineBasicMaterial | LineBasicMaterial[] | undefined;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material?.dispose();
      this.toolpathGroup.remove(child);
    }
    this.pendingChunks = [];
    this.builtCount = 0;
    this.previewSegments = 0;
    this.previewBounds = null;
    this.markerMesh = null; // its geometry was disposed with the group children above
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.buildGeneration++; // invalidate any in-flight parallel build
    this.geometryPool?.dispose();
    this.geometryPool = null;
    this.clearToolpathGeometry();
    if (this.volumeGroup) {
      disposeBuildVolume(this.volumeGroup);
    }
    this.backdrop?.dispose();
    this.backdrop = null;
    this.ghostMaterial.dispose();
    this.bandMaterial.dispose();
    this.staleBandMaterial.dispose();
    this.markerMaterial.dispose();
    this.staleMarkerMaterial.dispose();
    (this.retractionPoints?.geometry as BufferGeometry | undefined)?.dispose();
    this.retractionMaterial.dispose();
    // The stage owns GL, controls, the context-loss listeners, and the interaction-quality timer.
    this.stage.dispose();
    this.listeners.clear();
    this.ir = null;
  }
}
