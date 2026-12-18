export type LutPresetId =
  | 'neutral'
  | 'cinestill-800t'
  | 'portra-400'
  | 'gold-200'
  | 'fuji-pro400h'
  | 'wong-kar-wai'
  | 'ccd-2004'
  | 'editorial-clean'
  | 'matcha-sage'
  | 'dark-academia'
  | 'pastel-blush';

const LUT_SIZE = 33;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  const d = max - min;
  if (d < 1e-5) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s < 1e-5) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    hue2rgb(p, q, h + 1 / 3),
    hue2rgb(p, q, h),
    hue2rgb(p, q, h - 1 / 3),
  ];
}

function hueWeight(h: number, center: number, width: number): number {
  const d = Math.min(
    Math.abs(h - center),
    Math.abs(h - center + 1),
    Math.abs(h - center - 1)
  );
  return 1 - smoothstep(width * 0.35, width, d);
}

/**
 * Subtractive film color density: as chroma increases, subtly lowers luminance
 * proportionally to chroma (mimicking real CMY dye density in Kodak/Fuji film),
 * while keeping neutral greys (r == g == b) and pure white (1,1,1) anchored.
 */
function applySubtractiveDensity(
  r: number,
  g: number,
  b: number,
  strength: number
): [number, number, number] {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const chroma = maxC - minC;
  if (chroma < 1e-4 || strength <= 0) return [r, g, b];
  const hiGuard = 1 - smoothstep(0.75, 0.98, minC);
  // Cap subtractive luminance reduction to at most 15%
  const reduction = Math.min(0.15, 0.15 * chroma * strength * hiGuard);
  const density = 1 - reduction;
  return [clamp01(r * density), clamp01(g * density), clamp01(b * density)];
}

/**
 * Perceptual HSL selective color sculpting for 33x33x33 procedural film LUTs.
 * Independently sculpts skin, foliage greens, sky cyans, shadows, and highlights,
 * with subtractive CMY dye density and anchored neutral greys/whites.
 */
function evalFilmStockLut(
  preset: LutPresetId,
  r: number,
  g: number,
  b: number
): [number, number, number] {
  if (preset === 'neutral') return [r, g, b];

  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const chroma = maxC - minC;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Anchor neutral black (0,0,0) and pure white (1,1,1) cleanly
  const endpointGuard = smoothstep(0.02, 0.14, luma) * (1 - smoothstep(0.86, 0.99, minC));

  let [h, s, l] = rgbToHsl(r, g, b);

  // Perceptual range masks
  const greenW = hueWeight(h, 0.33, 0.14) * smoothstep(0.08, 0.25, s);
  const cyanBlueW = hueWeight(h, 0.56, 0.16) * smoothstep(0.08, 0.25, s);
  const warmSkinW = hueWeight(h, 0.06, 0.09) * smoothstep(0.1, 0.26, s) * (1 - smoothstep(0.7, 0.9, s));
  const redW = hueWeight(h, 0.0, 0.08) * smoothstep(0.12, 0.3, s);

  const shW = Math.pow(1 - luma, 1.5) * endpointGuard;
  const hiW = Math.pow(luma, 1.4) * endpointGuard;

  if (preset === 'cinestill-800t') {
    h = (h + greenW * 0.04 + cyanBlueW * 0.02) % 1;
    s = clamp01(s * (1 + redW * 0.18 - shW * 0.08));
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr * (1 - shW * 0.15) + hiW * 0.05),
      clamp01(ng * (1 + shW * 0.04) + hiW * 0.02),
      clamp01(nb * (1 + shW * 0.2) - hiW * 0.04),
      0.16
    );
  }

  if (preset === 'portra-400') {
    h = (h - warmSkinW * 0.008 + greenW * 0.035) % 1;
    s = clamp01(s * (1 - greenW * 0.18 - cyanBlueW * 0.1 + warmSkinW * 0.05));
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr + hiW * 0.04 + shW * 0.015),
      clamp01(ng + hiW * 0.022 + shW * 0.01),
      clamp01(nb - hiW * 0.022 + shW * 0.015),
      0.12
    );
  }

  if (preset === 'gold-200') {
    h = (h - greenW * 0.025 - warmSkinW * 0.01) % 1;
    s = clamp01(s * (1 + 0.08 - cyanBlueW * 0.14));
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr * (1 + 0.04 * endpointGuard) + hiW * 0.04),
      clamp01(ng * (1 + 0.01 * endpointGuard) + hiW * 0.018),
      clamp01(nb * (1 - 0.08 * endpointGuard) - hiW * 0.035),
      0.15
    );
  }

  if (preset === 'fuji-pro400h') {
    h = (h + greenW * 0.055 + cyanBlueW * 0.015) % 1;
    s = clamp01(s * (1 - warmSkinW * 0.06 + greenW * 0.08));
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr - shW * 0.04 + hiW * 0.02),
      clamp01(ng + shW * 0.03 + hiW * 0.025),
      clamp01(nb + shW * 0.045 + hiW * 0.02),
      0.12
    );
  }

  if (preset === 'wong-kar-wai') {
    h = (h + greenW * 0.04) % 1;
    s = clamp01(s * (1 + 0.12 - cyanBlueW * 0.15));
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr * (1 - shW * 0.2) + hiW * 0.08),
      clamp01(ng * (1 + shW * 0.11) + hiW * 0.035),
      clamp01(nb * (1 - shW * 0.04) - hiW * 0.08),
      0.18
    );
  }

  if (preset === 'ccd-2004') {
    s = clamp01(s * (1 + cyanBlueW * 0.22 + 0.06));
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr * (1 - 0.01 * endpointGuard)),
      clamp01(ng * (1 + 0.015 * endpointGuard) + hiW * 0.02),
      clamp01(nb * (1 + 0.04 * endpointGuard) + hiW * 0.03),
      0.08
    );
  }

  if (preset === 'editorial-clean') {
    s = clamp01(s * (1 - greenW * 0.16 - cyanBlueW * 0.06));
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr - shW * 0.02 + hiW * 0.015),
      clamp01(ng + hiW * 0.015),
      clamp01(nb + shW * 0.025 + hiW * 0.02),
      0.08
    );
  }

  if (preset === 'matcha-sage') {
    h = (h - greenW * 0.035) % 1;
    s = clamp01(s * (1 - cyanBlueW * 0.42 - redW * 0.15 + greenW * 0.12));
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr + hiW * 0.03),
      clamp01(ng + shW * 0.025 + hiW * 0.025),
      clamp01(nb - hiW * 0.02 - shW * 0.015),
      0.14
    );
  }

  if (preset === 'dark-academia') {
    s = clamp01(s * (1 - cyanBlueW * 0.48 - greenW * 0.35 - 0.18));
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr * (1 + 0.03 * endpointGuard) + shW * 0.02),
      clamp01(ng * (1 - 0.03 * endpointGuard)),
      clamp01(nb * (1 - 0.14 * endpointGuard) - shW * 0.02),
      0.16
    );
  }

  if (preset === 'pastel-blush') {
    s = clamp01(s * (1 - greenW * 0.25 - 0.08));
    l = mix(l, l * 0.92 + 0.06, 0.3 * endpointGuard);
    const [nr, ng, nb] = hslToRgb(h, s, l);
    return applySubtractiveDensity(
      clamp01(nr + hiW * 0.045),
      clamp01(ng + hiW * 0.012),
      clamp01(nb + hiW * 0.035 + shW * 0.025),
      0.08
    );
  }

  if (chroma < 0) return [r, g, b];
  return [r, g, b];
}

export interface ParsedCubeLut {
  size: number;
  data: Uint8Array;
}

/**
 * Parses a standard Adobe .cube 3D LUT file into a Uint8Array RGBA buffer
 * ready for WebGL2 gl.texImage3D.
 */
export function parseCubeLut(cubeText: string): ParsedCubeLut {
  const lines = cubeText.split(/\r?\n/);
  let size = 33;
  const floats: number[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('TITLE')) continue;
    if (line.startsWith('LUT_3D_SIZE')) {
      const parsed = parseInt(line.split(/\s+/)[1], 10);
      if (parsed >= 2 && parsed <= 65) size = parsed;
      continue;
    }
    if (line.startsWith('DOMAIN_MIN') || line.startsWith('DOMAIN_MAX')) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = parseFloat(parts[0]);
      const g = parseFloat(parts[1]);
      const b = parseFloat(parts[2]);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        floats.push(clamp01(r), clamp01(g), clamp01(b));
      }
    }
  }

  const expected = size * size * size;
  const data = new Uint8Array(expected * 4);
  for (let i = 0; i < expected; i++) {
    const fi = i * 3;
    data[i * 4] = Math.round((floats[fi] ?? 0) * 255);
    data[i * 4 + 1] = Math.round((floats[fi + 1] ?? 0) * 255);
    data[i * 4 + 2] = Math.round((floats[fi + 2] ?? 0) * 255);
    data[i * 4 + 3] = 255;
  }
  return { size, data };
}

export function bakeProceduralLut(preset: LutPresetId): Uint8Array {
  const N = LUT_SIZE;
  const data = new Uint8Array(N * N * N * 4);
  let ptr = 0;

  for (let b = 0; b < N; b++) {
    const bf = b / (N - 1);
    for (let g = 0; g < N; g++) {
      const gf = g / (N - 1);
      for (let r = 0; r < N; r++) {
        const rf = r / (N - 1);
        const [or, og, ob] = evalFilmStockLut(preset, rf, gf, bf);
        data[ptr++] = Math.round(clamp01(or) * 255);
        data[ptr++] = Math.round(clamp01(og) * 255);
        data[ptr++] = Math.round(clamp01(ob) * 255);
        data[ptr++] = 255;
      }
    }
  }
  return data;
}

export class BoothLutEngine {
  private gl: WebGL2RenderingContext;
  private cache = new Map<string, WebGLTexture>();

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
  }

  private upload3DTexture(size: number, data: Uint8Array): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, tex);
    // CRITICAL: Never flip 3D LUT slices vertically and pack tightly at 1-byte alignment
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      size,
      size,
      size,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data
    );
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_3D, null);
    return tex;
  }

  public getPresetTexture(preset: LutPresetId): WebGLTexture {
    const existing = this.cache.get(preset);
    if (existing) return existing;
    const data = bakeProceduralLut(preset);
    const tex = this.upload3DTexture(LUT_SIZE, data);
    this.cache.set(preset, tex);
    return tex;
  }

  public registerCubeLut(id: string, cubeText: string): WebGLTexture {
    const existing = this.cache.get(id);
    if (existing) {
      this.gl.deleteTexture(existing);
    }
    const parsed = parseCubeLut(cubeText);
    const tex = this.upload3DTexture(parsed.size, parsed.data);
    this.cache.set(id, tex);
    return tex;
  }

  public dispose(): void {
    for (const tex of this.cache.values()) {
      this.gl.deleteTexture(tex);
    }
    this.cache.clear();
  }
}
