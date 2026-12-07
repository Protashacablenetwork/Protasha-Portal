/**
 * Compresses an image file client-side to a crisp, web-optimized JPEG data URL.
 * Uses ObjectURL first to avoid mobile WebView memory spikes on large camera photos,
 * with FileReader fallback, and supports files whose MIME type is omitted by Android pickers.
 */
const EXPLICIT_NON_IMAGE_EXTS = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.txt', '.zip', '.rar',
  '.mp4', '.mov', '.avi', '.mkv', '.mp3', '.wav', '.apk', '.json', '.html'
];

function isExplicitlyNonImage(file: File): boolean {
  const mime = (file.type || '').toLowerCase().trim();
  if (mime && mime !== 'application/octet-stream' && !mime.startsWith('image/')) {
    return true;
  }
  const name = (file.name || '').toLowerCase().trim();
  if (name && EXPLICIT_NON_IMAGE_EXTS.some((ext) => name.endsWith(ext))) {
    return true;
  }
  return false;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

export async function compressImage(
  file: File,
  maxWidth = 800,
  maxHeight = 800,
  quality = 0.82,
  maxDataUrlLength = 450000
): Promise<string> {
  if (!file || isExplicitlyNonImage(file)) {
    throw new Error('Invalid image file');
  }

  let img: HTMLImageElement | null = null;
  let objectUrl: string | null = null;

  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      objectUrl = URL.createObjectURL(file);
      img = await loadImageElement(objectUrl);
    }
  } catch {
    img = null;
  } finally {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {}
    }
  }

  let fallbackDataUrl: string | null = null;
  if (!img) {
    fallbackDataUrl = await readAsDataUrl(file);
    img = await loadImageElement(fallbackDataUrl);
  }

  let width = img.naturalWidth || img.width || maxWidth;
  let height = img.naturalHeight || img.height || maxHeight;

  if (width > height) {
    if (width > maxWidth) {
      height = Math.max(1, Math.round((height * maxWidth) / width));
      width = maxWidth;
    }
  } else if (height > maxHeight) {
    width = Math.max(1, Math.round((width * maxHeight) / height));
    height = maxHeight;
  }

  const renderJpeg = (w: number, h: number, q: number): string | null => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img!, 0, 0, canvas.width, canvas.height);

    return canvas.toDataURL('image/jpeg', q);
  };

  let q = quality;
  let dataUrl = renderJpeg(width, height, q);
  if (!dataUrl) {
    if (fallbackDataUrl) return fallbackDataUrl;
    return await readAsDataUrl(file);
  }

  while (dataUrl.length > maxDataUrlLength && q > 0.36) {
    q = Math.max(0.35, q - 0.12);
    const next = renderJpeg(width, height, q);
    if (!next) break;
    dataUrl = next;
  }

  let resizePass = 0;
  while (dataUrl.length > maxDataUrlLength && resizePass < 4 && Math.max(width, height) > 260) {
    resizePass += 1;
    width = Math.max(200, Math.round(width * 0.78));
    height = Math.max(200, Math.round(height * 0.78));
    q = Math.min(q, 0.62);
    const next = renderJpeg(width, height, q);
    if (!next) break;
    dataUrl = next;
    while (dataUrl.length > maxDataUrlLength && q > 0.36) {
      q = Math.max(0.35, q - 0.1);
      const shrunk = renderJpeg(width, height, q);
      if (!shrunk) break;
      dataUrl = shrunk;
    }
  }

  return dataUrl;
}
