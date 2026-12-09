import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export type Family = 'post-card' | 'carousel' | 'og-card' | 'text' | 'banner' | 'one-pager';
export type MediaRole = 'product' | 'lifestyle' | 'decoration' | 'client.logo' | 'employee.avatar' | 'og:image';
export type SurfaceName = 'alabaster' | 'night' | 'cream' | 'white';
export type BackdropKind = 'none' | 'wave' | 'gradient' | 'photo-bleed';

export type LayoutMeta = {
  requiresMedia?: MediaRole[];
  defaultSurface?: SurfaceName;
  backdrop?: BackdropKind;
  description?: string;
};

export type LayerConfig = {
  surfaces?: SurfaceName[];
  defaultSurface?: SurfaceName;
  backdrop?: BackdropKind;
};

export type SlotDef = {
  name: string;
  // image: "default:<key>", a file in the kit's assets/defaults/.
  kind: 'free' | 'quote-id' | 'number-id' | 'brand-stat' | 'url' | 'image' | 'enum' | 'media-position';
  values?: string[];
  mediaRoles?: MediaRole[];
  maxLen?: number;
  maxLenByChannel?: Record<string, number>;
  required?: boolean;
  /**
   * Required only on these layouts. The slot stays available everywhere (so existing copy is not
   * invalidated) but the scaffold and the check only demand it where the template renders it —
   * e.g. altText on the image layouts, not on a stat card that shows no image.
   */
  requiredOn?: string[];
  channels?: string[];
  layouts?: string[];
  help?: string;
  // Variants of a set must follow the set's value for this slot; writing their own is a BLOCK.
  locked?: boolean;
};

export type Size = { width: number; height: number };
export type FamilyDef = {
  slots: SlotDef[];
  layouts: string[];
  channels: string[];
  // Keyed "layout" or "layout@channel"; the channel-specific key wins.
  sizes: Record<string, Size>;
  // Layout -> channels it may be used on. A layout not listed here is allowed on every channel.
  combos?: Record<string, string[]>;
  layers?: LayerConfig;
  layoutMeta?: Record<string, LayoutMeta>;
};

export const sizeFor = (def: FamilyDef | undefined, layout: string, channel: string): Size | null =>
  def ? (def.sizes[`${layout}@${channel}`] ?? def.sizes[layout] ?? null) : null;
export const layoutAllowed = (def: FamilyDef | undefined, layout: string, channel: string) =>
  Boolean(def && def.layouts.includes(layout) && def.channels.includes(channel) && (def.combos?.[layout]?.includes(channel) ?? true));

export type Tokens = { colors: Record<string, string>; fonts: { sans: string; mono: string } };
export type BrandSource = { id: string; text: string; value: string; attribution: string; url: string };
export type BannedPattern = { label: string; pattern: string; flags?: string };
export type KitRules = { patterns: BannedPattern[] };
export type KitConfig = {
  name: string; brandName: string; theme: string; logoAlt: string; homeUrl: string; footer: string; figureNote: string;
  fonts: { family: string; file: string; weight: string }[];
};
// Brand facts the claim checks need; see src/engine/claims.js (brandOf).
export type BrandRules = { allowedUrls: string[]; allowedEmails?: string[]; placeholderEmails?: string[]; productNames?: string[]; [key: string]: unknown };
export type Playbook = { name: string; path: string; text: string };
export type Kit = {
  dir: string;
  config: KitConfig;
  claims: BrandRules;
  playbooks: Playbook[];
  tokens: Tokens;
  families: Record<Exclude<Family, 'one-pager'>, FamilyDef> & Partial<Record<'one-pager', FamilyDef>>;
  brandSources: BrandSource[];
  rules: KitRules;
};

export const SAMPLE_KIT_DIR = join(import.meta.dir, '..', 'brand-kit', 'sample');
export const KITS_DIR = process.env.DIALED_BRAND_KITS_DIR ? resolve(process.env.DIALED_BRAND_KITS_DIR) : join(import.meta.dir, '..', 'brand-kit');

// DIALED_KIT / MAGNETIZE_KIT is a kit name or folder. Without it: the one installed brand kit, else the sample.
export function resolveKitDir(choice = process.env.MAGNETIZE_KIT || process.env.DIALED_KIT, kitsDir = KITS_DIR): string {
  if (choice) return choice.includes('/') ? resolve(choice) : join(kitsDir, choice);
  if (!existsSync(kitsDir)) return join(kitsDir, 'sample');
  const brands = readdirSync(kitsDir).filter((n) => n !== 'sample' && existsSync(join(kitsDir, n, 'kit.json'))).sort();
  if (brands.length > 1) throw new Error(`several brand kits installed (${brands.join(', ')}); set DIALED_KIT`);
  return join(kitsDir, brands[0] ?? 'sample');
}

export const DEFAULT_KIT_DIR = (() => {
  try {
    return resolveKitDir();
  } catch {
    const brands = readdirSync(KITS_DIR)
      .filter((n) => n !== 'sample' && existsSync(join(KITS_DIR, n, 'kit.json')))
      .sort();
    return join(KITS_DIR, brands[0] ?? 'sample');
  }
})();

export function activeKitDir(): string {
  const slugOrPath =
    process.env.MAGNETIZE_BRAND_KIT ||
    process.env.MAGNETIZE_KIT ||
    process.env.DIALED_BRAND_KIT ||
    process.env.DIALED_KIT;
  if (slugOrPath) {
    return slugOrPath.includes('/') ? resolve(slugOrPath) : join(KITS_DIR, slugOrPath);
  }
  return DEFAULT_KIT_DIR;
}

// Resolve a campaign's bound brand kit from stories/<storyId>/brief.json, falling back to activeKitDir().
export function storyKitDir(root: string, storyId: string): string {
  const briefPath = join(root, 'stories', storyId, 'brief.json');
  if (existsSync(briefPath)) {
    try {
      const brief = JSON.parse(readFileSync(briefPath, 'utf8')) as { kit?: unknown };
      const slug = typeof brief.kit === 'string' ? brief.kit.trim().toLowerCase() : '';
      if (slug && /^[a-z0-9][a-z0-9-]*$/.test(slug)) {
        const kitsRoot = process.env.MAGNETIZE_HOME
          ? join(process.env.MAGNETIZE_HOME, 'brand-kit')
          : process.env.DIALED_BRAND_KITS_DIR || KITS_DIR;
        const candidate = join(kitsRoot, slug);
        if (existsSync(join(candidate, 'kit.json'))) return candidate;
      }
    } catch {
      // ignore invalid brief.json
    }
  }
  return activeKitDir();
}

export function playbooks(dir: string): Playbook[] {
  const folder = join(dir, 'playbooks');
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((n) => n.endsWith('.md')).sort()
    .map((name) => ({ name, path: join(folder, name), text: readFileSync(join(folder, name), 'utf8') }));
}

export function loadKit(dir: string): Kit {
  if (existsSync(join(dir, '.dialed-incomplete'))) throw new Error('brand kit initialization was interrupted; inspect or remove the incomplete kit before retrying');
  function read<T>(...path: string[]): T {
    return JSON.parse(readFileSync(join(dir, ...path), 'utf8'));
  }

  // A kit made before the banner family existed simply offers no banners.
  function family(name: Family): FamilyDef {
    if (name === 'banner' && !existsSync(join(dir, 'templates', name, 'slots.json'))) return { slots: [], layouts: [], channels: [], sizes: {} };
    return read<FamilyDef>('templates', name, 'slots.json');
  }

  const families: Record<string, FamilyDef> = {
    'post-card': family('post-card'),
    carousel: family('carousel'),
    'og-card': family('og-card'),
    text: family('text'),
    banner: family('banner'),
  };
  if (existsSync(join(dir, 'templates', 'one-pager', 'slots.json'))) {
    families['one-pager'] = family('one-pager');
  }

  return {
    dir,
    config: read<KitConfig>('kit.json'),
    claims: read<BrandRules>('rules', 'claims.json'),
    playbooks: playbooks(dir),
    tokens: read<Tokens>('tokens.json'),
    families: families as Kit['families'],
    brandSources: read<{ sources: BrandSource[] }>('sources', 'brand.json').sources,
    rules: read<KitRules>('rules', 'banned.json'),
  };
}

export function slotsFor(kit: Kit, family: Family, layout: string, channel: string): SlotDef[] {
  const spec = kit.families[family];
  if (!spec || !layoutAllowed(spec, layout, channel)) return [];
  return spec.slots.filter((slot) =>
    (!slot.layouts || slot.layouts.includes(layout)) && (!slot.channels || slot.channels.includes(channel)),
  );
}

const DEFAULT_IMAGE = /^([a-z0-9-]+)\.(svg|png|jpe?g|webp|avif)$/;
// Keys of the images the kit ships for image slots: assets/defaults/<key>.<ext>.
export function defaultImages(kit: Kit): Record<string, string> {
  const folder = join(kit.dir, 'assets', 'defaults');
  if (!existsSync(folder)) return {};
  return Object.fromEntries(readdirSync(folder).sort().flatMap((n) => { const m = DEFAULT_IMAGE.exec(n); return m ? [[m[1], n]] : []; }));
}

export function inferMediaRole(key: string): MediaRole {
  const lower = key.toLowerCase();
  if (lower.startsWith('product-')) return 'product';
  if (lower.startsWith('lifestyle-')) return 'lifestyle';
  if (lower.startsWith('client-logo-')) return 'client.logo';
  if (lower.startsWith('og-image-')) return 'og:image';
  if (lower.startsWith('avatar-') || lower.startsWith('employee-avatar-') || lower.startsWith('client-avatar-')) return 'employee.avatar';
  return 'decoration';
}

/**
 * The sans family a kit can actually render. Onboarding records the family it detected on the
 * brand's site in tokens.fonts.sans but does not capture the file, so a kit can name a family it
 * does not ship — the browser then falls back to the machine's system sans. Cards, the theme CSS
 * and the review page all resolve through here so they agree on one answer.
 */
export function resolveSansFont(
  shipped: Array<{ family?: string }>,
  detected?: string | null,
): { family: string; detected: string | null; substituted: boolean } {
  const families = shipped.map((f) => (f.family ?? '').trim()).filter(Boolean);
  const named = detected?.trim() || null;
  const matched = named ? families.find((f) => f.toLowerCase() === named.toLowerCase()) : undefined;
  const family = matched ?? families[0] ?? named ?? 'Inter';
  return { family, detected: named, substituted: Boolean(named && !matched && families[0]) };
}

export const sansFontFor = (kit: Kit) => resolveSansFont(kit.config.fonts, kit.tokens.fonts?.sans);

// Same rule for the mono family: name an embedded one, preferring a shipped mono.
export function monoFontFor(kit: Kit): string {
  const shipped = (kit.config.fonts ?? []).map((f) => (f.family ?? '').trim()).filter(Boolean);
  const detected = kit.tokens.fonts?.mono?.trim() || null;
  const matched = detected ? shipped.find((f) => f.toLowerCase() === detected.toLowerCase()) : undefined;
  return matched ?? shipped.find((f) => /mono/i.test(f)) ?? detected ?? 'ui-monospace';
}

export function availableMediaRoles(kit: Kit): Set<MediaRole> {
  const roles = new Set<MediaRole>();
  for (const key of Object.keys(defaultImages(kit))) {
    roles.add(inferMediaRole(key));
  }
  return roles;
}

export function defaultImagesByRoles(kit: Kit, roles?: MediaRole[]): Record<string, string> {
  const all = defaultImages(kit);
  if (!roles || !roles.length) return all;
  const allow = new Set<MediaRole>(roles);
  return Object.fromEntries(Object.entries(all).filter(([key]) => allow.has(inferMediaRole(key))));
}

/**
 * The media roles a layout needs but the kit does not have, or null when the layout can render.
 * A layout that declares requiresMedia is only offered — and only accepts an asset — when every
 * required role has at least one default image, so a photo card can never ship without its photo.
 */
export function layoutMediaGap(kit: Kit, family: Family, layout: string): MediaRole[] | null {
  const req = kit.families[family]?.layoutMeta?.[layout]?.requiresMedia;
  if (!req?.length) return null;
  const have = availableMediaRoles(kit);
  const missing = req.filter((role) => !have.has(role));
  return missing.length ? missing : null;
}

export function unlockedLayouts(kit: Kit, family: Family): string[] {
  const def = kit.families[family];
  if (!def) return [];
  return def.layouts.filter((layout) => !layoutMediaGap(kit, family, layout));
}
