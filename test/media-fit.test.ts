// The fit rule replaces a hand-set focal point: it reads the media role and the image's own shape,
// and only crops when the crop keeps what the image says.
import { expect, test } from 'bun:test';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_KIT_DIR, loadKit, sizeFor } from '../src/kit';
import { decideMediaFit } from '../src/media-fit';
import { toHtml } from '../src/assemble';
import type { AssetSpec } from '../src/copy';

const kit = loadKit(DEFAULT_KIT_DIR);

// A copy of the sample kit whose defaults folder holds exactly the files a case needs.
function kitWith(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'magnetize-fit-'));
  cpSync(DEFAULT_KIT_DIR, dir, { recursive: true });
  rmSync(join(dir, 'assets', 'defaults'), { recursive: true, force: true });
  mkdirSync(join(dir, 'assets', 'defaults'), { recursive: true });
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, 'assets', 'defaults', name), body);
  return { kit: { ...kit, dir }, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const svg = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"></svg>`;

test('product media and logos are fitted whole, never cropped', () => {
  expect(decideMediaFit(kit, { image: 'default:product-1' })).toMatchObject({ fit: 'contain', reason: 'role' });
  expect(decideMediaFit(kit, { image: 'default:client-logo-1' })).toMatchObject({ fit: 'contain', reason: 'role' });
});

test('an icon is fitted whole even where a square would crop', () => {
  const { kit: k, cleanup } = kitWith({ 'icon-1.svg': svg(24, 24) });
  try {
    // Square icon in a 1.2 frame: the aspect test alone would say cover and cut its sides.
    expect(decideMediaFit(k, { image: 'default:icon-1', frame: { width: 480, height: 400 } })).toMatchObject({
      fit: 'contain',
      reason: 'role',
    });
  } finally {
    cleanup();
  }
});

test('a photo fills a frame close to its own shape', () => {
  // lifestyle-1 is 1600x1200 (4:3); a 4:3 frame loses almost nothing to a centre crop.
  expect(decideMediaFit(kit, { image: 'default:lifestyle-1', frame: { width: 1600, height: 1200 } })).toMatchObject({
    fit: 'cover',
    reason: 'aspect',
  });
});

test('a photo is fitted whole when the frame would cut it', () => {
  // The same 4:3 photo in a tall narrow box keeps only ~40% of its width under `cover`.
  expect(decideMediaFit(kit, { image: 'default:lifestyle-1', frame: { width: 480, height: 900 } })).toMatchObject({
    fit: 'contain',
    reason: 'aspect',
  });
});

test('a photograph in the og:image role is not letterboxed for its name', () => {
  const { kit: k, cleanup } = kitWith({ 'og-image-1.svg': svg(1600, 900) });
  try {
    expect(decideMediaFit(k, { image: 'default:og-image-1', frame: { width: 1600, height: 900 } })).toMatchObject({
      fit: 'cover',
      reason: 'aspect',
    });
  } finally {
    cleanup();
  }
});

test('an image whose dimensions cannot be read is fitted whole, not cropped blind', () => {
  const { kit: k, cleanup } = kitWith({ 'lifestyle-1.avif': 'not really an avif' });
  try {
    expect(decideMediaFit(k, { image: 'default:lifestyle-1', frame: { width: 1080, height: 1350 } })).toMatchObject({
      fit: 'contain',
      reason: 'aspect',
    });
  } finally {
    cleanup();
  }
});

test('a hand-set fit wins over the rule, and a focal point is passed through', () => {
  expect(decideMediaFit(kit, { values: { mediaFit: 'cover' }, image: 'default:product-1' })).toMatchObject({
    fit: 'cover',
    reason: 'explicit',
  });
  const manual = decideMediaFit(kit, { values: { mediaPosition: '20% 50%' }, image: 'default:lifestyle-1' });
  expect(manual.position).toBe('20% 50%');
  // With nothing set, the anchor is centre — the old fixed "center 30%" is gone.
  expect(decideMediaFit(kit, { image: 'default:lifestyle-1', frame: { width: 1600, height: 1200 } }).position).toBe('center');
});

const specFor = (k: ReturnType<typeof loadKit>, layout: string, channel: string): AssetSpec =>
  ({
    jobId: 'j',
    storyId: 's',
    agent: 'a',
    family: 'post-card',
    channel,
    layout,
    size: sizeFor(k.families['post-card'], layout, channel),
    slots: {},
    lines: {},
    line: 1,
  }) as AssetSpec;

test('announcement measures its own photo box, not the card', () => {
  // A 4:5 photo in a 1080x1080 card: the card is square, so measuring the card would say cover.
  // The announcement box is 936x320, which would cut most of the photo, so it must be contained.
  const { kit: k, cleanup } = kitWith({ 'lifestyle-1.svg': svg(800, 1000) });
  try {
    const html = toHtml({ values: { image: 'default:lifestyle-1' }, agency: '' }, specFor(k, 'announcement', 'instagram'), k);
    expect(html).toContain('object-fit: contain');
  } finally {
    cleanup();
  }
});

test('before-after and product-stat render the decision instead of a literal cover', () => {
  const { kit: k, cleanup } = kitWith({ 'product-1.svg': svg(1400, 900) });
  try {
    const before = toHtml({ values: { image: 'default:product-1' }, agency: '' }, specFor(k, 'before-after', 'linkedin'), k);
    expect(before).toContain('object-fit: contain');
    const stat = toHtml({ values: { image: 'default:product-1' }, agency: '' }, specFor(k, 'product-stat', 'linkedin'), k);
    expect(stat).toContain('object-fit: contain');
  } finally {
    cleanup();
  }
});

test('an image with no file to measure falls back to its role', () => {
  expect(decideMediaFit(kit, { image: 'https://example.com/photo.jpg' })).toMatchObject({ fit: 'contain', reason: 'default' });
});