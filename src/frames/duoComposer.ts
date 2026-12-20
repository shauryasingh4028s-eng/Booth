import type { FilterDefinition, UserControls } from '../filters/types';
import type { FrameOptions } from './types';
import type { DuoShotCount } from '../lib/duoSignaling';
import type { DuoRow } from '../lib/useDuoSession';
import { getFrameLayout, loadPhotographicFrameImage } from '../data/frames';
import { drawCoverCrop } from './photographicComposer';
import { BoothWebGLRenderer } from '../engine/webglRenderer';
import { renderFilteredFrame, type ExportArtifact } from '../engine/exportPipeline';

export type DuoLayoutId = 'split-4-cut' | 'story-duo';

function drawCoverCell(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const sw = img.width;
  const sh = img.height;
  if (sw === 0 || sh === 0) return;
  const srcRatio = sw / sh;
  const dstRatio = dw / dh;

  let sx = 0;
  let sy = 0;
  let sWidth = sw;
  let sHeight = sh;

  if (srcRatio > dstRatio) {
    sWidth = sh * dstRatio;
    sx = (sw - sWidth) * 0.5;
  } else {
    sHeight = sw / dstRatio;
    sy = (sh - sHeight) * 0.5;
  }

  ctx.drawImage(img, sx, sy, sWidth, sHeight, dx, dy, dw, dh);
}

function getTodayStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

export async function renderDuoStripToCanvas(
  renderer: BoothWebGLRenderer,
  rows: DuoRow[],
  shotCount: DuoShotCount,
  layout: DuoLayoutId,
  filter: FilterDefinition,
  controls: UserControls,
  frameOptions: FrameOptions,
  targetCanvas: HTMLCanvasElement,
  maxDimension: number,
  photoFrameId = 'classic'
): Promise<{ width: number; height: number }> {
  // Photographic 4-strip frame compositing for DUO 4-SHOT strip
  if (
    photoFrameId !== 'classic' &&
    layout === 'split-4-cut' &&
    shotCount === 4
  ) {
    const frameLayout = getFrameLayout(photoFrameId, '4-strip');
    const frameImg = await loadPhotographicFrameImage(photoFrameId, '4-strip');
    if (frameLayout && frameImg) {
      const scaleMult = maxDimension >= 1200 ? 2 : 1;
      const W = frameLayout.width * scaleMult;
      const H = frameLayout.height * scaleMult;
      targetCanvas.width = W;
      targetCanvas.height = H;
      const fctx = targetCanvas.getContext('2d');
      if (!fctx) return { width: W, height: H };

      fctx.clearRect(0, 0, W, H);
      const seamW = Math.max(2, Math.round(2 * scaleMult));

      for (let i = 0; i < 4; i++) {
        const slot = frameLayout.slots[i];
        const row = rows[i];
        const sx = slot.x * W;
        const sy = slot.y * H;
        const sw = slot.w * W;
        const sh = slot.h * H;

        const bx = sx - 2;
        const by = sy - 2;
        const bw = sw + 4;
        const bh = sh + 4;
        const cellW = Math.floor((bw - seamW) / 2);

        fctx.save();
        fctx.beginPath();
        fctx.rect(bx, by, bw, bh);
        fctx.clip();

        fctx.fillStyle = '#141416';
        fctx.fillRect(bx, by, bw, bh);

        if (row?.local) {
          const processedL = renderFilteredFrame(
            renderer,
            row.local.canvas,
            row.local.width,
            row.local.height,
            filter,
            controls,
            frameOptions,
            { maxDimension: Math.min(1200, maxDimension), time: 0.42, slotSeed: i * 2 }
          );
          drawCoverCrop(fctx, processedL, bx, by, cellW, bh);
        }

        const rx = bx + cellW + seamW;
        if (row?.remote) {
          const processedR = renderFilteredFrame(
            renderer,
            row.remote.canvas,
            row.remote.width,
            row.remote.height,
            filter,
            controls,
            frameOptions,
            { maxDimension: Math.min(1200, maxDimension), time: 0.42, slotSeed: i * 2 + 1 }
          );
          drawCoverCrop(fctx, processedR, rx, by, bw - cellW - seamW, bh);
        }

        fctx.fillStyle = '#0B0B0C';
        fctx.fillRect(bx + cellW, by, seamW, bh);
        fctx.restore();
      }

      fctx.drawImage(frameImg, 0, 0, W, H);
      return { width: W, height: H };
    }
  }

  const isStory = layout === 'story-duo';
  const isSingle = shotCount === 1;

  let w: number;
  let h: number;

  if (isStory) {
    h = maxDimension >= 1920 ? 1920 : maxDimension;
    w = Math.round((h * 9) / 16);
  } else if (isSingle) {
    w = Math.min(1800, maxDimension);
    h = Math.round(w * 0.72);
  } else {
    w = Math.min(1440, maxDimension);
    h = Math.round(w * 1.92);
  }

  targetCanvas.width = w;
  targetCanvas.height = h;
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return { width: w, height: h };

  const scale = w / 1080;

  // Matte darkroom backdrop
  ctx.fillStyle = '#0B0B0C';
  ctx.fillRect(0, 0, w, h);

  const padX = Math.round((isStory ? 56 : 36) * scale);
  const padTop = Math.round((isStory ? 110 : 40) * scale);
  const footerH = Math.round((isStory ? 130 : 96) * scale);
  const rowGap = Math.round((isStory ? 22 : 16) * scale);
  const seamW = Math.max(2, Math.round(2 * scale));

  const gridW = w - padX * 2;
  const availH = h - padTop - footerH;
  const rowH = isSingle
    ? Math.min(availH, Math.round(gridW * 0.68))
    : Math.floor((availH - rowGap * 3) / 4);
  const startY = isSingle ? Math.round(padTop + (availH - rowH) * 0.5) : padTop;
  const cellW = Math.floor((gridW - seamW) / 2);

  // Header telemetry on STORY DUO
  if (isStory) {
    ctx.fillStyle = 'rgba(242, 241, 237, 0.72)';
    ctx.font = `500 ${Math.max(10, Math.round(16 * scale))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      isSingle ? 'BOOTH DUO  //  SYNCED FRAME' : 'BOOTH DUO  //  SYNCED 4-CUT',
      w * 0.5,
      padTop * 0.5
    );
  }

  for (let i = 0; i < shotCount; i++) {
    const ry = startY + i * (rowH + rowGap);
    const row = rows[i];

    ctx.fillStyle = '#141416';
    ctx.fillRect(padX, ry, gridW, rowH);

    // Left cell (local — already mirrored for facing half-heart)
    if (row?.local) {
      const processedL = renderFilteredFrame(
        renderer,
        row.local.canvas,
        row.local.width,
        row.local.height,
        filter,
        controls,
        frameOptions,
        { maxDimension: Math.min(1200, maxDimension), time: 0.42, slotSeed: i * 2 }
      );
      drawCoverCell(ctx, processedL, padX, ry, cellW, rowH);
    }

    // Right cell (remote partner — strictly un-mirrored scaleX(1) for facing half-heart)
    const rx = padX + cellW + seamW;
    if (row?.remote) {
      const processedR = renderFilteredFrame(
        renderer,
        row.remote.canvas,
        row.remote.width,
        row.remote.height,
        filter,
        controls,
        frameOptions,
        { maxDimension: Math.min(1200, maxDimension), time: 0.42, slotSeed: i * 2 + 1 }
      );
      drawCoverCell(ctx, processedR, rx, ry, cellW, rowH);
    }

    // Razor-thin 2px darkroom center seam
    ctx.fillStyle = '#0B0B0C';
    ctx.fillRect(padX + cellW, ry, seamW, rowH);

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = Math.max(1, Math.round(scale));
    ctx.strokeRect(padX, ry, gridW, rowH);
  }

  // Footer stamp
  ctx.fillStyle = 'rgba(242, 241, 237, 0.72)';
  ctx.font = `500 ${Math.max(10, Math.round((isStory ? 18 : 20) * scale))}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`BOOTH DUO  //  ${getTodayStamp()}`, w * 0.5, h - footerH * 0.48);

  return { width: w, height: h };
}

export async function renderDuoExportArtifact(
  rows: DuoRow[],
  shotCount: DuoShotCount,
  layout: DuoLayoutId,
  filter: FilterDefinition,
  controls: UserControls,
  frameOptions: FrameOptions,
  photoFrameId = 'classic'
): Promise<ExportArtifact | null> {
  const renderer = new BoothWebGLRenderer();
  const outCanvas = document.createElement('canvas');
  let dims = { width: 0, height: 0 };

  try {
    dims = await renderDuoStripToCanvas(
      renderer,
      rows,
      shotCount,
      layout,
      filter,
      controls,
      frameOptions,
      outCanvas,
      layout === 'story-duo' ? 1920 : shotCount === 1 ? 1800 : 1440,
      photoFrameId
    );
  } finally {
    renderer.dispose();
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    outCanvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return null;

  const timestamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14);
  return {
    blob,
    filename: `booth-duo-${filter.id}-${timestamp}.png`,
    objectUrl: URL.createObjectURL(blob),
    width: dims.width,
    height: dims.height,
  };
}
