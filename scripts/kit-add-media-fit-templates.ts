// Replaces the hardcoded crop in the templates with the decision the renderer supplies.
//   post-card announcement / photo-headline: object-fit: cover; object-position: {{focus}}
//   post-card product-stat:                  object-fit: contain; object-position: center
//   banner header .art:                      object-fit: cover; object-position: left center
// Files that already use {{fit}} are left alone, so this is safe to re-run.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KITS = join(import.meta.dir, '..', 'brand-kit');
const RULES: Array<[RegExp, string]> = [
  [/object-fit:\s*cover;\s*object-position:\s*\{\{focus\}\}/g, 'object-fit: {{fit}}; object-position: {{focus}}'],
  [/object-fit:\s*contain;\s*object-position:\s*center;/g, 'object-fit: {{fit}}; object-position: {{focus}};'],
  [/object-fit:\s*cover;\s*object-position:\s*left center;/g, 'object-fit: {{fit}}; object-position: {{focus}};'],
  // before-after paints the slot image as a dimmed full-card backdrop.
  [/object-fit:\s*cover;\s*opacity:\s*\.55;/g, 'object-fit: {{fit}}; object-position: {{focus}}; opacity: .55;'],
  // northstar's banner art column hardcoded cover and ignored the renderer's decision.
  [/\.art \{ width: 100%; height: 100%; object-fit: cover; display: block; \}/g, '.art { width: 100%; height: 100%; object-fit: {{fit}}; object-position: {{focus}}; display: block; }'],
];

let files = 0;
let edits = 0;
for (const kit of readdirSync(KITS)) {
  for (const family of ['post-card', 'banner']) {
    const dir = join(KITS, kit, 'templates', family);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.html'))) {
      const path = join(dir, name);
      let html = readFileSync(path, 'utf8');
      if (html.includes('{{fit}}')) continue;
      let changed = 0;
      for (const [find, replace] of RULES) {
        html = html.replace(find, (m) => {
          // product-stat's declaration ends with ";" already; the replacement adds one.
          changed += 1;
          return replace;
        });
      }
      if (!changed) continue;
      writeFileSync(path, html.replace(/;;/g, ';'));
      files += 1;
      edits += changed;
      console.log(`${kit}/${family}/${name}: ${changed}`);
    }
  }
}
console.log(`${edits} declaration(s) in ${files} file(s)`);