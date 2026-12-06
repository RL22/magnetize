import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadCapturedMedia } from '../src/media-download';
import type { FetchFn, SiteImage } from '../src/site-crawler';

test('downloadCapturedMedia saves product, lifestyle, decoration (inline SVG), and blocks SSRF URLs', async () => {
  const kitDir = mkdtempSync(join(tmpdir(), 'mag-media-dl-'));
  try {
    const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const fakeJpg = new Uint8Array([255, 216, 255, 224]);
    const inlineSvg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"></svg>').toString('base64')}`;

    const fetchFn: FetchFn = async (input) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.endsWith('.png')) return new Response(fakePng, { status: 200, headers: { 'content-type': 'image/png' } });
      if (u.endsWith('.jpg')) return new Response(fakeJpg, { status: 200, headers: { 'content-type': 'image/jpeg' } });
      return new Response('Not found', { status: 404 });
    };

    const images: SiteImage[] = [
      { url: 'https://acme.example/img/dashboard.png', alt: 'Product UI', format: 'png', role: 'product' },
      { url: 'https://acme.example/img/team.jpg', alt: 'Team photo', format: 'jpg', role: 'lifestyle' },
      { url: inlineSvg, alt: 'Wave graphic', format: 'svg', role: 'decoration' },
      { url: 'http://127.0.0.1:8080/secret.png', alt: 'Blocked SSRF', format: 'png', role: 'product' },
    ];

    const res = await downloadCapturedMedia(kitDir, images, fetchFn);
    expect(res.saved).toHaveLength(3);
    expect(res.skipped).toBe(1);
    expect(existsSync(join(kitDir, 'assets/defaults/product-1.png'))).toBe(true);
    expect(existsSync(join(kitDir, 'assets/defaults/lifestyle-1.jpg'))).toBe(true);
    expect(existsSync(join(kitDir, 'assets/defaults/graphic-1.svg'))).toBe(true);

    const manifest = JSON.parse(readFileSync(join(kitDir, 'assets/captured-media.json'), 'utf8'));
    expect(manifest.images).toHaveLength(3);
  } finally {
    rmSync(kitDir, { recursive: true, force: true });
  }
});
