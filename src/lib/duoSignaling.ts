import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';

export type DuoShootMode = 'live' | 'surprise';
export type DuoShotCount = 1 | 4;
export type DuoTimerSeconds = 0 | 3 | 5;

export interface CountdownPayload {
  startAt: number;
  duration: DuoTimerSeconds;
  targetRow: number | 'all';
}

export type DuoSignalEvent =
  | { type: 'peer-ready'; peerId: string }
  | { type: 'offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice-candidate'; candidate: RTCIceCandidateInit }
  | { type: 'mode-sync'; mode: DuoShootMode }
  | {
      type: 'duo-config';
      shotCount?: DuoShotCount;
      timerSeconds?: DuoTimerSeconds;
      mode?: DuoShootMode;
    }
  | { type: 'countdown-start'; payload: CountdownPayload }
  | { type: 'surprise-progress'; count: number; total: number; ready: boolean }
  | { type: 'retake-row'; row: number }
  | { type: 'duo-discard' }
  | { type: 'duo-retake' };

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isDuoConfigured = Boolean(
  SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    !SUPABASE_URL.includes('your-project.supabase.co')
);

let clientInstance: SupabaseClient | null = null;

function getSupabaseClient(): SupabaseClient | null {
  if (!isDuoConfigured || !SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  if (!clientInstance) {
    clientInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      realtime: {
        params: { eventsPerSecond: 20 },
      },
    });
  }
  return clientInstance;
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}

export interface DuoSignalingCallbacks {
  onSignal: (event: DuoSignalEvent) => void;
  onPeersChange: (peerIds: string[], selfId: string, isFull: boolean) => void;
  onPartnerLeft: () => void;
  onStatusChange: (status: 'connecting' | 'subscribed' | 'error') => void;
}

export interface DuoSignalingHandle {
  peerId: string;
  send: (event: DuoSignalEvent) => void;
  leave: () => Promise<void>;
}

export async function joinDuoChannel(
  roomCode: string,
  callbacks: DuoSignalingCallbacks
): Promise<DuoSignalingHandle | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const peerId = `p_${Math.random().toString(36).slice(2, 10)}`;
  let hadPartner = false;
  let rejectedAsFull = false;

  const channel: RealtimeChannel = supabase.channel(`booth-duo:${roomCode}`, {
    config: {
      broadcast: { self: false },
      presence: { key: peerId },
    },
  });

  channel.on('broadcast', { event: 'duo-signal' }, ({ payload }) => {
    if (payload && typeof payload === 'object' && 'type' in payload) {
      callbacks.onSignal(payload as DuoSignalEvent);
    }
  });

  const syncPresence = () => {
    const state = channel.presenceState();
    const keys = Object.keys(state).sort();

    if (keys.length > 2) {
      const allowed = keys.slice(0, 2);
      if (!allowed.includes(peerId)) {
        rejectedAsFull = true;
        callbacks.onPeersChange(allowed, peerId, true);
        return;
      }
      callbacks.onPeersChange(allowed, peerId, false);
      return;
    }

    if (rejectedAsFull) return;
    if (keys.length === 2) hadPartner = true;
    if (hadPartner && keys.length < 2) {
      hadPartner = false;
      callbacks.onPartnerLeft();
    }
    callbacks.onPeersChange(keys, peerId, false);
  };

  channel
    .on('presence', { event: 'sync' }, syncPresence)
    .on('presence', { event: 'join' }, syncPresence)
    .on('presence', { event: 'leave' }, syncPresence);

  callbacks.onStatusChange('connecting');

  await new Promise<void>((resolve) => {
    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        callbacks.onStatusChange('subscribed');
        await channel.track({ joinedAt: Date.now() });
        resolve();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        callbacks.onStatusChange('error');
        resolve();
      }
    });
  });

  return {
    peerId,
    send: (event: DuoSignalEvent) => {
      channel
        .send({
          type: 'broadcast',
          event: 'duo-signal',
          payload: event,
        })
        .catch(() => {});
    },
    leave: async () => {
      try {
        await channel.untrack();
      } catch {
        // ignore
      }
      await supabase.removeChannel(channel);
    },
  };
}
