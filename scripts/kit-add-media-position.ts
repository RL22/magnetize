// The app's slots API accepts `mediaPosition` (a focal point), but no kit declared the slot, so
// every focal-point edit was written into copy.md and then rejected as an unknown slot.
// This adds the slot to the layouts that actually render an image, for every installed kit.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KITS = join(import.meta.dir, '..', 'brand-kit');
const SLOT = {
  name: 'mediaPosition',
  kind: 'media-position',
  maxLen: 24,
  required: false,
  help: 'Optional focal point for the image, e.g. "50% 30%" (default: centre).',
};

let touched = 0;
for (const kit of readdirSync(KITS)) {
  const tplDir = join(KITS, kit, 'templates');
  if (!existsSync(tplDir)) continue;
  for (const family of readdirSync(tplDir)) {
    const file = join(tplDir, family, 'slots.json');
    if (!existsSync(file)) continue;
    const def = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(def.slots)) continue;
    const existing = def.slots.find((s: { name: string; kind?: string }) => s.name === 'mediaPosition');
    if (existing) {
      if (existing.kind !== 'media-position') {
        existing.kind = 'media-position';
        writeFileSync(file, JSON.stringify(def, null, 2) + '\n');
        touched += 1;
      }
      continue;
    }
    const images = def.slots.filter((s: { kind?: string }) => s.kind === 'image');
    if (!images.length) continue;
    const unrestricted = images.some((s: { layouts?: string[] }) => !s.layouts || !s.layouts.length);
    const layouts = [...new Set(images.flatMap((s: { layouts?: string[] }) => s.layouts ?? []))].sort();
    const slot = unrestricted ? { ...SLOT } : { ...SLOT, layouts };
    const lastImage = def.slots.map((s: { kind?: string }) => s.kind).lastIndexOf('image');
    def.slots.splice(lastImage + 1, 0, slot);
    writeFileSync(file, JSON.stringify(def, null, 2) + '\n');
    touched += 1;
    console.log(`${kit}/${family}: mediaPosition on ${unrestricted ? 'all layouts' : layouts.join(', ')}`);
  }
}
console.log(`\n${touched} slots.json file(s) updated`);