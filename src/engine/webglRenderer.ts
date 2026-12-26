import { FULLSCREEN_VERT } from './shaders/common';
import { BRIGHT_PASS_FRAG } from './shaders/brightPass';
import { KAWASE_DOWN_FRAG, KAWASE_UP_FRAG, LUMA_DOWNSAMPLE_FRAG } from './shaders/kawase';
import { MAIN_PASS_FRAG } from './shaders/mainPass';
import { BoothLutEngine } from '../gl/lutEngine';
import type { FilterParams, UserControls } from '../filters/types';

interface RenderTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to create program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${info}`);
  }
  return prog;
}

function createTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  useHalfFloat = false
): RenderTarget {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (useHalfFloat) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, width, height };
}

function deleteTarget(gl: WebGL2RenderingContext, t: RenderTarget | null): void {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
}

const LUMA_SIZE = 16;

export class BoothWebGLRenderer {
  public readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private vao: WebGLVertexArrayObject;
  private useHalfFloat: boolean;

  private mainProg: WebGLProgram;
  private brightProg: WebGLProgram;
  private kawaseDownProg: WebGLProgram;
  private kawaseUpProg: WebGLProgram;
  private lumaProg: WebGLProgram;

  private sourceTex: WebGLTexture;
  private lutEngine: BoothLutEngine;
  private lumaTarget: RenderTarget;
  private lumaBuffer = new Uint8Array(LUMA_SIZE * LUMA_SIZE * 4);
  private smoothedLuma = 0.45;
  private highlightRatio = 0.08;
  private frameCounter = 0;
  private hasLumaInit = false;

  private baseTarget: RenderTarget | null = null;
  private kawaseLevels: Array<RenderTarget | null> = [null, null, null, null];

  private mainLocs: Record<string, WebGLUniformLocation | null> = {};
  private brightLocs: Record<string, WebGLUniformLocation | null> = {};
  private downLocs: Record<string, WebGLUniformLocation | null> = {};
  private upLocs: Record<string, WebGLUniformLocation | null> = {};
  private lumaLocs: Record<string, WebGLUniformLocation | null> = {};

  constructor(canvas?: HTMLCanvasElement) {
    this.canvas = canvas ?? document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is not supported in this browser.');
    }
    this.gl = gl;
    this.vao = gl.createVertexArray()!;

    // Enable Linear RGBA16F FBOs when supported (with automatic RGBA8 fallback on older mobile GPUs)
    const floatExt = gl.getExtension('EXT_color_buffer_float');
    const halfFloatExt = gl.getExtension('EXT_color_buffer_half_float');
    this.useHalfFloat = Boolean(floatExt || halfFloatExt);
    this.lutEngine = new BoothLutEngine(gl);

    this.mainProg = createProgram(gl, FULLSCREEN_VERT, MAIN_PASS_FRAG);
    this.brightProg = createProgram(gl, FULLSCREEN_VERT, BRIGHT_PASS_FRAG);
    this.kawaseDownProg = createProgram(gl, FULLSCREEN_VERT, KAWASE_DOWN_FRAG);
    this.kawaseUpProg = createProgram(gl, FULLSCREEN_VERT, KAWASE_UP_FRAG);
    this.lumaProg = createProgram(gl, FULLSCREEN_VERT, LUMA_DOWNSAMPLE_FRAG);

    this.sourceTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.lumaTarget = createTarget(gl, LUMA_SIZE, LUMA_SIZE, false);

    const mainUniforms = [
      'uSource', 'uBloom', 'uHalationTex', 'uLut3D', 'uResolution', 'uTime',
      'uSceneLuma', 'uHighlightRatio', 'uPassthrough', 'uLutStrength',
      'uIntensity', 'uGrainBoost', 'uGlowBoost',
      'uExposure', 'uContrast', 'uSaturation', 'uTemperature', 'uTint',
      'uFade', 'uHighlights', 'uShadows', 'uBlackPoint', 'uGrayscale', 'uHueShift',
      'uShadowTint', 'uShadowTintStrength', 'uHighlightTint', 'uHighlightTintStrength',
      'uFlash', 'uVignette', 'uVignetteSoft', 'uLightLeak', 'uChromatic',
      'uSharpen', 'uSoftness', 'uDust', 'uRain', 'uPaperGrain',
      'uBloomAmount', 'uSaveLights', 'uHalation', 'uHalationThreshold',
      'uHalationHue', 'uBackgroundGain', 'uBlueComp', 'uBloomTint',
      'uSkinProtect', 'uSkinSmooth',
      'uGrainAmount', 'uGrainSize', 'uGrainColor',
      'uSpecial', 'uSpecialParam', 'uSpecialParam2', 'uStage',
      'uManualExposure', 'uZoom',
    ];
    for (const u of mainUniforms) {
      this.mainLocs[u] = gl.getUniformLocation(this.mainProg, u);
    }
    for (const u of ['uTex', 'uTexelSize', 'uThreshold', 'uKnee', 'uBloomTint']) {
      this.brightLocs[u] = gl.getUniformLocation(this.brightProg, u);
    }
    for (const u of ['uTex', 'uHalfPixel', 'uOffset']) {
      this.downLocs[u] = gl.getUniformLocation(this.kawaseDownProg, u);
      this.upLocs[u] = gl.getUniformLocation(this.kawaseUpProg, u);
    }
    this.lumaLocs.uTex = gl.getUniformLocation(this.lumaProg, 'uTex');
  }

  private ensureTargets(width: number, height: number): void {
    const gl = this.gl;
    if (!this.baseTarget || this.baseTarget.width !== width || this.baseTarget.height !== height) {
      deleteTarget(gl, this.baseTarget);
      this.baseTarget = createTarget(gl, width, height, this.useHalfFloat);
    }

    // 4-level Dual-Kawase pyramid: 1/2, 1/4, 1/8, 1/16
    for (let i = 0; i < 4; i++) {
      const div = 1 << (i + 1);
      const lw = Math.max(2, Math.floor(width / div));
      const lh = Math.max(2, Math.floor(height / div));
      const existing = this.kawaseLevels[i];
      if (!existing || existing.width !== lw || existing.height !== lh) {
        deleteTarget(gl, existing);
        this.kawaseLevels[i] = createTarget(gl, lw, lh, this.useHalfFloat);
      }
    }
  }

  public uploadSource(source: TexImageSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  private estimateSceneLuminance(isLiveStream: boolean): void {
    this.frameCounter += 1;
    // Update every 4 frames in live video, or immediately on still images
    if (isLiveStream && this.hasLumaInit && this.frameCounter % 4 !== 0) {
      return;
    }

    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lumaTarget.fbo);
    gl.viewport(0, 0, LUMA_SIZE, LUMA_SIZE);
    gl.useProgram(this.lumaProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
    gl.uniform1i(this.lumaLocs.uTex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.readPixels(0, 0, LUMA_SIZE, LUMA_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, this.lumaBuffer);

    let sum = 0;
    let hiCount = 0;
    const totalPixels = LUMA_SIZE * LUMA_SIZE;
    for (let i = 0; i < totalPixels; i++) {
      const y = this.lumaBuffer[i * 4] / 255;
      sum += y;
      if (y > 0.78) hiCount += 1;
    }

    const currLuma = sum / totalPixels;
    const currHi = hiCount / totalPixels;

    // Guard against unpopulated/blank readback (0.0) so dim scenes never crush
    const safeCurrLuma = currLuma <= 0.002 ? 0.45 : Math.max(0.15, Math.min(0.85, currLuma));

    if (!this.hasLumaInit || !isLiveStream) {
      this.smoothedLuma = safeCurrLuma;
      this.highlightRatio = currHi;
      this.hasLumaInit = true;
    } else {
      // Smooth exponential adaptation (0.08) prevents flickering like a real camera iris
      this.smoothedLuma = this.smoothedLuma * 0.92 + safeCurrLuma * 0.08;
      this.highlightRatio = this.highlightRatio * 0.92 + currHi * 0.08;
    }
  }

  private bindMainUniforms(
    params: FilterParams,
    controls: UserControls,
    width: number,
    height: number,
    time: number,
    stage: number,
    passthrough: boolean,
    manualExposure = 0,
    zoom = 1
  ): void {
    const gl = this.gl;
    const L = this.mainLocs;
    gl.useProgram(this.mainProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
    gl.uniform1i(L.uSource, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.kawaseLevels[0]?.tex ?? this.sourceTex);
    gl.uniform1i(L.uBloom, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.kawaseLevels[1]?.tex ?? this.sourceTex);
    gl.uniform1i(L.uHalationTex, 2);

    const lutTex = this.lutEngine.getPresetTexture(params.lutId ?? 'neutral');
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    gl.uniform1i(L.uLut3D, 3);
    gl.uniform1f(L.uLutStrength, params.lutId ? (params.lutStrength ?? 0.85) : 0);

    gl.uniform2f(L.uResolution, width, height);
    gl.uniform1f(L.uTime, time);
    gl.uniform1f(L.uSceneLuma, this.smoothedLuma);
    gl.uniform1f(L.uHighlightRatio, this.highlightRatio);
    gl.uniform1i(L.uPassthrough, passthrough ? 1 : 0);

    gl.uniform1f(L.uIntensity, controls.intensity / 100);
    gl.uniform1f(L.uGrainBoost, controls.grain / 100);
    gl.uniform1f(L.uGlowBoost, controls.glow / 100);

    gl.uniform1f(L.uExposure, params.exposure ?? 0);
    gl.uniform1f(L.uContrast, params.contrast ?? 1);
    gl.uniform1f(L.uSaturation, params.saturation ?? 1);
    gl.uniform1f(L.uTemperature, params.temperature ?? 0);
    gl.uniform1f(L.uTint, params.tint ?? 0);
    gl.uniform1f(L.uFade, params.fade ?? 0);
    gl.uniform1f(L.uHighlights, params.highlights ?? 0);
    gl.uniform1f(L.uShadows, params.shadows ?? 0);
    gl.uniform1f(L.uBlackPoint, params.blackPoint ?? 0);
    gl.uniform1f(L.uGrayscale, params.grayscale ?? 0);
    gl.uniform1f(L.uHueShift, params.hueShift ?? 0);

    const st = params.shadowTint ?? [0.5, 0.5, 0.5];
    const ht = params.highlightTint ?? [0.5, 0.5, 0.5];
    const bt = params.bloomTint ?? [1.0, 0.96, 0.9];
    gl.uniform3f(L.uShadowTint, st[0], st[1], st[2]);
    gl.uniform1f(L.uShadowTintStrength, params.shadowTintStrength ?? 0);
    gl.uniform3f(L.uHighlightTint, ht[0], ht[1], ht[2]);
    gl.uniform1f(L.uHighlightTintStrength, params.highlightTintStrength ?? 0);

    gl.uniform1f(L.uFlash, params.flash ?? 0);
    gl.uniform1f(L.uVignette, params.vignette ?? 0);
    gl.uniform1f(L.uVignetteSoft, params.vignetteSoft ?? 0.55);
    gl.uniform1f(L.uLightLeak, params.lightLeak ?? 0);
    gl.uniform1f(L.uChromatic, params.chromatic ?? 0);
    gl.uniform1f(L.uSharpen, params.sharpen ?? 0);
    gl.uniform1f(L.uSoftness, params.softness ?? 0);
    gl.uniform1f(L.uDust, params.dust ?? 0);
    gl.uniform1f(L.uRain, params.rain ?? 0);
    gl.uniform1f(L.uPaperGrain, params.paperGrain ?? 0);

    gl.uniform1f(L.uBloomAmount, params.bloomAmount ?? 0);
    gl.uniform1f(L.uSaveLights, params.saveLights ?? 0.65);
    gl.uniform1f(L.uHalation, params.halation ?? 0);
    gl.uniform1f(L.uHalationThreshold, params.halationThreshold ?? 0.62);
    gl.uniform1f(L.uHalationHue, params.halationHue ?? 0.35);
    gl.uniform1f(L.uBackgroundGain, params.backgroundGain ?? 0.35);
    gl.uniform1f(L.uBlueComp, params.blueComp ?? 0.72);
    gl.uniform3f(L.uBloomTint, bt[0], bt[1], bt[2]);
    gl.uniform1f(L.uSkinProtect, params.skinProtect ?? 0.65);
    gl.uniform1f(L.uSkinSmooth, params.skinSmooth ?? 0);

    gl.uniform1f(L.uGrainAmount, params.grainAmount ?? 0);
    gl.uniform1f(L.uGrainSize, params.grainSize ?? 1.2);
    gl.uniform1f(L.uGrainColor, params.grainColor ?? 0.2);

    gl.uniform1i(L.uSpecial, params.special ?? 0);
    gl.uniform1f(L.uSpecialParam, params.specialParam ?? 0.5);
    gl.uniform1f(L.uSpecialParam2, params.specialParam2 ?? 0.5);
    gl.uniform1i(L.uStage, stage);
    gl.uniform1f(L.uManualExposure, manualExposure);
    gl.uniform1f(L.uZoom, Math.max(1, zoom));
  }

  public render(
    source: TexImageSource,
    width: number,
    height: number,
    params: FilterParams,
    controls: UserControls,
    time = 0,
    bypassFilter = false,
    manualExposure = 0,
    zoom = 1
  ): void {
    const gl = this.gl;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    this.uploadSource(source);
    gl.bindVertexArray(this.vao);

    // Zero-overhead passthrough fast path for NO FILTER (RAW) or Hold-to-Compare
    const isRawPassthrough =
      bypassFilter ||
      (controls.intensity <= 0.001 &&
        controls.grain <= 0.001 &&
        controls.glow <= 0.001);

    if (isRawPassthrough) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      this.bindMainUniforms(params, controls, w, h, time, 1, true, manualExposure, zoom);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return;
    }

    const isLiveStream = time > 0.5 || source instanceof HTMLVideoElement;
    this.estimateSceneLuminance(isLiveStream);
    this.ensureTargets(w, h);

    const needBloom =
      (params.bloomAmount ?? 0) > 0.01 ||
      (params.halation ?? 0) > 0.01 ||
      controls.glow > 1;

    if (needBloom) {
      // Pass 1: Filtered base image -> Linear RGBA16F baseTarget
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.baseTarget!.fbo);
      gl.viewport(0, 0, w, h);
      this.bindMainUniforms(params, controls, w, h, time, 0, false, manualExposure, zoom);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 2: Bright-Pass Light-Source Isolation -> kawase0 (1/2 res)
      const k0 = this.kawaseLevels[0]!;
      const bt = params.bloomTint ?? [1.0, 0.96, 0.9];
      gl.bindFramebuffer(gl.FRAMEBUFFER, k0.fbo);
      gl.viewport(0, 0, k0.width, k0.height);
      gl.useProgram(this.brightProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.baseTarget!.tex);
      gl.uniform1i(this.brightLocs.uTex, 0);
      gl.uniform2f(this.brightLocs.uTexelSize, 1 / w, 1 / h);
      gl.uniform1f(this.brightLocs.uThreshold, params.bloomThreshold ?? 0.72);
      gl.uniform1f(this.brightLocs.uKnee, params.bloomKnee ?? 0.34);
      gl.uniform3f(this.brightLocs.uBloomTint, bt[0], bt[1], bt[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 3a: Dual-Kawase Downsample (1/2 -> 1/4 -> 1/8 -> 1/16)
      const spread = (params.bloomRadius ?? 1.4) * (1 + controls.glow / 220);
      gl.useProgram(this.kawaseDownProg);
      for (let i = 0; i < 3; i++) {
        const src = this.kawaseLevels[i]!;
        const dst = this.kawaseLevels[i + 1]!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.width, dst.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(this.downLocs.uTex, 0);
        gl.uniform2f(this.downLocs.uHalfPixel, 0.5 / src.width, 0.5 / src.height);
        gl.uniform1f(this.downLocs.uOffset, 1.0 + i * 0.4 * spread);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // Pass 3b: Dual-Kawase Upsample (1/16 -> 1/8 -> 1/4 -> 1/2)
      gl.useProgram(this.kawaseUpProg);
      for (let i = 3; i > 0; i--) {
        const src = this.kawaseLevels[i]!;
        const dst = this.kawaseLevels[i - 1]!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.width, dst.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(this.upLocs.uTex, 0);
        gl.uniform2f(this.upLocs.uHalfPixel, 0.5 / dst.width, 0.5 / dst.height);
        gl.uniform1f(this.upLocs.uOffset, 1.0 + (3 - i) * 0.35 * spread);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    // Pass 4: Final Adaptive Grade, Skin Protection & Filmic Composite
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    this.bindMainUniforms(params, controls, w, h, time, 1, false, manualExposure, zoom);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  public registerCubeLut(id: string, cubeText: string): WebGLTexture {
    return this.lutEngine.registerCubeLut(id, cubeText);
  }

  public dispose(): void {
    const gl = this.gl;
    this.lutEngine.dispose();
    deleteTarget(gl, this.baseTarget);
    deleteTarget(gl, this.lumaTarget);
    for (let i = 0; i < this.kawaseLevels.length; i++) {
      deleteTarget(gl, this.kawaseLevels[i]);
      this.kawaseLevels[i] = null;
    }
    gl.deleteTexture(this.sourceTex);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.mainProg);
    gl.deleteProgram(this.brightProg);
    gl.deleteProgram(this.kawaseDownProg);
    gl.deleteProgram(this.kawaseUpProg);
    gl.deleteProgram(this.lumaProg);
  }
}
