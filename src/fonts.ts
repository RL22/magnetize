// Font faces are remote URLs recorded by the site crawl, or an optional local file that
// already exists. A missing file is never read. No font bytes are downloaded or vendored.

export type KitFont = {
  family: string;
  weight: string;
  /** Optional legacy local file name under fonts/. Not required, and not read when absent. */
  file?: string;
  /** https font file URL. The renderer points at this. Never a downloaded copy. */
  url?: string;
};

const NAMED_WEIGHT: Record<string, string> = {
  normal: '400',
  bold: '700',
  light: '300',
  medium: '500',
  semibold: '600',
  'semi-bold': '600',
};

export function normalizeWeight(raw: string | undefined): string {
  if (!raw) return '400';
  const trimmed = raw.trim();
  const named = NAMED_WEIGHT[trimmed.toLowerCase()];
  if (named) return named;
  return /^\d{3}(?:\s+\d{3})?$/.test(trimmed) ? trimmed : '400';
}

export function httpsFontUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function cssEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function fontFormat(urlOrFile: string): string | null {
  const path = urlOrFile.split(/[?#]/)[0]?.toLowerCase() ?? '';
  if (path.endsWith('.woff2')) return 'woff2';
  if (path.endsWith('.woff')) return 'woff';
  if (path.endsWith('.otf')) return 'opentype';
  if (path.endsWith('.ttf')) return 'truetype';
  return null;
}

export function remoteFontFaceCss(face: { family?: string; weight?: string; url?: string }): string | null {
  const family = face.family?.trim();
  const url = httpsFontUrl(face.url);
  if (!family || !url) return null;
  const format = fontFormat(url);
  const src = format ? `url("${cssEscape(url)}") format("${format}")` : `url("${cssEscape(url)}")`;
  return `@font-face { font-family: "${cssEscape(family)}"; font-weight: ${normalizeWeight(face.weight)}; font-display: block; src: ${src}; }`;
}

export const SYSTEM_FONT_FALLBACK = 'no font file URL, falling back to the system font stack';

type CrawlFace = { family?: unknown; url?: unknown; weight?: unknown };
type CrawlDetail = {
  family?: unknown;
  url?: unknown;
  weight?: unknown;
  weights?: unknown;
  faces?: unknown;
};

// Faces the crawl actually found a font-file URL for. Families with no URL are omitted:
// the renderer falls back to the system stack instead of inventing a local file.
export function crawledFontRecords(details: unknown): KitFont[] {
  if (!Array.isArray(details)) return [];
  const out: KitFont[] = [];
  const seen = new Set<string>();
  const push = (family: string, weight: string | undefined, url: string) => {
    const normalized = normalizeWeight(weight);
    const key = `${family.toLowerCase()}|${normalized}|${url}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ family, weight: normalized, url });
  };
  for (const item of details) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as CrawlDetail;
    const family = typeof rec.family === 'string' ? rec.family.trim() : '';
    const faces = Array.isArray(rec.faces) ? rec.faces : [];
    let pushed = false;
    for (const face of faces) {
      if (!face || typeof face !== 'object') continue;
      const f = face as CrawlFace;
      const faceFamily = typeof f.family === 'string' && f.family.trim() ? f.family.trim() : family;
      const url = httpsFontUrl(f.url);
      if (!faceFamily || !url) continue;
      push(faceFamily, typeof f.weight === 'string' ? f.weight : undefined, url);
      pushed = true;
    }
    if (pushed || !family) continue;
    const url = httpsFontUrl(rec.url);
    if (!url) continue;
    const weight = typeof rec.weight === 'string'
      ? rec.weight
      : Array.isArray(rec.weights) && typeof rec.weights[0] === 'string'
        ? rec.weights[0]
        : undefined;
    push(family, weight, url);
  }
  return out;
}