import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Eye,
  Timer,
  TimerOff,
  Camera,
  SwitchCamera,
  RotateCcw,
  Sun,
} from 'lucide-react';
import type { BoothFrameId, StoryFitMode } from '../frames/types';
import type { SourceMode } from './TopBar';
import { ViewfinderAligner } from './ViewfinderAligner';
import { soundEngine } from '../audio/soundEngine';

interface ViewfinderProps {
  sourceMode: SourceMode;
  onSwitchToUpload: () => void;
  hasPhoto: boolean;
  frameId: BoothFrameId;
  storyFit: StoryFitMode;
  showStoryGuide: boolean;
  storyPanX: number;
  storyPanY: number;
  onStoryPanChange: (panX: number, panY: number) => void;
  filterCode: string;
  filterName: string;
  previewCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  isDragging: boolean;
  onDragStateChange: (dragging: boolean) => void;
  onFileSelected: (files: FileList, replaceSlotIndex?: number) => void;
  isComparing: boolean;
  onCompareChange: (comparing: boolean) => void;
  isPrinting: boolean;
  alignEnabled?: boolean;
  manualExposure?: number;
  onManualExposureChange?: (ev: number) => void;
  zoom?: number;
  onZoomChange?: (zoom: number) => void;
  // Camera state
  cameraReady: boolean;
  cameraError: string | null;
  onRetryCamera: () => void;
  onFlipCamera: () => void;
  facingMode: 'user' | 'environment';
  timerSeconds: 0 | 3 | 5;
  onCycleTimer: () => void;
  countdown: number | null;
  burstIndex: number | null;
  manualShotCount: number;
  retakeSlotIndex: number | null;
  showFlash: boolean;
  onShutter: () => void;
  ringLight?: boolean;
  toastMessage: string | null;
  // 4-Cut & multi-story slots
  slotCount: number;
  activeSlotIndex: number | null;
  onRequestSlotReplace: (slotIdx: number) => void;
  onRetakeSlot: (slotIdx: number) => void;
  onDiscardStrip: () => void;
}

export function Viewfinder({
  sourceMode,
  onSwitchToUpload,
  hasPhoto,
  frameId,
  storyFit,
  showStoryGuide,
  storyPanX,
  storyPanY,
  onStoryPanChange,
  filterCode,
  filterName,
  previewCanvasRef,
  isDragging,
  onDragStateChange,
  onFileSelected,
  isComparing,
  onCompareChange,
  isPrinting,
  alignEnabled = false,
  manualExposure = 0,
  onManualExposureChange,
  zoom = 1,
  onZoomChange,
  cameraReady,
  cameraError,
  onRetryCamera,
  onFlipCamera,
  facingMode,
  timerSeconds,
  onCycleTimer,
  countdown,
  burstIndex,
  manualShotCount,
  retakeSlotIndex,
  showFlash,
  onShutter,
  ringLight = false,
  toastMessage,
  slotCount,
  activeSlotIndex,
  onRequestSlotReplace,
  onRetakeSlot,
  onDiscardStrip,
}: ViewfinderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const slotInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSlotRef = useRef<number | undefined>(undefined);
  const panStateRef = useRef<{
    active: boolean;
    slotIndex?: number;
    startX: number;
    startY: number;
    basePanX: number;
    basePanY: number;
    rectW: number;
    rectH: number;
  } | null>(null);

  // Gesture-first live camera state: tap-to-expose, double-tap flip, pinch-to-zoom
  const [reticle, setReticle] = useState<{ x: number; y: number } | null>(null);
  const reticleTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchBaseRef = useRef<{ dist: number; zoom: number } | null>(null);
  const evDragRef = useRef<{
    pointerId: number;
    startY: number;
    baseEv: number;
    moved: boolean;
  } | null>(null);

  const resetReticleTimer = () => {
    if (reticleTimerRef.current) {
      window.clearTimeout(reticleTimerRef.current);
    }
    reticleTimerRef.current = window.setTimeout(() => {
      setReticle(null);
      reticleTimerRef.current = null;
    }, 2200);
  };

  useEffect(() => {
    return () => {
      if (reticleTimerRef.current) window.clearTimeout(reticleTimerRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  // Hide reticle when leaving camera mode
  useEffect(() => {
    if (sourceMode !== 'camera' || !cameraReady) {
      setReticle(null);
    }
  }, [sourceMode, cameraReady]);

  const canPanStory =
    sourceMode === 'upload' &&
    hasPhoto &&
    frameId === 'story' &&
    storyFit === 'fill';

  const burstTotal = 4;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    onDragStateChange(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFileSelected(e.dataTransfer.files);
    }
  };

  const triggerSlotUpload = (idx: number) => {
    pendingSlotRef.current = idx;
    onRequestSlotReplace(idx);
    slotInputRef.current?.click();
  };

  const handlePanPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canPanStory) return;
    const rect = e.currentTarget.getBoundingClientRect();
    panStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      basePanX: storyPanX,
      basePanY: storyPanY,
      rectW: Math.max(1, rect.width),
      rectH: Math.max(1, rect.height),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePanPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = panStateRef.current;
    if (!s || !s.active) return;
    const dx = (e.clientX - s.startX) / (s.rectW * 0.45);
    const dy = (e.clientY - s.startY) / (s.rectH * 0.45);
    const nextX = Math.max(-1, Math.min(1, s.basePanX + dx));
    const nextY = Math.max(-1, Math.min(1, s.basePanY + dy));
    onStoryPanChange(nextX, nextY);
  };

  const handlePanPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panStateRef.current) {
      panStateRef.current.active = false;
      panStateRef.current = null;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was already released
    }
  };

  const showActiveCanvas = sourceMode === 'camera' ? cameraReady : hasPhoto;

  return (
    <main
      className="relative flex-1 min-h-0 w-full bg-[#0B0B0C] flex items-center justify-center p-2.5 sm:p-5 overflow-hidden touch-callout-none"
      onDragOver={(e) => {
        e.preventDefault();
        if (sourceMode === 'upload') onDragStateChange(true);
      }}
      onDragLeave={() => onDragStateChange(false)}
      onDrop={sourceMode === 'upload' ? handleDrop : undefined}
    >
      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple={frameId === '4-cut'}
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFileSelected(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={slotInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFileSelected(e.target.files, pendingSlotRef.current);
          }
          pendingSlotRef.current = undefined;
          e.target.value = '';
        }}
      />

      {/* Viewfinder Housing with 1px Corner Reticles */}
      <div
        className={`relative w-full h-full max-w-[1160px] flex items-center justify-center transition-colors ${
          isDragging ? 'bg-[#FF4D00]/[0.05]' : ''
        }`}
        style={
          ringLight
            ? { boxShadow: 'inset 0 0 60px 24px rgba(255, 244, 228, 0.85)' }
            : undefined
        }
      >
        {/* Corner reticle marks */}
        <span className="pointer-events-none absolute top-0 left-0 w-[10px] h-[10px] border-t border-l border-[rgba(242,241,237,0.22)]" />
        <span className="pointer-events-none absolute top-0 right-0 w-[10px] h-[10px] border-t border-r border-[rgba(242,241,237,0.22)]" />
        <span className="pointer-events-none absolute bottom-0 left-0 w-[10px] h-[10px] border-b border-l border-[rgba(242,241,237,0.22)]" />
        <span className="pointer-events-none absolute bottom-0 right-0 w-[10px] h-[10px] border-b border-r border-[rgba(242,241,237,0.22)]" />

        {/* Subtle telemetry readouts inside viewfinder corners */}
        {showActiveCanvas && (
          <>
            <div className="pointer-events-none absolute top-2 left-3 flex items-center gap-2 text-[10px] font-mono tracking-[0.12em] uppercase text-[#7A7A82] z-10">
              {sourceMode === 'camera' && countdown !== null && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] led-pulse shrink-0" />
              )}
              <span className={sourceMode === 'camera' ? 'text-[#FF4D00]' : 'text-[#F2F1ED]/70'}>
                {sourceMode === 'camera' ? (facingMode === 'user' ? 'FRONT' : 'REAR') : 'RAW'}
              </span>
              <span className="opacity-30">//</span>
              <span className="text-[#F2F1ED]/85">
                {filterCode} {filterName}
              </span>
              {isComparing && (
                <span className="ml-1 px-1.5 py-0.5 bg-[#FF4D00] text-[#0B0B0C] text-[9px] font-semibold rounded-[2px]">
                  ORIGINAL
                </span>
              )}
            </div>

            {canPanStory && (
              <div className="pointer-events-none hidden sm:flex absolute top-2 right-3 text-[9px] font-mono tracking-[0.12em] uppercase text-[#7A7A82] z-10">
                DRAG TO PAN
              </div>
            )}

            {sourceMode === 'camera' && retakeSlotIndex !== null && (
              <div className="pointer-events-none absolute top-2 right-3 px-2 py-0.5 rounded-[3px] bg-[#FF4D00] text-[#0B0B0C] text-[10px] font-mono font-semibold tracking-[0.12em] z-10">
                RETAKE S{retakeSlotIndex + 1}
              </div>
            )}

            {sourceMode === 'camera' && burstIndex !== null && retakeSlotIndex === null && (
              <div className="pointer-events-none absolute top-2 right-3 px-2 py-0.5 rounded-[3px] bg-[#FF4D00] text-[#0B0B0C] text-[10px] font-mono font-semibold tracking-[0.12em] z-10">
                SHOT {burstIndex + 1} / {burstTotal}
              </div>
            )}

            {sourceMode === 'camera' &&
              burstIndex === null &&
              retakeSlotIndex === null &&
              manualShotCount > 0 &&
              frameId === '4-cut' && (
                <div className="pointer-events-none absolute top-2 right-3 px-2 py-0.5 rounded-[3px] bg-[#141416]/90 border border-[#FF4D00] text-[#F2F1ED] text-[10px] font-mono font-semibold tracking-[0.12em] z-10 tabular-nums">
                  {manualShotCount}/{burstTotal}
                </div>
              )}
          </>
        )}

        {/* Optical Horizon Leveler + Rule-of-Thirds Grid */}
        <ViewfinderAligner active={alignEnabled && showActiveCanvas} />

        {/* Live Camera Gesture Zone (Tap-to-Expose, Double-Tap Flip, Pinch-to-Zoom) */}
        {sourceMode === 'camera' && cameraReady && (
          <div
            className="absolute inset-0 z-[5] touch-none"
            onPointerDown={(e) => {
              // Ignore clicks on child controls
              if (e.target !== e.currentTarget) return;
              const rect = e.currentTarget.getBoundingClientRect();
              pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

              if (pointersRef.current.size === 2) {
                const pts = Array.from(pointersRef.current.values());
                const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                pinchBaseRef.current = { dist: Math.max(10, dist), zoom };
                evDragRef.current = null;
                return;
              }

              evDragRef.current = {
                pointerId: e.pointerId,
                startY: e.clientY,
                baseEv: manualExposure,
                moved: false,
              };

              // Store relative tap coords on dataset for tap-to-expose
              e.currentTarget.dataset.tapX = String(
                Math.max(12, Math.min(88, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100))
              );
              e.currentTarget.dataset.tapY = String(
                Math.max(15, Math.min(85, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100))
              );
            }}
            onPointerMove={(e) => {
              if (!pointersRef.current.has(e.pointerId)) return;
              pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

              if (pointersRef.current.size === 2 && pinchBaseRef.current && onZoomChange) {
                const pts = Array.from(pointersRef.current.values());
                const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                const nextZoom = Math.max(
                  1,
                  Math.min(3, pinchBaseRef.current.zoom * (dist / pinchBaseRef.current.dist))
                );
                onZoomChange(Number(nextZoom.toFixed(2)));
                return;
              }

              const drag = evDragRef.current;
              if (drag && drag.pointerId === e.pointerId && reticle && onManualExposureChange) {
                const dy = drag.startY - e.clientY;
                if (Math.abs(dy) > 6) {
                  drag.moved = true;
                  const nextEv = Math.max(-1.5, Math.min(1.5, drag.baseEv + dy / 90));
                  onManualExposureChange(Number(nextEv.toFixed(2)));
                  resetReticleTimer();
                }
              }
            }}
            onPointerUp={(e) => {
              pointersRef.current.delete(e.pointerId);
              if (pointersRef.current.size < 2) {
                pinchBaseRef.current = null;
              }

              const drag = evDragRef.current;
              if (!drag || drag.pointerId !== e.pointerId) return;
              evDragRef.current = null;
              if (drag.moved) return;

              const now = Date.now();
              const prev = lastTapRef.current;
              const tapX = Number(e.currentTarget.dataset.tapX ?? 50);
              const tapY = Number(e.currentTarget.dataset.tapY ?? 50);

              if (
                prev &&
                now - prev.time < 260 &&
                Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 32
              ) {
                // Double-tap -> Flip camera
                if (singleTapTimerRef.current) {
                  window.clearTimeout(singleTapTimerRef.current);
                  singleTapTimerRef.current = null;
                }
                lastTapRef.current = null;
                setReticle(null);
                soundEngine.playTick();
                onFlipCamera();
                return;
              }

              lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
              if (singleTapTimerRef.current) {
                window.clearTimeout(singleTapTimerRef.current);
              }
              singleTapTimerRef.current = window.setTimeout(() => {
                singleTapTimerRef.current = null;
                setReticle({ x: tapX, y: tapY });
                resetReticleTimer();
              }, 220);
            }}
            onPointerCancel={(e) => {
              pointersRef.current.delete(e.pointerId);
              if (pointersRef.current.size < 2) pinchBaseRef.current = null;
              evDragRef.current = null;
            }}
          />
        )}

        {/* Tap-to-Expose 44px Reticle + Vertical EV Slider */}
        {sourceMode === 'camera' && cameraReady && reticle && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-20 flex items-center gap-2 -translate-x-1/2 -translate-y-1/2 transition-opacity duration-200"
            style={{ left: `${reticle.x}%`, top: `${reticle.y}%` }}
          >
            <div className="relative w-11 h-11">
              <span className="absolute top-0 left-0 w-2.5 h-2.5 border-t-[1.5px] border-l-[1.5px] border-[#FF4D00]" />
              <span className="absolute top-0 right-0 w-2.5 h-2.5 border-t-[1.5px] border-r-[1.5px] border-[#FF4D00]" />
              <span className="absolute bottom-0 left-0 w-2.5 h-2.5 border-b-[1.5px] border-l-[1.5px] border-[#FF4D00]" />
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 border-b-[1.5px] border-r-[1.5px] border-[#FF4D00]" />
            </div>

            <div className="flex flex-col items-center gap-1">
              <Sun size={11} strokeWidth={1.5} className="text-[#FF4D00]" />
              <div className="relative w-[2px] h-14 bg-white/25 rounded-full">
                <span
                  className="absolute left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-[#FF4D00]"
                  style={{
                    top: `${Math.max(0, Math.min(100, ((1.5 - manualExposure) / 3) * 100))}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                />
              </div>
              <span className="font-mono text-[8px] text-[#FF4D00] tabular-nums">
                {manualExposure > 0 ? `+${manualExposure.toFixed(1)}` : manualExposure.toFixed(1)}
              </span>
            </div>
          </div>
        )}

        {/* Active WebGL/Canvas Output */}
        <div
          className={`relative w-full h-full flex items-center justify-center p-2 sm:p-5 ${
            isPrinting ? 'animate-print' : ''
          } ${showActiveCanvas ? 'opacity-100' : 'opacity-0 pointer-events-none absolute'}`}
        >
          <div className="relative inline-flex items-center justify-center max-w-full max-h-full">
            <canvas
              ref={previewCanvasRef}
              onPointerDown={handlePanPointerDown}
              onPointerMove={handlePanPointerMove}
              onPointerUp={handlePanPointerUp}
              onPointerCancel={handlePanPointerUp}
              className={`max-w-full max-h-full w-auto h-auto object-contain rounded-[2px] shadow-[0_24px_60px_rgba(0,0,0,0.65)] touch-callout-none ${
                canPanStory ? 'cursor-grab active:cursor-grabbing touch-none' : ''
              }`}
              style={{
                maxHeight: 'calc(100%)',
                maxWidth: 'calc(100%)',
              }}
            />

            {/* Preview-only Instagram Story 9:16 Safe-Zone Guide (NEVER exported) */}
            {frameId === 'story' && showStoryGuide && showActiveCanvas && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden rounded-[2px]"
              >
                {/* Top 14% danger zone */}
                <div
                  className="absolute inset-x-0 top-0 bg-black/25"
                  style={{
                    height: '14%',
                    borderBottom: '1px dashed rgba(255,255,255,0.22)',
                  }}
                >
                  <span className="absolute bottom-1 right-1.5 text-[8px] font-mono tracking-[0.1em] uppercase text-white/45">
                    UI 14%
                  </span>
                </div>
                {/* Bottom 20% danger zone */}
                <div
                  className="absolute inset-x-0 bottom-0 bg-black/25"
                  style={{
                    height: '20%',
                    borderTop: '1px dashed rgba(255,255,255,0.22)',
                  }}
                >
                  <span className="absolute top-1 right-1.5 text-[8px] font-mono tracking-[0.1em] uppercase text-white/45">
                    UI 20%
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Upload Empty State */}
        {sourceMode === 'upload' && !hasPhoto && (
          <div
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            className={`w-full max-w-[440px] px-6 sm:px-8 py-10 sm:py-12 flex flex-col items-center justify-center gap-4 border border-dashed rounded-[4px] transition-colors cursor-pointer ${
              isDragging
                ? 'border-[#FF4D00] bg-[#FF4D00]/[0.06]'
                : 'border-white/[0.14] hover:border-white/[0.28] bg-[#141416]/50'
            }`}
          >
            <div className="w-10 h-10 rounded-full border border-white/[0.12] flex items-center justify-center text-[#7A7A82]">
              <Upload size={18} strokeWidth={1.5} />
            </div>
            <div className="text-center space-y-1">
              <p className="text-[13px] font-medium text-[#F2F1ED]">
                Drop photo here or click to browse
              </p>
              <p className="text-[11px] font-mono text-[#7A7A82]">
                {frameId === '4-cut' ? 'Select 1 to 4 images for strip' : 'PNG, JPG, WEBP'}
              </p>
            </div>
          </div>
        )}

        {/* Camera Error / Loading State */}
        {sourceMode === 'camera' && !cameraReady && (
          <div className="w-full max-w-[400px] px-6 sm:px-8 py-9 flex flex-col items-center justify-center gap-3 border border-white/[0.1] bg-[#141416]/85 rounded-[4px] text-center machined-surface">
            <Camera size={22} strokeWidth={1.5} className="text-[#FF4D00]" />
            <p className="text-[13px] text-[#F2F1ED]">
              {cameraError ? 'Camera permission needed' : 'Initializing viewfinder...'}
            </p>
            {cameraError ? (
              <>
                <p className="text-[11px] font-mono text-[#7A7A82] max-w-[290px]">
                  {cameraError}
                </p>
                <div className="mt-2 flex items-center gap-2 flex-wrap justify-center">
                  <button
                    type="button"
                    onClick={onRetryCamera}
                    className="h-10 md:h-9 px-4 flex items-center gap-1.5 rounded-[4px] bg-[#FF4D00] text-[#0B0B0C] text-[10px] font-mono font-semibold tracking-[0.12em] uppercase hover:bg-[#F2F1ED] transition-colors cursor-pointer"
                  >
                    <Camera size={12} strokeWidth={1.75} />
                    <span>ENABLE CAMERA</span>
                  </button>
                  <button
                    type="button"
                    onClick={onSwitchToUpload}
                    className="h-10 md:h-9 px-4 flex items-center gap-1.5 rounded-[4px] border border-white/[0.14] bg-[#0B0B0C] text-[#F2F1ED] text-[10px] font-mono tracking-[0.12em] uppercase hover:border-white/[0.3] transition-colors cursor-pointer"
                  >
                    <Upload size={12} strokeWidth={1.5} />
                    <span>UPLOAD PHOTO</span>
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={onSwitchToUpload}
                className="mt-1 text-[10px] font-mono tracking-[0.12em] uppercase text-[#7A7A82] hover:text-[#F2F1ED] transition-colors cursor-pointer"
              >
                UPLOAD PHOTO INSTEAD
              </button>
            )}
          </div>
        )}

        {/* Bottom-Left: 4-Strip Slot Replace + Single-Slot RETAKE Pills */}
        {sourceMode === 'upload' && hasPhoto && frameId === '4-cut' && (
          <div className="absolute bottom-2.5 left-3 flex items-center gap-1.5 z-10 flex-wrap max-w-[68%]">
            {[0, 1, 2, 3].map((idx) => {
              const filled = idx < slotCount;
              return (
                <div key={idx} className="group/slot relative flex items-center">
                  <button
                    type="button"
                    onClick={() => triggerSlotUpload(idx)}
                    className={`h-7 md:h-6 px-2.5 md:px-2 border text-[9px] font-mono tracking-[0.1em] uppercase transition-colors cursor-pointer ${
                      filled ? 'rounded-l-[3px] border-r-0' : 'rounded-[3px]'
                    } ${
                      activeSlotIndex === idx
                        ? 'border-[#FF4D00] bg-[#FF4D00]/20 text-[#F2F1ED]'
                        : filled
                          ? 'border-white/[0.18] bg-[#141416]/85 text-[#F2F1ED] hover:border-[#FF4D00]'
                          : 'border-white/[0.1] bg-[#141416]/60 text-[#7A7A82] hover:border-white/[0.25]'
                    }`}
                    title={`Upload photo to slot ${idx + 1}`}
                  >
                    S{idx + 1}
                  </button>
                  {filled && (
                    <button
                      type="button"
                      onClick={() => onRetakeSlot(idx)}
                      title={`Retake slot ${idx + 1} with camera`}
                      aria-label={`Retake slot ${idx + 1}`}
                      className="h-7 md:h-6 px-1.5 flex items-center gap-1 rounded-r-[3px] border border-white/[0.18] bg-[#141416]/90 text-[9px] font-mono tracking-[0.08em] uppercase text-[#7A7A82] hover:text-[#FF4D00] hover:border-[#FF4D00] transition-colors cursor-pointer"
                    >
                      <RotateCcw size={11} strokeWidth={1.5} />
                      <span className="hidden sm:inline">RETAKE</span>
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={onDiscardStrip}
              title="Retake strip"
              aria-label="Retake captured strip"
              className="h-7 md:h-6 px-2 flex items-center gap-1 rounded-[3px] border border-white/[0.14] bg-[#141416]/90 text-[9px] font-mono tracking-[0.1em] uppercase text-[#F2F1ED] hover:text-[#FF4D00] hover:border-[#FF4D00] transition-colors cursor-pointer"
            >
              <RotateCcw size={11} strokeWidth={1.5} />
              <span>RETAKE</span>
            </button>
          </div>
        )}

        {/* Upload mode replace photo & RETAKE shortcuts */}
        {sourceMode === 'upload' && hasPhoto && frameId !== '4-cut' && (
          <div className="absolute bottom-2.5 left-3 flex items-center gap-1.5 z-10">
            <button
              type="button"
              title="UPLOAD"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 md:h-7 px-2.5 flex items-center gap-1.5 rounded-[4px] border border-white/[0.12] bg-[#141416]/85 text-[10px] font-mono tracking-[0.1em] uppercase text-[#7A7A82] hover:text-[#F2F1ED] hover:border-white/[0.25] transition-colors cursor-pointer"
            >
              <Upload size={11} strokeWidth={1.5} />
              <span>UPLOAD</span>
            </button>
            <button
              type="button"
              onClick={onDiscardStrip}
              title="Retake / return to camera"
              aria-label="Retake photo"
              className="h-9 md:h-7 px-2.5 flex items-center gap-1.5 rounded-[4px] border border-white/[0.14] bg-[#141416]/90 text-[10px] font-mono tracking-[0.1em] uppercase text-[#F2F1ED] hover:border-[#FF4D00] hover:text-[#FF4D00] transition-colors cursor-pointer"
            >
              <RotateCcw size={11} strokeWidth={1.5} />
              <span>RETAKE</span>
            </button>
          </div>
        )}

        {/* Compact 1× / 2× Zoom Pill centered above bottom bar */}
        {sourceMode === 'camera' && cameraReady && onZoomChange && (
          <div className="absolute bottom-2.5 md:bottom-[76px] left-1/2 -translate-x-1/2 flex items-center gap-0.5 p-0.5 rounded-full bg-[rgba(22,22,24,0.92)] border border-white/[0.09] z-20">
            {[1, 2].map((preset) => {
              const active =
                preset === 1 ? zoom < 1.5 : zoom >= 1.5;
              const label =
                preset === 2 && zoom > 1.05 && Math.abs(zoom - 2) > 0.15 && zoom < 1.95
                  ? `${zoom.toFixed(1)}×`
                  : preset === 2 && zoom > 2.15
                    ? `${zoom.toFixed(1)}×`
                    : `${preset}×`;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    soundEngine.playTick();
                    onZoomChange(preset);
                  }}
                  className={`h-6 min-w-[30px] px-2 rounded-full font-mono text-[10px] tracking-[0.06em] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FF4D00] text-[#0B0B0C] font-semibold'
                      : 'text-[#F2F1ED]/80 hover:text-[#F2F1ED]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {/* Desktop Bottom-Center: Camera Shutter Bar (mobile uses thumb-zone dock) */}
        {sourceMode === 'camera' && cameraReady && (
          <div className="hidden md:flex absolute bottom-3 left-1/2 -translate-x-1/2 items-center gap-3 z-20">
            <button
              type="button"
              onClick={onCycleTimer}
              title={`Countdown timer: ${timerSeconds === 0 ? 'OFF' : `${timerSeconds}S`} (click to cycle OFF / 3S / 5S)`}
              aria-label={`Countdown timer ${timerSeconds === 0 ? 'off' : `${timerSeconds} seconds`}`}
              className={`min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:h-9 px-2.5 flex items-center justify-center gap-1 rounded-lg border text-[10px] font-mono tracking-[0.1em] uppercase transition-colors cursor-pointer ${
                timerSeconds === 0
                  ? 'border-white/[0.09] bg-[rgba(22,22,24,0.92)] text-[#8E8E96] hover:text-[#F4F3EF]'
                  : 'border-[#FF4D00] bg-[#FF4D00]/20 text-[#F4F3EF]'
              }`}
            >
              {timerSeconds === 0 ? (
                <TimerOff size={11} strokeWidth={1.5} />
              ) : (
                <Timer size={11} strokeWidth={1.5} className="text-[#FF4D00]" />
              )}
              <span>{timerSeconds === 0 ? 'OFF' : `${timerSeconds}S`}</span>
            </button>

            <button
              type="button"
              data-tour="shutter"
              onClick={onShutter}
              disabled={countdown !== null || burstIndex !== null}
              aria-label={frameId === '4-cut' ? 'Capture 4-shot strip' : 'Capture photo'}
              className={`relative w-16 h-16 md:w-14 md:h-14 rounded-full border-2 border-[#F2F1ED] bg-[#141416]/60 p-1 flex items-center justify-center transition-transform cursor-pointer ${
                countdown !== null || burstIndex !== null
                  ? 'opacity-50 cursor-not-allowed'
                  : 'hover:scale-105 active:scale-95'
              }`}
            >
              <span className="hw-shutter-disc w-full h-full rounded-full bg-[#FF4D00] flex items-center justify-center">
                {manualShotCount > 0 &&
                  retakeSlotIndex === null &&
                  frameId === '4-cut' && (
                    <span className="text-[11px] font-mono font-semibold text-[#0B0B0C] tabular-nums">
                      {manualShotCount}/{burstTotal}
                    </span>
                  )}
              </span>
            </button>

            <button
              type="button"
              onClick={onFlipCamera}
              disabled={countdown !== null || burstIndex !== null}
              title="Flip camera"
              aria-label="Switch front and rear camera"
              className="min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:w-9 md:h-9 flex items-center justify-center rounded-full border border-white/[0.09] bg-[rgba(22,22,24,0.92)] text-[#F4F3EF] hover:border-[#FF4D00] hover:text-[#FF4D00] transition-colors cursor-pointer"
            >
              <SwitchCamera size={16} strokeWidth={1.5} />
            </button>

            {manualShotCount > 0 && (
              <button
                type="button"
                onClick={onDiscardStrip}
                disabled={countdown !== null || burstIndex !== null}
                title="Retake strip"
                aria-label="Retake partial strip"
                className="min-h-[44px] md:min-h-0 md:h-9 px-2.5 flex items-center justify-center gap-1 rounded-lg border border-white/[0.09] bg-[rgba(22,22,24,0.92)] text-[10px] font-mono tracking-[0.1em] uppercase text-[#F4F3EF] hover:border-[#FF4D00] hover:text-[#FF4D00] transition-colors cursor-pointer"
              >
                <RotateCcw size={11} strokeWidth={1.5} />
                <span>RETAKE</span>
              </button>
            )}
          </div>
        )}

        {/* Bottom-Right: Hold to Compare Pill */}
        {showActiveCanvas && (
          <button
            type="button"
            onPointerDown={() => onCompareChange(true)}
            onPointerUp={() => onCompareChange(false)}
            onPointerLeave={() => onCompareChange(false)}
            onPointerCancel={() => onCompareChange(false)}
            onContextMenu={(e) => e.preventDefault()}
            className={`absolute bottom-2.5 right-3 h-9 md:h-7 px-2.5 flex items-center gap-1.5 rounded-[4px] border text-[10px] font-mono tracking-[0.1em] uppercase transition-colors cursor-pointer touch-callout-none z-10 ${
              isComparing
                ? 'border-[#FF4D00] bg-[#FF4D00] text-[#0B0B0C]'
                : 'border-white/[0.14] bg-[#141416]/85 text-[#F2F1ED] hover:border-white/[0.3]'
            }`}
          >
            <Eye size={12} strokeWidth={1.5} />
            <span className="hidden sm:inline">Hold to Compare</span>
            <span className="sm:hidden">Compare</span>
          </button>
        )}

        {/* Countdown Overlay */}
        {countdown !== null && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-30">
            <span
              key={countdown}
              className="animate-countdown text-[112px] sm:text-[148px] font-mono font-semibold text-[#F2F1ED] drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)]"
            >
              {countdown}
            </span>
          </div>
        )}

        {/* Mechanical Shutter Curtain Dip (110ms) + Warm-White Exposure Flash (180ms) */}
        {showFlash && (
          <>
            <div className="pointer-events-none absolute inset-0 bg-[#0B0B0C] animate-shutter-curtain z-40" />
            <div className="pointer-events-none absolute inset-0 bg-[#FFF8F0] animate-exposure-flash z-40" />
          </>
        )}

        {/* Non-intrusive top-center toast pill */}
        {toastMessage && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-[rgba(22,22,24,0.92)] border border-white/[0.09] text-[9px] font-mono tracking-[0.14em] uppercase text-[#F4F3EF] z-40">
            {toastMessage}
          </div>
        )}
      </div>
    </main>
  );
}
