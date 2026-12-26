import { memo, useEffect, useRef, useState } from 'react';
import { MoveDiagonal2, Trash2, X } from 'lucide-react';
import {
  BOOTH_STICKERS,
  BOOTH_STICKERS_BY_ID,
  STICKER_CATEGORIES,
  type StickerCategoryId,
} from '../data/stickers';
import { soundEngine } from '../audio/soundEngine';

export interface PlacedSticker {
  uid: string;
  stickerId: string;
  x: number; // normalized 0..1 center X
  y: number; // normalized 0..1 center Y
  scale: number; // width relative to composite strip width
  rotation: number; // degrees -180..180
}

/**
 * Composites all placed stickers onto an offscreen full-resolution export canvas
 * at their exact normalized (x, y, scale, rotation) coordinates.
 * Guards against missing/corrupt stickers so export never fails or taints canvas.
 */
export async function drawStickersToContext(
  ctx: CanvasRenderingContext2D,
  stickers: PlacedSticker[],
  width: number,
  height: number
): Promise<void> {
  if (stickers.length === 0) return;

  for (const item of stickers) {
    const def = BOOTH_STICKERS_BY_ID[item.stickerId];
    if (!def) continue;

    const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = def.src;
    });

    if (!loaded || loaded.naturalWidth === 0 || loaded.naturalHeight === 0) {
      continue;
    }

    const drawW = Math.max(16, Math.round(width * item.scale));
    const aspect = loaded.naturalHeight / Math.max(1, loaded.naturalWidth);
    const drawH = Math.max(16, Math.round(drawW * aspect));

    ctx.save();
    ctx.translate(item.x * width, item.y * height);
    ctx.rotate((item.rotation * Math.PI) / 180);
    ctx.drawImage(loaded, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    ctx.restore();
  }
}

interface StickerLayerProps {
  stickers: PlacedSticker[];
  selectedUid: string | null;
  editing: boolean;
  onSelect: (uid: string | null) => void;
  onChange: (uid: string, patch: Partial<PlacedSticker>) => void;
  onDelete: (uid: string) => void;
}

function clampScale(s: number): number {
  return Math.max(0.06, Math.min(2.2, s));
}

function normalizeDeg(deg: number): number {
  let d = deg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

export function StickerLayer({
  stickers,
  selectedUid,
  editing,
  onSelect,
  onChange,
  onDelete,
}: StickerLayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});

  const dragRef = useRef<{
    mode: 'move' | 'transform';
    uid: string;
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
    centerX: number;
    centerY: number;
    startDist: number;
    startAngle: number;
    baseScale: number;
    baseRotation: number;
  } | null>(null);

  const pinchRef = useRef<{
    uid: string;
    startDist: number;
    startAngle: number;
    baseScale: number;
    baseRotation: number;
  } | null>(null);

  useEffect(() => {
    if (!editing || !selectedUid) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        soundEngine.playTick();
        onDelete(selectedUid);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, selectedUid, onDelete]);

  const handleBackdropDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editing) return;
    if (e.target === e.currentTarget) {
      onSelect(null);
    }
  };

  const startMove = (e: React.PointerEvent, item: PlacedSticker) => {
    if (!editing) return;
    e.stopPropagation();
    onSelect(item.uid);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'move',
      uid: item.uid,
      startX: e.clientX,
      startY: e.clientY,
      baseX: item.x,
      baseY: item.y,
      centerX: 0,
      centerY: 0,
      startDist: 1,
      startAngle: 0,
      baseScale: item.scale,
      baseRotation: item.rotation,
    };
  };

  const startTransform = (e: React.PointerEvent, item: PlacedSticker) => {
    if (!editing || !containerRef.current) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = containerRef.current.getBoundingClientRect();
    const cx = rect.left + item.x * rect.width;
    const cy = rect.top + item.y * rect.height;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    dragRef.current = {
      mode: 'transform',
      uid: item.uid,
      startX: e.clientX,
      startY: e.clientY,
      baseX: item.x,
      baseY: item.y,
      centerX: cx,
      centerY: cy,
      startDist: Math.max(10, Math.hypot(dx, dy)),
      startAngle: (Math.atan2(dy, dx) * 180) / Math.PI,
      baseScale: item.scale,
      baseRotation: item.rotation,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || !containerRef.current) return;
    e.stopPropagation();
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    if (d.mode === 'move') {
      const nx = Math.max(0.02, Math.min(0.98, d.baseX + (e.clientX - d.startX) / rect.width));
      const ny = Math.max(0.02, Math.min(0.98, d.baseY + (e.clientY - d.startY) / rect.height));
      onChange(d.uid, { x: nx, y: ny });
    } else {
      const dx = e.clientX - d.centerX;
      const dy = e.clientY - d.centerY;
      const dist = Math.max(10, Math.hypot(dx, dy));
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      const nextScale = clampScale(d.baseScale * (dist / d.startDist));
      const nextRot = normalizeDeg(d.baseRotation + (angle - d.startAngle));
      onChange(d.uid, { scale: nextScale, rotation: nextRot });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleTouchStart = (e: React.TouchEvent, item: PlacedSticker) => {
    if (!editing || e.touches.length !== 2) return;
    e.stopPropagation();
    const t0 = e.touches[0];
    const t1 = e.touches[1];
    const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
    const angle = (Math.atan2(t1.clientY - t0.clientY, t1.clientX - t0.clientX) * 180) / Math.PI;
    pinchRef.current = {
      uid: item.uid,
      startDist: dist,
      startAngle: angle,
      baseScale: item.scale,
      baseRotation: item.rotation,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const p = pinchRef.current;
    if (!editing || !p || e.touches.length !== 2) return;
    e.stopPropagation();
    const t0 = e.touches[0];
    const t1 = e.touches[1];
    const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
    const angle = (Math.atan2(t1.clientY - t0.clientY, t1.clientX - t0.clientX) * 180) / Math.PI;
    onChange(p.uid, {
      scale: clampScale(p.baseScale * (dist / p.startDist)),
      rotation: normalizeDeg(p.baseRotation + (angle - p.startAngle)),
    });
  };

  const handleTouchEnd = () => {
    pinchRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent, item: PlacedSticker) => {
    if (!editing || selectedUid !== item.uid) return;
    e.preventDefault();
    e.stopPropagation();
    const factor = e.deltaY < 0 ? 1.07 : 0.93;
    onChange(item.uid, { scale: clampScale(item.scale * factor) });
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handleBackdropDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`absolute inset-0 overflow-hidden ${
        editing ? 'pointer-events-auto touch-none' : 'pointer-events-none'
      }`}
    >
      {stickers.map((item) => {
        const def = BOOTH_STICKERS_BY_ID[item.stickerId];
        if (!def || brokenIds[def.id]) return null;

        const isSelected = editing && selectedUid === item.uid;
        return (
          <div
            key={item.uid}
            onPointerDown={(e) => startMove(e, item)}
            onTouchStart={(e) => handleTouchStart(e, item)}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onWheel={(e) => handleWheel(e, item)}
            style={{
              left: `${item.x * 100}%`,
              top: `${item.y * 100}%`,
              width: `${item.scale * 100}%`,
              transform: `translate(-50%, -50%) rotate(${item.rotation}deg)`,
            }}
            className={`absolute select-none ${
              editing ? 'cursor-grab active:cursor-grabbing touch-none' : ''
            } ${
              isSelected
                ? 'border border-dashed border-[#FF4D00] p-0.5'
                : 'border border-transparent'
            }`}
          >
            <img
              src={def.src}
              alt={def.label}
              crossOrigin="anonymous"
              draggable={false}
              onError={() => setBrokenIds((prev) => ({ ...prev, [def.id]: true }))}
              className="w-full h-auto block pointer-events-none"
            />

            {isSelected && (
              <>
                <button
                  type="button"
                  aria-label={`Remove ${def.label} sticker`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    soundEngine.playTick();
                    onDelete(item.uid);
                  }}
                  className="absolute -top-2.5 -left-2.5 w-5 h-5 rounded-full bg-[#FF4D00] border border-[#0B0B0C] text-[#0B0B0C] flex items-center justify-center cursor-pointer z-10"
                >
                  <X size={10} strokeWidth={2.2} />
                </button>

                <div
                  role="slider"
                  aria-label="Resize and rotate sticker"
                  aria-valuenow={Math.round(item.scale * 100)}
                  onPointerDown={(e) => startTransform(e, item)}
                  className="absolute -bottom-2.5 -right-2.5 w-5 h-5 rounded-full bg-[#F2F1ED] border border-[#0B0B0C] text-[#0B0B0C] flex items-center justify-center cursor-nwse-resize z-10"
                >
                  <MoveDiagonal2 size={10} strokeWidth={2} />
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface StickerTrayProps {
  onAddSticker: (stickerId: string, defaultScale?: number) => void;
  hasStickers?: boolean;
  onClearStickers?: () => void;
}

export const StickerTray = memo(function StickerTray({
  onAddSticker,
  hasStickers = false,
  onClearStickers,
}: StickerTrayProps) {
  const [category, setCategory] = useState<'all' | StickerCategoryId>('all');
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});

  const items =
    category === 'all'
      ? BOOTH_STICKERS
      : BOOTH_STICKERS.filter((s) => s.category === category);

  return (
    <div className="w-full max-w-2xl bg-[#161618] border border-white/[0.09] rounded-lg overflow-hidden machined-surface animate-tray-enter">
      {/* Category Pills + Optional CLEAR */}
      <div className="px-3 py-1.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {STICKER_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  soundEngine.playTick();
                  setCategory(cat.id);
                }}
                className={`px-2 py-0.5 rounded-[2px] text-[9px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'bg-[#FF4D00] text-[#0B0B0C] font-semibold'
                    : 'text-[#7A7A82] hover:text-[#F2F1ED]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {hasStickers && onClearStickers && (
          <button
            type="button"
            onClick={() => {
              soundEngine.playTick();
              onClearStickers();
            }}
            className="shrink-0 flex items-center gap-1 text-[9px] font-mono tracking-[0.12em] uppercase text-[#7A7A82] hover:text-[#FF4D00] transition-colors cursor-pointer"
          >
            <Trash2 size={10} strokeWidth={1.5} />
            <span>CLEAR</span>
          </button>
        )}
      </div>

      {/* Single-Row Horizontally Scrollable Filmstrip Drawer */}
      <div className="px-3 py-2 flex items-center gap-2 overflow-x-auto booth-scroll overscroll-x-contain">
        {items.map((def) => {
          if (brokenIds[def.id]) return null;
          return (
            <button
              key={def.id}
              type="button"
              title={def.label}
              aria-label={`Add ${def.label} sticker`}
              onClick={() => {
                soundEngine.playStickerDrop();
                onAddSticker(def.id, def.defaultScale);
              }}
              className="shrink-0 w-16 h-12 p-1.5 rounded-lg bg-[#202024] border border-white/[0.09] hover:border-[#FF4D00] transition-colors flex flex-col items-center justify-center gap-0.5 cursor-pointer"
            >
              <img
                src={def.src}
                alt={def.label}
                crossOrigin="anonymous"
                draggable={false}
                onError={() => setBrokenIds((prev) => ({ ...prev, [def.id]: true }))}
                className="max-w-[48px] max-h-[28px] object-contain pointer-events-none"
              />
              <span className="w-full truncate text-center text-[7px] font-mono tracking-[0.06em] text-[#7A7A82]">
                {def.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
});
