import type { FilterDefinition, UserControls } from '../filters/types';
import type { BoothFrameId, FrameOptions } from '../frames/types';
import { FRAMES_BY_ID } from '../frames/registry';
import { compositePhotographicSoloFrame } from '../frames/photographicComposer';
import { BoothWebGLRenderer } from './webglRenderer';
import { applyCanvasPostProcess } from './canvasPostProcess';

export interface RenderOptions {
  maxDimension: number;
  time?: number;
  bypassFilter?: boolean;
  slotSeed?: number;
}

export interface ExportArtifact {
  blob: Blob;
  filename: string;
  objectUrl: string;
  width: number;
  height: number;
}

/**
 * Renders a single source image (HTMLImageElement or HTMLCanvasElement) through
 * the WebGL2 shader pipeline + 2D Canvas post-processor.
 */
export function renderFilteredFrame(
  renderer: BoothWebGLRenderer,
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  naturalW: number,
  naturalH: number,
  filter: FilterDefinition,
  controls: UserControls,
  frameOptions: FrameOptions,
  options: RenderOptions
): HTMLCanvasElement {
  const scale = Math.min(1, options.maxDimension / Math.max(1, naturalW, naturalH));
  const w = Math.max(1, Math.round(naturalW * scale));
  const h = Math.max(1, Math.round(naturalH * scale));

  renderer.render(
    source,
    w,
    h,
    filter.params,
    controls,
    options.time ?? 0,
    options.bypassFilter ?? false
  );

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return renderer.canvas;

  if (options.bypassFilter) {
    ctx.drawImage(renderer.canvas, 0, 0, w, h);
    return out;
  }

  applyCanvasPostProcess(
    ctx,
    renderer.canvas,
    filter.params.postMode,
    controls,
    frameOptions.showDateStamp,
    frameOptions.dateStampMode,
    frameOptions.leakMode,
    options.slotSeed ?? 0,
    filter.name
  );
  return out;
}

export function isTouchMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const small = window.innerWidth < 1024;
  return coarse && small;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function compositeProcessedCanvases(
  processedCanvases: HTMLCanvasElement[],
  filterId: string,
  frameId: BoothFrameId,
  frameOptions: FrameOptions,
  photoFrameId = 'classic'
): Promise<ExportArtifact | null> {
  if (processedCanvases.length === 0) return null;

  const MAX_EXPORT_DIM = 3840;
  const finalCanvas = document.createElement('canvas');
  const ctx = finalCanvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D export context');

  let width = 0;
  let height = 0;

  if (
    photoFrameId !== 'classic' &&
    (frameId === 'polaroid' || frameId === '4-cut')
  ) {
    const layoutId = frameId === '4-cut' ? '4-strip' : 'polaroid';
    const dims = await compositePhotographicSoloFrame(
      ctx,
      processedCanvases,
      layoutId,
      photoFrameId,
      2
    );
    if (dims) {
      width = dims.width;
      height = dims.height;
    }
  }

  if (width === 0 || height === 0) {
    const frameDef = FRAMES_BY_ID[frameId];
    const dims = frameDef.render(ctx, processedCanvases, frameOptions, MAX_EXPORT_DIM);
    width = dims.width;
    height = dims.height;
  }

  const timestamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14);
  const filename = `booth-${filterId}-${timestamp}.png`;

  const blob = await new Promise<Blob | null>((resolve) =>
    finalCanvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return null;

  return {
    blob,
    filename,
    objectUrl: URL.createObjectURL(blob),
    width,
    height,
  };
}

/**
 * Full-resolution offscreen render (up to 3840px, or exact 1080x1920 for STORY,
 * or 2x photographic frame dimensions) returning a PNG Blob + objectUrl.
 */
export async function renderExportArtifact(
  sources: Array<{ element: HTMLImageElement | HTMLCanvasElement; width: number; height: number }>,
  filter: FilterDefinition,
  controls: UserControls,
  frameId: BoothFrameId,
  frameOptions: FrameOptions,
  photoFrameId = 'classic'
): Promise<{ artifact: ExportArtifact; processedCanvases: HTMLCanvasElement[] } | null> {
  if (sources.length === 0) return null;

  const renderer = new BoothWebGLRenderer();
  let processedCanvases: HTMLCanvasElement[] = [];

  try {
    const MAX_EXPORT_DIM = 3840;
    processedCanvases = sources.map((src, idx) =>
      renderFilteredFrame(
        renderer,
        src.element,
        src.width,
        src.height,
        filter,
        controls,
        frameOptions,
        { maxDimension: MAX_EXPORT_DIM, time: 0.42, slotSeed: idx }
      )
    );
  } finally {
    renderer.dispose();
  }

  const artifact = await compositeProcessedCanvases(
    processedCanvases,
    filter.id,
    frameId,
    frameOptions,
    photoFrameId
  );
  if (!artifact) return null;
  return { artifact, processedCanvases };
}

/**
 * Triggers native Share Sheet on mobile/touch devices (with download fallback)
 * or direct PNG download on desktop.
 */
export async function downloadOrShareArtifact(artifact: ExportArtifact): Promise<void> {
  const { blob, filename } = artifact;
  if (isTouchMobileDevice() && typeof navigator !== 'undefined' && typeof File !== 'undefined') {
    const pngFile = new File([blob], filename, { type: 'image/png' });
    const canShareFiles =
      typeof navigator.canShare === 'function' && navigator.canShare({ files: [pngFile] });
    if (canShareFiles && typeof navigator.share === 'function') {
      try {
        await navigator.share({ files: [pngFile], title: 'BOOTH' });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') {
          return;
        }
      }
    }
  }
  triggerDownload(blob, filename);
}
