import { X } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';

export type CaptionLayoutKind = 'polaroid' | '4-cut' | 'duo-4-cut';
export type CaptionTone = 'dark' | 'light';

export const CAPTION_MAX_LENGTH = 28;

export function getCaptionPlacement(kind: CaptionLayoutKind): {
  bottomPct: number;
  fontScale: number;
} {
  switch (kind) {
    case 'polaroid':
      return { bottomPct: 12.2, fontScale: 0.036 };
    case '4-cut':
      return { bottomPct: 5.4, fontScale: 0.044 };
    case 'duo-4-cut':
      return { bottomPct: 2.4, fontScale: 0.022 };
  }
}

export function drawPrintCaptionToContext(
  ctx: CanvasRenderingContext2D,
  caption: string,
  width: number,
  height: number,
  kind: CaptionLayoutKind,
  tone: CaptionTone
): void {
  const text = caption.trim().toUpperCase();
  if (!text) return;

  const { bottomPct, fontScale } = getCaptionPlacement(kind);
  const fontSize = Math.max(10, Math.round(width * fontScale));
  const y = Math.round(height * (1 - bottomPct / 100));

  ctx.save();
  ctx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = tone === 'dark' ? '#1A1A1C' : '#F2F1ED';
  ctx.fillText(text, width * 0.5, y, width * 0.86);
  ctx.restore();
}

interface CaptionTrayProps {
  value: string;
  onChange: (next: string) => void;
  onDone: () => void;
  onFocusChange?: (focused: boolean) => void;
}

export function CaptionTray({
  value,
  onChange,
  onDone,
  onFocusChange,
}: CaptionTrayProps) {
  return (
    <div className="w-full max-w-md bg-[#141416] border border-white/[0.1] rounded-[4px] px-3 py-2 flex items-center gap-2 machined-surface animate-tray-enter">
      <input
        type="text"
        value={value}
        maxLength={CAPTION_MAX_LENGTH}
        autoFocus
        placeholder="DEC 22 // WITH YOU"
        aria-label="Print caption"
        onFocus={() => onFocusChange?.(true)}
        onBlur={() => onFocusChange?.(false)}
        onChange={(e) => onChange(e.target.value.toUpperCase().slice(0, CAPTION_MAX_LENGTH))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            soundEngine.playTick();
            onDone();
          }
        }}
        className="flex-1 min-w-0 h-7 px-2 rounded-[3px] bg-[#0B0B0C] border border-white/[0.08] font-mono text-[11px] tracking-wider uppercase text-[#F2F1ED] placeholder:text-[#7A7A82]/55 focus:outline-none focus:border-[#FF4D00]"
      />

      <span className="shrink-0 font-mono text-[10px] tracking-[0.08em] text-[#7A7A82] tabular-nums">
        {value.length}/{CAPTION_MAX_LENGTH}
      </span>

      {value.length > 0 && (
        <button
          type="button"
          onClick={() => {
            soundEngine.playTick();
            onChange('');
          }}
          title="Clear caption"
          aria-label="Clear caption"
          className="shrink-0 w-7 h-7 flex items-center justify-center rounded-[3px] border border-white/[0.08] bg-[#0B0B0C] text-[#7A7A82] hover:text-[#FF4D00] hover:border-[#FF4D00] transition-colors cursor-pointer"
        >
          <X size={12} strokeWidth={1.5} />
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          soundEngine.playTick();
          onDone();
        }}
        className="shrink-0 h-7 px-2.5 rounded-[3px] bg-[#F2F1ED] text-[#0B0B0C] font-mono text-[10px] font-semibold tracking-[0.12em] uppercase hover:bg-[#FF4D00] transition-colors cursor-pointer"
      >
        DONE
      </button>
    </div>
  );
}
