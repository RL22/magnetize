import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kitGuide, readGuide } from '../src/kit-guide';

const tmp = () => mkdtempSync(join(tmpdir(), 'kg-'));
const resp = (body: string | Uint8Array, type: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : new Uint8Array(body), { status, headers: { 'content-type': type, ...extra } });
const fx = (f: any) => f as typeof fetch;

describe('readGuide files', () => {
  test('md and txt', async () => {
    const d = tmp();
    writeFileSync(join(d, 'a.md'), '# Voice\nwarm');
    writeFileSync(join(d, 'a.txt'), 'plain');
    expect(await readGuide(join(d, 'a.md'))).toEqual({ text: '# Voice\nwarm', kind: 'md' });
    expect((await readGuide(join(d, 'a.txt'))).kind).toBe('txt');
  });
  test('html strips script, style, tags', async () => {
    const d = tmp();
    writeFileSync(join(d, 'a.html'), '<style>p{}</style><script>alert(1)</script><h1>Hi &amp; bye</h1><p>one   two</p>');
    const r = await readGuide(join(d, 'a.html'));
    expect(r.kind).toBe('html');
    expect(r.text).toBe('Hi & bye\none two');
  });
  test('pdf', async () => {
    const r = await readGuide(join(import.meta.dir, 'fixtures/guide.pdf'));
    expect(r.kind).toBe('pdf');
    expect(r.text).toContain('Brand voice is warm and direct');
  });
  test('oversized file rejected', async () => {
    const f = join(tmp(), 'big.txt');
    writeFileSync(f, Buffer.alloc(25 * 1024 * 1024 + 1, 97));
    await expect(readGuide(f)).rejects.toThrow('25 MB');
  });
  test('bad extension', async () => {
    const d = tmp();
    writeFileSync(join(d, 'a.docx'), 'x');
    await expect(readGuide(join(d, 'a.docx'))).rejects.toThrow('unsupported');
  });
  test('text over 200000 chars is truncated and says so', async () => {
    const d = tmp();
    writeFileSync(join(d, 'a.txt'), 'x'.repeat(250_000));
    const r = await readGuide(join(d, 'a.txt'));
    expect(r.text.length).toBeLessThan(200_100);
    expect(r.text).toContain('[truncated');
  });
});

describe('readGuide urls', () => {
  const no = fx(async () => { throw new Error('should not fetch'); });
  for (const u of [
    'http://example.com/a', 'https://user:pw@example.com/a', 'https://example.com/a#x', 'https://localhost/a',
    'https://127.0.0.1/a', 'https://10.1.2.3/a', 'https://192.168.1.1/a', 'https://169.254.169.254/a', 'https://[::1]/a',
  ]) test(`rejects ${u}`, async () => { await expect(readGuide(u, no)).rejects.toThrow(); });

  test('html url', async () => {
    const r = await readGuide('https://example.com/g', fx(async () => resp('<p>Hello</p>', 'text/html; charset=utf-8')));
    expect(r).toEqual({ text: 'Hello', kind: 'url' });
  });
  test('pdf url goes through unpdf', async () => {
    const bytes = new Uint8Array(readFileSync(join(import.meta.dir, 'fixtures/guide.pdf')));
    const r = await readGuide('https://example.com/g.pdf', fx(async () => resp(bytes, 'application/pdf')));
    expect(r.text).toContain('warm and direct');
  });
  test('rejects content type, body size, redirects', async () => {
    await expect(readGuide('https://example.com/', fx(async () => resp('{}', 'application/json')))).rejects.toThrow('content type');
    await expect(readGuide('https://example.com/', fx(async () => resp('x'.repeat(2 * 1024 * 1024 + 1), 'text/plain')))).rejects.toThrow('2 MB');
    await expect(readGuide('https://example.com/', fx(async () => resp('', 'text/html', 302, { location: 'http://example.com/' })))).rejects.toThrow('https');
    await expect(readGuide('https://example.com/', fx(async () => resp('', 'text/html', 302, { location: 'https://example.com/n' })))).rejects.toThrow('redirected');
    await expect(readGuide('https://example.com/', fx(async () => resp('', 'text/html', 302, { location: 'https://127.0.0.1/' })))).rejects.toThrow('private');
  });
  test('follows a redirect to https', async () => {
    let n = 0;
    const f = fx(async () => (n++ ? resp('ok', 'text/plain') : resp('', 'text/html', 301, { location: '/b' })));
    expect((await readGuide('https://example.com/a', f)).text).toBe('ok');
  });
});

describe('kitGuide', () => {
  test('writes guide.md atomically, never overwrites', async () => {
    const kit = tmp();
    const src = join(tmp(), 'g.md');
    writeFileSync(src, 'hello');
    const a = await kitGuide(kit, src);
    expect(a.file).toBe(join(kit, 'sources/guide.md'));
    expect(a.chars).toBe(5);
    const body = readFileSync(a.file, 'utf8');
    expect(body).toMatch(/^<!-- source: g\.md \| date: \d{4}-\d\d-\d\d \| kind: md -->/);
    expect(body).toContain('hello');
    const b = await kitGuide(kit, src);
    expect(b.file).toBe(join(kit, 'sources/guide.2.md'));
    expect(existsSync(a.file)).toBe(true);
  });
});
