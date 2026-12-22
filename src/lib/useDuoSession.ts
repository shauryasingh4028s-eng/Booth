import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isDuoConfigured,
  joinDuoChannel,
  normalizeRoomCode,
  type CountdownPayload,
  type DuoShootMode,
  type DuoShotCount,
  type DuoSignalEvent,
  type DuoSignalingHandle,
  type DuoTimerSeconds,
} from './duoSignaling';
import { soundEngine } from '../audio/soundEngine';
import type { PlacedSticker } from '../components/StickerLayer';

export interface DuoCapturedFrame {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export interface DuoRow {
  local: DuoCapturedFrame | null;
  remote: DuoCapturedFrame | null;
}

export interface PartnerSurpriseProgress {
  count: number;
  total: number;
  ready: boolean;
}

export type DuoPhase =
  | 'lobby'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'room-full'
  | 'error';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const CHUNK_SIZE = 16 * 1024;

interface ChunkMeta {
  kind: 'frame-meta';
  id: string;
  row: number;
  totalChunks: number;
  mimeType: string;
}

interface IncomingAssembly {
  row: number;
  totalChunks: number;
  mimeType: string;
  received: number;
  chunks: Array<Uint8Array | null>;
}

function createEmptyRows(): DuoRow[] {
  return [
    { local: null, remote: null },
    { local: null, remote: null },
    { local: null, remote: null },
    { local: null, remote: null },
  ];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function blobToCapturedFrame(blob: Blob): Promise<DuoCapturedFrame> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to decode remote frame'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.drawImage(img, 0, 0);
    return { canvas, width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function createSyntheticTestStream(): { stream: MediaStream; stop: () => void } {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d')!;
  let frame = 0;
  let rafId = 0;
  let running = true;

  const draw = () => {
    if (!running) return;
    frame += 1;
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#0F0F12';
    ctx.fillRect(0, 0, w, h);

    const scanY = (frame * 2.4) % h;
    const grad = ctx.createLinearGradient(0, scanY - 40, 0, scanY + 40);
    grad.addColorStop(0, 'rgba(255, 77, 0, 0)');
    grad.addColorStop(0.5, 'rgba(255, 77, 0, 0.14)');
    grad.addColorStop(1, 'rgba(255, 77, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, scanY - 40, w, 80);

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    const m = 28;
    const rl = 24;
    ctx.beginPath();
    ctx.moveTo(m, m + rl); ctx.lineTo(m, m); ctx.lineTo(m + rl, m);
    ctx.moveTo(w - m - rl, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, m + rl);
    ctx.moveTo(m, h - m - rl); ctx.lineTo(m, h - m); ctx.lineTo(m + rl, h - m);
    ctx.moveTo(w - m - rl, h - m); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m, h - m - rl);
    ctx.stroke();

    const pulse = 0.55 + 0.45 * Math.sin(frame * 0.12);
    ctx.fillStyle = `rgba(255, 77, 0, ${pulse.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.41, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F2F1ED';
    ctx.font = '600 18px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LOCAL CAM IN USE · SIMULATED FEED', w * 0.5, h * 0.5);

    ctx.fillStyle = '#7A7A82';
    ctx.font = '500 13px "JetBrains Mono", ui-monospace, monospace';
    const ts = new Date().toTimeString().slice(0, 8);
    ctx.fillText(`BOOTH TEST PATTERN  //  ${ts}`, w * 0.5, h * 0.58);

    rafId = requestAnimationFrame(draw);
  };

  draw();
  const stream = canvas.captureStream(24);
  return {
    stream,
    stop: () => {
      running = false;
      cancelAnimationFrame(rafId);
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}

export interface UseDuoSessionReturn {
  isConfigured: boolean;
  phase: DuoPhase;
  roomCode: string | null;
  error: string | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  shootMode: DuoShootMode;
  setShootMode: (mode: DuoShootMode) => void;
  shotCount: DuoShotCount;
  setShotCount: (count: DuoShotCount) => void;
  timerSeconds: DuoTimerSeconds;
  cycleTimer: () => void;
  countdown: number | null;
  activeRow: number | null;
  showFlash: boolean;
  rows: DuoRow[];
  capturedCount: number;
  isComplete: boolean;
  isRevealed: boolean;
  isBusy: boolean;
  localSurpriseReady: boolean;
  partnerProgress: PartnerSurpriseProgress;
  stickers: PlacedSticker[];
  setStickers: (
    next: PlacedSticker[] | ((prev: PlacedSticker[]) => PlacedSticker[])
  ) => void;
  photoFrameId: string;
  setPhotoFrameId: (frameId: string) => void;
  caption: string;
  setCaption: (next: string) => void;
  joinRoom: (code: string, isHost?: boolean) => Promise<void>;
  retryConnection: () => Promise<void>;
  leaveRoom: () => Promise<void>;
  discardSession: () => void;
  triggerShutter: () => void;
  triggerRetakeRow: (row: number) => void;
}

export function useDuoSession(active: boolean): UseDuoSessionReturn {
  const [phase, setPhase] = useState<DuoPhase>('lobby');
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [shootMode, setShootModeState] = useState<DuoShootMode>('live');
  const [shotCount, setShotCountState] = useState<DuoShotCount>(4);
  const [timerSeconds, setTimerSeconds] = useState<DuoTimerSeconds>(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [activeRow, setActiveRow] = useState<number | null>(null);
  const [showFlash, setShowFlash] = useState(false);
  const [rows, setRows] = useState<DuoRow[]>(() => createEmptyRows());
  const [isBusy, setIsBusy] = useState(false);
  const [localSurpriseReady, setLocalSurpriseReady] = useState(false);
  const [surpriseRevealed, setSurpriseRevealed] = useState(false);
  const [partnerProgress, setPartnerProgress] = useState<PartnerSurpriseProgress>({
    count: 0,
    total: 4,
    ready: false,
  });
  const [stickers, setStickersState] = useState<PlacedSticker[]>([]);
  const [photoFrameId, setPhotoFrameIdState] = useState<string>('classic');
  const [caption, setCaptionState] = useState<string>('');
  const captionSyncTimerRef = useRef<number | null>(null);

  const signalRef = useRef<DuoSignalingHandle | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const syntheticCleanupRef = useRef<(() => void) | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const isHostRef = useRef(false);
  const lastRoomRef = useRef<{ code: string; isHost: boolean } | null>(null);
  const readyRetryTimerRef = useRef<number | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const assembliesRef = useRef<Map<string, IncomingAssembly>>(new Map());
  const lastMetaIdRef = useRef<string | null>(null);
  const activeRunRef = useRef(false);
  const joinGenRef = useRef(0);
  const localMaskRef = useRef<[boolean, boolean, boolean, boolean]>([false, false, false, false]);

  // Refs for latest state inside async callbacks
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const shootModeRef = useRef(shootMode);
  shootModeRef.current = shootMode;
  const shotCountRef = useRef(shotCount);
  shotCountRef.current = shotCount;
  const localReadyRef = useRef(localSurpriseReady);
  localReadyRef.current = localSurpriseReady;
  const partnerProgressRef = useRef(partnerProgress);
  partnerProgressRef.current = partnerProgress;

  // Hidden buffer for SURPRISE mode incoming partner frames (never shown until BOTH are ready)
  const pendingRemoteRef = useRef<Array<DuoCapturedFrame | null>>([null, null, null, null]);
  // Outgoing raw un-mirrored JPEG blobs for SURPRISE mode (sent only once local user finishes)
  const pendingLocalBlobsRef = useRef<Array<Blob | null>>([null, null, null, null]);

  const resetCaptureProgress = useCallback((nextTotal?: DuoShotCount) => {
    const total = nextTotal ?? shotCountRef.current;
    activeRunRef.current = false;
    localMaskRef.current = [false, false, false, false];
    localReadyRef.current = false;
    partnerProgressRef.current = { count: 0, total, ready: false };
    setCountdown(null);
    setActiveRow(null);
    setIsBusy(false);
    setRows(createEmptyRows());
    setStickersState([]);
    setPhotoFrameIdState('classic');
    setCaptionState('');
    setLocalSurpriseReady(false);
    setSurpriseRevealed(false);
    setPartnerProgress({ count: 0, total, ready: false });
    pendingRemoteRef.current = [null, null, null, null];
    pendingLocalBlobsRef.current = [null, null, null, null];
  }, []);

  const clearTimers = useCallback(() => {
    if (readyRetryTimerRef.current !== null) {
      window.clearInterval(readyRetryTimerRef.current);
      readyRetryTimerRef.current = null;
    }
    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
  }, []);

  const stopPeerConnection = useCallback(() => {
    if (dcRef.current) {
      dcRef.current.close();
      dcRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    pendingIceRef.current = [];
    assembliesRef.current.clear();
    lastMetaIdRef.current = null;
    setRemoteStream(null);
  }, []);

  const stopLocalMedia = useCallback(() => {
    if (syntheticCleanupRef.current) {
      syntheticCleanupRef.current();
      syntheticCleanupRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
      localVideoRef.current = null;
    }
    setLocalStream(null);
  }, []);

  const leaveRoom = useCallback(async () => {
    joinGenRef.current += 1;
    clearTimers();
    stopPeerConnection();
    stopLocalMedia();
    if (signalRef.current) {
      const s = signalRef.current;
      signalRef.current = null;
      await s.leave();
    }
    setRoomCode(null);
    setError(null);
    resetCaptureProgress();
    setPhase('lobby');
  }, [clearTimers, stopPeerConnection, stopLocalMedia, resetCaptureProgress]);

  useEffect(() => {
    if (!active) {
      leaveRoom();
    }
    return () => {
      leaveRoom();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Check if SURPRISE mode can reveal simultaneously
  const trySurpriseReveal = useCallback(() => {
    if (shootModeRef.current !== 'surprise') return;
    if (!localReadyRef.current || !partnerProgressRef.current.ready) return;

    const total = shotCountRef.current;
    const remoteBuf = pendingRemoteRef.current;
    const allRemoteArrived = Array.from({ length: total }).every((_, i) => remoteBuf[i] !== null);
    if (!allRemoteArrived) return;

    setRows((prev) => {
      const next = prev.map((r) => ({ ...r }));
      for (let i = 0; i < total; i++) {
        next[i].remote = remoteBuf[i];
      }
      return next;
    });
    setSurpriseRevealed(true);
    soundEngine.playPrint();
  }, []);

  const sendFrameOverDataChannel = useCallback(async (row: number, blob: Blob) => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') return;
    const buffer = new Uint8Array(await blob.arrayBuffer());
    const totalChunks = Math.ceil(buffer.byteLength / CHUNK_SIZE);
    const id = `${row}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const meta: ChunkMeta = {
      kind: 'frame-meta',
      id,
      row,
      totalChunks,
      mimeType: blob.type || 'image/jpeg',
    };
    dc.send(JSON.stringify(meta));

    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(buffer.byteLength, start + CHUNK_SIZE);
      const chunk = buffer.slice(start, end);
      const packet = new Uint8Array(4 + chunk.byteLength);
      new DataView(packet.buffer).setUint32(0, i);
      packet.set(chunk, 4);
      while (dc.bufferedAmount > 512 * 1024 && dc.readyState === 'open') {
        await sleep(12);
      }
      if (dc.readyState !== 'open') break;
      dc.send(packet.buffer);
    }
  }, []);

  const handleDataChannelMessage = useCallback(
    async (ev: MessageEvent) => {
      if (typeof ev.data === 'string') {
        try {
          const msg = JSON.parse(ev.data) as
            | ChunkMeta
            | { type: 'stickers-sync'; stickers: PlacedSticker[] }
            | { type: 'frame-sync'; frameId: string }
            | { type: 'caption-sync'; caption: string }
            | { type: 'duo-retake' };
          if ('type' in msg && msg.type === 'stickers-sync' && Array.isArray(msg.stickers)) {
            setStickersState(msg.stickers);
            return;
          }
          if ('type' in msg && msg.type === 'frame-sync' && typeof msg.frameId === 'string') {
            setPhotoFrameIdState(msg.frameId);
            return;
          }
          if ('type' in msg && msg.type === 'caption-sync' && typeof msg.caption === 'string') {
            setCaptionState(msg.caption.slice(0, 28));
            return;
          }
          if ('type' in msg && msg.type === 'duo-retake') {
            soundEngine.playTick();
            resetCaptureProgress();
            return;
          }
          if ('kind' in msg && msg.kind === 'frame-meta') {
            lastMetaIdRef.current = msg.id;
            assembliesRef.current.set(msg.id, {
              row: msg.row,
              totalChunks: msg.totalChunks,
              mimeType: msg.mimeType,
              received: 0,
              chunks: new Array(msg.totalChunks).fill(null),
            });
          }
        } catch {
          // ignore
        }
        return;
      }

      const activeId = lastMetaIdRef.current;
      if (!activeId) return;
      const assembly = assembliesRef.current.get(activeId);
      if (!assembly) return;

      const bytes = new Uint8Array(ev.data as ArrayBuffer);
      if (bytes.byteLength < 4) return;
      const chunkIndex = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0);
      const payload = bytes.slice(4);

      if (chunkIndex < assembly.totalChunks && assembly.chunks[chunkIndex] === null) {
        assembly.chunks[chunkIndex] = payload;
        assembly.received += 1;
      }

      if (assembly.received >= assembly.totalChunks) {
        assembliesRef.current.delete(activeId);
        const parts = assembly.chunks.filter((c): c is Uint8Array => c !== null);
        const totalLen = parts.reduce((sum, p) => sum + p.byteLength, 0);
        const merged = new Uint8Array(totalLen);
        let offset = 0;
        for (const p of parts) {
          merged.set(p, offset);
          offset += p.byteLength;
        }
        const blob = new Blob([merged], { type: assembly.mimeType });
        try {
          const frame = await blobToCapturedFrame(blob);
          if (shootModeRef.current === 'surprise') {
            // Buffer secretly until BOTH peers are ready
            pendingRemoteRef.current[assembly.row] = frame;
            trySurpriseReveal();
          } else {
            setRows((prev) => {
              const next = prev.map((r) => ({ ...r }));
              if (assembly.row >= 0 && assembly.row < 4) {
                next[assembly.row].remote = frame;
              }
              return next;
            });
          }
        } catch {
          // ignore decode error
        }
      }
    },
    [trySurpriseReveal]
  );

  // Capture local frame:
  // - Stores MIRRORED (scaleX(-1)) locally for left slot (half-heart points right)
  // - Sends UN-MIRRORED (scaleX(1)) raw frame to partner for their right slot (half-heart points left)
  const captureLocalFrame = useCallback(
    async (row: number, deferSend: boolean) => {
      const video = localVideoRef.current;
      if (!video || video.readyState < 2) return;
      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 960;

      // Local mirrored copy
      const localCanvas = document.createElement('canvas');
      localCanvas.width = vw;
      localCanvas.height = vh;
      const lctx = localCanvas.getContext('2d');
      if (!lctx) return;
      lctx.translate(vw, 0);
      lctx.scale(-1, 1);
      lctx.drawImage(video, 0, 0, vw, vh);

      // Raw un-mirrored copy for partner's right slot (facing half-heart!)
      const rawCanvas = document.createElement('canvas');
      rawCanvas.width = vw;
      rawCanvas.height = vh;
      const rctx = rawCanvas.getContext('2d');
      if (!rctx) return;
      rctx.drawImage(video, 0, 0, vw, vh);

      const localCaptured: DuoCapturedFrame = { canvas: localCanvas, width: vw, height: vh };
      if (row >= 0 && row < 4) {
        localMaskRef.current[row] = true;
      }
      setRows((prev) => {
        const next = prev.map((r) => ({ ...r }));
        if (row >= 0 && row < 4) {
          next[row].local = localCaptured;
        }
        return next;
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        rawCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
      );
      if (!blob) return;

      if (deferSend) {
        pendingLocalBlobsRef.current[row] = blob;
      } else {
        await sendFrameOverDataChannel(row, blob);
      }
    },
    [sendFrameOverDataChannel]
  );

  // Flush all buffered SURPRISE frames & mark local ready
  const flushSurpriseFrames = useCallback(async () => {
    const total = shotCountRef.current;
    setLocalSurpriseReady(true);
    localReadyRef.current = true;
    signalRef.current?.send({
      type: 'surprise-progress',
      count: total,
      total,
      ready: true,
    });
    for (let i = 0; i < total; i++) {
      const b = pendingLocalBlobsRef.current[i];
      if (b) {
        await sendFrameOverDataChannel(i, b);
      }
    }
    trySurpriseReveal();
  }, [sendFrameOverDataChannel, trySurpriseReveal]);

  const executeCountdownCapture = useCallback(
    async (payload: CountdownPayload, isSurpriseLocal: boolean) => {
      if (activeRunRef.current) return;
      activeRunRef.current = true;
      setIsBusy(true);

      const waitUntil = async (targetTime: number) => {
        const delay = targetTime - Date.now();
        if (delay > 0) await sleep(delay);
      };

      const runRowCountdown = async (secs: DuoTimerSeconds) => {
        if (secs === 0) return;
        for (let s: number = secs; s >= 1; s--) {
          setCountdown(s);
          soundEngine.playBeep(s === 1);
          await sleep(950);
        }
        setCountdown(null);
      };

      const flashAndSnap = async (rowIdx: number) => {
        setActiveRow(rowIdx);
        soundEngine.playShutter();
        setShowFlash(true);
        setTimeout(() => setShowFlash(false), 360);
        await captureLocalFrame(rowIdx, isSurpriseLocal);
      };

      try {
        if (!isSurpriseLocal) {
          await waitUntil(payload.startAt);
        }

        const total = shotCountRef.current;
        if (payload.targetRow === 'all') {
          for (let r = 0; r < total; r++) {
            if (!activeRunRef.current) break;
            setActiveRow(r);
            await runRowCountdown(
              r === 0 ? payload.duration : (Math.min(payload.duration, 3) as DuoTimerSeconds)
            );
            await flashAndSnap(r);
            if (isSurpriseLocal) {
              const count = r + 1;
              if (count < total) {
                signalRef.current?.send({
                  type: 'surprise-progress',
                  count,
                  total,
                  ready: false,
                });
              }
            }
            if (r < total - 1 && payload.duration > 0) {
              await sleep(1600);
            }
          }
          if (isSurpriseLocal) {
            await flushSurpriseFrames();
          }
        } else {
          setActiveRow(payload.targetRow);
          await runRowCountdown(payload.duration);
          await flashAndSnap(payload.targetRow);
          if (isSurpriseLocal) {
            const nextCount = localMaskRef.current.slice(0, total).filter(Boolean).length;
            if (nextCount >= total) {
              await flushSurpriseFrames();
            } else {
              signalRef.current?.send({
                type: 'surprise-progress',
                count: nextCount,
                total,
                ready: false,
              });
            }
          }
        }
      } finally {
        setCountdown(null);
        setActiveRow(null);
        setIsBusy(false);
        activeRunRef.current = false;
      }
    },
    [captureLocalFrame, flushSurpriseFrames]
  );

  const setupPeerConnection = useCallback(
    (stream: MediaStream, signal: DuoSignalingHandle, initiator: boolean) => {
      stopPeerConnection();

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const attachDataChannel = (dc: RTCDataChannel) => {
        dc.binaryType = 'arraybuffer';
        dc.onmessage = handleDataChannelMessage;
        dcRef.current = dc;
      };

      if (initiator) {
        attachDataChannel(pc.createDataChannel('booth-frames', { ordered: true }));
      } else {
        pc.ondatachannel = (ev) => attachDataChannel(ev.channel);
      }

      pc.ontrack = (ev) => {
        const [streamRemote] = ev.streams;
        if (streamRemote) {
          clearTimers();
          setError(null);
          setRemoteStream(streamRemote);
          setPhase('connected');
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          signal.send({ type: 'ice-candidate', candidate: ev.candidate.toJSON() });
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          clearTimers();
          setError(null);
          setPhase('connected');
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          clearTimers();
          setError(null);
          setPhase('connected');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          setError('Partner disconnected.');
          setPhase('waiting');
          stopPeerConnection();
        }
      };

      if (initiator) {
        pc.createOffer()
          .then(async (offer) => {
            await pc.setLocalDescription(offer);
            signal.send({ type: 'offer', sdp: offer });
          })
          .catch(() => {});
      }

      return pc;
    },
    [clearTimers, stopPeerConnection, handleDataChannelMessage]
  );

  const joinRoom = useCallback(
    async (rawCode: string, isHost = false) => {
      const code = normalizeRoomCode(rawCode);
      if (code.length !== 4) {
        setError('Enter a 4-character room code.');
        return;
      }
      if (!isDuoConfigured) {
        setError('Supabase environment variables are not configured.');
        setPhase('error');
        return;
      }

      const myGen = ++joinGenRef.current;

      clearTimers();
      stopPeerConnection();
      stopLocalMedia();
      if (signalRef.current) {
        const prev = signalRef.current;
        signalRef.current = null;
        await prev.leave();
      }
      if (myGen !== joinGenRef.current) return;

      lastRoomRef.current = { code, isHost };
      isHostRef.current = isHost;
      setError(null);
      setPhase('connecting');
      setRoomCode(code);
      resetCaptureProgress();

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
      } catch (err) {
        if (myGen !== joinGenRef.current) return;
        const name = (err as DOMException)?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('CAMERA ACCESS DENIED');
          setPhase('error');
          return;
        }
        if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') {
          const synthetic = createSyntheticTestStream();
          stream = synthetic.stream;
          syntheticCleanupRef.current = synthetic.stop;
        } else {
          setError((err as Error)?.message || 'Camera unavailable.');
          setPhase('error');
          return;
        }
      }

      if (myGen !== joinGenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      setLocalStream(stream);

      const video = document.createElement('video');
      video.playsInline = true;
      video.setAttribute('playsinline', 'true');
      video.muted = true;
      video.autoplay = true;
      video.srcObject = stream;
      localVideoRef.current = video;
      video.play().catch(() => {});

      const startConnectTimeout = () => {
        if (connectTimeoutRef.current !== null) {
          window.clearTimeout(connectTimeoutRef.current);
        }
        connectTimeoutRef.current = window.setTimeout(() => {
          const pc = pcRef.current;
          const isUp =
            pc &&
            (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed');
          if (!isUp) {
            if (readyRetryTimerRef.current !== null) {
              window.clearInterval(readyRetryTimerRef.current);
              readyRetryTimerRef.current = null;
            }
            setError('TIMED OUT · CHECK CAMERA OR RETRY');
            setPhase('error');
          }
        }, 12000);
      };

      const startPeerReadyLoop = (sig: DuoSignalingHandle) => {
        sig.send({ type: 'peer-ready', peerId: sig.peerId });
        if (readyRetryTimerRef.current !== null) {
          window.clearInterval(readyRetryTimerRef.current);
        }
        readyRetryTimerRef.current = window.setInterval(() => {
          const pc = pcRef.current;
          if (
            pc &&
            (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed')
          ) {
            if (readyRetryTimerRef.current !== null) {
              window.clearInterval(readyRetryTimerRef.current);
              readyRetryTimerRef.current = null;
            }
            return;
          }
          sig.send({ type: 'peer-ready', peerId: sig.peerId });
        }, 1500);
      };

      const signal = await joinDuoChannel(code, {
        onStatusChange: (s) => {
          if (s === 'error') {
            clearTimers();
            setError('Realtime signaling error.');
            setPhase('error');
          } else if (s === 'subscribed') {
            setPhase(isHost ? 'waiting' : 'connecting');
            if (!isHost) {
              startConnectTimeout();
            }
          }
        },
        onPeersChange: (peerIds, selfId, isFull) => {
          if (isFull) {
            clearTimers();
            setPhase('room-full');
            return;
          }
          if (peerIds.length === 2 && !pcRef.current && signalRef.current) {
            const shouldInitiate = isHostRef.current || peerIds[0] === selfId;
            setPhase('connecting');
            startConnectTimeout();
            if (shouldInitiate) {
              setupPeerConnection(stream, signalRef.current, true);
            }
          }
        },
        onPartnerLeft: () => {
          clearTimers();
          stopPeerConnection();
          setPhase('waiting');
        },
        onSignal: async (event: DuoSignalEvent) => {
          const sig = signalRef.current;
          if (!sig) return;

          if (event.type === 'peer-ready') {
            const pc = pcRef.current;
            const iceUp =
              pc &&
              (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed');
            if (iceUp) return;
            if (isHostRef.current && (!pc || pc.signalingState === 'stable')) {
              setPhase('connecting');
              startConnectTimeout();
              setupPeerConnection(stream, sig, true);
            }
          } else if (event.type === 'offer') {
            setPhase('connecting');
            startConnectTimeout();
            const pc = setupPeerConnection(stream, sig, false);
            await pc.setRemoteDescription(new RTCSessionDescription(event.sdp));
            for (const c of pendingIceRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
            pendingIceRef.current = [];
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sig.send({ type: 'answer', sdp: answer });
          } else if (event.type === 'answer') {
            const pc = pcRef.current;
            if (!pc || pc.signalingState !== 'have-local-offer') return;
            await pc.setRemoteDescription(new RTCSessionDescription(event.sdp));
            for (const c of pendingIceRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
            pendingIceRef.current = [];
          } else if (event.type === 'ice-candidate') {
            const pc = pcRef.current;
            if (!pc || !pc.remoteDescription) {
              pendingIceRef.current.push(event.candidate);
              return;
            }
            await pc.addIceCandidate(new RTCIceCandidate(event.candidate)).catch(() => {});
          } else if (event.type === 'mode-sync') {
            setShootModeState(event.mode);
            resetCaptureProgress();
          } else if (event.type === 'duo-config') {
            if (event.mode !== undefined) {
              setShootModeState(event.mode);
              resetCaptureProgress(event.shotCount);
            }
            if (event.shotCount !== undefined) {
              setShotCountState(event.shotCount);
              resetCaptureProgress(event.shotCount);
            }
            if (event.timerSeconds !== undefined) {
              setTimerSeconds(event.timerSeconds);
            }
          } else if (event.type === 'surprise-progress') {
            const next = {
              count: event.count,
              total: event.total,
              ready: event.ready,
            };
            partnerProgressRef.current = next;
            setPartnerProgress(next);
            trySurpriseReveal();
          } else if (event.type === 'countdown-start') {
            // Only LIVE mode executes remote-triggered synchronized countdowns
            if (shootModeRef.current === 'live') {
              executeCountdownCapture(event.payload, false);
            }
          } else if (event.type === 'retake-row') {
            if (shootModeRef.current === 'live') {
              setRows((prev) => {
                const next = prev.map((r) => ({ ...r }));
                if (event.row >= 0 && event.row < 4) {
                  next[event.row] = { local: null, remote: null };
                }
                return next;
              });
            }
          } else if (event.type === 'duo-discard' || event.type === 'duo-retake') {
            soundEngine.playTick();
            resetCaptureProgress();
          }
        },
      });

      if (!signal) {
        clearTimers();
        stopLocalMedia();
        setError('Could not join signaling channel.');
        setPhase('error');
        return;
      }
      if (myGen !== joinGenRef.current) {
        await signal.leave();
        return;
      }

      signalRef.current = signal;
      if (!isHost) {
        startPeerReadyLoop(signal);
      }
    },
    [
      clearTimers,
      setupPeerConnection,
      stopPeerConnection,
      stopLocalMedia,
      resetCaptureProgress,
      executeCountdownCapture,
      trySurpriseReveal,
    ]
  );

  const retryConnection = useCallback(async () => {
    const last = lastRoomRef.current;
    if (!last) {
      setPhase('lobby');
      setError(null);
      return;
    }
    await joinRoom(last.code, last.isHost);
  }, [joinRoom]);

  const setShootMode = useCallback(
    (mode: DuoShootMode) => {
      soundEngine.playTick();
      setShootModeState(mode);
      resetCaptureProgress();
      signalRef.current?.send({ type: 'duo-config', mode });
    },
    [resetCaptureProgress]
  );

  const setShotCount = useCallback(
    (count: DuoShotCount) => {
      soundEngine.playTick();
      setShotCountState(count);
      resetCaptureProgress(count);
      signalRef.current?.send({ type: 'duo-config', shotCount: count });
    },
    [resetCaptureProgress]
  );

  const cycleTimer = useCallback(() => {
    soundEngine.playTick();
    setTimerSeconds((prev) => {
      const next: DuoTimerSeconds = prev === 0 ? 3 : prev === 3 ? 5 : 0;
      // In LIVE mode, share timer duration across both peers
      if (shootModeRef.current === 'live') {
        signalRef.current?.send({ type: 'duo-config', timerSeconds: next });
      }
      return next;
    });
  }, []);

  const setStickers = useCallback(
    (next: PlacedSticker[] | ((prev: PlacedSticker[]) => PlacedSticker[])) => {
      setStickersState((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        const dc = dcRef.current;
        if (dc && dc.readyState === 'open') {
          try {
            dc.send(JSON.stringify({ type: 'stickers-sync', stickers: resolved }));
          } catch {
            // Gracefully fall back to local-only editing
          }
        }
        return resolved;
      });
    },
    []
  );

  const setPhotoFrameId = useCallback((frameId: string) => {
    setPhotoFrameIdState(frameId);
    const dc = dcRef.current;
    if (dc && dc.readyState === 'open') {
      try {
        dc.send(JSON.stringify({ type: 'frame-sync', frameId }));
      } catch {
        // Gracefully fall back to local-only frame selection
      }
    }
  }, []);

  const setCaption = useCallback((next: string) => {
    const sanitized = next.slice(0, 28);
    setCaptionState(sanitized);
    if (captionSyncTimerRef.current) {
      window.clearTimeout(captionSyncTimerRef.current);
    }
    captionSyncTimerRef.current = window.setTimeout(() => {
      captionSyncTimerRef.current = null;
      const dc = dcRef.current;
      if (dc && dc.readyState === 'open') {
        try {
          dc.send(JSON.stringify({ type: 'caption-sync', caption: sanitized }));
        } catch {
          // Gracefully fall back to local-only caption editing
        }
      }
    }, 80);
  }, []);

  const discardSession = useCallback(() => {
    soundEngine.playTick();
    const total = shotCountRef.current;
    const wasComplete = rowsRef.current
      .slice(0, total)
      .every((r) => Boolean(r.local) && Boolean(r.remote));
    const shouldSyncPartner = shootModeRef.current === 'live' || wasComplete;
    resetCaptureProgress();
    if (shouldSyncPartner) {
      const dc = dcRef.current;
      if (dc && dc.readyState === 'open') {
        try {
          dc.send(JSON.stringify({ type: 'duo-retake' }));
        } catch {
          // ignore
        }
      }
      signalRef.current?.send({ type: 'duo-retake' });
    }
  }, [resetCaptureProgress]);

  const triggerShutter = useCallback(() => {
    if (phase !== 'connected' || isBusy) return;
    const total = shotCountRef.current;
    const currentRows = rowsRef.current;
    const isSurprise = shootModeRef.current === 'surprise';

    if (isSurprise) {
      // Independent self-paced capture in SURPRISE mode
      if (localReadyRef.current) return;
      const nextEmpty = currentRows.slice(0, total).findIndex((r) => !r.local);
      if (nextEmpty === -1) return;
      const payload: CountdownPayload = {
        startAt: Date.now(),
        duration: timerSeconds,
        targetRow: timerSeconds === 0 ? nextEmpty : 'all',
      };
      executeCountdownCapture(payload, true);
      return;
    }

    // LIVE mode: synchronized shared countdown + capture across both peers
    let targetRow: number | 'all' = total === 1 ? 0 : 'all';
    if (total === 4 && timerSeconds === 0) {
      const nextEmpty = currentRows.findIndex((r) => !r.local);
      if (nextEmpty === -1) {
        setRows(createEmptyRows());
        targetRow = 0;
      } else {
        targetRow = nextEmpty;
      }
    }

    const payload: CountdownPayload = {
      startAt: Date.now() + 450,
      duration: timerSeconds,
      targetRow,
    };
    signalRef.current?.send({ type: 'countdown-start', payload });
    executeCountdownCapture(payload, false);
  }, [phase, isBusy, timerSeconds, executeCountdownCapture]);

  const triggerRetakeRow = useCallback(
    (row: number) => {
      if (phase !== 'connected' || isBusy) return;
      soundEngine.playTick();

      if (shootModeRef.current === 'surprise') {
        // Private single-row retake before locking in
        localMaskRef.current[row] = false;
        setLocalSurpriseReady(false);
        localReadyRef.current = false;
        setSurpriseRevealed(false);
        pendingLocalBlobsRef.current[row] = null;
        setRows((prev) => {
          const next = prev.map((r) => ({ ...r }));
          next[row].local = null;
          return next;
        });
        executeCountdownCapture(
          { startAt: Date.now(), duration: timerSeconds, targetRow: row },
          true
        );
        return;
      }

      // LIVE mode synced row retake
      signalRef.current?.send({ type: 'retake-row', row });
      setRows((prev) => {
        const next = prev.map((r) => ({ ...r }));
        next[row] = { local: null, remote: null };
        return next;
      });
      const payload: CountdownPayload = {
        startAt: Date.now() + 450,
        duration: timerSeconds,
        targetRow: row,
      };
      signalRef.current?.send({ type: 'countdown-start', payload });
      executeCountdownCapture(payload, false);
    },
    [phase, isBusy, timerSeconds, executeCountdownCapture]
  );

  const capturedCount = rows.slice(0, shotCount).filter((r) => r.local !== null).length;
  const isComplete =
    shootMode === 'surprise'
      ? surpriseRevealed && capturedCount === shotCount
      : capturedCount === shotCount;

  return {
    isConfigured: isDuoConfigured,
    phase,
    roomCode,
    error,
    localStream,
    remoteStream,
    shootMode,
    setShootMode,
    shotCount,
    setShotCount,
    timerSeconds,
    cycleTimer,
    countdown,
    activeRow,
    showFlash,
    rows,
    capturedCount,
    isComplete,
    isRevealed: shootMode === 'surprise' ? surpriseRevealed : isComplete,
    isBusy,
    localSurpriseReady,
    partnerProgress,
    stickers,
    setStickers,
    photoFrameId,
    setPhotoFrameId,
    caption,
    setCaption,
    joinRoom,
    retryConnection,
    leaveRoom,
    discardSession,
    triggerShutter,
    triggerRetakeRow,
  };
}
