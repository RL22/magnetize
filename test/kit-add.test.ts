import { expect, test } from 'bun:test';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkKit } from '../src/kit-tools';
import { defaultImages, loadKit, KITS_DIR } from '../src/kit';
import { kitAdd, kitImport } from '../src/kit-add';
import { tempRoot } from './helpers';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
function setup() {
  const root = tempRoot(), kit = join(root, 'kit'), src = join(root, 'src');
  cpSync(join(KITS_DIR, 'sample'), kit, { recursive: true });
  mkdirSync(src);
  return { kit, src, root };
}
const put = (dir: string, name: string, data: string | Buffer) => { const p = join(dir, name); writeFileSync(p, data); return p; };

test('default image: stored under assets/defaults, kit still checks and the key resolves', () => {
  const { kit, src } = setup();
  const r = kitAdd(kit, put(src, 'Pic One.SVG', SVG), 'default-image', { key: 'lifestyle-5' });
  expect(r.placed).toEqual(['assets/defaults/lifestyle-5.svg']);
  expect(defaultImages(loadKit(kit))['lifestyle-5']).toBe('lifestyle-5.svg');
  expect(checkKit(kit)).toEqual([]);
  // same bytes again is fine, different bytes under the same key is refused
  expect(kitAdd(kit, put(src, 'again.svg', SVG), 'default-image', { key: 'lifestyle-5' }).placed.length).toBe(1);
  expect(() => kitAdd(kit, put(src, 'other.svg', SVG.replace('10"', '11"')), 'default-image', { key: 'lifestyle-5' })).toThrow('already exists');
  expect(() => kitAdd(kit, put(src, 'x.svg', SVG), 'default-image', { key: 'lifestyle-1' })).toThrow('already exists');
});

test('key must be a plain slug; traversal is refused', () => {
  const { kit, src } = setup();
  const f = put(src, 'a.svg', SVG);
  for (const key of ['../../evil', 'a/b', 'Up', '1abc', '', undefined]) expect(() => kitAdd(kit, f, 'default-image', { key })).toThrow('--key');
  expect(existsSync(join(kit, '..', 'evil.svg'))).toBe(false);
});

test('brand asset: PNG logo writes logo.png and svg wrappers; other art goes to graphics', () => {
  const { kit, src } = setup();
  const png = readFileSync(join(kit, 'assets/logo.png'));
  rmSync(join(kit, 'assets/logo.png'));
  rmSync(join(kit, 'assets/logo.svg'));
  const r = kitAdd(kit, put(src, 'Logo.png', png), 'brand-asset');
  expect(r.placed).toContain('assets/logo.png');
  expect(readFileSync(join(kit, 'assets/logo.svg'), 'utf8')).toContain('data:image/png;base64');
  expect(existsSync(join(kit, 'assets/logo-on-dark.svg'))).toBe(true);
  expect(kitAdd(kit, put(src, 'swirl mark.svg', SVG), 'brand-asset').placed).toEqual(['assets/graphics/swirl-mark.svg']);
  expect(() => kitAdd(kit, put(src, 'logo.png', Buffer.from('not a png')), 'brand-asset')).toThrow();
  expect(() => kitAdd(kit, put(src, 'photo.jpg', Buffer.from([0xff, 0xd8, 1])), 'brand-asset')).toThrow('PNG or SVG');
});

test('template goes to the inbox, never live', () => {
  const { kit, src } = setup();
  const r = kitAdd(kit, put(src, 'Promo Card.html', '<html></html>'), 'template');
  expect(r.placed).toEqual(['templates/inbox/promo-card.html']);
  expect(readFileSync(join(kit, 'templates/inbox/README.md'), 'utf8')).toContain('promo-card.html: needs a slots.json and a design review');
  expect(existsSync(join(kit, 'templates/inbox/slots.json'))).toBe(false);
  expect(checkKit(kit)).toEqual([]);
  expect(() => kitAdd(kit, put(src, 'x.png', SVG), 'template')).toThrow('.html');
});

test('one-off places nothing and names the file; skip is a no-op', () => {
  const { kit, src } = setup();
  const f = put(src, 'once.png', 'x');
  const r = kitAdd(kit, f, 'one-off');
  expect(r.placed).toEqual([]);
  expect(r.note).toContain('once.png');
  expect(r.note).toContain('will not be reused');
  expect(kitAdd(kit, f, 'skip')).toMatchObject({ placed: [] });
});

test('safety: bad extension, oversize, symlink, missing, directory, hostile SVG', () => {
  const { kit, src } = setup();
  expect(() => kitAdd(kit, put(src, 'a.gif', 'x'), 'default-image', { key: 'k' })).toThrow('unsupported file type');
  expect(() => kitAdd(kit, put(src, 'a.exe', 'x'), 'brand-asset')).toThrow('unsupported');
  expect(() => kitAdd(kit, put(src, 'big.svg', Buffer.alloc(10_000_001, 32)), 'default-image', { key: 'big' })).toThrow('too large');
  expect(() => kitAdd(kit, put(src, 'logo-big.svg', Buffer.alloc(2_000_001, 32)), 'brand-asset')).toThrow('too large');
  const real = put(src, 'real.svg', SVG);
  symlinkSync(real, join(src, 'link.svg'));
  expect(() => kitAdd(kit, join(src, 'link.svg'), 'default-image', { key: 'lnk' })).toThrow('symlink');
  expect(() => kitAdd(kit, join(src, 'nope.svg'), 'default-image', { key: 'nope' })).toThrow('not found');
  mkdirSync(join(src, 'd.svg'));
  expect(() => kitAdd(kit, join(src, 'd.svg'), 'default-image', { key: 'dir' })).toThrow('regular file');
  const bad = [
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.test/a.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="http://evil.test/a.svg#x"/></svg>',
  ];
  bad.forEach((s, i) => expect(() => kitAdd(kit, put(src, `bad${i}.svg`, s), 'default-image', { key: `bad-${i}` })).toThrow('SVG'));
  expect(existsSync(join(kit, 'assets/defaults/bad-0.svg'))).toBe(false);
});

test('never overwrites a different file; names are sanitized', () => {
  const { kit, src } = setup();
  writeFileSync(join(kit, 'assets/graphics/mark.svg'), SVG.replace('10"', '12"'));
  expect(() => kitAdd(kit, put(src, 'mark.svg', SVG), 'brand-asset')).toThrow('already exists');
  expect(readFileSync(join(kit, 'assets/graphics/mark.svg'), 'utf8')).toContain('12"');
  expect(kitAdd(kit, put(src, '..weird  Name!!.svg', SVG), 'brand-asset').placed).toEqual(['assets/graphics/weird-name.svg']);
});

test('import without a terminal prints the kit add line for each file and changes nothing', async () => {
  const { kit, src } = setup();
  put(src, 'logo-main.png', 'x'); put(src, 'hero.jpg', 'x'); put(src, 'page.html', 'x'); put(src, '.hidden.png', 'x'); put(src, 'notes.txt', 'x');
  const out = await kitImport(kit, src);
  expect(out).toContain('magnetize kit add kit ');
  expect(out).toMatch(/logo-main\.png"? --as brand-asset/);
  expect(out).toMatch(/hero\.jpg"? --as default-image --key <image-key>/);
  expect(out).toMatch(/page\.html"? --as template/);
  expect(out).not.toContain('.hidden');
  expect(existsSync(join(kit, 'assets/defaults/hero.jpg'))).toBe(false);
});

test('import asks per file with an injected prompt and prints a summary', async () => {
  const { kit, src } = setup();
  put(src, 'a.svg', SVG); put(src, 'b.html', '<p>'); put(src, 'c.svg', SVG); put(src, 'd.svg', SVG);
  const answers = ['2', 'fresh-1', '3', '5', 'q'], asked: string[] = [];
  const out = await kitImport(kit, src, async (q) => { asked.push(q); return answers.shift()!; });
  expect(asked[0]).toContain('What would you like to do with a.svg?');
  expect(existsSync(join(kit, 'assets/defaults/fresh-1.svg'))).toBe(true);
  expect(existsSync(join(kit, 'templates/inbox/b.html'))).toBe(true);
  expect(existsSync(join(kit, 'assets/graphics/c.svg'))).toBe(false);
  expect(out).toContain('Import summary');
  expect(out).toContain('stopped at your request');
  expect(checkKit(kit)).toEqual([]);
});
