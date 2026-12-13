import { useState } from 'react';
import { Clock, Heart, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { FILTER_CATEGORIES } from '../filters/registry';
import type { FilterCategoryId, FilterDefinition, UserControls } from '../filters/types';
import type { BoothFrameId, FrameOptions } from '../frames/types';
import { FrameOptionsBar } from './FrameOptionsBar';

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
}

export function ControlDeck({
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
}: ControlDeckProps) {
  const [mobileTuneOpen, setMobileTuneOpen] = useState(false);

  const hasDateStampFilter = activeFilter.params.postMode === 'date-stamp';
  const showContextBar =
    frameId === 'story' ||
    frameId === 'polaroid' ||
    frameId === '4-cut' ||
    hasDateStampFilter;

  const sliders: Array<{ key: keyof UserControls; label: string }> = [
    { key: 'intensity', label: 'INTENSITY' },
    { key: 'grain', label: 'GRAIN' },
    { key: 'glow', label: 'GLOW' },
  ];

  const isFavTab = activeTab === 'fav';
  const isRecentTab = activeTab === 'recent';

  return (
    <section
      className="shrink-0 w-full bg-[#141416] border-t border-white/[0.08] flex flex-col select-none z-20"
      aria-label="Filter and optics control deck"
    >
      {/* Contextual Frame Options bar on mobile (when active) */}
      {showContextBar && (
        <div className="md:hidden border-b border-white/[0.06] px-3 py-1.5 flex items-center overflow-x-auto no-scrollbar overscroll-x-contain bg-[#111113]">
          <FrameOptionsBar
            frameId={frameId}
            options={frameOptions}
            onChangeOptions={onFrameOptionsChange}
            hasDateStampFilter={hasDateStampFilter}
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
              hasDateStampFilter={hasDateStampFilter}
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
        <div className="relative flex-1 min-w-0 flex items-stretch">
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
                          ? 'border-[#FF4D00] ring-1 ring-[#FF4D00]/40'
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
                      className="fav-heart-btn absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/55 backdrop-blur-[2px] flex items-center justify-center transition-all duration-150 hover:scale-110 active:scale-95 cursor-pointer z-10"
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
    </section>
  );
}
