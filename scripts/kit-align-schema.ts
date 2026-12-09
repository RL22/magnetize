// Aligns each kit's schema with what the templates actually render. Safe to run repeatedly: every
// edit is a merge, and a file is only written when the result differs from what is on disk.
//  1. altText: required only on the layouts whose template emits it. Elsewhere it stays available
//     but is not demanded — a stat card has no image to describe.
//  2. image slots that accepted any media class name their roles.
//  3. post-card gains layoutMeta so its image layouts are media-gated like carousel/og-card/banner.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KITS = join(import.meta.dir, '..', 'brand-kit');

// Layouts that actually emit altText, per family. post-card: announcement/photo-headline/
// product-stat templates use alt="{{altText}}"; before-after uses alt="". carousel/og-card/banner
// emit it from the renderer on their media branches only.
const ALT_RENDERS: Record<string, string[]> = {
  'post-card': ['announcement', 'photo-headline', 'product-stat'],
  carousel: ['product-walkthrough', 'customer-spotlight'],
  'og-card': ['photo-split', 'product-split'],
  banner: ['product-strip'],
  'one-pager': [],
};

const IMAGE_ROLES: Record<string, string[]> = {
  // A card hero is lifestyle or product photography, never a partner logo or a UI icon.
  'post-card': ['lifestyle', 'product'],
  // A banner may also carry a pre-built social card or a brand gradient plate.
  banner: ['lifestyle', 'product', 'og:image', 'decoration'],
};

const POST_CARD_GATING: Record<string, string[]> = {
  'photo-headline': ['lifestyle'],
  'before-after': ['lifestyle'],
  announcement: ['lifestyle'],
  'product-stat': ['product'],
};

type SlotsFile = {
  layouts?: string[];
  slots?: Array<{ name: string; kind?: string; required?: boolean; requiredOn?: string[]; mediaRoles?: string[] }>;
  layoutMeta?: Record<string, { requiresMedia?: string[] } & Record<string, unknown>>;
};

let written = 0;
let skipped = 0;
for (const kit of readdirSync(KITS)) {
  const tplDir = join(KITS, kit, 'templates');
  if (!existsSync(tplDir)) continue;
  for (const family of readdirSync(tplDir)) {
    const file = join(tplDir, family, 'slots.json');
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    const def = JSON.parse(text) as SlotsFile;
    if (!Array.isArray(def.slots)) continue;

    let changed = false;
    const alt = def.slots.find((s) => s.name === 'altText');
    if (alt && ALT_RENDERS[family]) {
      const on = ALT_RENDERS[family].filter((l) => (def.layouts ?? []).includes(l));
      if (alt.required !== false) {
        alt.required = false;
        changed = true;
      }
      if (JSON.stringify(alt.requiredOn ?? []) !== JSON.stringify(on)) {
        if (on.length) alt.requiredOn = on;
        else delete alt.requiredOn;
        changed = true;
      }
    }

    const imageRoles = IMAGE_ROLES[family];
    if (imageRoles) {
      for (const s of def.slots) {
        if (s.name !== 'image' || s.kind !== 'image' || s.mediaRoles?.length) continue;
        s.mediaRoles = [...imageRoles];
        changed = true;
      }
    }

    if (family === 'post-card') {
      const meta = (def.layoutMeta ??= {});
      for (const [layout, roles] of Object.entries(POST_CARD_GATING)) {
        if (!(def.layouts ?? []).includes(layout)) continue;
        if (JSON.stringify(meta[layout]?.requiresMedia ?? []) === JSON.stringify(roles)) continue;
        meta[layout] = { ...(meta[layout] ?? {}), requiresMedia: [...roles] };
        changed = true;
      }
      // An empty layoutMeta that this pass did not fill is not worth creating.
      if (!Object.keys(meta).length) delete def.layoutMeta;
    }

    if (!changed) {
      skipped += 1;
      continue;
    }
    const next = JSON.stringify(def, null, 2) + '\n';
    writeFileSync(file, next);
    written += 1;
    console.log(`updated ${kit}/${family}`);
  }
}
console.log(`${written} file(s) written · ${skipped} already aligned`);