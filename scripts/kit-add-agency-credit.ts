// Three post-card layouts computed the agency credit and then dropped it: announcement and event
// had no element for it, product-stat had no bottom row. Each now prints {{stripRight}} in the
// layout's own footer, so a card that names an agency credits it. Safe to re-run.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KITS = join(import.meta.dir, '..', 'brand-kit');

const SUPPORT_CSS = `.support { display: flex; justify-content: space-between; align-items: flex-end; gap: calc(var(--u) * 24); }
.support .credit { font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: calc(var(--u) * 22); font-weight: 500; opacity: .75; white-space: nowrap; }`;
const DETAILS_CSS = `.details .credit { margin-left: auto; font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: calc(var(--u) * 22); opacity: .8; }
.details .credit::before { content: none; }`;
const CREDIT_CSS = `.credit { position: absolute; right: calc(var(--u) * 72); bottom: calc(var(--u) * 24); font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: calc(var(--u) * 20); opacity: .8; }`;

let files = 0;
for (const kit of readdirSync(KITS)) {
  const dir = join(KITS, kit, 'templates', 'post-card');
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.html'))) {
    const path = join(dir, name);
    let html = readFileSync(path, 'utf8');
    if (html.includes('{{stripRight}}')) continue;
    const addCss = (css: string) => {
      if (!html.includes('</style>')) return;
      html = html.replace('</style>', `${css}\n</style>`);
    };

    if (name === 'announcement.html') {
      const next = html.replace(
        /<div class="support"([^>]*)>\{\{supporters\}\}<\/div>/,
        '<div class="support"$1><span>{{supporters}}</span><span class="credit">{{stripRight}}</span></div>',
      );
      if (next === html) continue;
      html = next;
      addCss(SUPPORT_CSS);
    } else if (name === 'event.html') {
      const next = html.replace(/(<div class="details[^"]*"[^>]*>)([^\n]*?)(<\/div>)/, '$1$2<span class="credit">{{stripRight}}</span>$3');
      if (next === html) continue;
      html = next;
      addCss(DETAILS_CSS);
    } else if (name === 'product-stat.html') {
      const next = html.replace(/(<div class="tagline"[^>]*>[^<]*<\/div>)/, '$1\n  <div class="credit">{{stripRight}}</div>');
      if (next === html) continue;
      html = next;
      addCss(CREDIT_CSS);
    } else {
      continue;
    }
    writeFileSync(path, html);
    files += 1;
    console.log(`${kit}/${name}`);
  }
}
console.log(`${files} file(s) updated`);