// A contained image leaves the card colour showing. Each rule that renders {{fit}} now carries
// {{fillCss}}, a dimmed cover-scaled copy of the same image, so the panel reads as a picture instead
// of a floating rectangle. Safe to re-run.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KITS = join(import.meta.dir, '..', 'brand-kit');
const SKIP = new Set(['before-after.html']); // its image is already a dimmed full-card backdrop

let files = 0;
for (const kit of readdirSync(KITS)) {
  for (const family of ['post-card', 'banner']) {
    const dir = join(KITS, kit, 'templates', family);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.html'))) {
      if (SKIP.has(name)) continue;
      const path = join(dir, name);
      let html = readFileSync(path, 'utf8');
      if (!html.includes('{{fit}}') || html.includes('{{fillCss}}')) continue;
      let changed = 0;
      // Placeholders carry their own braces, so a rule body is "anything except a bare brace".
      const body = String.raw`(?:[^{}]|\{\{[^}]*\}\})*`;
      const rule = new RegExp(`([^{}]*)\\{(${body}\\{\\{fit\\}\\}${body})\\}`, 'g');
      html = html.replace(rule, (whole, selector: string, inner: string) => {
        changed += 1;
        return `${selector}{${inner.trimEnd()} {{fillCss}} }`;
      });
      if (!changed) continue;
      writeFileSync(path, html);
      files += 1;
      console.log(`${kit}/${name}: ${changed}`);
    }
  }
}
console.log(`${files} file(s) updated`);