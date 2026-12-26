import { GLSL_HELPERS } from './common';

export const MAIN_PASS_FRAG = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform sampler2D uBloom;
uniform sampler2D uHalationTex;
uniform mediump sampler3D uLut3D;
uniform vec2 uResolution;
uniform float uTime;

// Adaptive Scene Luminance
uniform float uSceneLuma;
uniform float uHighlightRatio;
uniform int uPassthrough;

// 3D LUT
uniform float uLutStrength;

// Controls
uniform float uIntensity;
uniform float uGrainBoost;
uniform float uGlowBoost;

// Tone & Color
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uTemperature;
uniform float uTint;
uniform float uFade;
uniform float uHighlights;
uniform float uShadows;
uniform float uBlackPoint;
uniform float uGrayscale;
uniform float uHueShift;

// Split tone
uniform vec3 uShadowTint;
uniform float uShadowTintStrength;
uniform vec3 uHighlightTint;
uniform float uHighlightTintStrength;

// Optics / Texture
uniform float uFlash;
uniform float uVignette;
uniform float uVignetteSoft;
uniform float uLightLeak;
uniform float uChromatic;
uniform float uSharpen;
uniform float uSoftness;
uniform float uDust;
uniform float uRain;
uniform float uPaperGrain;

// Bloom / Halation (Dehancer) / Skin / Grain
uniform float uBloomAmount;
uniform float uSaveLights;
uniform float uHalation;
uniform float uHalationThreshold;
uniform float uHalationHue;
uniform float uBackgroundGain;
uniform float uBlueComp;
uniform vec3 uBloomTint;
uniform float uSkinProtect;
uniform float uSkinSmooth;
uniform float uGrainAmount;
uniform float uGrainSize;
uniform float uGrainColor;

// Special shader mode
uniform int uSpecial;
uniform float uSpecialParam;
uniform float uSpecialParam2;

// Composite mode: 0 = render base filtered (no bloom), 1 = composite bloom/grain/intensity
uniform int uStage;

// Live camera optical overrides
uniform float uManualExposure;
uniform float uZoom;

${GLSL_HELPERS}

vec3 sampleSafe(vec2 uv) {
  return texture(uSource, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
}

vec3 applySharpenOrSoften(vec2 uv, vec2 texel) {
  vec3 c = sampleSafe(uv);
  if (uSharpen > 0.01 || uSoftness > 0.01) {
    vec3 n = sampleSafe(uv + vec2(0.0, texel.y));
    vec3 s = sampleSafe(uv - vec2(0.0, texel.y));
    vec3 e = sampleSafe(uv + vec2(texel.x, 0.0));
    vec3 w = sampleSafe(uv - vec2(texel.x, 0.0));
    vec3 blur = (n + s + e + w + c) * 0.2;
    if (uSoftness > 0.01) {
      vec3 ne = sampleSafe(uv + texel * 1.8);
      vec3 sw = sampleSafe(uv - texel * 1.8);
      vec3 nw = sampleSafe(uv + vec2(-texel.x, texel.y) * 1.8);
      vec3 se = sampleSafe(uv + vec2(texel.x, -texel.y) * 1.8);
      vec3 softBlur = (blur * 0.6 + (ne + sw + nw + se) * 0.1);
      c = mix(c, softBlur, clamp(uSoftness, 0.0, 1.0));
    }
    if (uSharpen > 0.01) {
      vec3 sharp = c + (c - blur) * (uSharpen * 1.8);
      c = clamp(sharp, 0.0, 1.0);
    }
  }
  return c;
}

float sobelEdge(vec2 uv, vec2 texel) {
  float tl = luma(sampleSafe(uv + vec2(-texel.x,  texel.y)));
  float t  = luma(sampleSafe(uv + vec2( 0.0,      texel.y)));
  float tr = luma(sampleSafe(uv + vec2( texel.x,  texel.y)));
  float l  = luma(sampleSafe(uv + vec2(-texel.x,  0.0)));
  float r  = luma(sampleSafe(uv + vec2( texel.x,  0.0)));
  float bl = luma(sampleSafe(uv + vec2(-texel.x, -texel.y)));
  float b  = luma(sampleSafe(uv + vec2( 0.0,     -texel.y)));
  float br = luma(sampleSafe(uv + vec2( texel.x, -texel.y)));
  float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
  float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
  return sqrt(gx * gx + gy * gy);
}

vec3 kuwahara(vec2 uv, vec2 texel, int radius) {
  float n = float((radius + 1) * (radius + 1));
  vec3 mean[4];
  vec3 sq[4];
  for (int i = 0; i < 4; i++) {
    mean[i] = vec3(0.0);
    sq[i] = vec3(0.0);
  }
  for (int j = -4; j <= 4; j++) {
    for (int i = -4; i <= 4; i++) {
      if (abs(i) > radius || abs(j) > radius) continue;
      vec3 c = sampleSafe(uv + vec2(float(i), float(j)) * texel);
      if (i <= 0 && j <= 0) { mean[0] += c; sq[0] += c * c; }
      if (i >= 0 && j <= 0) { mean[1] += c; sq[1] += c * c; }
      if (i <= 0 && j >= 0) { mean[2] += c; sq[2] += c * c; }
      if (i >= 0 && j >= 0) { mean[3] += c; sq[3] += c * c; }
    }
  }
  float minVar = 1e6;
  vec3 result = mean[0] / n;
  for (int k = 0; k < 4; k++) {
    vec3 m = mean[k] / n;
    vec3 v = abs(sq[k] / n - m * m);
    float variance = v.r + v.g + v.b;
    if (variance < minVar) {
      minVar = variance;
      result = m;
    }
  }
  return result;
}

vec3 thermalRamp(float t) {
  vec3 c0 = vec3(0.07, 0.02, 0.24); // deep indigo
  vec3 c1 = vec3(0.45, 0.05, 0.55); // purple
  vec3 c2 = vec3(0.90, 0.14, 0.24); // crimson
  vec3 c3 = vec3(1.00, 0.52, 0.05); // neon orange
  vec3 c4 = vec3(1.00, 0.96, 0.65); // yellow-white
  if (t < 0.25) return mix(c0, c1, t / 0.25);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) / 0.25);
  if (t < 0.75) return mix(c2, c3, (t - 0.50) / 0.25);
  return mix(c3, c4, (t - 0.75) / 0.25);
}

vec3 retroPalette(vec3 c) {
  // Rich 16-color retro palette quantization
  const vec3 pal[12] = vec3[12](
    vec3(0.08, 0.07, 0.12),
    vec3(0.22, 0.16, 0.28),
    vec3(0.44, 0.24, 0.26),
    vec3(0.86, 0.30, 0.26),
    vec3(0.95, 0.62, 0.24),
    vec3(0.98, 0.89, 0.45),
    vec3(0.22, 0.48, 0.30),
    vec3(0.46, 0.74, 0.38),
    vec3(0.16, 0.32, 0.58),
    vec3(0.28, 0.64, 0.82),
    vec3(0.76, 0.74, 0.72),
    vec3(0.96, 0.95, 0.91)
  );
  float best = 999.0;
  vec3 outC = pal[0];
  for (int i = 0; i < 12; i++) {
    vec3 d = c - pal[i];
    float dist = dot(d, d);
    if (dist < best) {
      best = dist;
      outC = pal[i];
    }
  }
  return outC;
}

vec3 gameboyPalette(float v) {
  if (v < 0.25) return vec3(0.059, 0.220, 0.059); // #0f380f
  if (v < 0.50) return vec3(0.188, 0.384, 0.188); // #306230
  if (v < 0.75) return vec3(0.545, 0.675, 0.059); // #8bac0f
  return vec3(0.608, 0.737, 0.059);               // #9bbc0f
}

// White-anchored AgX-inspired Filmic Tone Mapping:
// Maps 0.0 -> 0.0 and 1.0 -> 1.0 exactly (pure white NEVER turns grey!),
// while smoothly compressing HDR bloom (> 1.0) into creamy whites.
vec3 acesRaw(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return (x * (a * x + b)) / (x * (c * x + d) + e);
}

vec3 agxFilmic(vec3 x) {
  vec3 safeX = max(vec3(0.0), x);
  float maxC = max(max(safeX.r, safeX.g), safeX.b);
  float satTame = smoothstep(0.85, 2.0, maxC) * 0.35;
  float lum = luma(safeX);
  vec3 softened = mix(safeX, vec3(lum), satTame);
  // Normalize by acesRaw(1.0) so SDR 1.0 white stays 1.0 white
  const float whiteNorm = 0.803797;
  vec3 mapped = acesRaw(softened) / whiteNorm;
  return clamp(mix(clamp(softened, 0.0, 1.0), mapped, 0.65), 0.0, 1.0);
}

// Lightweight 5-tap edge-preserving bilateral micro-skin smooth (eyes & hair stay tack-sharp)
vec3 applySkinMicroSmooth(vec3 center, vec2 uv, vec2 texel, float skinMask) {
  float amt = clamp(uSkinSmooth, 0.0, 0.45) * skinMask;
  if (amt <= 0.005) return center;

  vec2 d = texel * 1.5;
  vec3 s0 = sampleSafe(uv + vec2(-d.x, -d.y));
  vec3 s1 = sampleSafe(uv + vec2( d.x, -d.y));
  vec3 s2 = sampleSafe(uv + vec2(-d.x,  d.y));
  vec3 s3 = sampleSafe(uv + vec2( d.x,  d.y));

  const float invSigma = 1.0 / 0.018;
  float w0 = exp(-dot(s0 - center, s0 - center) * invSigma);
  float w1 = exp(-dot(s1 - center, s1 - center) * invSigma);
  float w2 = exp(-dot(s2 - center, s2 - center) * invSigma);
  float w3 = exp(-dot(s3 - center, s3 - center) * invSigma);

  float wSum = 1.0 + w0 + w1 + w2 + w3;
  vec3 sum = center + s0 * w0 + s1 * w1 + s2 * w2 + s3 * w3;
  vec3 smoothed = sum / max(wSum, 1.0);
  return mix(center, smoothed, amt);
}

// Smooth perceptual skin-tone mask (warm peach/orange hues with moderate saturation)
float computeSkinMask(vec3 col) {
  vec3 hsl = rgb2hsl(clamp(col, 0.0, 1.0));
  float h = hsl.x;
  float s = hsl.y;
  float l = hsl.z;
  // Wrap hue around 0 (red-orange-peach: 0.94..1.0 and 0.0..0.13)
  float hueDist = min(abs(h - 0.055), min(abs(h - 1.055), abs(h + 0.945)));
  float hueMask = 1.0 - smoothstep(0.035, 0.095, hueDist);
  float satMask = smoothstep(0.10, 0.24, s) * (1.0 - smoothstep(0.68, 0.88, s));
  float lumMask = smoothstep(0.16, 0.34, l) * (1.0 - smoothstep(0.84, 0.97, l));
  return clamp(hueMask * satMask * lumMask, 0.0, 1.0);
}

vec3 applyColorGrade(vec3 col, vec2 uv) {
  vec3 origCol = clamp(col, 0.0, 1.0);
  float skinMask = computeSkinMask(origCol) * clamp(uSkinProtect, 0.0, 1.0);

  // Edge-preserving 5-tap bilateral micro-skin smooth (gated strictly by skin mask)
  if (uSkinSmooth > 0.005) {
    vec2 texel = 1.0 / max(uResolution, vec2(1.0));
    col = applySkinMicroSmooth(origCol, uv, texel, computeSkinMask(origCol));
  }

  // Safe adaptive exposure gain clamped strictly to [0.90, 1.20]
  float safeLuma = clamp(uSceneLuma, 0.15, 0.85);
  float dimBoost = clamp((0.38 - safeLuma) * 0.35, 0.0, 0.12);
  float autoGain = clamp(1.0 + (0.45 - safeLuma) * 0.30, 0.90, 1.20);
  col *= pow(2.0, clamp(uExposure, -1.5, 1.5)) * autoGain;

  // White balance (temperature & tint), damped on protected skin tones
  float wbDamp = 1.0 - skinMask * 0.48;
  col.r += uTemperature * 0.10 * wbDamp;
  col.b -= uTemperature * 0.10 * wbDamp;
  col.g -= uTint * 0.08 * wbDamp;
  col.r += uTint * 0.04 * wbDamp;
  col.b += uTint * 0.04 * wbDamp;

  // Hue shift (protected on skin)
  if (abs(uHueShift) > 0.005) {
    vec3 hsl = rgb2hsl(clamp(col, 0.0, 1.0));
    hsl.x = fract(hsl.x + uHueShift * 0.25 * (1.0 - skinMask * 0.6));
    col = hsl2rgb(hsl);
  }

  // Highlights / shadows recovery + safe adaptive shadow lift
  float y = luma(clamp(col, 0.0, 1.0));
  float shMask = 1.0 - smoothstep(0.0, 0.55, y);
  float hiMask = smoothstep(0.45, 1.0, y);
  col += (uShadows + dimBoost * 0.45) * shMask * 0.24;
  col += (uHighlights - uHighlightRatio * 0.10) * hiMask * 0.22;

  // Black point crush & Contrast (moderated in dim scenes)
  float adaptiveContrast = mix(uContrast, max(0.88, uContrast * 0.92), dimBoost * 2.5);
  col = max(vec3(0.0), (col - uBlackPoint) / max(0.2, 1.0 - uBlackPoint));
  col = clamp((col - 0.5) * adaptiveContrast + 0.5, 0.0, 1.0);

  // Apply native WebGL2 33x33x33 3D LUT in sRGB 0..1 space (trilinear hardware interpolation)
  if (uLutStrength > 0.005) {
    vec3 lutCoord = (clamp(col, 0.0, 1.0) * 32.0 + 0.5) / 33.0;
    vec3 lutCol = texture(uLut3D, lutCoord).rgb;
    float lutBlend = uLutStrength * (1.0 - skinMask * 0.35);
    col = mix(col, lutCol, clamp(lutBlend, 0.0, 1.0));
  }

  // Split toning (damped on skin so faces stay natural & flattering)
  y = clamp(luma(col), 0.0, 1.0);
  float toneDamp = 1.0 - skinMask * 0.55;
  float sTone = pow(max(1.0 - y, 0.0), 1.45) * uShadowTintStrength * toneDamp;
  float hTone = pow(max(y, 0.0), 1.35) * uHighlightTintStrength * toneDamp;
  col = mix(col, col * (0.5 + uShadowTint * 1.15), clamp(sTone, 0.0, 1.0));
  col = mix(col, mix(col, uHighlightTint, 0.65), clamp(hTone, 0.0, 1.0));

  // Saturation (prevent oversaturating protected skin) & red-weighted B&W channel mix
  float lum = luma(col);
  float effSat = uSaturation > 1.0 ? mix(uSaturation, 1.0 + (uSaturation - 1.0) * 0.45, skinMask) : uSaturation;
  col = mix(vec3(lum), col, effSat);
  if (uGrayscale > 0.001) {
    float portraitMono = dot(clamp(col, 0.0, 1.0), vec3(0.36, 0.52, 0.12));
    col = mix(col, vec3(portraitMono), uGrayscale);
  }

  // Matte fade / lifted blacks
  col = mix(col, vec3(0.11, 0.105, 0.10) + col * 0.82, clamp(uFade, 0.0, 1.0));

  // Direct camera radial flash
  if (uFlash > 0.01) {
    vec2 p = uv - 0.5;
    float aspect = uResolution.x / max(1.0, uResolution.y);
    p.x *= aspect;
    float d = length(p);
    float centerLight = exp(-d * d * 2.8);
    float edgeDark = smoothstep(0.32, 0.98, d);
    col *= (1.0 + centerLight * uFlash * 0.85);
    col *= (1.0 - edgeDark * min(0.88, uFlash * 0.68));
  }

  // Vignette
  if (uVignette > 0.01) {
    vec2 p = (uv - 0.5) * 2.0;
    float d = length(p * vec2(0.95, 1.0));
    float soft = max(0.18, uVignetteSoft);
    float vig = 1.0 - smoothstep(1.15 - soft, 1.55, d) * uVignette;
    col *= clamp(vig, 0.0, 1.0);
  }

  // Procedural amber edge light leak
  if (uLightLeak > 0.01) {
    float leakL = exp(-pow(uv.x * 2.8, 2.0)) * (0.55 + 0.45 * sin(uv.y * 3.1 + 0.4));
    float leakR = exp(-pow((1.0 - uv.x) * 3.6, 2.0)) * smoothstep(0.2, 0.95, uv.y);
    vec3 leakCol = vec3(1.0, 0.36, 0.08) * leakL + vec3(1.0, 0.62, 0.18) * leakR * 0.65;
    col = 1.0 - (1.0 - clamp(col, 0.0, 1.0)) * (1.0 - clamp(leakCol * uLightLeak * 0.68, 0.0, 0.95));
  }

  return clamp(col, 0.0, 1.0);
}

vec3 computeFiltered(vec2 uv) {
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  vec2 sampleUv = uv;
  vec3 col = vec3(0.0);

  // UV-distorting special modes first
  if (uSpecial == 16) {
    // 0.5x Fisheye barrel distortion
    vec2 p = uv * 2.0 - 1.0;
    float aspect = uResolution.x / max(1.0, uResolution.y);
    p.x *= aspect;
    float r = length(p);
    float k = 0.48 + uSpecialParam * 0.42;
    float theta = atan(r, 1.0);
    float rDist = r > 0.0001 ? mix(r, tan(theta * (1.0 + k * 0.5)) * (1.0 - k * 0.32), 0.72) : 0.0;
    vec2 p2 = r > 0.0001 ? p * (rDist / r) : p;
    p2.x /= aspect;
    sampleUv = p2 * 0.5 + 0.5;
    if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) {
      return vec3(0.02);
    }
    col = applySharpenOrSoften(sampleUv, texel);
    // Subtle lens edge chromatic aberration
    float ca = r * 0.008;
    col.r = sampleSafe(sampleUv + normalize(p + 1e-4) * ca).r;
    col.b = sampleSafe(sampleUv - normalize(p + 1e-4) * ca).b;
  } else if (uSpecial == 15) {
    // Melted Film sinusoidal heat warp
    float amp = 0.018 + uSpecialParam * 0.026;
    float waveX = sin(uv.y * 14.0 + uTime * 1.4) * amp + sin(uv.y * 31.0 - uTime * 0.7) * amp * 0.35;
    float waveY = cos(uv.x * 11.0 - uTime * 1.1) * amp * 0.65;
    sampleUv = uv + vec2(waveX, waveY);
    col.r = sampleSafe(sampleUv + vec2(0.006, 0.002)).r;
    col.g = sampleSafe(sampleUv).g;
    col.b = sampleSafe(sampleUv - vec2(0.006, 0.002)).b;
    // Warm bleeding tint near edges
    float bleed = smoothstep(0.15, 0.85, abs(waveX) / max(amp, 0.001));
    col = mix(col, col * vec3(1.18, 0.88, 0.68), bleed * 0.4);
  } else if (uSpecial == 13) {
    // CRT Monitor barrel curvature + RGB subpixel mask + scanlines
    vec2 p = uv * 2.0 - 1.0;
    float r2 = dot(p, p);
    p *= 1.0 + 0.08 * r2 + 0.04 * r2 * r2;
    sampleUv = p * 0.5 + 0.5;
    if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) {
      return vec3(0.015);
    }
    col = sampleSafe(sampleUv);
    col.r = sampleSafe(sampleUv + vec2(texel.x * 1.5, 0.0)).r;
    col.b = sampleSafe(sampleUv - vec2(texel.x * 1.5, 0.0)).b;
    // RGB phosphor triad
    float px = mod(floor(gl_FragCoord.x), 3.0);
    vec3 mask = vec3(px == 0.0 ? 1.18 : 0.78, px == 1.0 ? 1.18 : 0.78, px == 2.0 ? 1.18 : 0.78);
    // Horizontal scanlines
    float scan = 0.82 + 0.18 * sin(gl_FragCoord.y * 3.14159);
    col *= mask * scan * 1.08;
    float edgeMask = smoothstep(1.02, 0.86, max(abs(p.x), abs(p.y)));
    col *= edgeMask;
  } else if (uSpecial == 17) {
    // RGB Glitch horizontal scan-slices + chromatic separation
    float sliceY = floor(uv.y * 28.0);
    float rnd = hash12(vec2(sliceY, floor(uTime * 3.0) + 1.0));
    float shift = (rnd > 0.76 ? (rnd - 0.88) * 0.16 : 0.0);
    float fineY = floor(uv.y * 92.0);
    float rnd2 = hash12(vec2(fineY, 7.3));
    shift += (rnd2 > 0.90 ? (rnd2 - 0.95) * 0.22 : 0.0);
    vec2 gUv = vec2(fract(uv.x + shift), uv.y);
    float ca = 0.014 + abs(shift) * 0.35;
    col.r = sampleSafe(gUv + vec2(ca, 0.0)).r;
    col.g = sampleSafe(gUv).g;
    col.b = sampleSafe(gUv - vec2(ca, 0.0)).b;
    // Subtle digital block tint
    if (rnd > 0.89) {
      col = mix(col, col.gbr, 0.45);
    }
  } else if (uSpecial == 14) {
    // Shutter Drag: directional motion blur smeared behind crisp flash-exposed core
    vec3 sharpCore = sampleSafe(uv);
    vec3 smear = vec3(0.0);
    float totalW = 0.0;
    vec2 dir = normalize(vec2(0.92, -0.32)) * texel * 5.2;
    for (int i = -6; i <= 6; i++) {
      float w = exp(-abs(float(i)) * 0.22);
      smear += sampleSafe(uv + dir * float(i)) * w;
      totalW += w;
    }
    smear /= totalW;
    // Bright ghost trail + crisp subject center
    float coreDist = length((uv - 0.5) * vec2(1.15, 1.0));
    float coreMask = smoothstep(0.68, 0.18, coreDist);
    col = max(smear * 0.96, sharpCore * (0.65 + 0.55 * coreMask));
    col = mix(smear, col, 0.68);
  } else if (uSpecial == 18) {
    // Prism Refraction: kaleidoscopic multi-offset edge refraction + rainbow leak
    vec2 p = uv - 0.5;
    float r = length(p);
    float angle = atan(p.y, p.x);
    vec3 base = sampleSafe(uv);
    vec2 o1 = vec2(cos(angle + 0.25), sin(angle + 0.25)) * r * 0.16;
    vec2 o2 = vec2(cos(angle - 0.35), sin(angle - 0.35)) * r * 0.22;
    vec3 p1 = sampleSafe(uv + o1);
    vec3 p2 = sampleSafe(uv + o2);
    float prismMask = smoothstep(0.18, 0.68, r);
    vec3 ghost = vec3(p1.r, base.g, p2.b);
    vec3 rainbow = 0.5 + 0.5 * cos(vec3(0.0, 2.094, 4.188) + angle * 2.0 + r * 6.0);
    col = mix(base, ghost, prismMask * 0.72);
    col += rainbow * prismMask * 0.16 * (0.4 + 0.6 * luma(base));
  } else if (uSpecial == 1) {
    // Pencil Sketch: Sobel edge detection + cross-hatch over warm paper
    float edge = sobelEdge(uv, texel * 1.15);
    float lum = luma(sampleSafe(uv));
    float hatch1 = smoothstep(0.42, 0.48, sin((gl_FragCoord.x + gl_FragCoord.y) * 0.85));
    float hatch2 = smoothstep(0.42, 0.48, sin((gl_FragCoord.x - gl_FragCoord.y) * 0.85));
    float shading = 1.0;
    if (lum < 0.72) shading -= (0.72 - lum) * 0.55 * hatch1;
    if (lum < 0.42) shading -= (0.42 - lum) * 0.72 * hatch2;
    float ink = clamp(edge * 2.6, 0.0, 1.0);
    float paper = 0.93 + 0.07 * valueNoise(gl_FragCoord.xy * 0.45);
    vec3 paperCol = vec3(0.955, 0.938, 0.895) * paper;
    float graph = clamp(shading - ink * 0.88, 0.08, 1.0);
    col = paperCol * graph;
  } else if (uSpecial == 2) {
    // Watercolor Wash: soft smoothing + pigment edge darkening + cold-press paper
    vec3 sum = vec3(0.0);
    float wSum = 0.0;
    vec3 center = sampleSafe(uv);
    for (int j = -2; j <= 2; j++) {
      for (int i = -2; i <= 2; i++) {
        vec3 s = sampleSafe(uv + vec2(float(i), float(j)) * texel * 2.2);
        float diff = length(s - center);
        float w = exp(-diff * 6.5) * exp(-float(i * i + j * j) * 0.25);
        sum += s * w;
        wSum += w;
      }
    }
    col = sum / max(wSum, 1e-4);
    float edge = sobelEdge(uv, texel * 1.4);
    // Soft pigment pooling at edges
    col *= (1.0 - clamp(edge * 0.9, 0.0, 0.42));
    // Boost pastel vibrancy slightly
    col = mix(vec3(luma(col)), col, 1.28);
    float paper = 0.94 + 0.06 * valueNoise(gl_FragCoord.xy * 0.28);
    col = mix(col, col * vec3(1.0, 0.985, 0.95) * paper, 0.65);
  } else if (uSpecial == 3) {
    // Oil Painting: Kuwahara filter + subtle canvas weave
    col = kuwahara(uv, texel * 1.25, 3);
    float weaveX = sin(gl_FragCoord.x * 1.5);
    float weaveY = sin(gl_FragCoord.y * 1.5);
    float canvas = 0.96 + 0.04 * (weaveX * weaveY);
    col *= canvas;
    col = mix(vec3(luma(col)), col, 1.22);
  } else if (uSpecial == 4) {
    // Anime Cel-Shade: smooth tonal quantization + crisp dark Sobel ink outline
    vec3 smoothC = (
      sampleSafe(uv) * 2.0 +
      sampleSafe(uv + vec2(texel.x, 0.0)) +
      sampleSafe(uv - vec2(texel.x, 0.0)) +
      sampleSafe(uv + vec2(0.0, texel.y)) +
      sampleSafe(uv - vec2(0.0, texel.y))
    ) / 6.0;
    float levels = 6.5;
    vec3 quant = floor(smoothC * levels + 0.5) / levels;
    float edge = sobelEdge(uv, texel * 1.1);
    float outline = smoothstep(0.16, 0.34, edge);
    col = mix(quant, vec3(0.06, 0.05, 0.08), outline * 0.92);
    col = mix(vec3(luma(col)), col, 1.32);
  } else if (uSpecial == 5) {
    // Manga Ink: crisp B&W ink outlines + diagonal halftone screentone in midtones
    float edge = sobelEdge(uv, texel * 1.15);
    float lum = luma(sampleSafe(uv));
    float angle = 0.785398; // 45 deg
    vec2 rot = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * gl_FragCoord.xy;
    float dotPattern = sin(rot.x * 1.05) * sin(rot.y * 1.05);
    float tone = 1.0;
    if (lum < 0.24) {
      tone = 0.05;
    } else if (lum < 0.62) {
      float thresh = (lum - 0.24) / 0.38;
      tone = (dotPattern * 0.5 + 0.5) < (1.0 - thresh * 0.85) ? 0.12 : 0.96;
    } else {
      tone = 0.97;
    }
    float ink = smoothstep(0.15, 0.30, edge);
    float v = mix(tone, 0.03, ink);
    col = vec3(v) * vec3(0.99, 0.985, 0.965);
  } else if (uSpecial == 6) {
    // 16-Bit Pixel Art: nearest-neighbor mosaic + vibrant retro palette
    float pixelSize = max(4.0, floor(min(uResolution.x, uResolution.y) / 96.0));
    vec2 gridUv = (floor(gl_FragCoord.xy / pixelSize) * pixelSize + pixelSize * 0.5) / uResolution;
    vec3 c = sampleSafe(gridUv);
    c = (c - 0.5) * 1.2 + 0.5;
    c = mix(vec3(luma(c)), c, 1.25);
    col = retroPalette(clamp(c, 0.0, 1.0));
  } else if (uSpecial == 7) {
    // Risograph Duotone: Cobalt Blue (#1A35B8) & Fluorescent Pink (#FF3B7F) with 2px offset
    vec2 off = vec2(2.5, 1.5) * texel * (uResolution.x / 800.0);
    float lumBlue = luma(sampleSafe(uv - off));
    float lumPink = luma(sampleSafe(uv + off));
    float grain = (hash12(floor(gl_FragCoord.xy)) - 0.5) * 0.18;
    float blueInk = smoothstep(0.75, 0.18, lumBlue + grain);
    float pinkInk = smoothstep(0.28, 0.88, lumPink + grain);
    vec3 paper = vec3(0.96, 0.945, 0.91);
    vec3 cobalt = vec3(0.102, 0.208, 0.722); // #1A35B8
    vec3 fluoro = vec3(1.000, 0.231, 0.498); // #FF3B7F
    col = paper;
    col = mix(col, col * mix(vec3(1.0), cobalt, 0.92), blueInk);
    col = mix(col, col * mix(vec3(1.0), fluoro, 0.88), pinkInk * 0.82);
  } else if (uSpecial == 8) {
    // Pop-Art Halftone: saturated quantized colors + angled CMYK comic dots
    vec3 c = sampleSafe(uv);
    c = mix(vec3(luma(c)), c, 1.55);
    c = floor(clamp(c, 0.0, 1.0) * 5.0 + 0.35) / 5.0;
    float scale = 0.72;
    vec2 pC = mat2(0.966, -0.259, 0.259, 0.966) * (gl_FragCoord.xy * scale);
    vec2 pM = mat2(0.259, -0.966, 0.966, 0.259) * (gl_FragCoord.xy * scale);
    vec2 pK = mat2(0.707, -0.707, 0.707, 0.707) * (gl_FragCoord.xy * scale);
    float dC = step(length(fract(pC * 0.15) - 0.5), (1.0 - c.r) * 0.45);
    float dM = step(length(fract(pM * 0.15) - 0.5), (1.0 - c.g) * 0.42);
    float dK = step(length(fract(pK * 0.15) - 0.5), (1.0 - luma(c)) * 0.36);
    vec3 dots = vec3(1.0 - dC * 0.24, 1.0 - dM * 0.22, 1.0 - dK * 0.18);
    col = clamp(c * dots * 1.12, 0.0, 1.0);
  } else if (uSpecial == 9) {
    // Thermal Heat-Map false-color infrared
    float lum = clamp(luma(sampleSafe(uv)), 0.0, 1.0);
    lum = smoothstep(0.06, 0.94, lum);
    col = thermalRamp(lum);
  } else if (uSpecial == 10) {
    // Aerochrome IR: greens/foliage -> vivid crimson-magenta, skies -> deep cyan
    vec3 c = sampleSafe(uv);
    float greenExcess = clamp(c.g - max(c.r, c.b) * 0.72, 0.0, 1.0);
    float blueExcess = clamp(c.b - max(c.r, c.g) * 0.78, 0.0, 1.0);
    vec3 ir = vec3(
      c.r * 0.85 + c.g * 0.88 - c.b * 0.22,
      c.g * 0.26 + c.b * 0.28,
      c.b * 0.95 + c.g * 0.32
    );
    ir = mix(ir, vec3(0.96, 0.08, 0.28) * (0.55 + c.g * 0.85), clamp(greenExcess * 3.0, 0.0, 1.0));
    ir = mix(ir, vec3(0.05, 0.52, 0.68) * (0.5 + c.b * 0.7), clamp(blueExcess * 1.6, 0.0, 1.0));
    col = clamp(ir, 0.0, 1.0);
  } else if (uSpecial == 11) {
    // Xerox Punk Zine: extreme high-contrast B&W threshold + photocopy toner noise
    float lum = luma(sampleSafe(uv));
    float noise = (valueNoise(gl_FragCoord.xy * 0.35) - 0.5) * 0.32;
    float fine = (hash12(floor(gl_FragCoord.xy)) - 0.5) * 0.22;
    float edge = sobelEdge(uv, texel * 1.2) * 0.35;
    float v = smoothstep(0.41, 0.52, lum + noise + fine - edge);
    col = mix(vec3(0.05, 0.05, 0.055), vec3(0.94, 0.935, 0.915), v);
  } else if (uSpecial == 12) {
    // Game Boy: 4-shade olive green + crisp 4x4 ordered Bayer dithering
    float pixelSize = max(2.0, floor(min(uResolution.x, uResolution.y) / 180.0));
    vec2 gbCoord = floor(gl_FragCoord.xy / pixelSize);
    vec2 gridUv = (gbCoord * pixelSize + pixelSize * 0.5) / uResolution;
    float lum = luma(sampleSafe(gridUv));
    lum = clamp((lum - 0.5) * 1.22 + 0.5, 0.0, 1.0);
    float dither = (bayer4x4(gbCoord) - 0.5) * 0.28;
    col = gameboyPalette(clamp(lum + dither, 0.0, 0.999));
  } else if (uSpecial == 19) {
    // Liquid Chrome: metallic solarization curve + cool silver sheen
    vec3 c = sampleSafe(uv);
    float lum = luma(c);
    // Double-fold Sabattier/solarization curve
    float s = abs(sin(lum * 3.14159 * 1.45));
    float s2 = mix(s, 1.0 - abs(lum * 2.0 - 1.0), 0.45);
    vec3 metal = vec3(s2 * 0.94, s2 * 0.97, s2 * 1.04);
    float edge = sobelEdge(uv, texel * 1.3);
    metal += vec3(0.85, 0.92, 1.0) * clamp(edge * 1.2, 0.0, 0.55);
    col = mix(metal, mix(vec3(s2), c, 0.25), 0.18);
  } else if (uSpecial == 20) {
    // 2004 CCD Digicam: sharpening + slightly blown highlights + punchy cyan
    vec3 c = applySharpenOrSoften(uv, texel * 1.25);
    vec3 sharp = c + (c - sampleSafe(uv + texel * 1.5)) * 0.32;
    sharp = clamp(sharp, 0.0, 1.0);
    // Slight digital highlight clipping
    sharp = mix(sharp, pow(sharp, vec3(0.92)), 0.45);
    sharp.g += 0.025;
    sharp.b += 0.04;
    col = sharp;
  } else if (uSpecial == 21) {
    // VHS Camcorder: soft horizontal blur, chroma bleed, tracking scanlines
    float jitter = (hash12(vec2(floor(uv.y * 120.0), floor(uTime * 12.0))) - 0.5) * 0.0022;
    vec2 vUv2 = vec2(uv.x + jitter, uv.y);
    vec3 hBlur = (
      sampleSafe(vUv2) * 0.4 +
      sampleSafe(vUv2 + vec2(texel.x * 2.2, 0.0)) * 0.22 +
      sampleSafe(vUv2 - vec2(texel.x * 2.2, 0.0)) * 0.22 +
      sampleSafe(vUv2 + vec2(texel.x * 4.5, 0.0)) * 0.08 +
      sampleSafe(vUv2 - vec2(texel.x * 4.5, 0.0)) * 0.08
    );
    // Chroma bleed rightwards
    float cr = sampleSafe(vUv2 + vec2(texel.x * 5.5, 0.0)).r;
    float cb = sampleSafe(vUv2 - vec2(texel.x * 5.5, 0.0)).b;
    col = vec3(mix(hBlur.r, cr, 0.55), hBlur.g, mix(hBlur.b, cb, 0.55));
    float scan = 0.88 + 0.12 * sin(gl_FragCoord.y * 1.85);
    col *= scan;
  } else {
    // Standard color / grading pass with edge-only radial chromatic micro-aberration
    if (uChromatic > 0.01) {
      vec2 delta = uv - 0.5;
      float edgeMask = smoothstep(0.32, 1.0, length(delta * 2.0));
      vec2 ca = delta * uChromatic * 0.014 * edgeMask;
      col.r = applySharpenOrSoften(uv + ca, texel).r;
      col.g = applySharpenOrSoften(uv, texel).g;
      col.b = applySharpenOrSoften(uv - ca, texel).b;
    } else {
      col = applySharpenOrSoften(uv, texel);
    }
  }

  // Apply unified grading, flash, vignette, light leak
  col = applyColorGrade(col, uv);

  // Subtle paper/canvas grain overlay
  if (uPaperGrain > 0.01) {
    float p = (valueNoise(gl_FragCoord.xy * 0.38) - 0.5) * 0.16;
    float pf = (hash12(floor(gl_FragCoord.xy * 0.8)) - 0.5) * 0.08;
    col = clamp(col + (p + pf) * uPaperGrain, 0.0, 1.0);
  }

  // Procedural dust & scratches (Raw Negative / Vintage)
  if (uDust > 0.01) {
    vec2 cell = floor(gl_FragCoord.xy / 6.0);
    float dRnd = hash12(cell + vec2(17.3, 41.9));
    if (dRnd > 0.9965) {
      col = mix(col, vec3(0.95), uDust * 0.75);
    }
    float scratchX = hash12(vec2(floor(uv.x * 260.0), 3.1));
    if (scratchX > 0.994 && sin(uv.y * 18.0 + scratchX * 40.0) > 0.2) {
      col = mix(col, vec3(0.88), uDust * 0.28);
    }
  }

  // Procedural diagonal rain streaks + atmospheric haze
  if (uRain > 0.01) {
    vec2 rUv = uv * vec2(uResolution.x / max(1.0, uResolution.y), 1.0);
    // Rotate slightly for natural diagonal rain fall
    float ca = 0.974;
    float sa = 0.225;
    vec2 rot = vec2(rUv.x * ca - rUv.y * sa, rUv.x * sa + rUv.y * ca);
    // Layer 1: fine distant streaks
    vec2 g1 = rot * vec2(110.0, 9.0) + vec2(0.0, uTime * 3.8);
    vec2 id1 = floor(g1);
    vec2 f1 = fract(g1);
    float n1 = hash12(id1);
    float s1 = step(0.91, n1) * smoothstep(0.18, 0.0, abs(f1.x - 0.5)) * smoothstep(0.0, 0.4, f1.y) * smoothstep(1.0, 0.35, f1.y);
    // Layer 2: slightly thicker foreground streaks
    vec2 g2 = rot * vec2(58.0, 5.2) + vec2(0.37, uTime * 5.4);
    vec2 id2 = floor(g2);
    vec2 f2 = fract(g2);
    float n2 = hash12(id2 + vec2(19.1, 7.3));
    float s2 = step(0.94, n2) * smoothstep(0.12, 0.0, abs(f2.x - 0.5)) * smoothstep(0.0, 0.35, f2.y) * smoothstep(1.0, 0.25, f2.y);
    float streaks = clamp(s1 * 0.42 + s2 * 0.62, 0.0, 1.0);
    // Soft overcast mist/haze
    vec3 hazeCol = vec3(0.62, 0.68, 0.74);
    col = mix(col, hazeCol, uRain * 0.14);
    col = mix(col, vec3(0.88, 0.93, 0.98), streaks * uRain * 0.62);
  }

  return clamp(col, 0.0, 1.0);
}

void main() {
  vec2 zUv = (vUv - 0.5) / max(1.0, uZoom) + 0.5;
  float evMult = exp2(clamp(uManualExposure, -2.0, 2.0));

  if (uPassthrough == 1) {
    vec3 rawPass = texture(uSource, clamp(zUv, vec2(0.001), vec2(0.999))).rgb;
    if (abs(uManualExposure) > 0.001) {
      rawPass = pow(clamp(pow(max(vec3(0.0), rawPass), vec3(2.2)) * evMult, 0.0, 1.0), vec3(1.0 / 2.2));
    }
    fragColor = vec4(rawPass, 1.0);
    return;
  }

  if (uStage == 0) {
    // Stage 0: filtered base converted to Linear RGB for RGBA16F Bright-Pass
    vec3 filtered = computeFiltered(zUv);
    fragColor = vec4(pow(max(vec3(0.0), filtered), vec3(2.2)) * evMult, 1.0);
    return;
  }

  // Stage 1: Single sRGB -> Linear -> Optical Bloom & Dehancer Halation -> White-Anchored AgX -> sRGB
  vec3 rawOriginal = sampleSafe(zUv);
  if (abs(uManualExposure) > 0.001) {
    rawOriginal = pow(clamp(pow(max(vec3(0.0), rawOriginal), vec3(2.2)) * evMult, 0.0, 1.0), vec3(1.0 / 2.2));
  }
  vec3 filteredSrgb = computeFiltered(zUv);
  vec3 linCol = pow(max(vec3(0.0), filteredSrgb), vec3(2.2)) * evMult;
  float baseLuma = luma(filteredSrgb);

  // 1) Pro-Mist / CineBloom with Save Lights highlight compression
  float totalBloom = clamp(uBloomAmount + uGlowBoost * 0.95, 0.0, 2.2);
  if (totalBloom > 0.01) {
    vec3 bloomLin = max(vec3(0.0), texture(uBloom, vUv).rgb);
    bloomLin = bloomLin / (1.0 + bloomLin * max(0.0, uSaveLights));
    linCol += bloomLin * totalBloom * 0.52;
  }

  // 2) Dehancer-Grade Wavelength-Dependent Halation:
  //    Source Limiter + Background Gain + Hue + Blue Comp (preserves crisp white core!)
  if (uHalation > 0.01) {
    vec4 halSample = texture(uHalationTex, vUv);
    float rawHalLuma = luma(max(vec3(0.0), halSample.rgb));
    float sourceLimited = smoothstep(uHalationThreshold * 0.55, max(0.05, uHalationThreshold), rawHalLuma + halSample.a * 0.25);
    float bgGain = mix(1.0, smoothstep(0.85, 0.15, baseLuma), 1.0 - clamp(uBackgroundGain, 0.0, 1.0));
    float blueCorePreserve = 1.0 - clamp(uBlueComp, 0.0, 1.0) * smoothstep(0.75, 0.96, baseLuma);
    vec3 halTint = mix(vec3(1.0, 0.12, 0.04), vec3(1.0, 0.42, 0.08), clamp(uHalationHue, 0.0, 1.0));
    float halStrength = sourceLimited * bgGain * blueCorePreserve * uHalation * 1.15;
    linCol += halTint * rawHalLuma * halStrength;
  }

  // White-anchored AgX highlight roll-off (applied ONCE in linear space) -> encode back to sRGB
  vec3 mappedLin = agxFilmic(linCol);
  vec3 gradedSrgb = pow(max(vec3(0.0), mappedLin), vec3(1.0 / 2.2));

  // Seamless Intensity blend between raw original and graded output
  vec3 finalCol = mix(rawOriginal, gradedSrgb, clamp(uIntensity, 0.0, 1.0));

  // 3-Octave Silver Halide Film Grain (fine + medium + coarse) weighted by 4*luma*(1-luma)
  float gAmt = clamp(uGrainAmount + uGrainBoost * 0.42, 0.0, 0.85);
  if (gAmt > 0.005) {
    float gScale = max(0.8, uGrainSize);
    vec2 tShift = vec2(fract(uTime * 17.3) * 113.0, fract(uTime * 29.1) * 79.0);
    vec3 oct1 = hash32(floor(gl_FragCoord.xy / gScale) + tShift) - 0.5;
    vec3 oct2 = hash32(floor(gl_FragCoord.xy / (gScale * 2.1)) + tShift * 1.3) - 0.5;
    vec3 oct3 = hash32(floor(gl_FragCoord.xy / (gScale * 4.3)) + tShift * 0.7) - 0.5;
    vec3 multiOctave = oct1 * 0.58 + oct2 * 0.28 + oct3 * 0.14;

    float mono = multiOctave.x;
    vec3 grainVec = mix(vec3(mono), multiOctave, clamp(uGrainColor, 0.0, 1.0));
    float lum = clamp(luma(finalCol), 0.0, 1.0);
    float midtoneWeight = clamp(4.0 * lum * (1.0 - lum), 0.08, 1.0);
    finalCol = clamp(finalCol + grainVec * gAmt * 0.38 * midtoneWeight, 0.0, 1.0);
  }

  fragColor = vec4(finalCol, 1.0);
}
`;
