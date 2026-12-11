// Aligns each kit's generated CSS with the fonts the kit actually ships.
//   - styles/post.css: --font-sans names an embedded family, not the detected one that has no file
//     (naming it made every card fall back to the machine's system sans).
//   - theme.css: each @font-face names the single family its src file belongs to, and body stacks
//     name the shipped sans.
// The sample kit is skipped: it already ships the family it names, and its theme.css is hand-tuned.
import { readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncKitTheme } from '../src/kit-theme';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'brand-kit');
for (const k of readdirSync(ROOT)) {
  const dir = join(ROOT, k);
  if (k === 'sample' || !existsSync(join(dir, 'kit.json'))) continue;
  syncKitTheme(dir, { writeLogos: false });
  console.log('aligned', k);
}