import { detectGameCover, maxCoverBytes } from './tickgame-studio-schema';

// Covers are list thumbnails. Never recompress files inside a game package.
const maxEdge = 960;
const smallFile = 80 * 1024;

async function mayAnimate(file: File, mime: string) {
  if (mime === 'image/jpeg') return false;
  if (mime === 'image/webp') {
    // Only extended WebP has the animation flag.
    const header = new Uint8Array(await file.slice(12, 21).arrayBuffer());
    return String.fromCharCode(...header.subarray(0, 4)) === 'VP8X' && !!(header[8] & 2);
  }
  // APNG must declare acTL before its first IDAT. Walk PNG chunks, never
  // search compressed pixel data for a byte pattern.
  const data = new DataView(await file.arrayBuffer());
  for (let pos = 8; pos + 12 <= data.byteLength; pos += 12 + data.getUint32(pos)) {
    const type = data.getUint32(pos + 4);
    if (type === 0x6163544c) return true; // acTL
    if (type === 0x49444154) return false; // IDAT
  }
  return true;
}

export async function prepareGameCover(file: File): Promise<File> {
  if (file.size <= smallFile || file.size > maxCoverBytes || typeof createImageBitmap !== 'function') return file;
  let bitmap: ImageBitmap | undefined;
  try {
    const mime = detectGameCover(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
    if (!mime || await mayAnimate(file, mime)) return file;
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.86));
    if (!blob || !blob.size || blob.size >= file.size || blob.type !== 'image/webp') return file;
    return new File([blob], 'cover.webp', { type: blob.type });
  } catch {
    // Unsupported encoders/decoders retain the existing upload and validation path.
    return file;
  } finally {
    bitmap?.close();
  }
}
