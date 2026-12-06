// Local filesystem brand crawler for Magnetize.
// Deterministically scans a local brand directory (guides, fonts, logos, icons, screenshots,
// client assets, CSS/JSON design tokens, and agency templates) within strict path-traversal
// boundaries and returns a SiteCrawlResult-compatible FsCrawlResult for /onboarding.

import { readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readGuide, type GuideKind } from './kit-guide';
import {
  applyContrastGuard,
  normalizeColor,
  type MediaQuotas,
  type SiteBusinessContext,
  type SiteCrawlResult,
  type SiteGradient,
  type SiteImage,
  type SiteImageRole,
  type SiteOpenGraph,
  type SiteTestimonial,
  type SiteTokens,
} from './site-crawler';

export type FsCrawlOptions = {
  /** Maximum subdirectory depth relative to rootDir (default: 5). */
  maxDepth?: number;
  /** Maximum total files scanned before stopping (default: 500). */
  maxFiles?: number;
  /** Maximum single-file size in bytes (default: 15 MB). */
  maxFileBytes?: number;
  /** Maximum classified visual assets returned (default: 50). */
  maxAssets?: number;
  /** Optional explicit brand name override. */
  brandName?: string;
};

export type LocalVisualAsset = {
  relativePath: string;
  absolutePath: string;
  format: string;
  role: SiteImageRole;
  alt: string;
  sizeBytes: number;
};

export type LocalFontAsset = {
  relativePath: string;
  absolutePath: string;
  format: 'woff2' | 'woff' | 'ttf' | 'otf';
  family: string;
  weight?: number;
  style?: 'normal' | 'italic';
  sizeBytes: number;
};

export type LocalGuideFile = {
  relativePath: string;
  absolutePath: string;
  kind: GuideKind;
  chars: number;
  title: string | null;
};

export type LocalTokenFile = {
  relativePath: string;
  absolutePath: string;
  format: 'css' | 'json';
  colorsFound: number;
  fontsFound: number;
};

export type LocalTemplateCandidate = {
  relativePath: string;
  absolutePath: string;
  format: 'fig' | 'html' | 'pdf' | 'svg';
  reason: 'in-templates-dir' | 'figma-design-file';
};

export type FsSkippedSummary = {
  symlinkEscapes: number;
  brokenSymlinks: number;
  hiddenOrIgnored: number;
  oversizedFiles: number;
  maxDepthSkipped: number;
  maxFilesTruncated: boolean;
};

export type FsCrawlResult = SiteCrawlResult & {
  source: 'filesystem';
  rootDir: string;
  filesScanned: number;
  skipped: FsSkippedSummary;
  localAssets: LocalVisualAsset[];
  fontFiles: LocalFontAsset[];
  guideFiles: LocalGuideFile[];
  tokenFiles: LocalTokenFile[];
  templateCandidates: LocalTemplateCandidate[];
};

const DEFAULT_MAX_DEPTH = 5;
const DEFAULT_MAX_FILES = 500;
const DEFAULT_MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
const DEFAULT_MAX_ASSETS = 50;

const DEFAULT_PRIMARY = '#2563eb';
const DEFAULT_ACCENT = '#0ea5e9';
const DEFAULT_BG = '#ffffff';
const DEFAULT_TEXT = '#111827';
const DEFAULT_DARK_TEXT = '#f9fafb';
const DEFAULT_FONT = 'Inter';

const SKIP_ENTRY_NAMES = new Set(['node_modules', '.git', '.DS_Store']);

const VISUAL_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif']);
const FONT_EXTENSIONS = new Set(['.woff2', '.woff', '.ttf', '.otf']);
const GUIDE_EXTENSIONS = new Set(['.pdf', '.md', '.txt']);
const TEMPLATE_EXTENSIONS = new Set(['.fig', '.html', '.htm', '.pdf', '.svg']);

const TEMPLATE_DIR_RE = /^(?:templates?|agency[-_]?templates?|decks?|collateral)$/i;
const TOKEN_JSON_FILENAME_RE = /^(?:tokens|design[-_]?tokens|brand[-_]?tokens|theme)\.json$/i;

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

const CTA_PATTERN =
  /^(?:get started|start(?: free| now| building| trial)?|book(?: a)? demo|request(?: a)? demo|try(?: it| for)? free|sign up|contact(?: sales| us)?|schedule(?: a)? (?:call|demo)|learn more|explore|see pricing|watch demo|download|join)/i;

const AUDIENCE_PATTERN =
  /(?:built for|designed for|made for|trusted by|target audience\s*:|icp\s*:)\s*([a-z0-9,&/\-\s]{4,56}?)(?:[.!?;,\n]|$)/gi;

const PEOPLE_NOUN_RE =
  /\b(teams?|leaders?|clinicians?|physicians?|nurses?|doctors?|owners?|directors?|managers?|founders?|executives?|operators?|agencies|organizations?|systems?|hospitals?|partners?|marketers?|developers?|engineers?|analysts?|buyers?|customers?|providers?|practices?|groups?|therapists?|administrators?|officers?|specialists?|designers?|architects?|cios?|ctos?|cfos?|cmos?|vps?)\b/i;

const KNOWN_ICP_ROLES: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /\bclinicians?\b/i, label: 'Clinicians' },
  { pattern: /\bphysicians?\b/i, label: 'Physicians' },
  { pattern: /\bhealth\s+systems?\b/i, label: 'Health Systems' },
  { pattern: /\b(?:ehr|emr)\s+partners?\b/i, label: 'EHR & Platform Partners' },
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
  { pattern: /\bdesign\s+teams?\b|\bdesigners?\b/i, label: 'Design Teams' },
  { pattern: /\bsaas\s+teams?\b|\bsaas\s+companies\b/i, label: 'SaaS Teams' },
];

type DiscoveredFile = {
  absolutePath: string;
  relativePath: string;
  ext: string;
  sizeBytes: number;
};

type TokenAccumulator = {
  primaryCandidates: string[];
  secondaryCandidates: string[];
  accentCandidates: string[];
  tokenChromaticColors: string[];
  tokenTintColors: string[];
  tokenSurfaceColors: string[];
  tokenInkColors: string[];
  darkBgCandidates: string[];
  gradients: SiteGradient[];
  background: string | null;
  text: string | null;
  headingFonts: string[];
  bodyFonts: string[];
  fonts: string[];
  allColors: string[];
  brandNameHint: string | null;
};

// --- Color & Utility Helpers ---

function isBlackOrWhite(hex: string): boolean {
  const norm = hex.toLowerCase();
  return norm === '#ffffff' || norm === '#000000';
}

function isChromatic(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return Math.max(r, g, b) - Math.min(r, g, b) >= 28;
}

function relativeLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const toKeel = (c: number): number =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * toKeel(r) + 0.7152 * toKeel(g) + 0.0722 * toKeel(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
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

function cleanFontName(raw: string): string | null {
  for (const part of raw.split(',')) {
    const cleaned = part.replace(/["']/g, '').trim();
    if (!cleaned || /^var\(/i.test(cleaned)) continue;
    if (GENERIC_FONTS.has(cleaned.toLowerCase())) continue;
    if (/\s+fallback$/i.test(cleaned)) continue;
    if (/^\d/.test(cleaned) || cleaned.length > 60) continue;
    if (/^(?:none|auto|normal|italic|bold|\d+px|\d+rem|\d+em)$/i.test(cleaned)) continue;
    return cleaned;
  }
  return null;
}

function titleCaseName(raw: string): string {
  return raw
    .replace(/\.[^.]+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function normalizePosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function isWithinRoot(canonicalRoot: string, targetRealPath: string): boolean {
  const rel = relative(canonicalRoot, targetRealPath);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

// --- Node 1: Safe Directory Walker ---

function walkSafeDirectory(
  canonicalRoot: string,
  maxDepth: number,
  maxFiles: number,
  maxFileBytes: number,
): { files: DiscoveredFile[]; skipped: FsSkippedSummary } {
  const files: DiscoveredFile[] = [];
  const skipped: FsSkippedSummary = {
    symlinkEscapes: 0,
    brokenSymlinks: 0,
    hiddenOrIgnored: 0,
    oversizedFiles: 0,
    maxDepthSkipped: 0,
    maxFilesTruncated: false,
  };

  const visitedDirs = new Set<string>([canonicalRoot]);

  const walk = (dirPath: string, depth: number): void => {
    if (files.length >= maxFiles) {
      skipped.maxFilesTruncated = true;
      return;
    }

    let entries;
    try {
      entries = readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (files.length >= maxFiles) {
        skipped.maxFilesTruncated = true;
        return;
      }

      if (SKIP_ENTRY_NAMES.has(entry.name) || entry.name.startsWith('.')) {
        skipped.hiddenOrIgnored++;
        continue;
      }

      const fullPath = join(dirPath, entry.name);

      let resolvedPath: string;
      try {
        resolvedPath = realpathSync(fullPath);
      } catch {
        skipped.brokenSymlinks++;
        continue;
      }

      if (!isWithinRoot(canonicalRoot, resolvedPath)) {
        skipped.symlinkEscapes++;
        continue;
      }

      let st;
      try {
        st = statSync(resolvedPath);
      } catch {
        continue;
      }

      if (st.isDirectory()) {
        if (visitedDirs.has(resolvedPath)) continue;
        if (depth >= maxDepth) {
          skipped.maxDepthSkipped++;
          continue;
        }
        visitedDirs.add(resolvedPath);
        walk(resolvedPath, depth + 1);
      } else if (st.isFile()) {
        if (st.size > maxFileBytes) {
          skipped.oversizedFiles++;
          continue;
        }
        const relPath = normalizePosixPath(relative(canonicalRoot, fullPath));
        files.push({
          absolutePath: resolvedPath,
          relativePath: relPath,
          ext: extname(entry.name).toLowerCase(),
          sizeBytes: st.size,
        });
      }
    }
  };

  walk(canonicalRoot, 0);
  return { files, skipped };
}

// --- Node 3a: Visual Asset Classification ---

export function classifyLocalImageRole(relativePath: string): SiteImageRole {
  const norm = normalizePosixPath(relativePath).toLowerCase();
  const segments = norm.split('/');
  const fileName = segments[segments.length - 1] ?? norm;
  const stem = fileName.replace(/\.[^.]+$/, '');
  const dirPath = segments.slice(0, -1).join('/');

  // 1. Client avatars / headshots / portraits
  if (
    /(?:^|\/)(?:avatars?|headshots?|portraits?|testimonials?|authors?|team|founders?)(?:\/|$)/.test(dirPath) ||
    /(?:^|[-_])(avatar|headshot|portrait|testimonial|author|founder|ceo|doctor|clinician|nurse|profile)(?:$|[-_])/.test(stem)
  ) {
    return 'client.avatar';
  }

  // 2. Client / customer / partner logos
  if (
    /(?:^|\/)(?:client[-_]?logos?|customer[-_]?logos?|partner[-_]?logos?|logo[-_]?(?:wall|bar|strip|grid)|clients?|customers?|partners?)(?:\/|$)/.test(dirPath) ||
    /(?:client|customer|partner|trust)[-_]?logo|logo[-_]?(?:wall|bar|strip|grid)/.test(stem)
  ) {
    return 'client.logo';
  }

  // 3. Brand logos / wordmarks / brandmarks
  if (
    /(?:^|\/)(?:logos?|brand[-_]?assets?|brandmark|wordmark|identity)(?:\/|$)/.test(dirPath) ||
    /(?:^|[-_])(logo|wordmark|brandmark|logomark|logotype|brand[-_]?mark|brand[-_]?logo)(?:$|[-_])/.test(stem)
  ) {
    return 'brand-asset';
  }

  // 4. Icons / glyphs
  if (
    /(?:^|\/)(?:icons?|glyphs?|pictograms?|symbols?)(?:\/|$)/.test(dirPath) ||
    /(?:^|[-_])(icon|glyph|pictogram|badge)(?:$|[-_])/.test(stem)
  ) {
    return 'icon';
  }

  // 5. Blog tiles / editorial thumbnails
  if (
    /(?:^|\/)(?:blog|articles?|insights?|news|editorial|thumbnails?)(?:\/|$)/.test(dirPath) ||
    /(?:^|[-_])(blog|article|insight|tile|thumbnail|og[-_]?image|social[-_]?card)(?:$|[-_])/.test(stem)
  ) {
    return 'blog-tile';
  }

  // 6. Decorations / backgrounds / patterns
  if (
    /(?:^|\/)(?:decor|decorations?|backgrounds?|bg|patterns?|textures?|abstract|shapes?|waves?|gradients?)(?:\/|$)/.test(dirPath) ||
    /(?:^|[-_])(bg|background|pattern|wave|mesh|gradient|blur|blob|shape|grid|decor|decoration|texture|abstract)(?:$|[-_])/.test(stem)
  ) {
    return 'decoration';
  }

  // 7. Product screenshots / UI / mockups
  if (
    /(?:^|\/)(?:products?|screenshots?|screens?|ui|app|dashboards?|mockups?|platform|demos?|workflows?)(?:\/|$)/.test(dirPath) ||
    /(?:^|[-_])(product|screenshot|screen|dashboard|app|ui|interface|workflow|chart|analytics|mobile|desktop|device|demo|mockup)(?:$|[-_])/.test(stem)
  ) {
    return 'product';
  }

  // 8. Default fallback: lifestyle photography
  return 'lifestyle';
}

function selectBalancedVisualAssets(
  allAssets: LocalVisualAsset[],
  maxAssets: number,
): LocalVisualAsset[] {
  const selected: LocalVisualAsset[] = [];
  const seen = new Set<string>();

  const pickRole = (role: SiteImageRole, count: number): void => {
    let taken = 0;
    for (const asset of allAssets) {
      if (taken >= count || selected.length >= maxAssets) break;
      if (asset.role === role && !seen.has(asset.relativePath)) {
        seen.add(asset.relativePath);
        selected.push(asset);
        taken++;
      }
    }
  };

  pickRole('brand-asset', 4);
  pickRole('product', 12);
  pickRole('lifestyle', 8);
  pickRole('decoration', 4);
  pickRole('icon', 8);
  pickRole('client.logo', 6);
  pickRole('client.avatar', 4);
  pickRole('blog-tile', 4);

  for (const asset of allAssets) {
    if (selected.length >= maxAssets) break;
    if (!seen.has(asset.relativePath)) {
      seen.add(asset.relativePath);
      selected.push(asset);
    }
  }

  return selected.slice(0, maxAssets);
}

// --- Node 3b: Font File Detection ---

const FONT_WEIGHT_MAP: ReadonlyArray<{ pattern: RegExp; weight: number }> = [
  { pattern: /(?:^|[-_])(?:thin|hairline|100)(?:$|[-_]|italic|oblique)/i, weight: 100 },
  { pattern: /(?:^|[-_])(?:extralight|ultralight|extra[-_]?light|200)(?:$|[-_]|italic|oblique)/i, weight: 200 },
  { pattern: /(?:^|[-_])(?:light|300)(?:$|[-_]|italic|oblique)/i, weight: 300 },
  { pattern: /(?:^|[-_])(?:regular|normal|book|roman|400)(?:$|[-_]|italic|oblique)/i, weight: 400 },
  { pattern: /(?:^|[-_])(?:medium|500)(?:$|[-_]|italic|oblique)/i, weight: 500 },
  { pattern: /(?:^|[-_])(?:semibold|demibold|semi[-_]?bold|600)(?:$|[-_]|italic|oblique)/i, weight: 600 },
  { pattern: /(?:^|[-_])(?:extrabold|ultrabold|extra[-_]?bold|800)(?:$|[-_]|italic|oblique)/i, weight: 800 },
  { pattern: /(?:^|[-_])(?:black|heavy|900)(?:$|[-_]|italic|oblique)/i, weight: 900 },
  { pattern: /(?:^|[-_])(?:bold|700)(?:$|[-_]|italic|oblique)/i, weight: 700 },
];

const FONT_SUFFIX_STRIP_RE =
  /(?:[-_](?:(?:thin|hairline|extralight|ultralight|extra[-_]?light|light|regular|normal|book|roman|medium|semibold|demibold|semi[-_]?bold|extrabold|ultrabold|extra[-_]?bold|bold|black|heavy)(?:italic|oblique)?|italic|oblique|variable|vf|webfont|\d{3}))+$/i;

function extractFontAsset(file: DiscoveredFile): LocalFontAsset {
  const format = file.ext.slice(1) as LocalFontAsset['format'];
  const stem = basename(file.relativePath, file.ext);

  let weight: number | undefined;
  for (const entry of FONT_WEIGHT_MAP) {
    if (entry.pattern.test(stem)) {
      weight = entry.weight;
      break;
    }
  }
  const style: 'normal' | 'italic' = /italic|oblique/i.test(stem) ? 'italic' : 'normal';

  const stripped = stem.replace(FONT_SUFFIX_STRIP_RE, '');
  const familyRaw = stripped
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const family = familyRaw || titleCaseName(stem) || 'Custom Font';

  return {
    relativePath: file.relativePath,
    absolutePath: file.absolutePath,
    format,
    family,
    weight,
    style,
    sizeBytes: file.sizeBytes,
  };
}

// --- Node 3c: CSS & JSON Token Extraction ---

function createTokenAccumulator(): TokenAccumulator {
  return {
    primaryCandidates: [],
    secondaryCandidates: [],
    accentCandidates: [],
    tokenChromaticColors: [],
    tokenTintColors: [],
    tokenSurfaceColors: [],
    tokenInkColors: [],
    darkBgCandidates: [],
    gradients: [],
    background: null,
    text: null,
    headingFonts: [],
    bodyFonts: [],
    fonts: [],
    allColors: [],
    brandNameHint: null,
  };
}

function addGradient(acc: TokenAccumulator, kind: string, args: string): void {
  if (acc.gradients.length >= 6) return;
  const full = `${kind.toLowerCase()}-gradient(${args.trim()})`;
  if (/var\(/i.test(full)) return;
  if (acc.gradients.some((g) => g.css === full)) return;
  const useCase =
    kind.toLowerCase() === 'conic'
      ? 'Stat Ring / Accent Border'
      : kind.toLowerCase() === 'radial'
        ? 'Ambient Glow / Hero Wash'
        : 'Surface / Section Gradient';
  acc.gradients.push({ css: full, useCase });
}

function classifyTokenColor(acc: TokenAccumulator, keyName: string, color: string): void {
  const name = keyName.toLowerCase();
  const isSemanticError = /(?:error|danger|alert|warning|invalid|destructive)/i.test(name);

  if (/(?:dark[-_]?bg|dark[-_]?background|dark[-_]?surface|surface[-_]?dark)/.test(name)) {
    acc.darkBgCandidates.push(color);
  } else if (/(?:^|[-_./])(primary|brand|main|theme)(?:$|[-_./])/.test(name)) {
    acc.primaryCandidates.push(color);
  } else if (/(?:^|[-_./])(secondary)(?:$|[-_./])/.test(name)) {
    acc.secondaryCandidates.push(color);
  } else if (/(?:^|[-_./])(accent|highlight|cta)(?:$|[-_./])/.test(name)) {
    acc.accentCandidates.push(color);
  } else if (/(?:^|[-_./])(bg|background|surface|canvas|offwhite|off-white|cream)(?:$|[-_./])/.test(name)) {
    acc.tokenSurfaceColors.push(color);
    if (!acc.background && /(?:bg|background|surface|canvas)/.test(name) && relativeLuminance(color) > 0.5) {
      acc.background = color;
    } else if (!acc.background && /(?:bg|background|surface|canvas)/.test(name)) {
      acc.background = color;
    }
  } else if (/(?:^|[-_./])(text|foreground|fg|ink|black)(?:$|[-_./])/.test(name)) {
    acc.tokenInkColors.push(color);
    if (!acc.text && relativeLuminance(color) < 0.25) {
      acc.text = color;
    }
  } else if (!isSemanticError) {
    if (isChromatic(color)) {
      const isLikelyStatusRed = /(?:^|[-_./])(red|rose|crimson)(?:$|[-_./])/.test(name);
      if (!isLikelyStatusRed) {
        acc.tokenChromaticColors.push(color);
      } else {
        acc.tokenTintColors.push(color);
      }
    } else if (relativeLuminance(color) > 0.85) {
      acc.tokenSurfaceColors.push(color);
    } else if (relativeLuminance(color) < 0.15) {
      acc.tokenInkColors.push(color);
    }
  }

  if (!NOISE_COLORS.has(color)) {
    acc.allColors.push(color);
  }
}

function classifyTokenFont(acc: TokenAccumulator, keyName: string, rawVal: string): number {
  const name = keyName.toLowerCase();
  if (/mono|code|size|weight|height|spacing|tracking|leading/i.test(name)) return 0;
  const family = cleanFontName(rawVal);
  if (!family) return 0;

  if (/heading|display|title|serif/i.test(name)) {
    acc.headingFonts.push(family);
  } else if (/body|sans|base|text/i.test(name)) {
    acc.bodyFonts.push(family);
  }
  acc.fonts.push(family);
  return 1;
}

function ingestCssTokens(cssText: string, acc: TokenAccumulator): { colorsFound: number; fontsFound: number } {
  let colorsFound = 0;
  let fontsFound = 0;
  let m: RegExpExecArray | null;

  // 1. @font-face declarations
  const fontFaceRe = /@font-face\s*\{[^}]*font-family\s*:\s*["']?([^;"'}\n]+)["']?/gi;
  while ((m = fontFaceRe.exec(cssText)) !== null) {
    const family = cleanFontName(m[1]);
    if (family) {
      acc.fonts.push(family);
      fontsFound++;
    }
  }

  // 2. CSS custom properties
  const varRe = /--([a-z0-9_-]+)\s*:\s*([^;}{]+)/gi;
  while ((m = varRe.exec(cssText)) !== null) {
    const name = m[1];
    const val = m[2].trim();
    const color = normalizeColor(val);
    if (color) {
      classifyTokenColor(acc, name, color);
      colorsFound++;
    } else if (/font/i.test(name)) {
      fontsFound += classifyTokenFont(acc, name, val);
    }
  }

  // 3. Heading rules (h1, h2, h3) for heading font
  const headingBlockRe = /(?:^|[}\s,])h[1-3](?:\s*,\s*h[1-3])*\s*\{([^}]+)\}/gi;
  while ((m = headingBlockRe.exec(cssText)) !== null) {
    const fontMatch = /font-family\s*:\s*([^;]+)/i.exec(m[1]);
    if (fontMatch) {
      const family = cleanFontName(fontMatch[1]);
      if (family) {
        acc.headingFonts.push(family);
        acc.fonts.push(family);
        fontsFound++;
      }
    }
  }

  // 4. body/html rules
  const bodyBlockRe = /(?:^|[}\s])(?:body|html)\s*\{([^}]+)\}/gi;
  while ((m = bodyBlockRe.exec(cssText)) !== null) {
    const block = m[1];
    if (!acc.background) {
      const bgMatch = /background(?:-color)?\s*:\s*([^;]+)/i.exec(block);
      if (bgMatch) {
        const c = normalizeColor(bgMatch[1]);
        if (c) {
          acc.background = c;
          colorsFound++;
        }
      }
    }
    if (!acc.text) {
      const colorMatch = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(block);
      if (colorMatch) {
        const c = normalizeColor(colorMatch[1]);
        if (c) {
          acc.text = c;
          colorsFound++;
        }
      }
    }
    const fontMatch = /font-family\s*:\s*([^;]+)/i.exec(block);
    if (fontMatch) {
      const family = cleanFontName(fontMatch[1]);
      if (family) {
        acc.bodyFonts.push(family);
        acc.fonts.push(family);
        fontsFound++;
      }
    }
  }

  // 5. CSS gradients
  const gradRe = /(linear|radial|conic)-gradient\(([^;{}]{10,220})\)/gi;
  while ((m = gradRe.exec(cssText)) !== null) {
    addGradient(acc, m[1], m[2]);
  }

  // 6. General hex fallback
  const hexRe = /#([0-9a-fA-F]{6})\b/g;
  while ((m = hexRe.exec(cssText)) !== null) {
    const hex = `#${m[1].toLowerCase()}`;
    if (!NOISE_COLORS.has(hex)) {
      acc.allColors.push(hex);
      colorsFound++;
    }
  }

  return { colorsFound, fontsFound };
}

function ingestJsonTokens(jsonText: string, acc: TokenAccumulator): { colorsFound: number; fontsFound: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { colorsFound: 0, fontsFound: 0 };
  }

  let colorsFound = 0;
  let fontsFound = 0;

  const visit = (node: unknown, pathParts: string[]): void => {
    if (node === null || node === undefined) return;

    if (typeof node === 'string') {
      const keyPath = pathParts.join('.');
      const leafKey = pathParts[pathParts.length - 1]?.toLowerCase() ?? '';
      if (!acc.brandNameHint && /^(?:brand\.?name|brandname|name)$/i.test(keyPath) && node.trim().length >= 2 && node.trim().length <= 60) {
        acc.brandNameHint = node.trim();
        return;
      }

      const gradMatch = /^(linear|radial|conic)-gradient\(([^;{}]{10,220})\)$/i.exec(node.trim());
      if (gradMatch) {
        addGradient(acc, gradMatch[1], gradMatch[2]);
        return;
      }

      const color = normalizeColor(node);
      if (color) {
        classifyTokenColor(acc, keyPath, color);
        colorsFound++;
        return;
      }

      if (/font|typography|typeface/i.test(keyPath) || /heading|display|body|sans/i.test(leafKey)) {
        fontsFound += classifyTokenFont(acc, keyPath, node);
      }
      return;
    }

    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item, pathParts);
      }
      return;
    }

    if (typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      // W3C Design Tokens ($value / $type) or Style Dictionary (value / type)
      const tokenVal = obj.$value ?? obj.value;
      if (typeof tokenVal === 'string') {
        const tokenType = String(obj.$type ?? obj.type ?? '').toLowerCase();
        const effectivePath = tokenType ? [...pathParts, tokenType] : pathParts;
        visit(tokenVal, effectivePath);
        return;
      }

      for (const [k, v] of Object.entries(obj)) {
        if (k.startsWith('$')) continue;
        visit(v, [...pathParts, k]);
      }
    }
  };

  visit(parsed, []);
  return { colorsFound, fontsFound };
}

// --- Node 3d: Guide Text Content, Token, Testimonial & ICP Mining ---

type GuideExtraction = {
  title: string | null;
  copySamples: string[];
  offerings: string[];
  ctas: string[];
  audiences: string[];
  testimonials: SiteTestimonial[];
};

function mineGuideText(text: string, acc: TokenAccumulator): GuideExtraction {
  const copySamples: string[] = [];
  const offerings: string[] = [];
  const ctas: string[] = [];
  const audiences: string[] = [];
  const testimonials: SiteTestimonial[] = [];

  let title: string | null = null;
  let currentSection = '';
  let inCodeBlock = false;

  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock || !line) continue;

    // Markdown headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].replace(/[*_`]/g, '').trim();
      if (level === 1 && !title && headingText.length >= 2 && headingText.length <= 100) {
        title = headingText;
      }
      currentSection = headingText.toLowerCase();
      if (headingText.length >= 12 && headingText.length <= 180) {
        copySamples.push(headingText);
      }
      continue;
    }

    // Labeled color tokens in brand guides (e.g. "Primary: #0F4C81", "- Accent Color: #F59E0B")
    const labeledColorRe =
      /^[-*]?\s*\*{0,2}(primary|secondary|accent|highlight|cta|background|dark\s*background|surface|text|ink|brand)(?:\s+color)?\*{0,2}\s*[:—–-]\s*`?(#[0-9a-fA-F]{3,6}|rgba?\([^)]+\))`?/i;
    const lcMatch = labeledColorRe.exec(line);
    if (lcMatch) {
      const c = normalizeColor(lcMatch[2]);
      if (c) {
        classifyTokenColor(acc, lcMatch[1].replace(/\s+/g, '-'), c);
      }
      continue;
    }

    // Labeled typography in brand guides (e.g. "Heading Font: Fraunces", "Body Font: Plus Jakarta Sans")
    const labeledFontRe =
      /^[-*]?\s*\*{0,2}(heading|display|body|primary|sans|brand)(?:\s+font|\s+typeface)?\*{0,2}\s*[:—–-]\s*`?([^`|#;\n]{2,60})`?/i;
    const lfMatch = labeledFontRe.exec(line);
    if (lfMatch) {
      const role = lfMatch[1].toLowerCase();
      const val = lfMatch[2].replace(/\s*\([^)]*\)\s*/g, '').trim();
      classifyTokenFont(acc, `${role}-font`, val);
      continue;
    }

    // Markdown blockquotes as testimonials
    if (line.startsWith('>')) {
      const qClean = line.replace(/^>+\s*/, '').trim();
      const attrMatch = /^[“"]?(.+?)[”"]?\s*(?:—|–|--)\s*(.+)$/.exec(qClean);
      if (attrMatch && attrMatch[1].length >= 18 && attrMatch[1].length <= 320) {
        testimonials.push({ quote: attrMatch[1].trim(), author: attrMatch[2].trim() });
        copySamples.push(attrMatch[1].trim());
      } else if (qClean.length >= 25 && qClean.length <= 320) {
        testimonials.push({ quote: qClean.replace(/^[“"]|[”"]$/g, '') });
        copySamples.push(qClean);
      }
      continue;
    }

    // Quoted testimonial lines with attribution ("..." — Author)
    const inlineQuoteMatch = /^[“"]([^”"]{20,320})[”"]\s*(?:—|–|--)\s*(.{3,80})$/.exec(line);
    if (inlineQuoteMatch) {
      testimonials.push({
        quote: inlineQuoteMatch[1].trim(),
        author: inlineQuoteMatch[2].trim(),
      });
      copySamples.push(inlineQuoteMatch[1].trim());
      continue;
    }

    // Bullets in Offerings / Products / CTAs / Audiences sections
    const bulletMatch = /^[-*•]\s+(.+)$/.exec(line);
    if (bulletMatch) {
      const item = bulletMatch[1].replace(/[*_`]/g, '').trim();
      if (/offering|product|solution|feature|service|capabilit/i.test(currentSection)) {
        if (item.length >= 4 && item.length <= 100) offerings.push(item);
      } else if (/cta|call.?to.?action/i.test(currentSection)) {
        if (item.length >= 3 && item.length <= 50) ctas.push(item);
      } else if (/audience|icp|persona|buyer|customer/i.test(currentSection)) {
        if (item.length >= 4 && item.length <= 60 && PEOPLE_NOUN_RE.test(item)) {
          audiences.push(item);
        }
      } else if (CTA_PATTERN.test(item) && item.length <= 45) {
        ctas.push(item);
      }
      continue;
    }

    // Skip markdown table lines or raw URLs
    if (line.startsWith('|') || /^https?:\/\//i.test(line)) continue;

    // Clean prose paragraphs as copy samples
    const cleanProse = line.replace(/[*_`]/g, '').trim();
    if (cleanProse.length >= 25 && cleanProse.length <= 360) {
      copySamples.push(cleanProse);
    }
  }

  // Extract inline hex colors from guide text as fallback
  let hm: RegExpExecArray | null;
  const hexRe = /#([0-9a-fA-F]{6})\b/g;
  while ((hm = hexRe.exec(text)) !== null) {
    const hex = `#${hm[1].toLowerCase()}`;
    if (!NOISE_COLORS.has(hex)) {
      acc.allColors.push(hex);
    }
  }

  // Extract gradients mentioned in guide text
  const gradRe = /(linear|radial|conic)-gradient\(([^;{}\n]{10,220})\)/gi;
  while ((hm = gradRe.exec(text)) !== null) {
    addGradient(acc, hm[1], hm[2]);
  }

  // Extract noun-only ICPs from full guide text
  AUDIENCE_PATTERN.lastIndex = 0;
  let am: RegExpExecArray | null;
  while ((am = AUDIENCE_PATTERN.exec(text)) !== null) {
    const segment = am[1].trim();
    if (segment.length >= 4 && segment.length <= 48 && PEOPLE_NOUN_RE.test(segment)) {
      audiences.push(segment);
    }
  }
  const roleScope = text.slice(0, 12_000);
  for (const { pattern, label } of KNOWN_ICP_ROLES) {
    if (pattern.test(roleScope)) {
      audiences.push(label);
    }
  }

  // Scan for standalone CTA lines
  for (const rawLine of lines) {
    const clean = rawLine.replace(/^[-*•#>\s]+/, '').replace(/[*_`]/g, '').trim();
    if (clean.length >= 3 && clean.length <= 40 && CTA_PATTERN.test(clean)) {
      ctas.push(clean);
    }
  }

  return { title, copySamples, offerings, ctas, audiences, testimonials };
}

// --- Node 4: Token Synthesis & Result Assembly ---

function resolveTokens(acc: TokenAccumulator, logoUrl: string | null): SiteTokens {
  const colorCounts = new Map<string, number>();
  for (const c of acc.allColors) {
    if (isBlackOrWhite(c) || NOISE_COLORS.has(c)) continue;
    colorCounts.set(c, (colorCounts.get(c) ?? 0) + 1);
  }
  const frequentColors = [...colorCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([hex]) => hex);

  const declaredChromatic = dedupeCap(
    [
      ...acc.primaryCandidates,
      ...acc.accentCandidates,
      ...acc.secondaryCandidates,
      ...acc.tokenChromaticColors,
      ...acc.tokenTintColors,
    ],
    10,
  );

  const background = acc.background ?? acc.tokenSurfaceColors[0] ?? DEFAULT_BG;
  const text =
    acc.text && acc.text !== background
      ? acc.text
      : acc.tokenInkColors.find((c) => c !== background) ??
        (relativeLuminance(background) < 0.35 ? DEFAULT_DARK_TEXT : DEFAULT_TEXT);

  const primary = applyContrastGuard(
    acc.primaryCandidates[0] ?? acc.tokenInkColors[0] ?? declaredChromatic[0] ?? null,
    background,
    [...acc.primaryCandidates.slice(1), ...declaredChromatic, ...frequentColors],
  );

  const darkBackground =
    acc.darkBgCandidates[0] ??
    [...acc.tokenInkColors, ...declaredChromatic, ...frequentColors].find(
      (c) => relativeLuminance(c) < 0.12 && contrastRatio('#ffffff', c) >= 7.0,
    ) ??
    '#111827';

  const accentPool = dedupeCap(
    [...acc.accentCandidates, ...declaredChromatic, ...frequentColors],
    12,
  ).filter((c) => c !== primary && c !== background);

  const accent =
    acc.accentCandidates.find((c) => c !== primary && c !== background) ??
    accentPool.find((c) => contrastRatio(c, primary) >= 4.5) ??
    accentPool.find((c) => contrastRatio(c, background) >= 4.5) ??
    accentPool[0] ??
    applyContrastGuard(null, background, [DEFAULT_ACCENT]);

  const secondary =
    acc.secondaryCandidates.find((c) => c !== primary && c !== accent && c !== background) ??
    accentPool.find((c) => c !== accent && isChromatic(c)) ??
    accentPool.find((c) => c !== accent) ??
    '#1e293b';

  const PALETTE_FILLERS = [
    '#2563eb',
    '#1e293b',
    '#0f766e',
    '#ffffff',
    '#f8fafc',
    '#e2e8f0',
    '#64748b',
    '#0f172a',
    '#f59e0b',
    '#10b981',
  ];
  const palette = dedupeCap(
    [
      primary,
      accent,
      secondary,
      background,
      darkBackground,
      text,
      ...acc.tokenChromaticColors,
      ...acc.tokenSurfaceColors,
      ...acc.tokenInkColors,
      ...acc.primaryCandidates,
      ...acc.accentCandidates,
      ...acc.secondaryCandidates,
      ...frequentColors,
    ],
    10,
  );
  for (const filler of PALETTE_FILLERS) {
    if (palette.length >= 10) break;
    if (!palette.includes(filler)) palette.push(filler);
  }

  const allFonts = dedupeCap([...acc.headingFonts, ...acc.bodyFonts, ...acc.fonts], 8);
  const headingFont = acc.headingFonts[0] ?? allFonts[0] ?? DEFAULT_FONT;
  const bodyFont = acc.bodyFonts[0] ?? allFonts.find((f) => f !== headingFont) ?? headingFont;
  const sansFont = bodyFont;
  if (allFonts.length === 0) allFonts.push(sansFont);

  return {
    primary,
    secondary,
    accent,
    background,
    darkBackground,
    text,
    palette,
    gradients: acc.gradients,
    sansFont,
    headingFont,
    bodyFont,
    fonts: allFonts,
    logoUrl,
  };
}

// --- Main Entrypoint ---

export async function crawlBrandDirectory(
  rootDir: string,
  options: FsCrawlOptions = {},
): Promise<FsCrawlResult> {
  let canonicalRoot: string;
  try {
    canonicalRoot = realpathSync(rootDir);
  } catch {
    throw new Error(`Brand directory does not exist: ${rootDir}`);
  }

  const rootStat = statSync(canonicalRoot);
  if (!rootStat.isDirectory()) {
    throw new Error(`Brand path is not a directory: ${rootDir}`);
  }

  const maxDepth = Math.max(0, options.maxDepth ?? DEFAULT_MAX_DEPTH);
  const maxFiles = Math.max(1, options.maxFiles ?? DEFAULT_MAX_FILES);
  const maxFileBytes = Math.max(1, options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES);
  const maxAssets = Math.max(1, options.maxAssets ?? DEFAULT_MAX_ASSETS);

  // Node 1: Safe directory walk with path-traversal & symlink-escape protection
  const { files, skipped } = walkSafeDirectory(canonicalRoot, maxDepth, maxFiles, maxFileBytes);

  // Node 2: File Bucket Router (<= 5 buckets per Rule of 5)
  const visualBucket: DiscoveredFile[] = [];
  const fontBucket: DiscoveredFile[] = [];
  const tokenBucket: DiscoveredFile[] = [];
  const guideBucket: DiscoveredFile[] = [];
  const templateCandidates: LocalTemplateCandidate[] = [];

  for (const file of files) {
    const fileName = basename(file.relativePath);
    const dirSegments = file.relativePath.split('/').slice(0, -1);
    const inTemplatesDir = dirSegments.some((seg) => TEMPLATE_DIR_RE.test(seg));

    // Template candidate detection
    if (file.ext === '.fig') {
      templateCandidates.push({
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        format: 'fig',
        reason: inTemplatesDir ? 'in-templates-dir' : 'figma-design-file',
      });
    } else if (inTemplatesDir && TEMPLATE_EXTENSIONS.has(file.ext)) {
      const fmt = file.ext === '.htm' ? 'html' : (file.ext.slice(1) as LocalTemplateCandidate['format']);
      templateCandidates.push({
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        format: fmt,
        reason: 'in-templates-dir',
      });
    }

    // Visual assets
    if (VISUAL_EXTENSIONS.has(file.ext)) {
      visualBucket.push(file);
    }

    // Font files
    if (FONT_EXTENSIONS.has(file.ext)) {
      fontBucket.push(file);
    }

    // CSS & JSON token files
    if (file.ext === '.css' || (file.ext === '.json' && TOKEN_JSON_FILENAME_RE.test(fileName))) {
      tokenBucket.push(file);
    }

    // Brand guides (.pdf, .md, .txt)
    if (GUIDE_EXTENSIONS.has(file.ext)) {
      guideBucket.push(file);
    }
  }

  // Node 3a..3d: Parallel extraction across independent buckets
  const acc = createTokenAccumulator();

  // 3a: Classify visual assets
  const allVisualAssets: LocalVisualAsset[] = visualBucket.map((file) => {
    const ext = file.ext.slice(1);
    const format = ext === 'jpeg' ? 'jpg' : ext;
    const role = classifyLocalImageRole(file.relativePath);
    const alt = titleCaseName(basename(file.relativePath)) || role;
    return {
      relativePath: file.relativePath,
      absolutePath: file.absolutePath,
      format,
      role,
      alt,
      sizeBytes: file.sizeBytes,
    };
  });
  const selectedLocalAssets = selectBalancedVisualAssets(allVisualAssets, maxAssets);

  // 3b: Detect font files and register font families
  const fontFiles: LocalFontAsset[] = fontBucket.map((file) => {
    const font = extractFontAsset(file);
    const lowerPath = file.relativePath.toLowerCase();
    if (/heading|display|serif/.test(lowerPath)) {
      acc.headingFonts.push(font.family);
    } else if (/body|sans|text/.test(lowerPath)) {
      acc.bodyFonts.push(font.family);
    }
    acc.fonts.push(font.family);
    return font;
  });

  // 3c & 3d: Parse token files and brand guides concurrently
  const [tokenFiles, guideResults] = await Promise.all([
    Promise.all(
      tokenBucket.map(async (file): Promise<LocalTokenFile | null> => {
        try {
          const text = await Bun.file(file.absolutePath).text();
          if (file.ext === '.css') {
            const { colorsFound, fontsFound } = ingestCssTokens(text, acc);
            return {
              relativePath: file.relativePath,
              absolutePath: file.absolutePath,
              format: 'css',
              colorsFound,
              fontsFound,
            };
          }
          const { colorsFound, fontsFound } = ingestJsonTokens(text, acc);
          return {
            relativePath: file.relativePath,
            absolutePath: file.absolutePath,
            format: 'json',
            colorsFound,
            fontsFound,
          };
        } catch {
          return null;
        }
      }),
    ),
    Promise.all(
      guideBucket.map(async (file): Promise<{ meta: LocalGuideFile; extracted: GuideExtraction } | null> => {
        try {
          const { text, kind } = await readGuide(file.absolutePath);
          const extracted = mineGuideText(text, acc);
          return {
            meta: {
              relativePath: file.relativePath,
              absolutePath: file.absolutePath,
              kind,
              chars: text.length,
              title: extracted.title,
            },
            extracted,
          };
        } catch {
          return null;
        }
      }),
    ),
  ]);

  const validTokenFiles = tokenFiles.filter((t): t is LocalTokenFile => t !== null);
  const validGuideResults = guideResults.filter(
    (g): g is { meta: LocalGuideFile; extracted: GuideExtraction } => g !== null,
  );
  const guideFiles = validGuideResults.map((g) => g.meta);

  // Aggregate copy, offerings, CTAs, audiences, testimonials from guides
  const allCopy: string[] = [];
  const allOfferings: string[] = [];
  const allCtas: string[] = [];
  const allAudiences: string[] = [];
  const allTestimonials: SiteTestimonial[] = [];

  for (const { extracted } of validGuideResults) {
    allCopy.push(...extracted.copySamples);
    allOfferings.push(...extracted.offerings);
    allCtas.push(...extracted.ctas);
    allAudiences.push(...extracted.audiences);
    allTestimonials.push(...extracted.testimonials);
  }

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

  // Node 4: Merge Validation & SiteCrawlResult-compatible assembly
  const images: SiteImage[] = selectedLocalAssets.map((asset) => ({
    url: pathToFileURL(asset.absolutePath).href,
    alt: asset.alt,
    description: asset.relativePath,
    format: asset.format,
    role: asset.role,
  }));

  const brandAsset = images.find((img) => img.role === 'brand-asset');
  const logoUrl = brandAsset?.url ?? null;
  const tokens = resolveTokens(acc, logoUrl);

  const firstGuideTitle = guideFiles.find((g) => g.title)?.title ?? null;
  const brandName =
    options.brandName?.trim() ||
    acc.brandNameHint ||
    titleCaseName(basename(canonicalRoot)) ||
    'Local Brand';

  const productCount = images.filter((i) => i.role === 'product').length;
  const lifestyleCount = images.filter((i) => i.role === 'lifestyle').length;
  const decorationCount = images.filter((i) => i.role === 'decoration').length;
  const iconCount = images.filter((i) => i.role === 'icon').length;
  const clientLogoCount = images.filter((i) => i.role === 'client.logo').length;
  const clientAvatarCount = images.filter((i) => i.role === 'client.avatar').length;

  const mediaQuotas: MediaQuotas = {
    product: { count: productCount, min: 3 },
    lifestyle: { count: lifestyleCount, min: 3 },
    decoration: { count: decorationCount, min: 1 },
    icons: { count: iconCount },
    clientLogos: { count: clientLogoCount },
    clientAvatars: { count: clientAvatarCount },
    total: { count: images.length, min: 12, target: maxAssets },
    met: images.length >= 12 && productCount >= 3 && lifestyleCount >= 3 && decorationCount >= 1,
  };

  const copySamples = dedupeCap(allCopy, 15);
  const opengraph: SiteOpenGraph = {
    siteName: brandName,
    title: firstGuideTitle ?? brandName,
    description: copySamples[0] ?? null,
    image: logoUrl,
  };

  const business: SiteBusinessContext = {
    offerings: dedupeCap(allOfferings, 12),
    ctas: dedupeCap(allCtas, 10),
    audiences: dedupeCap(allAudiences, 10),
    testimonials: uniqueTestimonials,
    keyPages: [
      ...guideFiles.map((g) => g.relativePath),
      ...validTokenFiles.map((t) => t.relativePath),
    ],
  };

  return {
    source: 'filesystem',
    rootDir: canonicalRoot,
    filesScanned: files.length,
    skipped,
    localAssets: selectedLocalAssets,
    fontFiles,
    guideFiles,
    tokenFiles: validTokenFiles,
    templateCandidates,
    // SiteCrawlResult-compatible fields
    url: pathToFileURL(canonicalRoot).href,
    brandName,
    pagesCrawled: guideFiles.length + validTokenFiles.length,
    sitemapUrl: null,
    sitemapTotalUrls: files.length,
    tokens,
    opengraph,
    images,
    mediaQuotas,
    business,
    copySamples,
  };
}
