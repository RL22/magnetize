import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { inferMediaRole, type MediaRole } from './kit';
import { detectAnimation, type AnimationKind } from './media-anim';

export type MediaFormat = 'png' | 'jpeg' | 'webp' | 'svg' | 'avif';

export type MediaDimensions = {
  width: number;
  height: number;
};

export type MediaAssetEntry = {
  key: string;
  file: string;
  role: MediaRole;
  format: MediaFormat;
  bytes: number;
  width: number;
  height: number;
  aspectRatio: number;
  qualityScore: number;
  animated: AnimationKind | null;
};

export type MediaManifest = {
  version: 1;
  kitDir: string;
  assets: MediaAssetEntry[];
};

export type MediaSelectionConstraint = {
  roles?: MediaRole[];
  minWidth?: number;
  targetAspect?: number;
  preferRaster?: boolean;
};

const EXT_TO_FORMAT: Record<string, MediaFormat> = {
  '.png': 'png',
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.webp': 'webp',
  '.svg': 'svg',
  '.avif': 'avif',
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

const JPEG_SOF_MARKERS = new Set<number>([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/**
 * Reads width and height from a PNG buffer's IHDR chunk (bytes 16..24).
 */
export function readPngDimensions(buf: Uint8Array): MediaDimensions | null {
  if (buf.length < 24) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (buf[i] !== PNG_SIGNATURE[i]) return null;
  }
  // Verify IHDR chunk tag at bytes 12..16
  if (buf[12] !== 0x49 || buf[13] !== 0x48 || buf[14] !== 0x44 || buf[15] !== 0x52) {
    return null;
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width === 0 || height === 0) return null;
  return { width, height };
}

/**
 * Reads width and height from a JPEG buffer by scanning for SOF0/SOF2 (and other SOF) markers.
 */
export function readJpegDimensions(buf: Uint8Array): MediaDimensions | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let offset = 2;

  while (offset + 1 < buf.length) {
    // Advance past any non-marker padding or fill 0xFF bytes
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buf.length) break;

    const marker = buf[offset];
    offset += 1;

    // End of image or start of entropy-coded scan
    if (marker === 0xd9 || marker === 0xda) break;
    // Standalone markers without length payload (RST0..RST7, SOI, TEM)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;

    if (offset + 2 > buf.length) break;
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > buf.length) break;

    if (JPEG_SOF_MARKERS.has(marker)) {
      if (offset + 7 > buf.length) return null;
      const height = view.getUint16(offset + 3, false);
      const width = view.getUint16(offset + 5, false);
      if (width === 0 || height === 0) return null;
      return { width, height };
    }

    offset += segmentLength;
  }

  return null;
}

/**
 * Reads width and height from a WebP buffer supporting VP8 (lossy), VP8L (lossless), and VP8X (extended).
 */
export function readWebpDimensions(buf: Uint8Array): MediaDimensions | null {
  if (buf.length < 30) return null;
  // RIFF....WEBP
  const riff = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  const webp = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
  if (riff !== 'RIFF' || webp !== 'WEBP') return null;

  const chunkType = String.fromCharCode(buf[12], buf[13], buf[14], buf[15]);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  if (chunkType === 'VP8 ') {
    // Keyframe start code at bytes 23..26: 0x9d 0x01 0x2a
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = view.getUint16(26, true) & 0x3fff;
    const height = view.getUint16(28, true) & 0x3fff;
    if (width === 0 || height === 0) return null;
    return { width, height };
  }

  if (chunkType === 'VP8L') {
    // Lossless signature byte 0x2f at offset 20
    if (buf[20] !== 0x2f) return null;
    const bits = view.getUint32(21, true);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    if (width === 0 || height === 0) return null;
    return { width, height };
  }

  if (chunkType === 'VP8X') {
    // 24-bit little-endian (width - 1) at bytes 24..27, (height - 1) at bytes 27..30
    const width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
    const height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
    if (width === 0 || height === 0) return null;
    return { width, height };
  }

  return null;
}

function parseSvgNumericAttr(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  // Percentage dimensions are relative, not intrinsic pixel sizes
  if (trimmed.endsWith('%')) return null;
  const match = /^([0-9]+(?:\.[0-9]+)?)(?:px|pt|pc|mm|cm|in|em|rem)?$/i.exec(trimmed);
  if (!match) return null;
  const value = Number.parseFloat(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Reads intrinsic width and height from an SVG document via `width`/`height` attributes or `viewBox`.
 */
export function readSvgDimensions(source: string): MediaDimensions | null {
  const svgTagMatch = /<svg\b([^>]*)>/i.exec(source);
  if (!svgTagMatch) return null;
  const attrs = svgTagMatch[1];

  const widthMatch = /\bwidth\s*=\s*["']([^"']+)["']/i.exec(attrs);
  const heightMatch = /\bheight\s*=\s*["']([^"']+)["']/i.exec(attrs);
  const viewBoxMatch = /\bviewBox\s*=\s*["']([^"']+)["']/i.exec(attrs);

  const attrWidth = parseSvgNumericAttr(widthMatch?.[1]);
  const attrHeight = parseSvgNumericAttr(heightMatch?.[1]);

  let vbWidth: number | null = null;
  let vbHeight: number | null = null;
  if (viewBoxMatch) {
    const parts = viewBoxMatch[1]
      .trim()
      .split(/[\s,]+/)
      .map((n) => Number.parseFloat(n));
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2] > 0 && parts[3] > 0) {
      vbWidth = parts[2];
      vbHeight = parts[3];
    }
  }

  if (attrWidth !== null && attrHeight !== null) {
    return { width: Math.round(attrWidth), height: Math.round(attrHeight) };
  }
  if (vbWidth !== null && vbHeight !== null) {
    if (attrWidth !== null) {
      return { width: Math.round(attrWidth), height: Math.max(1, Math.round((attrWidth * vbHeight) / vbWidth)) };
    }
    if (attrHeight !== null) {
      return { width: Math.max(1, Math.round((attrHeight * vbWidth) / vbHeight)), height: Math.round(attrHeight) };
    }
    return { width: Math.round(vbWidth), height: Math.round(vbHeight) };
  }

  return null;
}

/**
 * Dispatches to the appropriate pure dimension reader for a given format.
 */
/**
 * Width/height of one default image, read from its own header and cached per file stamp. The fit
 * rule compares this to the frame, so it must never re-read every file on every render.
 */
const aspectCache = new Map<string, number | null>();
export function defaultImageAspect(kitDir: string, file: string): number | null {
  if (!file) return null;
  const path = join(kitDir, 'assets', 'defaults', file);
  if (!existsSync(path)) return null;
  const st = statSync(path);
  // inode + size + mtime: a copy that restores the mtime still gets a new inode, and a rewrite
  // keeps the size only if the content is the same length.
  const stamp = `${path}:${st.ino}:${st.size}:${st.mtimeMs}`;
  if (aspectCache.has(stamp)) return aspectCache.get(stamp)!;
  const format = EXT_TO_FORMAT[extname(path).toLowerCase()];
  const dims = format ? probeMediaDimensions(readFileSync(path), format) : null;
  const aspect = dims && dims.height > 0 ? dims.width / dims.height : null;
  // Never cache an unreadable file: a replaced AVIF or a repaired header must be re-measured.
  if (aspect !== null) aspectCache.set(stamp, aspect);
  return aspect;
}

/**
 * Reads width and height from an AVIF file's `ispe` (image spatial extents) property. The probe
 * used to return null for AVIF, which made every AVIF photo unmeasurable and — before the fallback
 * was fixed — crop-filled blind.
 */
export function readAvifDimensions(buf: Uint8Array): MediaDimensions | null {
  const src = Buffer.from(buf);
  const marker = src.indexOf('ispe');
  if (marker < 0 || marker + 16 > src.length) return null;
  // 'ispe' + 4 bytes version/flags, then width and height.
  const width = src.readUInt32BE(marker + 8);
  const height = src.readUInt32BE(marker + 12);
  return width > 0 && height > 0 ? { width, height } : null;
}

export function probeMediaDimensions(buf: Uint8Array, format: MediaFormat): MediaDimensions | null {
  switch (format) {
    case 'png':
      return readPngDimensions(buf);
    case 'jpeg':
      return readJpegDimensions(buf);
    case 'webp':
      return readWebpDimensions(buf);
    case 'svg':
      return readSvgDimensions(Buffer.from(buf).toString('utf8'));
    case 'avif':
      return readAvifDimensions(buf);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Computes a deterministic 0..1 visual quality score.
 * Penalizes tiny icon SVGs (<1 KB or small viewBox) and low-res raster thumbnails (<400px),
 * while rewarding crisp high-resolution raster assets.
 */
export function computeQualityScore(
  format: MediaFormat,
  bytes: number,
  width: number,
  height: number,
): number {
  const maxDim = Math.max(width, height);
  const minDim = Math.min(width, height);

  if (format === 'svg') {
    // Tiny icon/glyph SVGs (e.g. 448 B) must score very low for hero/product slots
    if (bytes < 1024) {
      const byteFactor = clamp(bytes / 1024, 0.05, 1) * 0.22;
      return round4(clamp(byteFactor, 0.05, 0.22));
    }
    if (bytes < 4096) {
      const sizeBonus = maxDim >= 256 ? 0.14 : maxDim >= 128 ? 0.08 : 0.02;
      const byteFactor = 0.24 + ((bytes - 1024) / 3072) * 0.18;
      return round4(clamp(byteFactor + sizeBonus, 0.22, 0.56));
    }
    const dimBonus = maxDim >= 400 ? 0.22 : maxDim >= 200 ? 0.14 : 0.06;
    const byteFactor = 0.45 + clamp((bytes - 4096) / 32768, 0, 1) * 0.15;
    return round4(clamp(byteFactor + dimBonus, 0.45, 0.82));
  }

  // Raster formats (png, jpeg, webp, avif)
  if (width === 0 || height === 0) {
    // Fallback when format header couldn't be parsed (e.g. avif): score conservatively by bytes
    return round4(clamp(0.25 + (bytes / 200_000) * 0.45, 0.15, 0.7));
  }

  // Resolution score: >= 1200px wide/tall gets full marks; < 400px penalized steeply
  let resScore: number;
  if (maxDim >= 1200 && minDim >= 400) {
    resScore = 1.0;
  } else if (maxDim >= 800 && minDim >= 300) {
    resScore = 0.86;
  } else if (maxDim >= 400) {
    resScore = 0.55 + ((maxDim - 400) / 400) * 0.28;
  } else {
    resScore = clamp((maxDim / 400) * 0.42, 0.08, 0.42);
  }

  // Byte richness score: tiny < 4 KB rasters are likely icons/spacers
  let byteScore: number;
  if (bytes >= 50_000) {
    byteScore = 1.0;
  } else if (bytes >= 12_000) {
    byteScore = 0.78 + ((bytes - 12_000) / 38_000) * 0.22;
  } else if (bytes >= 4_000) {
    byteScore = 0.48 + ((bytes - 4_000) / 8_000) * 0.3;
  } else {
    byteScore = clamp((bytes / 4_000) * 0.35, 0.05, 0.35);
  }

  return round4(clamp(0.7 * resScore + 0.3 * byteScore, 0.05, 1.0));
}

function isRasterFormat(format: MediaFormat): boolean {
  return format !== 'svg';
}

/**
 * Scans `<kitDir>/assets/defaults/*` and builds a typed, collision-free MediaManifest.
 */
export function buildMediaManifest(kitDir: string): MediaManifest {
  const defaultsDir = join(kitDir, 'assets', 'defaults');
  if (!existsSync(defaultsDir)) {
    return { version: 1, kitDir, assets: [] };
  }

  const fileNames = readdirSync(defaultsDir)
    .filter((name) => !name.startsWith('.'))
    .sort();

  const parsedFiles: Array<{ name: string; stem: string; format: MediaFormat }> = [];
  const stemCounts = new Map<string, number>();

  for (const name of fileNames) {
    const ext = extname(name).toLowerCase();
    const format = EXT_TO_FORMAT[ext];
    if (!format) continue;
    const stem = name.slice(0, name.length - ext.length);
    parsedFiles.push({ name, stem, format });
    stemCounts.set(stem, (stemCounts.get(stem) ?? 0) + 1);
  }

  const assets: MediaAssetEntry[] = [];
  for (const item of parsedFiles) {
    const absPath = join(defaultsDir, item.name);
    const st = statSync(absPath);
    if (!st.isFile()) continue;

    const bytes = st.size;
    const buf = readFileSync(absPath);
    const dims = probeMediaDimensions(buf, item.format);
    const width = dims?.width ?? 0;
    const height = dims?.height ?? 0;
    const aspectRatio = width > 0 && height > 0 ? round4(width / height) : 0;
    const qualityScore = computeQualityScore(item.format, bytes, width, height);
    const animated = detectAnimation(buf, item.format);

    // Avoid stem collisions (e.g. lifestyle-2.svg + lifestyle-2.webp)
    const hasCollision = (stemCounts.get(item.stem) ?? 0) > 1;
    const key = hasCollision ? `${item.stem}.${item.format}` : item.stem;

    assets.push({
      key,
      file: `assets/defaults/${item.name}`,
      role: inferMediaRole(item.stem),
      format: item.format,
      bytes,
      width,
      height,
      aspectRatio,
      qualityScore,
      animated,
    });
  }

  return {
    version: 1,
    kitDir,
    assets,
  };
}

/**
 * Builds and writes `<kitDir>/assets/media-manifest.json`.
 */
export function writeMediaManifest(kitDir: string): MediaManifest {
  const manifest = buildMediaManifest(kitDir);
  const assetsDir = join(kitDir, 'assets');
  if (!existsSync(assetsDir)) {
    mkdirSync(assetsDir, { recursive: true });
  }
  writeFileSync(join(assetsDir, 'media-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}

function scoreCandidate(asset: MediaAssetEntry, constraint: MediaSelectionConstraint): number {
  // 1. Role preference score (0..1): earlier role in constraint.roles scores slightly higher
  let roleScore = 1.0;
  if (constraint.roles && constraint.roles.length > 0) {
    const idx = constraint.roles.indexOf(asset.role);
    roleScore = idx === 0 ? 1.0 : Math.max(0.75, 1.0 - idx * 0.08);
  }

  // 2. Raster preference score (0..1)
  const raster = isRasterFormat(asset.format);
  let rasterScore: number;
  if (constraint.preferRaster === true) {
    rasterScore = raster ? 1.0 : 0.1;
  } else if (constraint.preferRaster === false) {
    rasterScore = raster ? 0.35 : 1.0;
  } else {
    // Neutral default: slight preference for raster for visual richness unless SVG is high quality
    rasterScore = raster ? 0.8 : 0.5;
  }

  // 3. Minimum width score (0..1)
  let widthScore = 1.0;
  if (typeof constraint.minWidth === 'number' && constraint.minWidth > 0) {
    if (asset.width >= constraint.minWidth) {
      widthScore = 1.0;
    } else if (asset.width > 0) {
      widthScore = clamp((asset.width / constraint.minWidth) * 0.25, 0.02, 0.25);
    } else {
      widthScore = 0.0;
    }
  }

  // 4. Aspect ratio closeness score (0..1)
  let aspectScore = 0.7;
  if (typeof constraint.targetAspect === 'number' && constraint.targetAspect > 0) {
    if (asset.aspectRatio > 0) {
      const ratioDiff = Math.max(
        asset.aspectRatio / constraint.targetAspect,
        constraint.targetAspect / asset.aspectRatio,
      );
      aspectScore = clamp(1 / ratioDiff, 0.05, 1.0);
    } else {
      aspectScore = 0.2;
    }
  }

  // 5. Weighted composite score
  return (
    0.15 * roleScore +
    0.25 * rasterScore +
    0.22 * widthScore +
    0.18 * aspectScore +
    0.20 * asset.qualityScore
  );
}

/**
 * Deterministically selects the best media asset matching the given constraint.
 */
export function selectBestMedia(
  manifest: MediaManifest,
  constraint: MediaSelectionConstraint = {},
): MediaAssetEntry | null {
  const candidates =
    constraint.roles && constraint.roles.length > 0
      ? manifest.assets.filter((asset) => constraint.roles?.includes(asset.role))
      : [...manifest.assets];

  if (candidates.length === 0) return null;

  const ranked = candidates
    .map((asset) => ({ asset, score: scoreCandidate(asset, constraint) }))
    .sort((a, b) => {
      const diff = b.score - a.score;
      if (Math.abs(diff) > 1e-9) return diff;
      if (b.asset.qualityScore !== a.asset.qualityScore) {
        return b.asset.qualityScore - a.asset.qualityScore;
      }
      if (b.asset.bytes !== a.asset.bytes) {
        return b.asset.bytes - a.asset.bytes;
      }
      return a.asset.file.localeCompare(b.asset.file);
    });

  return ranked[0]?.asset ?? null;
}
