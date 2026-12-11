import { expect, test } from 'bun:test';
import { existsSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { initBrandKit, readBrandLogo } from '../src/onboarding';
import { tempRoot } from './helpers';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64');

test('explicit brand details and a local PNG initialize a kit without overwriting', () => {
  const root = tempRoot(), logo = join(root, 'mark.png');
  writeFileSync(logo, png);
  const dir = initBrandKit('acme', { brandName: 'Acme', site: 'https://acme.example/', primary: '#123456', logo }, root);
  expect(statSync(dir).mode & 0o077).toBe(0);
  expect(JSON.parse(readFileSync(join(dir, 'kit.json'), 'utf8'))).toMatchObject({ name: 'acme', brandName: 'Acme', homeUrl: 'https://acme.example/' });
  expect(JSON.parse(readFileSync(join(dir, 'tokens.json'), 'utf8')).colors['color-primary']).toBe('#123456');
  expect(readFileSync(join(dir, 'assets/logo.png'))).toEqual(png);
  expect(readBrandLogo(dir)).toEqual(png);
  writeFileSync(join(dir, '.dialed-incomplete'), 'incomplete');
  expect(() => readBrandLogo(dir)).toThrow('initialization was interrupted');
  rmSync(join(dir, '.dialed-incomplete'));
  expect(JSON.parse(readFileSync(join(dir, 'onboarding.json'), 'utf8'))).toMatchObject({ source: 'user-provided', automaticallyExtracted: false });
  expect(() => initBrandKit('acme', { brandName: 'Changed' }, root)).toThrow();
  expect(JSON.parse(readFileSync(join(dir, 'kit.json'), 'utf8')).brandName).toBe('Acme');
});

test('kit logo cannot resolve outside the kit', () => {
  const root = tempRoot(), external = join(root, 'external.png');
  writeFileSync(external, png);
  const dir = initBrandKit('acme', {}, root);
  expect(JSON.parse(readFileSync(join(dir, 'kit.json'), 'utf8')).brandName).toBe('acme');
  expect(JSON.parse(readFileSync(join(dir, 'sources/brand.json'), 'utf8')).sources).toEqual([]);
  symlinkSync(external, join(dir, 'assets/logo.png'));
  expect(() => readBrandLogo(dir)).toThrow('outside brand kit');
});

test('reject invalid user inputs before creating a kit', () => {
  const root = tempRoot(), bad = join(root, 'bad.png');
  writeFileSync(bad, 'not a png');
  for (const options of [{ site: 'http://localhost/' }, { site: 'https://u:p@example.com/' }, { primary: 'url(x)' }, { logo: bad }, { brandName: '<script>' }]) {
    expect(() => initBrandKit('invalid', options, root)).toThrow();
    expect(existsSync(join(root, 'invalid'))).toBe(false);
  }
  const corrupted = Buffer.from(png); corrupted[corrupted.length - 1] ^= 1;
  writeFileSync(bad, corrupted);
  expect(() => initBrandKit('invalid', { logo: bad }, root)).toThrow('checksum');
  expect(existsSync(join(root, 'invalid'))).toBe(false);
  const indexed = Buffer.from(png);
  indexed[24] = 2; indexed[25] = 3;
  let headerCrc = 0xffffffff;
  for (const byte of indexed.subarray(12, 29)) { headerCrc ^= byte; for (let i = 0; i < 8; i++) headerCrc = headerCrc & 1 ? 0xedb88320 ^ (headerCrc >>> 1) : headerCrc >>> 1; }
  indexed.writeUInt32BE((headerCrc ^ 0xffffffff) >>> 0, 29);
  writeFileSync(bad, indexed);
  expect(() => initBrandKit('invalid', { logo: bad }, root)).toThrow('unsupported PNG format');
  expect(existsSync(join(root, 'invalid'))).toBe(false);
  const corruptData = Buffer.from(png);
  corruptData.fill(0, 41, 54);
  let crc = 0xffffffff;
  for (const byte of corruptData.subarray(37, 54)) { crc ^= byte; for (let i = 0; i < 8; i++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1; }
  corruptData.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 54);
  writeFileSync(bad, corruptData);
  expect(() => initBrandKit('invalid', { logo: bad }, root)).toThrow('compressed PNG');
  expect(existsSync(join(root, 'invalid'))).toBe(false);
});

test('CLI onboarding serves the imported logo from the selected kit', async () => {
  const root = tempRoot(), kits = join(root, 'kits'), logo = join(root, 'logo.png');
  writeFileSync(logo, png);
  const env = { ...process.env, DIALED_KIT: 'sample', DIALED_BRAND_KITS_DIR: kits, DIALED_ROOT: root };
  const cli = Bun.spawnSync(['bun', join(import.meta.dir, '../src/cli.ts'), 'init', 'acme', '--brand', 'Acme', '--site', 'https://acme.example', '--primary', '#123456', '--logo', logo], { env });
  expect(cli.exitCode).toBe(0);
  const code = 'const { serve } = await import(process.env.TEST_SERVER_MODULE); const server = serve(process.env.DIALED_ROOT, 0); console.log(server.url); setInterval(() => {}, 1000);';
  const child = Bun.spawn(['bun', '-e', code], { env: { ...env, DIALED_KIT: 'acme', TEST_SERVER_MODULE: join(import.meta.dir, '../src/serve.ts') }, stdout: 'pipe', stderr: 'pipe' });
  try {
    const first = await Promise.race([child.stdout.getReader().read(), Bun.sleep(5000).then(() => { throw new Error('server start timed out'); })]);
    const url = new TextDecoder().decode(first.value).trim();
    const response = await fetch(`${url}/api/brand-logo`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/svg+xml');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await response.arrayBuffer()).toString('utf8')).toContain(png.toString('base64'));
  } finally { child.kill(); await child.exited; }
}, 10000);
