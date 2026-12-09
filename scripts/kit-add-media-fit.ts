// Declares the `mediaFit` slot on every family that places an image, next to `mediaPosition`.
// Without it a reviewer can only nudge a focal point and hope the crop keeps the content.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KITS = join(import.meta.dir, '..', 'brand-kit');
const SLOT = {
  name: 'mediaFit',
  kind: 'enum',
  values: ['contain', 'cover'],
  help: 'contain fits the whole image; cover fills the frame and crops. Leave empty and the renderer decides from the media role and the image shape.',
};

let added = 0;
let present = 0;
for (const kit of readdirSync(KITS)) {
  const tplDir = join(KITS, kit, 'templates');
  if (!existsSync(tplDir)) continue;
  for (const family of readdirSync(tplDir)) {
    const file = join(tplDir, family, 'slots.json');
    if (!existsSync(file)) continue;
    const def = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(def.slots) || !def.slots.some((s: { kind?: string }) => s.kind === 'image')) continue;
    // Only the layouts whose HTML reads the decision. Offering the control where the renderer
    // hardcodes a fit would turn a real change into a hash change with identical pixels.
    const READERS: Record<string, string[]> = {
      'post-card': ['announcement', 'before-after', 'photo-headline', 'product-stat'],
      banner: ['header'],
      carousel: ['customer-spotlight'],
      'og-card': ['photo-split', 'product-split'],
      'one-pager': [],
    };
    const layouts = READERS[family];
    if (layouts && layouts.length === 0) {
      const before = def.slots.length;
      def.slots = def.slots.filter((s: { name?: string }) => s.name !== 'mediaFit');
      if (def.slots.length !== before) {
        writeFileSync(file, JSON.stringify(def, null, 2) + '\n');
        added += 1;
        console.log(`removed mediaFit from ${kit}/${family} (no layout reads it)`);
      } else present += 1;
      continue;
    }
    const existing = def.slots.find((s: { name?: string }) => s.name === 'mediaFit') as
      | { name?: string; layouts?: string[] }
      | undefined;
    if (existing) {
      if (layouts && JSON.stringify(existing.layouts ?? []) !== JSON.stringify(layouts)) {
        existing.layouts = layouts;
        writeFileSync(file, JSON.stringify(def, null, 2) + '\n');
        added += 1;
        console.log(`gated mediaFit for ${kit}/${family}`);
      } else {
        present += 1;
      }
      continue;
    }
    const slot = { ...SLOT, ...(layouts ? { layouts } : {}) };
    const at = def.slots.findIndex((s: { name?: string }) => s.name === 'mediaPosition');
    if (at >= 0) def.slots.splice(at + 1, 0, slot);
    else def.slots.push(slot);
    writeFileSync(file, JSON.stringify(def, null, 2) + '\n');
    added += 1;
    console.log(`added mediaFit to ${kit}/${family}`);
  }
}
console.log(`${added} added · ${present} already had it`);