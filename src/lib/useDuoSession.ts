import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isDuoConfigured,
  joinDuoChannel,
  normalizeRoomCode,
  type CountdownPayload,
  type DuoShootMode,
  type DuoSignalEvent,
  type DuoSignalingHandle,
  type DuoTimerSeconds,
} from './duoSignaling';
import { soundEngine } from '../audio/soundEngine';

export interface DuoCapturedFrame {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export interface DuoRow {
  local: DuoCapturedFrame | null;
  remote: DuoCapturedFrame | null;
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

const CHUNK_SIZE = 16 * 1024; // 16KB safe SCTP payload chunk size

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

    // Subtle moving darkroom scanline
    const scanY = (frame * 2.4) % h;
    const grad = ctx.createLinearGradient(0, scanY - 40, 0, scanY + 40);
    grad.addColorStop(0, 'rgba(255, 77, 0, 0)');
    grad.addColorStop(0.5, 'rgba(255, 77, 0, 0.14)');
    grad.addColorStop(1, 'rgba(255, 77, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, scanY - 40, w, 80);

    // Corner reticles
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

    // Pulsing Signal Orange LED + status text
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
  timerSeconds: DuoTimerSeconds;
  cycleTimer: () => void;
  countdown: number | null;
  activeRow: number | null;
  showFlash: boolean;
  rows: DuoRow[];
  capturedCount: number;
  isComplete: boolean;
  isBusy: boolean;
  joinRoom: (code: string, isHost?: boolean) => Promise<void>;
  retryConnection: () => Promise<void>;
  leaveRoom: () => Promise<void>;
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
  const [timerSeconds, setTimerSeconds] = useState<DuoTimerSeconds>(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [activeRow, setActiveRow] = useState<number | null>(null);
  const [showFlash, setShowFlash] = useState(false);
  const [rows, setRows] = useState<DuoRow[]>(() => createEmptyRows());
  const [isBusy, setIsBusy] = useState(false);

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
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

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
    activeRunRef.current = false;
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
    setCountdown(null);
    setActiveRow(null);
    setIsBusy(false);
    setRows(createEmptyRows());
    setPhase('lobby');
  }, [clearTimers, stopPeerConnection, stopLocalMedia]);

  // Clean up everything when leaving DUO mode or unmounting
  useEffect(() => {
    if (!active) {
      leaveRoom();
    }
    return () => {
      leaveRoom();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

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
      // Small header: 4-byte uint32 chunk index + payload bytes
      const packet = new Uint8Array(4 + chunk.byteLength);
      new DataView(packet.buffer).setUint32(0, i);
      packet.set(chunk, 4);
      // Wait briefly if buffer is full
      while (dc.bufferedAmount > 512 * 1024 && dc.readyState === 'open') {
        await sleep(12);
      }
      if (dc.readyState !== 'open') break;
      dc.send(packet.buffer);
    }
  }, []);

  const handleDataChannelMessage = useCallback(async (ev: MessageEvent) => {
    if (typeof ev.data === 'string') {
      try {
        const meta = JSON.parse(ev.data) as ChunkMeta;
        if (meta.kind === 'frame-meta') {
          lastMetaIdRef.current = meta.id;
          assembliesRef.current.set(meta.id, {
            row: meta.row,
            totalChunks: meta.totalChunks,
            mimeType: meta.mimeType,
            received: 0,
            chunks: new Array(meta.totalChunks).fill(null),
          });
        }
      } catch {
        // ignore malformed metadata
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
        setRows((prev) => {
          const next = prev.map((r) => ({ ...r }));
          if (assembly.row >= 0 && assembly.row < 4) {
            next[assembly.row].remote = frame;
          }
          return next;
        });
      } catch {
        // ignore decode error
      }
    }
  }, []);

  const captureLocalFrame = useCallback(async (row: number) => {
    const video = localVideoRef.current;
    if (!video || video.readyState < 2) return;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 960;
    const canvas = document.createElement('canvas');
    canvas.width = vw;
    canvas.height = vh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Mirror local camera horizontally for natural selfie framing
    ctx.translate(vw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, vw, vh);

    const localCaptured: DuoCapturedFrame = { canvas, width: vw, height: vh };
    setRows((prev) => {
      const next = prev.map((r) => ({ ...r }));
      if (row >= 0 && row < 4) {
        next[row].local = localCaptured;
      }
      return next;
    });

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
    );
    if (blob) {
      await sendFrameOverDataChannel(row, blob);
    }
  }, [sendFrameOverDataChannel]);

  const executeCountdownCapture = useCallback(
    async (payload: CountdownPayload) => {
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
        await captureLocalFrame(rowIdx);
      };

      try {
        await waitUntil(payload.startAt);
        if (payload.targetRow === 'all') {
          for (let r = 0; r < 4; r++) {
            if (!activeRunRef.current) break;
            setActiveRow(r);
            await runRowCountdown(r === 0 ? payload.duration : Math.min(payload.duration, 3) as DuoTimerSeconds);
            await flashAndSnap(r);
            if (r < 3 && payload.duration > 0) {
              await sleep(1600);
            }
          }
        } else {
          setActiveRow(payload.targetRow);
          await runRowCountdown(payload.duration);
          await flashAndSnap(payload.targetRow);
        }
      } finally {
        setCountdown(null);
        setActiveRow(null);
        setIsBusy(false);
        activeRunRef.current = false;
      }
    },
    [captureLocalFrame]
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

      clearTimers();
      stopPeerConnection();
      stopLocalMedia();
      if (signalRef.current) {
        const prev = signalRef.current;
        signalRef.current = null;
        await prev.leave();
      }

      lastRoomRef.current = { code, isHost };
      isHostRef.current = isHost;
      setError(null);
      setPhase('connecting');
      setRoomCode(code);
      setRows(createEmptyRows());

      // Acquire video-only local media with graceful locked-camera fallback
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
        // Emit immediately and repeat every 1500ms until ICE connects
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
            // Host role takes priority; if both joined via URL, earliest peer initiates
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
            // Host responds to peer-ready by creating & sending WebRTC offer when stable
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
            if (!pc) return;
            if (pc.signalingState !== 'have-local-offer') return;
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
          } else if (event.type === 'countdown-start') {
            executeCountdownCapture(event.payload);
          } else if (event.type === 'retake-row') {
            setRows((prev) => {
              const next = prev.map((r) => ({ ...r }));
              if (event.row >= 0 && event.row < 4) {
                next[event.row] = { local: null, remote: null };
              }
              return next;
            });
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

      signalRef.current = signal;
      // Joining peer broadcasts peer-ready immediately & every 1500ms until ICE connects
      if (!isHost) {
        startPeerReadyLoop(signal);
      }
    },
    [clearTimers, setupPeerConnection, stopPeerConnection, stopLocalMedia, executeCountdownCapture]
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

  const setShootMode = useCallback((mode: DuoShootMode) => {
    soundEngine.playTick();
    setShootModeState(mode);
    signalRef.current?.send({ type: 'mode-sync', mode });
  }, []);

  const cycleTimer = useCallback(() => {
    soundEngine.playTick();
    setTimerSeconds((prev) => (prev === 0 ? 3 : prev === 3 ? 5 : 0));
  }, []);

  const triggerShutter = useCallback(() => {
    if (phase !== 'connected' || isBusy) return;
    const currentRows = rowsRef.current;
    let targetRow: number | 'all' = 'all';

    if (timerSeconds === 0) {
      const nextEmpty = currentRows.findIndex((r) => !r.local);
      if (nextEmpty === -1) {
        setRows(createEmptyRows());
        targetRow = 0;
      } else {
        targetRow = nextEmpty;
      }
    }

    const payload: CountdownPayload = {
      startAt: Date.now() + 400, // 400ms network sync offset
      duration: timerSeconds,
      targetRow,
    };
    signalRef.current?.send({ type: 'countdown-start', payload });
    executeCountdownCapture(payload);
  }, [phase, isBusy, timerSeconds, executeCountdownCapture]);

  const triggerRetakeRow = useCallback(
    (row: number) => {
      if (phase !== 'connected' || isBusy) return;
      soundEngine.playTick();
      signalRef.current?.send({ type: 'retake-row', row });
      setRows((prev) => {
        const next = prev.map((r) => ({ ...r }));
        next[row] = { local: null, remote: null };
        return next;
      });
      const payload: CountdownPayload = {
        startAt: Date.now() + 400,
        duration: timerSeconds,
        targetRow: row,
      };
      signalRef.current?.send({ type: 'countdown-start', payload });
      executeCountdownCapture(payload);
    },
    [phase, isBusy, timerSeconds, executeCountdownCapture]
  );

  const capturedCount = rows.filter((r) => r.local !== null).length;
  const isComplete = capturedCount === 4;

  return {
    isConfigured: isDuoConfigured,
    phase,
    roomCode,
    error,
    localStream,
    remoteStream,
    shootMode,
    setShootMode,
    timerSeconds,
    cycleTimer,
    countdown,
    activeRow,
    showFlash,
    rows,
    capturedCount,
    isComplete,
    isBusy,
    joinRoom,
    retryConnection,
    leaveRoom,
    triggerShutter,
    triggerRetakeRow,
  };
}
