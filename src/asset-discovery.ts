// Role-targeted asset discovery: ranks sitemap pages likely to hold missing media roles, crawls them, downloads once.
import { loadKit } from './kit';
import { downloadCapturedMedia } from './media-download';
import { MEDIA_COUNTED_ROLES, type CountedRole, type MediaGateRole } from './media-gate';
import { crawlSite, isBlockedUrl, type CrawlSiteOptions, type FetchFn, type SiteImage } from './site-crawler';

/** Default and hard cap for how many ranked sitemap pages one discovery run may crawl (homepage not counted). */
export const DISCOVER_DEFAULT_MAX_PAGES = 4;
export const DISCOVER_HARD_MAX_PAGES = 8;

/** Sitemap fetch bounds: candidate sitemaps tried, child sitemaps followed from one index, total page URLs kept. */
export const SITEMAP_MAX_CANDIDATES = 3;
export const SITEMAP_MAX_INDEX_CHILDREN = 3;
export const SITEMAP_MAX_URLS = 500;

/** Path hints per counted role; the earlier a hint appears, the more it is worth when ranking. */
export const ROLE_PAGE_HINTS: Record<CountedRole, readonly string[]> = {
  product: ['/product', '/platform', '/features', '/solutions', '/how-it-works'],
  lifestyle: ['/stories', '/blog', '/resources', '/testimonials'],
  decoration: ['/brand', '/design', '/resources', '/press-kit'],
  'client.logo': ['/customers', '/case-studies', '/partners', '/integrations', '/press', '/newsroom'],
  'employee.avatar': ['/team', '/about', '/leadership', '/people', '/company'],
};

/** Score of the first hint in a role's list; each later hint is worth ROLE_HINT_STEP less, path depth is subtracted. */
export const ROLE_HINT_WEIGHT = 60;
export const ROLE_HINT_STEP = 4;

const DISCOVER_FETCH_TIMEOUT_MS = 8_000;
const DISCOVER_MAX_BYTES = 512 * 1024;
const FILE_URL_PATTERN =
  /\.(?:pdf|png|jpe?g|gif|svg|webp|ico|avif|css|js|mjs|json|xml|zip|gz|tar|mp4|webm|mp3|wav|woff2?|ttf|otf|eot)(?:$|\?)/i;

export type RankedAssetPage = { url: string; role: CountedRole; score: number; reason: string };

export type DiscoverOptions = {
  /** Full page URLs; skips the sitemap fetch entirely when given. */
  sitemapUrls?: string[];
  /** Ranked sitemap pages crawled after the homepage; default 4, hard cap 8. */
  maxPages?: number;
  fetchFn?: FetchFn;
  /** Defaults to crawlSite(url, { maxPages: 1 }). */
  crawlFn?: (url: string) => Promise<{ images: SiteImage[] }>;
  /** Defaults to downloadCapturedMedia(kitDir, images, fetchFn); always called at most once. */
  downloadFn?: (kitDir: string, images: SiteImage[]) => Promise<{ saved?: unknown[]; skipped?: number }>;
};

export type DiscoverResult = {
  pages: string[];
  saved: number;
  skipped: number;
  sitemapUrl: string | null;
  error?: string;
};

type PathInfo = { url: string; pathname: string; depth: number };

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function countedRole(role: CountedRole): boolean {
  return (MEDIA_COUNTED_ROLES as readonly CountedRole[]).includes(role);
}

function hasDeficits(deficits: MediaGateRole[]): boolean {
  return deficits.some((deficit) => deficit.missing > 0 && countedRole(deficit.role));
}

/**
 * Normalizes a sitemap URL to a crawlable page path: drops non-http, file, blocked, and unparseable URLs.
 */
function pathInfo(raw: string): PathInfo | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (FILE_URL_PATTERN.test(parsed.pathname)) return null;
  if (isBlockedUrl(parsed.toString())) return null;
  parsed.hash = '';
  const path = parsed.pathname.replace(/\/+$/, '');
  parsed.pathname = path || '/';
  const pathname = path.toLowerCase();
  return { url: parsed.toString(), pathname, depth: pathname.split('/').filter(Boolean).length };
}

/** A hint matches a page when the page's first path segment starts with the hint (so /about covers /about-us). */
function hintMatches(pathname: string, hint: string): boolean {
  const segment = pathname.split('/').filter(Boolean)[0] ?? '';
  const hintSegment = hint.replace(/^\/+/, '');
  if (!segment || !hintSegment) return false;
  return segment === hintSegment || segment.startsWith(hintSegment) || pathname.startsWith(`${hint}/`);
}

/**
 * Ranks sitemap pages that should carry the missing roles. Only deficit roles compete, each URL is kept once
 * under its best-matching role, and score = hint weight minus path depth.
 */
export function rankAssetPages(sitemapUrls: string[], deficits: MediaGateRole[]): RankedAssetPage[] {
  const missing = new Set<CountedRole>();
  for (const deficit of deficits) {
    if (deficit.missing > 0 && countedRole(deficit.role)) missing.add(deficit.role);
  }
  if (missing.size === 0) return [];

  const ranked: RankedAssetPage[] = [];
  const seen = new Set<string>();

  for (const raw of sitemapUrls) {
    const info = pathInfo(raw);
    if (!info || seen.has(info.url)) continue;

    let role: CountedRole | null = null;
    let hint = '';
    let score = Number.NEGATIVE_INFINITY;

    for (const candidate of MEDIA_COUNTED_ROLES) {
      if (!missing.has(candidate)) continue;
      const hints = ROLE_PAGE_HINTS[candidate];
      for (let index = 0; index < hints.length; index++) {
        if (!hintMatches(info.pathname, hints[index])) continue;
        const candidateScore = ROLE_HINT_WEIGHT - index * ROLE_HINT_STEP - info.depth;
        if (role === null || candidateScore > score) {
          role = candidate;
          hint = hints[index];
          score = candidateScore;
        }
      }
    }

    if (role === null) continue;
    seen.add(info.url);
    ranked.push({ url: info.url, role, score, reason: `${hint} hint for ${role} · depth ${info.depth}` });
  }

  return ranked.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url));
}

function clampMaxPages(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DISCOVER_DEFAULT_MAX_PAGES;
  return Math.min(DISCOVER_HARD_MAX_PAGES, Math.max(1, Math.trunc(value)));
}

function defaultCrawlFn(fetchFn: FetchFn | undefined): (url: string) => Promise<{ images: SiteImage[] }> {
  return (url) => {
    const options: CrawlSiteOptions = { maxPages: 1 };
    if (fetchFn) options.fetchFn = fetchFn;
    return crawlSite(url, options);
  };
}

function sameOrigin(raw: string, origin: string): boolean {
  try {
    return new URL(raw).origin === origin;
  } catch {
    return false;
  }
}

function resolveUrl(raw: string, base: string): string | null {
  try {
    return new URL(raw.trim(), base).toString();
  } catch {
    return null;
  }
}

async function fetchText(url: string, fetchFn: FetchFn): Promise<string | null> {
  try {
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(DISCOVER_FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': 'MagnetizeAssetDiscovery/1.0' },
    });
    if (!res.ok) return null;
    return (await res.text()).slice(0, DISCOVER_MAX_BYTES);
  } catch {
    return null;
  }
}

function parseLocs(xml: string): { isIndex: boolean; locs: string[] } {
  const isIndex = /<sitemapindex\b/i.test(xml);
  const locs: string[] = [];
  const locRe = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  let match: RegExpExecArray | null;
  while ((match = locRe.exec(xml)) !== null) {
    const loc = match[1].replace(/&amp;/gi, '&').trim();
    if (loc) locs.push(loc);
  }
  return { isIndex, locs };
}

async function sitemapCandidates(origin: string, fetchFn: FetchFn): Promise<string[]> {
  const candidates: string[] = [];
  const robots = await fetchText(`${origin}/robots.txt`, fetchFn);
  if (robots) {
    const sitemapRe = /^\s*sitemap:\s*(\S+)/gim;
    let match: RegExpExecArray | null;
    while ((match = sitemapRe.exec(robots)) !== null) {
      const resolved = resolveUrl(match[1], `${origin}/`);
      if (resolved && sameOrigin(resolved, origin) && !candidates.includes(resolved)) candidates.push(resolved);
    }
  }
  const fallback = `${origin}/sitemap.xml`;
  if (!candidates.includes(fallback)) candidates.push(fallback);
  return candidates;
}

type SitemapDiscovery = { sitemapUrl: string | null; urls: string[] };

/**
 * Finds same-origin page URLs from robots.txt hints plus /sitemap.xml, following one sitemap index level.
 * Never throws: an unreachable or absent sitemap yields no URLs.
 */
async function discoverSitemap(homeUrl: string, fetchFn: FetchFn): Promise<SitemapDiscovery> {
  const origin = new URL(homeUrl).origin;
  const candidates = await sitemapCandidates(origin, fetchFn);
  const urls = new Set<string>();
  let sitemapUrl: string | null = null;

  for (const candidate of candidates.slice(0, SITEMAP_MAX_CANDIDATES)) {
    const xml = await fetchText(candidate, fetchFn);
    if (!xml || !/<(?:urlset|sitemapindex)\b/i.test(xml)) continue;
    const parsed = parseLocs(xml);
    const pages = parsed.isIndex ? [] : parsed.locs;

    if (parsed.isIndex) {
      let followed = 0;
      for (const child of parsed.locs) {
        if (followed >= SITEMAP_MAX_INDEX_CHILDREN) break;
        if (!sameOrigin(child, origin)) continue;
        followed += 1;
        const childXml = await fetchText(child, fetchFn);
        if (!childXml || !/<urlset\b/i.test(childXml)) continue;
        pages.push(...parseLocs(childXml).locs);
      }
    }

    for (const loc of pages) {
      if (urls.size >= SITEMAP_MAX_URLS) break;
      const info = pathInfo(loc);
      if (info) urls.add(info.url);
    }
    if (urls.size > 0) {
      sitemapUrl = candidate;
      break;
    }
  }

  return { sitemapUrl, urls: [...urls] };
}

function dedupeImages(images: SiteImage[]): SiteImage[] {
  const seen = new Set<string>();
  const unique: SiteImage[] = [];
  for (const image of images) {
    if (seen.has(image.url)) continue;
    seen.add(image.url);
    unique.push(image);
  }
  return unique;
}

/**
 * Fills a kit's media gaps: crawls the kit homepage, ranks sitemap pages against the missing roles, crawls at most
 * maxPages of them, then hands every deduped image to downloadFn exactly once. Errors come back in 'error'.
 */
export async function discoverMissingMedia(
  kitDir: string,
  deficits: MediaGateRole[],
  opts: DiscoverOptions = {},
): Promise<DiscoverResult> {
  const empty: DiscoverResult = { pages: [], saved: 0, skipped: 0, sitemapUrl: null };
  if (!hasDeficits(deficits)) return empty;

  const fetchFn: FetchFn = opts.fetchFn ?? globalThis.fetch;
  const crawlFn = opts.crawlFn ?? defaultCrawlFn(opts.fetchFn);
  const downloadFn =
    opts.downloadFn ?? ((dir: string, images: SiteImage[]) => downloadCapturedMedia(dir, images, fetchFn));
  const maxPages = clampMaxPages(opts.maxPages);

  let homeUrl: string;
  try {
    homeUrl = loadKit(kitDir).config.homeUrl;
  } catch (error) {
    return { ...empty, error: `kit config unreadable: ${message(error)}` };
  }
  const home = pathInfo(homeUrl);
  if (!home) return { ...empty, error: `kit has no crawlable homepage URL: ${homeUrl || '(empty)'}` };

  const pages: string[] = [home.url];
  const collected: SiteImage[] = [];
  let sitemapUrl: string | null = null;
  let error: string | undefined;

  // 1. Homepage: keeps what it already offers and anchors the sitemap origin.
  try {
    const crawled = await crawlFn(home.url);
    collected.push(...crawled.images);
  } catch (failure) {
    error = `homepage crawl failed: ${message(failure)}`;
  }

  // 2. Sitemap pages ranked against the missing roles.
  let candidates: string[] = opts.sitemapUrls ?? [];
  if (!opts.sitemapUrls) {
    try {
      const found = await discoverSitemap(home.url, fetchFn);
      sitemapUrl = found.sitemapUrl;
      candidates = found.urls;
    } catch (failure) {
      candidates = [];
      error ??= `sitemap discovery failed: ${message(failure)}`;
    }
    if (candidates.length === 0) error ??= `no sitemap found for ${new URL(home.url).origin}`;
  }

  const ranked = rankAssetPages(candidates, deficits)
    .filter((page) => page.url !== home.url)
    .slice(0, maxPages);

  // 3. Crawl the ranked pages, then download everything in one call.
  for (const page of ranked) {
    try {
      const crawled = await crawlFn(page.url);
      pages.push(page.url);
      collected.push(...crawled.images);
    } catch (failure) {
      error ??= `crawl failed for ${page.url}: ${message(failure)}`;
    }
  }

  const result: DiscoverResult = { pages, saved: 0, skipped: 0, sitemapUrl };
  if (collected.length > 0) {
    try {
      const saved = await downloadFn(kitDir, dedupeImages(collected));
      result.saved = saved.saved?.length ?? 0;
      result.skipped = saved.skipped ?? 0;
    } catch (failure) {
      error ??= `download failed: ${message(failure)}`;
    }
  }
  if (error) result.error = error;
  return result;
}
