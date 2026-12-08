import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  compileBlueprint,
  computeOpticalLogoHeight,
  createMasterCampaignBlueprint,
  resolveSurfacePalette,
  type Blueprint,
} from '../src/blueprint';
import type { Kit } from '../src/kit';
import { contrastRatio } from '../src/kit-completeness';
import {
  buildMediaManifest,
  readJpegDimensions,
  readPngDimensions,
  readSvgDimensions,
  readWebpDimensions,
  selectBestMedia,
  writeMediaManifest,
} from '../src/media-manifest';

function makePngBuffer(width: number, height: number, extraPayloadBytes = 0): Uint8Array {
  const buf = new Uint8Array(24 + extraPayloadBytes);
  // PNG signature
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  // IHDR length = 13
  view.setUint32(8, 13, false);
  // IHDR chunk tag
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  // Width & height (big-endian)
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

function makeJpegBuffer(width: number, height: number, sofMarker: 0xc0 | 0xc2 = 0xc0): Uint8Array {
  // SOI (2) + APP0 (6) + SOF segment (11) + EOI (2)
  const buf = new Uint8Array(21);
  const view = new DataView(buf.buffer);
  // SOI
  buf[0] = 0xff;
  buf[1] = 0xd8;
  // APP0 (length 4)
  buf[2] = 0xff;
  buf[3] = 0xe0;
  view.setUint16(4, 4, false);
  buf[6] = 0x00;
  buf[7] = 0x00;
  // SOF0 / SOF2
  buf[8] = 0xff;
  buf[9] = sofMarker;
  view.setUint16(10, 9, false); // segment length
  buf[12] = 8; // precision
  view.setUint16(13, height, false);
  view.setUint16(15, width, false);
  // EOI
  buf[19] = 0xff;
  buf[20] = 0xd9;
  return buf;
}

function makeWebpVp8xBuffer(width: number, height: number, extraBytes = 0): Uint8Array {
  const buf = new Uint8Array(30 + extraBytes);
  // RIFF....WEBP
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  buf.set([0x57, 0x45, 0x42, 0x50], 8);
  // VP8X
  buf.set([0x56, 0x50, 0x38, 0x58], 12);
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

function makeWebpVp8lBuffer(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  buf.set([0x57, 0x45, 0x42, 0x50], 8);
  buf.set([0x56, 0x50, 0x38, 0x4c], 12);
  buf[20] = 0x2f;
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  new DataView(buf.buffer).setUint32(21, bits, true);
  return buf;
}

function makeTestKit(dir: string): Kit {
  const emptyFamily = { slots: [], layouts: [], channels: [], sizes: {} };
  return {
    dir,
    config: {
      name: 'northstar-test',
      brandName: 'Northstar',
      theme: 'northstar',
      logoAlt: 'Northstar',
      homeUrl: 'https://www.northstar.example',
      footer: 'Northstar',
      figureNote: '',
      fonts: [],
    },
    claims: { allowedUrls: ['https://www.northstar.example'] },
    playbooks: [],
    tokens: {
      colors: {
        primary: '#6b465e',
        secondary: '#f3eef5',
        accent: '#feda80',
        background: '#faf8fb',
        darkBackground: '#a58eb9',
      },
      fonts: {
        sans: 'Inter',
        mono: 'IBM Plex Mono',
      },
    },
    families: {
      'post-card': emptyFamily,
      carousel: emptyFamily,
      'og-card': emptyFamily,
      text: emptyFamily,
      banner: emptyFamily,
    },
    brandSources: [],
    rules: { patterns: [] },
  };
}

describe('binary and SVG dimension readers', () => {
  test('parses PNG IHDR dimensions', () => {
    const png = makePngBuffer(1440, 900);
    expect(readPngDimensions(png)).toEqual({ width: 1440, height: 900 });
    expect(readPngDimensions(new Uint8Array([0, 1, 2, 3]))).toBeNull();
  });

  test('parses JPEG SOF0 and SOF2 dimensions', () => {
    expect(readJpegDimensions(makeJpegBuffer(1200, 630, 0xc0))).toEqual({ width: 1200, height: 630 });
    expect(readJpegDimensions(makeJpegBuffer(1920, 1080, 0xc2))).toEqual({ width: 1920, height: 1080 });
  });

  test('parses WebP VP8X and VP8L dimensions', () => {
    expect(readWebpDimensions(makeWebpVp8xBuffer(1600, 1000))).toEqual({ width: 1600, height: 1000 });
    expect(readWebpDimensions(makeWebpVp8lBuffer(800, 600))).toEqual({ width: 800, height: 600 });
  });

  test('parses SVG viewBox and width/height attributes', () => {
    expect(readSvgDimensions('<svg viewBox="0 0 240 60"></svg>')).toEqual({ width: 240, height: 60 });
    expect(readSvgDimensions('<svg width="320px" height="180px" viewBox="0 0 160 90"></svg>')).toEqual({
      width: 320,
      height: 180,
    });
    expect(readSvgDimensions('<svg width="100%" height="100%" viewBox="0 0 48 48"></svg>')).toEqual({
      width: 48,
      height: 48,
    });
  });
});

describe('media-manifest & selectBestMedia', () => {
  let tempKitDir: string;

  beforeAll(() => {
    tempKitDir = mkdtempSync(join(tmpdir(), 'magnetize-bp-test-'));
    const defaultsDir = join(tempKitDir, 'assets', 'defaults');
    mkdirSync(defaultsDir, { recursive: true });

    // Brand logo
    writeFileSync(
      join(tempKitDir, 'assets', 'logo.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 40"><rect width="180" height="40" fill="#6b465e"/></svg>',
    );

    // Tiny 448 B glyph SVG
    const tinySvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>`.padEnd(
      448,
      ' ',
    );
    writeFileSync(join(defaultsDir, 'product-2.svg'), tinySvg);

    // Medium 1.7 KB icon SVG
    const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="20"/></svg>`.padEnd(
      1700,
      ' ',
    );
    writeFileSync(join(defaultsDir, 'product-1.svg'), iconSvg);

    // Crisp 170 KB PNG screenshot
    writeFileSync(join(defaultsDir, 'product-3.png'), makePngBuffer(1200, 800, 170_000));

    // Stem collision: lifestyle-2.svg vs lifestyle-2.webp
    writeFileSync(
      join(defaultsDir, 'lifestyle-2.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/></svg>',
    );
    writeFileSync(join(defaultsDir, 'lifestyle-2.webp'), makeWebpVp8xBuffer(1400, 933, 95_000));

    // Partner logo
    writeFileSync(
      join(defaultsDir, 'client-logo-acme.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40"/></svg>',
    );
  });

  afterAll(() => {
    rmSync(tempKitDir, { recursive: true, force: true });
  });

  test('buildMediaManifest preserves stem collisions and computes dimensions/quality', () => {
    const manifest = writeMediaManifest(tempKitDir);
    expect(existsSync(join(tempKitDir, 'assets', 'media-manifest.json'))).toBe(true);

    const parsedOnDisk = JSON.parse(
      readFileSync(join(tempKitDir, 'assets', 'media-manifest.json'), 'utf8'),
    );
    expect(parsedOnDisk.assets.length).toBe(6);

    // Both colliding lifestyle-2 files are preserved with unique keys
    const lifestyleEntries = manifest.assets.filter((a) => a.role === 'lifestyle');
    expect(lifestyleEntries.map((a) => a.key).sort()).toEqual(['lifestyle-2.svg', 'lifestyle-2.webp']);

    const png = manifest.assets.find((a) => a.key === 'product-3');
    expect(png).toBeDefined();
    expect(png?.width).toBe(1200);
    expect(png?.height).toBe(800);
    expect(png?.qualityScore).toBeGreaterThan(0.9);

    const tiny = manifest.assets.find((a) => a.key === 'product-2');
    expect(tiny).toBeDefined();
    expect(tiny?.qualityScore).toBeLessThan(0.25);
  });

  test('selectBestMedia rejects tiny icons in favor of high-res raster screenshots', () => {
    const manifest = buildMediaManifest(tempKitDir);

    const bestProduct = selectBestMedia(manifest, {
      roles: ['product'],
      minWidth: 400,
      targetAspect: 1.5,
      preferRaster: true,
    });
    expect(bestProduct?.file).toBe('assets/defaults/product-3.png');

    const bestLifestyle = selectBestMedia(manifest, {
      roles: ['lifestyle'],
      preferRaster: true,
    });
    expect(bestLifestyle?.file).toBe('assets/defaults/lifestyle-2.webp');

    const missingRole = selectBestMedia(manifest, { roles: ['og:image'] });
    expect(missingRole).toBeNull();
  });

  test('resolveSurfacePalette enforces WCAG AA/AAA contrast on mid-tone scraped darkBackground', () => {
    const kit = makeTestKit(tempKitDir);
    const darkPalette = resolveSurfacePalette(kit.tokens.colors, 'dark');
    expect(darkPalette.ink).toBe('#ffffff');
    expect(contrastRatio(darkPalette.ink, darkPalette.bg)).toBeGreaterThanOrEqual(7.0);

    const brandPalette = resolveSurfacePalette(kit.tokens.colors, 'brand');
    expect(contrastRatio(brandPalette.ink, brandPalette.bg)).toBeGreaterThanOrEqual(4.5);
  });

  test('compileBlueprint renders valid self-contained HTML across all 3 master aspect ratios with zero placeholders', () => {
    const kit = makeTestKit(tempKitDir);
    const manifest = buildMediaManifest(tempKitDir);
    const slots = {
      surface: 'brand',
      eyebrow: 'Spring Release',
      headline: 'Zero-interest healthcare payments built for real life',
      subcopy: 'Give members flexible payment plans that remove out-of-pocket friction at care time.',
      metricValue: '94%',
      metricLabel: 'Member satisfaction',
      link: 'https://www.northstar.example/employers',
    };

    const formats: Array<{
      format: 'og-card' | 'banner' | 'post-card';
      width: number;
      height: number;
      bucket: string;
      direction: string;
      expectSubcopy: boolean;
    }> = [
      { format: 'og-card', width: 1200, height: 630, bucket: 'landscape', direction: 'row', expectSubcopy: true },
      { format: 'banner', width: 1584, height: 396, bucket: 'ultra-wide', direction: 'row', expectSubcopy: false },
      { format: 'post-card', width: 1080, height: 1350, bucket: 'portrait', direction: 'column', expectSubcopy: true },
    ];

    for (const item of formats) {
      const bp = createMasterCampaignBlueprint(item.format);
      const html1 = compileBlueprint(bp, { kit, slots, manifest });
      const html2 = compileBlueprint(bp, { kit, slots, manifest });

      // Deterministic compilation
      expect(html1).toBe(html2);

      // Valid HTML5 document with exact target canvas dimensions
      expect(html1.startsWith('<!DOCTYPE html>')).toBe(true);
      expect(html1).toContain(`data-bucket="${item.bucket}"`);
      expect(html1).toContain(`width: ${item.width}px;`);
      expect(html1).toContain(`height: ${item.height}px;`);
      expect(html1).toContain(`data-direction="${item.direction}"`);

      // Zero unresolved {{placeholders}}
      expect(html1).not.toMatch(/\{\{[^}]+\}\}/);

      // Embedded PNG data-URI (selected product-3.png over tiny SVGs)
      expect(html1).toContain('data:image/png;base64,');

      // Headline always present; subcopy/badge hidden on ultra-wide banner
      expect(html1).toContain('Zero-interest healthcare payments built for real life');
      if (item.expectSubcopy) {
        expect(html1).toContain('Spring Release');
        expect(html1).toContain('northstar.example');
      } else {
        expect(html1).not.toContain('Spring Release');
        expect(html1).not.toContain('data-slot="subcopy"');
      }
    }
  });

  test('supports QuoteBlock and co-marketing LogoLockup with optical height normalization', () => {
    const kit = makeTestKit(tempKitDir);
    const manifest = buildMediaManifest(tempKitDir);

    // Wide wordmark vs square emblem normalize cleanly
    expect(computeOpticalLogoHeight(32, 4.5)).toBeLessThan(computeOpticalLogoHeight(32, 1.1));

    const quoteBp: Blueprint = {
      id: 'partner-quote',
      version: '2.0.0',
      target: { width: 1080, height: 1080 },
      root: {
        type: 'Frame',
        surface: 'dark',
        padding: 64,
        children: [
          { type: 'Backdrop', kind: 'mesh', opacity: 0.2 },
          {
            type: 'Stack',
            direction: 'column',
            justify: 'space-between',
            fill: true,
            children: [
              { type: 'LogoLockup', partnerSlot: 'partner', divider: '×', opticalHeightPx: 34 },
              { type: 'QuoteBlock', quoteSlot: 'quote', authorSlot: 'author' },
            ],
          },
        ],
      },
    };

    const html = compileBlueprint(quoteBp, {
      kit,
      manifest,
      slots: {
        partner: 'default:client-logo-acme',
        quote: 'Employees actually use their benefits when cost anxiety disappears.',
        author: 'VP of People, Acme Health',
      },
    });

    expect(html).toContain('data-primitive="QuoteBlock"');
    expect(html).toContain('data-primitive="LogoLockup"');
    expect(html).toContain('VP of People, Acme Health');
    expect(html).not.toMatch(/\{\{[^}]+\}\}/);
  });
});
