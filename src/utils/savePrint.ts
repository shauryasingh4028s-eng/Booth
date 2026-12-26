export type SavePrintResult = 'shared' | 'downloaded' | 'aborted' | 'failed';

export function isMobileViewportOrTouch(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = window.innerWidth < 768;
  return coarse || narrow;
}

export function isIosDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function canShareFile(file: File): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
    return null;
  }

  try {
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), 'image/png');
      } catch {
        resolve(null);
      }
    });
    if (blob) return blob;
  } catch {
    // Fall through to dataURL fallback
  }

  try {
    const dataUrl = canvas.toDataURL('image/png');
    if (dataUrl && dataUrl.startsWith('data:image/png')) {
      const res = await fetch(dataUrl);
      return await res.blob();
    }
  } catch (err) {
    console.error('Canvas PNG export fallback failed:', err);
  }

  return null;
}

/**
 * Bulletproof mobile & desktop print saving:
 * - On iOS Safari / mobile browsers supporting file share, opens native Share Sheet
 *   so users can tap "Save Image" directly into Apple Photos.
 * - On Android Chrome & Desktop, triggers a clean Blob download into Downloads / Gallery.
 */
export async function savePrintToGallery(
  blob: Blob,
  filename = `booth-print-${Date.now()}.png`
): Promise<SavePrintResult> {
  if (!blob) return 'failed';

  try {
    if (isIosDevice() && typeof File !== 'undefined') {
      const file = new File([blob], filename, { type: 'image/png' });
      if (canShareFile(file)) {
        try {
          await navigator.share({
            files: [file],
            title: 'BOOTH',
          });
          return 'shared';
        } catch (err) {
          if ((err as DOMException)?.name === 'AbortError') {
            return 'aborted';
          }
          console.error('navigator.share failed, falling back to download:', err);
        }
      }
    }

    downloadBlob(blob, filename);
    return 'downloaded';
  } catch (err) {
    console.error('savePrintToGallery failed:', err);
    return 'failed';
  }
}
