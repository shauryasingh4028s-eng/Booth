import { canShareFile, downloadBlob } from './savePrint';

export type ShareResult = 'shared' | 'copied' | 'saved' | 'aborted' | 'failed';

/**
 * Shares a PNG/GIF blob via the native OS Share Sheet when supported,
 * falling back to clipboard image copy (PNG) or direct file download.
 */
export async function shareOrCopyBlob(
  blob: Blob,
  filename: string,
  mimeType: string,
  text = 'Shot on BOOTH'
): Promise<ShareResult> {
  if (!blob) return 'failed';

  try {
    if (typeof File !== 'undefined') {
      const file = new File([blob], filename, { type: mimeType });
      if (canShareFile(file)) {
        try {
          await navigator.share({
            files: [file],
            title: 'BOOTH',
            text,
          });
          return 'shared';
        } catch (err) {
          if ((err as DOMException)?.name === 'AbortError') {
            return 'aborted';
          }
          console.error('shareOrCopyBlob navigator.share failed:', err);
        }
      }
    }

    // Fallback for desktop browsers without file Web Share (e.g. Firefox):
    // copy PNG to clipboard if supported, otherwise download directly.
    if (
      mimeType === 'image/png' &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined'
    ) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return 'copied';
      } catch {
        // Fall through to download
      }
    }

    downloadBlob(blob, filename);
    return 'saved';
  } catch (err) {
    console.error('shareOrCopyBlob failed:', err);
    return 'failed';
  }
}
