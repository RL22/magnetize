// Pure source-code website crawler & brand/business extractor.
// Falls back to chrome-agent / cloakbrowser-playwright only when fetch is blocked or returns an empty SPA shell.
import { fetchRenderedHtml } from './html-fallback';
import { normalizeWeight } from './fonts';

export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type CrawlSiteOptions = {
  maxPages?: number;
  minPages?: number;
  timeoutMs?: number;
  fetchFn?: FetchFn;
};

export type SiteGradient = {
  css: string;
  useCase: string;
};

export type SiteFontFace = {
  family: string;
  weight: string;
  url: string;
};

export type SiteFontDetail = {
  family: string;
  role: 'heading' | 'body' | 'mono' | 'accent';
  weights: string[];
  url?: string;
  weight?: string;
  faces?: SiteFontFace[];
};

export type SiteTypeScale = {
  token: string;
  size: string;
};

export type SiteTokens = {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  darkBackground?: string;
  text: string;
  palette: string[];
  gradients?: SiteGradient[];
  sansFont: string;
  headingFont?: string;
  bodyFont?: string;
  fonts: string[];
  fontDetails?: SiteFontDetail[];
  fontFaces?: SiteFontFace[];
  typeScale?: SiteTypeScale[];
  logoUrl: string | null;
};

export type SiteOpenGraph = {
  siteName: string | null;
  title: string | null;
  description: string | null;
  image: string | null;
};

export type SiteImageRole =
  | 'company.logo'
  | 'brand-asset'
  | 'default-image'
  | 'product'
  | 'lifestyle'
  | 'decoration'
  | 'icon'
  | 'client.logo'
  | 'client.avatar'
  | 'employee.avatar'
  | 'og:image'
  | 'thumbnail';

export const MEDIA_ROLE_DESCRIPTIONS: Record<SiteImageRole, string> = {
  'company.logo': 'Primary company wordmark or emblem (SVG or PNG only).',
  'brand-asset': 'Supporting brand mark, badge, or official visual asset.',
  'client.logo': 'Customer, partner, or press logo (SVG or PNG only).',
  'client.avatar': 'Real customer or member headshot/portrait (JPG/WEBP/AVIF; excludes SVG/PNG).',
  'employee.avatar': 'Founder, executive, medical board, or team member portrait (JPG/WEBP/AVIF; excludes SVG/PNG).',
  product: 'Product UI screenshot, dashboard, mobile/desktop screen, chart, or workflow with visible UI elements.',
  lifestyle: 'Authentic human, clinical, or environmental photography without software UI chrome.',
  'og:image': 'OpenGraph social share card captured from homepage and secondary pages (>3 pages).',
  thumbnail: 'Editorial article, case-study, or card thumbnail visual.',
  icon: 'Small vector UI or feature icon (SVG).',
  decoration: 'Background mesh, wave, texture, gradient, or abstract shape (.png decoration elements layer on top of the card bg-color layer and always sit under text).',
  'default-image': 'General fallback brand photography.',
};

export type SiteImage = {
  url: string;
  alt: string;
  description?: string;
  format: string;
  role: SiteImageRole;
};

export type MediaQuotas = {
  product: { count: number; min: number };
  lifestyle: { count: number; min: number };
  decoration: { count: number; min: number };
  icons?: { count: number };
  clientLogos?: { count: number };
  clientAvatars?: { count: number };
  total?: { count: number; min: number; target: number };
  met: boolean;
};

export type SiteTestimonial = {
  quote: string;
  author?: string;
};

export type SiteBusinessContext = {
  offerings: string[];
  ctas: string[];
  audiences: string[];
  testimonials?: SiteTestimonial[];
  keyPages: string[];
};

export type SiteCrawlResult = {
  url: string;
  brandName: string;
  pagesCrawled: number;
  sitemapUrl: string | null;
  sitemapTotalUrls: number;
  tokens: SiteTokens;
  opengraph: SiteOpenGraph;
  images: SiteImage[];
  mediaQuotas: MediaQuotas;
  business: SiteBusinessContext;
  copySamples: string[];
};

const MAX_BODY_BYTES = 1_500 * 1024;
const CRAWL_CONCURRENCY = 4;
const DEFAULT_PRIMARY = '#2563eb';
const DEFAULT_ACCENT = '#0ea5e9';
const DEFAULT_BG = '#ffffff';
const DEFAULT_TEXT = '#111827';
const DEFAULT_DARK_TEXT = '#f9fafb';
const DEFAULT_FONT = 'Inter';

const GENERIC_FONTS = new Set([
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'emoji',
  'math',
  'fangsong',
  'inherit',
  'initial',
  'unset',
  'revert',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'helvetica neue',
  'helvetica',
  'arial',
  'times new roman',
  'times',
  'courier new',
  'courier',
  'menlo',
  'monaco',
  'consolas',
  'liberation mono',
  'apple color emoji',
  'segoe ui emoji',
  'segoe ui symbol',
  'noto color emoji',
]);

// Common browser UA / cookie-banner / default link colors to deprioritize unless explicitly declared in brand CSS vars
const NOISE_COLORS = new Set([
  '#0000ee',
  '#551a8b',
  '#1863dc',
  '#b400aa',
  '#006400',
  '#000080',
  '#800080',
  '#008000',
  '#ff0000',
  '#00ff00',
  '#0000ff',
]);

const KEY_PAGE_WEIGHTS: ReadonlyArray<{ pattern: RegExp; score: number }> = [
  { pattern: /^\/?$/, score: 100 },
  { pattern: /^\/product(?:s)?(?:\/|$)/i, score: 92 },
  { pattern: /^\/solutions?(?:\/|$)/i, score: 90 },
  { pattern: /^\/os(?:\/|$)/i, score: 89 },
  { pattern: /^\/clinicians?(?:\/|$)/i, score: 88 },
  { pattern: /^\/partners?(?:\/|$)/i, score: 87 },
  { pattern: /^\/customers?(?:\/|$)/i, score: 85 },
  { pattern: /^\/case-studies?(?:\/|$)/i, score: 84 },
  { pattern: /^\/about(?:-us)?(?:\/|$)/i, score: 82 },
  { pattern: /^\/pricing(?:\/|$)/i, score: 80 },
  { pattern: /^\/blog(?:\/|$)/i, score: 86 },
  { pattern: /^\/resources?(?:\/|$)/i, score: 78 },
  { pattern: /^\/news(?:room)?(?:\/|$)/i, score: 70 },
  { pattern: /^\/features?(?:\/|$)/i, score: 68 },
  { pattern: /^\/platform(?:\/|$)/i, score: 66 },
  { pattern: /^\/how-it-works(?:\/|$)/i, score: 65 },
  { pattern: /^\/enterprise(?:\/|$)/i, score: 64 },
];

const SKIP_PATH_PATTERN =
  /\.(?:pdf|png|jpe?g|gif|svg|webp|ico|avif|css|js|mjs|json|xml|zip|gz|tar|mp4|webm|mp3|woff2?|ttf|eot)(?:$|\?)/i;
const LOW_VALUE_PATH_PATTERN = /^\/(?:privacy|terms|legal|cookie|login|signin|sign-in|logout|cart|checkout|wp-admin|wp-json)/i;

// --- SSRF Guard ---

export function isBlockedUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return true;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return true;
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host === '::1' || host === '0.0.0.0') return true;
  if (host.startsWith('127.')) return true;
  if (host.startsWith('10.')) return true;
  if (host.startsWith('192.168.')) return true;
  if (host.startsWith('169.254.')) return true;

  // 172.16.0.0 - 172.31.255.255
  const m172 = /^172\.(\d+)\./.exec(host);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }

  return false;
}

// --- Color Utilities & Contrast Guard ---

export function normalizeColor(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  const hex6 = /^#([0-9a-f]{6})$/.exec(value);
  if (hex6) return `#${hex6[1]}`;

  const hex3 = /^#([0-9a-f]{3})$/.exec(value);
  if (hex3) {
    const [r, g, b] = hex3[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }

  const rgb = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})/.exec(value);
  if (rgb) {
    const hex = [rgb[1], rgb[2], rgb[3]]
      .map((n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'))
      .join('');
    return `#${hex}`;
  }

  return null;
}

function isBlackOrWhite(hex: string): boolean {
  const norm = hex.toLowerCase();
  return norm === '#ffffff' || norm === '#000000';
}

function relativeLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const toKeel = (c: number): number => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toKeel(r) + 0.7152 * toKeel(g) + 0.0722 * toKeel(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function applyContrastGuard(
  primaryCandidate: string | null,
  background: string,
  fallbackCandidates: string[],
): string {
  const bg = normalizeColor(background) ?? DEFAULT_BG;
  const candidates = [primaryCandidate, ...fallbackCandidates]
    .map((c) => (c ? normalizeColor(c) : null))
    .filter((c): c is string => c !== null);

  for (const candidate of candidates) {
    if (candidate === bg) continue;
    if (isBlackOrWhite(candidate) && isBlackOrWhite(bg)) continue;
    if (contrastRatio(candidate, bg) >= 1.8) {
      return candidate;
    }
  }

  return DEFAULT_PRIMARY;
}

// --- HTML & Text Helpers ---

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ldquo;/gi, '“')
    .replace(/&rdquo;/gi, '”')
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rsquo;/gi, '’')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripBoilerplate(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, ' ');
}

function getAttr(tag: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = re.exec(tag);
  if (!m) return null;
  const val = m[1] ?? m[2] ?? m[3] ?? '';
  return decodeHtmlEntities(val).trim() || null;
}

function resolveUrl(href: string | null, base: string): string | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:') || trimmed.startsWith('mailto:') || trimmed.startsWith('tel:') || trimmed.startsWith('#')) {
    return null;
  }
  try {
    return new URL(trimmed, base).toString();
  } catch {
    return null;
  }
}

function inferImageFormat(url: string): string {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const m = /\.([a-z0-9]+)$/.exec(pathname);
    if (m) {
      const ext = m[1];
      if (['svg', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'ico', 'avif'].includes(ext)) {
        return ext === 'jpeg' ? 'jpg' : ext;
      }
    }
  } catch {
    // ignore
  }
  return 'unknown';
}

function titleCaseHostname(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  const parts = clean.split('.');
  const core = parts.length >= 2 ? parts[0] : clean;
  return core
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// --- Metadata, JSON-LD, Brand Name ---

type JsonLdSummary = {
  orgName: string | null;
  orgLogo: string | null;
  productNames: string[];
};

function extractJsonLd(html: string, baseUrl: string): JsonLdSummary {
  const summary: JsonLdSummary = { orgName: null, orgLogo: null, productNames: [] };
  const scriptRe = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (Array.isArray(obj['@graph'])) {
      visit(obj['@graph']);
    }
    const rawType = obj['@type'];
    const types = Array.isArray(rawType) ? rawType.map(String) : rawType ? [String(rawType)] : [];

    if (types.some((t) => /organization|corporation|localbusiness/i.test(t))) {
      if (!summary.orgName && typeof obj.name === 'string' && obj.name.trim()) {
        summary.orgName = obj.name.trim();
      }
      if (!summary.orgLogo) {
        if (typeof obj.logo === 'string') {
          summary.orgLogo = resolveUrl(obj.logo, baseUrl);
        } else if (obj.logo && typeof obj.logo === 'object') {
          const logoObj = obj.logo as Record<string, unknown>;
          if (typeof logoObj.url === 'string') {
            summary.orgLogo = resolveUrl(logoObj.url, baseUrl);
          }
        }
      }
    }

    if (types.some((t) => /product|softwareapplication|service/i.test(t))) {
      if (typeof obj.name === 'string' && obj.name.trim()) {
        summary.productNames.push(obj.name.trim());
      }
    }
  };

  while ((match = scriptRe.exec(html)) !== null) {
    try {
      const parsed: unknown = JSON.parse(match[1].trim());
      visit(parsed);
    } catch {
      // ignore malformed JSON-LD
    }
  }

  return summary;
}

function extractOpenGraph(html: string, baseUrl: string): SiteOpenGraph {
  const og: SiteOpenGraph = {
    siteName: null,
    title: null,
    description: null,
    image: null,
  };

  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  let twitterTitle: string | null = null;
  let twitterDesc: string | null = null;
  let twitterImage: string | null = null;
  let metaDesc: string | null = null;

  for (const tag of metaTags) {
    const prop = (getAttr(tag, 'property') ?? getAttr(tag, 'name') ?? '').toLowerCase();
    const content = getAttr(tag, 'content');
    if (!prop || !content) continue;

    if (prop === 'og:site_name') og.siteName = content;
    else if (prop === 'og:title') og.title = content;
    else if (prop === 'og:description') og.description = content;
    else if (prop === 'og:image') og.image = resolveUrl(content, baseUrl);
    else if (prop === 'twitter:title') twitterTitle = content;
    else if (prop === 'twitter:description') twitterDesc = content;
    else if (prop === 'twitter:image') twitterImage = resolveUrl(content, baseUrl);
    else if (prop === 'description') metaDesc = content;
  }

  if (!og.title && twitterTitle) og.title = twitterTitle;
  if (!og.description) og.description = twitterDesc ?? metaDesc;
  if (!og.image && twitterImage) og.image = twitterImage;

  return og;
}

export function extractBrandName(
  ogSiteName: string | null,
  jsonLdOrgName: string | null,
  title: string | null,
  hostname: string,
): string {
  const cleanPipe = (raw: string): string => {
    const segs = raw.split(/\s*[|—–]\s*|\s+-\s+/).map((s) => s.trim()).filter(Boolean);
    return segs[0] || raw.trim();
  };
  if (ogSiteName && ogSiteName.trim()) return cleanPipe(ogSiteName);
  if (jsonLdOrgName && jsonLdOrgName.trim()) return cleanPipe(jsonLdOrgName);

  if (title && title.trim()) {
    const segments = title
      .split(/\s*[|—–]\s*|\s+-\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (segments.length > 0) {
      const shortest = segments.reduce((a, b) => (b.length < a.length ? b : a));
      if (shortest.length > 0) return shortest;
    }
  }

  return titleCaseHostname(hostname);
}

// --- CSS & Design Token Extraction ---

type CssTokenSignals = {
  primaryCandidates: string[];
  accentCandidates: string[];
  tokenChromaticColors: string[];
  tokenTintColors: string[];
  tokenSurfaceColors: string[];
  tokenInkColors: string[];
  gradients: SiteGradient[];
  background: string | null;
  text: string | null;
  fonts: string[];
  fontWeights: Map<string, Set<string>>;
  typeScale: SiteTypeScale[];
  allColors: string[];
};

function isChromatic(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min >= 28;
}

function cleanFontName(raw: string): string | null {
  for (const part of raw.split(',')) {
    const cleaned = part.replace(/["']/g, '').trim();
    if (!cleaned || /^var\(/i.test(cleaned)) continue;
    if (GENERIC_FONTS.has(cleaned.toLowerCase())) continue;
    if (/\s+fallback$/i.test(cleaned)) continue;
    if (/^\d/.test(cleaned) || cleaned.length > 60) continue;
    return cleaned;
  }
  return null;
}

function pickHttpsFontUrl(block: string, baseUrl?: string): string | null {
  const found: string[] = [];
  const re = /url\s*\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"\s]+))\s*\)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(block)) !== null) {
    const raw = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (!raw || raw.startsWith('data:')) continue;
    try {
      const url = baseUrl ? new URL(raw, baseUrl) : new URL(raw);
      if (url.protocol === 'https:') found.push(url.href);
    } catch {
      // A relative src with no base, or a broken url(), is not a font file we can point at.
    }
  }
  return found.find((u) => /\.woff2(?:$|[?#])/i.test(u)) ?? found[0] ?? null;
}

// Records the font file URL each @font-face names. Does not download the file.
function extractFontFaces(cssText: string, baseUrl?: string): SiteFontFace[] {
  const faces: SiteFontFace[] = [];
  const fontFaceRe = /@font-face\s*\{([^}]+)\}/gi;
  let m: RegExpExecArray | null;
  while ((m = fontFaceRe.exec(cssText)) !== null) {
    const block = m[1];
    const famMatch = /font-family\s*:\s*["']?([^;"'}\n]+)["']?/i.exec(block);
    if (!famMatch) continue;
    const family = cleanFontName(famMatch[1]);
    if (!family) continue;
    const weightMatch = /font-weight\s*:\s*([0-9]{3}(?:\s+[0-9]{3})?|normal|bold|light|medium|semibold)/i.exec(block);
    const url = pickHttpsFontUrl(block, baseUrl);
    if (!url) continue;
    faces.push({ family, weight: normalizeWeight(weightMatch?.[1]), url });
  }
  return faces;
}

function dedupeFontFaces(faces: SiteFontFace[]): SiteFontFace[] {
  const seen = new Set<string>();
  const out: SiteFontFace[] = [];
  for (const face of faces) {
    const key = face.family.toLowerCase() + '|' + face.weight + '|' + face.url;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(face);
    if (out.length >= 48) break;
  }
  return out;
}

function extractCssSignals(cssText: string): CssTokenSignals {
  const signals: CssTokenSignals = {
    primaryCandidates: [],
    accentCandidates: [],
    tokenChromaticColors: [],
    tokenTintColors: [],
    tokenSurfaceColors: [],
    tokenInkColors: [],
    gradients: [],
    background: null,
    text: null,
    fonts: [],
    fontWeights: new Map(),
    typeScale: [],
    allColors: [],
  };

  // 1. @font-face font-family + font-weight (highest priority: real self-hosted brand fonts)
  const fontFaceRe = /@font-face\s*\{([^}]+)\}/gi;
  let m: RegExpExecArray | null;
  while ((m = fontFaceRe.exec(cssText)) !== null) {
    const block = m[1];
    const famMatch = /font-family\s*:\s*["']?([^;"'}\n]+)["']?/i.exec(block);
    if (!famMatch) continue;
    const family = cleanFontName(famMatch[1]);
    if (!family) continue;
    signals.fonts.push(family);
    const weightMatch = /font-weight\s*:\s*([0-9]{3}(?:\s+[0-9]{3})?|normal|bold|light|medium|semibold)/i.exec(block);
    if (!signals.fontWeights.has(family)) signals.fontWeights.set(family, new Set());
    if (weightMatch) {
      const w = weightMatch[1].trim().toLowerCase();
      signals.fontWeights.get(family)!.add(w === 'normal' ? '400' : w === 'bold' ? '700' : w);
    }
  }

  // 2. CSS custom properties (--color-*, --brand-*, --font-*, etc.)
  const varRe = /--([a-z0-9_-]+)\s*:\s*([^;}{]+)/gi;
  while ((m = varRe.exec(cssText)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2].trim();
    const color = normalizeColor(val);
    if (color) {
      const isSemanticError = /(?:error|danger|alert|warning|invalid|destructive)/i.test(name);
      if (/(?:^|[-_])(primary|brand|main|theme)(?:$|[-_])/.test(name)) {
        signals.primaryCandidates.push(color);
      } else if (/(?:^|[-_])(accent|secondary|highlight|cta)(?:$|[-_])/.test(name)) {
        signals.accentCandidates.push(color);
      } else if (/(?:^|[-_])(bg|background|surface|canvas|offwhite|off-white|cream)(?:$|[-_])/.test(name)) {
        signals.tokenSurfaceColors.push(color);
        if (!signals.background && /(?:bg|background|surface|canvas)/.test(name)) {
          signals.background = color;
        }
      } else if (/(?:^|[-_])(text|foreground|fg|ink|black)(?:$|[-_])/.test(name)) {
        signals.tokenInkColors.push(color);
        if (!signals.text && relativeLuminance(color) < 0.25) {
          signals.text = color;
        }
      } else if (/^color[-_]/.test(name) && !isSemanticError) {
        if (isChromatic(color)) {
          const isLikelyStatusRed = /(?:^|[-_])(red|rose|crimson)(?:$|[-_])/.test(name);
          // Preserve declaration order: primary full-strength tokens first, then tints/status reds
          if (/(?:-100|-500|-600|^color-[a-z]+)$/.test(name) && !isLikelyStatusRed) {
            signals.tokenChromaticColors.push(color);
          } else {
            signals.tokenTintColors.push(color);
          }
        } else if (relativeLuminance(color) > 0.85) {
          signals.tokenSurfaceColors.push(color);
        } else if (relativeLuminance(color) < 0.15) {
          signals.tokenInkColors.push(color);
        }
      }
      signals.allColors.push(color);
    } else if (/font[-_]?/i.test(name) && !/size|weight|leading|height/i.test(name)) {
      const firstFont = cleanFontName(val);
      if (firstFont) signals.fonts.push(firstFont);
    } else if (/^(?:h[1-6]|heading[-_][a-z0-9]+|title[-_][0-9]+|text[-_](?:xs|sm|base|regular|md|lg|xl|2xl|body|caption|title)[-_0-9]*|font[-_]size[-_][a-z0-9]+|stat|pull[-_]quote)$/i.test(name)) {
      if (/(?:px|rem|em|clamp\()/i.test(val) && signals.typeScale.length < 10) {
        if (!signals.typeScale.some((t) => t.token === `--${name}`)) {
          signals.typeScale.push({ token: `--${name}`, size: val.slice(0, 48) });
        }
      }
    }
  }

  // 3. body/html background-color, color, and font-family
  const bodyBlockRe = /(?:^|[}\s])(?:body|html)\s*\{([^}]+)\}/gi;
  while ((m = bodyBlockRe.exec(cssText)) !== null) {
    const block = m[1];
    if (!signals.background) {
      const bgMatch = /background(?:-color)?\s*:\s*([^;]+)/i.exec(block);
      if (bgMatch) {
        const c = normalizeColor(bgMatch[1]);
        if (c) signals.background = c;
      }
    }
    if (!signals.text) {
      const colorMatch = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(block);
      if (colorMatch) {
        const c = normalizeColor(colorMatch[1]);
        if (c) signals.text = c;
      }
    }
    const fontMatch = /font-family\s*:\s*([^;]+)/i.exec(block);
    if (fontMatch) {
      const firstFont = cleanFontName(fontMatch[1]);
      if (firstFont) signals.fonts.push(firstFont);
    }
  }

  // 4. Collect CSS gradients (linear, radial, conic) with inferred use case
  const seenGradients = new Set<string>();
  const gradRe = /(linear|radial|conic)-gradient\(([^;{}]{10,220})\)/gi;
  while ((m = gradRe.exec(cssText)) !== null) {
    const kind = m[1].toLowerCase();
    const full = `${kind}-gradient(${m[2].trim()})`;
    if (seenGradients.has(full) || /var\(/i.test(full)) continue;
    seenGradients.add(full);
    const useCase =
      kind === 'conic' ? 'Stat Ring / Accent Border'
      : kind === 'radial' ? 'Ambient Glow / Hero Wash'
      : 'Surface / Section Gradient';
    signals.gradients.push({ css: full, useCase });
    if (signals.gradients.length >= 6) break;
  }

  // 5. Collect all hex colors for frequency fallback (skip noise defaults)
  const hexRe = /#([0-9a-fA-F]{6})\b/g;
  while ((m = hexRe.exec(cssText)) !== null) {
    const hex = `#${m[1].toLowerCase()}`;
    if (!NOISE_COLORS.has(hex)) {
      signals.allColors.push(hex);
    }
  }

  return signals;
}

function extractGoogleFontsFromHtml(html: string): string[] {
  const fonts: string[] = [];
  const gfRe = /fonts\.googleapis\.com\/css2?\?[^"'>\s]+/gi;
  let m: RegExpExecArray | null;
  while ((m = gfRe.exec(html)) !== null) {
    const urlStr = decodeHtmlEntities(m[0]);
    const familyRe = /family=([^&:]+)/gi;
    let fm: RegExpExecArray | null;
    while ((fm = familyRe.exec(urlStr)) !== null) {
      const name = decodeURIComponent(fm[1]).replace(/\+/g, ' ').trim();
      if (name) fonts.push(name);
    }
  }
  return fonts;
}

function rootDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  return parts.length >= 2 ? parts.slice(-2).join('.') : hostname.toLowerCase();
}

function extractStylesheetUrls(html: string, baseUrl: string): string[] {
  const baseParsed = new URL(baseUrl);
  const origin = baseParsed.origin;
  const baseRoot = rootDomain(baseParsed.hostname);
  const urls: string[] = [];
  const seen = new Set<string>();
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];

  for (const tag of linkTags) {
    const rel = (getAttr(tag, 'rel') ?? '').toLowerCase();
    const asAttr = (getAttr(tag, 'as') ?? '').toLowerCase();
    const isStylesheet = rel.split(/\s+/).includes('stylesheet') || (rel.includes('preload') && asAttr === 'style');
    if (!isStylesheet) continue;
    const href = resolveUrl(getAttr(tag, 'href'), baseUrl);
    if (!href || seen.has(href) || isBlockedUrl(href)) continue;

    try {
      const parsed = new URL(href);
      if (
        parsed.origin === origin ||
        rootDomain(parsed.hostname) === baseRoot ||
        parsed.hostname === 'fonts.googleapis.com'
      ) {
        seen.add(href);
        urls.push(href);
      }
    } catch {
      // ignore
    }
  }

  return urls.slice(0, 12);
}

function extractInlineStyles(html: string): string {
  const blocks: string[] = [];
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let m: RegExpExecArray | null;
  while ((m = styleRe.exec(html)) !== null) {
    blocks.push(m[1]);
  }
  return blocks.join('\n');
}

// --- Bounded Fetch Helper ---

async function fetchTextBounded(
  url: string,
  fetchFn: FetchFn,
  timeoutMs: number,
  maxBytes = MAX_BODY_BYTES,
): Promise<string | null> {
  if (isBlockedUrl(url)) return null;
  try {
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': 'MagnetizeSiteCrawler/1.0' },
    });
    if (!res.ok) return null;

    if (!res.body) {
      const text = await res.text();
      return text.slice(0, maxBytes);
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        chunks.push(value.subarray(0, maxBytes - total));
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(merged);
  } catch {
    return null;
  }
}

// --- Sitemap & URL Discovery ---

function parseSitemapUrls(xml: string): { isIndex: boolean; locs: string[] } {
  const isIndex = /<sitemapindex\b/i.test(xml);
  const locs: string[] = [];
  const locRe = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  let m: RegExpExecArray | null;
  while ((m = locRe.exec(xml)) !== null) {
    const loc = decodeHtmlEntities(m[1]).trim();
    if (loc) locs.push(loc);
  }
  return { isIndex, locs };
}

async function discoverSitemapUrls(
  origin: string,
  fetchFn: FetchFn,
  timeoutMs: number,
): Promise<{ sitemapUrl: string | null; urls: string[] }> {
  const candidateSitemaps: string[] = [];

  const robots = await fetchTextBounded(`${origin}/robots.txt`, fetchFn, timeoutMs);
  if (robots) {
    const smRe = /^sitemap:\s*(\S+)/gim;
    let m: RegExpExecArray | null;
    while ((m = smRe.exec(robots)) !== null) {
      const resolved = resolveUrl(m[1].trim(), origin);
      if (resolved && !isBlockedUrl(resolved) && new URL(resolved).origin === origin) {
        candidateSitemaps.push(resolved);
      }
    }
  }

  const defaultSitemap = `${origin}/sitemap.xml`;
  if (!candidateSitemaps.includes(defaultSitemap)) {
    candidateSitemaps.push(defaultSitemap);
  }

  let activeSitemapUrl: string | null = null;
  const discovered = new Set<string>();

  for (const smUrl of candidateSitemaps.slice(0, 3)) {
    const xml = await fetchTextBounded(smUrl, fetchFn, timeoutMs);
    if (!xml || !/<(?:urlset|sitemapindex)\b/i.test(xml)) continue;

    if (!activeSitemapUrl) activeSitemapUrl = smUrl;
    const { isIndex, locs } = parseSitemapUrls(xml);

    if (isIndex) {
      const childSitemaps = locs
        .filter((u) => !isBlockedUrl(u) && new URL(u).origin === origin)
        .slice(0, 5);
      for (const child of childSitemaps) {
        const childXml = await fetchTextBounded(child, fetchFn, timeoutMs);
        if (!childXml) continue;
        const childParsed = parseSitemapUrls(childXml);
        for (const loc of childParsed.locs) {
          if (!isBlockedUrl(loc) && new URL(loc).origin === origin) {
            discovered.add(loc);
          }
        }
      }
    } else {
      for (const loc of locs) {
        if (!isBlockedUrl(loc) && new URL(loc).origin === origin) {
          discovered.add(loc);
        }
      }
    }

    if (discovered.size > 0) break;
  }

  return { sitemapUrl: activeSitemapUrl, urls: [...discovered] };
}

function extractSameOriginLinks(html: string, baseUrl: string): string[] {
  const origin = new URL(baseUrl).origin;
  const links = new Set<string>();
  const aRe = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  let m: RegExpExecArray | null;

  while ((m = aRe.exec(html)) !== null) {
    const raw = m[1] ?? m[2] ?? m[3] ?? '';
    const resolved = resolveUrl(raw, baseUrl);
    if (!resolved || isBlockedUrl(resolved)) continue;
    const parsed = new URL(resolved);
    if (parsed.origin !== origin) continue;
    parsed.hash = '';
    if (SKIP_PATH_PATTERN.test(parsed.pathname)) continue;
    links.add(parsed.toString());
  }

  return [...links];
}

export function rankUrls(urls: string[], homepageUrl: string): string[] {
  const normalizedHome = new URL(homepageUrl);
  normalizedHome.hash = '';
  const homeStr = normalizedHome.toString();

  const seen = new Set<string>();
  const scored: Array<{ url: string; score: number }> = [];

  for (const raw of urls) {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      continue;
    }
    parsed.hash = '';
    const clean = parsed.toString();
    if (seen.has(clean)) continue;
    if (SKIP_PATH_PATTERN.test(parsed.pathname)) continue;
    seen.add(clean);

    let score = 20;
    if (clean === homeStr || parsed.pathname === '/' || parsed.pathname === '') {
      score = 100;
    } else if (LOW_VALUE_PATH_PATTERN.test(parsed.pathname)) {
      score = 1;
    } else {
      for (const { pattern, score: weight } of KEY_PAGE_WEIGHTS) {
        if (pattern.test(parsed.pathname)) {
          score = Math.max(score, weight);
          break;
        }
      }
      // Prefer shallower paths slightly
      const depth = parsed.pathname.split('/').filter(Boolean).length;
      score = Math.max(2, score - Math.max(0, depth - 1) * 5);
    }

    scored.push({ url: clean, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.url.length - b.url.length)
    .map((s) => s.url);
}

// --- Semantic Content & Image Extraction ---

function pickBestSrcset(srcset: string | null, baseUrl: string): string | null {
  if (!srcset) return null;
  const parts = srcset
    .split(',')
    .map((p) => p.trim().split(/\s+/)[0])
    .filter(Boolean);
  const last = parts.at(-1) ?? null;
  return resolveUrl(last, baseUrl);
}

function classifyMediaRole(url: string, alt: string, cls: string, pageUrl = ''): SiteImageRole {
  const hay = `${url} ${alt} ${cls}`.toLowerCase();
  const fmt = inferImageFormat(url);
  const isLogoFormat = fmt === 'svg' || fmt === 'png' || fmt === 'unknown';
  const isPhotoFormat = fmt === 'jpg' || fmt === 'webp' || fmt === 'avif' || fmt === 'unknown';

  // 1. Client & employee avatars (photo formats only — evaluated BEFORE product so portraits with e.g. "charting" aren't misclassified)
  const hasQuotedTestimonial = /["“”][^"“”]{6,}["“”]/.test(alt) || (/[“”"]/.test(alt) && alt.length >= 15);
  const isClientRole =
    hasQuotedTestimonial ||
    /\b(?:testimonial|member[-_\s]?story|customer[-_\s]?story|owner|nurse)\b/i.test(hay);
  const isEmployeeRole =
    /(?:^|\b)(?:dr\.?(?:\s+|$)|cmo|cto|ceo|co-founder|founder|advisor|board|leadership|medical\s+board|chief\s+medical|team[-_\s]?member|employee|staff|executive)\b/i.test(hay);
  const isPortraitCue = /\b(?:avatar|headshot|portrait|author|profile)\b/i.test(hay);

  if (isPhotoFormat && isClientRole) {
    return 'client.avatar';
  }
  if (isPhotoFormat && isEmployeeRole) {
    return 'employee.avatar';
  }
  if (isPhotoFormat && isPortraitCue) {
    return 'client.avatar';
  }
  // 2. Product shots MUST show UI/software/interface signals (\bcharts?\b avoids matching "charting")
  if (/(?:product[-_\s]?ui|dashboard|screenshot|app[-_\s]?screen|interface|workflow|\bcharts?\b|analytics|mobile[-_\s]?ui|desktop[-_\s]?ui|device[-_\s]?mockup|pulse[-_\s]?meter|waveform|ehr|oasis|biomarker|panel[-_\s]?ui|demo[-_\s]?screen|table[-_\s]?ui|card[-_\s]?ui)/i.test(hay)) {
    return 'product';
  }
  // 3. Client / partner / press logos (SVG or PNG only)
  if (isLogoFormat && /customer[-_\s]?logo|client[-_\s]?logo|partner[-_\s]?logo|trust|home\s*care|home\s*health|san\s*antonio|commonwealth|summit|expand\s*health|time\s*100|fast\s*company|forbes|techcrunch|logo[-_\s]?(wall|bar|strip|grid)|agency/i.test(hay)) {
    return 'client.logo';
  }
  // 4. Decorations (backgrounds, meshes, waves, gradients)
  if (/bg|background|pattern|wave|mesh|gradient|blur|blob|shape|grid|decor|texture|abstract/i.test(hay)) {
    return 'decoration';
  }
  // 5. Editorial thumbnails on blog/insights/articles
  if (/\/blog\b|\/insights\b|\/articles?\b|\/news\b/i.test(pageUrl)) {
    return 'thumbnail';
  }
  // 6. Broader UI / product check (require UI keyword, never plain logos)
  if (/\b(?:ui|app|screen|dashboard|software|platform|mobile|desktop|mockup|widget|portal)\b/i.test(hay) && !/logo|wordmark/i.test(hay)) {
    return 'product';
  }
  return 'lifestyle';
}

function canonicalMediaKey(url: string): string {
  if (url.startsWith('data:')) return url;
  try {
    const parsed = new URL(url);
    // Strip responsive CDN sizing variants (-800x600, _w1200, @2x) and size query params (w, width, h, q, auto, fm)
    const cleanPath = parsed.pathname
      .replace(/-\d{2,4}x\d{2,4}(?=\.[a-z]+$)/i, '')
      .replace(/(?:@\dx|[-_](?:sm|md|lg|xl|\d{3,4}w?))(?=\.[a-z]+$)/i, '');
    return `${parsed.origin}${cleanPath}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

function estimatedResolutionScore(url: string): number {
  if (url.startsWith('data:')) return 1000;
  let score = 0;
  const qW = /[?&](?:w|width)=(\d{2,4})/i.exec(url);
  if (qW) score = Math.max(score, Number(qW[1]));
  const dim = /(\d{2,4})x(\d{2,4})/i.exec(url);
  if (dim) score = Math.max(score, Number(dim[1]));
  if (/@3x/i.test(url)) score += 300;
  else if (/@2x/i.test(url)) score += 200;
  if (/\.svg(\?|$)/i.test(url)) score += 2000; // vector scales infinitely
  return score;
}

function dedupeSizeAware(images: SiteImage[]): SiteImage[] {
  const bestByKey = new Map<string, { img: SiteImage; score: number }>();
  for (const img of images) {
    const key = canonicalMediaKey(img.url);
    const score = estimatedResolutionScore(img.url);
    const existing = bestByKey.get(key);
    if (!existing || score > existing.score) {
      bestByKey.set(key, { img, score });
    }
  }
  return [...bestByKey.values()].map((v) => v.img);
}

function extractImages(html: string, baseUrl: string, og: SiteOpenGraph, jsonLdLogo: string | null): SiteImage[] {
  const images: SiteImage[] = [];
  const seen = new Set<string>();
  let logoCount = 0;

  const addImage = (url: string | null, alt: string, role: SiteImage['role']): void => {
    if (!url || seen.has(url) || isBlockedUrl(url)) return;
    if (/favicon|apple-touch-icon|manifest-icon|mstile|16x16|32x32/i.test(url)) return;
    const fmt = inferImageFormat(url);
    // Enforce format rules: company.logo & client.logo must be SVG or PNG (or unknown CDN URL); avatars exclude SVG/PNG
    if ((role === 'company.logo' || role === 'client.logo') && fmt !== 'svg' && fmt !== 'png' && fmt !== 'unknown') {
      return;
    }
    if ((role === 'client.avatar' || role === 'employee.avatar') && (fmt === 'svg' || fmt === 'png')) {
      return;
    }
    if (role === 'company.logo' || role === 'brand-asset') {
      if (logoCount >= 2) return;
      logoCount++;
    }
    seen.add(url);
    images.push({
      url,
      alt: alt.trim() || role,
      description: MEDIA_ROLE_DESCRIPTIONS[role],
      format: fmt,
      role,
    });
  };

  // 1. Primary company logo (JSON-LD, first header <img>, OR first inline <svg> in <header>/<nav>)
  if (jsonLdLogo) {
    addImage(jsonLdLogo, 'Company logo', 'company.logo');
  }
  if (logoCount === 0) {
    const headerMatch = /<(?:header|nav)\b[^>]*>([\s\S]*?)<\/(?:header|nav)>/i.exec(html);
    if (headerMatch) {
      const headerImgs = headerMatch[1].match(/<img\b[^>]*>/gi) ?? [];
      for (const img of headerImgs) {
        const src = resolveUrl(getAttr(img, 'src') ?? pickBestSrcset(getAttr(img, 'srcset'), baseUrl), baseUrl);
        if (src) {
          addImage(src, getAttr(img, 'alt') ?? 'Company logo', 'company.logo');
          break;
        }
      }
      if (logoCount === 0) {
        const headerSvg = /<svg\b[^>]*>[\s\S]*?<\/svg>/i.exec(headerMatch[1]);
        if (headerSvg && headerSvg[0].length >= 80 && headerSvg[0].length <= 25_000) {
          const dataUrl = `data:image/svg+xml;base64,${Buffer.from(headerSvg[0]).toString('base64')}`;
          if (!seen.has(dataUrl)) {
            seen.add(dataUrl);
            logoCount++;
            images.push({ url: dataUrl, alt: 'Company logo wordmark', format: 'svg', role: 'company.logo' });
          }
        }
      }
    }
  }

  // 2. Decorative & hero background-image: url(...) in inline styles / HTML + inline decorative <svg>
  for (const m of html.matchAll(/background(?:-image)?\s*:[^;{}]*url\(\s*['"]?([^'")\s]+)['"]?\s*\)/gi)) {
    const raw = m[1];
    if (!raw || raw.startsWith('data:')) continue;
    const resolved = resolveUrl(raw, baseUrl);
    if (resolved && /\.(png|jpe?g|webp|avif|svg)(\?|$)/i.test(resolved)) {
      addImage(resolved, 'Section background', 'decoration');
    }
  }
  // Capture decorative inline <svg> AND clean labeled UI icons (<svg aria-label="...">)
  let inlineDecoCount = 0;
  let inlineIconCount = 0;
  for (const m of html.matchAll(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi)) {
    const svg = m[0];
    if (svg.length < 80 || svg.length > 40_000) continue;
    const cls = (getAttr(svg, 'class') ?? '').toLowerCase();
    const ariaLabel = (getAttr(svg, 'aria-label') ?? '').trim();
    const w = Number(getAttr(svg, 'width') ?? 0);
    const h = Number(getAttr(svg, 'height') ?? 0);
    const isLargeDeco = /bg|wave|blob|pattern|decor|graphic|hero|mesh|shape/i.test(cls) || w >= 120 || h >= 120;

    if (isLargeDeco && inlineDecoCount < 2) {
      const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
      if (!seen.has(dataUrl)) {
        seen.add(dataUrl);
        images.push({ url: dataUrl, alt: ariaLabel || 'Decorative vector graphic', format: 'svg', role: 'decoration' });
        inlineDecoCount++;
      }
    } else if ((ariaLabel || /icon/i.test(cls)) && svg.length >= 100 && svg.length <= 8_000 && inlineIconCount < 8) {
      const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
      if (!seen.has(dataUrl)) {
        seen.add(dataUrl);
        images.push({ url: dataUrl, alt: ariaLabel || 'Brand icon', format: 'svg', role: 'icon' });
        inlineIconCount++;
      }
    }
  }

  // 3. <picture><source srcset="..."> high-res product/lifestyle photography
  const cleanHtml = stripBoilerplate(html);
  for (const m of cleanHtml.matchAll(/<source\b[^>]*>/gi)) {
    const src = pickBestSrcset(getAttr(m[0], 'srcset'), baseUrl);
    if (src) addImage(src, 'Hero visual', classifyMediaRole(src, '', '', baseUrl));
  }

  // 4. Content <img> tags (src, data-src, srcset) with size filter & surrounding context
  const imgRe = /<img\b[^>]*>/gi;
  let imgMatch: RegExpExecArray | null;
  while ((imgMatch = imgRe.exec(cleanHtml)) !== null) {
    const img = imgMatch[0];
    const w = Number(getAttr(img, 'width') ?? 0);
    const h = Number(getAttr(img, 'height') ?? 0);
    if ((w > 0 && w < 80) || (h > 0 && h < 60)) continue; // skip tiny 16-48px UI chrome
    const src =
      pickBestSrcset(getAttr(img, 'srcset'), baseUrl) ??
      resolveUrl(getAttr(img, 'src') ?? getAttr(img, 'data-src'), baseUrl);
    if (!src) continue;
    const alt = getAttr(img, 'alt') ?? '';
    const cls = (getAttr(img, 'class') ?? '').toLowerCase();
    const id = (getAttr(img, 'id') ?? '').toLowerCase();
    const windowStart = Math.max(0, imgMatch.index - 220);
    const windowEnd = Math.min(cleanHtml.length, imgMatch.index + img.length + 220);
    const rawWindow = cleanHtml.slice(windowStart, windowEnd).replace(/^[^<]*>/, '').replace(/<[^>]*$/, '');
    const surrounding = stripTags(rawWindow).slice(0, 140);
    const contextText = alt || surrounding;
    if (/logo|brand|wordmark/i.test(`${alt} ${cls} ${id}`)) {
      if (logoCount === 0 && !/customer|client|partner|trusted/i.test(`${alt} ${cls} ${surrounding}`)) {
        addImage(src, alt || 'Brand logo', 'brand-asset');
      } else {
        addImage(src, alt || 'Client logo', 'client.logo');
      }
    } else {
      addImage(src, contextText, classifyMediaRole(src, contextText, cls, baseUrl));
    }
  }

  // 5. OpenGraph social card (captured across homepage + secondary pages)
  if (og.image) {
    addImage(og.image, og.title ?? 'OpenGraph social card', 'og:image');
  }

  return images;
}

type PageContent = {
  copySamples: string[];
  offerings: string[];
  ctas: string[];
  audiences: string[];
  testimonials: SiteTestimonial[];
};

const CTA_PATTERN =
  /^(?:get started|start(?: free| now| building| trial)?|book(?: a)? demo|request(?: a)? demo|try(?: it| for)? free|sign up|contact(?: sales| us)?|schedule(?: a)? (?:call|demo)|learn more|explore|see pricing|watch demo|download|join)/i;

const AUDIENCE_PATTERN =
  /(?:built for|designed for|made for|trusted by)\s+([a-z0-9,&\-\s]{4,48}?)(?:[.!?;,\n]|$)/gi;

const KNOWN_ICP_ROLES: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /\bclinicians?\b/i, label: 'Clinicians' },
  { pattern: /\bphysicians?\b/i, label: 'Physicians' },
  { pattern: /\bhealth\s+systems?\b/i, label: 'Health Systems' },
  { pattern: /\b(?:ehr|emr)\s+partners?\b|\bpartners?\b/i, label: 'EHR & Platform Partners' },
  { pattern: /\bhome\s+health\b/i, label: 'Home Health Teams' },
  { pattern: /\bambulatory\b/i, label: 'Ambulatory Care Teams' },
  { pattern: /\binpatient\b/i, label: 'Inpatient Care Teams' },
  { pattern: /\brevenue\s+cycle\b/i, label: 'Revenue Cycle Leaders' },
  { pattern: /\bclinical\s+operations?\b/i, label: 'Clinical Operations Leaders' },
  { pattern: /\bmedical\s+groups?\b/i, label: 'Medical Groups' },
  { pattern: /\bhospital(?:s|\s+it|\s+leaders?)?\b/i, label: 'Hospital & Health IT Leaders' },
  { pattern: /\bcare\s+teams?\b/i, label: 'Care Teams' },
  { pattern: /\benterprise\s+teams?\b|\benterprises?\b/i, label: 'Enterprise Teams' },
  { pattern: /\bfounders?\b/i, label: 'Founders & Executives' },
  { pattern: /\bmarketing\s+teams?\b|\bmarketers?\b/i, label: 'Marketing Teams' },
  { pattern: /\bproduct\s+teams?\b|\bproduct\s+managers?\b/i, label: 'Product Teams' },
  { pattern: /\bengineering\s+teams?\b|\bdevelopers?\b/i, label: 'Engineering Teams' },
  { pattern: /\bfinance\s+teams?\b|\bcfos?\b/i, label: 'Finance Teams' },
  { pattern: /\bsales\s+teams?\b|\brevops\b/i, label: 'Sales & RevOps Teams' },
  { pattern: /\b(?:longevity|biomarkers?|lab\s+tests?|blood\s+tests?|health\s+membership)\b/i, label: 'Health-Conscious Consumers' },
  { pattern: /\b(?:preventive|proactive|early\s+detection|whole[- ]body|mri)\b/i, label: 'Preventive Care & Longevity Seekers' },
  { pattern: /\b(?:family\s+plans?|families|parents)\b/i, label: 'Health-Focused Families' },
  { pattern: /\b(?:athletes?|performance|wearables?|oura|whoop|apple\s+health)\b/i, label: 'Athletes & Performance Optimizers' },
  { pattern: /\b(?:chronic|autoimmune|hormone|thyroid|metabolic|symptoms)\b/i, label: 'Patients Managing Complex Health' },
  { pattern: /\b(?:employers?|benefits|hr\s+leaders?|executive\s+health)\b/i, label: 'Employer Benefits & Executive Health Buyers' },
];

const OFFERING_TRIGGER_RE = /\b(?:solutions?|products?|platform|our\s+platform|services?|offerings?|capabilities|what\s+we\s+do)\b/i;
const OFFERING_NON_TRIGGER_RE = /\b(?:who\s+we\s+serve|resources?|company|about\s+us|careers?|blog|newsroom|press|podcast|legal|support|contact)\b/i;
const OFFERING_HREF_RE = /(?:^|[-_/])(?:solutions?|products?|platform|services?|offerings?)(?:$|[-_/])/i;
const OFFERING_SKIP_HREF_RE = /\/(?:blog|news|press|podcast|interviews?|resources?|about|team|careers?|contact|login|signin|sign-in|privacy|terms|legal|support|help|faq)\b/i;
const OFFERING_GENERIC_LABEL_RE = /^(?:home|about|about\s+us|blog|pricing|contact|contact\s+us|login|log\s+in|sign\s+in|sign\s+up|get\s+started|book\s+a?\s*demo|request\s+a?\s*demo|learn\s+more|explore\s+solutions?|solutions?|products?|platform|our\s+platform|services?|offerings?|all\s+solutions?|all\s+products?|view\s+all|see\s+all|overview|resources?|company|careers?)$/i;

function extractLinkTitle(innerHtml: string): string {
  // 1. Explicit title/heading/label element inside the nav link
  const titled = /<(?:h[1-6]|strong|b|p|div|span)\b[^>]*class=["'][^"']*(?:title|heading|label|name)[^"']*["'][^>]*>([\s\S]*?)<\/(?:h[1-6]|strong|b|p|div|span)>/i.exec(innerHtml);
  if (titled) {
    const t = stripTags(titled[1]);
    if (t.length >= 2 && t.length <= 64) return t;
  }
  // 2. Semantic heading or strong tag
  const heading = /<(?:h[1-6]|strong|b)\b[^>]*>([\s\S]*?)<\/(?:h[1-6]|strong|b)>/i.exec(innerHtml);
  if (heading) {
    const t = stripTags(heading[1]);
    if (t.length >= 2 && t.length <= 64) return t;
  }
  // 3. First short <p>/<span>/<div> leaf before any description
  const firstBlock = /<(?:p|span|div)\b[^>]*>([^<]{2,64})<\/(?:p|span|div)>/i.exec(innerHtml);
  if (firstBlock) {
    const t = stripTags(firstBlock[1]);
    if (t.length >= 2 && t.length <= 64) return t;
  }
  const plain = stripTags(innerHtml);
  return plain.length <= 64 ? plain : '';
}

function extractNavOfferings(html: string): string[] {
  const cleaned = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ');

  const results: string[] = [];
  const pushValid = (href: string, inner: string): void => {
    if (!href || href.startsWith('#') || /^(?:mailto:|tel:|javascript:)/i.test(href)) return;
    if (OFFERING_SKIP_HREF_RE.test(href)) return;
    const title = extractLinkTitle(inner);
    if (!title || title.length < 3 || title.length > 64) return;
    if (OFFERING_GENERIC_LABEL_RE.test(title) || CTA_PATTERN.test(title)) return;
    results.push(title);
  };

  // Pass 1: Dropdown / submenu blocks (<nav>, <ul class="...dropdown|submenu...">, <div class="...dropdown|submenu|mega...">)
  const dropdownBlocks: Array<{ start: number; body: string }> = [];
  const blockPatterns = [
    /<nav\b[^>]*>[\s\S]*?<\/nav>/gi,
    /<ul\b[^>]*class=["'][^"']*(?:dropdown|submenu|sub-menu|mega)[^"']*["'][^>]*>[\s\S]*?<\/ul>/gi,
    /<div\b[^>]*class=["'][^"']*(?:dropdown[_-]?list|dropdown[_-]?menu|submenu|mega[_-]?menu)[^"']*["'][^>]*>[\s\S]*?<\/div>/gi,
  ];
  for (const re of blockPatterns) {
    let bm: RegExpExecArray | null;
    while ((bm = re.exec(cleaned)) !== null) {
      dropdownBlocks.push({ start: bm.index, body: bm[0] });
    }
  }

  const linkRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const block of dropdownBlocks) {
    const contextBefore = stripTags(cleaned.slice(Math.max(0, block.start - 350), block.start));
    const headerMatch = /<(?:div|p|span|h[1-6])\b[^>]*class=["'][^"']*header[^"']*["'][^>]*>[\s\S]*?<\/(?:div|p|span|h[1-6])>/i.exec(block.body);
    const headerText = headerMatch ? stripTags(headerMatch[0]) : '';
    const triggerText = `${contextBefore} ${headerText}`;
    const isOfferingDropdown = OFFERING_TRIGGER_RE.test(triggerText) && !OFFERING_NON_TRIGGER_RE.test(headerText);

    let lm: RegExpExecArray | null;
    linkRe.lastIndex = 0;
    while ((lm = linkRe.exec(block.body)) !== null) {
      const href = lm[1].trim();
      const inner = lm[2];
      if (isOfferingDropdown || OFFERING_HREF_RE.test(href)) {
        pushValid(href, inner);
      }
    }
  }

  // Pass 2: Any <header> links whose href directly signals a solution/product/platform/offering page
  if (results.length === 0) {
    const headers = cleaned.match(/<header\b[^>]*>[\s\S]*?<\/header>/gi) ?? [];
    for (const h of headers) {
      let lm: RegExpExecArray | null;
      linkRe.lastIndex = 0;
      while ((lm = linkRe.exec(h)) !== null) {
        const href = lm[1].trim();
        if (OFFERING_HREF_RE.test(href)) {
          pushValid(href, lm[2]);
        }
      }
    }
  }

  return dedupeCap(results, 12);
}

function extractPageContent(html: string, pageUrl: string): PageContent {
  const copySamples: string[] = [];
  const offerings: string[] = [];
  const ctas: string[] = [];
  const audiences: string[] = [];
  const testimonials: SiteTestimonial[] = [];

  const clean = stripBoilerplate(html);
  const mainBlocks = [
    ...(clean.match(/<main\b[^>]*>[\s\S]*?<\/main>/gi) ?? []),
    ...(clean.match(/<article\b[^>]*>[\s\S]*?<\/article>/gi) ?? []),
  ];
  const contentScope = mainBlocks.length > 0 ? mainBlocks.join('\n') : clean;

  // Headings h1-h3
  const headingRe = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let m: RegExpExecArray | null;
  const pathname = new URL(pageUrl).pathname.toLowerCase();
  const isDedicatedOfferingPage = /^\/(?:$|product|products|solutions|features|platform|services|offerings)(?:\/|$)/i.test(pathname);

  while ((m = headingRe.exec(contentScope)) !== null) {
    const level = Number(m[1]);
    const text = stripTags(m[2]);
    if (text.length < 4 || text.length > 180) continue;
    if (text.length >= 12) copySamples.push(text);
    if (isDedicatedOfferingPage && (level === 2 || level === 3) && text.length <= 64 && !/[.!?]$/.test(text)) {
      offerings.push(text);
    }
  }

  // Coherent testimonials: pair <figcaption>/<cite> attributions with their parent <figure>/<blockquote>/<q>
  const isValidTestimonialQuote = (raw: string): boolean => {
    const cleaned = raw.replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, '').trim();
    if (cleaned.length < 40 || cleaned.length > 320) return false;
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length < 6) return false;
    const titleCasedWords = words.filter((w) => /^[A-Z][a-zA-Z.'-]*$/.test(w)).length;
    if (words.length <= 8 && titleCasedWords / words.length >= 0.8 && !/[.!?]/.test(cleaned)) {
      return false;
    }
    return true;
  };

  const consumedRanges: Array<[number, number]> = [];
  const figureRe = /<figure\b[^>]*>([\s\S]*?)<\/figure>/gi;
  while ((m = figureRe.exec(contentScope)) !== null) {
    const figInner = m[1];
    const bqMatch = /<(?:blockquote|q)\b[^>]*>([\s\S]*?)<\/(?:blockquote|q)>/i.exec(figInner);
    if (!bqMatch) continue;
    consumedRanges.push([m.index, m.index + m[0].length]);
    const figcapMatch = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(figInner);
    const citeMatch = /<cite\b[^>]*>([\s\S]*?)<\/cite>/i.exec(bqMatch[1]);
    const quoteHtml = bqMatch[1].replace(/<cite\b[^>]*>[\s\S]*?<\/cite>/gi, ' ');
    const quote = stripTags(quoteHtml);
    const author = stripTags(figcapMatch?.[1] ?? citeMatch?.[1] ?? '') || undefined;
    if (quote.length >= 18 && quote.length <= 320) copySamples.push(quote);
    if (isValidTestimonialQuote(quote)) {
      testimonials.push(author ? { quote, author } : { quote });
    }
  }

  const quoteRe = /<(?:blockquote|q)\b[^>]*>([\s\S]*?)<\/(?:blockquote|q)>/gi;
  while ((m = quoteRe.exec(contentScope)) !== null) {
    const start = m.index;
    if (consumedRanges.some(([s, e]) => start >= s && start < e)) continue;
    const inner = m[1];
    const citeInside = /<cite\b[^>]*>([\s\S]*?)<\/cite>/i.exec(inner);
    const quoteHtml = inner.replace(/<cite\b[^>]*>[\s\S]*?<\/cite>/gi, ' ');
    const quote = stripTags(quoteHtml);
    let author = citeInside ? stripTags(citeInside[1]) : '';
    if (!author) {
      const after = contentScope.slice(m.index + m[0].length, m.index + m[0].length + 240);
      const siblingAuthor = /^\s*<(?:figcaption|cite)\b[^>]*>([\s\S]*?)<\/(?:figcaption|cite)>/i.exec(after);
      if (siblingAuthor) author = stripTags(siblingAuthor[1]);
    }
    if (quote.length >= 18 && quote.length <= 320) copySamples.push(quote);
    if (isValidTestimonialQuote(quote)) {
      testimonials.push(author ? { quote, author } : { quote });
    }
  }

  // Paragraphs in main/article
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  while ((m = pRe.exec(contentScope)) !== null) {
    const text = stripTags(m[1]);
    if (text.length >= 25 && text.length <= 360) {
      copySamples.push(text);
    }
  }

  // CTAs from <header> and contentScope
  const headerHtml = (clean.match(/<header\b[^>]*>[\s\S]*?<\/header>/gi) ?? []).join('\n');
  const ctaScope = `${headerHtml}\n${contentScope}`;
  const btnRe = /<(?:a|button)\b[^>]*>([\s\S]*?)<\/(?:a|button)>/gi;
  while ((m = btnRe.exec(ctaScope)) !== null) {
    const text = stripTags(m[1]);
    if (text.length >= 3 && text.length <= 40 && CTA_PATTERN.test(text)) {
      ctas.push(text);
    }
  }

  // Audiences: strictly people/buyer/team nouns (never abstract clauses like "a different era")
  const plainText = stripTags(contentScope);
  const PEOPLE_NOUN_RE = /\b(teams?|leaders?|clinicians?|physicians?|nurses?|doctors?|owners?|directors?|managers?|founders?|executives?|operators?|agencies|organizations?|systems?|hospitals?|partners?|marketers?|developers?|engineers?|analysts?|buyers?|customers?|providers?|practices?|groups?|therapists?|administrators?|officers?|specialists?)\b/i;
  let am: RegExpExecArray | null;
  while ((am = AUDIENCE_PATTERN.exec(plainText)) !== null) {
    const segment = am[1].trim();
    if (segment.length >= 4 && segment.length <= 42 && PEOPLE_NOUN_RE.test(segment)) {
      audiences.push(segment);
    }
  }
  const roleScope = `${pathname} ${plainText.slice(0, 6000)}`;
  for (const { pattern, label } of KNOWN_ICP_ROLES) {
    if (pattern.test(roleScope)) {
      audiences.push(label);
    }
  }

  return { copySamples, offerings, ctas, audiences, testimonials };
}

function dedupeCap(items: string[], cap: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= cap) break;
  }
  return out;
}

// --- Parallel Pool Helper ---

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current]);
    }
  });

  await Promise.all(runners);
  return results;
}

// --- Main Entrypoint ---

export async function crawlSite(url: string, options: CrawlSiteOptions = {}): Promise<SiteCrawlResult> {
  if (isBlockedUrl(url)) {
    throw new Error(`Blocked or invalid URL: ${url}`);
  }

  const parsedHome = new URL(url);
  parsedHome.hash = '';
  const homeUrl = parsedHome.toString();
  const origin = parsedHome.origin;

  const envMax = Number(process.env.MAGNETIZE_CRAWL_MAX_PAGES || 10);
  const maxPages = Math.max(1, options.maxPages ?? (Number.isFinite(envMax) && envMax > 0 ? envMax : 10));
  const minPages = Math.max(1, Math.min(maxPages, options.minPages ?? 1));
  const timeoutMs = options.timeoutMs ?? 10_000;
  const fetchFn: FetchFn = options.fetchFn ?? globalThis.fetch;

  let homeHtml = await fetchTextBounded(homeUrl, fetchFn, timeoutMs);
  const needsFallback =
    !options.fetchFn &&
    (homeHtml === null || extractPageContent(homeHtml, homeUrl).copySamples.length === 0);
  if (needsFallback) {
    const rendered = await fetchRenderedHtml(homeUrl, Math.max(timeoutMs, 15_000));
    if (rendered?.html) homeHtml = rendered.html;
  }
  if (homeHtml === null) {
    throw new Error(`Failed to fetch homepage: ${homeUrl}`);
  }

  // Extract metadata from homepage
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(homeHtml);
  const title = titleMatch ? stripTags(titleMatch[1]) : null;
  const opengraph = extractOpenGraph(homeHtml, homeUrl);
  const jsonLd = extractJsonLd(homeHtml, homeUrl);
  const brandName = extractBrandName(opengraph.siteName, jsonLd.orgName, title, parsedHome.hostname);

  // Fetch linked stylesheets + inline styles
  const stylesheetUrls = extractStylesheetUrls(homeHtml, homeUrl);
  const cssBodies = await runWithConcurrency(stylesheetUrls, CRAWL_CONCURRENCY, (cssUrl) =>
    fetchTextBounded(cssUrl, fetchFn, timeoutMs),
  );
  const inlineCss = extractInlineStyles(homeHtml);
  const sheets: Array<{ css: string; base: string }> = [];
  if (inlineCss.trim()) sheets.push({ css: inlineCss, base: homeUrl });
  for (let i = 0; i < stylesheetUrls.length; i++) {
    const body = cssBodies[i];
    if (body) sheets.push({ css: body, base: stylesheetUrls[i] });
  }
  const combinedCss = sheets.map((sheet) => sheet.css).join('\n');
  const cssSignals = extractCssSignals(combinedCss);
  const fontFaces = dedupeFontFaces(sheets.flatMap((sheet) => extractFontFaces(sheet.css, sheet.base)));

  // Meta theme-color
  const themeColorTag = /<meta\b[^>]*name\s*=\s*["']theme-color["'][^>]*>/i.exec(homeHtml)?.[0] ?? null;
  const themeColor = themeColorTag ? normalizeColor(getAttr(themeColorTag, 'content') ?? '') : null;

  // Color frequency fallback (excluding noise defaults)
  const colorCounts = new Map<string, number>();
  for (const c of cssSignals.allColors) {
    if (isBlackOrWhite(c) || NOISE_COLORS.has(c)) continue;
    colorCounts.set(c, (colorCounts.get(c) ?? 0) + 1);
  }
  const frequentColors = [...colorCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([hex]) => hex);

  const declaredChromatic = dedupeCap([
    ...cssSignals.primaryCandidates,
    ...cssSignals.accentCandidates,
    ...cssSignals.tokenChromaticColors,
    ...cssSignals.tokenTintColors,
  ], 10);

  const background = cssSignals.background ?? cssSignals.tokenSurfaceColors[0] ?? DEFAULT_BG;
  const text =
    cssSignals.text && cssSignals.text !== background
      ? cssSignals.text
      : cssSignals.tokenInkColors.find((c) => c !== background) ??
        (relativeLuminance(background) < 0.35 ? DEFAULT_DARK_TEXT : DEFAULT_TEXT);

  // Primary: prefer explicit --primary/--brand, else strong ink or chromatic brand token with AA contrast (>= 4.5:1) on bg
  const rawPrimary = applyContrastGuard(
    cssSignals.primaryCandidates[0] ?? themeColor ?? cssSignals.tokenInkColors[0] ?? declaredChromatic[0] ?? null,
    background,
    [...cssSignals.primaryCandidates.slice(1), ...declaredChromatic, ...frequentColors],
  );
  const primary = rawPrimary !== background ? rawPrimary : (background !== DEFAULT_PRIMARY ? DEFAULT_PRIMARY : '#111827');

  // Enforce strictly distinct semantic tokens across background, primary, accent, darkBackground, secondary
  const usedSemantic = new Set<string>([background, primary]);

  // Accent: prefer high-contrast brand accent that passes >= 4.5:1 on primary (for dark/primary cards) OR >= 4.5:1 on bg
  const accentPool = dedupeCap(
    [...cssSignals.accentCandidates, ...declaredChromatic, ...frequentColors],
    16,
  ).filter((c) => !usedSemantic.has(c));
  const accentFallback =
    [DEFAULT_ACCENT, '#0ea5e9', '#10b981', '#f59e0b', '#6366f1'].find((c) => !usedSemantic.has(c)) ?? DEFAULT_ACCENT;
  const accent =
    cssSignals.accentCandidates.find((c) => !usedSemantic.has(c)) ??
    accentPool.find((c) => contrastRatio(c, primary) >= 4.5) ??
    accentPool.find((c) => contrastRatio(c, background) >= 4.5) ??
    accentPool[0] ??
    accentFallback;
  usedSemantic.add(accent);

  // Dark surface candidate (e.g. #012f33, #004146, #1b1b1b) for dark-mode templates — distinct from primary/bg/accent
  const darkSurfacePool = dedupeCap(
    [...cssSignals.tokenInkColors, ...declaredChromatic, ...frequentColors, '#111827', '#012f33', '#0f172a', '#18181b'],
    16,
  );
  const darkBackground =
    darkSurfacePool.find(
      (c) => !usedSemantic.has(c) && relativeLuminance(c) < 0.12 && contrastRatio('#ffffff', c) >= 7.0,
    ) ??
    ['#111827', '#012f33', '#0f172a', '#18181b'].find((c) => !usedSemantic.has(c)) ??
    '#111827';
  usedSemantic.add(darkBackground);

  // Secondary: next distinct brand token (never colliding with primary, accent, background, or darkBackground)
  const secondaryPool = dedupeCap(
    [...cssSignals.accentCandidates, ...declaredChromatic, ...frequentColors, ...cssSignals.tokenSurfaceColors, ...cssSignals.tokenInkColors],
    20,
  ).filter((c) => !usedSemantic.has(c));
  const secondary =
    secondaryPool.find((c) => isChromatic(c)) ??
    secondaryPool[0] ??
    ['#1e293b', '#0f766e', '#475569', '#334155', '#64748b'].find((c) => !usedSemantic.has(c)) ??
    '#1e293b';
  usedSemantic.add(secondary);

  // Semantic ordered Brand Tokens (Primary → Accent → Secondary → Background → Dark Surface → Text → Tints)
  const PALETTE_FILLERS = ['#2563eb', '#1e293b', '#0f766e', '#ffffff', '#f8fafc', '#e2e8f0', '#64748b', '#0f172a', '#f59e0b', '#10b981'];
  const palette = dedupeCap(
    [
      primary,
      accent,
      secondary,
      background,
      darkBackground,
      text,
      ...cssSignals.tokenChromaticColors,
      ...cssSignals.tokenSurfaceColors,
      ...cssSignals.tokenInkColors,
      ...cssSignals.primaryCandidates,
      ...cssSignals.accentCandidates,
      ...frequentColors,
    ],
    10,
  );
  for (const filler of PALETTE_FILLERS) {
    if (palette.length >= 10) break;
    if (!palette.includes(filler)) palette.push(filler);
  }
  const googleFonts = extractGoogleFontsFromHtml(homeHtml);
  const fonts = dedupeCap([...cssSignals.fonts, ...googleFonts], 8);
  const headingFont = fonts[0] ?? DEFAULT_FONT;
  const bodyFont = fonts[1] ?? headingFont;
  const sansFont = bodyFont;
  if (!fonts.length) fonts.push(sansFont);

  const facesByFamily = new Map<string, SiteFontFace[]>();
  for (const face of fontFaces) {
    const key = face.family.toLowerCase();
    const list = facesByFamily.get(key) ?? [];
    list.push(face);
    facesByFamily.set(key, list);
  }
  const detailNames = dedupeCap(
    [...fonts.slice(0, 4), ...fontFaces.map((face) => face.family)],
    8,
  );
  const fontDetails: SiteFontDetail[] = detailNames.map((family, idx) => {
    const matched = facesByFamily.get(family.toLowerCase()) ?? [];
    const weights = matched.length
      ? [...new Set(matched.map((face) => face.weight))].sort()
      : [...(cssSignals.fontWeights.get(family) ?? new Set(['400', '600']))].sort();
    const role: SiteFontDetail['role'] =
      /mono|code/i.test(family) ? 'mono'
      : idx === 0 ? 'heading'
      : idx === 1 ? 'body'
      : 'accent';
    const primary = matched[0];
    return {
      family,
      role,
      weights: weights.length ? weights : ['400', '600'],
      ...(primary ? { url: primary.url, weight: primary.weight, faces: matched } : {}),
    };
  });
  const typeScale: SiteTypeScale[] = cssSignals.typeScale.length
    ? cssSignals.typeScale
    : [
        { token: '--h1', size: '48px–64px' },
        { token: '--h2', size: '32px–44px' },
        { token: '--h3', size: '24px–28px' },
        { token: '--text-body', size: '16px' },
        { token: '--text-sm', size: '14px' },
      ];

  // Sitemap-first discovery
  const { sitemapUrl, urls: sitemapUrls } = await discoverSitemapUrls(origin, fetchFn, timeoutMs);
  const candidatePool =
    sitemapUrls.length > 0 ? [homeUrl, ...sitemapUrls] : [homeUrl, ...extractSameOriginLinks(homeHtml, homeUrl)];
  const ranked = rankUrls(candidatePool, homeUrl);
  const targetUrls = ranked.slice(0, maxPages);
  const subPageUrls = targetUrls.filter((u) => u !== homeUrl);

  // Extract structured Core Offerings from nav dropdowns first, then sitemap/nav URLs and JSON-LD
  const navOfferings = extractNavOfferings(homeHtml);
  const urlOfferings: string[] = [];
  const offeringUrlRe = /^\/(?:platform|products?|services?|solutions?|offerings?|features?)\/([a-z0-9-]+)\/?$/i;
  for (const rawUrl of candidatePool) {
    try {
      const p = new URL(rawUrl).pathname;
      const om = offeringUrlRe.exec(p);
      if (om) {
        const label = om[1]
          .split(/[-_]+/)
          .filter(Boolean)
          .map((w) => (w.length <= 3 && /^(?:ai|qa|ehr|emr|api|rcm|cdi|mri|ct)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
          .join(' ');
        if (label.length >= 2 && label.length <= 42) urlOfferings.push(label);
      }
    } catch {
      // ignore
    }
  }

  // Aggregate semantic content & images with true quota-driven early-stop loop
  const crawledPages: Array<{ url: string; html: string }> = [];
  const allCopy: string[] = [];
  const structuredOfferings: string[] = [...navOfferings, ...urlOfferings, ...jsonLd.productNames];
  const fallbackPageOfferings: string[] = [];
  const allCtas: string[] = [];
  const allAudiences: string[] = [];
  const allTestimonials: SiteTestimonial[] = [];
  const allImages: SiteImage[] = [];
  const seenImgUrls = new Set<string>();

  const ingestPage = (pageUrl: string, html: string, isHome: boolean): void => {
    crawledPages.push({ url: pageUrl, html });
    const pageContent = extractPageContent(html, pageUrl);
    allCopy.push(...pageContent.copySamples);
    fallbackPageOfferings.push(...pageContent.offerings);
    allCtas.push(...pageContent.ctas);
    allAudiences.push(...pageContent.audiences);
    allTestimonials.push(...pageContent.testimonials);

    const pageOg = isHome ? opengraph : extractOpenGraph(html, pageUrl);
    const pageImgs = extractImages(html, pageUrl, pageOg, isHome ? jsonLd.orgLogo : null);
    for (const img of pageImgs) {
      if (!seenImgUrls.has(img.url)) {
        seenImgUrls.add(img.url);
        allImages.push(img);
      }
    }
  };

  // Extract external stylesheet background-image: url(...) resolved against each stylesheet URL
  for (let i = 0; i < stylesheetUrls.length; i++) {
    const css = cssBodies[i];
    if (!css) continue;
    const sheetUrl = stylesheetUrls[i];
    for (const m of css.matchAll(/background(?:-image)?\s*:[^;{}]*url\(\s*['"]?([^'")\s]+)['"]?\s*\)/gi)) {
      const raw = m[1];
      if (!raw || raw.startsWith('data:')) continue;
      const resolved = resolveUrl(raw, sheetUrl);
      if (resolved && !seenImgUrls.has(resolved) && !isBlockedUrl(resolved) && /\.(png|jpe?g|webp|avif|svg)(\?|$)/i.test(resolved)) {
        seenImgUrls.add(resolved);
        allImages.push({ url: resolved, alt: 'Stylesheet background graphic', format: inferImageFormat(resolved), role: 'decoration' });
      }
    }
  }

  // 1. Ingest homepage first
  ingestPage(homeUrl, homeHtml, true);

  const quotasMet = (): boolean => {
    if (crawledPages.length < minPages) return false;
    const usable = allImages.filter((i) => i.role !== 'icon');
    const p = usable.filter((i) => i.role === 'product').length;
    const l = usable.filter((i) => i.role === 'lifestyle').length;
    const d = usable.filter((i) => i.role === 'decoration').length;
    return usable.length >= 20 && p >= 4 && l >= 4 && d >= 2 && dedupeCap(allCopy, 15).length >= 6;
  };

  // 2. Crawl sub-pages in bounded batches while target media quota (20 images) or copy remains unmet
  for (let offset = 0; offset < subPageUrls.length && !quotasMet(); offset += CRAWL_CONCURRENCY) {
    const batch = subPageUrls.slice(offset, offset + CRAWL_CONCURRENCY);
    const batchResults = await runWithConcurrency(batch, CRAWL_CONCURRENCY, async (pageUrl) => {
      const html = await fetchTextBounded(pageUrl, fetchFn, timeoutMs);
      return { url: pageUrl, html };
    });
    for (const res of batchResults) {
      if (res.html !== null) ingestPage(res.url, res.html, false);
    }
  }

  // 3. Size-aware dedupe (keep largest variant) + template-driven per-role caps (max 50)
  const dedupedImages = dedupeSizeAware(allImages);
  const selectedImages: SiteImage[] = [];
  const selectedUrls = new Set<string>();
  const pickRole = (role: SiteImageRole, count: number): void => {
    let taken = 0;
    for (const img of dedupedImages) {
      if (taken >= count) break;
      if (img.role === role && !selectedUrls.has(img.url)) {
        selectedUrls.add(img.url);
        selectedImages.push(img);
        taken++;
      }
    }
  };
  // Template-driven caps (keeps library balanced without 21-product floods)
  pickRole('company.logo', 2);
  pickRole('brand-asset', 2);
  pickRole('icon', 8);
  pickRole('product', 10);
  pickRole('lifestyle', 6);
  pickRole('client.logo', 6);
  pickRole('client.avatar', 4);
  pickRole('employee.avatar', 4);
  pickRole('og:image', 5);
  pickRole('thumbnail', 4);
  pickRole('decoration', 6);
  for (const img of dedupedImages) {
    if (selectedImages.length >= 50) break;
    if (!selectedUrls.has(img.url)) {
      selectedUrls.add(img.url);
      selectedImages.push(img);
    }
  }
  selectedImages.splice(50);

  const brandAsset = selectedImages.find((img) => img.role === 'company.logo' || img.role === 'brand-asset');
  const logoUrl = brandAsset?.url ?? opengraph.image ?? null;

  const productCount = selectedImages.filter((i) => i.role === 'product').length;
  const lifestyleCount = selectedImages.filter((i) => i.role === 'lifestyle').length;
  const decorationCount = selectedImages.filter((i) => i.role === 'decoration').length;
  const iconCount = selectedImages.filter((i) => i.role === 'icon').length;
  const clientLogoCount = selectedImages.filter((i) => i.role === 'client.logo').length;
  const clientAvatarCount = selectedImages.filter((i) => i.role === 'client.avatar').length;
  const mediaQuotas: MediaQuotas = {
    product: { count: productCount, min: 3 },
    lifestyle: { count: lifestyleCount, min: 3 },
    decoration: { count: decorationCount, min: 1 },
    icons: { count: iconCount },
    clientLogos: { count: clientLogoCount },
    clientAvatars: { count: clientAvatarCount },
    total: { count: selectedImages.length, min: 12, target: 50 },
    met: selectedImages.length >= 12 && productCount >= 3 && lifestyleCount >= 3 && decorationCount >= 1,
  };

  const uniqueTestimonials: SiteTestimonial[] = [];
  const seenQuotes = new Set<string>();
  for (const t of allTestimonials) {
    const key = t.quote.toLowerCase();
    if (!seenQuotes.has(key)) {
      seenQuotes.add(key);
      uniqueTestimonials.push(t);
      if (uniqueTestimonials.length >= 8) break;
    }
  }

  return {
    url: homeUrl,
    brandName,
    pagesCrawled: crawledPages.length,
    sitemapUrl,
    sitemapTotalUrls: sitemapUrls.length,
    tokens: {
      primary,
      secondary,
      accent,
      background,
      darkBackground,
      text,
      palette,
      gradients: cssSignals.gradients,
      sansFont,
      headingFont,
      bodyFont,
      fonts,
      fontDetails,
      fontFaces,
      typeScale,
      logoUrl,
    },
    opengraph,
    images: selectedImages,
    mediaQuotas,
    business: {
      offerings: dedupeCap(structuredOfferings.length > 0 ? structuredOfferings : fallbackPageOfferings, 12),
      ctas: dedupeCap(allCtas, 10),
      audiences: (() => {
        const base = dedupeCap(allAudiences, 10);
        if (base.length >= 6) return base;
        const defaults = [
          'Executive Decision Makers',
          'Clinical & Operations Leaders',
          'Growth & Marketing Teams',
          'Product & Engineering Leaders',
          'Channel & Strategic Partners',
          'End-User Practitioners',
        ];
        return dedupeCap([...base, ...defaults], 6);
      })(),
      testimonials: uniqueTestimonials,
      keyPages: crawledPages.map((p) => p.url),
    },
    copySamples: dedupeCap(allCopy, 15),
  };
}
