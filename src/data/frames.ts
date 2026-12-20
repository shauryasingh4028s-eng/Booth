export type PhotographicFrameLayoutId = '4-strip' | 'polaroid';

export interface FrameSlot {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PhotographicFrameLayout {
  file: string;
  src: string;
  width: number;
  height: number;
  slots: FrameSlot[];
}

export interface PhotographicFrameDef {
  id: string;
  label: string;
  category: string;
  layouts: Record<PhotographicFrameLayoutId, PhotographicFrameLayout> | null;
}

const FOUR_STRIP_SLOTS: FrameSlot[] = [
  { x: 0.09, y: 0.0667, w: 0.82, h: 0.1944 },
  { x: 0.09, y: 0.2778, w: 0.82, h: 0.1944 },
  { x: 0.09, y: 0.4889, w: 0.82, h: 0.1944 },
  { x: 0.09, y: 0.7, w: 0.82, h: 0.1944 },
];

const POLAROID_SLOTS: FrameSlot[] = [
  { x: 0.0833, y: 0.0815, w: 0.8333, h: 0.6815 },
];

function createFrameEntry(
  id: string,
  label: string,
  category: string
): PhotographicFrameDef {
  return {
    id,
    label,
    category,
    layouts: {
      '4-strip': {
        file: `4-strip/${id}.png`,
        src: `/booth_frames/frames/4-strip/${id}.png`,
        width: 600,
        height: 1800,
        slots: FOUR_STRIP_SLOTS,
      },
      polaroid: {
        file: `polaroid/${id}.png`,
        src: `/booth_frames/frames/polaroid/${id}.png`,
        width: 1080,
        height: 1350,
        slots: POLAROID_SLOTS,
      },
    },
  };
}

export const CLASSIC_FRAME: PhotographicFrameDef = {
  id: 'classic',
  label: 'CLASSIC',
  category: 'default',
  layouts: null,
};

export const PHOTOGRAPHIC_FRAMES: PhotographicFrameDef[] = [
  CLASSIC_FRAME,
  createFrameEntry('hollywood', 'HOLLYWOOD', 'cinema'),
  createFrameEntry('web-comic', 'WEB COMIC', 'comic'),
  createFrameEntry('kitty-ribbon', 'KITTY RIBBON', 'coquette'),
  createFrameEntry('now-playing', 'NOW PLAYING', 'music'),
  createFrameEntry('old-money', 'OLD MONEY', 'editorial'),
  createFrameEntry('thermal-receipt', 'THERMAL RECEIPT', 'y2k'),
  createFrameEntry('y2k-chrome', 'Y2K CHROME', 'y2k'),
  createFrameEntry('cafe-date', 'CAFE DATE', 'cozy'),
  createFrameEntry('disco-nights', 'DISCO NIGHTS', 'party'),
  createFrameEntry('vintage-lace', 'VINTAGE LACE', 'romantic'),
  createFrameEntry('film-35mm', 'FILM 35MM', 'analog'),
  createFrameEntry('photoism-chic', 'PHOTOISM CHIC', 'minimal'),
];

export const PHOTOGRAPHIC_FRAMES_BY_ID: Record<string, PhotographicFrameDef> =
  Object.fromEntries(PHOTOGRAPHIC_FRAMES.map((f) => [f.id, f]));

const frameImageCache = new Map<string, HTMLImageElement>();
const frameImageInflight = new Map<string, Promise<HTMLImageElement | null>>();

export function getFrameLayout(
  frameId: string,
  layoutId: PhotographicFrameLayoutId
): PhotographicFrameLayout | null {
  const def = PHOTOGRAPHIC_FRAMES_BY_ID[frameId];
  if (!def || !def.layouts) return null;
  return def.layouts[layoutId] ?? null;
}

export function getCachedFrameImage(
  frameId: string,
  layoutId: PhotographicFrameLayoutId
): HTMLImageElement | null {
  const layout = getFrameLayout(frameId, layoutId);
  if (!layout) return null;
  const cached = frameImageCache.get(layout.src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return cached;
  }
  return null;
}

export function loadPhotographicFrameImage(
  frameId: string,
  layoutId: PhotographicFrameLayoutId
): Promise<HTMLImageElement | null> {
  const layout = getFrameLayout(frameId, layoutId);
  if (!layout) return Promise.resolve(null);

  const cached = frameImageCache.get(layout.src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }

  const inflight = frameImageInflight.get(layout.src);
  if (inflight) return inflight;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      frameImageCache.set(layout.src, img);
      frameImageInflight.delete(layout.src);
      resolve(img);
    };
    img.onerror = () => {
      frameImageInflight.delete(layout.src);
      resolve(null);
    };
    img.src = layout.src;
  });

  frameImageInflight.set(layout.src, promise);
  return promise;
}
