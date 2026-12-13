import { FULLSCREEN_VERT } from './shaders/common';
import { BLOOM_EXTRACT_FRAG, GAUSS_BLUR_FRAG } from './shaders/bloomPass';
import { MAIN_PASS_FRAG } from './shaders/mainPass';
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

function createTarget(gl: WebGL2RenderingContext, width: number, height: number): RenderTarget {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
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

export class BoothWebGLRenderer {
  public readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private vao: WebGLVertexArrayObject;
  private mainProg: WebGLProgram;
  private bloomExtractProg: WebGLProgram;
  private blurProg: WebGLProgram;
  private sourceTex: WebGLTexture;
  private baseTarget: RenderTarget | null = null;
  private bloomA: RenderTarget | null = null;
  private bloomB: RenderTarget | null = null;
  private mainLocs: Record<string, WebGLUniformLocation | null> = {};
  private extractLocs: Record<string, WebGLUniformLocation | null> = {};
  private blurLocs: Record<string, WebGLUniformLocation | null> = {};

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

    this.mainProg = createProgram(gl, FULLSCREEN_VERT, MAIN_PASS_FRAG);
    this.bloomExtractProg = createProgram(gl, FULLSCREEN_VERT, BLOOM_EXTRACT_FRAG);
    this.blurProg = createProgram(gl, FULLSCREEN_VERT, GAUSS_BLUR_FRAG);

    this.sourceTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    const mainUniforms = [
      'uSource', 'uBloom', 'uResolution', 'uTime',
      'uIntensity', 'uGrainBoost', 'uGlowBoost',
      'uExposure', 'uContrast', 'uSaturation', 'uTemperature', 'uTint',
      'uFade', 'uHighlights', 'uShadows', 'uBlackPoint', 'uGrayscale', 'uHueShift',
      'uShadowTint', 'uShadowTintStrength', 'uHighlightTint', 'uHighlightTintStrength',
      'uFlash', 'uVignette', 'uVignetteSoft', 'uLightLeak', 'uChromatic',
      'uSharpen', 'uSoftness', 'uDust', 'uRain', 'uPaperGrain',
      'uBloomAmount', 'uHalation', 'uBloomTint',
      'uGrainAmount', 'uGrainSize', 'uGrainColor',
      'uSpecial', 'uSpecialParam', 'uSpecialParam2', 'uStage',
    ];
    for (const u of mainUniforms) {
      this.mainLocs[u] = gl.getUniformLocation(this.mainProg, u);
    }
    for (const u of ['uTex', 'uThreshold', 'uHalation', 'uBloomTint']) {
      this.extractLocs[u] = gl.getUniformLocation(this.bloomExtractProg, u);
    }
    for (const u of ['uTex', 'uDir', 'uRadius']) {
      this.blurLocs[u] = gl.getUniformLocation(this.blurProg, u);
    }
  }

  private ensureTargets(width: number, height: number): void {
    const gl = this.gl;
    const bw = Math.max(1, Math.floor(width / 4));
    const bh = Math.max(1, Math.floor(height / 4));

    if (!this.baseTarget || this.baseTarget.width !== width || this.baseTarget.height !== height) {
      deleteTarget(gl, this.baseTarget);
      this.baseTarget = createTarget(gl, width, height);
    }
    if (!this.bloomA || this.bloomA.width !== bw || this.bloomA.height !== bh) {
      deleteTarget(gl, this.bloomA);
      deleteTarget(gl, this.bloomB);
      this.bloomA = createTarget(gl, bw, bh);
      this.bloomB = createTarget(gl, bw, bh);
    }
  }

  public uploadSource(source: TexImageSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  private bindMainUniforms(
    params: FilterParams,
    controls: UserControls,
    width: number,
    height: number,
    time: number,
    stage: number
  ): void {
    const gl = this.gl;
    const L = this.mainLocs;
    gl.useProgram(this.mainProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
    gl.uniform1i(L.uSource, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA!.tex);
    gl.uniform1i(L.uBloom, 1);

    gl.uniform2f(L.uResolution, width, height);
    gl.uniform1f(L.uTime, time);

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
    gl.uniform1f(L.uHalation, params.halation ?? 0);
    gl.uniform3f(L.uBloomTint, bt[0], bt[1], bt[2]);

    gl.uniform1f(L.uGrainAmount, params.grainAmount ?? 0);
    gl.uniform1f(L.uGrainSize, params.grainSize ?? 1.2);
    gl.uniform1f(L.uGrainColor, params.grainColor ?? 0.2);

    gl.uniform1i(L.uSpecial, params.special ?? 0);
    gl.uniform1f(L.uSpecialParam, params.specialParam ?? 0.5);
    gl.uniform1f(L.uSpecialParam2, params.specialParam2 ?? 0.5);
    gl.uniform1i(L.uStage, stage);
  }

  public render(
    source: TexImageSource,
    width: number,
    height: number,
    params: FilterParams,
    controls: UserControls,
    time = 0,
    bypassFilter = false
  ): void {
    const gl = this.gl;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    this.uploadSource(source);
    this.ensureTargets(w, h);

    gl.bindVertexArray(this.vao);

    if (bypassFilter) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      this.bindMainUniforms(
        { contrast: 1, saturation: 1 },
        { intensity: 0, grain: 0, glow: 0 },
        w, h, time, 1
      );
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return;
    }

    const needBloom = (params.bloomAmount ?? 0) > 0.01 || controls.glow > 1;

    if (needBloom) {
      // Pass 1: Filtered base image -> baseTarget
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.baseTarget!.fbo);
      gl.viewport(0, 0, w, h);
      this.bindMainUniforms(params, controls, w, h, time, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 2: Extract bright pixels -> bloomA
      const bw = this.bloomA!.width;
      const bh = this.bloomA!.height;
      const bt = params.bloomTint ?? [1.0, 0.96, 0.9];
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA!.fbo);
      gl.viewport(0, 0, bw, bh);
      gl.useProgram(this.bloomExtractProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.baseTarget!.tex);
      gl.uniform1i(this.extractLocs.uTex, 0);
      gl.uniform1f(this.extractLocs.uThreshold, params.bloomThreshold ?? 0.58);
      gl.uniform1f(this.extractLocs.uHalation, params.halation ?? 0);
      gl.uniform3f(this.extractLocs.uBloomTint, bt[0], bt[1], bt[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 3: Separable Gaussian blur (2 iterations for creamy wide bloom)
      const radius = (params.bloomRadius ?? 1.4) * (1 + controls.glow / 180);
      gl.useProgram(this.blurProg);
      for (let i = 0; i < 2; i++) {
        // Horizontal -> bloomB
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB!.fbo);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.bloomA!.tex);
        gl.uniform1i(this.blurLocs.uTex, 0);
        gl.uniform2f(this.blurLocs.uDir, 1 / bw, 0);
        gl.uniform1f(this.blurLocs.uRadius, radius * (i === 0 ? 1.0 : 1.75));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        // Vertical -> bloomA
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA!.fbo);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.bloomB!.tex);
        gl.uniform1i(this.blurLocs.uTex, 0);
        gl.uniform2f(this.blurLocs.uDir, 0, 1 / bh);
        gl.uniform1f(this.blurLocs.uRadius, radius * (i === 0 ? 1.0 : 1.75));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    // Pass 4: Final composite to output canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    this.bindMainUniforms(params, controls, w, h, time, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  public dispose(): void {
    const gl = this.gl;
    deleteTarget(gl, this.baseTarget);
    deleteTarget(gl, this.bloomA);
    deleteTarget(gl, this.bloomB);
    gl.deleteTexture(this.sourceTex);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.mainProg);
    gl.deleteProgram(this.bloomExtractProg);
    gl.deleteProgram(this.blurProg);
  }
}
