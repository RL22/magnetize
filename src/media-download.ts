// Downloads captured site images (and inline SVG data URLs) into brand-kit/<slug>/assets/defaults/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isBlockedUrl, type FetchFn, type SiteImage } from './site-crawler';

const MAX_BYTES = 3 * 1024 * 1024;
const VALID_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'svg', 'avif']);

export type DownloadedMediaResult = {
  saved: Array<{ role: SiteImage['role']; file: string; url: string; alt: string }>;
  skipped: number;
};

function extFor(img: SiteImage, contentType: string | null): string {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('svg')) return 'svg';
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  if (ct.includes('avif')) return 'avif';
  const fmt = (img.format || '').toLowerCase().replace(/^\./, '');
  return VALID_EXT.has(fmt) ? (fmt === 'jpeg' ? 'jpg' : fmt) : 'png';
}

export async function downloadCapturedMedia(
  kitDir: string,
  images: SiteImage[],
  fetchFn: FetchFn = globalThis.fetch,
  timeoutMs = 6_000,
): Promise<DownloadedMediaResult> {
  const assetsDir = join(kitDir, 'assets');
  const defaultsDir = join(assetsDir, 'defaults');
  mkdirSync(defaultsDir, { recursive: true });

  const counts = { 'brand-asset': 0, product: 0, lifestyle: 0, decoration: 0, 'default-image': 0 };
  const limits: Record<SiteImage['role'], number> = {
    'brand-asset': 1,
    product: 7,
    lifestyle: 7,
    decoration: 4,
    'default-image': 2,
  };
  const MAX_TOTAL_SAVED = 20;

  const saved: DownloadedMediaResult['saved'] = [];
  let skipped = 0;

  for (const img of images) {
    if (saved.length >= MAX_TOTAL_SAVED) break;
    if (!img || typeof img.url !== 'string') { skipped++; continue; }
    const role: SiteImage['role'] = img.role in limits ? img.role : 'lifestyle';
    if (counts[role] >= limits[role]) continue;

    let bytes: Uint8Array | null = null;
    let ext = extFor(img, null);

    if (img.url.startsWith('data:image/svg+xml;base64,')) {
      const b64 = img.url.slice('data:image/svg+xml;base64,'.length);
      bytes = new Uint8Array(Buffer.from(b64, 'base64'));
      ext = 'svg';
    } else if (!isBlockedUrl(img.url)) {
      try {
        const res = await fetchFn(img.url, {
          signal: AbortSignal.timeout(timeoutMs),
          headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36' },
        });
        if (!res.ok) { skipped++; continue; }
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) { skipped++; continue; }
        const buf = new Uint8Array(await res.arrayBuffer());
        if (!buf.byteLength || buf.byteLength > MAX_BYTES) { skipped++; continue; }
        // Guard against HTML error pages served with 200 or octet-stream
        const head = Buffer.from(buf.subarray(0, 64)).toString('utf8').trim().toLowerCase();
        if (head.startsWith('<!doctype html') || head.startsWith('<html')) { skipped++; continue; }
        bytes = buf;
        ext = extFor(img, ct);
      } catch {
        skipped++;
        continue;
      }
    } else {
      skipped++;
      continue;
    }

    if (!bytes) { skipped++; continue; }
    counts[role]++;

    let relPath: string;
    if (role === 'brand-asset') {
      relPath = `assets/logo.${ext}`;
    } else if (role === 'product') {
      relPath = `assets/defaults/product-${counts[role]}.${ext}`;
    } else if (role === 'decoration') {
      relPath = `assets/defaults/graphic-${counts[role]}.${ext}`;
    } else {
      relPath = `assets/defaults/lifestyle-${counts[role]}.${ext}`;
    }

    writeFileSync(join(kitDir, relPath), bytes);
    saved.push({ role, file: relPath, url: img.url, alt: img.alt || role });
  }

  writeFileSync(join(assetsDir, 'captured-media.json'), JSON.stringify({ images: saved }, null, 2) + '\n');
  return { saved, skipped };
}
