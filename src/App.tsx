import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { TopBar, type SourceMode } from './components/TopBar';
import { Viewfinder } from './components/Viewfinder';
import { ControlDeck, type ControlTabId } from './components/ControlDeck';
import { DuoViewfinder } from './components/DuoViewfinder';
import { PrintEjectModal } from './components/PrintEjectModal';
import {
  InteractiveTutorial,
  TUTORIAL_STORAGE_KEY,
  type TutorialPersistedState,
  type TutorialStepIndex,
} from './components/InteractiveTutorial';
import { generateBoothGifLoop } from './utils/gifExport';
import { FILTERS, FILTERS_BY_ID, getFiltersByCategory } from './filters/registry';
import type { FilterDefinition, UserControls } from './filters/types';
import { FRAMES_BY_ID } from './frames/registry';
import { renderDuoExportArtifact, type DuoLayoutId } from './frames/duoComposer';
import type { BoothFrameId, FrameOptions } from './frames/types';
import { BoothWebGLRenderer } from './engine/webglRenderer';
import {
  compositeProcessedCanvases,
  downloadOrShareArtifact,
  renderExportArtifact,
  renderFilteredFrame,
  type ExportArtifact,
} from './engine/exportPipeline';
import type { PhotographicFrameLayoutId } from './data/frames';
import { loadImageFromFile, type LoadedSource } from './utils/samplePhoto';
import { soundEngine } from './audio/soundEngine';
import { useFilterCollections } from './hooks/useFilterCollections';
import { useDuoSession } from './lib/useDuoSession';
import { normalizeRoomCode } from './lib/duoSignaling';

const PREVIEW_MAX_DIM = 1200;
const THUMB_MAX_DIM = 180;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function App() {
  const [sourceMode, setSourceMode] = useState<SourceMode>('camera');
  const [frameId, setFrameId] = useState<BoothFrameId>('full');
  const [soloPhotoFrameId, setSoloPhotoFrameId] = useState<string>('classic');
  const [soloCaption, setSoloCaption] = useState<string>('');
  const processedPrintCanvasesRef = useRef<HTMLCanvasElement[]>([]);
  const [activeTab, setActiveTab] = useState<ControlTabId>('night');
  const [activeFilterId, setActiveFilterId] = useState<string>(FILTERS[0].id);
  const [controls, setControls] = useState<UserControls>({ ...FILTERS[0].defaults });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem('booth_sfx_muted') !== 'true';
    } catch {
      return true;
    }
  });

  const {
    favoriteIds,
    recentIds,
    isFavorite,
    toggleFavorite,
    recordRecent,
    clearRecent,
  } = useFilterCollections();

  // Frozen snapshot of recent IDs while actively browsing the RECENT tab
  // so cards do not jump around underneath the user's cursor mid-click.
  const [recentSnapshotIds, setRecentSnapshotIds] = useState<string[]>(recentIds);

  const [frameOptions, setFrameOptions] = useState<FrameOptions>({
    fourCutColor: 'white',
    polaroidCaption: '',
    showDateStamp: true,
    dateStampMode: 'off',
    leakMode: 'off',
    storyFit: 'fill',
    storyMatteColor: 'obsidian',
    storyPanX: 0,
    storyPanY: 0,
    storySlotPans: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
    showStoryGuide: false,
  });

  // Print Ejection & 3D Tilt Inspection artifact
  const [ejectArtifact, setEjectArtifact] = useState<ExportArtifact | null>(null);

  // Two-act interactive viewfinder briefing (auto-opens on first visit unless ?duo= invite)
  const isDuoInviteUrl = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return (params.get('duo') ?? '').trim().length > 0;
  }, []);

  const [tutorialState, setTutorialState] = useState<TutorialPersistedState>(() => {
    if (typeof window === 'undefined') return 'done';
    try {
      const saved = window.localStorage.getItem(TUTORIAL_STORAGE_KEY);
      if (saved === 'act2_pending' || saved === 'done' || saved === 'act1') {
        return saved;
      }
      return 'act1';
    } catch {
      return 'act1';
    }
  });

  const [tutorialOpen, setTutorialOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    if ((params.get('duo') ?? '').trim().length > 0) return false;
    try {
      const saved = window.localStorage.getItem(TUTORIAL_STORAGE_KEY);
      return saved !== 'done' && saved !== 'act2_pending';
    } catch {
      return false;
    }
  });
  const [tutorialStep, setTutorialStep] = useState<TutorialStepIndex>(0);
  const [tutorialValidated, setTutorialValidated] = useState(false);
  const tutorialTimerRef = useRef<number | null>(null);

  const persistTutorialState = useCallback((next: TutorialPersistedState) => {
    setTutorialState(next);
    try {
      window.localStorage.setItem(TUTORIAL_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSkipTutorial = useCallback(() => {
    if (tutorialTimerRef.current) {
      window.clearTimeout(tutorialTimerRef.current);
      tutorialTimerRef.current = null;
    }
    setTutorialValidated(false);
    setTutorialOpen(false);
    persistTutorialState('done');
  }, [persistTutorialState]);

  const handleCompleteAct1ForPrint = useCallback(() => {
    if (!tutorialOpen || tutorialState !== 'act1') return;
    if (tutorialTimerRef.current) {
      window.clearTimeout(tutorialTimerRef.current);
      tutorialTimerRef.current = null;
    }
    setTutorialValidated(false);
    setTutorialOpen(false);
    persistTutorialState('act2_pending');
  }, [tutorialOpen, tutorialState, persistTutorialState]);

  // Act 2: Trigger Step 04 automatically 450ms after PrintEjectModal opens when act2_pending
  useEffect(() => {
    if (isDuoInviteUrl) return;
    if (ejectArtifact !== null && tutorialState === 'act2_pending') {
      const id = window.setTimeout(() => {
        setTutorialStep(3);
        setTutorialOpen(true);
      }, 450);
      return () => window.clearTimeout(id);
    }
  }, [ejectArtifact, tutorialState, isDuoInviteUrl]);

  // If PrintEjectModal opens during Act 1 (e.g. upload mode SAVE), transition to Act 2
  useEffect(() => {
    if (tutorialOpen && tutorialState === 'act1' && ejectArtifact !== null) {
      handleCompleteAct1ForPrint();
    }
  }, [tutorialOpen, tutorialState, ejectArtifact, handleCompleteAct1ForPrint]);

  // DUO Couple Photo Booth (WebRTC + Supabase Realtime)
  const [duoLayout, setDuoLayout] = useState<DuoLayoutId>('split-4-cut');
  const duoSession = useDuoSession(sourceMode === 'duo');
  const deepLinkJoinedRef = useRef(false);

  // Deep link auto-join when loaded with ?duo=XXXX (runs cleanly after DUO mode activates)
  const pendingDeepLinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (deepLinkJoinedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const duoCode = normalizeRoomCode(params.get('duo') || '');
    if (duoCode.length === 4) {
      deepLinkJoinedRef.current = true;
      pendingDeepLinkRef.current = duoCode;
      setSourceMode('duo');
    }
  }, []);

  const joinDuoRoom = duoSession.joinRoom;
  useEffect(() => {
    if (sourceMode === 'duo' && pendingDeepLinkRef.current) {
      const code = pendingDeepLinkRef.current;
      pendingDeepLinkRef.current = null;
      joinDuoRoom(code, false);
    }
  }, [sourceMode, joinDuoRoom]);

  // Track pasted object URLs for clean revocation
  const objectUrlsRef = useRef<string[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Upload / camera-captured sources (array of 1..4 photos; slot 0 is primary)
  const [sources, setSources] = useState<LoadedSource[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isComparing, setIsComparing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [activeSlotIndex, setActiveSlotIndex] = useState<number | null>(null);

  // Camera states
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraRetryKey, setCameraRetryKey] = useState(0);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [timerSeconds, setTimerSeconds] = useState<0 | 3 | 5>(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [burstIndex, setBurstIndex] = useState<number | null>(null);
  const [manualBurstShots, setManualBurstShots] = useState<LoadedSource[]>([]);
  const [retakeSlotIndex, setRetakeSlotIndex] = useState<number | null>(null);
  const [showFlash, setShowFlash] = useState(false);
  const [ringLight, setRingLight] = useState(false);
  const [alignEnabled, setAlignEnabled] = useState(false);
  const [manualExposure, setManualExposure] = useState(0);
  const [zoom, setZoom] = useState(1);
  const hardwareZoomActiveRef = useRef(false);

  // Live thumbnail data URLs keyed by filter id
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  // DOM & Engine refs
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<BoothWebGLRenderer | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const timeRef = useRef(0);

  const activeFilter = useMemo(
    () => FILTERS.find((f) => f.id === activeFilterId) ?? FILTERS[0],
    [activeFilterId]
  );

  const visibleFilters = useMemo<FilterDefinition[]>(() => {
    if (activeTab === 'fav') {
      return favoriteIds.map((id) => FILTERS_BY_ID[id]).filter(Boolean);
    }
    if (activeTab === 'recent') {
      return recentSnapshotIds.map((id) => FILTERS_BY_ID[id]).filter(Boolean);
    }
    return getFiltersByCategory(activeTab);
  }, [activeTab, favoriteIds, recentSnapshotIds]);

  // Keep latest values in refs for the camera RAF loop
  const liveStateRef = useRef({
    activeFilter,
    controls,
    frameOptions,
    isComparing,
    facingMode,
    manualExposure,
    zoom,
  });
  liveStateRef.current = {
    activeFilter,
    controls,
    frameOptions,
    isComparing,
    facingMode,
    manualExposure,
    zoom,
  };

  // Initialize shared WebGL2 renderer once
  useEffect(() => {
    try {
      rendererRef.current = new BoothWebGLRenderer();
    } catch (err) {
      console.error('WebGL2 init failed:', err);
    }
    return () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Sync audio mute state & persist in localStorage
  useEffect(() => {
    soundEngine.setEnabled(soundEnabled);
    try {
      window.localStorage.setItem('booth_sfx_muted', soundEnabled ? 'false' : 'true');
    } catch {
      // ignore storage errors
    }
  }, [soundEnabled]);

  // Select a filter, apply its calibrated defaults, and record in RECENT
  const handleSelectFilter = useCallback(
    (filter: FilterDefinition, playSfx = true, keepCurrentTab = false) => {
      if (playSfx) soundEngine.playTick();
      setActiveFilterId(filter.id);
      if (!keepCurrentTab) {
        setActiveTab(filter.category);
      }
      setControls({ ...filter.defaults });
      recordRecent(filter.id);
    },
    [recordRecent]
  );

  const handleTabChange = useCallback(
    (tab: ControlTabId) => {
      soundEngine.playTick();
      if (tab === 'recent') {
        setRecentSnapshotIds(recentIds);
      }
      setActiveTab(tab);
    },
    [recentIds]
  );

  const handleToggleFavorite = useCallback(
    (id: string) => {
      soundEngine.playTick();
      toggleFavorite(id);
    },
    [toggleFavorite]
  );

  const handleClearRecent = useCallback(() => {
    soundEngine.playTick();
    clearRecent();
    setRecentSnapshotIds([]);
  }, [clearRecent]);

  const handleFrameChange = useCallback(
    (nextFrame: BoothFrameId) => {
      soundEngine.playTick();
      setManualBurstShots([]);
      setSoloPhotoFrameId('classic');
      setSoloCaption('');
      setFrameId(nextFrame);
      if (tutorialOpen && tutorialStep === 1) {
        setTutorialStep(2);
      }
    },
    [tutorialOpen, tutorialStep]
  );

  const handleControlChange = useCallback((key: keyof UserControls, value: number) => {
    setControls((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleResetControls = useCallback(() => {
    soundEngine.playTick();
    setControls({ ...activeFilter.defaults });
  }, [activeFilter]);

  const handleFrameOptionsChange = useCallback((next: Partial<FrameOptions>) => {
    if (
      next.dateStampMode !== undefined ||
      next.showDateStamp !== undefined ||
      next.leakMode !== undefined
    ) {
      soundEngine.playTick();
    }
    setFrameOptions((prev) => ({ ...prev, ...next }));
  }, []);

  // Revoke any created object URLs on unmount
  useEffect(() => {
    return () => {
      objectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      objectUrlsRef.current = [];
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 1500);
  }, []);

  const handleCycleDateStamp = useCallback(() => {
    soundEngine.playTick();
    setFrameOptions((prev) => {
      const order: Array<'off' | 'today' | '98'> = ['off', 'today', '98'];
      const idx = order.indexOf(prev.dateStampMode === 'meta' ? 'off' : prev.dateStampMode);
      const next = order[(idx + 1) % order.length];
      return { ...prev, dateStampMode: next };
    });
  }, []);

  const handleStoryPanChange = useCallback((panX: number, panY: number) => {
    setFrameOptions((prev) => ({ ...prev, storyPanX: panX, storyPanY: panY }));
  }, []);

  const handleFlipCamera = useCallback(() => {
    soundEngine.playTick();
    setManualExposure(0);
    setZoom(1);
    hardwareZoomActiveRef.current = false;
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  }, []);

  const handleToggleAlign = useCallback(async () => {
    soundEngine.playTick();
    if (!alignEnabled && typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
      const devOrientation = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof devOrientation.requestPermission === 'function') {
        try {
          await devOrientation.requestPermission();
        } catch {
          // Proceed with Rule-of-Thirds grid even if orientation permission is denied
        }
      }
    }
    setAlignEnabled((prev) => !prev);
  }, [alignEnabled]);

  const handleZoomChange = useCallback((nextZoom: number) => {
    const clamped = Math.max(1, Math.min(3, nextZoom));
    setZoom(clamped);

    const track = streamRef.current?.getVideoTracks()[0];
    if (track && typeof track.getCapabilities === 'function') {
      try {
        const caps = track.getCapabilities() as MediaTrackCapabilities & {
          zoom?: { min: number; max: number };
        };
        if (caps.zoom && typeof track.applyConstraints === 'function') {
          const hwZoom = Math.max(caps.zoom.min, Math.min(caps.zoom.max, clamped));
          track
            .applyConstraints({
              advanced: [{ zoom: hwZoom } as MediaTrackConstraintSet],
            })
            .then(() => {
              hardwareZoomActiveRef.current = true;
            })
            .catch(() => {
              hardwareZoomActiveRef.current = false;
            });
          return;
        }
      } catch {
        // Fall back to shader zoom
      }
    }
    hardwareZoomActiveRef.current = false;
  }, []);

  const handleShuffle = useCallback(() => {
    soundEngine.playTick();
    const candidates = FILTERS.filter((f) => f.id !== activeFilterId);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? FILTERS[0];
    const jitter = (val: number, range: number) =>
      Math.max(0, Math.min(100, Math.round(val + (Math.random() * 2 - 1) * range)));

    setActiveFilterId(pick.id);
    setActiveTab(pick.category);
    setControls({
      intensity: jitter(pick.defaults.intensity, 12),
      grain: jitter(pick.defaults.grain, 10),
      glow: jitter(pick.defaults.glow, 10),
    });
    recordRecent(pick.id);
  }, [activeFilterId, recordRecent]);

  // Keyboard shortcuts: ArrowLeft / ArrowRight cycles visible rail; F toggles favorite
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'f' || e.key === 'F') {
        if (!e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          handleToggleFavorite(activeFilterId);
        }
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (visibleFilters.length === 0) return;
        e.preventDefault();
        const idx = visibleFilters.findIndex((f) => f.id === activeFilterId);
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        const nextIdx =
          idx === -1
            ? delta === 1
              ? 0
              : visibleFilters.length - 1
            : (idx + delta + visibleFilters.length) % visibleFilters.length;
        handleSelectFilter(visibleFilters[nextIdx], true, true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFilterId, visibleFilters, handleSelectFilter, handleToggleFavorite]);

  // Handle file upload / drag-and-drop / slot replace
  const handleFileSelected = useCallback(
    async (files: FileList, replaceSlotIndex?: number) => {
      const list = Array.from(files).slice(0, 4);
      const loaded: LoadedSource[] = [];
      for (const file of list) {
        if (!file.type.startsWith('image/')) continue;
        try {
          loaded.push(await loadImageFromFile(file));
        } catch (err) {
          console.error(err);
        }
      }
      if (loaded.length === 0) return;

      // Revoke old pasted object URLs when replacing the full set
      if (typeof replaceSlotIndex !== 'number') {
        objectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
        objectUrlsRef.current = [];
      }

      soundEngine.playTick();
      if (typeof replaceSlotIndex === 'number') {
        setSources((prev) => {
          const next = prev.length > 0 ? [...prev] : [];
          while (next.length < 4 && prev[0]) next.push(prev[0]);
          next[replaceSlotIndex] = loaded[0];
          return next.slice(0, 4);
        });
        setActiveSlotIndex(null);
      } else {
            setSources(loaded);
      }
    },
    []
  );

  // Global Ctrl+V / Cmd+V clipboard image paste
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      let imageFile: File | null = null;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          imageFile = item.getAsFile();
          if (imageFile) break;
        }
      }

      // If no image in clipboard, allow normal text pasting inside inputs/textareas
      if (!imageFile) {
        const active = document.activeElement as HTMLElement | null;
        if (
          active &&
          (active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA' ||
            active.isContentEditable)
        ) {
          return;
        }
        return;
      }

      e.preventDefault();
      const objUrl = URL.createObjectURL(imageFile);
      objectUrlsRef.current.push(objUrl);

      const img = new Image();
      img.onload = () => {
        const loaded: LoadedSource = {
          element: img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
        };

        // Switch out of camera mode cleanly so tracks stop immediately
        setSourceMode('upload');

        if (frameId === '4-cut') {
          setSources((prev) => {
            if (prev.length < 4) {
              return [...prev, loaded];
            }
            const next = [...prev];
            const slot = activeSlotIndex ?? 3;
            next[slot] = loaded;
            return next;
          });
          setActiveSlotIndex(null);
        } else {
                setSources([loaded]);
        }

        soundEngine.playTick();
        showToast('PASTED FROM CLIPBOARD');
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        objectUrlsRef.current = objectUrlsRef.current.filter((u) => u !== objUrl);
      };
      img.src = objUrl;
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [frameId, activeSlotIndex, showToast]);

  // Render preview in Upload mode whenever source/filter/controls/frame change
  useEffect(() => {
    if (sourceMode !== 'upload') return;
    const renderer = rendererRef.current;
    const previewCanvas = previewCanvasRef.current;
    if (!renderer || !previewCanvas || sources.length === 0) return;

    const ctx = previewCanvas.getContext('2d');
    if (!ctx) return;

    const items = frameId === '4-cut' ? sources : [sources[0]];
    const processed = items.map((src, idx) =>
      renderFilteredFrame(
        renderer,
        src.element,
        src.width,
        src.height,
        activeFilter,
        controls,
        frameOptions,
        {
          maxDimension: PREVIEW_MAX_DIM,
          time: 0.42,
          bypassFilter: isComparing,
          slotSeed: idx,
        }
      )
    );

    const frameDef = FRAMES_BY_ID[frameId];
    frameDef.render(ctx, processed, frameOptions, PREVIEW_MAX_DIM);
  }, [sourceMode, sources, activeFilter, controls, frameId, frameOptions, isComparing]);

  const thumbSource = sources[0] ?? null;
  const thumbSourceEl = thumbSource?.element ?? null;

  // Generate live mini thumbnails for the active tab using user photo or default sample portrait
  useEffect(() => {
    if (!thumbSource) {
      setThumbs({});
      return;
    }

    let cancelled = false;
    const missing = visibleFilters.filter((f) => !thumbs[f.id]);
    if (missing.length === 0) return;

    // Defer slightly so the main viewfinder paints first
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      let thumbRenderer: BoothWebGLRenderer | null = null;
      try {
        thumbRenderer = new BoothWebGLRenderer();
        const updates: Record<string, string> = {};
        for (const f of missing) {
          const canvas = renderFilteredFrame(
            thumbRenderer,
            thumbSource.element,
            thumbSource.width,
            thumbSource.height,
            f,
            f.defaults,
            { ...frameOptions, showDateStamp: false, dateStampMode: 'off', leakMode: 'off' },
            { maxDimension: THUMB_MAX_DIM, time: 0.42 }
          );
          updates[f.id] = canvas.toDataURL('image/jpeg', 0.8);
        }
        if (!cancelled) {
          setThumbs((prev) => ({ ...prev, ...updates }));
        }
      } catch (err) {
        console.error('Thumb render error:', err);
      } finally {
        thumbRenderer?.dispose();
      }
    }, 30);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [thumbSource, visibleFilters, frameOptions, thumbs]);

  // Clear cached thumbnails whenever the thumbnail source image changes
  useEffect(() => {
    setThumbs({});
  }, [thumbSourceEl]);

  // Camera stream lifecycle (safe track release + iOS inline + constraint fallback)
  useEffect(() => {
    if (sourceMode !== 'camera') {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraReady(false);
      setCameraError(null);
      return;
    }

    let active = true;
    const stopActiveStream = () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };

    const startCamera = async () => {
      setCameraReady(false);
      setCameraError(null);
      stopActiveStream();

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        if (active) {
          setCameraError('Camera API requires HTTPS or localhost.');
        }
        return;
      }

      // Brief pause so mobile hardware fully releases the previous camera before reopening
      await sleep(160);
      if (!active) return;

      const isMobilePortrait = window.innerWidth < 768;
      const primaryConstraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: isMobilePortrait ? 1080 : 1280 },
          height: { ideal: isMobilePortrait ? 1920 : 960 },
        },
        audio: false,
      };
      const fallbackConstraints: MediaStreamConstraints = {
        video: { facingMode: { ideal: facingMode } },
        audio: false,
      };

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(primaryConstraints);
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia(fallbackConstraints);
        } catch (err) {
          if (active) {
            setCameraReady(false);
            setCameraError(
              (err as Error)?.message || 'Permission denied or no camera available.'
            );
          }
          return;
        }
      }

      if (!active) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const video = document.createElement('video');
      video.playsInline = true;
      video.setAttribute('playsinline', 'true');
      video.muted = true;
      video.autoplay = true;
      video.srcObject = stream;
      videoRef.current = video;
      streamRef.current = stream;

      try {
        await video.play();
      } catch (err) {
        if (active) {
          setCameraReady(false);
          setCameraError((err as Error)?.message || 'Could not start camera preview.');
        }
        return;
      }

      if (active) {
        setCameraError(null);
        setCameraReady(true);
      }
    };

    startCamera();

    return () => {
      active = false;
      stopActiveStream();
      if (videoRef.current) {
        videoRef.current.srcObject = null;
        videoRef.current = null;
      }
    };
  }, [sourceMode, facingMode, cameraRetryKey]);

  // Live 30–60fps WebGL2 camera render loop (paused when modal is open or tab is hidden)
  useEffect(() => {
    if (sourceMode !== 'camera' || !cameraReady || ejectArtifact !== null) return;

    const getLiveMaxDim = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewportMax = Math.max(window.innerWidth || 720, window.innerHeight || 720);
      return Math.min(PREVIEW_MAX_DIM, Math.max(480, Math.round(viewportMax * dpr)));
    };

    const tick = () => {
      if (document.hidden) {
        rafRef.current = null;
        return;
      }

      const video = videoRef.current;
      const renderer = rendererRef.current;
      const previewCanvas = previewCanvasRef.current;

      if (video && renderer && previewCanvas && video.readyState >= 2) {
        const vw = video.videoWidth || 1280;
        const vh = video.videoHeight || 720;
        const ctx = previewCanvas.getContext('2d');
        if (ctx) {
          timeRef.current += 0.016;
          const {
            activeFilter: f,
            controls: c,
            frameOptions: fo,
            isComparing: cmp,
            facingMode: fm,
            manualExposure: ev,
            zoom: z,
          } = liveStateRef.current;

          const frameCanvas = document.createElement('canvas');
          frameCanvas.width = vw;
          frameCanvas.height = vh;
          const mctx = frameCanvas.getContext('2d')!;
          if (fm === 'user') {
            mctx.translate(vw, 0);
            mctx.scale(-1, 1);
          }
          mctx.drawImage(video, 0, 0, vw, vh);

          const processed = renderFilteredFrame(
            renderer,
            frameCanvas,
            vw,
            vh,
            f,
            c,
            fo,
            {
              maxDimension: getLiveMaxDim(),
              time: timeRef.current,
              bypassFilter: cmp,
              manualExposure: ev,
              zoom: hardwareZoomActiveRef.current ? 1 : z,
            }
          );

          previewCanvas.width = processed.width;
          previewCanvas.height = processed.height;
          ctx.drawImage(processed, 0, 0);
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      } else if (!rafRef.current) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [sourceMode, cameraReady, ejectArtifact]);

  // Capture a single raw frame from the active webcam (mirror front camera + apply active zoom crop)
  const captureRawVideoFrame = useCallback((): LoadedSource | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return null;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const canvas = document.createElement('canvas');
    canvas.width = vw;
    canvas.height = vh;
    const ctx = canvas.getContext('2d')!;
    const activeZoom = hardwareZoomActiveRef.current ? 1 : Math.max(1, liveStateRef.current.zoom);
    const cropW = vw / activeZoom;
    const cropH = vh / activeZoom;
    const sx = (vw - cropW) * 0.5;
    const sy = (vh - cropH) * 0.5;

    if (liveStateRef.current.facingMode === 'user') {
      ctx.translate(vw, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, vw, vh);
    return { element: canvas, width: vw, height: vh };
  }, []);

  const triggerFlash = useCallback(() => {
    setShowFlash(true);
    setTimeout(() => setShowFlash(false), 380);
  }, []);

  // Trigger single-slot retake flow for 4-CUT / CONTACT
  const handleRetakeSlot = useCallback((slotIdx: number) => {
    soundEngine.playTick();
    setRetakeSlotIndex(slotIdx);
    setSourceMode('camera');
  }, []);

  // Shutter handler (instant OFF capture, manual-advance strips, 3S/5S countdown bursts, and single-slot retake)
  const handleShutter = useCallback(async () => {
    if (!cameraReady || countdown !== null || burstIndex !== null) return;
    if (tutorialOpen && tutorialStep === 2) {
      handleCompleteAct1ForPrint();
    }

    const runCountdown = async (secs: number) => {
      for (let s = secs; s >= 1; s--) {
        setCountdown(s);
        soundEngine.playBeep(s === 1);
        await sleep(950);
      }
      setCountdown(null);
    };

    // Single-slot retake: replace only the targeted slot and return to review
    if (retakeSlotIndex !== null) {
      if (timerSeconds > 0) {
        await runCountdown(timerSeconds);
      }
      soundEngine.playShutter();
      triggerFlash();
      const frame = captureRawVideoFrame();
      if (frame) {
        setSources((prev) => {
          const next = [...prev];
          next[retakeSlotIndex] = frame;
          return next;
        });
      }
      setRetakeSlotIndex(null);
      setSourceMode('upload');
      return;
    }

    if (frameId === '4-cut') {
      const totalShots = 4;

      // Manual-advance strip capture when timer is OFF (0s)
      if (timerSeconds === 0) {
        soundEngine.playShutter();
        triggerFlash();
        const frame = captureRawVideoFrame();
        if (!frame) return;

        const base = manualBurstShots.length >= totalShots ? [] : manualBurstShots;
        const nextShots = [...base, frame];
        if (nextShots.length >= totalShots) {
            setSources(nextShots);
          setManualBurstShots([]);
          setSourceMode('upload');
        } else {
          setManualBurstShots(nextShots);
        }
        return;
      }

      // Automatic timed multi-shot burst when timer is 3S or 5S
      setManualBurstShots([]);
      const captured: LoadedSource[] = [];
      for (let i = 0; i < totalShots; i++) {
        setBurstIndex(i);
        if (i === 0) {
          await runCountdown(timerSeconds);
        } else {
          await sleep(2000);
        }
        soundEngine.playShutter();
        triggerFlash();
        const frame = captureRawVideoFrame();
        if (frame) captured.push(frame);
      }
      setBurstIndex(null);
      if (captured.length > 0) {
        setSources(captured);
        setSourceMode('upload');
      }
    } else {
      if (timerSeconds > 0) {
        await runCountdown(timerSeconds);
      }
      soundEngine.playShutter();
      triggerFlash();
      const frame = captureRawVideoFrame();
      if (frame) {
        setSources([frame]);
        setSourceMode('upload');
      }
    }
  }, [
    cameraReady,
    countdown,
    burstIndex,
    manualBurstShots,
    retakeSlotIndex,
    frameId,
    timerSeconds,
    captureRawVideoFrame,
    triggerFlash,
  ]);

  // Save full-res PNG -> open physical Print Ejection 3D Inspection overlay
  const handleSave = useCallback(() => {
    if (isSaving) return;

    if (sourceMode === 'duo') {
      if (!duoSession.isComplete) return;
      setIsSaving(true);
      soundEngine.playPrint();
      setTimeout(async () => {
        try {
          const artifact = await renderDuoExportArtifact(
            duoSession.rows,
            duoSession.shotCount,
            duoLayout,
            activeFilter,
            controls,
            { ...frameOptions, dateStampMode: 'off' },
            duoSession.photoFrameId
          );
          if (artifact) {
            setEjectArtifact((prev) => {
              if (prev) URL.revokeObjectURL(prev.objectUrl);
              return artifact;
            });
          }
        } catch (err) {
          console.error('Duo export failed:', err);
        } finally {
          setIsSaving(false);
        }
      }, 60);
      return;
    }

    let exportSources = sources;
    if (sourceMode === 'camera') {
      const liveFrame = captureRawVideoFrame();
      if (!liveFrame) return;
      exportSources = [liveFrame];
    }
    if (exportSources.length === 0) return;

    setIsSaving(true);
    setIsPrinting(true);
    soundEngine.playPrint();

    setTimeout(async () => {
      try {
        const result = await renderExportArtifact(
          exportSources,
          activeFilter,
          controls,
          frameId,
          { ...frameOptions, dateStampMode: 'off' },
          soloPhotoFrameId
        );
        if (result) {
          processedPrintCanvasesRef.current = result.processedCanvases;
          setEjectArtifact((prev) => {
            if (prev) URL.revokeObjectURL(prev.objectUrl);
            return result.artifact;
          });
        }
      } catch (err) {
        console.error('Export failed:', err);
      } finally {
        setIsSaving(false);
        setTimeout(() => setIsPrinting(false), 380);
      }
    }, 60);
  }, [
    isSaving,
    sources,
    sourceMode,
    duoSession.isComplete,
    duoSession.rows,
    duoSession.shotCount,
    duoSession.photoFrameId,
    duoLayout,
    captureRawVideoFrame,
    activeFilter,
    controls,
    frameId,
    frameOptions,
    soloPhotoFrameId,
  ]);

  const handleCloseEject = useCallback(() => {
    processedPrintCanvasesRef.current = [];
    setSoloPhotoFrameId('classic');
    setSoloCaption('');
    setEjectArtifact((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  }, []);

  const handleSelectPhotoFrameInModal = useCallback(
    async (nextPhotoFrameId: string) => {
      if (sourceMode === 'duo') {
        duoSession.setPhotoFrameId(nextPhotoFrameId);
        const artifact = await renderDuoExportArtifact(
          duoSession.rows,
          duoSession.shotCount,
          duoLayout,
          activeFilter,
          controls,
          { ...frameOptions, dateStampMode: 'off' },
          nextPhotoFrameId
        );
        if (artifact) {
          setEjectArtifact((prev) => {
            if (prev) URL.revokeObjectURL(prev.objectUrl);
            return artifact;
          });
        }
        return;
      }

      setSoloPhotoFrameId(nextPhotoFrameId);
      const cached = processedPrintCanvasesRef.current;
      if (cached.length === 0) return;
      const artifact = await compositeProcessedCanvases(
        cached,
        activeFilter.id,
        frameId,
        { ...frameOptions, dateStampMode: 'off' },
        nextPhotoFrameId
      );
      if (artifact) {
        setEjectArtifact((prev) => {
          if (prev) URL.revokeObjectURL(prev.objectUrl);
          return artifact;
        });
      }
    },
    [
      sourceMode,
      duoSession,
      duoLayout,
      activeFilter,
      controls,
      frameOptions,
      frameId,
    ]
  );

  const handleDownloadArtifact = useCallback(
    (overrideArtifact?: ExportArtifact) => {
      try {
        const target = overrideArtifact ?? ejectArtifact;
        if (!target) return;
        soundEngine.playTick();
        void downloadOrShareArtifact(target);
      } catch (err) {
        console.error('handleDownloadArtifact failed:', err);
      }
    },
    [ejectArtifact]
  );

  const canDiscardCamera =
    sourceMode === 'duo'
      ? duoSession.capturedCount > 0
      : sourceMode === 'camera'
        ? manualBurstShots.length > 0
        : sources.length > 0;

  const handleDiscardCamera = useCallback(() => {
    if (!canDiscardCamera) return;
    // Close PrintEjectModal cleanly if open (also clears any INK strokes)
    setEjectArtifact((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });

    if (sourceMode === 'duo') {
      duoSession.discardSession();
      return;
    }

    soundEngine.playRetake();
    setManualBurstShots([]);
    setRetakeSlotIndex(null);
    setSoloPhotoFrameId('classic');
    setSoloCaption('');
    setManualExposure(0);
    setZoom(1);
    hardwareZoomActiveRef.current = false;
    processedPrintCanvasesRef.current = [];
    if (sourceMode === 'upload') {
      setSources([]);
        setSourceMode('camera');
    }
  }, [canDiscardCamera, sourceMode, duoSession]);

  // Delete / Backspace triggers DISCARD when camera captures exist (ignored in inputs & INK modal)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (ejectArtifact !== null) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (canDiscardCamera) {
        e.preventDefault();
        handleDiscardCamera();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canDiscardCamera, ejectArtifact, handleDiscardCamera]);

  const canSave =
    sourceMode === 'duo'
      ? duoSession.isComplete
      : sourceMode === 'camera'
        ? cameraReady
        : sources.length > 0;

  return (
    <div className="h-[100dvh] w-full bg-[#0E0E10] darkroom-grain text-[#F4F3EF] flex flex-col overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <TopBar
        sourceMode={sourceMode}
        onSourceModeChange={(m) => {
          soundEngine.playTick();
          if (m === 'upload') {
            setRetakeSlotIndex(null);
            setManualBurstShots([]);
          }
          if (m === 'duo' && tutorialOpen && tutorialStep === 1) {
            setTutorialStep(2);
          }
          setSourceMode(m);
        }}
        frameId={frameId}
        onFrameChange={handleFrameChange}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        alignEnabled={alignEnabled}
        onToggleAlign={handleToggleAlign}
        onShuffle={handleShuffle}
        onSave={handleSave}
        canSave={canSave}
        isSaving={isSaving}
        canDiscard={canDiscardCamera}
        onDiscard={handleDiscardCamera}
        onOpenTutorial={() => {
          soundEngine.playTick();
          if (tutorialTimerRef.current) {
            window.clearTimeout(tutorialTimerRef.current);
            tutorialTimerRef.current = null;
          }
          setTutorialValidated(false);
          persistTutorialState('act1');
          setTutorialStep(0);
          setTutorialOpen(true);
        }}
      />

      {sourceMode === 'duo' ? (
        <DuoViewfinder
          session={duoSession}
          duoLayout={duoLayout}
          onDuoLayoutChange={setDuoLayout}
          activeFilter={activeFilter}
          controls={controls}
          frameOptions={frameOptions}
          onCycleDateStamp={handleCycleDateStamp}
          rendererRef={rendererRef}
        />
      ) : (
        <Viewfinder
          sourceMode={sourceMode}
          onSwitchToUpload={() => {
            soundEngine.playTick();
            setSourceMode('upload');
          }}
          hasPhoto={sources.length > 0}
          frameId={frameId}
          storyFit={frameOptions.storyFit}
          showStoryGuide={frameOptions.showStoryGuide}
          storyPanX={frameOptions.storyPanX}
          storyPanY={frameOptions.storyPanY}
          onStoryPanChange={handleStoryPanChange}
          filterCode={activeFilter.code}
          filterName={activeFilter.name}
          previewCanvasRef={previewCanvasRef}
          isDragging={isDragging}
          onDragStateChange={setIsDragging}
          onFileSelected={handleFileSelected}
          isComparing={isComparing}
          onCompareChange={setIsComparing}
          isPrinting={isPrinting}
          alignEnabled={alignEnabled}
          manualExposure={manualExposure}
          onManualExposureChange={setManualExposure}
          zoom={zoom}
          onZoomChange={handleZoomChange}
          cameraReady={cameraReady}
          cameraError={cameraError}
          onRetryCamera={() => setCameraRetryKey((k) => k + 1)}
          onFlipCamera={handleFlipCamera}
          facingMode={facingMode}
          timerSeconds={timerSeconds}
          onCycleTimer={() => {
            soundEngine.playTick();
            setTimerSeconds((prev) => (prev === 0 ? 3 : prev === 3 ? 5 : 0));
          }}
          countdown={countdown}
          burstIndex={burstIndex}
          manualShotCount={manualBurstShots.length}
          retakeSlotIndex={retakeSlotIndex}
          showFlash={showFlash}
          onShutter={handleShutter}
          ringLight={ringLight}
          toastMessage={toastMessage}
          slotCount={sources.length}
          activeSlotIndex={activeSlotIndex}
          onRequestSlotReplace={setActiveSlotIndex}
          onRetakeSlot={handleRetakeSlot}
          onDiscardStrip={() => {
            soundEngine.playTick();
            objectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
            objectUrlsRef.current = [];
            setSources([]);
            setManualBurstShots([]);
          }}
        />
      )}

      <ControlDeck
        activeTab={activeTab}
        onTabChange={handleTabChange}
        visibleFilters={visibleFilters}
        activeFilter={activeFilter}
        onSelectFilter={(f) => {
          handleSelectFilter(f, true, true);
          if (tutorialOpen && tutorialStep === 0 && !tutorialValidated) {
            setTutorialValidated(true);
            tutorialTimerRef.current = window.setTimeout(() => {
              setTutorialValidated(false);
              setTutorialStep(1);
              tutorialTimerRef.current = null;
            }, 350);
          }
        }}
        controls={controls}
        onControlChange={handleControlChange}
        onResetControls={handleResetControls}
        thumbs={thumbs}
        frameId={frameId}
        frameOptions={frameOptions}
        onFrameOptionsChange={handleFrameOptionsChange}
        favoriteCount={favoriteIds.length}
        isFavorite={isFavorite}
        onToggleFavorite={handleToggleFavorite}
        onClearRecent={handleClearRecent}
        sourceMode={sourceMode}
        onFrameChange={handleFrameChange}
        onShuffle={handleShuffle}
        onFilesSelected={(files) => {
          setSourceMode('upload');
          handleFileSelected(files);
        }}
        onShutter={() => {
          if (sourceMode === 'upload') {
            soundEngine.playTick();
            setSourceMode('camera');
            return;
          }
          void handleShutter();
        }}
        shutterDisabled={!cameraReady || countdown !== null || burstIndex !== null}
        manualShotCount={manualBurstShots.length}
        onDiscardStrip={() => {
          soundEngine.playRetake();
          objectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
          objectUrlsRef.current = [];
          setSources([]);
          setManualBurstShots([]);
        }}
        onFlipCamera={handleFlipCamera}
        ringLight={ringLight}
        onToggleRingLight={() => {
          soundEngine.playTick();
          setRingLight((prev) => !prev);
        }}
        hasPhoto={sources.length > 0}
        onSave={handleSave}
      />
      <PrintEjectModal
        artifact={ejectArtifact}
        initialStickers={sourceMode === 'duo' ? duoSession.stickers : undefined}
        onStickersChange={sourceMode === 'duo' ? duoSession.setStickers : undefined}
        photoFrameLayout={
          (sourceMode === 'duo'
            ? duoLayout === 'split-4-cut' && duoSession.shotCount === 4
              ? '4-strip'
              : null
            : frameId === '4-cut'
              ? '4-strip'
              : frameId === 'polaroid'
                ? 'polaroid'
                : null) as PhotographicFrameLayoutId | null
        }
        selectedPhotoFrameId={
          sourceMode === 'duo' ? duoSession.photoFrameId : soloPhotoFrameId
        }
        onSelectPhotoFrame={handleSelectPhotoFrameInModal}
        dateStampMode={frameOptions.dateStampMode}
        onCycleDateStamp={handleCycleDateStamp}
        captionLayout={
          sourceMode === 'duo'
            ? duoLayout === 'split-4-cut' &&
              duoSession.shotCount === 4 &&
              duoSession.photoFrameId === 'classic'
              ? 'duo-4-cut'
              : null
            : (frameId === 'polaroid' || frameId === '4-cut') &&
                soloPhotoFrameId === 'classic'
              ? frameId
              : null
        }
        captionTone={
          sourceMode === 'duo'
            ? 'light'
            : frameId === '4-cut' && frameOptions.fourCutColor === 'black'
              ? 'light'
              : 'dark'
        }
        caption={sourceMode === 'duo' ? duoSession.caption : soloCaption}
        onCaptionChange={sourceMode === 'duo' ? duoSession.setCaption : setSoloCaption}
        canExportGif={
          sourceMode === 'duo'
            ? duoSession.shotCount === 4 && duoSession.rows.length >= 4
            : frameId === '4-cut' && processedPrintCanvasesRef.current.length === 4
        }
        onExportGif={() =>
          sourceMode === 'duo'
            ? generateBoothGifLoop({
                mode: 'duo',
                rows: duoSession.rows,
                filter: activeFilter,
                controls,
                frameOptions,
              })
            : generateBoothGifLoop({
                mode: 'solo',
                canvases: processedPrintCanvasesRef.current,
              })
        }
        onDownload={handleDownloadArtifact}
        onRetake={handleDiscardCamera}
        onToolInteract={() => {
          if (tutorialOpen && tutorialStep === 3) {
            handleSkipTutorial();
          }
        }}
        onClose={handleCloseEject}
      />
      <InteractiveTutorial
        open={tutorialOpen}
        step={tutorialStep}
        validated={tutorialValidated}
        onNext={() => {
          if (tutorialStep === 2) {
            handleCompleteAct1ForPrint();
            return;
          }
          setTutorialStep((prev) => (prev < 3 ? ((prev + 1) as TutorialStepIndex) : prev));
        }}
        onSkip={handleSkipTutorial}
      />
      <Analytics />
    </div>
  );
}

export default App;
