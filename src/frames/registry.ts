import type {
  BoothFrameDefinition,
  BoothFrameId,
  FourCutColorId,
  FrameOptions,
  StoryMatteColorId,
} from './types';

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  panX = 0,
  panY = 0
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
    const maxOffset = Math.max(0, sw - sWidth);
    const t = Math.max(0, Math.min(1, 0.5 - panX * 0.5));
    sx = maxOffset * t;
  } else {
    sHeight = sw / dstRatio;
    const maxOffset = Math.max(0, sh - sHeight);
    const t = Math.max(0, Math.min(1, 0.5 - panY * 0.5));
    sy = maxOffset * t;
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

export const FOUR_CUT_COLORS: Record<
  FourCutColorId,
  { label: string; bg: string; fg: string; slotBg: string; border: string }
> = {
  white: {
    label: 'White',
    bg: '#F4F3EF',
    fg: '#1A1A1C',
    slotBg: '#DFDDD7',
    border: 'rgba(0,0,0,0.08)',
  },
  black: {
    label: 'Black',
    bg: '#111113',
    fg: '#E8E6E1',
    slotBg: '#222226',
    border: 'rgba(255,255,255,0.08)',
  },
  cream: {
    label: 'Cream',
    bg: '#ECE3D2',
    fg: '#332C22',
    slotBg: '#D8CDB8',
    border: 'rgba(51,44,34,0.1)',
  },
  silver: {
    label: 'Silver',
    bg: '#C7C9CE',
    fg: '#1B1C20',
    slotBg: '#AEB1B8',
    border: 'rgba(0,0,0,0.12)',
  },
};

export const STORY_MATTE_COLORS: Record<
  StoryMatteColorId,
  { label: string; bg: string; border: string }
> = {
  obsidian: {
    label: 'Obsidian',
    bg: '#0B0B0C',
    border: 'rgba(255,255,255,0.08)',
  },
  cream: {
    label: 'Archival Cream',
    bg: '#F4F2EC',
    border: 'rgba(0,0,0,0.08)',
  },
  white: {
    label: 'Pure White',
    bg: '#FFFFFF',
    border: 'rgba(0,0,0,0.08)',
  },
};

function renderFull(
  ctx: CanvasRenderingContext2D,
  images: HTMLCanvasElement[],
  _options: FrameOptions,
  maxOutputSize: number
): { width: number; height: number } {
  const img = images[0];
  if (!img) return { width: 800, height: 600 };
  const scale = Math.min(1, maxOutputSize / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  ctx.drawImage(img, 0, 0, w, h);
  return { width: w, height: h };
}

function drawZoomedCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  zoom = 1,
  baseCenterX = 0.5,
  baseCenterY = 0.5,
  panX = 0,
  panY = 0
): void {
  const sw = img.width;
  const sh = img.height;
  if (sw === 0 || sh === 0) return;

  const srcRatio = sw / sh;
  const dstRatio = dw / dh;

  let baseW = sw;
  let baseH = sh;
  if (srcRatio > dstRatio) {
    baseW = sh * dstRatio;
  } else {
    baseH = sw / dstRatio;
  }

  const safeZoom = Math.max(1, zoom);
  const sWidth = baseW / safeZoom;
  const sHeight = baseH / safeZoom;

  const maxX = Math.max(0, sw - sWidth);
  const maxY = Math.max(0, sh - sHeight);

  const cx = baseCenterX - panX * 0.25;
  const cy = baseCenterY - panY * 0.25;

  const sx = Math.max(0, Math.min(maxX, cx * sw - sWidth * 0.5));
  const sy = Math.max(0, Math.min(maxY, cy * sh - sHeight * 0.5));

  ctx.drawImage(img, sx, sy, sWidth, sHeight, dx, dy, dw, dh);
}

function createNoirDetailCanvas(
  source: HTMLCanvasElement,
  dw: number,
  dh: number,
  zoom: number,
  baseCenterX: number,
  baseCenterY: number,
  panX: number,
  panY: number
): HTMLCanvasElement {
  const tmp = document.createElement('canvas');
  tmp.width = Math.max(1, Math.round(dw));
  tmp.height = Math.max(1, Math.round(dh));
  const tctx = tmp.getContext('2d', { willReadFrequently: true });
  if (!tctx) return tmp;

  drawZoomedCoverImage(
    tctx,
    source,
    0,
    0,
    tmp.width,
    tmp.height,
    zoom,
    baseCenterX,
    baseCenterY,
    panX,
    panY
  );

  // High-contrast editorial monochrome Noir conversion
  const imgData = tctx.getImageData(0, 0, tmp.width, tmp.height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    // Punchy editorial S-curve with rich crushed blacks & luminous highlights
    const norm = lum / 255;
    const contrasted = Math.max(0, Math.min(1, (norm - 0.5) * 1.38 + 0.49));
    const v = Math.round(contrasted * 255);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  tctx.putImageData(imgData, 0, 0);
  return tmp;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rw: number,
  rh: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + rw - r, y);
  ctx.quadraticCurveTo(x + rw, y, x + rw, y + r);
  ctx.lineTo(x + rw, y + rh - r);
  ctx.quadraticCurveTo(x + rw, y + rh, x + rw - r, y + rh);
  ctx.lineTo(x + r, y + rh);
  ctx.quadraticCurveTo(x, y + rh, x, y + rh - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function renderStory(
  ctx: CanvasRenderingContext2D,
  images: HTMLCanvasElement[],
  options: FrameOptions,
  maxOutputSize: number
): { width: number; height: number } {
  const img = images[0];
  // Exact 1080x1920 for exports; proportionally scaled down for preview
  const isExport = maxOutputSize >= 1920;
  const h = isExport ? 1920 : Math.min(1920, maxOutputSize);
  const w = Math.round(h * (9 / 16));

  ctx.canvas.width = w;
  ctx.canvas.height = h;

  if (!img) {
    ctx.fillStyle = '#0B0B0C';
    ctx.fillRect(0, 0, w, h);
    return { width: w, height: h };
  }

  const fit = options.storyFit ?? 'fill';

  if (fit === 'fill') {
    drawCoverImage(ctx, img, 0, 0, w, h, options.storyPanX ?? 0, options.storyPanY ?? 0);
    return { width: w, height: h };
  }

  if (fit === 'hero-bw') {
    const scale = w / 1080;
    const matte = STORY_MATTE_COLORS[options.storyMatteColor] ?? STORY_MATTE_COLORS.obsidian;
    const isLight = options.storyMatteColor !== 'obsidian';
    const margin = Math.round(36 * scale);
    const gutter = Math.round(18 * scale);
    const footerH = Math.round(52 * scale);

    ctx.fillStyle = matte.bg;
    ctx.fillRect(0, 0, w, h);

    const innerW = w - margin * 2;
    const usableH = h - margin - footerH - gutter;
    const heroH = Math.round(usableH * 0.65);
    const detailH = usableH - heroH;
    const detailW = Math.floor((innerW - gutter) / 2);

    const pans = options.storySlotPans ?? [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ];

    // Top Hero Slot (primary color/filtered image)
    drawZoomedCoverImage(
      ctx,
      img,
      margin,
      margin,
      innerW,
      heroH,
      1.0,
      0.5,
      0.45,
      pans[0].x,
      pans[0].y
    );
    ctx.strokeStyle = matte.border;
    ctx.lineWidth = Math.max(1, Math.round(scale));
    ctx.strokeRect(margin, margin, innerW, heroH);

    // Bottom Left Detail Slot (1.65x zoom upper-center Noir)
    const img2 = images[1] ?? img;
    const isCustom2 = Boolean(images[1]);
    const detailY = margin + heroH + gutter;
    const noirLeft = createNoirDetailCanvas(
      img2,
      detailW,
      detailH,
      isCustom2 ? 1.0 : 1.65,
      0.5,
      isCustom2 ? 0.5 : 0.44,
      pans[1].x,
      pans[1].y
    );
    ctx.drawImage(noirLeft, margin, detailY, detailW, detailH);
    ctx.strokeRect(margin, detailY, detailW, detailH);

    // Bottom Right Detail Slot (1.85x zoom lower-center Noir)
    const img3 = images[2] ?? img;
    const isCustom3 = Boolean(images[2]);
    const rightX = margin + detailW + gutter;
    const noirRight = createNoirDetailCanvas(
      img3,
      detailW,
      detailH,
      isCustom3 ? 1.0 : 1.85,
      0.5,
      isCustom3 ? 0.5 : 0.68,
      pans[2].x,
      pans[2].y
    );
    ctx.drawImage(noirRight, rightX, detailY, detailW, detailH);
    ctx.strokeRect(rightX, detailY, detailW, detailH);

    // Subtle editorial telemetry micro-label
    const fontSize = Math.max(8, Math.round(13 * scale));
    ctx.fillStyle = isLight ? 'rgba(26,26,28,0.48)' : 'rgba(242,241,237,0.42)';
    ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BOOTH // 01 HERO + 02\u201303 DETAIL', w * 0.5, h - footerH * 0.52);

    return { width: w, height: h };
  }

  if (fit === 'contact') {
    const scale = w / 1080;
    ctx.fillStyle = '#080809';
    ctx.fillRect(0, 0, w, h);

    // Center film strip (780px wide at 1080px output)
    const stripW = Math.round(780 * scale);
    const stripX = Math.round((w - stripW) * 0.5);
    const railW = Math.round(76 * scale);
    const frameW = stripW - railW * 2;
    const frameH = Math.round(frameW * 0.72); // crisp ~4:3/3:2 feel
    const gap = Math.round(52 * scale);
    const totalStripH = frameH * 3 + gap * 2;
    const startY = Math.round((h - totalStripH) * 0.5);

    // Film strip matte base + subtle side rails
    const padTop = Math.round(48 * scale);
    ctx.fillStyle = '#0F0F12';
    ctx.fillRect(stripX, startY - padTop, stripW, totalStripH + padTop * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = Math.max(1, Math.round(scale));
    ctx.strokeRect(stripX, startY - padTop, stripW, totalStripH + padTop * 2);

    // Sprocket holes along left and right rails
    const holeW = Math.round(28 * scale);
    const holeH = Math.round(38 * scale);
    const holeR = Math.round(5 * scale);
    const pitch = Math.round(64 * scale);
    const stripTop = startY - padTop + Math.round(16 * scale);
    const stripBottom = startY + totalStripH + padTop - Math.round(16 * scale);
    for (let y = stripTop; y + holeH <= stripBottom; y += pitch) {
      const lx = stripX + Math.round((railW - holeW) * 0.5);
      const rx = stripX + stripW - railW + Math.round((railW - holeW) * 0.5);
      ctx.fillStyle = '#050506';
      drawRoundedRectPath(ctx, lx, y, holeW, holeH, holeR);
      ctx.fill();
      drawRoundedRectPath(ctx, rx, y, holeW, holeH, holeR);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = Math.max(0.75, scale * 0.9);
      drawRoundedRectPath(ctx, lx, y, holeW, holeH, holeR);
      ctx.stroke();
      drawRoundedRectPath(ctx, rx, y, holeW, holeH, holeR);
      ctx.stroke();
    }

    const pans = options.storySlotPans ?? [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ];
    const autoZooms = [1.0, 1.38, 1.78];
    const autoCenterY = [0.5, 0.44, 0.36];
    const frameLabels = ['01A', '02A', '03A'];

    for (let i = 0; i < 3; i++) {
      const fy = startY + i * (frameH + gap);
      const fx = stripX + railW;
      const srcImg = images[i] ?? img;
      const isCustom = Boolean(images[i]);

      drawZoomedCoverImage(
        ctx,
        srcImg,
        fx,
        fy,
        frameW,
        frameH,
        isCustom ? 1.0 : autoZooms[i],
        0.5,
        isCustom ? 0.5 : autoCenterY[i],
        pans[i].x,
        pans[i].y
      );

      // Hairline negative rebate frame border
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = Math.max(1, Math.round(scale));
      ctx.strokeRect(fx, fy, frameW, frameH);

      // Glowing amber-orange Kodak-style frame number beside each frame
      const numSize = Math.max(8, Math.round(16 * scale));
      ctx.save();
      ctx.font = `600 ${numSize}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#FF7B29';
      ctx.shadowColor = 'rgba(255, 90, 0, 0.55)';
      ctx.shadowBlur = Math.max(3, Math.round(6 * scale));
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(frameLabels[i], fx - Math.round(16 * scale), fy - Math.round(14 * scale) + frameH * 0.12);
      ctx.restore();
    }

    // Subtle film stock header & footer markings
    const labelSize = Math.max(8, Math.round(13 * scale));
    ctx.fillStyle = 'rgba(255, 123, 41, 0.78)';
    ctx.font = `600 ${labelSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BOOTH 400   \u25B6   CONTACT SHEET', w * 0.5, startY - padTop - Math.round(28 * scale));
    ctx.fillStyle = 'rgba(242,241,237,0.38)';
    ctx.fillText(getTodayStamp(), w * 0.5, startY + totalStripH + padTop + Math.round(28 * scale));

    return { width: w, height: h };
  }

  if (fit === 'blur') {
    // Draw softly blurred & slightly darkened cover backdrop
    const blurCanvas = document.createElement('canvas');
    blurCanvas.width = w;
    blurCanvas.height = h;
    const bctx = blurCanvas.getContext('2d');
    if (bctx) {
      bctx.filter = `blur(${Math.max(12, Math.round(w * 0.036))}px) brightness(0.68) saturate(0.95)`;
      drawCoverImage(bctx, img, -w * 0.06, -h * 0.06, w * 1.12, h * 1.12);
      ctx.drawImage(blurCanvas, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#0B0B0C';
      ctx.fillRect(0, 0, w, h);
    }
    // Subtle dark scrim so foreground pops cleanly
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, 0, w, h);

    // Center the natural-aspect image cleanly
    const maxFgW = w * 0.92;
    const maxFgH = h * 0.72;
    const ratio = img.width / Math.max(1, img.height);
    let dw = maxFgW;
    let dh = dw / ratio;
    if (dh > maxFgH) {
      dh = maxFgH;
      dw = dh * ratio;
    }
    const dx = Math.round((w - dw) * 0.5);
    const dy = Math.round((h - dh) * 0.5);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = Math.round(w * 0.04);
    ctx.shadowOffsetY = Math.round(w * 0.012);
    ctx.drawImage(img, dx, dy, Math.round(dw), Math.round(dh));
    ctx.restore();
    return { width: w, height: h };
  }

  // MATTE mode: minimal 9:16 editorial mat
  const matte = STORY_MATTE_COLORS[options.storyMatteColor] ?? STORY_MATTE_COLORS.obsidian;
  ctx.fillStyle = matte.bg;
  ctx.fillRect(0, 0, w, h);

  const padX = w * 0.085;
  const maxFgW = w - padX * 2;
  const maxFgH = h * 0.72;
  const ratio = img.width / Math.max(1, img.height);
  let dw = maxFgW;
  let dh = dw / ratio;
  if (dh > maxFgH) {
    dh = maxFgH;
    dw = dh * ratio;
  }
  const dx = Math.round((w - dw) * 0.5);
  const dy = Math.round((h - dh) * 0.5);
  ctx.drawImage(img, dx, dy, Math.round(dw), Math.round(dh));
  ctx.strokeStyle = matte.border;
  ctx.lineWidth = Math.max(1, Math.round(w * 0.002));
  ctx.strokeRect(dx, dy, Math.round(dw), Math.round(dh));
  return { width: w, height: h };
}

function renderFourCut(
  ctx: CanvasRenderingContext2D,
  images: HTMLCanvasElement[],
  options: FrameOptions,
  maxOutputSize: number
): { width: number; height: number } {
  const palette = FOUR_CUT_COLORS[options.fourCutColor] ?? FOUR_CUT_COLORS.white;
  const h = Math.min(maxOutputSize, 3200);
  const w = Math.round(h * 0.36);

  ctx.canvas.width = w;
  ctx.canvas.height = h;

  const padX = Math.round(w * 0.068);
  const padTop = Math.round(w * 0.068);
  const gap = Math.round(w * 0.042);
  const footerH = Math.round(w * 0.24);

  const slotW = w - padX * 2;
  const slotH = Math.floor((h - padTop - footerH - gap * 3) / 4);

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  if (options.fourCutColor === 'silver') {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, 'rgba(255,255,255,0.22)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  for (let i = 0; i < 4; i++) {
    const sy = padTop + i * (slotH + gap);
    ctx.fillStyle = palette.slotBg;
    ctx.fillRect(padX, sy, slotW, slotH);

    const img = images[i] ?? images[0];
    if (img) {
      drawCoverImage(ctx, img, padX, sy, slotW, slotH);
    }

    ctx.strokeStyle = palette.border;
    ctx.lineWidth = Math.max(1, Math.round(w * 0.002));
    ctx.strokeRect(padX, sy, slotW, slotH);
  }

  const fontSize = Math.max(10, Math.round(w * 0.036));
  ctx.fillStyle = palette.fg;
  ctx.globalAlpha = 0.78;
  ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`BOOTH // ${getTodayStamp()}`, w * 0.5, h - footerH * 0.48);
  ctx.globalAlpha = 1;

  return { width: w, height: h };
}

function renderPolaroid(
  ctx: CanvasRenderingContext2D,
  images: HTMLCanvasElement[],
  options: FrameOptions,
  maxOutputSize: number
): { width: number; height: number } {
  const img = images[0];
  const base = Math.min(maxOutputSize, 2200);
  const w = Math.round(base * 0.82);
  const h = base;
  ctx.canvas.width = w;
  ctx.canvas.height = h;

  const side = Math.round(w * 0.068);
  const top = Math.round(w * 0.068);
  const bottom = Math.round(h * 0.215);
  const imgW = w - side * 2;
  const imgH = h - top - bottom;

  ctx.fillStyle = '#F5F3EE';
  ctx.fillRect(0, 0, w, h);

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, w * 0.25, w * 0.5, h * 0.5, h * 0.75);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(180,172,158,0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#141416';
  ctx.fillRect(side, top, imgW, imgH);
  if (img) {
    drawCoverImage(ctx, img, side, top, imgW, imgH);
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.1)';
  ctx.lineWidth = Math.max(1, Math.round(w * 0.0025));
  ctx.strokeRect(side, top, imgW, imgH);

  const caption = options.polaroidCaption.trim();
  if (caption) {
    const fontSize = Math.max(16, Math.round(w * 0.072));
    ctx.fillStyle = '#222120';
    ctx.font = `600 ${fontSize}px "Caveat", cursive`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, w * 0.5, top + imgH + bottom * 0.48, imgW * 0.96);
  } else {
    const fontSize = Math.max(10, Math.round(w * 0.026));
    ctx.fillStyle = 'rgba(34,33,32,0.4)';
    ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(getTodayStamp(), w * 0.5, top + imgH + bottom * 0.5);
  }

  return { width: w, height: h };
}

function render35mm(
  ctx: CanvasRenderingContext2D,
  images: HTMLCanvasElement[],
  _options: FrameOptions,
  maxOutputSize: number
): { width: number; height: number } {
  const img = images[0];
  const srcRatio = img ? img.width / Math.max(1, img.height) : 4 / 3;
  const clampedRatio = Math.max(0.75, Math.min(1.65, srcRatio));

  const w = Math.min(maxOutputSize, 2600);
  const railW = Math.round(w * 0.115);
  const innerW = w - railW * 2;
  const innerH = Math.round(innerW / clampedRatio);
  const padY = Math.round(w * 0.04);
  const h = innerH + padY * 2;

  ctx.canvas.width = w;
  ctx.canvas.height = h;

  ctx.fillStyle = '#0D0D0F';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  ctx.fillRect(railW - 2, 0, 1, h);
  ctx.fillRect(w - railW + 1, 0, 1, h);

  const holeW = Math.round(railW * 0.44);
  const holeH = Math.round(holeW * 1.38);
  const holeR = Math.round(holeW * 0.18);
  const pitch = Math.round(holeH * 1.68);
  const count = Math.floor(h / pitch);
  const startY = Math.round((h - (count - 1) * pitch - holeH) * 0.5);

  const drawRoundedRect = (x: number, y: number, rw: number, rh: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + rw - r, y);
    ctx.quadraticCurveTo(x + rw, y, x + rw, y + r);
    ctx.lineTo(x + rw, y + rh - r);
    ctx.quadraticCurveTo(x + rw, y + rh, x + rw - r, y + rh);
    ctx.lineTo(x + r, y + rh);
    ctx.quadraticCurveTo(x, y + rh, x, y + rh - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
  };

  ctx.fillStyle = '#050506';
  for (let i = 0; i < count; i++) {
    const hy = startY + i * pitch;
    drawRoundedRect(Math.round((railW - holeW) * 0.5), hy, holeW, holeH, holeR);
    drawRoundedRect(Math.round(w - railW + (railW - holeW) * 0.5), hy, holeW, holeH, holeR);
  }

  ctx.fillStyle = '#202024';
  for (let i = 0; i < count; i++) {
    const hy = startY + i * pitch;
    drawRoundedRect(
      Math.round((railW - holeW) * 0.5) + 1,
      hy + 1,
      holeW - 2,
      holeH - 2,
      Math.max(1, holeR - 1)
    );
    drawRoundedRect(
      Math.round(w - railW + (railW - holeW) * 0.5) + 1,
      hy + 1,
      holeW - 2,
      holeH - 2,
      Math.max(1, holeR - 1)
    );
  }

  if (img) {
    drawCoverImage(ctx, img, railW, padY, innerW, innerH);
  }

  const fontSize = Math.max(10, Math.round(railW * 0.19));
  ctx.fillStyle = '#FF7B29';
  ctx.globalAlpha = 0.88;
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.save();
  ctx.translate(railW * 0.14, h * 0.5);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('BOOTH 400   \u25B6   14A', 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(w - railW * 0.14, h * 0.5);
  ctx.rotate(Math.PI / 2);
  ctx.fillText('14   BOOTH SAFETY FILM', 0, 0);
  ctx.restore();

  ctx.globalAlpha = 1;
  return { width: w, height: h };
}

export const BOOTH_FRAMES: BoothFrameDefinition[] = [
  {
    id: 'full',
    label: 'FULL',
    shortLabel: 'FULL',
    aspectHint: 'Original',
    render: renderFull,
  },
  {
    id: 'story',
    label: 'STORY',
    shortLabel: 'STORY',
    aspectHint: '9:16',
    render: renderStory,
  },
  {
    id: '4-cut',
    label: '4-CUT',
    shortLabel: '4-CUT',
    aspectHint: '1:3 Strip',
    render: renderFourCut,
  },
  {
    id: 'polaroid',
    label: 'POLAROID',
    shortLabel: 'POLAROID',
    aspectHint: 'Instant',
    render: renderPolaroid,
  },
  {
    id: '35mm',
    label: '35MM',
    shortLabel: '35MM',
    aspectHint: 'Film Roll',
    render: render35mm,
  },
];

export const FRAMES_BY_ID: Record<BoothFrameId, BoothFrameDefinition> = {
  full: BOOTH_FRAMES[0],
  story: BOOTH_FRAMES[1],
  '4-cut': BOOTH_FRAMES[2],
  polaroid: BOOTH_FRAMES[3],
  '35mm': BOOTH_FRAMES[4],
};
