// Unshipped. Review and export do not import this module. Do not document it as a feature.
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { remoteFontFaceCss } from './fonts';
import { monoFontFor, sansFontFor } from './kit';
import type { Kit, MediaRole } from './kit';
import { contrastRatio, pickReadableText } from './kit-completeness';
import {
  buildMediaManifest,
  probeMediaDimensions,
  selectBestMedia,
  type MediaAssetEntry,
  type MediaFormat,
  type MediaManifest,
} from './media-manifest';

export type AspectBucket = 'ultra-wide' | 'landscape' | 'square' | 'portrait';

export type SurfaceRole = 'light' | 'tinted' | 'brand' | 'dark';

export type MasterCampaignFormat = 'og-card' | 'banner' | 'post-card';

export type ResponsiveValue<T> = T | Partial<Record<AspectBucket, T>>;

export type SurfaceRef =
  | SurfaceRole
  | {
      $slot: string;
      fallback?: SurfaceRole;
    };

export type BackdropNode = {
  type: 'Backdrop';
  kind: 'none' | 'brand-gradient' | 'mesh' | 'photo-bleed' | 'grid-paper' | 'stripe-bars';
  opacity?: number;
  scrim?: number;
  mediaSlot?: string;
  hideWhen?: AspectBucket[];
};

export type SurfaceNode = {
  type: 'Surface';
  tone: 'panel' | 'accent' | 'inverted';
  radius?: number;
  padding?: ResponsiveValue<number | [number, number]>;
  border?: boolean;
  elevation?: 'none' | 'sm' | 'md' | 'lg';
  hideWhen?: AspectBucket[];
  children: BlueprintNode[];
};

export type StackNode = {
  type: 'Stack';
  direction?: ResponsiveValue<'row' | 'column'>;
  gap?: ResponsiveValue<number>;
  align?: 'start' | 'center' | 'end' | 'stretch';
  justify?: 'start' | 'center' | 'end' | 'space-between';
  fill?: boolean;
  hideWhen?: AspectBucket[];
  children: BlueprintNode[];
};

export type SplitNode = {
  type: 'Split';
  ratio?: ResponsiveValue<[number, number]>;
  direction?: ResponsiveValue<'row' | 'column'>;
  collapseBelowAr?: number;
  gap?: ResponsiveValue<number>;
  hideWhen?: AspectBucket[];
  children: [BlueprintNode, BlueprintNode];
};

export type TextBlockNode = {
  type: 'TextBlock';
  slot: string;
  role: 'display' | 'headline' | 'body' | 'eyebrow' | 'caption';
  baseSizePx?: ResponsiveValue<number>;
  minSizePx?: number;
  maxLines?: ResponsiveValue<number>;
  format?: 'plain' | 'domain-only';
  align?: 'left' | 'center' | 'right';
  accentBar?: boolean;
  hideWhen?: AspectBucket[];
};

export type MediaSlotNode = {
  type: 'MediaSlot';
  slot: string;
  roles?: MediaRole[];
  fit?: 'cover' | 'contain';
  minWidth?: number;
  minQuality?: number;
  frameStyle?: 'bleed' | 'device-card' | 'circle';
  hideWhen?: AspectBucket[];
};

export type LogoLockupNode = {
  type: 'LogoLockup';
  partnerSlot?: string;
  divider?: '×' | '+' | '|';
  opticalHeightPx?: number;
  monochrome?: boolean;
  hideWhen?: AspectBucket[];
};

export type MetricBlockNode = {
  type: 'MetricBlock';
  valueSlot: string;
  labelSlot: string;
  footnoteSlot?: string;
  layout?: 'hero' | 'pill';
  hideWhen?: AspectBucket[];
};

export type QuoteBlockNode = {
  type: 'QuoteBlock';
  quoteSlot: string;
  authorSlot: string;
  avatarSlot?: string;
  hideWhen?: AspectBucket[];
};

export type BadgeNode = {
  type: 'Badge';
  slot: string;
  tone?: 'accent' | 'subtle' | 'outline';
  hideWhen?: AspectBucket[];
};

export type FrameNode = {
  type: 'Frame';
  surface?: SurfaceRef;
  padding?: ResponsiveValue<number | [number, number]>;
  children: BlueprintNode[];
};

export type BlueprintNode =
  | FrameNode
  | BackdropNode
  | SurfaceNode
  | StackNode
  | SplitNode
  | TextBlockNode
  | MediaSlotNode
  | LogoLockupNode
  | MetricBlockNode
  | QuoteBlockNode
  | BadgeNode;

export type BlueprintTarget = {
  width: number;
  height: number;
};

export type Blueprint = {
  id: string;
  version: string;
  target: BlueprintTarget;
  requiresMedia?: MediaRole[];
  root: FrameNode;
};

export type BlueprintRenderContext = {
  kit: Kit;
  slots: Record<string, string>;
  manifest?: MediaManifest;
  target?: BlueprintTarget;
  surface?: SurfaceRole;
};

export type ResolvedSurfacePalette = {
  role: SurfaceRole;
  bg: string;
  panel: string;
  border: string;
  ink: string;
  inkMuted: string;
  accentBg: string;
  accentInk: string;
  primary: string;
  secondary: string;
  accent: string;
  logoVariant: 'dark-on-light' | 'light-on-dark';
  contrast: number;
};

const MIME_BY_EXT: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

const FORMAT_BY_EXT: Record<string, MediaFormat> = {
  '.png': 'png',
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.webp': 'webp',
  '.svg': 'svg',
  '.avif': 'avif',
};

const SURFACE_ALIASES: Record<string, SurfaceRole> = {
  light: 'light',
  white: 'light',
  alabaster: 'light',
  tinted: 'tinted',
  cream: 'tinted',
  brand: 'brand',
  dark: 'dark',
  night: 'dark',
};

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeHex(input: string | undefined, fallback: string): string {
  if (!input) return fallback;
  const trimmed = input.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, '#111827').slice(1);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number): string => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const w = clamp(weightB, 0, 1);
  return rgbToHex(r1 + (r2 - r1) * w, g1 + (g2 - g1) * w, b1 + (b2 - b1) * w);
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

/**
 * Adjusts a background color toward black or white in deterministic steps until
 * it satisfies the requested WCAG contrast ratio against `targetInk`.
 */
function adjustBgForContrast(bgHex: string, targetInk: string, minRatio: number): string {
  let candidate = normalizeHex(bgHex, '#111827');
  if (contrastRatio(targetInk, candidate) >= minRatio) return candidate;

  const moveToward = targetInk.toLowerCase() === '#ffffff' ? '#080b12' : '#ffffff';
  for (let step = 1; step <= 20; step++) {
    candidate = mixHex(bgHex, moveToward, step / 20);
    if (contrastRatio(targetInk, candidate) >= minRatio) {
      return candidate;
    }
  }
  return moveToward;
}

/**
 * Classifies canvas dimensions into a deterministic aspect bucket.
 */
export function getAspectBucket(width: number, height: number): AspectBucket {
  const ar = width / Math.max(1, height);
  if (ar >= 2.5) return 'ultra-wide';
  if (ar >= 1.3) return 'landscape';
  if (ar >= 0.9) return 'square';
  return 'portrait';
}

function isResponsiveMap<T>(value: ResponsiveValue<T>): value is Partial<Record<AspectBucket, T>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return (
    'ultra-wide' in value ||
    'landscape' in value ||
    'square' in value ||
    'portrait' in value
  );
}

function resolveResponsive<T>(
  value: ResponsiveValue<T> | undefined,
  bucket: AspectBucket,
  fallback: T,
): T {
  if (value === undefined) return fallback;
  if (!isResponsiveMap(value)) return value;
  const direct = value[bucket];
  if (direct !== undefined) return direct;
  return value.landscape ?? value.square ?? value.portrait ?? value['ultra-wide'] ?? fallback;
}

function resolvePaddingCss(padding: number | [number, number]): string {
  if (Array.isArray(padding)) {
    return `${padding[0]}px ${padding[1]}px`;
  }
  return `${padding}px`;
}

function normalizeSurfaceRole(raw: string | undefined, fallback: SurfaceRole): SurfaceRole {
  if (!raw) return fallback;
  return SURFACE_ALIASES[raw.trim().toLowerCase()] ?? fallback;
}

/**
 * Synthesizes a WCAG AA-compliant surface palette from brand kit color tokens.
 */
export function resolveSurfacePalette(
  colors: Record<string, string>,
  role: SurfaceRole,
): ResolvedSurfacePalette {
  const primary = normalizeHex(colors.primary ?? colors['color-primary'], '#3b3bd0');
  const secondary = normalizeHex(colors.secondary ?? colors['color-secondary'], '#dedefa');
  const accent = normalizeHex(colors.accent ?? colors['color-accent'], '#f2d3a8');
  const lightBase = normalizeHex(colors.background ?? colors['color-base-100'], '#f7f8fa');
  const darkBase = normalizeHex(
    colors.darkBackground ?? colors['color-neutral'] ?? colors['sample-night'],
    '#10151b',
  );

  let bg: string;
  let ink: string;

  if (role === 'light') {
    bg = lightBase;
    ink = pickReadableText(bg, '#111827', '#ffffff');
    bg = adjustBgForContrast(bg, ink, 4.5);
  } else if (role === 'tinted') {
    bg = mixHex(lightBase, primary, 0.08);
    ink = pickReadableText(bg, '#111827', '#ffffff');
    bg = adjustBgForContrast(bg, ink, 4.5);
  } else if (role === 'dark') {
    // Dark surfaces always enforce crisp white ink (>= 7:1) even if scraped darkBackground is mid-tone
    ink = '#ffffff';
    bg = adjustBgForContrast(darkBase, ink, 7.0);
  } else {
    // 'brand' surface
    ink = pickReadableText(primary, '#111827', '#ffffff');
    bg = adjustBgForContrast(primary, ink, 4.5);
  }

  const isLightInk = ink.toLowerCase() === '#ffffff';
  const inkMuted = isLightInk ? hexToRgba('#ffffff', 0.78) : hexToRgba('#111827', 0.72);
  const panel = isLightInk ? mixHex(bg, '#ffffff', 0.1) : '#ffffff';
  const border = isLightInk ? hexToRgba('#ffffff', 0.18) : hexToRgba('#111827', 0.12);

  const accentBg = accent;
  const accentInk =
    contrastRatio(accent, bg) >= 3.0 ? accent : isLightInk ? '#ffffff' : primary;

  const contrast = Math.round(contrastRatio(ink, bg) * 100) / 100;

  return {
    role,
    bg,
    panel,
    border,
    ink,
    inkMuted,
    accentBg,
    accentInk,
    primary,
    secondary,
    accent,
    logoVariant: isLightInk ? 'light-on-dark' : 'dark-on-light',
    contrast,
  };
}

function fileToDataUri(absPath: string): string | null {
  if (!existsSync(absPath)) return null;
  const ext = extname(absPath).toLowerCase();
  const mime = MIME_BY_EXT[ext] ?? 'application/octet-stream';
  const data = readFileSync(absPath).toString('base64');
  return `data:${mime};base64,${data}`;
}

function buildFontFaceCss(kit: Kit): string {
  const rules: string[] = [];
  for (const font of kit.config.fonts) {
    const remote = remoteFontFaceCss(font);
    if (remote) {
      rules.push(remote);
      continue;
    }
    if (!font.file) continue;
    const absPath = join(kit.dir, 'fonts', font.file);
    const uri = fileToDataUri(absPath);
    if (!uri) continue;
    const ext = extname(font.file).toLowerCase();
    const formatHint =
      ext === '.woff2'
        ? 'woff2'
        : ext === '.woff'
          ? 'woff'
          : ext === '.otf'
            ? 'opentype'
            : 'truetype';
    rules.push(
      `@font-face { font-family: "${esc(font.family)}"; font-weight: ${esc(font.weight)}; font-display: block; src: url("${uri}") format("${formatHint}"); }`,
    );
  }
  return rules.join('\n');
}

function formatTextValue(raw: string, format: 'plain' | 'domain-only' | undefined): string {
  if (format !== 'domain-only') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(normalized);
    return url.host.replace(/^www\./i, '');
  } catch {
    return trimmed.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0] ?? trimmed;
  }
}

/**
 * Estimates fitted font size by stepping down 0.92x until estimated line count <= maxLines.
 */
function solveTextSizePx(
  text: string,
  baseSizePx: number,
  minSizePx: number,
  maxLines: number,
  estimatedContainerWidthPx: number,
): number {
  let size = baseSizePx;
  const floor = Math.min(baseSizePx, minSizePx);
  const cleanLen = text.trim().length;
  if (cleanLen === 0) return size;

  for (let i = 0; i < 12; i++) {
    const avgCharWidth = size * 0.56;
    const charsPerLine = Math.max(8, Math.floor(estimatedContainerWidthPx / avgCharWidth));
    const estLines = Math.ceil(cleanLen / charsPerLine);
    if (estLines <= maxLines || size <= floor) break;
    size = Math.max(floor, Math.round(size * 0.92));
  }
  return size;
}

/**
 * Computes optical logo height using the aspect-ratio normalization formula:
 * h_optical = h_base * clamp((AR_ref / AR_logo)^0.35, 0.72, 1.35)
 */
export function computeOpticalLogoHeight(baseHeightPx: number, logoAspectRatio: number): number {
  const ar = logoAspectRatio > 0 ? logoAspectRatio : 3.0;
  const factor = clamp(Math.pow(3.0 / ar, 0.35), 0.72, 1.35);
  return Math.round(baseHeightPx * factor);
}

type CompileEnv = {
  kit: Kit;
  slots: Record<string, string>;
  manifest: MediaManifest;
  target: BlueprintTarget;
  bucket: AspectBucket;
  palette: ResolvedSurfacePalette;
};

function resolveMediaAsset(
  env: CompileEnv,
  slotName: string,
  roles?: MediaRole[],
  minWidth?: number,
  minQuality?: number,
): { uri: string; alt: string; entry?: MediaAssetEntry } | null {
  const raw = env.slots[slotName]?.trim();

  if (raw && raw.startsWith('data:')) {
    return { uri: raw, alt: slotName };
  }

  if (raw) {
    const normalizedKey = raw.replace(/^default:/, '');
    const byKey = env.manifest.assets.find(
      (a) => a.key === normalizedKey || a.file === raw || a.file.endsWith(`/${normalizedKey}`),
    );
    if (byKey) {
      const uri = fileToDataUri(join(env.kit.dir, byKey.file));
      if (uri) return { uri, alt: byKey.key, entry: byKey };
    }
    // Try direct kit-relative path
    const directPath = join(env.kit.dir, raw);
    const directUri = fileToDataUri(directPath);
    if (directUri) {
      return { uri: directUri, alt: normalizedKey };
    }
  }

  // Fallback to deterministic manifest selection
  const targetAspect = env.target.width / Math.max(1, env.target.height);
  const selected = selectBestMedia(env.manifest, {
    roles,
    minWidth,
    targetAspect,
    preferRaster: roles?.includes('client.logo') ? false : true,
  });

  if (selected && (minQuality === undefined || selected.qualityScore >= minQuality)) {
    const uri = fileToDataUri(join(env.kit.dir, selected.file));
    if (uri) return { uri, alt: selected.key, entry: selected };
  }

  return null;
}

function resolveBrandLogo(
  env: CompileEnv,
): { uri: string; aspectRatio: number; invertFilter: boolean } | null {
  const preferDarkVariant = env.palette.logoVariant === 'light-on-dark';
  const candidates = preferDarkVariant
    ? [
        { rel: 'assets/logo-on-dark.svg', invert: false },
        { rel: 'assets/logo-on-dark.png', invert: false },
        { rel: 'assets/logo.svg', invert: true },
        { rel: 'assets/logo.png', invert: true },
      ]
    : [
        { rel: 'assets/logo.svg', invert: false },
        { rel: 'assets/logo.png', invert: false },
      ];

  for (const item of candidates) {
    const absPath = join(env.kit.dir, item.rel);
    if (!existsSync(absPath)) continue;
    const uri = fileToDataUri(absPath);
    if (!uri) continue;
    const fmt = FORMAT_BY_EXT[extname(absPath).toLowerCase()];
    const dims = fmt ? probeMediaDimensions(readFileSync(absPath), fmt) : null;
    const aspectRatio = dims && dims.height > 0 ? dims.width / dims.height : 3.0;
    return { uri, aspectRatio, invertFilter: item.invert };
  }

  return null;
}

function renderNode(
  node: BlueprintNode,
  env: CompileEnv,
  estimatedWidthPx: number,
  surfaceCtx: ResolvedSurfacePalette,
): string {
  if ('hideWhen' in node && node.hideWhen?.includes(env.bucket)) {
    return '';
  }

  switch (node.type) {
    case 'Frame': {
      const padding = resolveResponsive(node.padding, env.bucket, 48);
      const padCss = resolvePaddingCss(padding);
      const childrenHtml = node.children
        .map((child) => renderNode(child, env, env.target.width - 96, surfaceCtx))
        .join('');
      return `<div class="bp-frame" data-primitive="Frame" data-frame="root" data-surface="${esc(surfaceCtx.role)}" style="padding:${padCss};background:${surfaceCtx.bg};color:${surfaceCtx.ink};">${childrenHtml}</div>`;
    }

    case 'Backdrop': {
      if (node.kind === 'none') return '';
      const opacity = clamp(node.opacity ?? 0.18, 0, 1);
      if (node.kind === 'brand-gradient') {
        const grad = `radial-gradient(circle at 85% 15%, ${surfaceCtx.accent}, transparent 52%), radial-gradient(circle at 12% 88%, ${surfaceCtx.primary}, transparent 58%)`;
        return `<div class="bp-backdrop" data-primitive="Backdrop" data-kind="brand-gradient" style="opacity:${opacity};background:${grad};"></div>`;
      }
      if (node.kind === 'mesh') {
        const grad = `linear-gradient(135deg, ${surfaceCtx.primary} 0%, transparent 48%, ${surfaceCtx.accent} 100%)`;
        return `<div class="bp-backdrop" data-primitive="Backdrop" data-kind="mesh" style="opacity:${opacity};background:${grad};"></div>`;
      }
      if (node.kind === 'grid-paper') {
        const lineColor = hexToRgba(surfaceCtx.ink, clamp(node.opacity ?? 0.08, 0.03, 0.25));
        const gridBg = `linear-gradient(to right, ${lineColor} 1px, transparent 1px), linear-gradient(to bottom, ${lineColor} 1px, transparent 1px)`;
        return `<div class="bp-backdrop" data-primitive="Backdrop" data-kind="grid-paper" style="background-image:${gridBg};background-size:60px 60px;"></div>`;
      }
      if (node.kind === 'stripe-bars') {
        const stripe = `repeating-linear-gradient(90deg, ${surfaceCtx.accent} 0 28px, ${surfaceCtx.primary} 28px 44px, transparent 44px 52px)`;
        return `<div class="bp-backdrop" data-primitive="Backdrop" data-kind="stripe-bars" style="height:8px;bottom:auto;background:${stripe};opacity:${clamp(node.opacity ?? 1, 0.2, 1)};"></div>`;
      }
      // photo-bleed
      const media = node.mediaSlot
        ? resolveMediaAsset(env, node.mediaSlot, ['lifestyle', 'product'])
        : null;
      const scrim = clamp(node.scrim ?? 0.55, 0, 0.95);
      const imgTag = media
        ? `<img src="${media.uri}" alt="" class="bp-backdrop-img" style="opacity:${opacity};" />`
        : '';
      return `<div class="bp-backdrop" data-primitive="Backdrop" data-kind="photo-bleed">${imgTag}<div class="bp-backdrop-scrim" style="background:${hexToRgba(surfaceCtx.bg, scrim)};"></div></div>`;
    }

    case 'Surface': {
      const radius = node.radius ?? 20;
      const padding = resolveResponsive(node.padding, env.bucket, 20);
      const padCss = resolvePaddingCss(padding);
      let bg = surfaceCtx.panel;
      let ink = surfaceCtx.ink;
      let border = node.border === false ? 'none' : `1px solid ${surfaceCtx.border}`;

      if (node.tone === 'accent') {
        bg = surfaceCtx.accentBg;
        ink = pickReadableText(bg, '#111827', '#ffffff');
        border = 'none';
      } else if (node.tone === 'inverted') {
        bg = surfaceCtx.ink;
        ink = surfaceCtx.bg;
        border = 'none';
      }

      const shadow =
        node.elevation === 'lg'
          ? '0 24px 48px rgba(0,0,0,0.22)'
          : node.elevation === 'md'
            ? '0 14px 32px rgba(0,0,0,0.14)'
            : node.elevation === 'sm'
              ? '0 6px 16px rgba(0,0,0,0.08)'
              : 'none';

      const childPalette: ResolvedSurfacePalette = {
        ...surfaceCtx,
        bg,
        ink,
        inkMuted: ink.toLowerCase() === '#ffffff' ? hexToRgba('#ffffff', 0.78) : hexToRgba('#111827', 0.72),
      };
      const childrenHtml = node.children
        .map((child) => renderNode(child, env, Math.max(200, estimatedWidthPx - 40), childPalette))
        .join('');
      return `<div class="bp-surface" data-primitive="Surface" data-tone="${esc(node.tone)}" style="background:${bg};color:${ink};border:${border};border-radius:${radius}px;padding:${padCss};box-shadow:${shadow};">${childrenHtml}</div>`;
    }

    case 'Stack': {
      const direction = resolveResponsive(node.direction, env.bucket, 'column');
      const gap = resolveResponsive(node.gap, env.bucket, 16);
      const alignMap: Record<NonNullable<StackNode['align']>, string> = {
        start: 'flex-start',
        center: 'center',
        end: 'flex-end',
        stretch: 'stretch',
      };
      const justifyMap: Record<NonNullable<StackNode['justify']>, string> = {
        start: 'flex-start',
        center: 'center',
        end: 'flex-end',
        'space-between': 'space-between',
      };
      const align = alignMap[node.align ?? 'stretch'];
      const justify = justifyMap[node.justify ?? 'start'];
      const fillCss = node.fill ? 'flex:1;min-height:0;min-width:0;' : '';
      const childrenHtml = node.children
        .map((child) => renderNode(child, env, estimatedWidthPx, surfaceCtx))
        .join('');
      return `<div class="bp-stack" data-primitive="Stack" style="display:flex;flex-direction:${direction};gap:${gap}px;align-items:${align};justify-content:${justify};${fillCss}">${childrenHtml}</div>`;
    }

    case 'Split': {
      const ar = env.target.width / Math.max(1, env.target.height);
      const defaultDir: 'row' | 'column' =
        node.collapseBelowAr !== undefined && ar < node.collapseBelowAr ? 'column' : 'row';
      const direction = resolveResponsive(node.direction, env.bucket, defaultDir);
      const ratio = resolveResponsive(node.ratio, env.bucket, [1, 1] as [number, number]);
      const gap = resolveResponsive(node.gap, env.bucket, 36);
      const totalRatio = Math.max(0.01, ratio[0] + ratio[1]);

      const firstWidth =
        direction === 'row' ? (estimatedWidthPx - gap) * (ratio[0] / totalRatio) : estimatedWidthPx;
      const secondWidth =
        direction === 'row' ? (estimatedWidthPx - gap) * (ratio[1] / totalRatio) : estimatedWidthPx;

      const templateProp =
        direction === 'row'
          ? `grid-template-columns:${ratio[0]}fr ${ratio[1]}fr;grid-template-rows:1fr;`
          : `grid-template-rows:${ratio[0]}fr ${ratio[1]}fr;grid-template-columns:1fr;`;

      const firstHtml = renderNode(node.children[0], env, firstWidth, surfaceCtx);
      const secondHtml = renderNode(node.children[1], env, secondWidth, surfaceCtx);
      return `<div class="bp-split" data-primitive="Split" data-direction="${direction}" style="display:grid;${templateProp}gap:${gap}px;width:100%;height:100%;min-height:0;">${firstHtml}${secondHtml}</div>`;
    }

    case 'TextBlock': {
      const raw = env.slots[node.slot] ?? '';
      const text = formatTextValue(raw, node.format);
      if (!text) return '';

      const defaultBaseByRole: Record<TextBlockNode['role'], number> = {
        display: 52,
        headline: 38,
        body: 20,
        eyebrow: 14,
        caption: 15,
      };
      const baseSize = resolveResponsive(node.baseSizePx, env.bucket, defaultBaseByRole[node.role]);
      const minSize = node.minSizePx ?? Math.max(12, Math.round(baseSize * 0.65));
      const maxLines = resolveResponsive(node.maxLines, env.bucket, node.role === 'body' ? 4 : 3);
      const fittedSize = solveTextSizePx(text, baseSize, minSize, maxLines, estimatedWidthPx);
      const color =
        node.role === 'body' || node.role === 'caption' ? surfaceCtx.inkMuted : surfaceCtx.ink;
      const align = node.align ?? 'left';
      const fontFamily =
        node.role === 'caption' || node.role === 'eyebrow'
          ? 'var(--bp-font-mono)'
          : 'var(--bp-font-sans)';
      const weight =
        node.role === 'display'
          ? 700
          : node.role === 'headline'
            ? 700
            : node.role === 'eyebrow'
              ? 600
              : 400;
      const lineHeight = node.role === 'display' || node.role === 'headline' ? 1.08 : 1.4;
      const tracking =
        node.role === 'display'
          ? '-0.025em'
          : node.role === 'eyebrow'
            ? '0.08em'
            : 'normal';
      const transform = node.role === 'eyebrow' ? 'uppercase' : 'none';
      const accentBarCss = node.accentBar ? `border-left:4px solid ${surfaceCtx.accent};padding-left:18px;` : '';

      return `<div class="bp-text" data-primitive="TextBlock" data-slot="${esc(node.slot)}" data-role="${esc(node.role)}" data-text-box="true" style="font-family:${fontFamily};font-size:${fittedSize}px;font-weight:${weight};line-height:${lineHeight};letter-spacing:${tracking};text-transform:${transform};text-align:${align};color:${color};${accentBarCss}">${esc(text)}</div>`;
    }

    case 'MediaSlot': {
      const resolved = resolveMediaAsset(env, node.slot, node.roles, node.minWidth, node.minQuality);
      const fit = node.fit ?? 'cover';
      const frameStyle = node.frameStyle ?? 'bleed';
      const radiusCss =
        frameStyle === 'circle'
          ? 'border-radius:9999px;aspect-ratio:1/1;'
          : frameStyle === 'device-card'
            ? 'border-radius:14px;'
            : 'border-radius:12px;';

      if (!resolved) {
        return `<div class="bp-media bp-media-empty" data-primitive="MediaSlot" data-slot="${esc(node.slot)}" style="${radiusCss}background:${hexToRgba(surfaceCtx.ink, 0.08)};"></div>`;
      }

      const objectPos = resolved.entry?.role === 'employee.avatar' ? '50% 30%' : '50% 50%';
      return `<div class="bp-media" data-primitive="MediaSlot" data-slot="${esc(node.slot)}" data-frame-style="${esc(frameStyle)}" style="${radiusCss}"><img src="${resolved.uri}" alt="${esc(resolved.alt)}" style="width:100%;height:100%;object-fit:${fit};object-position:${objectPos};display:block;" /></div>`;
    }

    case 'LogoLockup': {
      const baseHeight = node.opticalHeightPx ?? 32;
      const brandLogo = resolveBrandLogo(env);
      const brandHtml = brandLogo
        ? `<img class="bp-logo-img" src="${brandLogo.uri}" alt="${esc(env.kit.config.logoAlt || env.kit.config.brandName)}" style="height:${computeOpticalLogoHeight(baseHeight, brandLogo.aspectRatio)}px;width:auto;display:block;${brandLogo.invertFilter || node.monochrome ? 'filter:brightness(0) invert(1);' : ''}" />`
        : `<span class="bp-logo-wordmark" style="font-size:${Math.round(baseHeight * 0.72)}px;font-weight:700;color:${surfaceCtx.ink};letter-spacing:-0.02em;">${esc(env.kit.config.brandName)}</span>`;

      let partnerHtml = '';
      if (node.partnerSlot) {
        const partnerMedia = resolveMediaAsset(env, node.partnerSlot, ['client.logo']);
        const divider = esc(node.divider ?? '×');
        if (partnerMedia) {
          const partnerAr = partnerMedia.entry?.aspectRatio ?? 2.0;
          const partnerHeight = computeOpticalLogoHeight(baseHeight, partnerAr);
          partnerHtml = `<span class="bp-logo-divider" style="color:${surfaceCtx.inkMuted};font-size:${Math.round(baseHeight * 0.6)}px;">${divider}</span><img class="bp-logo-img" src="${partnerMedia.uri}" alt="${esc(partnerMedia.alt)}" style="height:${partnerHeight}px;width:auto;display:block;" />`;
        } else if (env.slots[node.partnerSlot]?.trim()) {
          partnerHtml = `<span class="bp-logo-divider" style="color:${surfaceCtx.inkMuted};font-size:${Math.round(baseHeight * 0.6)}px;">${divider}</span><span class="bp-logo-wordmark" style="font-size:${Math.round(baseHeight * 0.65)}px;font-weight:600;color:${surfaceCtx.ink};">${esc(env.slots[node.partnerSlot].trim())}</span>`;
        }
      }

      return `<div class="bp-logo-lockup" data-primitive="LogoLockup" style="display:inline-flex;align-items:center;gap:14px;">${brandHtml}${partnerHtml}</div>`;
    }

    case 'MetricBlock': {
      const value = env.slots[node.valueSlot]?.trim() ?? '';
      const label = env.slots[node.labelSlot]?.trim() ?? '';
      const footnote = node.footnoteSlot ? env.slots[node.footnoteSlot]?.trim() ?? '' : '';
      if (!value && !label) return '';

      const layout = node.layout ?? 'hero';
      const valSize = layout === 'hero' ? 60 : 28;
      const lblSize = layout === 'hero' ? 18 : 14;
      const pillStyle =
        layout === 'pill'
          ? `display:inline-flex;align-items:baseline;gap:10px;padding:10px 16px;border-radius:9999px;background:${surfaceCtx.panel};border:1px solid ${surfaceCtx.border};`
          : 'display:flex;flex-direction:column;gap:6px;';

      return `<div class="bp-metric" data-primitive="MetricBlock" data-layout="${esc(layout)}" style="${pillStyle}"><span class="bp-metric-value" style="font-size:${valSize}px;font-weight:700;line-height:1;letter-spacing:-0.03em;color:${surfaceCtx.accentInk};">${esc(value)}</span><span class="bp-metric-label" style="font-size:${lblSize}px;font-weight:500;color:${surfaceCtx.ink};">${esc(label)}</span>${footnote ? `<span class="bp-metric-footnote" style="font-size:12px;color:${surfaceCtx.inkMuted};">${esc(footnote)}</span>` : ''}</div>`;
    }

    case 'QuoteBlock': {
      const quote = env.slots[node.quoteSlot]?.trim() ?? '';
      const author = env.slots[node.authorSlot]?.trim() ?? '';
      if (!quote) return '';

      const avatar = node.avatarSlot
        ? resolveMediaAsset(env, node.avatarSlot, ['employee.avatar', 'lifestyle'])
        : null;
      const avatarHtml = avatar
        ? `<img src="${avatar.uri}" alt="${esc(author || avatar.alt)}" style="width:44px;height:44px;border-radius:9999px;object-fit:cover;object-position:50% 30%;flex-shrink:0;" />`
        : '';

      return `<blockquote class="bp-quote" data-primitive="QuoteBlock" style="margin:0;display:flex;flex-direction:column;gap:14px;"><p data-text-box="true" style="margin:0;font-size:24px;line-height:1.35;font-weight:500;color:${surfaceCtx.ink};">&ldquo;${esc(quote)}&rdquo;</p>${author || avatarHtml ? `<footer style="display:flex;align-items:center;gap:12px;">${avatarHtml}<span style="font-size:15px;font-weight:600;color:${surfaceCtx.inkMuted};">${esc(author)}</span></footer>` : ''}</blockquote>`;
    }

    case 'Badge': {
      const text = env.slots[node.slot]?.trim() ?? '';
      if (!text) return '';
      const tone = node.tone ?? 'accent';
      let style = '';
      if (tone === 'accent') {
        const ink = pickReadableText(surfaceCtx.accentBg, '#111827', '#ffffff');
        style = `background:${surfaceCtx.accentBg};color:${ink};border:1px solid transparent;`;
      } else if (tone === 'outline') {
        style = `background:transparent;color:${surfaceCtx.ink};border:1px solid ${surfaceCtx.border};`;
      } else {
        style = `background:${surfaceCtx.panel};color:${surfaceCtx.ink};border:1px solid ${surfaceCtx.border};`;
      }
      return `<span class="bp-badge" data-primitive="Badge" data-slot="${esc(node.slot)}" data-tone="${esc(tone)}" style="display:inline-flex;align-items:center;width:fit-content;padding:6px 12px;border-radius:9999px;font-family:var(--bp-font-mono);font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;${style}">${esc(text)}</span>`;
    }
  }
}

/**
 * Compiles a Blueprint IR deterministically into self-contained HTML/CSS with embedded data-URI media & brand tokens.
 */
export function compileBlueprint(blueprint: Blueprint, context: BlueprintRenderContext): string {
  const target = context.target ?? blueprint.target;
  const bucket = getAspectBucket(target.width, target.height);
  const manifest = context.manifest ?? buildMediaManifest(context.kit.dir);

  let surfaceRole: SurfaceRole = context.surface ?? 'brand';
  if (!context.surface && blueprint.root.surface) {
    if (typeof blueprint.root.surface === 'string') {
      surfaceRole = normalizeSurfaceRole(blueprint.root.surface, 'brand');
    } else {
      const fromSlot = context.slots[blueprint.root.surface.$slot];
      surfaceRole = normalizeSurfaceRole(fromSlot, blueprint.root.surface.fallback ?? 'brand');
    }
  }

  const palette = resolveSurfacePalette(context.kit.tokens.colors, surfaceRole);
  const sansFont = sansFontFor(context.kit).family;
  const monoFont = monoFontFor(context.kit);
  const fontFaceCss = buildFontFaceCss(context.kit);

  const env: CompileEnv = {
    kit: context.kit,
    slots: context.slots,
    manifest,
    target,
    bucket,
    palette,
  };

  const bodyHtml = renderNode(blueprint.root, env, target.width, palette);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=${target.width}, height=${target.height}, initial-scale=1" />
<title>${esc(blueprint.id)} (${target.width}x${target.height})</title>
<style>
${fontFaceCss}
:root {
  --bp-bg: ${palette.bg};
  --bp-panel: ${palette.panel};
  --bp-border: ${palette.border};
  --bp-ink: ${palette.ink};
  --bp-ink-muted: ${palette.inkMuted};
  --bp-primary: ${palette.primary};
  --bp-secondary: ${palette.secondary};
  --bp-accent: ${palette.accent};
  --bp-accent-ink: ${palette.accentInk};
  --bp-font-sans: "${esc(sansFont)}", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --bp-font-mono: "${esc(monoFont)}", ui-monospace, SFMono-Regular, Menlo, monospace;
}
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: ${target.width}px;
  height: ${target.height}px;
  overflow: hidden;
  font-family: var(--bp-font-sans);
  -webkit-font-smoothing: antialiased;
}
.bp-frame {
  position: relative;
  width: ${target.width}px;
  height: ${target.height}px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.bp-frame > *:not(.bp-backdrop) {
  position: relative;
  z-index: 1;
}
.bp-backdrop {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
}
.bp-backdrop-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.bp-backdrop-scrim {
  position: absolute;
  inset: 0;
}
.bp-surface {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.bp-media {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.bp-text {
  text-wrap: balance;
  overflow-wrap: break-word;
}
</style>
</head>
<body data-blueprint="${esc(blueprint.id)}" data-bucket="${esc(bucket)}" data-width="${target.width}" data-height="${target.height}">
${bodyHtml}
</body>
</html>`;
}

const MASTER_CAMPAIGN_TARGETS: Record<MasterCampaignFormat, BlueprintTarget> = {
  'og-card': { width: 1200, height: 630 },
  banner: { width: 1584, height: 396 },
  'post-card': { width: 1080, height: 1350 },
};

const MASTER_CAMPAIGN_ROOT: FrameNode = {
  type: 'Frame',
  surface: { $slot: 'surface', fallback: 'brand' },
  padding: {
    landscape: 56,
    portrait: 64,
    'ultra-wide': [32, 56],
    square: 56,
  },
  children: [
    {
      type: 'Backdrop',
      kind: 'brand-gradient',
      opacity: 0.16,
    },
    {
      type: 'Split',
      ratio: {
        landscape: [1.05, 0.95],
        portrait: [0.46, 0.54],
        'ultra-wide': [1.25, 0.75],
        square: [0.5, 0.5],
      },
      direction: {
        landscape: 'row',
        portrait: 'column',
        'ultra-wide': 'row',
        square: 'column',
      },
      collapseBelowAr: 1.1,
      gap: {
        landscape: 48,
        portrait: 40,
        'ultra-wide': 40,
        square: 36,
      },
      children: [
        {
          type: 'Stack',
          direction: 'column',
          justify: 'space-between',
          gap: 24,
          fill: true,
          children: [
            {
              type: 'LogoLockup',
              opticalHeightPx: 34,
            },
            {
              type: 'Stack',
              direction: 'column',
              gap: 16,
              children: [
                {
                  type: 'Badge',
                  slot: 'eyebrow',
                  tone: 'accent',
                  hideWhen: ['ultra-wide'],
                },
                {
                  type: 'TextBlock',
                  slot: 'headline',
                  role: 'display',
                  baseSizePx: {
                    landscape: 52,
                    portrait: 64,
                    'ultra-wide': 42,
                    square: 50,
                  },
                  minSizePx: 28,
                  maxLines: {
                    landscape: 3,
                    portrait: 4,
                    'ultra-wide': 2,
                    square: 3,
                  },
                },
                {
                  type: 'TextBlock',
                  slot: 'subcopy',
                  role: 'body',
                  baseSizePx: 22,
                  minSizePx: 16,
                  maxLines: 3,
                  hideWhen: ['ultra-wide'],
                },
                {
                  type: 'MetricBlock',
                  valueSlot: 'metricValue',
                  labelSlot: 'metricLabel',
                  layout: 'pill',
                  hideWhen: ['ultra-wide'],
                },
              ],
            },
            {
              type: 'TextBlock',
              slot: 'link',
              role: 'caption',
              format: 'domain-only',
              hideWhen: ['ultra-wide'],
            },
          ],
        },
        {
          type: 'Surface',
          tone: 'panel',
          radius: 20,
          padding: 18,
          elevation: 'md',
          children: [
            {
              type: 'MediaSlot',
              slot: 'productImage',
              roles: ['product', 'lifestyle'],
              fit: 'contain',
              minWidth: 400,
              frameStyle: 'device-card',
            },
          ],
        },
      ],
    },
  ],
};

/**
 * Creates a single master campaign Blueprint adapting cleanly across 3 aspect ratios:
 * - `og-card`: 1200×630 (landscape)
 * - `banner`: 1584×396 (ultra-wide)
 * - `post-card`: 1080×1350 (portrait)
 */
export function createMasterCampaignBlueprint(format: MasterCampaignFormat): Blueprint {
  return {
    id: `master-campaign-${format}`,
    version: '2.0.0',
    target: { ...MASTER_CAMPAIGN_TARGETS[format] },
    requiresMedia: ['product'],
    root: MASTER_CAMPAIGN_ROOT,
  };
}
