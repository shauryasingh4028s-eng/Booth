import { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Share2,
  Sun,
  Timer,
  TimerOff,
  RotateCcw,
  Users,
  Eye,
  EyeOff,
  LogOut,
  Sticker,
  Calendar,
  Frame,
  Type,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { generateRoomCode, normalizeRoomCode } from '../lib/duoSignaling';
import type { UseDuoSessionReturn } from '../lib/useDuoSession';
import { renderDuoStripToCanvas, type DuoLayoutId } from '../frames/duoComposer';
import type { FilterDefinition, UserControls } from '../filters/types';
import type { DateStampMode, FrameOptions } from '../frames/types';
import { BoothWebGLRenderer } from '../engine/webglRenderer';
import { renderFilteredFrame } from '../engine/exportPipeline';
import { soundEngine } from '../audio/soundEngine';
import { StickerLayer, StickerTray, type PlacedSticker } from './StickerLayer';
import { FrameTray } from './FrameTray';
import { CaptionTray, getCaptionPlacement } from '../utils/caption';

interface DuoViewfinderProps {
  session: UseDuoSessionReturn;
  duoLayout: DuoLayoutId;
  onDuoLayoutChange: (layout: DuoLayoutId) => void;
  activeFilter: FilterDefinition;
  controls: UserControls;
  frameOptions: FrameOptions;
  onCycleDateStamp: () => void;
  rendererRef: React.RefObject<BoothWebGLRenderer | null>;
}

export function DuoViewfinder({
  session,
  duoLayout,
  onDuoLayoutChange,
  activeFilter,
  controls,
  frameOptions,
  onCycleDateStamp,
  rendererRef,
}: DuoViewfinderProps) {
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [ringLight, setRingLight] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [stickerMode, setStickerMode] = useState(false);
  const [frameMode, setFrameMode] = useState(false);
  const [captionMode, setCaptionMode] = useState(false);
  const [selectedStickerUid, setSelectedStickerUid] = useState<string | null>(null);

  const localVideoElRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoElRef = useRef<HTMLVideoElement | null>(null);
  const localCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const remoteCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const reviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const liveRef = useRef({ activeFilter, controls, frameOptions });
  liveRef.current = { activeFilter, controls, frameOptions };

  // Automatically reveal completed strip once all 4 rows are captured
  useEffect(() => {
    if (session.isComplete) {
      setShowReview(true);
    }
  }, [session.isComplete]);

  // Reset review, frame & sticker editing when leaving room or discarding
  useEffect(() => {
    if (session.phase === 'lobby' || !session.isComplete) {
      setShowReview(false);
      setStickerMode(false);
      setFrameMode(false);
      setCaptionMode(false);
      setSelectedStickerUid(null);
    }
  }, [session.phase, session.isComplete]);

  // Bind MediaStreams to hidden video elements for WebGL2 sampling
  useEffect(() => {
    if (localVideoElRef.current) {
      localVideoElRef.current.srcObject = session.localStream;
      if (session.localStream) localVideoElRef.current.play().catch(() => {});
    }
  }, [session.localStream]);

  useEffect(() => {
    if (remoteVideoElRef.current) {
      remoteVideoElRef.current.srcObject = session.remoteStream;
      if (session.remoteStream) remoteVideoElRef.current.play().catch(() => {});
    }
  }, [session.remoteStream]);

  // Real-time dual WebGL2 preview loop for both split halves
  useEffect(() => {
    if (session.phase !== 'connected' || showReview) return;

    const tick = () => {
      const renderer = rendererRef.current;
      const lv = localVideoElRef.current;
      const rv = remoteVideoElRef.current;
      const lc = localCanvasRef.current;
      const rc = remoteCanvasRef.current;
      const { activeFilter: f, controls: c, frameOptions: fo } = liveRef.current;

      if (renderer && lv && lc && lv.readyState >= 2) {
        const vw = lv.videoWidth || 640;
        const vh = lv.videoHeight || 480;
        const mirror = document.createElement('canvas');
        mirror.width = vw;
        mirror.height = vh;
        const mctx = mirror.getContext('2d');
        if (mctx) {
          mctx.translate(vw, 0);
          mctx.scale(-1, 1);
          mctx.drawImage(lv, 0, 0, vw, vh);
          const out = renderFilteredFrame(renderer, mirror, vw, vh, f, c, fo, {
            maxDimension: 720,
            time: performance.now() / 1000,
          });
          lc.width = out.width;
          lc.height = out.height;
          lc.getContext('2d')?.drawImage(out, 0, 0);
        }
      }

      if (renderer && rv && rc && rv.readyState >= 2) {
        const vw = rv.videoWidth || 640;
        const vh = rv.videoHeight || 480;
        const out = renderFilteredFrame(renderer, rv, vw, vh, f, c, fo, {
          maxDimension: 720,
          time: performance.now() / 1000,
        });
        rc.width = out.width;
        rc.height = out.height;
        rc.getContext('2d')?.drawImage(out, 0, 0);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [session.phase, showReview, rendererRef]);

  // Render live completed Duo strip preview whenever filter/options/layout/frame change
  useEffect(() => {
    if (!showReview || !reviewCanvasRef.current || !rendererRef.current) return;
    let cancelled = false;
    const targetCanvas = reviewCanvasRef.current;
    const renderer = rendererRef.current;
    void renderDuoStripToCanvas(
      renderer,
      session.rows,
      session.shotCount,
      duoLayout,
      activeFilter,
      controls,
      frameOptions,
      targetCanvas,
      960,
      session.photoFrameId
    ).then(() => {
      if (cancelled) return;
    });
    return () => {
      cancelled = true;
    };
  }, [
    showReview,
    session.rows,
    session.shotCount,
    session.photoFrameId,
    duoLayout,
    activeFilter,
    controls,
    frameOptions,
    rendererRef,
  ]);

  const buildInviteUrl = (code: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('duo', code);
    return url.toString();
  };

  const copyInviteLink = async (code: string) => {
    const url = buildInviteUrl(code);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      soundEngine.playTick();
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCreateRoom = async () => {
    soundEngine.playTick();
    const code = generateRoomCode();
    const url = new URL(window.location.href);
    url.searchParams.set('duo', code);
    window.history.replaceState({}, '', url.toString());
    await copyInviteLink(code);
    await session.joinRoom(code, true);
  };

  const handleShareInvite = async () => {
    if (!session.roomCode) return;
    const url = buildInviteUrl(session.roomCode);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'BOOTH DUO', url });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
      }
    }
    await copyInviteLink(session.roomCode);
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeRoomCode(joinCodeInput);
    if (code.length !== 4) return;
    soundEngine.playTick();
    const url = new URL(window.location.href);
    url.searchParams.set('duo', code);
    window.history.replaceState({}, '', url.toString());
    await session.joinRoom(code, false);
  };

  const handleLeave = async () => {
    soundEngine.playTick();
    const url = new URL(window.location.href);
    url.searchParams.delete('duo');
    window.history.replaceState({}, '', url.toString());
    await session.leaveRoom();
  };

  const handleAddDuoSticker = (stickerId: string, defaultScale = 0.18) => {
    const uid = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const offsetX = (Math.random() - 0.5) * 0.1;
    const offsetY = (Math.random() - 0.5) * 0.1;
    const rot = Math.round((Math.random() - 0.5) * 10);
    const item: PlacedSticker = {
      uid,
      stickerId,
      x: 0.5 + offsetX,
      y: 0.5 + offsetY,
      scale: defaultScale,
      rotation: rot,
    };
    session.setStickers((prev) => [...prev, item]);
    setSelectedStickerUid(uid);
  };

  const handleUpdateDuoSticker = (uid: string, patch: Partial<PlacedSticker>) => {
    session.setStickers((prev) =>
      prev.map((s) => (s.uid === uid ? { ...s, ...patch } : s))
    );
  };

  const handleDeleteDuoSticker = (uid: string) => {
    session.setStickers((prev) => prev.filter((s) => s.uid !== uid));
    setSelectedStickerUid((prev) => (prev === uid ? null : prev));
  };

  const isSurpriseHidden = session.shootMode === 'surprise' && !showReview;

  return (
    <main
      className="relative flex-1 min-h-0 w-full bg-[#0B0B0C] flex items-center justify-center p-3 sm:p-5 overflow-hidden select-none"
      style={
        ringLight
          ? { boxShadow: 'inset 0 0 60px 24px rgba(255, 244, 228, 0.85)' }
          : undefined
      }
    >
      {/* Hidden video elements for WebGL2 sampling */}
      <video ref={localVideoElRef} playsInline muted autoPlay className="hidden" />
      <video ref={remoteVideoElRef} playsInline muted autoPlay className="hidden" />

      {/* Ring light toggle pill (always accessible in corner during active Duo session) */}
      {session.phase === 'connected' && (
        <button
          type="button"
          title="LIGHT"
          onClick={() => {
            soundEngine.playTick();
            setRingLight((prev) => !prev);
          }}
          aria-label="Toggle ring light"
          className={`absolute top-3 right-3 h-7 px-2.5 flex items-center gap-1 rounded-[4px] border text-[9px] font-mono tracking-[0.12em] uppercase transition-colors cursor-pointer z-30 ${
            ringLight
              ? 'border-[#F2F1ED] bg-[#FFF4E4] text-[#0B0B0C]'
              : 'border-white/[0.12] bg-[#141416]/85 text-[#7A7A82] hover:text-[#F2F1ED]'
          }`}
        >
          <Sun size={11} strokeWidth={1.5} />
          <span>LIGHT</span>
        </button>
      )}

      {/* Lobby / Waiting / Error Card */}
      {session.phase !== 'connected' && (
        <div className="w-full max-w-sm bg-[#141416] border border-white/[0.08] rounded-[4px] p-6 font-mono space-y-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Users size={14} strokeWidth={1.5} className="text-[#FF4D00]" />
              <h2 className="text-[13px] font-semibold tracking-[0.18em] text-[#F2F1ED] uppercase">
                DUO DARKROOM
              </h2>
            </div>
            <p className="text-[10px] tracking-[0.12em] text-[#7A7A82] uppercase">
              PEER-TO-PEER · ZERO SERVER STORAGE
            </p>
          </div>

          {!session.isConfigured && (
            <div className="p-3 rounded-[3px] border border-[#FF4D00]/40 bg-[#FF4D00]/[0.06] text-[10px] text-[#F2F1ED]/90 space-y-1">
              <p className="text-[#FF4D00] uppercase tracking-[0.1em]">SETUP REQUIRED</p>
              <p className="text-[#7A7A82] leading-relaxed">
                Add <code className="text-[#F2F1ED]">VITE_SUPABASE_URL</code> and{' '}
                <code className="text-[#F2F1ED]">VITE_SUPABASE_ANON_KEY</code> to your environment
                to enable live P2P rooms.
              </p>
            </div>
          )}

          {session.phase === 'waiting' && session.roomCode ? (
            <div className="space-y-3.5">
              <div className="p-3 rounded-[3px] bg-[#0B0B0C] border border-white/[0.08] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] led-pulse" />
                  <span className="text-[10px] tracking-[0.12em] text-[#F2F1ED] uppercase">
                    WAITING FOR PARTNER · {session.roomCode}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-[4px] bg-[#0B0B0C] border border-white/[0.08] flex items-center gap-3.5">
                <div className="shrink-0 p-1.5 rounded-[3px] bg-[#0B0B0C] border border-white/[0.08]">
                  <QRCodeSVG
                    value={buildInviteUrl(session.roomCode)}
                    size={96}
                    bgColor="#0B0B0C"
                    fgColor="#F2F1ED"
                    level="M"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-[10px] font-semibold tracking-[0.14em] text-[#F2F1ED] uppercase">
                    SCAN WITH PHONE
                  </p>
                  <p className="text-[10px] leading-relaxed text-[#7A7A82]">
                    Open camera on another device to join room{' '}
                    <span className="text-[#FF4D00] font-semibold">{session.roomCode}</span>{' '}
                    instantly.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleShareInvite}
                  className="flex-1 h-9 px-3 flex items-center justify-center gap-1.5 rounded-[4px] bg-[#FF4D00] text-[#0B0B0C] text-[10px] font-semibold tracking-[0.12em] uppercase hover:bg-[#F2F1ED] transition-colors cursor-pointer"
                >
                  <Share2 size={12} strokeWidth={1.75} />
                  <span>SHARE LINK</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyInviteLink(session.roomCode!)}
                  className="h-9 px-3 flex items-center gap-1.5 rounded-[4px] border border-white/[0.12] text-[#F2F1ED] text-[10px] tracking-[0.12em] uppercase hover:border-white/[0.28] cursor-pointer"
                >
                  {copied ? <Check size={12} strokeWidth={1.75} /> : <Copy size={12} strokeWidth={1.5} />}
                  <span>{copied ? 'COPIED' : 'COPY'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleLeave}
                className="w-full h-8 text-[10px] tracking-[0.12em] uppercase text-[#7A7A82] hover:text-[#F2F1ED] cursor-pointer"
              >
                CANCEL
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {session.phase === 'connecting' && (
                <div className="flex items-center gap-2 text-[10px] tracking-[0.12em] text-[#FF4D00] uppercase">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] led-pulse" />
                  <span>CONNECTING...</span>
                </div>
              )}

              {session.phase === 'room-full' && (
                <p className="text-[10px] text-[#FF4D00] uppercase tracking-[0.1em]">
                  ROOM FULL (MAX 2 PARTICIPANTS)
                </p>
              )}

              {session.error && (
                <div className="p-2.5 rounded-[3px] border border-[#FF4D00]/40 bg-[#FF4D00]/[0.06] space-y-2">
                  <p className="text-[10px] text-[#FF4D00] tracking-[0.06em] uppercase">
                    {session.error}
                  </p>
                  {session.roomCode && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playTick();
                        session.retryConnection();
                      }}
                      className="h-7 px-3 flex items-center gap-1.5 rounded-[3px] border border-[#FF4D00] text-[#F2F1ED] text-[9px] font-mono tracking-[0.12em] uppercase hover:bg-[#FF4D00] hover:text-[#0B0B0C] transition-colors cursor-pointer"
                    >
                      <RotateCcw size={10} strokeWidth={1.5} />
                      <span>RETRY</span>
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={!session.isConfigured || session.phase === 'connecting'}
                onClick={handleCreateRoom}
                className={`w-full h-10 rounded-[4px] text-[10px] font-semibold tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                  session.isConfigured
                    ? 'bg-[#FF4D00] text-[#0B0B0C] hover:bg-[#F2F1ED]'
                    : 'bg-white/[0.06] text-[#7A7A82] cursor-not-allowed'
                }`}
              >
                CREATE INVITE LINK
              </button>

              <div className="flex items-center gap-2">
                <span className="flex-1 h-px bg-white/[0.08]" />
                <span className="text-[9px] tracking-[0.14em] text-[#7A7A82]">OR</span>
                <span className="flex-1 h-px bg-white/[0.08]" />
              </div>

              <form onSubmit={handleJoinSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={4}
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(normalizeRoomCode(e.target.value))}
                  placeholder="CODE"
                  className="flex-1 h-9 px-3 rounded-[4px] bg-[#0B0B0C] border border-white/[0.12] text-[12px] tracking-[0.28em] uppercase text-[#F2F1ED] placeholder:text-[#7A7A82]/50 focus:outline-none focus:border-[#FF4D00]"
                />
                <button
                  type="submit"
                  disabled={!session.isConfigured || joinCodeInput.length !== 4}
                  className={`h-9 px-4 rounded-[4px] text-[10px] tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                    session.isConfigured && joinCodeInput.length === 4
                      ? 'bg-[#F2F1ED] text-[#0B0B0C] hover:bg-[#FF4D00]'
                      : 'bg-white/[0.06] text-[#7A7A82] cursor-not-allowed'
                  }`}
                >
                  JOIN
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Connected Split Viewfinder or Completed Strip Review */}
      {session.phase === 'connected' && (
        <div className="relative w-full h-full max-w-[1160px] flex flex-col items-center justify-center gap-2.5">
          {/* Minimal top bar inside Duo stage */}
          <div className="flex items-center gap-2 flex-wrap justify-center z-20">
            {/* LIVE | SURPRISE toggle with plain-English subtitles */}
            <div className="flex items-center bg-[#141416] border border-white/[0.08] rounded-[4px] p-0.5">
              {([
                { id: 'live', label: 'LIVE', sub: 'SEE EACH OTHER' },
                { id: 'surprise', label: 'SURPRISE', sub: 'HIDDEN REVEAL' },
              ] as const).map((m) => {
                const active = session.shootMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => session.setShootMode(m.id)}
                    className={`px-2 py-1 flex flex-col items-center leading-none rounded-[2px] cursor-pointer ${
                      active ? 'bg-[#F2F1ED] text-[#0B0B0C]' : 'text-[#7A7A82] hover:text-[#F2F1ED]'
                    }`}
                  >
                    <span className="flex items-center gap-1 text-[9px] font-mono font-semibold tracking-[0.1em] uppercase">
                      {m.id === 'live' ? <Eye size={10} strokeWidth={1.5} /> : <EyeOff size={10} strokeWidth={1.5} />}
                      <span>{m.label}</span>
                    </span>
                    <span
                      className={`mt-0.5 text-[7px] font-mono tracking-[0.06em] uppercase ${
                        active ? 'text-[#0B0B0C]/70' : 'text-[#7A7A82]/75'
                      }`}
                    >
                      {m.sub}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 4-SHOT | 1-SHOT toggle */}
            <div className="flex items-center bg-[#141416] border border-white/[0.08] rounded-[4px] p-0.5">
              {([4, 1] as const).map((cnt) => {
                const active = session.shotCount === cnt;
                return (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => session.setShotCount(cnt)}
                    className={`px-2 py-0.5 text-[9px] font-mono tracking-[0.1em] uppercase rounded-[2px] cursor-pointer whitespace-nowrap ${
                      active ? 'bg-[#FF4D00] text-[#0B0B0C]' : 'text-[#7A7A82] hover:text-[#F2F1ED]'
                    }`}
                  >
                    {cnt}-SHOT
                  </button>
                );
              })}
            </div>

            {/* 4-STRIP | STORY DUO toggle */}
            <div className="flex items-center bg-[#141416] border border-white/[0.08] rounded-[4px] p-0.5">
              {([
                { id: 'split-4-cut', label: '4-STRIP' },
                { id: 'story-duo', label: 'STORY' },
              ] as const).map((l) => {
                const active = duoLayout === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playTick();
                      onDuoLayoutChange(l.id);
                    }}
                    className={`px-2 py-0.5 text-[9px] font-mono tracking-[0.1em] uppercase rounded-[2px] cursor-pointer whitespace-nowrap ${
                      active ? 'bg-[#F2F1ED] text-[#0B0B0C]' : 'text-[#7A7A82] hover:text-[#F2F1ED]'
                    }`}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>

            {session.isComplete && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playTick();
                  setShowReview((prev) => !prev);
                }}
                className="h-6 px-2 rounded-[3px] border border-white/[0.12] bg-[#141416] text-[9px] font-mono tracking-[0.1em] uppercase text-[#F2F1ED] hover:border-[#FF4D00] cursor-pointer"
              >
                {showReview ? 'LIVE CAM' : 'VIEW STRIP'}
              </button>
            )}

            <button
              type="button"
              onClick={handleLeave}
              title="Leave Duo room"
              className="h-6 px-2 flex items-center gap-1 rounded-[3px] border border-white/[0.1] bg-[#141416] text-[9px] font-mono tracking-[0.1em] uppercase text-[#7A7A82] hover:text-[#FF4D00] hover:border-[#FF4D00] cursor-pointer"
            >
              <LogOut size={10} strokeWidth={1.5} />
              <span>{session.roomCode}</span>
            </button>
          </div>

          {/* Stage content */}
          {showReview ? (
            <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-2">
              <div className="relative flex-1 min-h-0 flex items-center justify-center max-w-full">
                <div className="relative inline-flex items-center justify-center max-h-full max-w-full">
                  <canvas
                    ref={reviewCanvasRef}
                    className="max-h-full max-w-full w-auto h-auto object-contain rounded-[2px] shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
                  />
                  {duoLayout === 'split-4-cut' &&
                    session.shotCount === 4 &&
                    session.photoFrameId === 'classic' &&
                    session.caption.trim().length > 0 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-[86%] text-center font-mono font-medium uppercase tracking-wider text-[#F2F1ED] text-[clamp(9px,1.5vw,13px)] truncate"
                        style={{
                          bottom: `${getCaptionPlacement('duo-4-cut').bottomPct}%`,
                        }}
                      >
                        {session.caption.trim()}
                      </div>
                    )}
                  <StickerLayer
                    stickers={session.stickers}
                    selectedUid={selectedStickerUid}
                    editing={stickerMode}
                    onSelect={setSelectedStickerUid}
                    onChange={handleUpdateDuoSticker}
                    onDelete={handleDeleteDuoSticker}
                  />
                </div>
              </div>

              {captionMode &&
                duoLayout === 'split-4-cut' &&
                session.shotCount === 4 &&
                session.photoFrameId === 'classic' && (
                  <CaptionTray
                    value={session.caption}
                    onChange={session.setCaption}
                    onDone={() => setCaptionMode(false)}
                  />
                )}

              {stickerMode && (
                <StickerTray
                  onAddSticker={handleAddDuoSticker}
                  hasStickers={session.stickers.length > 0}
                  onClearStickers={() => {
                    session.setStickers([]);
                    setSelectedStickerUid(null);
                  }}
                />
              )}

              {frameMode && duoLayout === 'split-4-cut' && session.shotCount === 4 && (
                <FrameTray
                  layoutId="4-strip"
                  selectedFrameId={session.photoFrameId}
                  onSelectFrame={session.setPhotoFrameId}
                />
              )}

              {/* Post-shoot DUO review bar: FRAMES + STICKERS + DATE + R1..R4 + RETAKE */}
              <div className="flex items-center gap-1.5 flex-wrap justify-center shrink-0">
                {duoLayout === 'split-4-cut' && session.shotCount === 4 && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playTick();
                      setStickerMode(false);
                      setCaptionMode(false);
                      setSelectedStickerUid(null);
                      setFrameMode((prev) => !prev);
                    }}
                    className={`h-7 px-2.5 flex items-center gap-1 rounded-[3px] border text-[9px] font-mono tracking-[0.1em] uppercase transition-colors cursor-pointer ${
                      frameMode || session.photoFrameId !== 'classic'
                        ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                        : 'border-white/[0.14] bg-[#141416]/90 text-[#F2F1ED] hover:border-[#FF4D00]'
                    }`}
                  >
                    <Frame
                      size={11}
                      strokeWidth={1.5}
                      className={
                        frameMode || session.photoFrameId !== 'classic'
                          ? 'text-[#FF4D00]'
                          : 'text-[#7A7A82]'
                      }
                    />
                    <span>FRAMES</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playTick();
                    setFrameMode(false);
                    setCaptionMode(false);
                    setStickerMode((prev) => {
                      if (prev) setSelectedStickerUid(null);
                      return !prev;
                    });
                  }}
                  className={`h-7 px-2.5 flex items-center gap-1 rounded-[3px] border text-[9px] font-mono tracking-[0.1em] uppercase transition-colors cursor-pointer ${
                    stickerMode
                      ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                      : 'border-white/[0.14] bg-[#141416]/90 text-[#F2F1ED] hover:border-[#FF4D00]'
                  }`}
                >
                  <Sticker
                    size={11}
                    strokeWidth={1.5}
                    className={stickerMode ? 'text-[#FF4D00]' : 'text-[#7A7A82]'}
                  />
                  <span>STICKERS</span>
                </button>

                <button
                  type="button"
                  onClick={onCycleDateStamp}
                  title="Toggle date stamp (OFF / TODAY / '98)"
                  className={`h-7 px-2.5 flex items-center gap-1 rounded-[3px] border text-[9px] font-mono tracking-[0.1em] uppercase transition-colors cursor-pointer ${
                    frameOptions.dateStampMode !== 'off'
                      ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                      : 'border-white/[0.14] bg-[#141416]/90 text-[#7A7A82] hover:text-[#F2F1ED]'
                  }`}
                >
                  <Calendar
                    size={11}
                    strokeWidth={1.5}
                    className={frameOptions.dateStampMode !== 'off' ? 'text-[#FF4D00]' : 'text-[#7A7A82]'}
                  />
                  <span>
                    {(
                      {
                        off: 'DATE',
                        today: 'TODAY',
                        '98': "'98",
                        meta: 'META',
                      } as Record<DateStampMode, string>
                    )[frameOptions.dateStampMode]}
                  </span>
                </button>

                {duoLayout === 'split-4-cut' &&
                  session.shotCount === 4 &&
                  session.photoFrameId === 'classic' && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.playTick();
                        setFrameMode(false);
                        setStickerMode(false);
                        setSelectedStickerUid(null);
                        setCaptionMode((prev) => !prev);
                      }}
                      className={`h-7 px-2.5 flex items-center gap-1 rounded-[3px] border text-[9px] font-mono tracking-[0.1em] uppercase transition-colors cursor-pointer ${
                        captionMode || session.caption.trim().length > 0
                          ? 'border-[#FF4D00] bg-[#FF4D00]/15 text-[#F2F1ED]'
                          : 'border-white/[0.14] bg-[#141416]/90 text-[#F2F1ED] hover:border-[#FF4D00]'
                      }`}
                    >
                      <Type
                        size={11}
                        strokeWidth={1.5}
                        className={
                          captionMode || session.caption.trim().length > 0
                            ? 'text-[#FF4D00]'
                            : 'text-[#7A7A82]'
                        }
                      />
                      <span>CAPTION</span>
                    </button>
                  )}

                {Array.from({ length: session.shotCount }).map((_, r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setShowReview(false);
                      setStickerMode(false);
                      session.triggerRetakeRow(r);
                    }}
                    className="h-7 px-2 flex items-center gap-1 rounded-[3px] border border-white/[0.14] bg-[#141416]/90 text-[9px] font-mono tracking-[0.1em] uppercase text-[#7A7A82] hover:text-[#FF4D00] hover:border-[#FF4D00] cursor-pointer"
                  >
                    <RotateCcw size={10} strokeWidth={1.5} />
                    <span>R{r + 1}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playRetake();
                    setShowReview(false);
                    setStickerMode(false);
                    setFrameMode(false);
                    setCaptionMode(false);
                    session.discardSession();
                  }}
                  className="h-7 px-2.5 flex items-center gap-1 rounded-[3px] border border-white/[0.16] bg-[#141416]/90 text-[9px] font-mono tracking-[0.1em] uppercase text-[#F2F1ED] hover:text-[#FF4D00] hover:border-[#FF4D00] transition-colors cursor-pointer"
                >
                  <RotateCcw size={11} strokeWidth={1.5} />
                  <span>RETAKE</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="relative flex-1 min-h-0 w-full flex items-center justify-center">
              {/* 2-Column Side-by-Side Split with 2px #0B0B0C Center Seam */}
              <div className="relative w-full max-w-[920px] h-full max-h-[520px] grid grid-cols-2 bg-[#0B0B0C] gap-[2px] rounded-[2px] overflow-hidden border border-white/[0.08]">
                {/* Precision Optical Corner Ticks + Live DUO Status LED */}
                <span className="pointer-events-none absolute top-0 left-0 w-[10px] h-[10px] border-t border-l border-[rgba(242,241,237,0.22)] z-20" />
                <span className="pointer-events-none absolute top-0 right-0 w-[10px] h-[10px] border-t border-r border-[rgba(242,241,237,0.22)] z-20" />
                <span className="pointer-events-none absolute bottom-0 left-0 w-[10px] h-[10px] border-b border-l border-[rgba(242,241,237,0.22)] z-20" />
                <span className="pointer-events-none absolute bottom-0 right-0 w-[10px] h-[10px] border-b border-r border-[rgba(242,241,237,0.22)] z-20" />
                <span className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-[#FF4D00] led-pulse z-20" />
                {/* Left: Local Camera (mirrored) */}
                <div className="relative w-full h-full bg-[#141416] overflow-hidden">
                  <canvas
                    ref={localCanvasRef}
                    className="w-full h-full object-cover"
                  />
                  <span className="pointer-events-none absolute top-2 left-2.5 text-[9px] font-mono tracking-[0.12em] uppercase text-[#F2F1ED]/75 bg-black/45 px-1.5 py-0.5 rounded-[2px]">
                    YOU
                  </span>
                </div>

                {/* Right: Remote Partner Camera (un-mirrored scaleX(1) for facing half-hearts) */}
                <div className="relative w-full h-full bg-[#141416] overflow-hidden">
                  <canvas
                    ref={remoteCanvasRef}
                    className={`w-full h-full object-cover transition-opacity ${
                      isSurpriseHidden ? 'opacity-0' : 'opacity-100'
                    }`}
                  />
                  {isSurpriseHidden && (
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#111113] backdrop-blur-md px-4 text-center">
                      <span className="text-[10px] font-mono tracking-[0.14em] uppercase text-[#F2F1ED]/85">
                        PARTNER CAMERA HIDDEN · SURPRISE MODE
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] border border-white/[0.1] bg-[#0B0B0C] text-[9px] font-mono tracking-[0.12em] uppercase text-[#FF4D00] tabular-nums">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D00] led-pulse" />
                        {session.partnerProgress.ready
                          ? 'PARTNER: READY'
                          : `PARTNER: SHOOTING ${session.partnerProgress.count}/${session.shotCount}`}
                      </span>
                    </div>
                  )}
                  <span className="pointer-events-none absolute top-2 right-2.5 text-[9px] font-mono tracking-[0.12em] uppercase text-[#F2F1ED]/75 bg-black/45 px-1.5 py-0.5 rounded-[2px]">
                    PARTNER
                  </span>
                </div>

                {/* Waiting for partner overlay when local user finishes SURPRISE shots */}
                {session.shootMode === 'surprise' &&
                  session.localSurpriseReady &&
                  !session.isRevealed && (
                    <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 px-3 py-1 rounded-[3px] bg-[#141416]/95 border border-[#FF4D00]/60 text-[9px] font-mono tracking-[0.14em] uppercase text-[#F2F1ED] z-20 whitespace-nowrap">
                      WAITING FOR PARTNER TO FINISH...
                    </div>
                  )}

                {/* Countdown Overlay */}
                {session.countdown !== null && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-30">
                    <span
                      key={session.countdown}
                      className="animate-countdown text-[96px] sm:text-[132px] font-mono font-semibold text-[#F2F1ED] drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)]"
                    >
                      {session.countdown}
                    </span>
                  </div>
                )}

                {/* Mechanical Shutter Curtain + Exposure Flash */}
                {session.showFlash && (
                  <>
                    <div className="pointer-events-none absolute inset-0 bg-[#0B0B0C] animate-shutter-curtain z-40" />
                    <div className="pointer-events-none absolute inset-0 bg-[#FFF8F0] animate-exposure-flash z-40" />
                  </>
                )}
              </div>

              {/* Bottom Shutter & Timer Bar */}
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 z-20">
                <button
                  type="button"
                  onClick={session.cycleTimer}
                  className={`min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:h-9 px-2.5 flex items-center justify-center gap-1 rounded-[4px] border text-[10px] font-mono tracking-[0.1em] uppercase backdrop-blur-sm cursor-pointer ${
                    session.timerSeconds === 0
                      ? 'border-white/[0.12] bg-[#141416]/85 text-[#7A7A82] hover:text-[#F2F1ED]'
                      : 'border-[#FF4D00] bg-[#FF4D00]/20 text-[#F2F1ED]'
                  }`}
                >
                  {session.timerSeconds === 0 ? (
                    <TimerOff size={11} strokeWidth={1.5} />
                  ) : (
                    <Timer size={11} strokeWidth={1.5} className="text-[#FF4D00]" />
                  )}
                  <span>{session.timerSeconds === 0 ? 'OFF' : `${session.timerSeconds}S`}</span>
                </button>

                <button
                  type="button"
                  onClick={session.triggerShutter}
                  disabled={
                    session.isBusy ||
                    (session.shootMode === 'surprise' && session.localSurpriseReady)
                  }
                  aria-label="Duo synced shutter"
                  className={`relative w-16 h-16 md:w-14 md:h-14 rounded-full border-2 border-[#F2F1ED] bg-[#141416]/60 p-1 flex items-center justify-center transition-transform cursor-pointer ${
                    session.isBusy ||
                    (session.shootMode === 'surprise' && session.localSurpriseReady)
                      ? 'opacity-50 cursor-not-allowed'
                      : 'hover:scale-105 active:scale-95'
                  }`}
                >
                  <span className="hw-shutter-disc w-full h-full rounded-full bg-[#FF4D00] flex items-center justify-center">
                    <span className="text-[11px] font-mono font-semibold text-[#0B0B0C] tabular-nums">
                      {session.capturedCount}/{session.shotCount}
                    </span>
                  </span>
                </button>

                {session.capturedCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStickerMode(false);
                      setFrameMode(false);
                      session.discardSession();
                    }}
                    disabled={session.isBusy}
                    title="Retake Duo strip"
                    aria-label="Retake Duo strip"
                    className="min-h-[44px] md:min-h-0 md:h-9 px-2.5 flex items-center justify-center gap-1 rounded-[4px] border border-white/[0.16] bg-[#141416]/90 text-[10px] font-mono tracking-[0.1em] uppercase text-[#F2F1ED] hover:border-[#FF4D00] hover:text-[#FF4D00] backdrop-blur-sm transition-colors cursor-pointer"
                  >
                    <RotateCcw size={11} strokeWidth={1.5} />
                    <span>RETAKE</span>
                  </button>
                ) : (
                  <div className="min-w-[44px] md:min-w-[52px]" />
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
