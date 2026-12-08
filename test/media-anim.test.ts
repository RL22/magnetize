import { describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectAnimation, detectPngAnimation, detectWebpAnimation } from '../src/media-anim';
import { buildMediaManifest } from '../src/media-manifest';

const enc = new TextEncoder();

function pngChunk(type: string, data: Uint8Array = new Uint8Array(0)): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  new DataView(out.buffer).setUint32(0, data.length, false);
  out.set(enc.encode(type), 4);
  out.set(data, 8);
  return out; // CRC left zeroed: the reader never validates it.
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function ihdr(width = 1200, height = 630): Uint8Array {
  const data = new Uint8Array(13);
  const view = new DataView(data.buffer);
  view.setUint32(0, width, false);
  view.setUint32(4, height, false);
  data[8] = 8; // bit depth
  data[9] = 6; // RGBA
  return pngChunk('IHDR', data);
}

function png(animated: boolean): Uint8Array {
  const parts = [PNG_SIG, ihdr()];
  if (animated) parts.push(pngChunk('acTL', new Uint8Array([0, 0, 0, 3, 0, 0, 0, 1])));
  parts.push(pngChunk('IDAT', new Uint8Array([0x78, 0x9c, 0x00])), pngChunk('IEND'));
  return concat(parts);
}

function webp(opts: { animFlag?: boolean; animChunk?: boolean } = {}): Uint8Array {
  const chunks: Uint8Array[] = [];
  if (opts.animFlag !== undefined) {
    const data = new Uint8Array(10);
    data[0] = opts.animFlag ? 0x02 : 0x00;
    chunks.push(webpChunk('VP8X', data));
  }
  if (opts.animChunk) chunks.push(webpChunk('ANIM', new Uint8Array(6)));
  chunks.push(webpChunk('VP8 ', new Uint8Array([0x9d, 0x01, 0x2a, 0x00, 0x00])));
  const body = concat(chunks);
  const out = new Uint8Array(12 + body.length);
  out.set(enc.encode('RIFF'), 0);
  new DataView(out.buffer).setUint32(4, body.length + 4, true);
  out.set(enc.encode('WEBP'), 8);
  out.set(body, 12);
  return out;
}

function webpChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length + (data.length % 2));
  out.set(enc.encode(type), 0);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

describe('animation detection', () => {
  test('APNG requires an acTL chunk before IDAT', () => {
    expect(detectPngAnimation(png(true))).toBe(true);
    expect(detectPngAnimation(png(false))).toBe(false);
  });

  test('webp animation comes from the VP8X flag or an ANIM chunk', () => {
    expect(detectWebpAnimation(webp({ animFlag: true }))).toBe(true);
    expect(detectWebpAnimation(webp({ animFlag: false, animChunk: true }))).toBe(true);
    expect(detectWebpAnimation(webp({ animFlag: false }))).toBe(false);
    expect(detectWebpAnimation(new Uint8Array([0, 1, 2]))).toBe(false);
  });

  test('non-raster formats never report animation', () => {
    expect(detectAnimation(png(true), 'jpeg')).toBeNull();
    expect(detectAnimation(webp({ animFlag: true }), 'svg')).toBeNull();
    expect(detectAnimation(png(true), 'png')).toBe('apng');
    expect(detectAnimation(webp({ animFlag: true }), 'webp')).toBe('webp-anim');
  });

  test('media manifest badges animated assets', () => {
    const kitDir = mkdtempSync(join(tmpdir(), 'magnetize-anim-'));
    try {
      const defaults = join(kitDir, 'assets', 'defaults');
      mkdirSync(defaults, { recursive: true });
      writeFileSync(join(defaults, 'graphic-wave.png'), png(true));
      writeFileSync(join(defaults, 'og-image-static.png'), png(false));

      const manifest = buildMediaManifest(kitDir);
      const wave = manifest.assets.find((a) => a.key === 'graphic-wave');
      const staticCard = manifest.assets.find((a) => a.key === 'og-image-static');
      expect(wave?.animated).toBe('apng');
      expect(staticCard?.animated).toBeNull();
    } finally {
      rmSync(kitDir, { recursive: true, force: true });
    }
  });
});