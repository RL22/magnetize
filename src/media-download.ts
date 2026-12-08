// Downloads captured site images (up to 50, parallel concurrency 8) into brand-kit/<slug>/assets/defaults/.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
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

const GENERIC_ALT_PHRASES = new Set([
  'product', 'product ui', 'product image', 'product screenshot',
  'lifestyle', 'lifestyle photo', 'photo', 'image', 'img', 'picture',
  'icon', 'logo', 'company logo', 'brand logo', 'client logo', 'partner logo',
  'section background', 'background', 'bg', 'decoration', 'graphic', 'vector',
  'illustration', 'hero', 'hero image', 'banner', 'thumbnail', 'avatar',
  'default', 'default-image', 'untitled', 'placeholder', 'asset',
]);

const GENERIC_URL_BASENAMES = new Set([
  'image', 'img', 'photo', 'pic', 'picture', 'asset', 'file', 'index',
  'untitled', 'download', 'default', 'original', 'media', 'frame', 'group',
  'vector', 'layer', 'rectangle', 'ellipse', 'mask', 'shape', 'clip',
  'logo', 'icon', 'banner', 'hero', 'bg', 'background', 'thumbnail', 'thumb',
]);

const STOP_TOKENS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'our', 'of', 'in', 'on', 'at', 'to', 'a', 'an',
  'image', 'img', 'photo', 'picture', 'png', 'jpg', 'jpeg', 'webp', 'svg', 'avif',
  '2x', '3x', '1x', 'min', 'compressed', 'optimized', 'final', 'copy', 'v1', 'v2', 'v3',
]);

function isHashLike(token: string): boolean {
  if (/^\d+$/.test(token)) return true;
  if (/^\d+x\d+$/i.test(token)) return true;
  if (token.length >= 8 && /^[a-f0-9]+$/i.test(token)) return true;
  if (token.length >= 12 && /^[a-z0-9]+$/i.test(token) && /\d/.test(token) && /[a-z]/i.test(token) && !/[aeiou]{2}/i.test(token)) {
    const digits = (token.match(/\d/g) || []).length;
    if (digits >= 4) return true;
  }
  return false;
}

function slugifyTokens(raw: string, prefixTokens: Set<string>): string {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!cleaned) return '';

  const words = cleaned
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_TOKENS.has(w) && !isHashLike(w));

  // Strip redundant tokens already in the role prefix (e.g. "client", "logo" for client-logo)
  const trimmed = words.filter((w) => !prefixTokens.has(w));
  const chosen = (trimmed.length ? trimmed : words).slice(0, 4);
  if (!chosen.length) return '';

  let out = '';
  for (const w of chosen) {
    const next = out ? `${out}-${w}` : w;
    if (next.length > 32 && out) break;
    out = next.slice(0, 32).replace(/-+$/, '');
  }
  return out;
}

function slugFromUrl(url: string, prefixTokens: Set<string>): string {
  if (!url || url.startsWith('data:')) return '';
  try {
    const u = new URL(url);
    const segments = u.pathname.split('/').filter(Boolean);
    if (!segments.length) return '';
    let base = decodeURIComponent(segments[segments.length - 1]);
    base = base.replace(/\.[a-z0-9]{2,5}$/i, '');
    // Strip Webflow / CMS hex or UUID prefixes (e.g., 64a1b2c3d4e5f60718293a4b_dashboard)
    base = base.replace(/^[a-f0-9]{12,}[_-]+/i, '');
    base = base.replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[_-]*/i, '');
    // Strip trailing hash suffixes (e.g., dashboard-a1b2c3d4e5)
    base = base.replace(/[_-]+[a-f0-9]{8,}$/i, '');
    base = base.replace(/[_-]+\d{3,4}x\d{3,4}$/i, '');
    const normalized = base.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!normalized || GENERIC_URL_BASENAMES.has(normalized)) return '';
    return slugifyTokens(base, prefixTokens);
  } catch {
    return '';
  }
}

export function buildContextualMediaSlug(
  img: { url: string; alt: string },
  role: SiteImageRole,
  fallbackIndex: number,
): string {
  const prefix = prefixForRole(role);
  const prefixTokens = new Set(prefix.split('-'));

  const altNorm = (img.alt || '').trim().toLowerCase().replace(/\s+/g, ' ');
  let desc = '';
  if (altNorm && !GENERIC_ALT_PHRASES.has(altNorm)) {
    desc = slugifyTokens(img.alt, prefixTokens);
  }
  if (!desc) {
    desc = slugFromUrl(img.url, prefixTokens);
  }
  return desc ? `${prefix}-${desc}` : `${prefix}-${fallbackIndex}`;
}

const LOGO_FILE = /^logo\.(svg|png|jpe?g|webp|avif)$/i;

/** A kit that already ships a logo keeps it: a scrape must never clobber a curated wordmark. */
function hasExistingLogo(assetsDir: string): boolean {
  try {
    return readdirSync(assetsDir).some((name) => LOGO_FILE.test(name));
  } catch {
    return false;
  }
}

/** Scraped icon SVGs often point at the site's sprite map, which the isolated preview blocks. */
function usableLogoSvg(bytes: Uint8Array): boolean {
  const text = Buffer.from(bytes.subarray(0, 8_192)).toString('utf8');
  return !/\b(?:href|xlink:href)\s*=\s*["']\/(?!\/)/i.test(text) && !/<use\b/i.test(text);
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
    icon: 0,
    product: 16,
    'client.logo': 10,
    'client.avatar': 6,
    'employee.avatar': 6,
    'og:image': 8,
    thumbnail: 6,
    lifestyle: 14,
    decoration: 8,
    'default-image': 6,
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
  const usedNames = new Set<string>();
  const seenHashes = new Set<string>();
  const saved: DownloadedMediaResult['saved'] = [];
  let logoWritten = hasExistingLogo(assetsDir);

  for (const item of fetched) {
    if (!item) { skipped++; continue; }
    const contentHash = createHash('sha256').update(item.bytes).digest('hex');
    if (seenHashes.has(contentHash)) { skipped++; continue; }
    seenHashes.add(contentHash);
    const isLogo = item.role === 'company.logo' || item.role === 'brand-asset';
    if (isLogo) {
      // Keep a curated logo; never let a scrape replace it, and never save an unusable icon SVG.
      if (logoWritten) { skipped++; continue; }
      if (item.ext === 'svg' && !usableLogoSvg(item.bytes)) { skipped++; continue; }
    }
    const count = (savedCounts[item.role] ?? 0) + 1;
    savedCounts[item.role] = count;

    let relPath: string;
    if (isLogo) {
      logoWritten = true;
      relPath = `assets/logo.${item.ext}`;
    } else {
      const baseSlug = buildContextualMediaSlug({ url: item.url, alt: item.alt }, item.role, count);
      let candidate = `${baseSlug}.${item.ext}`;
      let dup = 2;
      while (usedNames.has(candidate.toLowerCase())) {
        candidate = `${baseSlug}-${dup}.${item.ext}`;
        dup++;
      }
      usedNames.add(candidate.toLowerCase());
      relPath = `assets/defaults/${candidate}`;
    }

    writeFileSync(join(kitDir, relPath), item.bytes);
    saved.push({ role: item.role, file: relPath, url: item.url, alt: item.alt });
  }

  writeFileSync(join(assetsDir, 'captured-media.json'), JSON.stringify({ images: saved }, null, 2) + '\n');
  return { saved, skipped };
}
