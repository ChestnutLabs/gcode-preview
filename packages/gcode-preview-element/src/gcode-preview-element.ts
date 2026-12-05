/**
 * <gcode-preview> — the framework-free Web Component adapter (DD-007 D1 / DD-009 D5).
 *
 * Strictly a SHELL over `createPreviewController` (D1: never a separate implementation),
 * exactly like the Vue/React/Svelte adapters: attributes and properties map to the same
 * neutral controller options / `controls.*` calls, and controller events are re-emitted as
 * DOM `CustomEvent`s (kebab-case). The underlying handle is also exposed as instance members
 * (`state`/`controls`/`raw`/`onEvent`/`parse`/…) so the shared behavioral suite runs against
 * it identically to the other three adapters.
 *
 * No framework peer dependency — this is the plain-DOM / Angular / vanilla path.
 */
import {
  CaptureUnsupportedError,
  createPreviewController,
  type CaptureOptions,
  type GcodePreviewControls,
  type GcodePreviewState,
  type ParseInput,
  type ParseOutcome,
  type PreviewController,
  type PreviewEvent,
  type RendererMode
} from '@chestnutlabs/gcode-preview-core';
import type {
  BuildVolumeDef,
  CameraState,
  ColorMode,
  PixelRatioOption,
  Theme,
  TubeOptions
} from '@chestnutlabs/gcode-renderer-three';
import type {
  FeatureRoleValue,
  MachineGeometry,
  MappedProgress,
  ProgressObservation
} from '@chestnutlabs/toolpath-core';
import type { WireParseOptions, WorkerLike } from '@chestnutlabs/gcode-parser';

import {
  CAMERA_MODES,
  CAMERA_VIEWS,
  FRAME_CONTENTS,
  INTERACTION_QUALITIES,
  PROGRESSIVE_PREVIEWS,
  QUALITIES,
  QUALITY_MODES,
  RENDERERS,
  assertEnum,
  pickEnum
} from './enums.js';

export type GcodePreviewSource = ParseInput | null;

/** Advanced/test renderer injectables (pass-throughs of the controller's renderer contract). */
export type ElementRendererOptions = Omit<
  NonNullable<PreviewControllerRenderer>,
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
type PreviewControllerRenderer = NonNullable<Parameters<typeof createPreviewController>[0]>['renderer'];

/** Observed scalar/boolean/number attributes; rich options are property-only. */
/** The perspective lens every renderer starts with, in degrees (#520: a mount value of 50 asks for nothing). */
const DEFAULT_LENS = 50;

const OBSERVED = [
  'quality',
  'quality-mode',
  'progressive-preview',
  'camera-mode',
  'camera-fov',
  'pixel-ratio',
  'frame-content',
  'interaction-quality',
  'view',
  'show-travel',
  'show-wipe',
  'show-cut',
  'show-retractions',
  'show-volume-cage',
  'scrub',
  'scrub-time',
  'layer-range',
  'hidden-feature-roles',
  'plate'
] as const;

/** The default tag name (DD-009 §4.5). */
export const DEFAULT_TAG = 'gcode-preview';

/** `adjacent-layers` markup → the renderer option: absent or non-numeric (`NaN`) is `undefined`, the default. */
function markupAdjacentLayers(attr: string | null): number | undefined {
  return attr === null ? undefined : parseScrub(attr);
}

export class GcodePreviewElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return [...OBSERVED];
  }

  private controller: PreviewController | null = null;
  private canvasEl: HTMLCanvasElement | null = null;

  // Rich options — objects/functions can't be attributes, so they are property-only.
  private _source: GcodePreviewSource = null;
  private _parseOptions: WireParseOptions | undefined;
  private _buildVolume: BuildVolumeDef | MachineGeometry | undefined;
  private _colorMode: ColorMode | undefined;
  private _tube: TubeOptions | undefined;
  private _theme: Theme | undefined;
  /** The last valid `camera-fov` (DD-032), kept across a bad attribute value and a reconnect. */
  private lastFov: number | undefined;
  /** The last valid `pixel-ratio`, kept across a bad attribute value and a reconnect. */
  private lastPixelRatio: PixelRatioOption | undefined;
  /** The last numeric `scrub` / `scrub-time` (null = cleared), kept across a non-numeric value and a reconnect. */
  private lastScrub: number | null = null;
  private lastScrubTime: number | null = null;
  private _progress: ProgressObservation | null = null;
  private _createWorker: (() => WorkerLike) | undefined;
  private _progressStaleAfterMs: number | null = null;
  private _progressClock: (() => number) | null = null;
  private _rendererOptions: ElementRendererOptions | undefined;
  private _cameraState: CameraState | null = null;
  /** Which roles the `hidden-feature-roles` attribute last hid, for prev→next diffing (DD-031 G3). */
  private prevHiddenRoles: number[] = [];
  /** The plate the latest parse was asked for, so a `plate` change a new source already carried parses once. */
  private platePlanned: number | null = null;

  /** The parse options for the current `plate` attribute: `_parseOptions`, plus `plate` when one is set. */
  private parseOptionsWithPlate(): WireParseOptions | undefined {
    const plate = this.plate;
    this.platePlanned = plate;
    return plate === null ? this._parseOptions : { ...this._parseOptions, plate };
  }

  /**
   * #613: the plate of a multi-plate container (`.gcode.3mf`) to show, an index into `state.plates.list`
   * (attribute `plate="1"`). Set with the source it is the plate that parse loads; changed afterwards it
   * re-parses the retained source (`controls.selectPlate`) without re-sending the file. Anything but a whole
   * number >= 0 (bad markup) reads as null and is ignored. Setting the property to anything but a whole number
   * >= 0 or `null` throws `RangeError` (as `selectPlate` does) and leaves the attribute unchanged; `null` removes it.
   */
  get plate(): number | null {
    const a = this.getAttribute('plate');
    return a !== null && /^\d+$/.test(a) ? Number(a) : null;
  }
  set plate(v: number | null) {
    if (v !== null && (!Number.isInteger(v) || (v as number) < 0)) {
      throw new RangeError(`plate must be a whole number >= 0 or null (got ${String(v)})`);
    }
    this.reflect('plate', v);
  }
  /**
   * #613: `retain-source="copy"` keeps one private copy of a byte source so `plate` / `controls.selectPlate`
   * can re-parse it (a `File` source is always kept, at no cost). Read when the element connects.
   */
  get retainSource(): 'copy' | undefined {
    return this.getAttribute('retain-source') === 'copy' ? 'copy' : undefined;
  }
  set retainSource(v: 'copy' | undefined) {
    this.reflect('retain-source', v ?? null);
  }

  // ---- rich-option property accessors ----
  get source(): GcodePreviewSource {
    return this._source;
  }
  set source(v: GcodePreviewSource) {
    // The same source again is no change (as in the React, Vue and Svelte adapters): no re-parse. To reload
    // the same bytes, pass a new array or call parse().
    if (v === this._source) return;
    this._source = v;
    if (this.controller === null || v === null) return;
    const c = this.controller;
    void c.parse(v, this.parseOptionsWithPlate());
    // A renderer shows a new file uncut, so re-send the view attributes that still hold a value: the
    // controller applies them to the file this parse loads. scrub-time goes last, so it wins (as at connect).
    const r = this.layerRange;
    if (r !== null) c.controls.setLayerRange(r[0], r[1]);
    const scrub = this.scrub;
    if (scrub !== null) c.controls.setScrubPosition(scrub);
    const scrubTime = this.scrubTime;
    if (scrubTime !== null) c.controls.setScrubTime(scrubTime);
  }
  get parseOptions(): WireParseOptions | undefined {
    return this._parseOptions;
  }
  set parseOptions(v: WireParseOptions | undefined) {
    this._parseOptions = v;
  }
  get buildVolume(): BuildVolumeDef | MachineGeometry | undefined {
    return this._buildVolume;
  }
  set buildVolume(v: BuildVolumeDef | MachineGeometry | undefined) {
    this._buildVolume = v;
    if (this.controller !== null && v != null && 'bed' in v) this.controller.controls.setBuildVolume(v);
  }
  get colorMode(): ColorMode | undefined {
    return this._colorMode;
  }
  set colorMode(v: ColorMode | undefined) {
    this._colorMode = v;
    if (this.controller !== null && v != null) this.controller.controls.setColorMode(v);
  }
  get tube(): TubeOptions | undefined {
    return this._tube;
  }
  set tube(v: TubeOptions | undefined) {
    this._tube = v; // construction-only (tube profile is fixed per renderer)
  }
  get theme(): Theme | undefined {
    return this._theme;
  }
  set theme(v: Theme | undefined) {
    this._theme = v;
    if (this.controller !== null && v != null) this.controller.controls.setTheme(v);
  }
  get progress(): ProgressObservation | null {
    return this._progress;
  }
  set progress(v: ProgressObservation | null) {
    this._progress = v;
    this.applyProgress();
  }
  get createWorker(): (() => WorkerLike) | undefined {
    return this._createWorker;
  }
  set createWorker(v: (() => WorkerLike) | undefined) {
    this._createWorker = v; // construction-only (a worker factory can't change mid-lifecycle)
  }
  /**
   * Opt-in stale tick for `progress` (DD-006 §5, #614): the staleness threshold in ms. Property-only and
   * construction-only (read at connect); `null`/unset = no timer. Invalid values throw `RangeError` at connect.
   */
  get progressStaleAfterMs(): number | null {
    return this._progressStaleAfterMs;
  }
  set progressStaleAfterMs(v: number | null) {
    this._progressStaleAfterMs = v;
  }
  /** The clock the stale tick reads, on the same time base as `progress.timestampMs` (default `Date.now`). Construction-only. */
  get progressClock(): (() => number) | null {
    return this._progressClock;
  }
  set progressClock(v: (() => number) | null) {
    this._progressClock = v;
  }
  get rendererOptions(): ElementRendererOptions | undefined {
    return this._rendererOptions;
  }
  set rendererOptions(v: ElementRendererOptions | undefined) {
    this._rendererOptions = v; // construction-only injectables
  }
  /**
   * DD-014 D5 renderer selection (DD-031 E1): reflected property accessor over the `renderer`
   * attribute. Construction-time like every adapter — read once at connect; changing it after the
   * element is connected has no effect (mode switching post-mount is out of scope), it just keeps the
   * attribute and property in sync so the value is readable/consistent.
   */
  get renderer(): string | null {
    return this.getAttribute('renderer');
  }
  set renderer(v: string | null) {
    assertEnum('renderer', RENDERERS, v);
    this.reflect('renderer', v);
  }
  /** 2D only: preceding "ghost" layers (DD-031 E1). Construction-time; reflected accessor over the attribute. */
  get adjacentLayers(): number | null {
    const a = this.getAttribute('adjacent-layers');
    return a === null ? null : Number(a);
  }
  set adjacentLayers(v: number | null) {
    this.reflect('adjacent-layers', v);
  }

  // ---- scalar-option accessors (reflect to attributes: one source of truth) ----
  get quality(): string | null {
    return this.getAttribute('quality');
  }
  set quality(v: string | null) {
    assertEnum('quality', QUALITIES, v);
    this.reflect('quality', v);
  }
  get qualityMode(): string | null {
    return this.getAttribute('quality-mode');
  }
  set qualityMode(v: string | null) {
    assertEnum('qualityMode', QUALITY_MODES, v);
    this.reflect('quality-mode', v);
  }
  get progressivePreview(): string | null {
    return this.getAttribute('progressive-preview');
  }
  set progressivePreview(v: string | null) {
    assertEnum('progressivePreview', PROGRESSIVE_PREVIEWS, v);
    this.reflect('progressive-preview', v);
  }
  get cameraMode(): string | null {
    return this.getAttribute('camera-mode');
  }
  set cameraMode(v: string | null) {
    assertEnum('cameraMode', CAMERA_MODES, v);
    this.reflect('camera-mode', v);
  }
  /**
   * DD-032: perspective lens in degrees, [10, 120] (default 50; `STUDIO_CAMERA_FOV` = 32). Reflects the
   * `camera-fov` attribute; `null` removes it and keeps the current lens. Setting the property out of
   * range throws `RangeError` (never clamped) and leaves the attribute unchanged. A markup/`setAttribute`
   * value that is not a number in range is ignored: the element keeps the last valid lens. Reads return the
   * effective lens: a valid attribute, else the last valid lens, else `null` (none set yet).
   */
  get cameraFov(): number | null {
    return parseFov(this.getAttribute('camera-fov')) ?? this.lastFov ?? null;
  }
  set cameraFov(v: number | null) {
    if (v !== null && !(v >= 10 && v <= 120)) {
      throw new RangeError(`fov must be in [10, 120] degrees (got ${String(v)})`);
    }
    this.reflect('camera-fov', v);
  }
  /**
   * Resting pixel ratio of the canvas: a number in (0, 4], or `'device'` (the display's `devicePixelRatio`
   * capped at 2, followed live; the exact lowercase string). Reflects the `pixel-ratio` attribute; `null`
   * removes it and keeps the current ratio. Setting the property to anything else throws `RangeError` (never
   * clamped) and leaves the attribute unchanged. A markup/`setAttribute` value that is not valid is ignored:
   * the element keeps the last valid ratio. Reads return the effective ratio: a valid attribute, else the
   * last valid ratio, else `null` (none set: the renderer's own, 1). A ratio of 2 shades 4x the fragments
   * of 1. The default `capture()` size does not change. 3D only.
   */
  get pixelRatio(): PixelRatioOption | null {
    return parsePixelRatio(this.getAttribute('pixel-ratio')) ?? this.lastPixelRatio ?? null;
  }
  set pixelRatio(v: PixelRatioOption | null) {
    if (v !== null && v !== 'device' && !(typeof v === 'number' && v > 0 && v <= 4)) {
      throw new RangeError(`pixelRatio must be 'device' or a number in (0, 4] (got ${String(v)})`);
    }
    this.reflect('pixel-ratio', v);
  }
  /** #306/#6: frame the printed 'object' (excl. skirt/prime) or 'all' extrusion. */
  get frameContent(): string | null {
    return this.getAttribute('frame-content');
  }
  set frameContent(v: string | null) {
    assertEnum('frameContent', FRAME_CONTENTS, v);
    this.reflect('frame-content', v);
  }
  /** #306/2 (DD-020): 'auto' reduces detail while the camera moves. */
  get interactionQuality(): string | null {
    return this.getAttribute('interaction-quality');
  }
  set interactionQuality(v: string | null) {
    assertEnum('interactionQuality', INTERACTION_QUALITIES, v);
    this.reflect('interaction-quality', v);
  }
  /** #268/#275/M6: preset orientation attribute (top/front/iso/…). */
  get view(): string | null {
    return this.getAttribute('view');
  }
  set view(v: string | null) {
    assertEnum('view', CAMERA_VIEWS, v);
    this.reflect('view', v);
  }
  /** #268/#275/M6: restore a saved pose (property-only — objects can't be attributes). Pair with the
   *  `camerachange` event for two-way. */
  get cameraState(): CameraState | null {
    return this.controller !== null ? this.controller.controls.getCameraState() : this._cameraState;
  }
  set cameraState(v: CameraState | null) {
    this._cameraState = v;
    if (this.controller !== null && v !== null) this.controller.controls.setCameraState(v);
  }
  /** Default true; only `show-travel="false"` hides travel. */
  get showTravel(): boolean {
    return this.getAttribute('show-travel') !== 'false';
  }
  set showTravel(v: boolean) {
    this.setAttribute('show-travel', v ? 'true' : 'false');
  }
  /** DD-016 (#182): default true; only `show-wipe="false"` hides slicer wipe moves. */
  get showWipe(): boolean {
    return this.getAttribute('show-wipe') !== 'false';
  }
  set showWipe(v: boolean) {
    this.setAttribute('show-wipe', v ? 'true' : 'false');
  }
  /** #584: default true; only `show-cut="false"` hides CNC/laser cutting moves. */
  get showCut(): boolean {
    return this.getAttribute('show-cut') !== 'false';
  }
  set showCut(v: boolean) {
    this.setAttribute('show-cut', v ? 'true' : 'false');
  }
  /** Default false; only `show-retractions="true"` shows markers. */
  get showRetractions(): boolean {
    return this.getAttribute('show-retractions') === 'true';
  }
  set showRetractions(v: boolean) {
    this.setAttribute('show-retractions', v ? 'true' : 'false');
  }
  /** #306/#6: build-volume cage, independent of the plate. Default true; `show-volume-cage="false"` hides it. */
  get showVolumeCage(): boolean {
    return this.getAttribute('show-volume-cage') !== 'false';
  }
  set showVolumeCage(v: boolean) {
    this.setAttribute('show-volume-cage', v ? 'true' : 'false');
  }
  /** Segment-index scrub cut. A non-numeric value (`scrub="abc"`, `NaN`) is ignored: the last numeric one stays. */
  get scrub(): number | null {
    const a = this.getAttribute('scrub');
    return a === null ? null : (parseScrub(a) ?? this.lastScrub);
  }
  set scrub(v: number | null) {
    this.reflect('scrub', v);
  }
  /** Time-based scrub cut in ms of print time (#181). A non-numeric value is ignored, like `scrub`. */
  get scrubTime(): number | null {
    const a = this.getAttribute('scrub-time');
    return a === null ? null : (parseScrub(a) ?? this.lastScrubTime);
  }
  set scrubTime(v: number | null) {
    this.reflect('scrub-time', v);
  }
  get layerRange(): [number, number] | null {
    return parseLayerRange(this.getAttribute('layer-range'));
  }
  set layerRange(v: [number, number] | null) {
    this.reflect('layer-range', v === null ? null : `${v[0]},${v[1]}`);
  }
  /**
   * DD-031 G3: feature roles to hide, as a comma-separated numeric list (`hidden-feature-roles="6,7"`
   * for Skirt+Brim). Declarative form of `controls.setFeatureRoleVisible`; gate on
   * `capabilities.featureRoles`. Import `FeatureRole` from `@chestnutlabs/toolpath-core` for the values.
   */
  get hiddenFeatureRoles(): number[] {
    return parseRoleList(this.getAttribute('hidden-feature-roles'));
  }
  set hiddenFeatureRoles(v: number[] | null) {
    this.reflect('hidden-feature-roles', v === null || v.length === 0 ? null : v.join(','));
  }

  // ---- handle-parity passthrough (advanced/parity surface; DOM events are the ergonomic one) ----
  get state(): GcodePreviewState {
    return this.requireController().getState();
  }
  get controls(): GcodePreviewControls {
    return this.requireController().controls;
  }
  get raw(): PreviewController['raw'] {
    return this.requireController().raw;
  }
  parse(input: ParseInput, opts?: WireParseOptions): Promise<ParseOutcome> {
    return this.requireController().parse(input, opts);
  }
  /** Capture the current view as an image `Blob` (DD-030 D1). Delegates to `controls.capture`. */
  capture(opts?: CaptureOptions): Promise<Blob> {
    // Before connect there is no canvas: reject like the controller does, never a synchronous throw.
    if (this.controller === null) return Promise.reject(new CaptureUnsupportedError('no canvas bound (not connected)'));
    return this.controller.controls.capture(opts);
  }
  observeProgress(obs: ProgressObservation): MappedProgress | null {
    return this.controller?.observeProgress(obs) ?? null;
  }
  tickProgress(nowMs: number): MappedProgress | null {
    return this.controller?.tickProgress(nowMs) ?? null;
  }
  clearProgress(): void {
    this.controller?.clearProgress();
  }
  onEvent(cb: (e: PreviewEvent) => void): () => void {
    return this.requireController().onEvent(cb);
  }

  // ---- lifecycle ----
  connectedCallback(): void {
    if (this.controller !== null) return; // guard double-connect
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    root.replaceChildren();
    const style = document.createElement('style');
    style.textContent = ':host{display:block;width:100%;height:100%}canvas{display:block;width:100%;height:100%}';
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', '3D G-code toolpath preview');
    canvas.setAttribute('tabindex', '0'); // focusable → keyboard camera (DD-004 a11y, #275/M4)
    root.append(style, canvas);
    this.canvasEl = canvas;

    const isMachine = this._buildVolume != null && 'bed' in this._buildVolume;
    // An enum attribute that is not exactly one of its values is bad markup: ignored (the default), never a throw.
    const mode: RendererMode | undefined = pickEnum(RENDERERS, this.getAttribute('renderer'));
    const quality = pickEnum(QUALITIES, this.getAttribute('quality')) ?? 'auto';
    const cameraMode = pickEnum(CAMERA_MODES, this.getAttribute('camera-mode')) ?? null;
    const cameraFov = this.acceptFov(this.getAttribute('camera-fov'));
    const pixelRatio = this.acceptPixelRatio(this.getAttribute('pixel-ratio'));
    this.controller = createPreviewController({
      createWorker: this._createWorker,
      renderer: {
        // DD-014 D5: construction-time renderer selection (mode switching post-mount is out of scope).
        mode,
        buildVolume: isMachine ? undefined : (this._buildVolume as BuildVolumeDef | undefined),
        quality,
        qualityMode: pickEnum(QUALITY_MODES, this.getAttribute('quality-mode')),
        progressivePreview: pickEnum(PROGRESSIVE_PREVIEWS, this.getAttribute('progressive-preview')),
        cameraMode: cameraMode ?? undefined,
        cameraFov,
        pixelRatio,
        frameContent: pickEnum(FRAME_CONTENTS, this.getAttribute('frame-content')),
        interactionQuality: pickEnum(INTERACTION_QUALITIES, this.getAttribute('interaction-quality')),
        colorMode: this._colorMode ?? undefined,
        tube: this._tube,
        theme: this._theme,
        // A non-numeric attribute is bad markup: ignored (the default), never a throw out of connectedCallback.
        adjacentLayers: markupAdjacentLayers(this.getAttribute('adjacent-layers')),
        ...this._rendererOptions
      },
      parseDefaults: this._parseOptions,
      progressStaleAfterMs: this._progressStaleAfterMs,
      progressClock: this._progressClock,
      retainSource: this.retainSource
    });
    this.controller.onEvent((e) => this.reemit(e));
    this.controller.bindCanvas(canvas);
    // #520: the 2D renderer cannot honour these four 3D-only construction settings, so one set to a
    // non-default value is also applied through controls, and 2D reports `renderer-unsupported` once per
    // connect. 3D was built with them, so it skips this (a re-applied quality would rebuild).
    if (mode === '2d') {
      const c = this.controller.controls;
      if (quality !== 'auto') c.setQuality(quality);
      if (cameraMode !== null && cameraMode !== 'perspective') c.setCameraMode(cameraMode);
      if (cameraFov !== undefined && cameraFov !== DEFAULT_LENS) c.setCameraFov(cameraFov);
      if (pixelRatio !== undefined) c.setPixelRatio(pixelRatio);
    }
    if (isMachine) this.controller.controls.setBuildVolume(this._buildVolume as MachineGeometry);
    this.applyRuntimeState();
    if (this._source !== null) void this.controller.parse(this._source, this.parseOptionsWithPlate());
  }

  disconnectedCallback(): void {
    this.controller?.dispose();
    this.controller = null;
    this.canvasEl = null;
    this.shadowRoot?.replaceChildren();
    // A reconnect builds a FRESH controller with all roles visible. prevHiddenRoles tracks what the
    // previous controller had hidden; if we don't reset it, the prev→next diff on re-apply sees no
    // change and re-hides nothing, so hidden skirt/brim reappear permanently after a DOM move.
    this.prevHiddenRoles = [];
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (this.controller === null) return; // connectedCallback applies the initial state
    const c = this.controller.controls;
    switch (name) {
      case 'quality': {
        // Removed means the default; any other value must be a valid one (bad markup is ignored).
        const q = value === null ? 'auto' : pickEnum(QUALITIES, value);
        if (q !== undefined) c.setQuality(q);
        break;
      }
      case 'quality-mode': {
        const v = pickEnum(QUALITY_MODES, value);
        if (v !== undefined) c.setQualityMode(v);
        break;
      }
      case 'progressive-preview': {
        const v = pickEnum(PROGRESSIVE_PREVIEWS, value);
        if (v !== undefined) c.setProgressivePreview(v);
        break;
      }
      case 'camera-mode': {
        const v = pickEnum(CAMERA_MODES, value);
        if (v !== undefined) c.setCameraMode(v);
        break;
      }
      case 'camera-fov': {
        const fov = this.acceptFov(value);
        if (fov !== undefined) c.setCameraFov(fov);
        break;
      }
      case 'pixel-ratio': {
        const ratio = this.acceptPixelRatio(value);
        if (ratio !== undefined) c.setPixelRatio(ratio);
        break;
      }
      case 'frame-content': {
        const v = pickEnum(FRAME_CONTENTS, value);
        if (v !== undefined) c.setFrameContent(v);
        break;
      }
      case 'interaction-quality': {
        const v = pickEnum(INTERACTION_QUALITIES, value);
        if (v !== undefined) c.setInteractionQuality(v);
        break;
      }
      case 'view': {
        const v = pickEnum(CAMERA_VIEWS, value);
        if (v !== undefined) c.setView(v);
        break;
      }
      case 'show-travel':
        c.setKindVisible('travel', value !== 'false');
        break;
      case 'show-wipe':
        c.setKindVisible('wipe', value !== 'false');
        break;
      case 'show-cut':
        c.setKindVisible('cut', value !== 'false');
        break;
      case 'show-volume-cage':
        c.setBuildVolumeCage(value !== 'false');
        break;
      case 'show-retractions':
        c.setShowRetractions(value === 'true');
        break;
      case 'scrub': {
        const s = this.acceptScrub(value);
        if (s !== undefined) c.setScrubPosition(s);
        break;
      }
      case 'scrub-time': {
        const t = this.acceptScrubTime(value);
        if (t !== undefined) c.setScrubTime(t);
        break;
      }
      case 'layer-range': {
        const r = parseLayerRange(value);
        if (r === null) c.setLayerRange(0, Number.POSITIVE_INFINITY);
        else c.setLayerRange(r[0], r[1]);
        break;
      }
      case 'hidden-feature-roles':
        this.applyHiddenRoles(parseRoleList(value));
        break;
      case 'plate': {
        const plate = this.plate;
        if (plate === null || plate === this.platePlanned) break;
        this.platePlanned = plate;
        void c.selectPlate(plate);
        break;
      }
      default:
        break;
    }
  }

  // ---- internals ----
  /** Apply the runtime-only controls (the construction options were set at controller creation). */
  private applyRuntimeState(): void {
    const c = this.requireController().controls;
    c.setKindVisible('travel', this.showTravel);
    c.setKindVisible('wipe', this.showWipe);
    c.setKindVisible('cut', this.showCut);
    c.setShowRetractions(this.showRetractions);
    c.setBuildVolumeCage(this.showVolumeCage);
    const r = this.layerRange;
    if (r === null) c.setLayerRange(0, Number.POSITIVE_INFINITY);
    else c.setLayerRange(r[0], r[1]);
    c.setScrubPosition(this.acceptScrub(this.getAttribute('scrub')) ?? this.lastScrub);
    // scrub-time only when it has a number (setScrubTime(null) clears the cut, which would drop `scrub`);
    // it is applied last, so it wins when both are set.
    const scrubTime = this.acceptScrubTime(this.getAttribute('scrub-time')) ?? this.lastScrubTime;
    if (scrubTime !== null) c.setScrubTime(scrubTime);
    this.applyHiddenRoles(this.hiddenFeatureRoles);
    this.applyProgress();
    // Camera framing set BEFORE connect: attributeChangedCallback/the cameraState setter both no-op
    // while controller === null, so the initial `view` attribute and any pre-connect cameraState must
    // be applied here or they're silently dropped (the <gcode-model-viewer> element already does this).
    // Apply the preset view first, then let an explicit cameraState override it.
    const view = pickEnum(CAMERA_VIEWS, this.getAttribute('view'));
    if (view !== undefined) c.setView(view);
    if (this._cameraState !== null) c.setCameraState(this._cameraState);
  }

  /** Feature-role visibility (DD-031 G3): diff prev→next so we only toggle roles this attribute owns. */
  private applyHiddenRoles(next: number[]): void {
    if (this.controller === null) return;
    const c = this.controller.controls;
    for (const role of this.prevHiddenRoles) {
      if (!next.includes(role)) c.setFeatureRoleVisible(role as FeatureRoleValue, true);
    }
    for (const role of next) {
      if (!this.prevHiddenRoles.includes(role)) c.setFeatureRoleVisible(role as FeatureRoleValue, false);
    }
    this.prevHiddenRoles = [...next];
  }

  private applyProgress(): void {
    if (this.controller === null) return;
    if (this._progress === null) this.controller.clearProgress();
    else this.controller.observeProgress(this._progress);
  }

  /**
   * The `camera-fov` attribute as a lens (DD-032): a number in [10, 120] is accepted and remembered;
   * anything else (removed, empty, not a number, out of range) yields the last accepted lens, so a bad
   * markup value never throws from the attribute callback and never resets the view.
   */
  private acceptFov(value: string | null): number | undefined {
    const n = parseFov(value);
    if (n !== undefined) this.lastFov = n;
    return this.lastFov;
  }

  /**
   * The `pixel-ratio` attribute as a ratio: `'device'` or a number in (0, 4] is accepted and remembered;
   * anything else (removed, empty, not valid) yields the last accepted ratio, so a bad markup value never
   * throws from the attribute callback and never resets the view.
   */
  private acceptPixelRatio(value: string | null): PixelRatioOption | undefined {
    const r = parsePixelRatio(value);
    if (r !== undefined) this.lastPixelRatio = r;
    return this.lastPixelRatio;
  }

  /**
   * The `scrub` attribute as a segment index: removed (`null`) clears and is remembered, a number
   * (including `±Infinity`) is accepted and remembered, and anything that is not a number (`'abc'`,
   * `'NaN'`) returns `undefined` so the caller keeps the previous cut. A bad markup value never throws
   * from the attribute callback (the controller throws `RangeError` on `NaN`) and never blocks a parse.
   */
  private acceptScrub(value: string | null): number | null | undefined {
    if (value === null) return (this.lastScrub = null);
    const n = parseScrub(value);
    if (n !== undefined) this.lastScrub = n;
    return n;
  }

  /** The `scrub-time` attribute in ms, with the same rules as {@link acceptScrub}. */
  private acceptScrubTime(value: string | null): number | null | undefined {
    if (value === null) return (this.lastScrubTime = null);
    const n = parseScrub(value);
    if (n !== undefined) this.lastScrubTime = n;
    return n;
  }

  private reflect(attr: string, v: string | number | null): void {
    if (v === null) this.removeAttribute(attr);
    else this.setAttribute(attr, String(v));
  }

  private requireController(): PreviewController {
    if (this.controller === null) {
      throw new Error('<gcode-preview>: not connected to the DOM yet (no controller). Append it before use.');
    }
    return this.controller;
  }

  /** Re-emit a controller event as a kebab-case DOM CustomEvent. */
  private reemit(e: PreviewEvent): void {
    const emit = (type: string, detail?: unknown): void => {
      this.dispatchEvent(new CustomEvent(type, { detail }));
    };
    switch (e.type) {
      case 'parse-complete':
        emit('ready', {
          segments: e.segments,
          layers: e.layers,
          complete: e.complete,
          capabilities: e.capabilities,
          warnings: e.warnings,
          metadata: e.metadata
        });
        break;
      case 'camera-changed':
        emit('camerachange', e.state);
        break;
      case 'parse-error': {
        // The whole error, `cause` and `reason` included, without the event's `type`.
        const { type: _type, ...error } = e;
        emit('parse-error', error);
        break;
      }
      case 'parse-cancelled':
        emit('parse-cancelled');
        break;
      case 'parse-progress':
        emit('parse-progress', { bytesProcessed: e.progress.bytesProcessed, totalBytes: e.progress.totalBytes });
        break;
      case 'stage':
        emit('stage', { stage: e.stage, progress: e.progress, detail: e.detail });
        break;
      case 'buildComplete':
        emit('build-complete', { segments: e.segments, quality: e.quality });
        {
          // #611: `records` is the same disclosure as structured `{ code, params }` records.
          const s = this.controller?.getState();
          emit('disclosure', { text: s?.disclosure ?? '', records: s?.disclosures ?? [] });
        }
        break;
      case 'qualityFallback':
        emit('quality-fallback', { from: e.from, to: e.to, reason: e.reason });
        break;
      case 'progress-presentation-changed':
        emit(
          'progress-presentation-changed',
          e.reason === undefined ? { mode: e.mode } : { mode: e.mode, reason: e.reason }
        );
        break;
      case 'machine-geometry-discovered':
        emit('machine-geometry-discovered', { machine: e.machine });
        break;
      case 'renderStats':
        // #614: the renderer's frozen snapshot, passed on as it is (no identity promise to the listener).
        emit('render-stats', { stats: e.stats });
        break;
      case 'mapped-progress':
        emit('mapped-progress', { progress: e.progress });
        break;
      case 'error': {
        const { type: _type, ...error } = e;
        if (e.code === 'machine-geometry-mismatch') emit('machine-geometry-mismatch', { message: e.message });
        else emit('error', error);
        break;
      }
      case 'renderer-unsupported':
        // #520: the renderer cannot honour a requested setting (e.g. a lens on the 2D renderer); once per request.
        emit('renderer-unsupported', { feature: e.feature, message: e.message });
        break;
      default:
        break;
    }
  }
}

function parseLayerRange(value: string | null): [number, number] | null {
  if (value === null) return null;
  const parts = value.split(',').map((s) => Number(s));
  if (parts.length !== 2 || parts.some((n) => Number.isNaN(n))) return null;
  return [parts[0], parts[1]];
}

/** Parse `hidden-feature-roles="6,7"` into a numeric role list; ignores blanks/NaN (DD-031 G3). */
function parseRoleList(value: string | null): number[] {
  if (value === null || value.trim() === '') return [];
  return value
    .split(',')
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n));
}

/**
 * Register `<gcode-preview>` (idempotent — safe to call repeatedly and from multiple
 * bundles). Kept as a function (not a module side effect) so the package stays
 * `sideEffects: false`; import `@chestnutlabs/gcode-preview-element/define` for auto-registration.
 */
export function defineGcodePreview(tag: string = DEFAULT_TAG): void {
  if (typeof customElements === 'undefined') return;
  if (customElements.get(tag) === undefined) customElements.define(tag, GcodePreviewElement);
}

/** A `pixel-ratio` attribute value: exactly `'device'`, or a number in (0, 4]; else `undefined`. */
function parsePixelRatio(value: string | null): PixelRatioOption | undefined {
  if (value === 'device') return 'device';
  // Number(null) and Number('') are 0 and NaN fails both bounds: the range alone decides.
  const n = Number(value);
  return n > 0 && n <= 4 ? n : undefined;
}

/** A scrub attribute value as a number, or `undefined` when it is not one (`Number(value)` is `NaN`). */
function parseScrub(value: string): number | undefined {
  const n = Number(value);
  return Number.isNaN(n) ? undefined : n;
}

/** A `camera-fov` attribute value as a lens in [10, 120], else `undefined` (DD-032). */
function parseFov(value: string | null): number | undefined {
  // Number(null), Number('') and Number(' ') are all 0, and NaN fails both bounds: the range alone decides.
  const n = Number(value);
  return n >= 10 && n <= 120 ? n : undefined;
}
