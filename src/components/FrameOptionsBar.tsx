import { Calendar, Grid } from 'lucide-react';
import { FOUR_CUT_COLORS, STORY_MATTE_COLORS } from '../frames/registry';
import type {
  BoothFrameId,
  DateStampMode,
  FourCutColorId,
  FrameOptions,
  StoryFitMode,
  StoryMatteColorId,
} from '../frames/types';

interface FrameOptionsBarProps {
  frameId: BoothFrameId;
  options: FrameOptions;
  onChangeOptions: (next: Partial<FrameOptions>) => void;
  hasDateStampFilter: boolean;
}

const FOUR_CUT_ORDER: FourCutColorId[] = ['white', 'black', 'cream', 'silver'];
const STORY_FIT_ORDER: StoryFitMode[] = ['fill', 'blur', 'matte'];
const STORY_MATTE_ORDER: StoryMatteColorId[] = ['obsidian', 'cream', 'white'];

export function FrameOptionsBar({
  frameId,
  options,
  onChangeOptions,
  hasDateStampFilter,
}: FrameOptionsBarProps) {
  const showStory = frameId === 'story';
  const showPolaroid = frameId === 'polaroid';
  const showFourCut = frameId === '4-cut';

  const cycleStamp = () => {
    const order: DateStampMode[] = ['off', 'today', '98'];
    const next = order[(order.indexOf(options.dateStampMode) + 1) % order.length];
    onChangeOptions({ dateStampMode: next });
  };

  const stampLabel =
    options.dateStampMode === 'today'
      ? "TODAY"
      : options.dateStampMode === '98'
        ? "'98"
        : 'STAMP';

  return (
    <div className="flex items-center gap-2.5 flex-nowrap">
      {/* STORY 9:16 Fit Modes, Matte Swatches, and Safe-Zone Guide */}
      {showStory && (
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#0B0B0C] border border-white/[0.08] rounded-[3px] p-0.5">
            {STORY_FIT_ORDER.map((fit) => {
              const active = options.storyFit === fit;
              return (
                <button
                  key={fit}
                  type="button"
                  onClick={() => onChangeOptions({ storyFit: fit })}
                  className={`px-2 py-0.5 text-[9px] font-mono tracking-[0.1em] uppercase rounded-[2px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F2F1ED] text-[#0B0B0C]'
                      : 'text-[#7A7A82] hover:text-[#F2F1ED]'
                  }`}
                >
                  {fit}
                </button>
              );
            })}
          </div>

          {options.storyFit === 'matte' && (
            <div className="flex items-center gap-1.5">
              {STORY_MATTE_ORDER.map((cid) => {
                const info = STORY_MATTE_COLORS[cid];
                const active = options.storyMatteColor === cid;
                return (
                  <button
                    key={cid}
                    type="button"
                    title={info.label}
                    aria-label={`${info.label} story matte`}
                    onClick={() => onChangeOptions({ storyMatteColor: cid })}
                    className={`w-4 h-4 rounded-[2px] border transition-transform cursor-pointer ${
                      active
                        ? 'border-[#FF4D00] scale-110 ring-1 ring-[#FF4D00]/50'
                        : 'border-white/25 hover:scale-105'
                    }`}
                    style={{ backgroundColor: info.bg }}
                  />
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={() => onChangeOptions({ showStoryGuide: !options.showStoryGuide })}
            title="Toggle Instagram Story safe-zone guide"
            aria-label="Toggle Story safe-zone guide"
            className={`h-6 px-2 flex items-center gap-1 rounded-[3px] border text-[9px] font-mono tracking-[0.1em] uppercase transition-colors cursor-pointer ${
              options.showStoryGuide
                ? 'border-[#FF4D00] text-[#FF4D00] bg-[#FF4D00]/10'
                : 'border-white/[0.1] text-[#7A7A82] hover:text-[#F2F1ED]'
            }`}
          >
            <Grid size={10} strokeWidth={1.5} />
            <span>GUIDE</span>
          </button>
        </div>
      )}

      {/* Polaroid caption input */}
      {showPolaroid && (
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-mono tracking-[0.12em] uppercase text-[#7A7A82]">
            CAPTION
          </span>
          <input
            type="text"
            value={options.polaroidCaption}
            onChange={(e) => onChangeOptions({ polaroidCaption: e.target.value.slice(0, 36) })}
            placeholder="Write a note..."
            className="h-6 w-36 sm:w-48 px-2 bg-[#0B0B0C] border border-white/[0.12] rounded-[3px] text-[11px] font-mono text-[#F2F1ED] placeholder:text-[#7A7A82]/60 focus:outline-none focus:border-[#FF4D00]"
          />
        </div>
      )}

      {/* 4-Cut color swatches */}
      {showFourCut && (
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-mono tracking-[0.12em] uppercase text-[#7A7A82]">
            STOCK
          </span>
          <div className="flex items-center gap-1.5">
            {FOUR_CUT_ORDER.map((cid) => {
              const info = FOUR_CUT_COLORS[cid];
              const active = options.fourCutColor === cid;
              return (
                <button
                  key={cid}
                  type="button"
                  title={info.label}
                  aria-label={`${info.label} 4-cut border`}
                  onClick={() => onChangeOptions({ fourCutColor: cid })}
                  className={`w-4 h-4 rounded-[2px] border transition-transform cursor-pointer ${
                    active
                      ? 'border-[#FF4D00] scale-110 ring-1 ring-[#FF4D00]/50'
                      : 'border-white/25 hover:scale-105'
                  }`}
                  style={{ backgroundColor: info.bg }}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Optional Disposable date stamp toggle */}
      {hasDateStampFilter && options.dateStampMode === 'off' && (
        <button
          type="button"
          onClick={() => onChangeOptions({ showDateStamp: !options.showDateStamp })}
          className={`h-6 px-2 rounded-[3px] border text-[9px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer ${
            options.showDateStamp
              ? 'border-[#FF4D00] text-[#FF4D00] bg-[#FF4D00]/10'
              : 'border-white/[0.1] text-[#7A7A82] hover:text-[#F2F1ED]'
          }`}
        >
          DATE {options.showDateStamp ? 'ON' : 'OFF'}
        </button>
      )}

      {/* Universal 90s LCD Date Stamp toggle (cycles OFF -> TODAY -> '98) */}
      <button
        type="button"
        onClick={cycleStamp}
        title="Cycle 90s LCD date stamp (OFF / TODAY / '98)"
        aria-label={`90s LCD date stamp: ${options.dateStampMode}`}
        className={`h-6 px-2 flex items-center gap-1 rounded-[3px] border text-[9px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer shrink-0 ${
          options.dateStampMode !== 'off'
            ? 'border-[#FF4D00] text-[#F2F1ED] bg-[#FF4D00]/12'
            : 'border-white/[0.08] text-[#7A7A82] hover:text-[#F2F1ED]'
        }`}
      >
        <Calendar
          size={11}
          strokeWidth={1.5}
          className={options.dateStampMode !== 'off' ? 'text-[#FF4D00]' : 'text-[#7A7A82]'}
        />
        <span>{stampLabel}</span>
      </button>
    </div>
  );
}
