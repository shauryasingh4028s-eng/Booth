import { memo, useState } from 'react';
import {
  PHOTOGRAPHIC_FRAMES,
  type PhotographicFrameLayoutId,
} from '../data/frames';
import { soundEngine } from '../audio/soundEngine';

interface FrameTrayProps {
  layoutId: PhotographicFrameLayoutId;
  selectedFrameId: string;
  onSelectFrame: (frameId: string) => void;
}

export const FrameTray = memo(function FrameTray({
  layoutId,
  selectedFrameId,
  onSelectFrame,
}: FrameTrayProps) {
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});
  const isStrip = layoutId === '4-strip';

  return (
    <div className="w-full max-w-2xl bg-[#161618] border border-white/[0.09] rounded-lg overflow-hidden machined-surface animate-tray-enter">
      <div className="px-3 py-1.5 border-b border-white/[0.09] flex items-center justify-between gap-2">
        <span className="text-[9px] font-mono tracking-[0.14em] uppercase text-[#8E8E96]">
          {isStrip ? '4-STRIP FRAMES' : 'POLAROID FRAMES'}
        </span>
        <span className="text-[9px] font-mono tracking-[0.1em] uppercase text-[#F4F3EF]/85">
          {PHOTOGRAPHIC_FRAMES.find((f) => f.id === selectedFrameId)?.label ?? 'CLASSIC'}
        </span>
      </div>

      <div className="flex items-center gap-2 px-3 py-2 overflow-x-auto no-scrollbar">
        {PHOTOGRAPHIC_FRAMES.map((frame) => {
          const active = selectedFrameId === frame.id;
          const layout = frame.layouts?.[layoutId] ?? null;
          const broken = brokenIds[frame.id];

          return (
            <button
              key={frame.id}
              type="button"
              onClick={() => {
                soundEngine.playFrameSnap();
                onSelectFrame(frame.id);
              }}
              className={`shrink-0 flex flex-col items-center gap-1 p-1.5 rounded-lg border transition-all cursor-pointer ${
                active
                  ? 'border-[#FF4D00] ring-[1.5px] ring-[#FF4D00]/75 bg-[#FF4D00]/12 -translate-y-[1px]'
                  : 'border-white/[0.09] bg-[#202024] hover:border-white/[0.24]'
              }`}
              title={frame.label}
              aria-label={`Select ${frame.label} frame`}
            >
              <div
                className={`flex items-center justify-center overflow-hidden rounded-[2px] bg-[#141416] ${
                  isStrip ? 'w-7 h-16' : 'w-12 h-14'
                }`}
              >
                {layout && !broken ? (
                  <img
                    src={layout.src}
                    alt={frame.label}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    onError={() =>
                      setBrokenIds((prev) => ({ ...prev, [frame.id]: true }))
                    }
                    className="w-full h-full object-contain pointer-events-none select-none"
                  />
                ) : (
                  <div
                    className={`border border-white/25 bg-[#F2F1ED]/90 ${
                      isStrip ? 'w-4 h-12' : 'w-9 h-11'
                    } flex flex-col items-center justify-start p-0.5 gap-0.5`}
                  >
                    {isStrip ? (
                      <>
                        <span className="w-full flex-1 bg-[#141416]" />
                        <span className="w-full flex-1 bg-[#141416]" />
                        <span className="w-full flex-1 bg-[#141416]" />
                        <span className="w-full flex-1 bg-[#141416]" />
                      </>
                    ) : (
                      <span className="w-full h-[72%] bg-[#141416]" />
                    )}
                  </div>
                )}
              </div>
              <span
                className={`text-[8px] font-mono tracking-[0.08em] uppercase max-w-[68px] truncate ${
                  active ? 'text-[#FF4D00] font-semibold' : 'text-[#7A7A82]'
                }`}
              >
                {frame.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
});
