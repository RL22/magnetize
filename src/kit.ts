import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export type Family = 'post-card' | 'carousel' | 'og-card' | 'text' | 'banner';
export type SlotDef = {
  name: string;
  // image: "default:<key>", a file in the kit's assets/defaults/.
  kind: 'free' | 'quote-id' | 'number-id' | 'brand-stat' | 'url' | 'image';
  maxLen?: number;
  maxLenByChannel?: Record<string, number>;
  required?: boolean;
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
};

export const sizeFor = (def: FamilyDef, layout: string, channel: string): Size | null =>
  def.sizes[`${layout}@${channel}`] ?? def.sizes[layout] ?? null;
export const layoutAllowed = (def: FamilyDef, layout: string, channel: string) =>
  def.layouts.includes(layout) && def.channels.includes(channel) && (def.combos?.[layout]?.includes(channel) ?? true);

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
  families: Record<Family, FamilyDef>;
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
    process.env.MAGNETIZE_KIT ||
    process.env.DIALED_KIT ||
    process.env.MAGNETIZE_BRAND_KIT ||
    process.env.DIALED_BRAND_KIT;
  if (slugOrPath) {
    return slugOrPath.includes('/') ? resolve(slugOrPath) : join(KITS_DIR, slugOrPath);
  }
  return DEFAULT_KIT_DIR;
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

  return {
    dir,
    config: read<KitConfig>('kit.json'),
    claims: read<BrandRules>('rules', 'claims.json'),
    playbooks: playbooks(dir),
    tokens: read<Tokens>('tokens.json'),
    families: {
      'post-card': family('post-card'),
      carousel: family('carousel'),
      'og-card': family('og-card'),
      text: family('text'),
      banner: family('banner'),
    },
    brandSources: read<{ sources: BrandSource[] }>('sources', 'brand.json').sources,
    rules: read<KitRules>('rules', 'banned.json'),
  };
}

export function slotsFor(kit: Kit, family: Family, layout: string, channel: string): SlotDef[] {
  const spec = kit.families[family];
  if (!layoutAllowed(spec, layout, channel)) return [];
  return spec.slots.filter((slot) =>
    (!slot.layouts || slot.layouts.includes(layout)) && (!slot.channels || slot.channels.includes(channel)),
  );
}

const DEFAULT_IMAGE = /^([a-z0-9-]+)\.(svg|png|jpe?g|webp)$/;
// Keys of the images the kit ships for image slots: assets/defaults/<key>.<ext>.
export function defaultImages(kit: Kit): Record<string, string> {
  const folder = join(kit.dir, 'assets', 'defaults');
  if (!existsSync(folder)) return {};
  return Object.fromEntries(readdirSync(folder).sort().flatMap((n) => { const m = DEFAULT_IMAGE.exec(n); return m ? [[m[1], n]] : []; }));
}
