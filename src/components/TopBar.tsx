import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Shuffle, Download, X, Users, Trash2, HelpCircle, Grid3x3 } from 'lucide-react';
import { BOOTH_FRAMES } from '../frames/registry';
import type { BoothFrameId } from '../frames/types';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const displayStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return displayStandalone || iosStandalone;
}

function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isIos && isSafari;
}

function InstallButton() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState<boolean>(() => isStandaloneMode());
  const [iosAvailable] = useState<boolean>(() => isIosSafari());
  const [showIosPopover, setShowIosPopover] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setStandalone(true);
      setShowIosPopover(false);
    };
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onMqChange = (e: MediaQueryListEvent) => setStandalone(e.matches);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    mq?.addEventListener?.('change', onMqChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      mq?.removeEventListener?.('change', onMqChange);
    };
  }, []);

  useEffect(() => {
    if (!showIosPopover) return;
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowIosPopover(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIosPopover(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [showIosPopover]);

  if (standalone) return null;
  if (!deferredPrompt && !iosAvailable) return null;

  const handleClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      try {
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setDeferredPrompt(null);
        }
      } catch {
        setDeferredPrompt(null);
      }
      return;
    }
    setShowIosPopover((prev) => !prev);
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={handleClick}
        aria-label="Install BOOTH app"
        className="h-8 px-2.5 flex items-center gap-1.5 rounded-[4px] bg-[#141416] border border-white/[0.08] text-[10px] font-mono tracking-[0.1em] uppercase text-[#7A7A82] hover:text-[#F2F1ED] hover:border-white/[0.18] transition-colors cursor-pointer"
      >
        <Download size={12} strokeWidth={1.5} />
        <span className="hidden lg:inline">INSTALL</span>
      </button>

      {showIosPopover && (
        <div
          role="dialog"
          aria-label="Install on iOS"
          className="absolute right-0 top-10 w-60 p-3 rounded-[4px] bg-[#141416] border border-white/[0.12] shadow-[0_16px_40px_rgba(0,0,0,0.7)] z-50"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[9px] font-mono tracking-[0.14em] uppercase text-[#F2F1ED]">
              ADD TO HOME SCREEN
            </span>
            <button
              type="button"
              onClick={() => setShowIosPopover(false)}
              aria-label="Dismiss install guide"
              className="text-[#7A7A82] hover:text-[#F2F1ED] cursor-pointer"
            >
              <X size={12} strokeWidth={1.5} />
            </button>
          </div>
          <ol className="space-y-1.5 text-[11px] font-mono text-[#7A7A82]">
            <li>1. Tap the Share icon</li>
            <li>2. Select &quot;Add to Home Screen&quot;</li>
          </ol>
        </div>
      )}
    </div>
  );
}

export type SourceMode = 'upload' | 'camera' | 'duo';

interface TopBarProps {
  sourceMode: SourceMode;
  onSourceModeChange: (mode: SourceMode) => void;
  frameId: BoothFrameId;
  onFrameChange: (frame: BoothFrameId) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  alignEnabled: boolean;
  onToggleAlign: () => void;
  onShuffle: () => void;
  onSave: () => void;
  canSave: boolean;
  isSaving: boolean;
  canDiscard?: boolean;
  onDiscard?: () => void;
  onOpenTutorial: () => void;
}

export function TopBar({
  sourceMode,
  onSourceModeChange,
  frameId,
  onFrameChange,
  soundEnabled,
  onToggleSound,
  alignEnabled,
  onToggleAlign,
  onShuffle,
  onSave,
  canSave,
  isSaving,
  canDiscard = false,
  onDiscard,
  onOpenTutorial,
}: TopBarProps) {
  return (
    <div className="shrink-0 w-full bg-[#161618] border-b border-white/[0.09] select-none z-20 machined-surface">
      {/* Mobile-only minimal single-row Top Bar (< 768px) */}
      <header className="md:hidden h-12 w-full px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] shrink-0" />
            <span className="text-[13px] font-semibold tracking-[0.2em] text-[#F4F3EF] uppercase">
              BOOTH
            </span>
          </div>

          <button
            type="button"
            onClick={() =>
              onSourceModeChange(sourceMode === 'duo' ? 'camera' : 'duo')
            }
            className={`h-7 px-2.5 flex items-center gap-1.5 rounded-lg border text-[10px] font-mono font-medium tracking-[0.12em] uppercase transition-colors cursor-pointer ${
              sourceMode === 'duo'
                ? 'bg-[#FF4D00] text-[#0E0E10] border-[#FF4D00]'
                : 'bg-[#202024] text-[#F4F3EF] border-white/[0.09] hover:border-[#FF4D00]'
            }`}
          >
            <Users
              size={12}
              strokeWidth={1.5}
              className={sourceMode === 'duo' ? 'text-[#0E0E10]' : 'text-[#FF4D00]'}
            />
            <span>DUO</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleAlign}
            title={alignEnabled ? 'Hide aligner grid' : 'Show horizon aligner & grid'}
            aria-label={alignEnabled ? 'Hide aligner grid' : 'Show horizon aligner and grid'}
            className={`w-8 h-8 flex items-center justify-center rounded-full border transition-colors cursor-pointer ${
              alignEnabled
                ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#FF4D00]'
                : 'border-white/[0.09] bg-[#202024] text-[#8E8E96] hover:text-[#F4F3EF]'
            }`}
          >
            <Grid3x3 size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute SFX' : 'Enable SFX'}
            aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            className="w-8 h-8 flex items-center justify-center rounded-full border border-white/[0.09] bg-[#202024] text-[#8E8E96] hover:text-[#F4F3EF] transition-colors cursor-pointer"
          >
            {soundEnabled ? (
              <Volume2 size={14} strokeWidth={1.5} />
            ) : (
              <VolumeX size={14} strokeWidth={1.5} />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenTutorial}
            title="How to use BOOTH"
            aria-label="Open quick guide"
            className="w-8 h-8 flex items-center justify-center rounded-full border border-white/[0.09] bg-[#202024] text-[#8E8E96] hover:text-[#F4F3EF] transition-colors cursor-pointer"
          >
            <HelpCircle size={14} strokeWidth={1.5} />
          </button>
        </div>
      </header>

      {/* Desktop Top Bar (>= 768px) */}
      <header className="hidden md:flex h-12 w-full px-4 items-center justify-between gap-2">
        {/* Left: Wordmark + Static Hardware Indicator */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] shrink-0" />
          <span className="text-[13px] font-semibold tracking-[0.2em] text-[#F4F3EF] uppercase">
            BOOTH
          </span>
        </div>

        {/* Center: Source Switch + Desktop Frame Selector */}
        <div
          data-tour="layout-duo"
          className="flex items-center gap-2 sm:gap-3 min-w-0"
        >
          <div
            className="flex items-center bg-[#0E0E10] border border-white/[0.09] rounded-lg p-0.5 shrink-0"
            role="group"
            aria-label="Input source"
          >
            {(['upload', 'camera', 'duo'] as SourceMode[]).map((mode) => {
              const active = sourceMode === mode;
              const isDuo = mode === 'duo';
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onSourceModeChange(mode)}
                  className={`px-2 sm:px-2.5 py-1 flex items-center gap-1.5 text-[10px] font-mono font-medium tracking-[0.12em] uppercase rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FF4D00] text-[#0E0E10]'
                      : isDuo
                        ? 'text-[#F4F3EF] border border-[#FF4D00]/45 hover:border-[#FF4D00]'
                        : 'text-[#8E8E96] hover:text-[#F4F3EF]'
                  }`}
                >
                  {isDuo && <Users size={12} strokeWidth={1.5} className={active ? 'text-[#0E0E10]' : 'text-[#FF4D00]'} />}
                  <span>{mode}</span>
                </button>
              );
            })}
          </div>

          {/* Desktop Booth Output Frame Selector */}
          <div
            className="hidden md:flex items-center bg-[#0E0E10] border border-white/[0.09] rounded-lg p-0.5 shrink-0"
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
                  className={`px-2.5 py-1 text-[10px] font-mono font-medium tracking-[0.12em] uppercase rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F4F3EF] text-[#0E0E10]'
                      : 'text-[#8E8E96] hover:text-[#F4F3EF]'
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
          <InstallButton />
          <button
            type="button"
            onClick={onToggleAlign}
            title={alignEnabled ? 'Hide aligner grid' : 'Show horizon aligner & grid'}
            aria-label={alignEnabled ? 'Hide aligner grid' : 'Show horizon aligner and grid'}
            className={`w-8 h-8 flex items-center justify-center rounded-full border transition-colors cursor-pointer ${
              alignEnabled
                ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#FF4D00]'
                : 'border-white/[0.09] bg-[#202024] text-[#8E8E96] hover:text-[#F4F3EF] hover:border-white/[0.18]'
            }`}
          >
            <Grid3x3 size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={onOpenTutorial}
            title="How to use BOOTH"
            aria-label="Open quick guide"
            className="w-8 h-8 flex items-center justify-center rounded-full border border-white/[0.09] bg-[#202024] text-[#8E8E96] hover:text-[#F4F3EF] hover:border-white/[0.18] transition-colors cursor-pointer"
          >
            <HelpCircle size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute SFX' : 'Enable SFX'}
            aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            className="w-8 h-8 flex items-center justify-center rounded-full border border-white/[0.09] bg-[#202024] text-[#8E8E96] hover:text-[#F4F3EF] hover:border-white/[0.18] transition-colors cursor-pointer"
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
            className="hidden sm:flex h-8 px-2.5 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#202024] text-[10px] font-mono tracking-[0.1em] uppercase text-[#8E8E96] hover:text-[#F4F3EF] hover:border-white/[0.18] transition-colors cursor-pointer"
          >
            <Shuffle size={13} strokeWidth={1.5} />
            <span className="hidden lg:inline">SHUFFLE</span>
          </button>

          {canDiscard && onDiscard && (
            <button
              type="button"
              onClick={onDiscard}
              aria-label="Retake photos"
              className="min-h-[36px] md:min-h-0 h-8 px-2.5 sm:px-3 py-1.5 flex items-center gap-1.5 rounded-lg bg-[#202024] border border-white/[0.09] text-[#F4F3EF] hover:border-[#FF4D00] hover:text-[#FF4D00] transition-colors font-mono text-[10px] sm:text-[11px] tracking-wider uppercase cursor-pointer"
            >
              <Trash2 size={11} strokeWidth={1.5} />
              <span>RETAKE</span>
            </button>
          )}

          <button
            type="button"
            onClick={onSave}
            disabled={!canSave || isSaving}
            className={`min-h-[36px] md:min-h-0 h-8 px-3 sm:px-3.5 flex items-center gap-1.5 rounded-lg text-[10px] font-mono font-semibold tracking-[0.14em] uppercase transition-colors cursor-pointer ${
              canSave
                ? 'bg-[#FF4D00] text-[#0E0E10] hover:bg-[#F4F3EF]'
                : 'bg-[#202024] text-[#8E8E96] cursor-not-allowed'
            }`}
          >
            <Download size={13} strokeWidth={1.75} />
            <span>{isSaving ? 'SAVING' : 'SAVE'}</span>
          </button>
        </div>
      </header>

      {/* Desktop-only end */}
    </div>
  );
}
