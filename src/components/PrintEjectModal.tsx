import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  Download,
  Film,
  Frame,
  PenTool,
  RotateCcw,
  Share2,
  Sparkles,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import { type ExportArtifact } from '../engine/exportPipeline';
import { shareOrCopyBlob } from '../utils/share';
import { downloadBlob, isIosDevice, savePrintToGallery, canvasToPngBlob } from '../utils/savePrint';
import {
  CaptionTray,
  drawPrintCaptionToContext,
  getCaptionPlacement,
  type CaptionLayoutKind,
  type CaptionTone,
} from '../utils/caption';
import { soundEngine } from '../audio/soundEngine';
import type { DateStampMode } from '../frames/types';
import type { PhotographicFrameLayoutId } from '../data/frames';
import { FrameTray } from './FrameTray';
import {
  drawStickersToContext,
  StickerLayer,
  StickerTray,
  type PlacedSticker,
} from './StickerLayer';

interface InkPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

interface InkStroke {
  color: string;
  points: InkPoint[];
}

const INK_SWATCHES = [
  { id: 'white', label: 'Grease White', color: '#F2F1ED' },
  { id: 'orange', label: 'Signal Orange', color: '#FF4D00' },
  { id: 'black', label: 'Sharpie Black', color: '#111111' },
];

function drawStrokesToContext(
  ctx: CanvasRenderingContext2D,
  strokes: InkStroke[],
  width: number,
  height: number
): void {
  const lineWidth = Math.max(2, width * 0.0045);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = lineWidth;

  for (const stroke of strokes) {
    const pts = stroke.points;
    if (pts.length === 0) continue;

    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x * width, pts[0].y * height, lineWidth * 0.5, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x * width, pts[0].y * height);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = ((pts[i].x + pts[i + 1].x) * 0.5) * width;
      const my = ((pts[i].y + pts[i + 1].y) * 0.5) * height;
      ctx.quadraticCurveTo(pts[i].x * width, pts[i].y * height, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * width, last.y * height);
    ctx.stroke();
  }
  ctx.restore();
}

interface PrintEjectModalProps {
  artifact: ExportArtifact | null;
  initialStickers?: PlacedSticker[];
  onStickersChange?: (next: PlacedSticker[]) => void;
  photoFrameLayout?: PhotographicFrameLayoutId | null;
  selectedPhotoFrameId?: string;
  onSelectPhotoFrame?: (frameId: string) => void;
  dateStampMode?: DateStampMode;
  onCycleDateStamp?: () => void;
  captionLayout?: CaptionLayoutKind | null;
  captionTone?: CaptionTone;
  caption?: string;
  onCaptionChange?: (next: string) => void;
  canExportGif?: boolean;
  onExportGif?: () => Promise<Blob | null>;
  onToolInteract?: () => void;
  onDownload: (overrideArtifact?: ExportArtifact) => void;
  onRetake?: () => void;
  onClose: () => void;
}

const MAX_TILT = 14;

function getDateStampText(mode: DateStampMode): string {
  if (mode === 'off' || mode === 'meta') return '';
  const now = new Date();
  const yy = mode === '98' ? '98' : String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `'${yy} ${mm} ${dd}`;
}

export function PrintEjectModal({
  artifact,
  initialStickers,
  onStickersChange,
  photoFrameLayout = null,
  selectedPhotoFrameId = 'classic',
  onSelectPhotoFrame,
  dateStampMode = 'off',
  onCycleDateStamp,
  captionLayout = null,
  captionTone = 'dark',
  caption = '',
  onCaptionChange,
  canExportGif = false,
  onExportGif,
  onToolInteract,
  onDownload,
  onRetake,
  onClose,
}: PrintEjectModalProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const targetRef = useRef({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const currentRef = useRef({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const drawingRef = useRef<InkStroke | null>(null);
  const wasOpenRef = useRef(false);

  const [inkMode, setInkMode] = useState(false);
  const [inkColor, setInkColor] = useState(INK_SWATCHES[0].color);
  const [strokes, setStrokes] = useState<InkStroke[]>([]);

  const [stickerMode, setStickerMode] = useState(false);
  const [frameMode, setFrameMode] = useState(false);
  const [captionMode, setCaptionMode] = useState(false);
  const [captionFocused, setCaptionFocused] = useState(false);
  const [stickers, setStickers] = useState<PlacedSticker[]>([]);
  const [selectedStickerUid, setSelectedStickerUid] = useState<string | null>(null);
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'saved'>('idle');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [gifEncoding, setGifEncoding] = useState(false);
  const [compositedPreviewUrl, setCompositedPreviewUrl] = useState<string | null>(null);
  const compositedUrlRef = useRef<string | null>(null);

  const tiltPaused = inkMode || stickerMode || frameMode || captionFocused;

  // Reset editor state when modal opens/closes (but preserve state when switching frames in-place)
  useEffect(() => {
    const isOpen = Boolean(artifact);
    if (isOpen && !wasOpenRef.current) {
      setInkMode(false);
      setStrokes([]);
      drawingRef.current = null;
      setStickerMode(false);
      setFrameMode(false);
      setCaptionMode(false);
      setCaptionFocused(false);
      setStickers(initialStickers ?? []);
      setSelectedStickerUid(null);
      setShareStatus('idle');
      setSaveStatus('idle');
      setGifEncoding(false);
    } else if (!isOpen) {
      setInkMode(false);
      setStrokes([]);
      drawingRef.current = null;
      setStickerMode(false);
      setFrameMode(false);
      setCaptionMode(false);
      setCaptionFocused(false);
      setSelectedStickerUid(null);
      setShareStatus('idle');
      setSaveStatus('idle');
      setGifEncoding(false);
    }
    wasOpenRef.current = isOpen;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(artifact)]);

  // Close on Escape (deselects sticker first if one is selected)
  useEffect(() => {
    if (!artifact) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedStickerUid) {
          setSelectedStickerUid(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [artifact, selectedStickerUid, onClose]);

  // Redraw ink overlay canvas whenever strokes or image dimensions change
  const redrawInkCanvas = useCallback(
    (activeStroke?: InkStroke | null) => {
      const canvas = inkCanvasRef.current;
      const img = imgRef.current;
      if (!canvas || !img) return;
      const rect = img.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.max(1, Math.round(rect.width * dpr));
      const ch = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, cw, ch);
      const all = activeStroke ? [...strokes, activeStroke] : strokes;
      drawStrokesToContext(ctx, all, cw, ch);
    },
    [strokes]
  );

  useEffect(() => {
    if (!artifact) return;
    redrawInkCanvas();
    const onResize = () => redrawInkCanvas();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [artifact, strokes, redrawInkCanvas]);

  // Smooth GPU-accelerated 3D tilt loop using direct CSS custom properties (zero re-renders)
  useEffect(() => {
    if (!artifact) return;

    const applyVars = () => {
      const el = cardRef.current;
      if (el) {
        const cur = currentRef.current;
        const tgt = targetRef.current;
        cur.rx += (tgt.rx - cur.rx) * 0.14;
        cur.ry += (tgt.ry - cur.ry) * 0.14;
        cur.gx += (tgt.gx - cur.gx) * 0.14;
        cur.gy += (tgt.gy - cur.gy) * 0.14;
        el.style.setProperty('--rx', `${cur.rx.toFixed(2)}deg`);
        el.style.setProperty('--ry', `${cur.ry.toFixed(2)}deg`);
        el.style.setProperty('--gx', `${cur.gx.toFixed(1)}%`);
        el.style.setProperty('--gy', `${cur.gy.toFixed(1)}%`);
      }
      rafRef.current = requestAnimationFrame(applyVars);
    };

    rafRef.current = requestAnimationFrame(applyVars);

    // Optional passive gyroscope tilt on mobile devices (paused while INK or STICKERS is active)
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (tiltPaused) return;
      if (e.gamma === null || e.beta === null) return;
      const ry = Math.max(-MAX_TILT, Math.min(MAX_TILT, e.gamma * 0.45));
      const rx = Math.max(-MAX_TILT, Math.min(MAX_TILT, (e.beta - 45) * -0.35));
      targetRef.current = {
        rx,
        ry,
        gx: 50 + (ry / MAX_TILT) * 35,
        gy: 50 - (rx / MAX_TILT) * 35,
      };
    };

    if (typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
      window.addEventListener('deviceorientation', onOrientation);
    }

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
        window.removeEventListener('deviceorientation', onOrientation);
      }
    };
  }, [artifact, tiltPaused]);

  // Ease card flat immediately when entering INK or STICKERS mode
  useEffect(() => {
    if (tiltPaused) {
      targetRef.current = { rx: 0, ry: 0, gx: 50, gy: 50 };
    }
  }, [tiltPaused]);

  const buildCompositedArtifact = useCallback(async (): Promise<ExportArtifact | null> => {
    if (!artifact) return null;
    const stampText = getDateStampText(dateStampMode);
    const trimmedCaption = captionLayout ? caption.trim().toUpperCase() : '';
    if (strokes.length === 0 && stickers.length === 0 && !stampText && !trimmedCaption) {
      return artifact;
    }

    try {
      // Composite CAPTION underneath DRAW strokes & vector STICKERS, then DATE stamp
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Failed to load print for composite'));
        img.src = artifact.objectUrl;
      });

      const out = document.createElement('canvas');
      out.width = Math.max(1, artifact.width || img.naturalWidth || 1);
      out.height = Math.max(1, artifact.height || img.naturalHeight || 1);
      const ctx = out.getContext('2d');
      if (!ctx) return artifact;

      ctx.drawImage(img, 0, 0, out.width, out.height);
      if (trimmedCaption && captionLayout) {
        drawPrintCaptionToContext(
          ctx,
          trimmedCaption,
          out.width,
          out.height,
          captionLayout,
          captionTone
        );
      }
      if (strokes.length > 0) {
        drawStrokesToContext(ctx, strokes, out.width, out.height);
      }
      if (stickers.length > 0) {
        await drawStickersToContext(ctx, stickers, out.width, out.height);
      }
      if (stampText) {
        ctx.save();
        const fontSize = Math.max(12, Math.round(out.width * 0.026));
        const padX = Math.round(out.width * 0.038);
        const padY = Math.round(
          out.height * (trimmedCaption && captionLayout === '4-cut' ? 0.016 : 0.038)
        );
        ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.shadowColor = 'rgba(255, 90, 0, 0.65)';
        ctx.shadowBlur = Math.max(6, Math.round(fontSize * 0.42));
        ctx.fillStyle = '#FF6B1A';
        ctx.fillText(stampText, out.width - padX, out.height - padY);
        ctx.restore();
      }

      const blob = await canvasToPngBlob(out);
      if (!blob) return artifact;

      return {
        ...artifact,
        blob,
        objectUrl: artifact.objectUrl,
      };
    } catch (err) {
      console.error('buildCompositedArtifact failed:', err);
      return artifact;
    }
  }, [artifact, dateStampMode, captionLayout, caption, captionTone, strokes, stickers]);

  // Keep a live composited Object URL for mobile long-press "Save Image" parity
  useEffect(() => {
    if (!artifact) {
      if (compositedUrlRef.current) {
        URL.revokeObjectURL(compositedUrlRef.current);
        compositedUrlRef.current = null;
      }
      setCompositedPreviewUrl(null);
      return;
    }

    const hasEdits =
      strokes.length > 0 ||
      stickers.length > 0 ||
      (dateStampMode !== 'off' && dateStampMode !== 'meta') ||
      (Boolean(captionLayout) && caption.trim().length > 0);

    if (!hasEdits) {
      if (compositedUrlRef.current) {
        URL.revokeObjectURL(compositedUrlRef.current);
        compositedUrlRef.current = null;
      }
      setCompositedPreviewUrl(null);
      return;
    }

    let cancelled = false;
    const id = window.setTimeout(async () => {
      try {
        const res = await buildCompositedArtifact();
        if (cancelled || !res?.blob) return;
        const url = URL.createObjectURL(res.blob);
        if (compositedUrlRef.current) {
          URL.revokeObjectURL(compositedUrlRef.current);
        }
        compositedUrlRef.current = url;
        setCompositedPreviewUrl(url);
      } catch {
        // ignore preview composite errors
      }
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [artifact, strokes, stickers, dateStampMode, caption, captionLayout, buildCompositedArtifact]);

  if (!artifact) return null;

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tiltPaused) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    targetRef.current = {
      rx: (0.5 - ny) * MAX_TILT * 2,
      ry: (nx - 0.5) * MAX_TILT * 2,
      gx: nx * 100,
      gy: ny * 100,
    };
  };

  const handleStagePointerLeave = () => {
    if (tiltPaused) return;
    targetRef.current = { rx: 0, ry: 0, gx: 50, gy: 50 };
  };

  const handleAddSticker = (stickerId: string, defaultScale = 0.18) => {
    const uid = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const offsetX = (Math.random() - 0.5) * 0.1;
    const offsetY = (Math.random() - 0.5) * 0.1;
    const rot = Math.round((Math.random() - 0.5) * 10);
    const newItem: PlacedSticker = {
      uid,
      stickerId,
      x: 0.5 + offsetX,
      y: 0.5 + offsetY,
      scale: defaultScale,
      rotation: rot,
    };
    setStickers((prev) => {
      const next = [...prev, newItem];
      onStickersChange?.(next);
      return next;
    });
    setSelectedStickerUid(uid);
  };

  const handleUpdateSticker = (uid: string, patch: Partial<PlacedSticker>) => {
    setStickers((prev) => {
      const next = prev.map((item) => (item.uid === uid ? { ...item, ...patch } : item));
      onStickersChange?.(next);
      return next;
    });
  };

  const handleDeleteSticker = (uid: string) => {
    setStickers((prev) => {
      const next = prev.filter((item) => item.uid !== uid);
      onStickersChange?.(next);
      return next;
    });
    setSelectedStickerUid((prev) => (prev === uid ? null : prev));
  };

  // Freehand marker handlers on normalized 0..1 coordinates
  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): InkPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handleInkDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!inkMode) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const stroke: InkStroke = { color: inkColor, points: [getNormalizedPoint(e)] };
    drawingRef.current = stroke;
    redrawInkCanvas(stroke);
  };

  const handleInkMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const stroke = drawingRef.current;
    if (!inkMode || !stroke) return;
    e.stopPropagation();
    stroke.points.push(getNormalizedPoint(e));
    redrawInkCanvas(stroke);
  };

  const handleInkUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const stroke = drawingRef.current;
    if (!stroke) return;
    e.stopPropagation();
    drawingRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setStrokes((prev) => [...prev, stroke]);
  };

  const showSaveFeedback = (status: 'saved' | 'error') => {
    setSaveStatus(status);
    window.setTimeout(() => setSaveStatus('idle'), status === 'error' ? 2800 : 1500);
  };

  const handleDownloadClick = async () => {
    try {
      const composited = await buildCompositedArtifact();
      if (!composited) {
        showSaveFeedback('error');
        return;
      }
      onDownload(composited);
      showSaveFeedback('saved');
    } catch (err) {
      console.error('Desktop SAVE failed:', err);
      showSaveFeedback('error');
    }
  };

  const handleMobileSaveToPhotos = async () => {
    soundEngine.playTick();
    onToolInteract?.();
    try {
      const composited = await buildCompositedArtifact();
      if (!composited?.blob) {
        showSaveFeedback('error');
        return;
      }
      const res = await savePrintToGallery(
        composited.blob,
        composited.filename || `booth-print-${Date.now()}.png`
      );
      if (res === 'failed') {
        showSaveFeedback('error');
      } else if (res !== 'aborted') {
        showSaveFeedback('saved');
      }
    } catch (err) {
      console.error('Mobile SAVE TO PHOTOS failed:', err);
      showSaveFeedback('error');
    }
  };

  const handleMobileSecondaryExport = async () => {
    soundEngine.playTick();
    onToolInteract?.();
    try {
      const composited = await buildCompositedArtifact();
      if (!composited?.blob) {
        showSaveFeedback('error');
        return;
      }
      if (isIosDevice()) {
        downloadBlob(
          composited.blob,
          composited.filename || `booth-print-${Date.now()}.png`
        );
        showSaveFeedback('saved');
        return;
      }
      const res = await shareOrCopyBlob(
        composited.blob,
        composited.filename || 'booth-print.png',
        'image/png'
      );
      if (res === 'copied' || res === 'saved') {
        setShareStatus(res);
        setTimeout(() => setShareStatus('idle'), 1800);
      } else if (res === 'failed') {
        showSaveFeedback('error');
      }
    } catch (err) {
      console.error('Mobile secondary export failed:', err);
      showSaveFeedback('error');
    }
  };

  const handleShareClick = async () => {
    soundEngine.playTick();
    try {
      const composited = await buildCompositedArtifact();
      if (!composited?.blob) {
        showSaveFeedback('error');
        return;
      }
      const res = await shareOrCopyBlob(
        composited.blob,
        composited.filename || 'booth-print.png',
        'image/png'
      );
      if (res === 'copied' || res === 'saved') {
        setShareStatus(res);
        setTimeout(() => setShareStatus('idle'), 1800);
      } else if (res === 'failed') {
        showSaveFeedback('error');
      }
    } catch (err) {
      console.error('SHARE failed:', err);
      showSaveFeedback('error');
    }
  };

  const handleGifClick = async () => {
    if (!onExportGif || gifEncoding) return;
    soundEngine.playTick();
    setGifEncoding(true);
    try {
      const gifBlob = await onExportGif();
      if (gifBlob) {
        await shareOrCopyBlob(gifBlob, 'booth-loop.gif', 'image/gif');
      }
    } catch (err) {
      console.error('GIF export failed:', err);
      showSaveFeedback('error');
    } finally {
      setGifEncoding(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Developed print preview"
      onClick={onClose}
      className="fixed inset-0 bg-[#0B0B0C]/92 backdrop-blur-md z-50 flex flex-col items-center justify-between py-3 md:py-5 px-3 md:px-4 select-none overflow-hidden pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      {/* Mobile-only Top Bar (2 items max: RETAKE on left, GIF on right if 4 frames) */}
      <div
        className="md:hidden w-full flex items-center justify-between gap-2 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {onRetake ? (
          <button
            type="button"
            onClick={() => {
              soundEngine.playRetake();
              setInkMode(false);
              setStickerMode(false);
              setFrameMode(false);
              setCaptionMode(false);
              setCaptionFocused(false);
              setStrokes([]);
              setStickers([]);
              setSelectedStickerUid(null);
              onRetake();
            }}
            className="h-9 px-3 flex items-center gap-1.5 rounded-[4px] bg-[#141416] border border-white/[0.12] text-[#F2F1ED] text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer"
          >
            <RotateCcw size={12} strokeWidth={1.5} />
            <span>RETAKE</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3 rounded-[4px] bg-[#141416] border border-white/[0.12] text-[#F2F1ED] text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer"
          >
            CLOSE
          </button>
        )}

        {canExportGif && onExportGif ? (
          <button
            type="button"
            onClick={handleGifClick}
            disabled={gifEncoding}
            className={`h-9 px-3 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer ${
              gifEncoding
                ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#FF4D00]'
                : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED]'
            }`}
          >
            <Film size={12} strokeWidth={1.5} />
            <span>{gifEncoding ? 'ENCODING...' : 'GIF'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3 rounded-[4px] bg-[#141416] border border-white/[0.12] text-[#7A7A82] text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer"
          >
            DONE
          </button>
        )}
      </div>

      {/* Desktop Top minimal spec readout */}
      <div className="hidden md:block pointer-events-none text-[10px] font-mono tracking-[0.14em] uppercase text-[#7A7A82]">
        {inkMode
          ? 'DRAW MODE // DRAW ON PRINT'
          : stickerMode
            ? 'STICKER STUDIO // TAP TO PLACE · DRAG TO MOVE'
            : frameMode
              ? 'FRAME STUDIO // SELECT BORDER'
              : `PRINT READY // ${artifact.width} × ${artifact.height}`}
      </div>

      {/* Center 3D Ejected Print Stage */}
      <div
        className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden py-3"
        style={{ perspective: '1100px' }}
        onClick={(e) => e.stopPropagation()}
        onPointerMove={handleStagePointerMove}
        onPointerLeave={handleStagePointerLeave}
      >
        <div className="animate-print-eject max-h-full max-w-full flex items-center justify-center">
          <div
            ref={cardRef}
            className="relative max-h-[62dvh] max-w-[86vw] sm:max-w-[70vw] rounded-[2px] overflow-hidden will-change-transform"
            style={
              selectedPhotoFrameId !== 'classic'
                ? {
                    transform: 'rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg))',
                    transformStyle: 'preserve-3d',
                    filter: 'drop-shadow(0 24px 48px rgba(0,0,0,0.78))',
                  }
                : {
                    transform: 'rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg))',
                    transformStyle: 'preserve-3d',
                    boxShadow: '0 28px 60px rgba(0,0,0,0.75)',
                  }
            }
          >
            <img
              ref={imgRef}
              src={!inkMode && !stickerMode ? (compositedPreviewUrl ?? artifact.objectUrl) : artifact.objectUrl}
              alt="Developed Booth print"
              draggable={false}
              onLoad={() => redrawInkCanvas()}
              style={{ WebkitTouchCallout: 'default' }}
              className="block max-h-[54dvh] md:max-h-[62dvh] max-w-[86vw] sm:max-w-[70vw] w-auto h-auto object-contain"
            />

            {/* Live CAPTION preview overlay (underneath DRAW strokes & STICKERS) */}
            {captionLayout && caption.trim().length > 0 && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-[86%] text-center font-mono font-medium uppercase tracking-wider truncate ${
                  captionTone === 'dark' ? 'text-[#1A1A1C]' : 'text-[#F2F1ED]'
                } ${
                  captionLayout === '4-cut'
                    ? 'text-[clamp(9px,1.5vw,13px)]'
                    : 'text-[clamp(10px,2vw,15px)]'
                }`}
                style={{
                  bottom: `${getCaptionPlacement(captionLayout).bottomPct}%`,
                }}
              >
                {caption.trim()}
              </div>
            )}

            {/* Resolution-independent freehand INK canvas overlay */}
            <canvas
              ref={inkCanvasRef}
              onPointerDown={handleInkDown}
              onPointerMove={handleInkMove}
              onPointerUp={handleInkUp}
              onPointerCancel={handleInkUp}
              className={`absolute inset-0 w-full h-full ${
                inkMode ? 'cursor-crosshair touch-none pointer-events-auto' : 'pointer-events-none'
              }`}
            />

            {/* Curated Couple & Darkroom Vector Sticker Layer */}
            <StickerLayer
              stickers={stickers}
              selectedUid={selectedStickerUid}
              editing={stickerMode}
              onSelect={setSelectedStickerUid}
              onChange={handleUpdateSticker}
              onDelete={handleDeleteSticker}
            />

            {/* Live DATE preview overlay when toggled in review bar */}
            {dateStampMode !== 'off' && dateStampMode !== 'meta' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-[3.8%] font-mono font-semibold text-[#FF6B1A] text-[clamp(10px,2.2vw,16px)] tracking-[0.06em]"
                style={{
                  bottom:
                    captionLayout === '4-cut' && caption.trim().length > 0 ? '1.6%' : '3.6%',
                  textShadow: '0 0 8px rgba(255,90,0,0.65)',
                }}
              >
                {getDateStampText(dateStampMode)}
              </div>
            )}

            {/* Dynamic specular paper sheen tracking tilt (hidden while editing INK or STICKERS) */}
            {!tiltPaused && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 mix-blend-screen"
                style={{
                  background:
                    'radial-gradient(circle at var(--gx, 50%) var(--gy, 50%), rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.06) 36%, rgba(255,255,255,0) 70%)',
                  opacity: 0.65,
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Mobile subtle long-press / status hint */}
      <p
        className={`md:hidden pointer-events-none text-[9px] font-mono tracking-[0.14em] uppercase -mt-1 mb-1 ${
          saveStatus === 'error'
            ? 'text-[#FF4D00]'
            : saveStatus === 'saved'
              ? 'text-[#F2F1ED]'
              : 'text-[#7A7A82]'
        }`}
      >
        {saveStatus === 'error'
          ? 'SAVE FAILED — TRY LONG-PRESS'
          : saveStatus === 'saved'
            ? 'SAVED'
            : 'TAP SAVE OR LONG-PRESS PRINT'}
      </p>

      {/* Bottom Pen / Sticker Tray + Action Bar */}
      <div
        className="w-full flex flex-col items-center gap-2.5 md:gap-3 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {captionMode && captionLayout && onCaptionChange && (
          <CaptionTray
            value={caption}
            onChange={onCaptionChange}
            onDone={() => setCaptionMode(false)}
            onFocusChange={setCaptionFocused}
          />
        )}

        {frameMode && photoFrameLayout && onSelectPhotoFrame && (
          <FrameTray
            layoutId={photoFrameLayout}
            selectedFrameId={selectedPhotoFrameId}
            onSelectFrame={onSelectPhotoFrame}
          />
        )}

        {stickerMode && (
          <StickerTray
            onAddSticker={handleAddSticker}
            hasStickers={stickers.length > 0}
            onClearStickers={() => {
              setStickers([]);
              setSelectedStickerUid(null);
              onStickersChange?.([]);
            }}
          />
        )}

        {inkMode && (
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-[#141416] border border-white/[0.12] machined-surface animate-tray-enter">
            <div className="flex items-center gap-2">
              {INK_SWATCHES.map((swatch) => {
                const active = inkColor === swatch.color;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    title={swatch.label}
                    aria-label={swatch.label}
                    onClick={() => {
                      soundEngine.playTick();
                      setInkColor(swatch.color);
                    }}
                    className={`w-[18px] h-[18px] rounded-full border transition-transform cursor-pointer ${
                      active
                        ? 'scale-110 ring-2 ring-[#FF4D00] ring-offset-1 ring-offset-[#141416] border-white/40'
                        : 'border-white/25 hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.color }}
                  />
                );
              })}
            </div>

            <span className="w-px h-3.5 bg-white/12" aria-hidden="true" />

            <button
              type="button"
              disabled={strokes.length === 0}
              onClick={() => {
                soundEngine.playTick();
                setStrokes((prev) => prev.slice(0, -1));
              }}
              aria-label="Undo last stroke"
              className={`flex items-center gap-1 text-[9px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer ${
                strokes.length > 0
                  ? 'text-[#F2F1ED] hover:text-[#FF4D00]'
                  : 'text-[#7A7A82]/40 cursor-not-allowed'
              }`}
            >
              <Undo2 size={12} strokeWidth={1.5} />
              <span>UNDO</span>
            </button>

            <button
              type="button"
              disabled={strokes.length === 0}
              onClick={() => {
                soundEngine.playTick();
                setStrokes([]);
              }}
              aria-label="Clear all strokes"
              className={`flex items-center gap-1 text-[9px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer ${
                strokes.length > 0
                  ? 'text-[#F2F1ED] hover:text-[#FF4D00]'
                  : 'text-[#7A7A82]/40 cursor-not-allowed'
              }`}
            >
              <Trash2 size={12} strokeWidth={1.5} />
              <span>CLEAR</span>
            </button>
          </div>
        )}

        {/* Mobile-only 2-Row Darkroom Dock (< 768px) */}
        <div
          data-tour="print-tools"
          onClick={() => onToolInteract?.()}
          className="md:hidden w-full flex flex-col gap-2"
        >
          {/* Row 1: Horizontally Scrollable Edit Strip */}
          <div className="w-full flex items-center gap-1.5 flex-nowrap overflow-x-auto no-scrollbar overscroll-x-contain">
            {photoFrameLayout && onSelectPhotoFrame && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playTick();
                  setInkMode(false);
                  setStickerMode(false);
                  setCaptionMode(false);
                  setSelectedStickerUid(null);
                  setFrameMode((prev) => !prev);
                }}
                className={`shrink-0 min-h-[38px] px-3 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer ${
                  frameMode || selectedPhotoFrameId !== 'classic'
                    ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                    : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED]'
                }`}
              >
                <Frame size={12} strokeWidth={1.5} className="text-[#FF4D00]" />
                <span>FRAMES</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setInkMode(false);
                setFrameMode(false);
                setCaptionMode(false);
                setStickerMode((prev) => {
                  if (prev) setSelectedStickerUid(null);
                  return !prev;
                });
              }}
              className={`shrink-0 min-h-[38px] px-3 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer ${
                stickerMode
                  ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                  : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED]'
              }`}
            >
              <Sparkles size={12} strokeWidth={1.5} className={stickerMode ? 'text-[#FF4D00]' : 'text-[#7A7A82]'} />
              <span>STICKERS</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setFrameMode(false);
                setStickerMode(false);
                setCaptionMode(false);
                setSelectedStickerUid(null);
                setInkMode((prev) => !prev);
              }}
              className={`shrink-0 min-h-[38px] px-3 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer ${
                inkMode
                  ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                  : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED]'
              }`}
            >
              <PenTool size={12} strokeWidth={1.5} className={inkMode ? 'text-[#FF4D00]' : 'text-[#7A7A82]'} />
              <span>DRAW</span>
            </button>

            {captionLayout && onCaptionChange && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playTick();
                  setFrameMode(false);
                  setStickerMode(false);
                  setInkMode(false);
                  setSelectedStickerUid(null);
                  setCaptionMode((prev) => !prev);
                }}
                className={`shrink-0 min-h-[38px] px-3 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer ${
                  captionMode || caption.trim().length > 0
                    ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                    : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED]'
                }`}
              >
                <Type size={12} strokeWidth={1.5} className={captionMode || caption.trim().length > 0 ? 'text-[#FF4D00]' : 'text-[#7A7A82]'} />
                <span>CAPTION</span>
              </button>
            )}

            {onCycleDateStamp && (
              <button
                type="button"
                onClick={onCycleDateStamp}
                className={`shrink-0 min-h-[38px] px-3 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer ${
                  dateStampMode !== 'off'
                    ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                    : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED]'
                }`}
              >
                <Calendar size={12} strokeWidth={1.5} className={dateStampMode !== 'off' ? 'text-[#FF4D00]' : 'text-[#7A7A82]'} />
                <span>{dateStampMode === 'today' ? 'TODAY' : dateStampMode === '98' ? "'98" : 'DATE'}</span>
              </button>
            )}
          </div>

          {/* Row 2: Primary Export Row (SAVE TO PHOTOS + SHARE/DOWNLOAD) */}
          <div className="w-full flex items-center gap-2">
            <button
              type="button"
              onClick={handleMobileSaveToPhotos}
              className="flex-1 h-11 px-4 flex items-center justify-center gap-2 rounded-[4px] bg-[#FF4D00] text-[#0B0B0C] text-[11px] font-mono font-semibold tracking-[0.12em] uppercase cursor-pointer"
            >
              {saveStatus === 'saved' ? (
                <>
                  <Check size={14} strokeWidth={2} />
                  <span>SAVED</span>
                </>
              ) : (
                <>
                  <Download size={14} strokeWidth={1.75} />
                  <span>SAVE TO PHOTOS</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleMobileSecondaryExport}
              className="h-11 px-4 flex items-center justify-center gap-1.5 rounded-[4px] bg-[#141416] border border-white/[0.14] text-[#F2F1ED] text-[10px] font-mono tracking-[0.12em] uppercase cursor-pointer"
            >
              {isIosDevice() ? (
                <>
                  <Download size={13} strokeWidth={1.5} />
                  <span>DOWNLOAD</span>
                </>
              ) : (
                <>
                  {shareStatus !== 'idle' ? (
                    <Check size={13} strokeWidth={1.5} className="text-[#FF4D00]" />
                  ) : (
                    <Share2 size={13} strokeWidth={1.5} />
                  )}
                  <span>{shareStatus === 'copied' ? 'COPIED' : shareStatus === 'saved' ? 'SAVED' : 'SHARE'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Desktop Toolbar (>= 768px) */}
        <div
          data-tour="print-tools"
          onClick={() => onToolInteract?.()}
          className="hidden md:flex items-center gap-2 flex-wrap justify-center"
        >
          {/* Edit Group: FRAMES, STICKERS, DRAW, DATE, CAPTION */}
          {photoFrameLayout && onSelectPhotoFrame && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setInkMode(false);
                setStickerMode(false);
                setCaptionMode(false);
                setSelectedStickerUid(null);
                setFrameMode((prev) => !prev);
              }}
              className={`h-9 px-3.5 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                frameMode || selectedPhotoFrameId !== 'classic'
                  ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                  : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED] hover:border-white/[0.28]'
              }`}
            >
              <Frame
                size={11}
                strokeWidth={1.5}
                className={
                  frameMode || selectedPhotoFrameId !== 'classic'
                    ? 'text-[#FF4D00]'
                    : 'text-[#7A7A82]'
                }
              />
              <span>FRAMES</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              soundEngine.playTick();
              setInkMode(false);
              setFrameMode(false);
              setCaptionMode(false);
              setStickerMode((prev) => {
                if (prev) setSelectedStickerUid(null);
                return !prev;
              });
            }}
            className={`h-9 px-3.5 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.14em] uppercase transition-colors cursor-pointer ${
              stickerMode
                ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED] hover:border-white/[0.28]'
            }`}
          >
            <Sparkles
              size={11}
              strokeWidth={1.5}
              className={stickerMode ? 'text-[#FF4D00]' : 'text-[#7A7A82]'}
            />
            <span>STICKERS</span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playTick();
              setFrameMode(false);
              setStickerMode(false);
              setCaptionMode(false);
              setSelectedStickerUid(null);
              setInkMode((prev) => !prev);
            }}
            className={`h-9 px-3.5 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.14em] uppercase transition-colors cursor-pointer ${
              inkMode
                ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED] hover:border-white/[0.28]'
            }`}
          >
            <PenTool
              size={12}
              strokeWidth={1.5}
              className={inkMode ? 'text-[#FF4D00]' : 'text-[#7A7A82]'}
            />
            <span>DRAW</span>
          </button>

          {onCycleDateStamp && (
            <button
              type="button"
              onClick={onCycleDateStamp}
              title="Toggle date stamp (OFF / TODAY / '98)"
              className={`h-9 px-3.5 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                dateStampMode !== 'off'
                  ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                  : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED] hover:border-white/[0.28]'
              }`}
            >
              <Calendar
                size={11}
                strokeWidth={1.5}
                className={dateStampMode !== 'off' ? 'text-[#FF4D00]' : 'text-[#7A7A82]'}
              />
              <span>
                {dateStampMode === 'today' ? 'TODAY' : dateStampMode === '98' ? "'98" : 'DATE'}
              </span>
            </button>
          )}

          {captionLayout && onCaptionChange && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setFrameMode(false);
                setStickerMode(false);
                setInkMode(false);
                setSelectedStickerUid(null);
                setCaptionMode((prev) => !prev);
              }}
              className={`h-9 px-3.5 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                captionMode || caption.trim().length > 0
                  ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                  : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED] hover:border-white/[0.28]'
              }`}
            >
              <Type
                size={11}
                strokeWidth={1.5}
                className={
                  captionMode || caption.trim().length > 0 ? 'text-[#FF4D00]' : 'text-[#7A7A82]'
                }
              />
              <span>CAPTION</span>
            </button>
          )}

          {/* Hairline divider between Edit Group and Action Group */}
          <span
            className="hidden sm:inline-block w-px h-5 bg-white/[0.12] mx-0.5"
            aria-hidden="true"
          />

          {/* Action Group: GIF, SHARE, SAVE, RETAKE, DONE */}
          {canExportGif && onExportGif && (
            <button
              type="button"
              onClick={handleGifClick}
              disabled={gifEncoding}
              className={`h-9 px-3.5 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                gifEncoding
                  ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#FF4D00] cursor-wait'
                  : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED] hover:border-[#FF4D00] hover:text-[#FF4D00]'
              }`}
            >
              <Film size={12} strokeWidth={1.5} />
              <span>{gifEncoding ? 'ENCODING...' : 'GIF'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleShareClick}
            className={`h-9 px-3.5 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.14em] uppercase transition-colors cursor-pointer ${
              shareStatus !== 'idle'
                ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#FF4D00]'
                : 'border-white/[0.12] bg-[#141416] text-[#F2F1ED] hover:border-white/[0.28]'
            }`}
          >
            {shareStatus !== 'idle' ? (
              <Check size={12} strokeWidth={1.5} />
            ) : (
              <Share2 size={12} strokeWidth={1.5} />
            )}
            <span>
              {shareStatus === 'copied'
                ? 'COPIED'
                : shareStatus === 'saved'
                  ? 'SAVED'
                  : 'SHARE'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleDownloadClick}
            className="h-9 px-4 flex items-center gap-1.5 rounded-[4px] bg-[#FF4D00] text-[#0B0B0C] text-[10px] font-mono font-semibold tracking-[0.14em] uppercase hover:bg-[#F2F1ED] transition-colors cursor-pointer"
          >
            {saveStatus === 'saved' ? (
              <>
                <Check size={12} strokeWidth={2} />
                <span>SAVED</span>
              </>
            ) : (
              <>
                <Download size={12} strokeWidth={1.5} />
                <span>{saveStatus === 'error' ? 'RETRY SAVE' : 'SAVE'}</span>
              </>
            )}
          </button>

          {onRetake && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playRetake();
                setInkMode(false);
                setStickerMode(false);
                setFrameMode(false);
                setCaptionMode(false);
                setCaptionFocused(false);
                setStrokes([]);
                setStickers([]);
                setSelectedStickerUid(null);
                onRetake();
              }}
              aria-label="Retake photos"
              className="h-9 px-3.5 flex items-center gap-1.5 rounded-[4px] bg-[#141416] border border-white/[0.14] text-[#F2F1ED] text-[10px] font-mono tracking-[0.14em] uppercase hover:border-[#FF4D00] hover:text-[#FF4D00] transition-colors cursor-pointer"
            >
              <RotateCcw size={11} strokeWidth={1.5} />
              <span>RETAKE</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-[4px] bg-[#141416] border border-white/[0.12] text-[#F2F1ED] text-[10px] font-mono tracking-[0.14em] uppercase hover:border-white/[0.28] transition-colors cursor-pointer"
          >
            DONE
          </button>
        </div>

        {/* Minimal console printer slot + LED (desktop) */}
        <div className="hidden md:flex items-center gap-2.5" aria-hidden="true">
          <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] led-pulse" />
          <div className="w-72 max-w-[70vw] h-2.5 rounded-full bg-black border border-white/15 shadow-inner" />
          <span className="w-1.5 h-1.5 rounded-full bg-white/15" />
        </div>
      </div>
    </div>
  );
}
