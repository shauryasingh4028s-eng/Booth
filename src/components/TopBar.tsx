import { Volume2, VolumeX, Shuffle, Download } from 'lucide-react';
import { BOOTH_FRAMES } from '../frames/registry';
import type { BoothFrameId } from '../frames/types';

export type SourceMode = 'upload' | 'camera';

interface TopBarProps {
  sourceMode: SourceMode;
  onSourceModeChange: (mode: SourceMode) => void;
  frameId: BoothFrameId;
  onFrameChange: (frame: BoothFrameId) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onShuffle: () => void;
  onSave: () => void;
  canSave: boolean;
  isSaving: boolean;
}

export function TopBar({
  sourceMode,
  onSourceModeChange,
  frameId,
  onFrameChange,
  soundEnabled,
  onToggleSound,
  onShuffle,
  onSave,
  canSave,
  isSaving,
}: TopBarProps) {
  return (
    <div className="shrink-0 w-full bg-[#141416] border-b border-white/[0.08] select-none z-20">
      <header className="h-12 w-full px-3 sm:px-4 flex items-center justify-between gap-2">
        {/* Left: Wordmark + LED */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] led-pulse shrink-0" />
          <span className="text-[13px] font-semibold tracking-[0.2em] text-[#F2F1ED] uppercase">
            BOOTH
          </span>
        </div>

        {/* Center: Source Switch + Desktop Frame Selector */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div
            className="flex items-center bg-[#0B0B0C] border border-white/[0.08] rounded-[4px] p-0.5 shrink-0"
            role="group"
            aria-label="Input source"
          >
            {(['upload', 'camera'] as SourceMode[]).map((mode) => {
              const active = sourceMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onSourceModeChange(mode)}
                  className={`px-2.5 py-1 text-[10px] font-mono font-medium tracking-[0.12em] uppercase rounded-[2px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FF4D00] text-[#0B0B0C]'
                      : 'text-[#7A7A82] hover:text-[#F2F1ED]'
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>

          {/* Desktop Booth Output Frame Selector */}
          <div
            className="hidden md:flex items-center bg-[#0B0B0C] border border-white/[0.08] rounded-[4px] p-0.5 shrink-0"
            role="group"
            aria-label="Output frame"
          >
            {BOOTH_FRAMES.map((frame) => {
              const active = frameId === frame.id;
              return (
                <button
                  key={frame.id}
                  type="button"
                  onClick={() => onFrameChange(frame.id)}
                  className={`px-2.5 py-1 text-[10px] font-mono font-medium tracking-[0.12em] uppercase rounded-[2px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F2F1ED] text-[#0B0B0C]'
                      : 'text-[#7A7A82] hover:text-[#F2F1ED]'
                  }`}
                >
                  {frame.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute SFX' : 'Enable SFX'}
            aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            className="hidden sm:flex w-8 h-8 items-center justify-center rounded-[4px] border border-white/[0.08] text-[#7A7A82] hover:text-[#F2F1ED] hover:border-white/[0.18] transition-colors cursor-pointer"
          >
            {soundEnabled ? (
              <Volume2 size={14} strokeWidth={1.5} />
            ) : (
              <VolumeX size={14} strokeWidth={1.5} />
            )}
          </button>

          <button
            type="button"
            onClick={onShuffle}
            title="Shuffle filter"
            aria-label="Shuffle random filter"
            className="hidden sm:flex h-8 px-2.5 items-center gap-1.5 rounded-[4px] border border-white/[0.08] text-[10px] font-mono tracking-[0.1em] uppercase text-[#7A7A82] hover:text-[#F2F1ED] hover:border-white/[0.18] transition-colors cursor-pointer"
          >
            <Shuffle size={13} strokeWidth={1.5} />
            <span className="hidden lg:inline">SHUFFLE</span>
          </button>

          <button
            type="button"
            onClick={onSave}
            disabled={!canSave || isSaving}
            className={`min-h-[36px] md:min-h-0 h-8 px-3 sm:px-3.5 flex items-center gap-1.5 rounded-[4px] text-[10px] font-mono font-semibold tracking-[0.14em] uppercase transition-colors cursor-pointer ${
              canSave
                ? 'bg-[#F2F1ED] text-[#0B0B0C] hover:bg-[#FF4D00] hover:text-[#0B0B0C]'
                : 'bg-white/[0.06] text-[#7A7A82] cursor-not-allowed'
            }`}
          >
            <Download size={13} strokeWidth={1.75} />
            <span>{isSaving ? 'SAVING' : 'SAVE'}</span>
          </button>
        </div>
      </header>

      {/* Mobile-only compact horizontally scrollable frame selector strip */}
      <div className="md:hidden w-full border-t border-white/[0.06] px-3 py-1.5 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar overscroll-x-contain">
        <div
          className="flex items-center gap-1 shrink-0"
          role="group"
          aria-label="Output frame"
        >
          {BOOTH_FRAMES.map((frame) => {
            const active = frameId === frame.id;
            return (
              <button
                key={frame.id}
                type="button"
                onClick={() => onFrameChange(frame.id)}
                className={`px-2.5 py-1 text-[10px] font-mono font-medium tracking-[0.1em] uppercase rounded-[3px] border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#F2F1ED] text-[#0B0B0C] border-[#F2F1ED]'
                    : 'bg-[#0B0B0C] text-[#7A7A82] border-white/[0.08]'
                }`}
              >
                {frame.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onShuffle}
            aria-label="Shuffle random filter"
            className="w-7 h-7 flex items-center justify-center rounded-[3px] border border-white/[0.08] bg-[#0B0B0C] text-[#7A7A82]"
          >
            <Shuffle size={12} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            className="w-7 h-7 flex items-center justify-center rounded-[3px] border border-white/[0.08] bg-[#0B0B0C] text-[#7A7A82]"
          >
            {soundEnabled ? (
              <Volume2 size={12} strokeWidth={1.5} />
            ) : (
              <VolumeX size={12} strokeWidth={1.5} />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
