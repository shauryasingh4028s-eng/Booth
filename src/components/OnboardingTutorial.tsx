import { useEffect, useState } from 'react';
import { ArrowRight, Camera, Layers, Sparkles } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';

export const TUTORIAL_STORAGE_KEY = 'booth_tutorial_done';

const STEPS = [
  {
    code: '01 / 03',
    title: 'SOLO OR DUO',
    body: 'Take photos solo, or tap DUO to share a link and shoot strips with a friend in real time.',
    Icon: Camera,
  },
  {
    code: '02 / 03',
    title: 'FILTER & LAYOUT',
    body: 'Pick a film filter and choose SINGLE, POLAROID, 4-STRIP, or STORY.',
    Icon: Layers,
  },
  {
    code: '03 / 03',
    title: 'SNAP & DECORATE',
    body: 'Press the orange shutter. Add vintage STICKERS, DRAW on your print, and save.',
    Icon: Sparkles,
  },
];

interface OnboardingTutorialProps {
  open: boolean;
  onClose: () => void;
}

export function OnboardingTutorial({ open, onClose }: OnboardingTutorialProps) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!open) return null;

  const finish = () => {
    try {
      window.localStorage.setItem(TUTORIAL_STORAGE_KEY, 'true');
    } catch {
      // ignore storage errors
    }
    soundEngine.playTick();
    onClose();
  };

  const current = STEPS[step];
  const Icon = current.Icon;
  const isLast = step === STEPS.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="BOOTH quick start guide"
      onClick={finish}
      className="fixed inset-0 bg-[#0B0B0C]/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-[#141416] border border-white/[0.12] rounded-[4px] p-5 font-mono shadow-[0_24px_60px_rgba(0,0,0,0.75)] space-y-5"
      >
        {/* Header: Step Counter + SKIP */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] led-pulse" />
            <span className="text-[10px] tracking-[0.14em] text-[#7A7A82] tabular-nums">
              {current.code}
            </span>
          </div>
          <button
            type="button"
            onClick={finish}
            className="text-[10px] tracking-[0.14em] uppercase text-[#7A7A82] hover:text-[#F2F1ED] transition-colors cursor-pointer"
          >
            SKIP
          </button>
        </div>

        {/* Step Body */}
        <div className="space-y-2.5 py-1">
          <div className="w-9 h-9 rounded-[4px] bg-[#0B0B0C] border border-white/[0.08] flex items-center justify-center text-[#FF4D00]">
            <Icon size={16} strokeWidth={1.5} />
          </div>
          <h3 className="text-[13px] font-semibold tracking-[0.16em] text-[#F2F1ED] uppercase">
            {current.title}
          </h3>
          <p className="font-sans text-[13px] leading-relaxed text-[#F2F1ED]/80">
            {current.body}
          </p>
        </div>

        {/* Step Dots + Action */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1.5">
            {STEPS.map((s, idx) => (
              <button
                key={s.code}
                type="button"
                aria-label={`Step ${idx + 1}`}
                onClick={() => {
                  soundEngine.playTick();
                  setStep(idx);
                }}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === step ? 'w-5 bg-[#FF4D00]' : 'w-1.5 bg-white/20 hover:bg-white/40'
                }`}
              />
            ))}
          </div>

          {isLast ? (
            <button
              type="button"
              onClick={finish}
              className="h-8 px-3.5 rounded-[4px] bg-[#FF4D00] text-[#0B0B0C] text-[10px] font-semibold tracking-[0.14em] uppercase hover:bg-[#F2F1ED] transition-colors cursor-pointer"
            >
              START SHOOTING
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                setStep((s) => Math.min(STEPS.length - 1, s + 1));
              }}
              className="h-8 px-3.5 flex items-center gap-1.5 rounded-[4px] bg-[#F2F1ED] text-[#0B0B0C] text-[10px] font-semibold tracking-[0.14em] uppercase hover:bg-[#FF4D00] transition-colors cursor-pointer"
            >
              <span>NEXT</span>
              <ArrowRight size={11} strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
