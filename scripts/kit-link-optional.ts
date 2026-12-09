// `link` is validated and required in the post-card and banner families, but no template in either
// family renders it — it only reaches the export sidecar. Requiring it forces writers to produce a
// URL the card never shows, and a wrong URL blocks the asset.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KITS = join(import.meta.dir, '..', 'brand-kit');
let changed = 0;
for (const kit of readdirSync(KITS)) {
  for (const family of ['post-card', 'banner']) {
    const file = join(KITS, kit, 'templates', family, 'slots.json');
    if (!existsSync(file)) continue;
    const def = JSON.parse(readFileSync(file, 'utf8'));
    const slot = def.slots?.find((s: { name: string }) => s.name === 'link');
    if (!slot || slot.required === false) continue;
    slot.required = false;
    writeFileSync(file, JSON.stringify(def, null, 2) + '\n');
    changed += 1;
    console.log(`${kit}/${family}: link required -> optional`);
  }
}
console.log(`\n${changed} file(s) updated`);