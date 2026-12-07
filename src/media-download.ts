// Downloads captured site images (up to 50, parallel concurrency 8) into brand-kit/<slug>/assets/defaults/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isBlockedUrl, type FetchFn, type SiteImage, type SiteImageRole } from './site-crawler';

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_SAVED = 50;
const DOWNLOAD_CONCURRENCY = 8;
const VALID_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'svg', 'avif']);

export type DownloadedMediaResult = {
  saved: Array<{ role: SiteImageRole; file: string; url: string; alt: string }>;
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

function prefixForRole(role: SiteImageRole): string {
  switch (role) {
    case 'product': return 'product';
    case 'decoration': return 'graphic';
    case 'icon': return 'icon';
    case 'client.logo': return 'client-logo';
    case 'client.avatar': return 'client-avatar';
    case 'employee.avatar': return 'employee-avatar';
    case 'og:image': return 'og-image';
    case 'thumbnail': return 'thumbnail';
    default: return 'lifestyle';
  }
}

export async function downloadCapturedMedia(
  kitDir: string,
  images: SiteImage[],
  fetchFn: FetchFn = globalThis.fetch,
  timeoutMs = 4_000,
): Promise<DownloadedMediaResult> {
  const assetsDir = join(kitDir, 'assets');
  const defaultsDir = join(assetsDir, 'defaults');
  mkdirSync(defaultsDir, { recursive: true });

  const limits: Record<SiteImageRole, number> = {
    'company.logo': 2,
    'brand-asset': 2,
    icon: 8,
    product: 10,
    'client.logo': 6,
    'client.avatar': 4,
    'employee.avatar': 4,
    'og:image': 5,
    thumbnail: 4,
    lifestyle: 6,
    decoration: 6,
    'default-image': 4,
  };

  // Pre-select up to MAX_TOTAL_SAVED candidates honoring per-role limits
  const plannedCounts: Record<string, number> = {};
  const candidates: Array<{ img: SiteImage; role: SiteImageRole }> = [];
  let skipped = 0;

  for (const img of images) {
    if (candidates.length >= MAX_TOTAL_SAVED) break;
    if (!img || typeof img.url !== 'string') { skipped++; continue; }
    const role: SiteImageRole = img.role in limits ? img.role : 'lifestyle';
    const cur = plannedCounts[role] ?? 0;
    if (cur >= limits[role]) continue;
    plannedCounts[role] = cur + 1;
    candidates.push({ img, role });
  }

  type FetchedItem = { role: SiteImageRole; bytes: Uint8Array; ext: string; url: string; alt: string } | null;
  const fetched: FetchedItem[] = new Array(candidates.length).fill(null);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, candidates.length) }, async () => {
    while (cursor < candidates.length) {
      const idx = cursor++;
      const { img, role } = candidates[idx];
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
            headers: {
              'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            },
          });
          if (!res.ok) continue;
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) continue;
          const buf = new Uint8Array(await res.arrayBuffer());
          if (!buf.byteLength || buf.byteLength > MAX_BYTES) continue;
          const head = Buffer.from(buf.subarray(0, 64)).toString('utf8').trim().toLowerCase();
          if (head.startsWith('<!doctype html') || head.startsWith('<html')) continue;
          bytes = buf;
          ext = extFor(img, ct);
        } catch {
          continue;
        }
      }

      if (bytes) {
        fetched[idx] = { role, bytes, ext, url: img.url, alt: img.alt || role };
      }
    }
  });

  await Promise.all(workers);

  const savedCounts: Record<string, number> = {};
  const saved: DownloadedMediaResult['saved'] = [];

  for (const item of fetched) {
    if (!item) { skipped++; continue; }
    const count = (savedCounts[item.role] ?? 0) + 1;
    savedCounts[item.role] = count;

    const relPath =
      (item.role === 'company.logo' || item.role === 'brand-asset') && count === 1
        ? `assets/logo.${item.ext}`
        : `assets/defaults/${prefixForRole(item.role)}-${count}.${item.ext}`;

    writeFileSync(join(kitDir, relPath), item.bytes);
    saved.push({ role: item.role, file: relPath, url: item.url, alt: item.alt });
  }

  writeFileSync(join(assetsDir, 'captured-media.json'), JSON.stringify({ images: saved }, null, 2) + '\n');
  return { saved, skipped };
}
