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
    expect(existsSync(join(kitDir, 'assets/defaults/product-dashboard.png'))).toBe(true);
    expect(existsSync(join(kitDir, 'assets/defaults/lifestyle-team.jpg'))).toBe(true);
    expect(existsSync(join(kitDir, 'assets/defaults/graphic-wave.svg'))).toBe(true);

    const manifest = JSON.parse(readFileSync(join(kitDir, 'assets/captured-media.json'), 'utf8'));
    expect(manifest.images).toHaveLength(3);
  } finally {
    rmSync(kitDir, { recursive: true, force: true });
  }
});

test('downloadCapturedMedia strips Webflow hashes, uses alt context, and deduplicates collisions and identical bytes', async () => {
  const kitDir = mkdtempSync(join(tmpdir(), 'mag-media-ctx-'));
  try {
    let n = 0;
    const fetchFn: FetchFn = async (input) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      // Return identical bytes for duplicate-bytes URL to test SHA-256 content dedupe
      if (u.includes('dup-bytes')) {
        return new Response(new Uint8Array([137, 80, 78, 71, 99, 99, 99, 99]), { status: 200, headers: { 'content-type': 'image/png' } });
      }
      n++;
      return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, n]), { status: 200, headers: { 'content-type': 'image/png' } });
    };

    const images: SiteImage[] = [
      { url: 'https://cdn.example.com/64a1b2c3d4e5f60718293a4b_employer-portal-2x.png', alt: 'Product UI', format: 'png', role: 'product' },
      { url: 'https://cdn.example.com/logo1.png', alt: 'Charter Communications logo', format: 'png', role: 'client.logo' },
      { url: 'https://cdn.example.com/logo2.png', alt: 'Charter Communications logo', format: 'png', role: 'client.logo' },
      { url: 'https://cdn.example.com/89abcdef0123456789.png', alt: 'Image', format: 'png', role: 'decoration' },
      { url: 'https://cdn.example.com/dup-bytes-a.png', alt: 'OG Hero A', format: 'png', role: 'og:image' },
      { url: 'https://cdn.example.com/dup-bytes-b.png', alt: 'OG Hero B', format: 'png', role: 'og:image' },
    ];

    const res = await downloadCapturedMedia(kitDir, images, fetchFn);
    expect(res.saved.map((s) => s.file)).toEqual([
      'assets/defaults/product-employer-portal.png',
      'assets/defaults/client-logo-charter-communications.png',
      'assets/defaults/client-logo-charter-communications-2.png',
      'assets/defaults/graphic-1.png',
      'assets/defaults/og-image-hero.png',
    ]);
    expect(res.skipped).toBe(1);
  } finally {
    rmSync(kitDir, { recursive: true, force: true });
  }
});
