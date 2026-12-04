/**
 * Bounded declarative theming (DD-009 D4, #153).
 *
 * A small, stable surface for the scene's *presentation* — background, grid/bed
 * colors, light intensities, and a named material preset — deliberately NOT raw
 * three, so it stays valid across three upgrades. Deep customization keeps using
 * the `createRenderer` injectable / `raw.renderer()` escape hatches.
 *
 * The public types are three-free (`ThemeColor = number | string`, both of which
 * three's `Color` accepts) so `gcode-preview-core` can re-export them without
 * leaking a three dependency. three `Color` objects are constructed at apply time
 * inside the scene/build-volume modules, never here.
 *
 * Semantic status colors — the progress/retraction markers, overlay ghost/band,
 * and the origin tripod (RGB axes) — are intentionally not themeable.
 */

import { checkTheme } from './validate.js';

/** A color three's `Color` accepts: `0xRRGGBB` or a CSS string. */
export type ThemeColor = number | string;

/** Extrusion (tube) material look. `matte` = unlit-ish Lambert; `glossy` = PBR Standard. */
export type MaterialPreset = 'matte' | 'glossy';

/** A consumer-supplied plate image (#185). NOT a URL — CSP-safe + synchronous for `renderStill`. */
export type BedTextureSource = ImageBitmap | HTMLCanvasElement;

/**
 * Build-plate surface (#185): a filled shaded plate instead of only the bare wireframe grid. Generic
 * and self-drawn — no bundled vendor plate textures (trademark/copyright + bloat). A consumer may
 * drape their own image via `texture`.
 */
export interface BedSurface {
  /** `'none'` = grid only (today's look); `'solid'` = a filled plate under the toolpath. */
  mode: 'none' | 'solid';
  /** Plate color (default a muted dark slate). */
  color?: ThemeColor;
  /** Plate opacity in [0,1] (default 1). */
  opacity?: number;
  /** Consumer image drawn on the plate (preloaded bitmap/canvas — never a URL). Top face only. */
  texture?: BedTextureSource;
  /** Plate thickness in mm (DD-032). Default 0 = a flat plane. `> 0` adds side walls below the top face,
   *  which keeps its height (z = −0.05) and stays unlit. */
  thickness?: number;
  /** Side-wall color of a thick plate (DD-032). Default = `color`. */
  edgeColor?: ThemeColor;
}

/** A scene background: a solid color, `null` (three's default), or a vertical gradient (DD-032). */
export type ThemeBackground = ThemeColor | null | { top: ThemeColor; bottom: ThemeColor };

/** A major grid tier (DD-032): lines every `every` mm from the bed minimum, drawn instead of the minor
 *  line they coincide with. `every` snaps to the nearest whole number of minor pitches (at least one). */
export interface ThemeGridMajor {
  every: number;
  opacity: number;
  /** Default = `gridColor`. */
  color?: ThemeColor;
}

/** The printable-boundary loop (DD-032), drawn above the grid for every bed shape. */
export interface ThemeBedOutline {
  opacity: number;
  /** Default = `gridColor`. */
  color?: ThemeColor;
}

/** A soft footprint shadow at plate level (DD-032). */
export interface ThemeContactShadow {
  opacity: number;
}

/**
 * A partial, declarative theme. Every field is optional; unspecified fields fall
 * back to {@link DEFAULT_THEME} (replace semantics — the object fully describes the
 * desired state, so `setTheme` resets omitted fields to their defaults).
 */
export interface Theme {
  /** Scene background. Omit to leave three's default (today's unset/transparent look);
   *  `null` is the same as omitting. A color paints a solid backdrop. */
  background?: ThemeBackground;
  /** Build-plate grid line color. */
  gridColor?: ThemeColor;
  /** Minor grid line opacity in [0,1] (default 0.35). */
  gridOpacity?: number;
  /** Major grid tier (DD-032); omit for a single-tier grid. */
  gridMajor?: ThemeGridMajor;
  /** Bed boundary loop (DD-032); omit for today's look (no loop on rect beds). */
  bedOutline?: ThemeBedOutline;
  /** Soft contact shadow under the content (DD-032); omit for none. */
  contactShadow?: ThemeContactShadow;
  /** Build-plate outline (wireframe box) color. */
  bedColor?: ThemeColor;
  /** Ambient hemisphere light intensity. */
  hemisphereIntensity?: number;
  /** Key directional light intensity. */
  directionalIntensity?: number;
  /** Extrusion (tube) material preset. Lines-quality geometry is unlit and unaffected. */
  materialPreset?: MaterialPreset;
  /** Build-plate surface (#185); omit for the bare grid (today's look). */
  bedSurface?: BedSurface;
}

/** A theme with every value resolved (public overrides + fixed non-themeable constants). */
export interface ResolvedTheme {
  background: ThemeBackground;
  gridColor: ThemeColor;
  gridOpacity: number;
  bedColor: ThemeColor;
  bedOpacity: number;
  hemisphereSky: ThemeColor;
  hemisphereGround: ThemeColor;
  hemisphereIntensity: number;
  directionalColor: ThemeColor;
  directionalIntensity: number;
  materialPreset: MaterialPreset;
  bedSurface: BedSurface;
  /** Absent unless the theme sets it (DD-032), so the defaults stay key-for-key unchanged. */
  gridMajor?: ThemeGridMajor;
  bedOutline?: ThemeBedOutline;
  contactShadow?: ThemeContactShadow;
}

/** The exact current look — the no-theme defaults (grid/box/lights from the original scene). */
export const DEFAULT_THEME: ResolvedTheme = {
  background: null, // never set today: leave three's default so nothing changes
  gridColor: 0x448844,
  gridOpacity: 0.35,
  bedColor: 0x888888,
  bedOpacity: 0.5,
  hemisphereSky: 0xffffff,
  hemisphereGround: 0x35404d,
  hemisphereIntensity: 1.6,
  directionalColor: 0xffffff,
  directionalIntensity: 1.1,
  materialPreset: 'matte',
  bedSurface: { mode: 'none' } // bare grid by default — no behavior change
};

/**
 * Resolve a partial theme over {@link DEFAULT_THEME} (replace semantics). Throws `RangeError` for an
 * opacity outside [0,1] (or NaN; grid, major, outline, shadow and plate opacities), a non-finite /
 * non-positive `gridMajor.every`, a light intensity or plate `thickness` that is not a finite number of at least 0,
 * or a `materialPreset` / `bedSurface.mode` that is not one of its names. `every` is NOT required to be
 * a multiple of the grid pitch: the build volume snaps it (see `BuildVolumeStyle.gridMajor`), so a later
 * grid-pitch change never makes an earlier theme throw.
 */
export function resolveTheme(theme?: Theme): ResolvedTheme {
  const t = theme ?? {};
  checkTheme(t);
  return {
    ...DEFAULT_THEME,
    ...(t.background !== undefined ? { background: t.background } : {}),
    ...(t.gridColor !== undefined ? { gridColor: t.gridColor } : {}),
    ...(t.gridOpacity !== undefined ? { gridOpacity: t.gridOpacity } : {}),
    ...(t.bedColor !== undefined ? { bedColor: t.bedColor } : {}),
    ...(t.hemisphereIntensity !== undefined ? { hemisphereIntensity: t.hemisphereIntensity } : {}),
    ...(t.directionalIntensity !== undefined ? { directionalIntensity: t.directionalIntensity } : {}),
    ...(t.materialPreset !== undefined ? { materialPreset: t.materialPreset } : {}),
    ...(t.bedSurface !== undefined ? { bedSurface: t.bedSurface } : {}),
    ...(t.gridMajor !== undefined ? { gridMajor: t.gridMajor } : {}),
    ...(t.bedOutline !== undefined ? { bedOutline: t.bedOutline } : {}),
    ...(t.contactShadow !== undefined ? { contactShadow: t.contactShadow } : {})
  };
}

/** Vertical field of view (degrees) of the Studio look's perspective camera (DD-032 §4.4). */
export const STUDIO_CAMERA_FOV = 32;

/** The newest Studio look version, what {@link studioTheme} returns when no `version` is given (DD-032 §4.4). */
export const STUDIO_LOOK_VERSION = 2;

/** A Studio look version (DD-032 §4.4). 1 = the v0.22.0 look; 2 = the darker 2 mm plate (v0.25.0). */
export type StudioLookVersion = 1 | 2;

/** Options for {@link studioTheme}. */
export interface StudioThemeOptions {
  /**
   * The look version to return. `undefined` or `null` (unset) means the newest, {@link STUDIO_LOOK_VERSION}.
   * Pass `1` to keep the v0.22.0 look exactly. Any other value that is not `1` or `2` throws `RangeError`.
   */
  version?: StudioLookVersion | null;
}

/**
 * The Studio viewport look (DD-032 §4.4): a gradient backdrop, a solid mid-grey plate, a two-tier grid
 * (10 mm minor — the build volume's default `grid` pitch, which the preset relies on — and 50 mm major),
 * a bed outline, and a contact shadow. Lights, material preset, and the cage color stay default.
 *
 * Looks are versioned so a consumer can freeze one: `studioTheme(mode)` returns the newest
 * (`studio@2`: a `#6f7378` 2 mm plate), `studioTheme(mode, { version: 1 })` the v0.22.0 look
 * (`studio@1`: a `#7c8086` 4 mm plate). A `version` of `undefined` or `null` means the newest; any other
 * value that is not `1` or `2` throws `RangeError`.
 * Returns a fresh object each call.
 */
export function studioTheme(mode: 'dark' | 'light', options?: StudioThemeOptions): Theme {
  const version = options?.version ?? STUDIO_LOOK_VERSION;
  if (version === 1) return studioThemeV1(mode);
  if (version === 2) return studioThemeV2(mode);
  throw new RangeError(`studioTheme: unknown look version ${String(version)} (expected 1 or 2)`);
}

/** `studio@1`, the v0.22.0 look. Frozen: do not edit (pin with `{ version: 1 }`). */
function studioThemeV1(mode: 'dark' | 'light'): Theme {
  const bedSurface: BedSurface = { mode: 'solid', color: '#7c8086', thickness: 4, edgeColor: '#585c61' };
  return mode === 'dark'
    ? {
        background: { top: '#23272e', bottom: '#2b3038' },
        bedSurface,
        gridColor: '#ffffff',
        gridOpacity: 0.11,
        gridMajor: { every: 50, opacity: 0.39 },
        bedOutline: { color: '#ffffff', opacity: 0.83 },
        contactShadow: { opacity: 0.4 }
      }
    : {
        background: { top: '#dfe3e8', bottom: '#c9ced5' },
        bedSurface,
        gridColor: '#1b2430',
        gridOpacity: 0.16,
        gridMajor: { every: 50, opacity: 0.55 },
        bedOutline: { color: '#1b2430', opacity: 0.87 },
        contactShadow: { opacity: 0.3 }
      };
}

/**
 * `studio@2`: the board's plate B (`#6f7378`, edge `#55595e`, 2 mm) with grid and outline alphas re-solved
 * on the darker plate (DD-032 §6). Light mode draws its outline in `#141a22` to keep the 3:1 bed edge.
 */
function studioThemeV2(mode: 'dark' | 'light'): Theme {
  const bedSurface: BedSurface = { mode: 'solid', color: '#6f7378', thickness: 2, edgeColor: '#55595e' };
  return mode === 'dark'
    ? {
        background: { top: '#23272e', bottom: '#2b3038' },
        bedSurface,
        gridColor: '#ffffff',
        gridOpacity: 0.095,
        gridMajor: { every: 50, opacity: 0.335 },
        bedOutline: { color: '#ffffff', opacity: 0.73 },
        contactShadow: { opacity: 0.4 }
      }
    : {
        background: { top: '#dfe3e8', bottom: '#c9ced5' },
        bedSurface,
        gridColor: '#1b2430',
        gridOpacity: 0.18,
        gridMajor: { every: 50, opacity: 0.62 },
        bedOutline: { color: '#141a22', opacity: 0.92 },
        contactShadow: { opacity: 0.3 }
      };
}
