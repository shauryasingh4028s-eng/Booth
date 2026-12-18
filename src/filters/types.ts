import type { LutPresetId } from '../gl/lutEngine';

export type FilterCategoryId =
  | 'night'
  | 'film'
  | 'mood'
  | 'y2k'
  | 'fx';

export interface FilterCategory {
  id: FilterCategoryId;
  code: string;
  label: string;
}

export type CanvasPostMode =
  | 'none'
  | 'vhs-overlay'
  | 'date-stamp'
  | 'floyd-steinberg'
  | 'ascii';

export type SpecialShaderMode =
  | 0  // standard color/grade
  | 1  // pencil sketch (sobel + crosshatch)
  | 2  // watercolor wash (soft bilateral + pigment edges)
  | 3  // oil painting (kuwahara filter)
  | 4  // anime cel-shade (quantize + sobel ink)
  | 5  // manga ink (bw ink + diagonal halftone)
  | 6  // 16-bit pixel art (mosaic + palette)
  | 7  // risograph duotone (2-ink offset)
  | 8  // pop-art halftone (cmyk angled dots)
  | 9  // thermal heat-map
  | 10 // aerochrome IR
  | 11 // xerox punk zine
  | 12 // game boy (4x4 bayer)
  | 13 // crt monitor (subpixel mask + scanlines + curvature)
  | 14 // shutter drag (directional motion blur + sharp core)
  | 15 // melted film (sinusoidal heat warp)
  | 16 // 0.5x fisheye (barrel distortion)
  | 17 // rgb glitch (scan-slice + chromatic split)
  | 18 // prism refraction (kaleidoscopic spectral)
  | 19 // liquid chrome (solarization + silver sheen)
  | 20 // 2004 ccd digicam (sharpen + sensor noise)
  | 21; // vhs camcorder (horiz blur + chroma bleed + scanlines)

export interface FilterParams {
  // Basic tone & exposure
  exposure?: number;      // -1..1 (EV-like offset)
  contrast?: number;      // 0..2.5 (1 = neutral)
  saturation?: number;    // 0..2.5 (1 = neutral)
  temperature?: number;   // -1..1 (cool..warm)
  tint?: number;          // -1..1 (green..magenta)
  fade?: number;          // 0..0.5 (lifted blacks)
  highlights?: number;    // -1..1
  shadows?: number;       // -1..1
  blackPoint?: number;    // 0..0.35

  // Split toning (RGB 0..1)
  shadowTint?: [number, number, number];
  shadowTintStrength?: number;
  highlightTint?: [number, number, number];
  highlightTintStrength?: number;

  // B&W
  grayscale?: number;     // 0..1

  // Optics / Lighting
  flash?: number;         // 0..1.5 (radial center flash)
  vignette?: number;      // 0..1.2
  vignetteSoft?: number;  // 0.2..1.0
  lightLeak?: number;     // 0..1 (amber edge light leak)
  chromatic?: number;     // 0..1 (RGB aberration)
  sharpen?: number;       // 0..1.5
  softness?: number;      // 0..1 (diffusion/blur)
  dust?: number;          // 0..1 (film dust/scratches)
  rain?: number;          // 0..1 (procedural diagonal rain streaks + haze)
  paperGrain?: number;    // 0..1 (paper/canvas texture overlay)
  hueShift?: number;      // -1..1

  // 3D LUT film stock
  lutId?: LutPresetId;
  lutStrength?: number;   // 0..1

  // Halation / Bloom (Dehancer-grade physical controls)
  bloomAmount?: number;        // 0..1.5
  bloomThreshold?: number;     // 0..1
  bloomKnee?: number;          // 0..1 soft quadratic knee
  bloomRadius?: number;        // 0.5..3.0
  saveLights?: number;         // 0..1.5 highlight bloom compression
  halation?: number;           // 0..1.5 (red-orange tint on bloom)
  halationThreshold?: number;  // 0..1 source limiter
  halationHue?: number;        // 0..1 (0 = crimson red, 1 = warm orange)
  backgroundGain?: number;     // 0..1 dark-background halo visibility
  blueComp?: number;           // 0..1 preserve white/blue core in bright centers
  bloomTint?: [number, number, number];
  skinProtect?: number;        // 0..1 (skin-tone hue & saturation protection)
  skinSmooth?: number;         // 0..0.45 (edge-preserving 5-tap bilateral micro-smooth)

  // Film Grain
  grainAmount?: number;   // 0..1
  grainSize?: number;     // 0.8..3.0
  grainColor?: number;    // 0..1 (0 = mono, 1 = chroma)

  // Special mode selector
  special?: SpecialShaderMode;
  specialParam?: number;  // mode-specific tuning (0..1)
  specialParam2?: number; // secondary mode tuning (0..1)

  // 2D Canvas post-process
  postMode?: CanvasPostMode;
}

export interface UserControls {
  intensity: number; // 0..100
  grain: number;     // 0..100
  glow: number;      // 0..100
}

export interface FilterDefinition {
  id: string;
  name: string;
  code: string;
  category: FilterCategoryId;
  swatch: [string, string]; // gradient swatch for empty-state thumbnails
  defaults: UserControls;
  params: FilterParams;
}
