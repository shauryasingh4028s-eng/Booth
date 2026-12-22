import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { drawCoverCrop } from '../frames/photographicComposer';
import { BoothWebGLRenderer } from '../engine/webglRenderer';
import { renderFilteredFrame } from '../engine/exportPipeline';
import type { FilterDefinition, UserControls } from '../filters/types';
import type { FrameOptions } from '../frames/types';
import type { DuoRow } from '../lib/useDuoSession';

export interface SoloGifParams {
  mode: 'solo';
  canvases: HTMLCanvasElement[];
}

export interface DuoGifParams {
  mode: 'duo';
  rows: DuoRow[];
  filter: FilterDefinition;
  controls: UserControls;
  frameOptions: FrameOptions;
}

export type GifExportParams = SoloGifParams | DuoGifParams;

function drawDarkroomBorder(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pad: number
): void {
  ctx.fillStyle = '#0B0B0C';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.strokeRect(pad - 0.5, pad - 0.5, width - pad * 2 + 1, height - pad * 2 + 1);
}

/**
 * Encodes 4 captured frames (solo 4-STRIP or DUO 4-SHOT) into a smooth looping GIF
 * at 550ms per frame using gifenc, yielding between frames to keep UI responsive.
 */
export async function generateBoothGifLoop(params: GifExportParams): Promise<Blob> {
  const isDuo = params.mode === 'duo';
  const width = 540;
  const height = isDuo ? 540 : 720;
  const pad = 14;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;

  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not acquire 2D context for GIF export');
  }

  const encoder = GIFEncoder();
  const renderer = isDuo ? new BoothWebGLRenderer() : null;

  try {
    for (let i = 0; i < 4; i++) {
      drawDarkroomBorder(ctx, width, height, pad);

      if (params.mode === 'solo') {
        const srcCanvas = params.canvases[i];
        if (srcCanvas) {
          drawCoverCrop(ctx, srcCanvas, pad, pad, innerW, innerH);
        }
      } else if (renderer) {
        const row = params.rows[i];
        const seamW = 2;
        const halfW = Math.floor((innerW - seamW) / 2);

        if (row?.local) {
          const left = renderFilteredFrame(
            renderer,
            row.local.canvas,
            row.local.width,
            row.local.height,
            params.filter,
            params.controls,
            params.frameOptions,
            { maxDimension: 720, time: 0.42, slotSeed: i * 2 }
          );
          drawCoverCrop(ctx, left, pad, pad, halfW, innerH);
        }

        if (row?.remote) {
          const right = renderFilteredFrame(
            renderer,
            row.remote.canvas,
            row.remote.width,
            row.remote.height,
            params.filter,
            params.controls,
            params.frameOptions,
            { maxDimension: 720, time: 0.42, slotSeed: i * 2 + 1 }
          );
          drawCoverCrop(
            ctx,
            right,
            pad + halfW + seamW,
            pad,
            innerW - halfW - seamW,
            innerH
          );
        }

        ctx.fillStyle = '#0B0B0C';
        ctx.fillRect(pad + halfW, pad, seamW, innerH);
      }

      const imageData = ctx.getImageData(0, 0, width, height);
      const palette = quantize(imageData.data, 256);
      const index = applyPalette(imageData.data, palette);

      encoder.writeFrame(index, width, height, {
        palette,
        delay: 550,
        repeat: i === 0 ? 0 : undefined,
      });

      // Yield to keep ENCODING... UI responsive
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    renderer?.dispose();
  }

  encoder.finish();
  const bytes = encoder.bytes();
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buffer], { type: 'image/gif' });
}
