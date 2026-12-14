import type { CanvasPostMode, UserControls } from '../filters/types';
import type { DateStampMode, LeakMode } from '../frames/types';

function formatVhsDate(): string {
  const now = new Date();
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const m = months[now.getMonth()];
  const d = String(now.getDate()).padStart(2, '0');
  const y = now.getFullYear();
  return `${m}. ${d} ${y}`;
}

function formatFilmDate(): string {
  return "'98 07 24";
}

function formatStampDate(mode: 'today' | '98'): string {
  const now = new Date();
  const yy = mode === '98' ? '98' : String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `'${yy} ${mm} ${dd}`;
}

function drawLcdDateStamp(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  text: string,
  alpha = 0.94
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  const fontSize = Math.max(10, Math.round(w * 0.026));
  const padX = Math.round(w * 0.035);
  const padY = Math.round(h * 0.035);
  ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  // Authentic 90s quartz date-back phosphor glow
  ctx.shadowColor = 'rgba(255, 90, 0, 0.65)';
  ctx.shadowBlur = Math.max(6, Math.round(fontSize * 0.42));
  ctx.fillStyle = '#FF6B1A';
  ctx.fillText(text, w - padX, h - padY);
  // Subtle crisp core pass for LCD readability
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 168, 92, 0.65)';
  ctx.fillText(text, w - padX, h - padY);
  ctx.restore();
}

// Deterministic PRNG (Mulberry32) so preview & full-res export are 100% pixel-identical
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function drawAnalogLeak(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  leakMode: LeakMode,
  seed: number
): void {
  if (leakMode === 'off') return;
  const rand = mulberry32(1337 + seed * 97);

  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  if (leakMode === 'amber') {
    const fromRight = rand() > 0.35;
    const edgeX = fromRight ? w : 0;
    const spreadW = w * (0.28 + rand() * 0.16);

    // Primary vertical chemical light burn
    const grad = ctx.createLinearGradient(
      edgeX,
      0,
      fromRight ? edgeX - spreadW : spreadW,
      0
    );
    grad.addColorStop(0, 'rgba(255, 62, 14, 0.58)');
    grad.addColorStop(0.28, 'rgba(255, 118, 28, 0.34)');
    grad.addColorStop(0.62, 'rgba(255, 168, 52, 0.12)');
    grad.addColorStop(1, 'rgba(255, 120, 20, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Secondary soft warm bloom hotspot
    const hotX = fromRight ? w * (0.86 + rand() * 0.12) : w * (0.04 + rand() * 0.12);
    const hotY = h * (0.22 + rand() * 0.56);
    const hotR = Math.max(w, h) * 0.42;
    const rad = ctx.createRadialGradient(hotX, hotY, 0, hotX, hotY, hotR);
    rad.addColorStop(0, 'rgba(255, 174, 72, 0.38)');
    rad.addColorStop(0.45, 'rgba(255, 76, 18, 0.18)');
    rad.addColorStop(1, 'rgba(255, 50, 0, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);
  } else if (leakMode === 'dust') {
    // Subtle deterministic micro film-dust specks
    const speckCount = Math.min(180, Math.max(48, Math.round((w * h) / 22000)));
    for (let i = 0; i < speckCount; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = Math.max(0.6, (0.4 + rand() * 1.45) * (w / 1000));
      const a = 0.09 + rand() * 0.24;
      ctx.fillStyle = `rgba(244, 240, 232, ${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Faint vertical emulsion hairlines
    const lineCount = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < lineCount; i++) {
      const lx = w * (0.08 + rand() * 0.84);
      const yStart = h * (rand() * 0.25);
      const yEnd = yStart + h * (0.35 + rand() * 0.55);
      const lw = Math.max(0.6, (0.7 + rand() * 0.7) * (w / 1200));
      ctx.strokeStyle = `rgba(242, 238, 228, ${(0.07 + rand() * 0.1).toFixed(3)})`;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(lx, yStart);
      ctx.lineTo(lx + (rand() - 0.5) * (w * 0.004), yEnd);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawMetaTelemetry(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  filterName?: string
): void {
  ctx.save();
  const fontSize = Math.max(9, Math.round(w * 0.022));
  const padX = Math.round(w * 0.035);
  const padY = Math.round(h * 0.035);
  ctx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillStyle = 'rgba(242, 241, 237, 0.78)';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = Math.max(3, Math.round(fontSize * 0.28));
  ctx.textBaseline = 'bottom';

  ctx.textAlign = 'left';
  ctx.fillText('BOOTH 35MM', padX, h - padY);

  const label = filterName && filterName.length <= 10
    ? `${filterName.toUpperCase()} \u00B7 ISO 800 \u00B7 1/125`
    : 'ISO 800 \u00B7 f/2.8 \u00B7 1/125';
  ctx.textAlign = 'right';
  ctx.fillText(label, w - padX, h - padY);
  ctx.restore();
}

/**
 * Applies optional 2D Canvas post-processing passes (Floyd-Steinberg dithering,
 * ASCII Terminal reconstruction, VHS Camcorder overlay, Disposable orange date stamp,
 * universal LEAK amber/dust overlay, and toggleable 90s LCD / META telemetry stamp).
 * Guarantees 100% pixel-identical output between live preview and full-res export.
 */
export function applyCanvasPostProcess(
  ctx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  mode: CanvasPostMode | undefined,
  controls: UserControls,
  showDateStamp = true,
  dateStampMode: DateStampMode = 'off',
  leakMode: LeakMode = 'off',
  slotSeed = 0,
  filterName?: string
): void {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  const renderPost = () => {
    if (!mode || mode === 'none' || controls.intensity <= 0) return;

    const alpha = Math.max(0, Math.min(1, controls.intensity / 100));

  if (mode === 'floyd-steinberg') {
    // True Floyd-Steinberg error-diffusion dithering (Thermal Receipt printer)
    // Scale down slightly for authentic thermal dot crispness on high-res exports
    const maxW = Math.min(w, 640);
    const scale = maxW / w;
    const sw = Math.max(1, Math.round(w * scale));
    const sh = Math.max(1, Math.round(h * scale));

    const tmp = document.createElement('canvas');
    tmp.width = sw;
    tmp.height = sh;
    const tctx = tmp.getContext('2d', { willReadFrequently: true });
    if (!tctx) return;
    tctx.drawImage(sourceCanvas, 0, 0, sw, sh);

    const imgData = tctx.getImageData(0, 0, sw, sh);
    const data = imgData.data;
    const gray = new Float32Array(sw * sh);

    for (let i = 0; i < sw * sh; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      // Slight contrast boost for crisp receipt readability
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      gray[i] = Math.max(0, Math.min(255, (y - 128) * 1.18 + 128));
    }

    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const idx = y * sw + x;
        const oldVal = gray[idx];
        const newVal = oldVal < 128 ? 0 : 255;
        const err = oldVal - newVal;
        gray[idx] = newVal;

        if (x + 1 < sw) gray[idx + 1] += err * (7 / 16);
        if (y + 1 < sh) {
          if (x > 0) gray[idx + sw - 1] += err * (3 / 16);
          gray[idx + sw] += err * (5 / 16);
          if (x + 1 < sw) gray[idx + sw + 1] += err * (1 / 16);
        }
      }
    }

    // Warm thermal receipt paper (#F0ECE1) and charcoal thermal ink (#161618)
    for (let i = 0; i < sw * sh; i++) {
      const isPaper = gray[i] > 127;
      data[i * 4] = isPaper ? 240 : 22;
      data[i * 4 + 1] = isPaper ? 236 : 22;
      data[i * 4 + 2] = isPaper ? 225 : 24;
      data[i * 4 + 3] = 255;
    }
    tctx.putImageData(imgData, 0, 0);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, w, h);
    ctx.restore();
    return;
  }

  if (mode === 'ascii') {
    // Crisp monospace ASCII Terminal reconstruction on #0A0A0C
    const chars = ' .:-=+*%#@';
    const cellW = Math.max(6, Math.round(Math.min(w, h) / 76));
    const cellH = Math.round(cellW * 1.48);
    const cols = Math.max(12, Math.floor(w / cellW));
    const rows = Math.max(10, Math.floor(h / cellH));

    const sample = document.createElement('canvas');
    sample.width = cols;
    sample.height = rows;
    const sctx = sample.getContext('2d', { willReadFrequently: true });
    if (!sctx) return;
    sctx.drawImage(sourceCanvas, 0, 0, cols, rows);
    const pixels = sctx.getImageData(0, 0, cols, rows).data;

    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const octx = out.getContext('2d');
    if (!octx) return;

    octx.fillStyle = '#0A0A0C';
    octx.fillRect(0, 0, w, h);
    octx.font = `600 ${Math.max(8, Math.round(cellH * 0.96))}px "JetBrains Mono", monospace`;
    octx.textBaseline = 'top';
    octx.textAlign = 'left';

    const offsetX = (w - cols * cellW) * 0.5;
    const offsetY = (h - rows * cellH) * 0.5;

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        const r = pixels[i];
        const g = pixels[i + 1];
        const b = pixels[i + 2];
        const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        const idx = Math.min(chars.length - 1, Math.floor(lum * chars.length));
        const ch = chars[idx];
        if (ch === ' ') continue;

        // Subtle phosphor green-white terminal luminance
        const cr = Math.round(145 + lum * 100);
        const cg = Math.round(215 + lum * 40);
        const cb = Math.round(165 + lum * 80);
        octx.fillStyle = `rgb(${cr},${cg},${cb})`;
        octx.fillText(ch, offsetX + x * cellW, offsetY + y * cellH);
      }
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(out, 0, 0, w, h);
    ctx.restore();
    return;
  }

  if (mode === 'vhs-overlay') {
    ctx.save();
    ctx.globalAlpha = alpha * 0.92;
    const fontSize = Math.max(12, Math.round(Math.min(w, h) * 0.044));
    const pad = Math.round(fontSize * 0.9);
    ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = Math.max(2, Math.round(fontSize * 0.16));
    ctx.fillStyle = 'rgba(242, 241, 237, 0.95)';

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('PLAY \u25B6', pad, pad);

    ctx.textAlign = 'right';
    ctx.fillText('SP', w - pad, pad);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('0:04:28', pad, h - pad);

    ctx.textAlign = 'right';
    ctx.fillText(formatVhsDate(), w - pad, h - pad);
    ctx.restore();
    return;
  }

  if (mode === 'date-stamp' && showDateStamp && dateStampMode === 'off') {
    drawLcdDateStamp(ctx, w, h, formatFilmDate(), alpha * 0.95);
  }
  };

  renderPost();

  // Procedural analog light leak / dust overlay (burned before outer Booth frames)
  if (leakMode !== 'off') {
    drawAnalogLeak(ctx, w, h, leakMode, slotSeed);
  }

  // Universal toggleable 90s LCD date stamp or editorial META telemetry
  if (dateStampMode === 'meta') {
    drawMetaTelemetry(ctx, w, h, filterName);
  } else if (dateStampMode !== 'off') {
    drawLcdDateStamp(ctx, w, h, formatStampDate(dateStampMode), 0.95);
  }
}
