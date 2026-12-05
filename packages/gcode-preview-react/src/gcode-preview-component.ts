/**
 * <GcodePreview> — the ready-to-use React component (DD-007 D1 amendment, phase 6).
 *
 * Strictly a SHELL over `useGcodePreview` (D1: never a separate implementation): every
 * prop maps to a hook/controls call, every callback re-fires a controller event, and the
 * full handle is reachable via `ref`. Advanced props are optional with sensible defaults,
 * so `<GcodePreview source={file} />` alone is a working viewer (D4).
 *
 * createElement (no JSX) on purpose: the template is a single full-size <canvas>, and
 * staying pure TypeScript keeps the package on the plain tsc build.
 */
import {
  createElement,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type ForwardedRef,
  type ReactElement
} from 'react';
import type {
  BuildVolumeDef,
  CameraMode,
  CameraState,
  CameraView,
  ColorMode,
  PixelRatioOption,
  ProgressivePreview,
  PreparationStage,
  QualityMode,
  QualityPolicy,
  RenderStats,
  Theme,
  TubeOptions
} from '@chestnutlabs/gcode-renderer-three';
import type {
  DisclosureRecord,
  FeatureRoleValue,
  MachineGeometry,
  MappedProgress,
  ProgressObservation
} from '@chestnutlabs/toolpath-core';
import type { WireParseOptions, WorkerLike } from '@chestnutlabs/gcode-parser';
import type { ParseInput } from '@chestnutlabs/gcode-preview-core';
import {
  useGcodePreview,
  type GcodePreviewHandle,
  type PreviewError,
  type PreviewEvent,
  type RendererMode,
  type UseGcodePreviewOptions
} from './use-gcode-preview.js';
import { readLiveState } from './live-state.js';

/** The perspective lens every renderer starts with, in degrees (#520: a mount value of 50 asks for nothing). */
const DEFAULT_LENS = 50;

export type GcodePreviewSource = ParseInput | null;

export interface GcodePreviewProps {
  /** The one prop needed in practice: bytes, a Blob or a File to parse. Changing it re-parses. */
  source?: GcodePreviewSource;
  parseOptions?: WireParseOptions;
  /**
   * #613: the plate of a multi-plate container (`.gcode.3mf`) to show, an index into `state.plates.list`. Set
   * with the source it is the plate that parse loads; changed afterwards it re-parses the retained source
   * (`controls.selectPlate`) without re-sending the file. null/unset leaves the plate to `parseOptions.plate`.
   */
  plate?: number | null;
  /**
   * #613: `'copy'` keeps one private copy of a byte source so `plate` / `controls.selectPlate` can re-parse it
   * (a `Blob` or `File` source is always kept, at no cost). Read once, when the component is created.
   */
  retainSource?: 'copy';
  /**
   * DD-014 D5: which renderer backs the preview — `'3d'` (default, Three.js) or `'2d'` (the
   * low-resource Canvas layer view). Three.js is loaded on demand, so `'2d'` never ships it.
   */
  renderer?: RendererMode;
  /** 2D only (`renderer="2d"`): preceding "ghost" layers beneath the active one (default 1, floor 0). */
  adjacentLayers?: number;
  /** Consumer-configured volume — wins over file-discovered geometry (DD-005 precedence). */
  buildVolume?: BuildVolumeDef | MachineGeometry;
  quality?: QualityMode | 'auto';
  /** Fidelity policy (DD-023 §4 D6): 'full' | 'adaptive' | 'fast'. 3D only. */
  qualityMode?: QualityPolicy;
  /** #60 curtain: 'lines' (default, stream the preview), 'hold' (reveal only the final build), or 'off'. 3D only. */
  progressivePreview?: ProgressivePreview;
  /** #150 (DD-009 D3): camera projection. */
  cameraMode?: CameraMode;
  /** DD-032: perspective lens in degrees, [10, 120] (default 50; `STUDIO_CAMERA_FOV` = 32). Unset keeps the
   *  current lens. Out of range throws `RangeError` (never clamped). 3D only. */
  cameraFov?: number;
  /** Resting pixel ratio of the canvas: a number in (0, 4], or 'device' (the display's
   *  devicePixelRatio capped at 2, followed live). Unset keeps the renderer's ratio (1). A ratio of 2 shades
   *  4x the fragments of 1. Out of range throws RangeError (never clamped). 3D only. */
  pixelRatio?: PixelRatioOption;
  /** #306/#6: frame the printed 'object' (excl. skirt/prime) or 'all' extrusion. Default 'all'. */
  frameContent?: 'object' | 'all';
  /** #306/2 (DD-020): 'auto' reduces detail while the camera moves. Default 'off'. */
  interactionQuality?: 'off' | 'auto';
  /** #268/#275/M6: snap to a preset orientation (top/front/iso/…). Instant; preserves the projection. */
  view?: CameraView;
  /** #268/#275/M6: restore a saved camera pose. Pair with `onCameraChange` for a two-way binding. */
  cameraState?: CameraState | null;
  /** #153 (DD-009 D4): bounded declarative theme. */
  theme?: Theme;
  colorMode?: ColorMode;
  tube?: TubeOptions;
  /** Inclusive [start, end]; null/undefined shows every layer. */
  layerRange?: [number, number] | null;
  /** Scrub cut (IR segment index); null shows everything up to the layer range. */
  scrub?: number | null;
  /** Time-based scrub cut in ms of print time (#181); null clears it. */
  scrubTime?: number | null;
  showTravel?: boolean;
  /** DD-016 (#182): show slicer wipe moves. Default true; set false to hide the wipe chunk. */
  showWipe?: boolean;
  /** #584: show CNC/laser cutting moves. Default true; set false to hide the cut chunk. */
  showCut?: boolean;
  /** DD-009 D1 (#148): opt-in retraction/deretraction markers. */
  showRetractions?: boolean;
  /** #306/#6: show the build-volume wireframe cage (independent of the bed/plate). Default true. */
  showVolumeCage?: boolean;
  /** DD-031 G3: feature roles to hide (e.g. `[FeatureRole.Skirt, FeatureRole.Brim]`). Declarative form
   *  of `controls.setFeatureRoleVisible`; gate on `capabilities.featureRoles`. */
  hiddenFeatureRoles?: FeatureRoleValue[];
  /** DD-006 live progress observation; null hides the overlay. */
  progress?: ProgressObservation | null;
  /** DD-006 §5 (#614): opt-in stale tick. Staleness threshold in ms (finite, >= 0); the controller then runs ONE
   *  internal interval while observations arrive. Unset/null: no timer. Construction-only. */
  progressStaleAfterMs?: number | null;
  /** The clock the stale tick reads, on the same time base as `progress.timestampMs` (default `Date.now`). Construction-only. */
  progressClock?: (() => number) | null;
  /** Worker factory escape hatch (DD-005 slim/custom entries; D2). */
  createWorker?: () => WorkerLike;
  /** Advanced/test renderer injectables (pass-throughs of the renderer contract). */
  rendererOptions?: Omit<
    NonNullable<UseGcodePreviewOptions['renderer']>,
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
    | 'tube'
  >;
  onReady?: (summary: {
    segments: number;
    layers: number;
    complete: boolean;
    capabilities: Record<string, import('@chestnutlabs/toolpath-core').Confidence>;
    warnings: readonly import('@chestnutlabs/toolpath-core').Warning[];
    metadata: import('@chestnutlabs/toolpath-core').DialectMetadata | undefined;
  }) => void;
  /** #275/M6: fires after a user camera interaction settles, with the new serializable state. */
  onCameraChange?: (state: CameraState) => void;
  onParseError?: (e: PreviewError) => void;
  onParseCancelled?: () => void;
  onParseProgress?: (p: { bytesProcessed: number; totalBytes: number }) => void;
  /** DD-029 staged preparation progress (`building-geometry` carries a real `progress` + counts). */
  onStage?: (e: { stage: PreparationStage; progress?: number; detail?: { built: number; total: number } }) => void;
  onBuildComplete?: (e: { segments: number; quality: QualityMode }) => void;
  onQualityFallback?: (e: { from: QualityMode; to: QualityMode; reason: string }) => void;
  onMachineGeometryMismatch?: (message: string) => void;
  onMachineGeometryDiscovered?: (machine: MachineGeometry) => void;
  onProgressPresentationChanged?: (e: { mode: string; reason?: string }) => void;
  /** #614: the render diagnostics snapshot after each build: a frozen snapshot equal to what `controls.getRenderStats()` returns. */
  onRenderStats?: (stats: RenderStats) => void;
  /** #614: a live-progress observation or stale tick mapped onto the toolpath (DD-006): equal to what `observeProgress`/`tickProgress` return. */
  onMappedProgress?: (progress: MappedProgress) => void;
  /**
   * What the current build leaves out, after each build: the English `text` and the same disclosure as
   * structured `records` (#611; `{ code, params }`, for writing your own sentence). Both empty when the
   * build draws everything.
   */
  onDisclosure?: (text: string, records: readonly DisclosureRecord[]) => void;
  /**
   * #520: the renderer cannot honour a setting you asked for, e.g. a camera lens or pixel ratio on the 2D
   * renderer. Fires once per request (no dedupe), including for a non-default value set at mount.
   * `feature` groups it (`camera`, `quality`, `layers`, `retractions`); `message` is user-presentable.
   */
  onRendererUnsupported?: (e: { feature: string; message: string }) => void;
  onError?: (e: PreviewError) => void;
}

function GcodePreviewImpl(props: GcodePreviewProps, ref: ForwardedRef<GcodePreviewHandle>): ReactElement {
  const isMachine = props.buildVolume != null && 'bed' in props.buildVolume;
  const preview = useGcodePreview({
    createWorker: props.createWorker,
    renderer: {
      mode: props.renderer,
      buildVolume: isMachine ? undefined : ((props.buildVolume ?? undefined) as BuildVolumeDef | undefined),
      quality: props.quality ?? 'auto',
      qualityMode: props.qualityMode,
      progressivePreview: props.progressivePreview,
      cameraMode: props.cameraMode ?? 'perspective',
      cameraFov: props.cameraFov,
      pixelRatio: props.pixelRatio,
      frameContent: props.frameContent ?? 'all',
      interactionQuality: props.interactionQuality ?? 'off',
      theme: props.theme,
      colorMode: props.colorMode ?? undefined,
      tube: props.tube,
      adjacentLayers: props.adjacentLayers,
      ...props.rendererOptions
    },
    parseDefaults: props.parseOptions,
    progressStaleAfterMs: props.progressStaleAfterMs,
    progressClock: props.progressClock,
    retainSource: props.retainSource
  });
  useImperativeHandle(ref, () => preview, [preview]);

  // Callbacks live in a ref so the event subscription is stable across renders.
  const cbRef = useRef(props);
  cbRef.current = props;
  // #520: what the controls last received for the four 3D-only construction props. 3D was built with the
  // construction values, so the mount pass is a no-op there (no extra build). 2D starts from the documented
  // defaults, so only a non-default mount value is applied, and the 2D renderer reports it once. Later
  // changes apply in both modes. This ref outlives StrictMode's dispose/recreate of the controller, which
  // is safe because the recreated 3D controller is built from the same construction values.
  const is2D = props.renderer === '2d';
  const appliedRef = useRef<{
    quality: QualityMode | 'auto';
    cameraMode: CameraMode;
    cameraFov: number | undefined;
    pixelRatio: PixelRatioOption | undefined;
  }>({
    quality: is2D ? 'auto' : (props.quality ?? 'auto'),
    cameraMode: is2D ? 'perspective' : (props.cameraMode ?? 'perspective'),
    cameraFov: is2D ? DEFAULT_LENS : props.cameraFov,
    pixelRatio: is2D ? undefined : props.pixelRatio
  });
  // The plain BuildVolumeDef the renderer was last given (construction value first); see the buildVolume effect.
  const appliedVolumeRef = useRef<BuildVolumeDef | MachineGeometry | undefined>(
    isMachine ? undefined : props.buildVolume
  );
  // Tracks which roles THIS prop last hid, so we diff prev→next and don't disturb roles hidden elsewhere.
  const prevHiddenRef = useRef<FeatureRoleValue[]>([]);
  useEffect(() => {
    return preview.onEvent((e: PreviewEvent) => {
      const p = cbRef.current;
      switch (e.type) {
        case 'parse-complete':
          p.onReady?.({
            segments: e.segments,
            layers: e.layers,
            complete: e.complete,
            capabilities: e.capabilities,
            warnings: e.warnings,
            metadata: e.metadata
          });
          break;
        case 'camera-changed':
          p.onCameraChange?.(e.state);
          break;
        case 'parse-error': {
          // The whole error, `cause` and `reason` included, without the event's `type`.
          const { type: _type, ...error } = e;
          p.onParseError?.(error);
          break;
        }
        case 'parse-cancelled':
          p.onParseCancelled?.();
          break;
        case 'parse-progress':
          p.onParseProgress?.({ bytesProcessed: e.progress.bytesProcessed, totalBytes: e.progress.totalBytes });
          break;
        case 'stage':
          p.onStage?.({ stage: e.stage, progress: e.progress, detail: e.detail });
          break;
        case 'buildComplete':
          p.onBuildComplete?.({ segments: e.segments, quality: e.quality });
          // #430: the controller's live state, not `preview.state` (a render snapshot one commit behind).
          {
            const live = readLiveState(preview);
            p.onDisclosure?.(live.disclosure, live.disclosures);
          }
          break;
        case 'qualityFallback':
          p.onQualityFallback?.({ from: e.from, to: e.to, reason: e.reason });
          break;
        case 'progress-presentation-changed':
          p.onProgressPresentationChanged?.(
            e.reason === undefined ? { mode: e.mode } : { mode: e.mode, reason: e.reason }
          );
          break;
        case 'machine-geometry-discovered':
          p.onMachineGeometryDiscovered?.(e.machine);
          break;
        case 'renderStats':
          p.onRenderStats?.(e.stats);
          break;
        case 'mapped-progress':
          p.onMappedProgress?.(e.progress);
          break;
        case 'error': {
          const { type: _type, ...error } = e;
          if (e.code === 'machine-geometry-mismatch') p.onMachineGeometryMismatch?.(e.message);
          else p.onError?.(error);
          break;
        }
        case 'renderer-unsupported':
          p.onRendererUnsupported?.({ feature: e.feature, message: e.message });
          break;
        default:
          break;
      }
    });
  }, []);

  // ---- prop wiring: each prop is a thin call into the hook (D1 shell rule) ----
  const {
    source,
    layerRange,
    scrub,
    scrubTime,
    showTravel,
    showWipe,
    showCut,
    showRetractions,
    showVolumeCage,
    colorMode,
    quality,
    qualityMode,
    progressivePreview,
    cameraMode,
    cameraFov,
    pixelRatio,
    frameContent,
    interactionQuality,
    view,
    cameraState,
    theme,
    buildVolume,
    hiddenFeatureRoles,
    progress
  } = props;
  // The scrub values last sent from the props. A nullish prop is sent (as a clear) only when it replaces a sent
  // number, so an unset `scrubTime` at mount no longer clears the `scrub` cut. StrictMode's second effect run
  // reads the same record, so it sends nothing extra.
  const scrubSentRef = useRef<{ scrub: number | null; scrubTime: number | null }>({ scrub: null, scrubTime: null });
  const sourceParsedRef = useRef(false);
  // The plate the latest parse was asked for, so a `plate` change that the same render's new source already
  // carried does not parse twice.
  const platePlannedRef = useRef<number | null>(props.plate ?? null);
  useEffect(() => {
    if (source === null || source === undefined) return;
    const { parseOptions, plate: planned } = cbRef.current;
    platePlannedRef.current = planned ?? null;
    void preview.parse(source, planned == null ? parseOptions : { ...parseOptions, plate: planned });
    // On a source change a renderer shows the new file uncut, so re-send the view props that still hold a
    // value: the controller applies them to the file that parse loads. scrubTime goes last, so it wins over
    // scrub (as at mount). The first parse needs none: the prop effects below send them at mount.
    const first = !sourceParsedRef.current;
    sourceParsedRef.current = true;
    if (first) return;
    const p = cbRef.current;
    if (p.layerRange !== null && p.layerRange !== undefined)
      preview.controls.setLayerRange(p.layerRange[0], p.layerRange[1]);
    if (p.scrub !== null && p.scrub !== undefined) preview.controls.setScrubPosition(p.scrub);
    if (p.scrubTime !== null && p.scrubTime !== undefined) preview.controls.setScrubTime(p.scrubTime);
  }, [source]);
  const plateProp = props.plate;
  useEffect(() => {
    if (plateProp == null || plateProp === platePlannedRef.current) return;
    platePlannedRef.current = plateProp;
    void preview.controls.selectPlate(plateProp);
  }, [plateProp]);
  useEffect(() => {
    if (layerRange === null || layerRange === undefined) preview.controls.setLayerRange(0, Number.POSITIVE_INFINITY);
    else preview.controls.setLayerRange(layerRange[0], layerRange[1]);
  }, [layerRange]);
  useEffect(() => {
    const v = scrub ?? null;
    if (v === null && scrubSentRef.current.scrub === null) return;
    scrubSentRef.current.scrub = v;
    preview.controls.setScrubPosition(v);
  }, [scrub]);
  useEffect(() => {
    const v = scrubTime ?? null;
    if (v === null && scrubSentRef.current.scrubTime === null) return;
    scrubSentRef.current.scrubTime = v;
    preview.controls.setScrubTime(v);
  }, [scrubTime]);
  useEffect(() => {
    preview.controls.setKindVisible('travel', showTravel ?? true);
  }, [showTravel]);
  useEffect(() => {
    preview.controls.setKindVisible('wipe', showWipe ?? true);
  }, [showWipe]);
  useEffect(() => {
    preview.controls.setKindVisible('cut', showCut ?? true);
  }, [showCut]);
  useEffect(() => {
    preview.controls.setShowRetractions(showRetractions ?? false);
  }, [showRetractions]);
  useEffect(() => {
    preview.controls.setBuildVolumeCage(showVolumeCage ?? true);
  }, [showVolumeCage]);
  useEffect(() => {
    if (colorMode != null) preview.controls.setColorMode(colorMode);
  }, [colorMode]);
  useEffect(() => {
    if (quality === undefined || quality === appliedRef.current.quality) return;
    appliedRef.current.quality = quality;
    preview.controls.setQuality(quality);
  }, [quality]);
  useEffect(() => {
    if (qualityMode !== undefined) preview.controls.setQualityMode(qualityMode);
  }, [qualityMode]);
  useEffect(() => {
    if (progressivePreview !== undefined) preview.controls.setProgressivePreview(progressivePreview);
  }, [progressivePreview]);
  useEffect(() => {
    if (cameraMode === undefined || cameraMode === appliedRef.current.cameraMode) return;
    appliedRef.current.cameraMode = cameraMode;
    preview.controls.setCameraMode(cameraMode);
  }, [cameraMode]);
  useEffect(() => {
    if (cameraFov === undefined || cameraFov === appliedRef.current.cameraFov) return;
    appliedRef.current.cameraFov = cameraFov;
    preview.controls.setCameraFov(cameraFov);
  }, [cameraFov]);
  useEffect(() => {
    if (pixelRatio === undefined || pixelRatio === appliedRef.current.pixelRatio) return;
    appliedRef.current.pixelRatio = pixelRatio;
    preview.controls.setPixelRatio(pixelRatio);
  }, [pixelRatio]);
  useEffect(() => {
    if (frameContent !== undefined) preview.controls.setFrameContent(frameContent);
  }, [frameContent]);
  useEffect(() => {
    if (interactionQuality !== undefined) preview.controls.setInteractionQuality(interactionQuality);
  }, [interactionQuality]);
  useEffect(() => {
    if (view != null) preview.controls.setView(view);
  }, [view]);
  useEffect(() => {
    if (cameraState !== undefined && cameraState !== null) preview.controls.setCameraState(cameraState);
  }, [cameraState]);
  useEffect(() => {
    if (theme != null) preview.controls.setTheme(theme);
  }, [theme]);
  useEffect(() => {
    if (buildVolume == null) return;
    if ('bed' in buildVolume) {
      // A MachineGeometry is never a construction option, so it applies on every pass (incl. a StrictMode remount).
      preview.controls.setBuildVolume(buildVolume);
      return;
    }
    // A plain BuildVolumeDef is built into the renderer, so the mount pass is a no-op; a later change re-applies
    // it, as Vue's watch and Svelte's `$:` do (DD-031 parity, #274).
    if (buildVolume === appliedVolumeRef.current) return;
    appliedVolumeRef.current = buildVolume;
    preview.controls.setBuildVolume(buildVolume);
  }, [buildVolume]);
  useEffect(() => {
    // Feature-role visibility (DD-031 G3): diff prev→next so we only toggle roles this prop owns.
    const next = hiddenFeatureRoles ?? [];
    const prev = prevHiddenRef.current;
    for (const role of prev) if (!next.includes(role)) preview.controls.setFeatureRoleVisible(role, true);
    for (const role of next) if (!prev.includes(role)) preview.controls.setFeatureRoleVisible(role, false);
    prevHiddenRef.current = [...next];
  }, [hiddenFeatureRoles]);
  useEffect(() => {
    if (progress === null || progress === undefined) preview.clearProgress();
    else preview.observeProgress(progress);
  }, [progress]);

  return createElement('canvas', {
    ref: preview.canvasRef,
    style: { width: '100%', height: '100%', display: 'block', touchAction: 'none' },
    tabIndex: 0, // focusable → keyboard camera (DD-004 a11y, #275/M4)
    'aria-label': '3D G-code toolpath preview'
  });
}

/** Ready-to-use viewer: `<GcodePreview source={file} />` works alone (D4). */
export const GcodePreview = forwardRef(GcodePreviewImpl);
