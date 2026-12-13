// High-resolution CORS-safe sample portrait (with clean studio fallback)
const SAMPLE_PORTRAIT_URL =
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=1400&q=90';

export interface LoadedSource {
  element: HTMLImageElement | HTMLCanvasElement;
  width: number;
  height: number;
}

export function loadImageFromUrl(url: string, crossOrigin = true): Promise<LoadedSource> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      resolve({
        element: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      });
    };
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = url;
  });
}

export function loadImageFromFile(file: File): Promise<LoadedSource> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        resolve({
          element: img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
        });
      };
      img.onerror = () => reject(new Error('Could not decode image file'));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

function createProceduralFallback(): LoadedSource {
  const w = 1080;
  const h = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Editorial warm-dark studio backdrop
  const bg = ctx.createRadialGradient(w * 0.52, h * 0.36, 80, w * 0.5, h * 0.5, h * 0.72);
  bg.addColorStop(0, '#5B4B44');
  bg.addColorStop(0.5, '#2A2524');
  bg.addColorStop(1, '#0F0F12');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Key studio rim light arc
  const rim = ctx.createRadialGradient(w * 0.74, h * 0.25, 10, w * 0.72, h * 0.28, 420);
  rim.addColorStop(0, 'rgba(255, 196, 148, 0.55)');
  rim.addColorStop(1, 'rgba(255, 196, 148, 0)');
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, w, h);

  // Minimalist geometric bust silhouette
  ctx.fillStyle = '#19171A';
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.92, w * 0.36, h * 0.28, 0, Math.PI, 0, false);
  ctx.lineTo(w * 0.86, h);
  ctx.lineTo(w * 0.14, h);
  ctx.closePath();
  ctx.fill();

  const skin = ctx.createLinearGradient(w * 0.36, h * 0.26, w * 0.66, h * 0.62);
  skin.addColorStop(0, '#E2C3AD');
  skin.addColorStop(0.6, '#C49A80');
  skin.addColorStop(1, '#7A5643');
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.44, w * 0.17, h * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle calibration bars at bottom
  ctx.fillStyle = 'rgba(242,241,237,0.18)';
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('BOOTH // TEST PLATE 01', w * 0.5, h - 64);

  return { element: canvas, width: w, height: h };
}

export async function loadSamplePhoto(): Promise<LoadedSource> {
  try {
    return await loadImageFromUrl(SAMPLE_PORTRAIT_URL, true);
  } catch {
    return createProceduralFallback();
  }
}
