import {
  getFrameLayout,
  loadPhotographicFrameImage,
  type PhotographicFrameLayoutId,
} from '../data/frames';

export function drawCoverCrop(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const sw = img.width;
  const sh = img.height;
  if (sw === 0 || sh === 0 || dw <= 0 || dh <= 0) return;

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

/**
 * Composites solo captured/filtered canvases behind a photographic PNG frame.
 * Background outside die-cut edges remains transparent.
 */
export async function compositePhotographicSoloFrame(
  ctx: CanvasRenderingContext2D,
  images: HTMLCanvasElement[],
  layoutId: PhotographicFrameLayoutId,
  photoFrameId: string,
  scaleMultiplier = 2
): Promise<{ width: number; height: number } | null> {
  const layout = getFrameLayout(photoFrameId, layoutId);
  if (!layout) return null;

  const frameImg = await loadPhotographicFrameImage(photoFrameId, layoutId);
  if (!frameImg) return null;

  const W = Math.round(layout.width * scaleMultiplier);
  const H = Math.round(layout.height * scaleMultiplier);
  ctx.canvas.width = W;
  ctx.canvas.height = H;
  ctx.clearRect(0, 0, W, H);

  for (let i = 0; i < layout.slots.length; i++) {
    const slot = layout.slots[i];
    const img = images[i] ?? images[images.length - 1] ?? images[0];
    if (!img) continue;

    const sx = slot.x * W;
    const sy = slot.y * H;
    const sw = slot.w * W;
    const sh = slot.h * H;

    // 2px bleed underneath the opaque frame border prevents sub-pixel seam gaps
    const bx = sx - 2;
    const by = sy - 2;
    const bw = sw + 4;
    const bh = sh + 4;

    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, bh);
    ctx.clip();
    drawCoverCrop(ctx, img, bx, by, bw, bh);
    ctx.restore();
  }

  ctx.drawImage(frameImg, 0, 0, W, H);
  return { width: W, height: H };
}
