export type ShareResult = 'shared' | 'copied' | 'saved' | 'aborted';

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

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
  if (
    typeof navigator !== 'undefined' &&
    typeof File !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    typeof navigator.share === 'function'
  ) {
    const file = new File([blob], filename, { type: mimeType });
    if (navigator.canShare({ files: [file] })) {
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

  triggerBlobDownload(blob, filename);
  return 'saved';
}
