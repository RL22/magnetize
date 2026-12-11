// Place one file into a brand-kit by role. Contract owned by the kit-add track; see test/kit-add.test.ts.
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { validateLogoPng } from './onboarding';

export const ROLES = ['brand-asset', 'default-image', 'template', 'one-off', 'skip'] as const;
export type Role = (typeof ROLES)[number];

const MAX_BYTES = 10_000_000, MAX_LOGO_BYTES = 2_000_000;
const IMAGE_EXT = ['svg', 'png', 'jpg', 'jpeg', 'webp'];
const KEY = /^[a-z][a-z0-9-]*$/;

// SVG is markup, so refuse anything that can run code or reach out: scripts, on* handlers, external links and urls.
export function checkSvg(text: string): void {
  if (!/<svg[\s>]/i.test(text)) throw new Error('not a valid SVG');
  if (/<\s*script/i.test(text) || /<\s*foreignObject/i.test(text) || /<!ENTITY/i.test(text)) throw new Error('SVG must not contain scripts, foreignObject or entities');
  if (/\son[a-z]+\s*=/i.test(text)) throw new Error('SVG must not contain on* event attributes');
  for (const m of text.matchAll(/(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gis)) {
    const v = m[2].trim();
    if (!(v.startsWith('#') || /^data:image\/(png|jpe?g|webp);base64,/i.test(v))) throw new Error('SVG must not link to external resources');
  }
  if (/@import|url\(\s*["']?\s*(?:https?:|\/\/|javascript:)/i.test(text) || /javascript:/i.test(text)) throw new Error('SVG must not load external resources');
}

function sanitizeName(file: string): string {
  const n = basename(file).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[.-]+/, '').replace(/-+(\.[a-z0-9]+)$/, '$1');
  if (!n) throw new Error(`cannot make a safe file name from ${basename(file)}`);
  return n;
}

const lstatSafe = (p: string) => { try { return lstatSync(p); } catch { return undefined; } };

// Read a regular file (never a symlink) up to a byte cap.
function readSource(file: string, cap: number, what: string): { data: Buffer; abs: string } {
  const abs = resolve(file);
  const info = lstatSafe(abs);
  if (!info) throw new Error(`file not found: ${file}`);
  if (info.isSymbolicLink()) throw new Error('refusing a symlink; pass the real file');
  if (!info.isFile()) throw new Error('not a regular file');
  const fd = openSync(abs, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > cap) throw new Error(`${what} is too large (limit ${cap / 1_000_000} MB)`);
    const buf = Buffer.alloc(st.size);
    let n = 0, r: number;
    while (n < buf.length && (r = readSync(fd, buf, n, buf.length - n, null)) > 0) n += r;
    return { data: buf.subarray(0, n), abs };
  } finally { closeSync(fd); }
}

function checkImage(ext: string, data: Buffer): void {
  if (ext === 'svg') checkSvg(data.toString('utf8'));
  else if (ext === 'png') { if (!data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('not a valid PNG'); }
  else if (ext === 'jpg' || ext === 'jpeg') { if (!(data[0] === 0xff && data[1] === 0xd8)) throw new Error('not a valid JPEG'); }
  else if (ext === 'webp') { if (data.subarray(0, 4).toString('ascii') !== 'RIFF' || data.subarray(8, 12).toString('ascii') !== 'WEBP') throw new Error('not a valid WebP'); }
}

// Write inside the kit only; an identical existing file is fine, a different one is never replaced.
function place(root: string, rel: string, data: Buffer): { path: string; fresh: boolean } {
  const folder = dirname(join(root, rel));
  mkdirSync(folder, { recursive: true });
  const real = realpathSync(folder);
  if (real !== root && !real.startsWith(root + sep)) throw new Error('destination is outside the brand kit');
  const target = join(real, basename(rel)), existing = lstatSafe(target);
  if (existing) {
    if (existing.isSymbolicLink() || !existing.isFile() || !readFileSync(target).equals(data)) throw new Error(`${rel} already exists with different content; rename the file or remove the old one first`);
    return { path: rel, fresh: false };
  }
  writeFileSync(target, data, { flag: 'wx' });
  return { path: rel, fresh: true };
}

export function kitAdd(kitDir: string, file: string, role: Role, opts: { key?: string } = {}): { placed: string[]; note: string } {
  if (!(ROLES as readonly string[]).includes(role)) throw new Error(`role must be one of ${ROLES.join(', ')}`);
  let root: string;
  try { root = realpathSync(kitDir); } catch { throw new Error(`kit not found: ${kitDir}`); }
  if (existsSync(join(root, '.dialed-incomplete'))) throw new Error('brand kit initialization was interrupted');

  if (role === 'skip') return { placed: [], note: `skipped ${basename(file)}; nothing was added to the kit` };
  if (role === 'one-off') {
    const { abs } = readSource(file, MAX_BYTES, 'file');
    return { placed: [], note: `one-off: not saved in the kit. Reference it at ${realpathSync(abs)}; it will not be reused for other stories.` };
  }

  const name = sanitizeName(file), ext = extname(name).slice(1);
  if (role === 'template') {
    if (ext !== 'html') throw new Error('a template must be an .html file');
    const { data } = readSource(file, MAX_BYTES, 'template');
    const rel = join('templates', 'inbox', name);
    const r = place(root, rel, data);
    const readme = join(root, 'templates', 'inbox', 'README.md'), line = `- ${name}: needs a slots.json and a design review before use; it is not registered as a live template.\n`;
    const have = existsSync(readme) ? readFileSync(readme, 'utf8') : '# Template inbox\n\nFiles here are not live. Each needs slots.json and a design review before use.\n\n';
    if (!have.includes(`- ${name}:`)) writeFileSync(readme, have + (have.endsWith('\n') ? '' : '\n') + line);
    return { placed: [r.path], note: `template saved to ${rel} (inbox). It needs a slots.json and a design review before use; it is not live.` };
  }

  if (!IMAGE_EXT.includes(ext)) throw new Error(`unsupported file type .${ext || '(none)'}; allowed: ${IMAGE_EXT.join(', ')}`);
  const isLogoName = /^logo/.test(name);

  if (role === 'default-image') {
    if (!opts.key || !KEY.test(opts.key)) throw new Error('--key is required: lowercase letters, digits and hyphens, starting with a letter (e.g. lifestyle-5)');
    const { data } = readSource(file, MAX_BYTES, 'image');
    checkImage(ext, data);
    const dir = join(root, 'assets', 'defaults');
    if (existsSync(dir)) {
      for (const f of readdirSync(dir)) {
        const m = /^([a-z0-9-]+)\.(svg|png|jpe?g|webp)$/.exec(f);
        if (m && m[1] === opts.key && !(f === `${opts.key}.${ext}` && readFileSync(join(dir, f)).equals(data))) throw new Error(`image key "${opts.key}" already exists; pick a new key`);
      }
    }
    const r = place(root, join('assets', 'defaults', `${opts.key}.${ext}`), data);
    return { placed: [r.path], note: `default image "${opts.key}" saved to ${r.path}${r.fresh ? '' : ' (already there, same bytes)'}` };
  }

  // brand-asset
  if (ext !== 'svg' && ext !== 'png') throw new Error('brand assets must be PNG or SVG');
  if (isLogoName && ext === 'png') {
    const { data } = readSource(file, MAX_LOGO_BYTES, 'logo');
    const dim = validateLogoPng(data);
    const placed = [place(root, join('assets', 'logo.png'), data).path];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${dim.width}" height="${dim.height}" viewBox="0 0 ${dim.width} ${dim.height}"><image width="${dim.width}" height="${dim.height}" href="data:image/png;base64,${data.toString('base64')}"/></svg>\n`;
    for (const n of ['logo.svg', 'logo-on-dark.svg']) {
      if (!lstatSafe(join(root, 'assets', n))) placed.push(place(root, join('assets', n), Buffer.from(svg)).path);
    }
    return { placed, note: `logo saved: ${placed.join(', ')}` };
  }
  const { data } = readSource(file, isLogoName ? MAX_LOGO_BYTES : MAX_BYTES, isLogoName ? 'logo' : 'image');
  checkImage(ext, data);
  const rel = isLogoName ? join('assets', name) : join('assets', 'graphics', name);
  const r = place(root, rel, data);
  return { placed: [r.path], note: `brand asset saved to ${r.path}${r.fresh ? '' : ' (already there, same bytes)'}` };
}

const ROLE_MENU: Record<string, Role | 'quit'> = { '1': 'brand-asset', '2': 'default-image', '3': 'template', '4': 'one-off', '5': 'skip', q: 'quit' };

function suggest(name: string): { role: Role; key?: string } {
  const n = name.toLowerCase(), ext = extname(n).slice(1);
  if (/^logo/.test(n) && (ext === 'png' || ext === 'svg')) return { role: 'brand-asset' };
  if (ext === 'html') return { role: 'template' };
  if (IMAGE_EXT.includes(ext)) return { role: 'default-image', key: '<image-key>' };
  return { role: 'skip' };
}

// Top level plus two folder levels, no dotfiles, at most 200 files; symlinks are never followed.
function listFiles(from: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (out.length >= 200 || e.name.startsWith('.')) continue;
      const p = join(dir, e.name);
      if (e.isFile()) out.push(p);
      else if (e.isDirectory() && depth < 2) walk(p, depth + 1);
    }
  };
  walk(from, 1);
  return out;
}

export async function kitImport(kitDir: string, from: string, ask?: (question: string) => Promise<string>): Promise<string> {
  const st = lstatSafe(from);
  if (!st) throw new Error(`folder not found: ${from}`);
  if (!st.isDirectory()) throw new Error(`not a folder: ${from}`);
  const root = resolve(from), files = listFiles(root);
  if (!files.length) return `no files found in ${from}`;
  const kitName = basename(resolve(kitDir));

  if (!ask && !process.stdin.isTTY) {
    const lines = [`${files.length} file(s) in ${from}. No terminal to ask on, so nothing was added. Run one line per file you want:`, ''];
    for (const f of files) {
      const s = suggest(basename(f));
      lines.push(`${relative(root, f)}  (suggested: ${s.role})`, `  magnetize kit add ${kitName} ${JSON.stringify(f)} --as ${s.role}${s.key ? ` --key ${s.key}` : ''}`);
    }
    lines.push('', 'roles: brand-asset, default-image (needs --key), template, one-off, skip');
    return lines.join('\n');
  }

  const rl = ask ? undefined : createInterface({ input: process.stdin, output: process.stdout });
  const prompt = ask ?? ((q: string) => rl!.question(q));
  const summary: string[] = [];
  try {
    for (const f of files) {
      const name = relative(root, f);
      const answer = (await prompt(`What would you like to do with ${name}?\n  1 brand asset  2 default image  3 new template  4 one-off  5 skip  q quit\n> `)).trim().toLowerCase();
      const choice = ROLE_MENU[answer];
      if (!choice) { summary.push(`${name}: unrecognised answer "${answer}", skipped`); continue; }
      if (choice === 'quit') { summary.push('stopped at your request'); break; }
      try {
        let key: string | undefined;
        if (choice === 'default-image') key = (await prompt(`Key for ${name} (e.g. lifestyle-5): `)).trim();
        const r = kitAdd(kitDir, f, choice, { key });
        summary.push(`${name}: ${r.note}`);
      } catch (e) { summary.push(`${name}: not added, ${(e as Error).message}`); }
    }
  } finally { rl?.close(); }
  return ['Import summary', ...summary.map((s) => `  ${s}`)].join('\n');
}
