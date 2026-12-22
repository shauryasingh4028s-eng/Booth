// Studio-grade layered mechanical WebAudio foley (0KB external assets, zero latency)

class BoothSfxEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private unlockBound = false;

  constructor() {
    this.bindGestureUnlock();
  }

  private bindGestureUnlock(): void {
    if (typeof window === 'undefined' || this.unlockBound) return;
    this.unlockBound = true;

    const unlock = () => {
      if (!this.enabled) return;
      const ctx = this.getOrCreateContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('touchstart', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      }
    };

    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('touchstart', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private getOrCreateContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    const ctx = this.getOrCreateContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /**
   * 3-Stage Mechanical SLR Shutter:
   * - 0ms: 18ms metallic latch transient (3.2kHz bandpass noise)
   * - 14ms: 45ms curtain slap body (170Hz -> 65Hz sine + 400Hz LP noise)
   * - 52ms: 14ms micro-spring mirror settle (2.2kHz soft tick)
   */
  public playShutter(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Layer 1 (0ms): Metallic latch transient
    const latchSrc = ctx.createBufferSource();
    latchSrc.buffer = this.createNoiseBuffer(ctx, 0.02);
    const latchBp = ctx.createBiquadFilter();
    latchBp.type = 'bandpass';
    latchBp.frequency.setValueAtTime(3200, now);
    latchBp.Q.setValueAtTime(1.6, now);
    const latchGain = ctx.createGain();
    latchGain.gain.setValueAtTime(0.22, now);
    latchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
    latchSrc.connect(latchBp);
    latchBp.connect(latchGain);
    latchGain.connect(ctx.destination);
    latchSrc.start(now);

    // Layer 2 (14ms): Curtain slap body
    const bodyStart = now + 0.014;
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(170, bodyStart);
    thump.frequency.exponentialRampToValueAtTime(65, bodyStart + 0.045);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.2, bodyStart);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, bodyStart + 0.048);
    thump.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thump.start(bodyStart);
    thump.stop(bodyStart + 0.052);

    const bodyNoise = ctx.createBufferSource();
    bodyNoise.buffer = this.createNoiseBuffer(ctx, 0.05);
    const bodyLp = ctx.createBiquadFilter();
    bodyLp.type = 'lowpass';
    bodyLp.frequency.setValueAtTime(400, bodyStart);
    const bodyNoiseGain = ctx.createGain();
    bodyNoiseGain.gain.setValueAtTime(0.14, bodyStart);
    bodyNoiseGain.gain.exponentialRampToValueAtTime(0.001, bodyStart + 0.045);
    bodyNoise.connect(bodyLp);
    bodyLp.connect(bodyNoiseGain);
    bodyNoiseGain.connect(ctx.destination);
    bodyNoise.start(bodyStart);

    // Layer 3 (52ms): Micro-spring mirror settle
    const settleStart = now + 0.052;
    const settle = ctx.createOscillator();
    settle.type = 'triangle';
    settle.frequency.setValueAtTime(2200, settleStart);
    settle.frequency.exponentialRampToValueAtTime(1100, settleStart + 0.014);
    const settleGain = ctx.createGain();
    settleGain.gain.setValueAtTime(0.038, settleStart);
    settleGain.gain.exponentialRampToValueAtTime(0.0005, settleStart + 0.015);
    settle.connect(settleGain);
    settleGain.connect(ctx.destination);
    settle.start(settleStart);
    settle.stop(settleStart + 0.018);
  }

  /**
   * Precision watch-bezel detent click (10ms, 2.5kHz bandpass impulse + ±4% pitch variance)
   */
  public playDialTick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const jitter = 1 + (Math.random() * 0.08 - 0.04);

    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 0.012);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2500 * jitter, now);
    bp.Q.setValueAtTime(2.4, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.01);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  /**
   * Darkroom roller / motor whir (380ms low-pass 160Hz -> 240Hz -> 140Hz)
   */
  public playPrintEject(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.linearRampToValueAtTime(240, now + 0.16);
    osc.frequency.linearRampToValueAtTime(140, now + 0.38);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.036, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.38);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);

    // Subtle paper feed texture
    const feed = ctx.createBufferSource();
    feed.buffer = this.createNoiseBuffer(ctx, 0.36);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.Q.setValueAtTime(0.9, now);
    const fGain = ctx.createGain();
    fGain.gain.setValueAtTime(0.001, now);
    fGain.gain.linearRampToValueAtTime(0.025, now + 0.06);
    fGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.36);

    feed.connect(bp);
    bp.connect(fGain);
    fGain.connect(ctx.destination);
    feed.start(now);
  }

  /**
   * Warm acoustic countdown click (580Hz pluck for 3,2,1; 880Hz harmonic chime on final beat)
   */
  public playCountdownTick(isFinal = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = isFinal ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(isFinal ? 880 : 580, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isFinal ? 0.08 : 0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + (isFinal ? 0.16 : 0.075));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (isFinal ? 0.17 : 0.085));

    if (isFinal) {
      const harmonic = ctx.createOscillator();
      harmonic.type = 'sine';
      harmonic.frequency.setValueAtTime(1320, now);
      const hGain = ctx.createGain();
      hGain.gain.setValueAtTime(0.025, now);
      hGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.14);
      harmonic.connect(hGain);
      hGain.connect(ctx.destination);
      harmonic.start(now);
      harmonic.stop(now + 0.15);
    }
  }

  /**
   * Soft tactile paper-pat (130Hz low-pass transient, 28ms) for stickers & frames
   */
  public playStickerDrop(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.028);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(130, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  public playFrameSnap(): void {
    this.playStickerDrop();
  }

  /**
   * Subtle mechanical rewind/reset double-click (1.8kHz -> 1.2kHz, 35ms apart)
   */
  public playRetake(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    [
      { freq: 1800, offset: 0 },
      { freq: 1200, offset: 0.035 },
    ].forEach(({ freq, offset }) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.55, t + 0.016);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.06, t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.018);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.02);
    });
  }
}

export const sfx = new BoothSfxEngine();
