// Detects animated raster media (APNG / animated WebP) from file bytes so /media can badge motion motifs.
export type AnimationKind = 'apng' | 'webp-anim';

type MediaFormatLike = 'png' | 'jpeg' | 'webp' | 'svg' | 'avif';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const MAX_CHUNKS = 128;

function hasPngSignature(buf: Uint8Array): boolean {
  if (buf.length < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (buf[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function asciiAt(buf: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > buf.length) return '';
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(buf[offset + i] ?? 0);
  return out;
}

/**
 * An APNG carries an `acTL` chunk before the first `IDAT`; a plain PNG never has one.
 */
export function detectPngAnimation(buf: Uint8Array): boolean {
  if (!hasPngSignature(buf)) return false;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let offset = 8;
  for (let chunk = 0; chunk < MAX_CHUNKS; chunk++) {
    if (offset + 8 > buf.length) return false;
    const length = view.getUint32(offset, false);
    const type = asciiAt(buf, offset + 4, 4);
    if (type === 'acTL') return true;
    // Per the APNG spec acTL must precede IDAT; once pixels start, there is no animation.
    if (type === 'IDAT' || type === 'IEND') return false;
    const next = offset + 12 + length;
    if (next <= offset || next > buf.length) return false;
    offset = next;
  }
  return false;
}

/**
 * An animated WebP declares an `ANIM` chunk or sets the animation flag (0x02) in its VP8X header.
 */
export function detectWebpAnimation(buf: Uint8Array): boolean {
  if (buf.length < 21) return false;
  if (asciiAt(buf, 0, 4) !== 'RIFF' || asciiAt(buf, 8, 4) !== 'WEBP') return false;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  if (asciiAt(buf, 12, 4) === 'VP8X') {
    const flags = buf[20] ?? 0;
    if ((flags & 0x02) !== 0) return true;
  }

  let offset = 12;
  for (let chunk = 0; chunk < MAX_CHUNKS; chunk++) {
    if (offset + 8 > buf.length) return false;
    const type = asciiAt(buf, offset, 4);
    if (type === 'ANIM') return true;
    const size = view.getUint32(offset + 4, true);
    const next = offset + 8 + size + (size % 2);
    if (next <= offset || next > buf.length) return false;
    offset = next;
  }
  return false;
}

/**
 * Returns the animation kind for a raster buffer, or null for static images and non-raster formats.
 */
export function detectAnimation(buf: Uint8Array, format: MediaFormatLike): AnimationKind | null {
  if (format === 'png' && detectPngAnimation(buf)) return 'apng';
  if (format === 'webp' && detectWebpAnimation(buf)) return 'webp-anim';
  return null;
}
