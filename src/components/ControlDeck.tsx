import { memo, useRef, useState } from 'react';
import {
  Clock,
  Heart,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { FILTER_CATEGORIES, FILTERS } from '../filters/registry';
import type { FilterCategoryId, FilterDefinition, UserControls } from '../filters/types';
import { BOOTH_FRAMES } from '../frames/registry';
import type { BoothFrameId, FrameOptions } from '../frames/types';
import { FrameOptionsBar } from './FrameOptionsBar';
import type { SourceMode } from './TopBar';

export type ControlTabId = FilterCategoryId | 'fav' | 'recent';

interface ControlDeckProps {
  activeTab: ControlTabId;
  onTabChange: (tab: ControlTabId) => void;
  visibleFilters: FilterDefinition[];
  activeFilter: FilterDefinition;
  onSelectFilter: (filter: FilterDefinition) => void;
  controls: UserControls;
  onControlChange: (key: keyof UserControls, value: number) => void;
  onResetControls: () => void;
  thumbs: Record<string, string>;
  frameId: BoothFrameId;
  frameOptions: FrameOptions;
  onFrameOptionsChange: (next: Partial<FrameOptions>) => void;
  favoriteCount: number;
  isFavorite: (id: string) => boolean;
  onToggleFavorite: (id: string) => void;
  onClearRecent: () => void;
  // Mobile thumb-zone dock props
  sourceMode?: SourceMode;
  onFrameChange?: (frame: BoothFrameId) => void;
  onShuffle?: () => void;
  onFilesSelected?: (files: FileList) => void;
  onShutter?: () => void;
  shutterDisabled?: boolean;
  manualShotCount?: number;
  onDiscardStrip?: () => void;
  onFlipCamera?: () => void;
  ringLight?: boolean;
  onToggleRingLight?: () => void;
  hasPhoto?: boolean;
  onSave?: () => void;
}

export const ControlDeck = memo(function ControlDeck({
  activeTab,
  onTabChange,
  visibleFilters,
  activeFilter,
  onSelectFilter,
  controls,
  onControlChange,
  onResetControls,
  thumbs,
  frameId,
  frameOptions,
  onFrameOptionsChange,
  favoriteCount,
  isFavorite,
  onToggleFavorite,
  onClearRecent,
  sourceMode = 'camera',
  onFrameChange,
  onShuffle,
  onFilesSelected,
  onShutter,
  shutterDisabled = false,
  manualShotCount = 0,
  onDiscardStrip,
  onFlipCamera,
  ringLight = false,
  onToggleRingLight,
  hasPhoto = false,
  onSave,
}: ControlDeckProps) {
  const [mobileTuneOpen, setMobileTuneOpen] = useState(false);
  const mobileUploadRef = useRef<HTMLInputElement | null>(null);

  const showContextBar =
    frameId === 'story' || frameId === 'polaroid' || frameId === '4-cut';

  const sliders: Array<{ key: keyof UserControls; label: string }> = [
    { key: 'intensity', label: 'INTENSITY' },
    { key: 'grain', label: 'GRAIN' },
    { key: 'glow', label: 'GLOW' },
  ];

  const isFavTab = activeTab === 'fav';
  const isRecentTab = activeTab === 'recent';

  return (
    <section
      className="shrink-0 w-full bg-[#161618] border-t border-white/[0.09] flex flex-col select-none z-20 machined-surface darkroom-grain"
      aria-label="Filter and optics control deck"
    >
      {/* Mobile-only 3-Row Native Camera Thumb-Zone Dock (< 768px) */}
      <div className="md:hidden flex flex-col">
        <input
          ref={mobileUploadRef}
          type="file"
          accept="image/*"
          multiple={frameId === '4-cut'}
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onFilesSelected?.(e.target.files);
            }
            e.target.value = '';
          }}
        />

        {/* Row 1: Single-line horizontal Layout Strip */}
        {sourceMode !== 'duo' && onFrameChange && (
          <div
            data-tour="layout-duo"
            className="px-3 py-1.5 border-b border-white/[0.06] flex items-center gap-1.5 flex-nowrap overflow-x-auto no-scrollbar overscroll-x-contain"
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
                  className={`shrink-0 px-3 py-1 text-[10px] font-mono font-medium tracking-[0.12em] uppercase rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#F4F3EF] text-[#0E0E10] border-[#F4F3EF]'
                      : 'bg-[#202024] text-[#8E8E96] border-white/[0.09]'
                  }`}
                >
                  {frame.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Row 2: Compact horizontal Filter Strip with Shuffle button */}
        <div
          data-tour="filters"
          className="px-3 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar overscroll-x-contain"
        >
          {onShuffle && (
            <button
              type="button"
              onClick={onShuffle}
              aria-label="Shuffle random filter"
              className="shrink-0 w-10 h-[54px] rounded-lg border border-white/[0.09] bg-[#202024] flex flex-col items-center justify-center gap-1 text-[#8E8E96] hover:text-[#F4F3EF] cursor-pointer"
            >
              <Shuffle size={14} strokeWidth={1.5} />
              <span className="text-[8px] font-mono tracking-[0.08em] uppercase">RAND</span>
            </button>
          )}
          {FILTERS.map((filter) => {
            const isActive = filter.id === activeFilter.id;
            const thumbUrl = thumbs[filter.id];
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => onSelectFilter(filter)}
                className="shrink-0 w-[72px] flex flex-col items-start gap-1 text-left cursor-pointer"
              >
                <div
                  className={`relative w-[72px] h-[50px] rounded-[4px] overflow-hidden border transition-all ${
                    isActive
                      ? 'border-[#FF4D00] ring-[1.5px] ring-[#FF4D00]/75 -translate-y-[1px]'
                      : 'border-white/[0.1]'
                  }`}
                  style={
                    !thumbUrl
                      ? {
                          background: `linear-gradient(135deg, ${filter.swatch[0]} 0%, ${filter.swatch[1]} 100%)`,
                        }
                      : { backgroundColor: '#0B0B0C' }
                  }
                >
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={filter.name}
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-end p-1">
                      <span className="text-[8px] font-mono text-white/80 bg-black/40 px-1 rounded-[2px]">
                        {filter.code}
                      </span>
                    </div>
                  )}
                </div>
                <span
                  className={`w-full truncate text-[9px] font-mono tracking-[0.02em] ${
                    isActive ? 'text-[#F2F1ED]' : 'text-[#7A7A82]'
                  }`}
                >
                  {filter.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* Row 3: Native Camera Shutter Dock (3 clean slots) */}
        {sourceMode !== 'duo' && (
          <div className="px-4 pt-1 pb-2.5 flex items-center justify-between gap-3">
            {/* Left: UPLOAD */}
            <button
              type="button"
              onClick={() => mobileUploadRef.current?.click()}
              className="min-w-[60px] h-11 px-2.5 flex flex-col items-center justify-center gap-0.5 rounded-lg border border-white/[0.09] bg-[#202024] text-[#F4F3EF] cursor-pointer"
            >
              <ImagePlus size={16} strokeWidth={1.5} className="text-[#8E8E96]" />
              <span className="text-[8px] font-mono tracking-[0.1em] uppercase text-[#8E8E96]">
                UPLOAD
              </span>
            </button>

            {/* Center: Prominent Signal Orange Shutter (+ RETAKE only during partial 4-STRIP) */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                data-tour="shutter"
                disabled={sourceMode === 'camera' && shutterDisabled}
                onClick={() => {
                  if (sourceMode === 'upload') {
                    if (hasPhoto) {
                      onSave?.();
                    } else {
                      onShutter?.();
                    }
                  } else {
                    onShutter?.();
                  }
                }}
                aria-label={
                  sourceMode === 'upload' && hasPhoto ? 'Develop print' : 'Capture photo'
                }
                className={`relative w-16 h-16 rounded-full border-2 border-[#F2F1ED] bg-[#141416] p-1 flex items-center justify-center cursor-pointer ${
                  sourceMode === 'camera' && shutterDisabled
                    ? 'opacity-50 cursor-not-allowed'
                    : ''
                }`}
              >
                <span className="hw-shutter-disc w-full h-full rounded-full bg-[#FF4D00] flex items-center justify-center">
                  {sourceMode === 'upload' && hasPhoto ? (
                    <span className="text-[10px] font-mono font-semibold tracking-[0.1em] text-[#0B0B0C] uppercase">
                      PRINT
                    </span>
                  ) : manualShotCount > 0 && frameId === '4-cut' ? (
                    <span className="text-[11px] font-mono font-semibold text-[#0B0B0C] tabular-nums">
                      {manualShotCount}/4
                    </span>
                  ) : null}
                </span>
              </button>

              {manualShotCount > 0 && onDiscardStrip && (
                <button
                  type="button"
                  onClick={onDiscardStrip}
                  disabled={shutterDisabled}
                  className="h-10 px-2.5 flex items-center gap-1 rounded-[4px] border border-white/[0.14] bg-[#141416] text-[9px] font-mono tracking-[0.1em] uppercase text-[#F2F1ED] cursor-pointer"
                >
                  <RotateCcw size={11} strokeWidth={1.5} />
                  <span>RETAKE</span>
                </button>
              )}
            </div>

            {/* Right: FLIP & LIGHT */}
            <div className="flex items-center gap-1.5">
              {onFlipCamera && (
                <button
                  type="button"
                  onClick={onFlipCamera}
                  disabled={shutterDisabled}
                  aria-label="Flip camera"
                  className="w-10 h-10 flex items-center justify-center rounded-full border border-white/[0.09] bg-[#202024] text-[#F4F3EF] cursor-pointer"
                >
                  <RefreshCw size={15} strokeWidth={1.5} />
                </button>
              )}
              {onToggleRingLight && (
                <button
                  type="button"
                  onClick={onToggleRingLight}
                  aria-label="Toggle ring light"
                  className={`w-10 h-10 flex items-center justify-center rounded-full border cursor-pointer ${
                    ringLight
                      ? 'border-[#F4F3EF] bg-[#FFF4E4] text-[#0E0E10]'
                      : 'border-white/[0.09] bg-[#202024] text-[#F4F3EF]'
                  }`}
                >
                  <Sun size={15} strokeWidth={1.5} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Desktop Control Deck (>= 768px) */}
      <div className="hidden md:flex flex-col">
      {/* Contextual Frame Options bar on mobile (when relevant) */}
      {showContextBar && (
        <div className="md:hidden border-b border-white/[0.06] px-3 py-1.5 flex items-center overflow-x-auto no-scrollbar overscroll-x-contain bg-[#111113]">
          <FrameOptionsBar
            frameId={frameId}
            options={frameOptions}
            onChangeOptions={onFrameOptionsChange}
          />
        </div>
      )}

      {/* Top Strip: Quick Utility Tabs + 7 Category Tabs + Desktop Frame Options / Mobile TUNE */}
      <div className="min-h-9 border-b border-white/[0.08] px-3 sm:px-4 flex items-center justify-between gap-2">
        <div
          className="flex-1 min-w-0 flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar overscroll-x-contain"
          role="tablist"
        >
          {/* Favorites Quick Tab */}
          <button
            type="button"
            role="tab"
            aria-selected={isFavTab}
            onClick={() => onTabChange('fav')}
            className={`relative h-9 px-2.5 sm:px-3 flex items-center gap-1.5 text-[10px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isFavTab ? 'text-[#F2F1ED]' : 'text-[#7A7A82] hover:text-[#F2F1ED]'
            }`}
          >
            <Heart
              size={12}
              strokeWidth={1.5}
              className={
                isFavTab
                  ? 'text-[#FF4D00]'
                  : favoriteCount > 0
                    ? 'text-[#7A7A82]'
                    : 'text-[#7A7A82]/70'
              }
            />
            <span>FAV</span>
            {favoriteCount > 0 && (
              <span className="text-[#7A7A82] tabular-nums">{favoriteCount}</span>
            )}
            {isFavTab && (
              <span className="absolute bottom-0 left-2 right-2 h-[2px] bg-[#FF4D00]" />
            )}
          </button>

          {/* Recent Quick Tab */}
          <button
            type="button"
            role="tab"
            aria-selected={isRecentTab}
            onClick={() => onTabChange('recent')}
            className={`relative h-9 px-2.5 sm:px-3 flex items-center gap-1.5 text-[10px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isRecentTab ? 'text-[#F2F1ED]' : 'text-[#7A7A82] hover:text-[#F2F1ED]'
            }`}
          >
            <Clock
              size={12}
              strokeWidth={1.5}
              className={isRecentTab ? 'text-[#FF4D00]' : 'text-[#7A7A82]/70'}
            />
            <span>RECENT</span>
            {isRecentTab && (
              <span className="absolute bottom-0 left-2 right-2 h-[2px] bg-[#FF4D00]" />
            )}
          </button>

          {/* Hairline vertical divider */}
          <span className="w-px h-3.5 bg-white/10 mx-1 shrink-0" aria-hidden="true" />

          {FILTER_CATEGORIES.map((cat) => {
            const active = activeTab === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(cat.id)}
                className={`relative h-9 px-2.5 sm:px-3 flex items-center gap-1.5 text-[10px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active ? 'text-[#F2F1ED]' : 'text-[#7A7A82] hover:text-[#F2F1ED]'
                }`}
              >
                <span className={active ? 'text-[#FF4D00]' : 'text-[#7A7A82]/60'}>
                  {cat.code}
                </span>
                <span>{cat.label}</span>
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-[2px] bg-[#FF4D00]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Desktop contextual frame options */}
        {showContextBar && (
          <div className="hidden md:flex items-center shrink-0 py-1">
            <FrameOptionsBar
              frameId={frameId}
              options={frameOptions}
              onChangeOptions={onFrameOptionsChange}
            />
          </div>
        )}

        {/* Mobile TUNE toggle button */}
        <button
          type="button"
          onClick={() => setMobileTuneOpen((open) => !open)}
          aria-expanded={mobileTuneOpen}
          className={`md:hidden shrink-0 h-6 px-2 flex items-center gap-1 rounded-[3px] border text-[9px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer ${
            mobileTuneOpen
              ? 'border-[#FF4D00] text-[#FF4D00] bg-[#FF4D00]/10'
              : 'border-white/[0.12] text-[#7A7A82]'
          }`}
        >
          <SlidersHorizontal size={11} strokeWidth={1.5} />
          <span>TUNE</span>
        </button>
      </div>

      {/* Collapsible Mobile Tune Drawer */}
      {mobileTuneOpen && (
        <div className="md:hidden border-b border-white/[0.08] bg-[#111113] px-3 py-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-mono tracking-[0.14em] uppercase text-[#7A7A82]">
              OPTICS // {activeFilter.code}
            </span>
            <button
              type="button"
              onClick={onResetControls}
              className="flex items-center gap-1 text-[9px] font-mono tracking-[0.12em] uppercase text-[#7A7A82] hover:text-[#FF4D00] transition-colors cursor-pointer"
            >
              <RotateCcw size={10} strokeWidth={1.75} />
              <span>RESET</span>
            </button>
          </div>
          {sliders.map(({ key, label }) => (
            <label key={key} className="flex items-center gap-3">
              <span className="w-16 shrink-0 text-[9px] font-mono tracking-[0.12em] uppercase text-[#7A7A82]">
                {label}
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(controls[key])}
                onChange={(e) => onControlChange(key, Number(e.target.value))}
                className="booth-slider flex-1"
              />
              <span className="w-7 shrink-0 text-right text-[10px] font-mono tabular-nums text-[#F2F1ED]">
                {Math.round(controls[key])}
              </span>
            </label>
          ))}
        </div>
      )}

      {/* Main Strip: Horizontally Scrollable Filter Rail + Desktop Right Adjustment Module */}
      <div className="flex flex-col md:flex-row md:items-stretch">
        {/* Filter Rail */}
        <div
          data-tour="filters"
          className="relative flex-1 min-w-0 flex items-stretch"
        >
          <div className="flex-1 min-w-0 h-[108px] md:h-[112px] px-3 sm:px-4 py-2.5 md:py-3 flex items-center gap-2.5 overflow-x-auto booth-scroll overscroll-x-contain">
            {visibleFilters.length === 0 ? (
              <div className="w-full h-full flex items-center justify-center px-2">
                <p className="text-[11px] font-mono tracking-[0.02em] text-[#7A7A82] text-center whitespace-nowrap overflow-hidden text-ellipsis">
                  {isFavTab
                    ? 'No favorites yet — hover a filter and click the heart, or press F.'
                    : 'Filters you try will appear here.'}
                </p>
              </div>
            ) : (
              visibleFilters.map((filter) => {
                const isActive = filter.id === activeFilter.id;
                const fav = isFavorite(filter.id);
                const thumbUrl = thumbs[filter.id];
                return (
                  <div
                    key={filter.id}
                    className="group relative shrink-0 w-[94px] flex flex-col items-start gap-1.5 text-left"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectFilter(filter)}
                      className={`relative w-[94px] h-[68px] rounded-[4px] overflow-hidden border transition-all cursor-pointer focus:outline-none ${
                        isActive
                          ? 'border-[#FF4D00] ring-[1.5px] ring-[#FF4D00]/75 -translate-y-[1px]'
                          : 'border-white/[0.1] group-hover:border-white/[0.28]'
                      }`}
                      style={
                        !thumbUrl
                          ? {
                              background: `linear-gradient(135deg, ${filter.swatch[0]} 0%, ${filter.swatch[1]} 100%)`,
                            }
                          : { backgroundColor: '#0B0B0C' }
                      }
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={filter.name}
                          draggable={false}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-end justify-start p-1.5">
                          <span className="text-[9px] font-mono font-medium tracking-[0.1em] text-white/80 bg-black/35 px-1 rounded-[2px]">
                            {filter.code}
                          </span>
                        </div>
                      )}
                      {isActive && (
                        <span className="absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full bg-[#FF4D00] shadow-[0_0_6px_rgba(255,77,0,0.9)]" />
                      )}
                    </button>

                    {/* Favorite Heart Toggle */}
                    <button
                      type="button"
                      data-favorited={fav ? 'true' : 'false'}
                      aria-label={
                        fav
                          ? `Remove ${filter.name} from favorites`
                          : `Add ${filter.name} to favorites`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(filter.id);
                      }}
                      className="fav-heart-btn absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[rgba(22,22,24,0.88)] flex items-center justify-center transition-all duration-150 hover:scale-110 active:scale-95 cursor-pointer z-10"
                    >
                      <Heart
                        size={12}
                        strokeWidth={1.5}
                        className={`transition-transform duration-150 ${
                          fav
                            ? 'fill-[#FF4D00] text-[#FF4D00] scale-110'
                            : 'text-[#F2F1ED]'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectFilter(filter)}
                      className={`w-full truncate text-[10px] font-mono tracking-[0.02em] transition-colors text-left cursor-pointer ${
                        isActive ? 'text-[#F2F1ED]' : 'text-[#7A7A82] group-hover:text-[#F2F1ED]'
                      }`}
                    >
                      {filter.name}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Understated CLEAR button tucked at the right edge of the RECENT rail */}
          {isRecentTab && visibleFilters.length > 0 && (
            <div className="shrink-0 flex items-center pr-3 sm:pr-4 pl-2 border-l border-white/[0.06] bg-[#141416]">
              <button
                type="button"
                onClick={onClearRecent}
                className="text-[9px] font-mono tracking-[0.14em] uppercase text-[#7A7A82] hover:text-[#F2F1ED] transition-colors cursor-pointer"
              >
                CLEAR
              </button>
            </div>
          )}
        </div>

        {/* Desktop Right Adjustment Module: Permanently visible on md: and up */}
        <div className="hidden md:flex shrink-0 w-[264px] lg:w-[272px] border-l border-white/[0.08] px-4 py-2.5 flex-col justify-center gap-1.5 bg-[#111113]">
          <div className="flex items-center justify-between mb-0.5">
            <span className="text-[9px] font-mono tracking-[0.14em] uppercase text-[#7A7A82]">
              OPTICS // {activeFilter.code}
            </span>
            <button
              type="button"
              onClick={onResetControls}
              className="flex items-center gap-1 text-[9px] font-mono tracking-[0.12em] uppercase text-[#7A7A82] hover:text-[#FF4D00] transition-colors cursor-pointer"
              title="Reset filter defaults"
            >
              <RotateCcw size={10} strokeWidth={1.75} />
              <span>RESET</span>
            </button>
          </div>

          {sliders.map(({ key, label }) => (
            <label key={key} className="flex items-center gap-3">
              <span className="w-16 shrink-0 text-[9px] font-mono tracking-[0.12em] uppercase text-[#7A7A82]">
                {label}
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(controls[key])}
                onChange={(e) => onControlChange(key, Number(e.target.value))}
                className="booth-slider flex-1"
              />
              <span className="w-7 shrink-0 text-right text-[10px] font-mono tabular-nums text-[#F2F1ED]">
                {Math.round(controls[key])}
              </span>
            </label>
          ))}
        </div>
      </div>
      </div>
    </section>
  );
});
