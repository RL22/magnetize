// Onboarding: scaffold a brand kit from the sample, and check that all four parts are there.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { INTERNAL_LABEL } from './check';
import { loadKit, KITS_DIR, SAMPLE_KIT_DIR } from './kit';

const NAME = /^[a-z0-9][a-z0-9-]*$/;

// Returns problems; an empty list means the kit is usable. It cannot judge whether the content is yours.
export function checkKit(dir: string): string[] {
  if (existsSync(join(dir, '.dialed-incomplete'))) return ['kit: initialization was interrupted; inspect or remove the incomplete brand kit before retrying'];
  const problems: string[] = [];
  const need = (part: string, ...path: string[]) => {
    if (!existsSync(join(dir, ...path))) problems.push(`${part}: missing ${path.join('/')}`);
  };
  need('tokens', 'tokens.json');
  need('tokens', 'theme.css');
  need('tokens', 'assets', 'logo.svg');
  need('tokens', 'assets', 'logo-on-dark.svg');
  for (const g of ['glow-top', 'blob-back', 'blob-front', 'wave-lines']) need('tokens', 'assets', 'graphics', `${g}.svg`);
  need('rules', 'rules', 'banned.json');
  need('rules', 'rules', 'claims.json');
  need('rules', 'sources', 'brand.json');
  for (const family of ['post-card', 'carousel', 'og-card', 'text']) { // banner is optional: older kits have none
    need('templates', 'templates', family, 'slots.json');
    need('templates', 'templates', family, 'template.html');
  }
  need('templates', 'templates', 'post-card', 'quote.html');
  need('templates', 'styles', 'post.css');
  if (problems.length) return problems;

  let kit;
  try {
    kit = loadKit(dir);
  } catch (e) {
    return [`kit: ${(e as Error).message.split('\n')[0]}`];
  }
  // Brand source text is printed on assets: it must read as customer copy.
  for (const b of kit.brandSources) if (INTERNAL_LABEL.test(b.text)) problems.push(`sources/brand.json: ${b.id} text reads as a placeholder or internal label`);
  for (const key of ['name', 'brandName', 'theme', 'logoAlt', 'homeUrl', 'footer', 'figureNote'] as const) {
    if (!kit.config[key]) problems.push(`kit.json: "${key}" is empty`);
  }
  // A named family with no local file is not a failure. fontCss skips a missing file
  // and the card uses the system font stack. Completeness states that fallback.
  for (const font of kit.config.fonts ?? []) {
    if (!font.family?.trim()) problems.push('kit.json: a font is missing its family');
  }
  if (!kit.claims.allowedUrls?.includes(kit.config.homeUrl)) problems.push('rules: claims.json allowedUrls must include homeUrl');
  for (const p of kit.rules.patterns) {
    try {
      new RegExp(p.pattern, p.flags ?? 'i');
    } catch {
      problems.push(`rules: banned pattern "${p.label}" is not a valid regular expression`);
    }
  }
  if (!readFileSync(join(dir, 'theme.css'), 'utf8').includes(`[data-theme="${kit.config.theme}"]`)) {
    problems.push(`tokens: theme.css has no [data-theme="${kit.config.theme}"] block`);
  }
  if (!kit.playbooks.some((p) => p.text.trim())) problems.push('playbooks: add at least one non-empty playbooks/*.md');
  return problems;
}

// The sample kit is the public placeholder, so its brand notes and logo concepts stay out of a new kit.
const SAMPLE_ONLY = ['BRAND.md', join('assets', 'concepts'), join('assets', 'logo.png')].map((p) => join(SAMPLE_KIT_DIR, p));

export function newKit(name: string, kitsDir = KITS_DIR, prepare?: (staged: string) => void, copyPublished: typeof cpSync = cpSync): string {
  if (!NAME.test(name)) throw new Error('kit names use lowercase letters, digits and hyphens');
  const dir = join(kitsDir, name);
  mkdirSync(kitsDir, { recursive: true });
  const staged = mkdtempSync(join(tmpdir(), 'dialed-kit-'));
  try {
    for (const entry of readdirSync(SAMPLE_KIT_DIR)) cpSync(join(SAMPLE_KIT_DIR, entry), join(staged, entry), { recursive: true, force: false, errorOnExist: true, filter: (src) => !SAMPLE_ONLY.includes(src) });
    const path = join(staged, 'kit.json');
    const config = { ...JSON.parse(readFileSync(path, 'utf8')), name };
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    prepare?.(staged);
    // Claim the name atomically. A failed copy leaves an incomplete directory for inspection.
    try { mkdirSync(dir, { mode: 0o700 }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`${dir} already exists; not overwritten`);
      throw error;
    }
    writeFileSync(join(dir, '.dialed-incomplete'), 'Initialization is incomplete.\n', { flag: 'wx' });
    for (const entry of readdirSync(staged)) copyPublished(join(staged, entry), join(dir, entry), { recursive: true, force: false, errorOnExist: true });
    rmSync(join(dir, '.dialed-incomplete'));
    return dir;
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}
