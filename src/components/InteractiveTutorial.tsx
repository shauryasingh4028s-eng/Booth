import { useEffect, useId, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';

export const TUTORIAL_STORAGE_KEY = 'booth_tutorial_v2_state';

export type TutorialPersistedState = 'act1' | 'act2_pending' | 'done';
export type TutorialStepIndex = 0 | 1 | 2 | 3;

interface StepConfig {
  code: string;
  target: string;
  headline: string;
  body: string;
  hint: string;
  preferredPlacement: 'top' | 'bottom';
}

const STEPS: StepConfig[] = [
  {
    code: '01 / 04',
    target: 'filters',
    headline: 'Dial in your film stock',
    body: 'Real-time 35mm optical shaders with light-path halation. Tap any filter to see it live.',
    hint: 'TRY IT TO CONTINUE',
    preferredPlacement: 'top',
  },
  {
    code: '02 / 04',
    target: 'layout-duo',
    headline: 'Shoot solo, or link a friend',
    body: 'Choose POLAROID or 4-STRIP — or tap DUO to shoot live strips together via link or QR.',
    hint: 'TRY IT TO CONTINUE',
    preferredPlacement: 'bottom',
  },
  {
    code: '03 / 04',
    target: 'shutter',
    headline: 'Expose your first print',
    body: 'Press the shutter to develop your frame. Your darkroom table opens automatically.',
    hint: 'TRY IT TO CONTINUE',
    preferredPlacement: 'top',
  },
  {
    code: '04 / 04',
    target: 'print-tools',
    headline: 'Finish & share your print',
    body: 'Layer photographic FRAMES, drop vintage STICKERS, or export a looping GIF and SHARE.',
    hint: 'TAP ANY TOOL OR FINISH',
    preferredPlacement: 'top',
  },
];

interface TargetBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const CUTOUT_PAD = 8;
const CARD_MAX_W = 300;
const CARD_EST_H = 172;
const VIEWPORT_MARGIN = 12;

function findVisibleTourElement(targetName: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const nodes = document.querySelectorAll<HTMLElement>(`[data-tour="${targetName}"]`);
  for (const el of nodes) {
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) {
      return el;
    }
  }
  return null;
}

interface InteractiveTutorialProps {
  open: boolean;
  step: TutorialStepIndex;
  validated?: boolean;
  onNext: () => void;
  onSkip: () => void;
}

export function InteractiveTutorial({
  open,
  step,
  validated = false,
  onNext,
  onSkip,
}: InteractiveTutorialProps) {
  const maskId = useId();
  const [box, setBox] = useState<TargetBox | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1024,
    h: typeof window !== 'undefined' ? window.innerHeight : 768,
  }));

  useEffect(() => {
    if (!open) return;

    const currentTarget = STEPS[step].target;
    let observedEl: HTMLElement | null = null;
    let ro: ResizeObserver | null = null;

    const measure = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({ w: vw, h: vh });

      const el = findVisibleTourElement(currentTarget);
      if (el !== observedEl) {
        ro?.disconnect();
        observedEl = el;
        if (el && typeof ResizeObserver !== 'undefined') {
          ro = new ResizeObserver(measure);
          ro.observe(el);
        }
      }

      if (!el) {
        setBox(null);
        return;
      }

      const r = el.getBoundingClientRect();
      setBox({
        x: Math.max(4, r.left - CUTOUT_PAD),
        y: Math.max(4, r.top - CUTOUT_PAD),
        w: Math.min(vw - 8, r.width + CUTOUT_PAD * 2),
        h: Math.min(vh - 8, r.height + CUTOUT_PAD * 2),
      });
    };

    measure();
    const intervalId = window.setInterval(measure, 220);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    return () => {
      window.clearInterval(intervalId);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, step]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onSkip]);

  if (!open) return null;

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  // Smart viewport-clamped positioning for the editorial briefing card
  const cardPosition = (() => {
    const cardW = Math.min(CARD_MAX_W, viewport.w - VIEWPORT_MARGIN * 2);

    if (!box) {
      return {
        left: Math.round((viewport.w - cardW) / 2),
        top: 64,
        width: cardW,
      };
    }

    const centerX = box.x + box.w / 2;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(viewport.w - cardW - VIEWPORT_MARGIN, Math.round(centerX - cardW / 2))
    );

    const gap = 14;
    const roomAbove = box.y - VIEWPORT_MARGIN;
    const roomBelow = viewport.h - (box.y + box.h) - VIEWPORT_MARGIN;

    let top: number;
    if (
      current.preferredPlacement === 'top' &&
      (roomAbove >= CARD_EST_H + gap || roomAbove >= roomBelow)
    ) {
      top = Math.max(VIEWPORT_MARGIN, box.y - CARD_EST_H - gap);
    } else if (roomBelow >= CARD_EST_H + gap || roomBelow >= roomAbove) {
      top = Math.min(viewport.h - CARD_EST_H - VIEWPORT_MARGIN, box.y + box.h + gap);
    } else {
      top = Math.max(VIEWPORT_MARGIN, box.y - CARD_EST_H - gap);
    }

    return { left, top, width: cardW };
  })();

  const bracketTransition = 'all 380ms cubic-bezier(0.22, 1, 0.36, 1)';

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[60] select-none"
      aria-live="polite"
    >
      {/* Dynamic SVG Mask Cutout Overlay (non-blocking: live UI remains 100% clickable) */}
      <svg
        className="pointer-events-none fixed inset-0 w-full h-full"
        width={viewport.w}
        height={viewport.h}
        aria-hidden="true"
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {box && (
              <rect
                x={box.x}
                y={box.y}
                width={box.w}
                height={box.h}
                rx={6}
                ry={6}
                fill="black"
                style={{ transition: bracketTransition }}
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(11, 11, 12, 0.72)"
          mask={`url(#${maskId})`}
        />
      </svg>

      {/* 4 Crisp 1px Signal Orange Optical Viewfinder Corner Brackets */}
      {box && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed"
          style={{
            left: `${box.x}px`,
            top: `${box.y}px`,
            width: `${box.w}px`,
            height: `${box.h}px`,
            transition: bracketTransition,
          }}
        >
          <span className="absolute top-0 left-0 w-[10px] h-[10px] border-t border-l border-[#FF4D00]" />
          <span className="absolute top-0 right-0 w-[10px] h-[10px] border-t border-r border-[#FF4D00]" />
          <span className="absolute bottom-0 left-0 w-[10px] h-[10px] border-b border-l border-[#FF4D00]" />
          <span className="absolute bottom-0 right-0 w-[10px] h-[10px] border-b border-r border-[#FF4D00]" />
        </div>
      )}

      {/* Editorial Darkroom Briefing Card */}
      <div
        role="dialog"
        aria-label={`Viewfinder briefing ${current.code}: ${current.headline}`}
        style={{
          left: `${cardPosition.left}px`,
          top: `${cardPosition.top}px`,
          width: `${cardPosition.width}px`,
          transition: bracketTransition,
        }}
        className="pointer-events-auto fixed bg-[#141416]/95 backdrop-blur-md border border-white/[0.12] rounded-[6px] p-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.8)] flex flex-col gap-3"
      >
        {/* Top Row: 4-Segment Progress Bar + Counter + SKIP */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-1" aria-hidden="true">
              {STEPS.map((s, idx) => (
                <span
                  key={s.code}
                  className={`h-[2px] w-4 rounded-full transition-colors duration-300 ${
                    idx <= step ? 'bg-[#FF4D00]' : 'bg-white/[0.14]'
                  }`}
                />
              ))}
            </div>
            <span className="font-mono text-[10px] tracking-[0.14em] text-[#7A7A82] tabular-nums">
              {current.code}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEngine.playTick();
              onSkip();
            }}
            className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#7A7A82] hover:text-[#F2F1ED] transition-colors cursor-pointer"
          >
            SKIP
          </button>
        </div>

        {/* Body: Value-First Editorial Copy */}
        <div className="space-y-1">
          <h3 className="font-sans text-[14px] font-semibold tracking-[-0.01em] text-[#F2F1ED] leading-snug">
            {current.headline}
          </h3>
          <p className="font-sans text-[12px] text-[#7A7A82] leading-relaxed">
            {current.body}
          </p>
        </div>

        {/* Footer: Live Action Hint / Validation Flash + NEXT / START CREATING */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            {validated ? (
              <>
                <Check size={12} strokeWidth={1.75} className="text-[#FF4D00] shrink-0" />
                <span className="font-mono text-[9px] tracking-[0.12em] uppercase text-[#FF4D00] truncate">
                  CALIBRATED
                </span>
              </>
            ) : (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] led-pulse shrink-0" />
                <span className="font-mono text-[9px] tracking-[0.12em] uppercase text-[#7A7A82] truncate">
                  {current.hint}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              soundEngine.playTick();
              if (isLast) {
                onSkip();
              } else {
                onNext();
              }
            }}
            className={`shrink-0 h-7 px-2.5 flex items-center gap-1 rounded-[4px] font-mono text-[10px] font-semibold tracking-[0.12em] uppercase transition-colors cursor-pointer ${
              isLast
                ? 'bg-[#FF4D00] text-[#0B0B0C] hover:bg-[#F2F1ED]'
                : 'bg-[#F2F1ED] text-[#0B0B0C] hover:bg-[#FF4D00]'
            }`}
          >
            <span>{isLast ? 'START CREATING' : 'NEXT'}</span>
            {!isLast && <ArrowRight size={11} strokeWidth={1.75} />}
          </button>
        </div>
      </div>
    </div>
  );
}
