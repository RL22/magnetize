// Aligns each kit's schema with what the templates actually render.
//  1. altText: required only on the layouts whose template emits it (see the table below, derived
//     from templates/post-card/*.html and src/families/*.ts). Elsewhere it stays available but is
//     not demanded — a stat card has no image to describe.
//  2. image slots that accepted any media class now name their roles.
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

let slotsFiles = 0;
let altGated = 0;
let rolesAdded = 0;
let gated = 0;

for (const kit of readdirSync(KITS)) {
  const tplDir = join(KITS, kit, 'templates');
  if (!existsSync(tplDir)) continue;
  for (const family of readdirSync(tplDir)) {
    const file = join(tplDir, family, 'slots.json');
    if (!existsSync(file)) continue;
    const def = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(def.slots)) continue;
    let touched = false;

    const alt = def.slots.find((s: { name: string }) => s.name === 'altText');
    if (alt && ALT_RENDERS[family]) {
      const on = ALT_RENDERS[family].filter((l) => (def.layouts ?? []).includes(l));
      alt.required = false;
      if (on.length) alt.requiredOn = on;
      else delete alt.requiredOn;
      altGated += 1;
      touched = true;
    }

    const imageRoles = IMAGE_ROLES[family];
    if (imageRoles) {
      for (const s of def.slots) {
        if (s.name !== 'image' || s.kind !== 'image' || s.mediaRoles?.length) continue;
        s.mediaRoles = imageRoles;
        rolesAdded += 1;
        touched = true;
      }
    }

    if (family === 'post-card' && !def.layoutMeta) {
      def.layoutMeta = Object.fromEntries(
        Object.entries(POST_CARD_GATING)
          .filter(([layout]) => (def.layouts ?? []).includes(layout))
          .map(([layout, roles]) => [layout, { requiresMedia: roles }]),
      );
      gated += 1;
      touched = true;
    }

    if (touched) {
      writeFileSync(file, JSON.stringify(def, null, 2) + '\n');
      slotsFiles += 1;
    }
  }
}
console.log(`slots files written: ${slotsFiles} · altText gated: ${altGated} · image roles added: ${rolesAdded} · post-card layoutMeta: ${gated}`);