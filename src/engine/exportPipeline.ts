import type { FilterDefinition, UserControls } from '../filters/types';
import type { BoothFrameId, FrameOptions } from '../frames/types';
import { FRAMES_BY_ID } from '../frames/registry';
import { BoothWebGLRenderer } from './webglRenderer';
import { applyCanvasPostProcess } from './canvasPostProcess';

export interface RenderOptions {
  maxDimension: number;
  time?: number;
  bypassFilter?: boolean;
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
    frameOptions.dateStampMode
  );
  return out;
}

function isTouchMobileDevice(): boolean {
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

/**
 * Full-resolution offscreen render (up to 3840px, or exact 1080x1920 for STORY)
 * with native mobile Share Sheet on touch devices and PNG download fallback.
 */
export async function exportBoothImage(
  sources: Array<{ element: HTMLImageElement | HTMLCanvasElement; width: number; height: number }>,
  filter: FilterDefinition,
  controls: UserControls,
  frameId: BoothFrameId,
  frameOptions: FrameOptions
): Promise<void> {
  if (sources.length === 0) return;

  const renderer = new BoothWebGLRenderer();
  let blob: Blob | null = null;
  let filename = '';

  try {
    const MAX_EXPORT_DIM = 3840;
    const processedCanvases = sources.map((src) =>
      renderFilteredFrame(
        renderer,
        src.element,
        src.width,
        src.height,
        filter,
        controls,
        frameOptions,
        { maxDimension: MAX_EXPORT_DIM, time: 0.42 }
      )
    );

    const finalCanvas = document.createElement('canvas');
    const ctx = finalCanvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D export context');

    const frameDef = FRAMES_BY_ID[frameId];
    frameDef.render(ctx, processedCanvases, frameOptions, MAX_EXPORT_DIM);

    const timestamp = new Date()
      .toISOString()
      .replace(/[-:T]/g, '')
      .slice(0, 14);
    filename = `booth-${filter.id}-${timestamp}.png`;

    blob = await new Promise<Blob | null>((resolve) =>
      finalCanvas.toBlob((b) => resolve(b), 'image/png')
    );
  } finally {
    renderer.dispose();
  }

  if (!blob) return;

  // On touch/mobile devices, prefer native Share Sheet for direct Camera Roll / Story export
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
          return; // User cancelled share sheet
        }
        // Any other error falls through to standard download
      }
    }
  }

  triggerDownload(blob, filename);
}
