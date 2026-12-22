import { sfx } from '../utils/sfx';

/**
 * Facade over BoothSfxEngine so all existing callers automatically use
 * the layered mechanical WebAudio foley.
 */
export const soundEngine = {
  setEnabled(enabled: boolean): void {
    sfx.setEnabled(enabled);
  },
  isEnabled(): boolean {
    return sfx.isEnabled();
  },
  playTick(): void {
    sfx.playDialTick();
  },
  playShutter(): void {
    sfx.playShutter();
  },
  playPrint(): void {
    sfx.playPrintEject();
  },
  playBeep(final = false): void {
    sfx.playCountdownTick(final);
  },
  playStickerDrop(): void {
    sfx.playStickerDrop();
  },
  playFrameSnap(): void {
    sfx.playFrameSnap();
  },
  playRetake(): void {
    sfx.playRetake();
  },
};
