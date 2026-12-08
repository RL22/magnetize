import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MediaRole } from '../src/kit';
import { buildMediaManifest } from '../src/media-manifest';
import {
  CURATION_PROMPT_MAX_BYTES,
  applyCuration,
  buildCurationPrompt,
  curateMedia,
  normalizeCurationRole,
  parseCurationJson,
  planCuration,
  sanitizeCurationSlug,
  type CurationDecision,
  type CurationExecFn,
  type CurationProgress,
} from '../src/media-curate';

const enc = new TextEncoder();

function pngChunk(type: string, data: Uint8Array = new Uint8Array(0)): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  new DataView(out.buffer).setUint32(0, data.length, false);
  out.set(enc.encode(type), 4);
  out.set(data, 8);
  return out;
}

function png(width = 1200, height = 630): Uint8Array {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width, false);
  view.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', new Uint8Array([0x78, 0x9c, 0x00])),
    pngChunk('IEND'),
  ];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function makeKit(names: string[]): string {
  const kitDir = mkdtempSync(join(tmpdir(), 'magnetize-curate-'));
  const defaults = join(kitDir, 'assets', 'defaults');
  mkdirSync(defaults, { recursive: true });
  for (const name of names) writeFileSync(join(defaults, name), png());
  return kitDir;
}

const listDefaults = (kitDir: string): string[] =>
  readdirSync(join(kitDir, 'assets', 'defaults')).filter((n) => !n.startsWith('.')).sort();

const decision = (file: string, over: Partial<CurationDecision> = {}): CurationDecision => ({
  file,
  role: 'product',
  slug: 'shot',
  keep: true,
  ...over,
});

describe('slug and role normalization', () => {
  test('slugs lose role prefixes, paths, extensions, and stray punctuation', () => {
    expect(sanitizeCurationSlug('product-clinician-handoff-dashboard')).toBe('clinician-handoff-dashboard');
    expect(sanitizeCurationSlug('assets/defaults/OG-Image Northstar  OS.png')).toBe('og-image-northstar-os');
    expect(sanitizeCurationSlug('  Ambient Scribe!  ')).toBe('ambient-scribe');
    expect(sanitizeCurationSlug('12345')).toBe('');
    expect(sanitizeCurationSlug(undefined)).toBe('');
    expect(sanitizeCurationSlug('a'.repeat(60)).length).toBeLessThanOrEqual(32);
  });

  test('role aliases map onto the six live buckets', () => {
    expect(normalizeCurationRole('product')).toBe('product');
    expect(normalizeCurationRole('client_logo')).toBe('client.logo');
    expect(normalizeCurationRole('avatar')).toBe('employee.avatar');
    expect(normalizeCurationRole('og')).toBe('og:image');
    expect(normalizeCurationRole('graphic')).toBe('decoration');
    expect(normalizeCurationRole('mystery')).toBeNull();
    expect(normalizeCurationRole(7)).toBeNull();
  });
});

describe('buildCurationPrompt', () => {
  const assets = buildMediaManifest(makeKit(['product-a.png', 'graphic-b.png'])).assets;

  test('lists exact file names with metadata and the JSON contract', () => {
    const prompt = buildCurationPrompt('Northstar', assets);
    expect(prompt).toContain('file=product-a.png');
    expect(prompt).toContain('file=graphic-b.png');
    expect(prompt).toContain('animated=none');
    expect(prompt).toContain('"decisions"');
    expect(prompt).toContain('untrusted data');
    expect(prompt).toContain('Northstar');
  });

  test('stays inside the byte budget even for a large library', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      ...assets[0]!,
      key: `product-${i}`,
      file: `assets/defaults/product-${i}-a-long-descriptive-name.png`,
    }));
    const prompt = buildCurationPrompt('Northstar', many);
    expect(Buffer.byteLength(prompt, 'utf8')).toBeLessThanOrEqual(CURATION_PROMPT_MAX_BYTES);
  });
});

describe('parseCurationJson', () => {
  const allowed = new Map([
    ['product-a.png', 'product-a.png'],
    ['graphic-b.png', 'graphic-b.png'],
  ]);

  test('accepts fenced decisions and normalizes fields', () => {
    const raw = '```json\n{"decisions":[{"file":"assets/defaults/product-a.png","role":"product","slug":"product-clinician-dashboard","keep":true,"reason":"app screen"}]}\n```';
    const out = parseCurationJson(raw, allowed);
    expect(out).toEqual([
      { file: 'product-a.png', role: 'product', slug: 'clinician-dashboard', keep: true, reason: 'app screen' },
    ]);
  });

  test('accepts a bare array and an items envelope', () => {
    expect(parseCurationJson('[{"file":"graphic-b.png","role":"decoration","slug":"waveform","keep":false}]', allowed)).toEqual([
      { file: 'graphic-b.png', role: 'decoration', slug: 'waveform', keep: false },
    ]);
    expect(parseCurationJson('{"items":[{"file":"graphic-b.png","role":"decoration","slug":"waveform"}]}', allowed)).toEqual([
      { file: 'graphic-b.png', role: 'decoration', slug: 'waveform', keep: true },
    ]);
  });

  test('drops unknown files, unknown roles, and duplicates', () => {
    const raw = JSON.stringify({
      decisions: [
        { file: 'nope.png', role: 'product', slug: 'x' },
        { file: 'product-a.png', role: 'mystery', slug: 'x' },
        { file: 'product-a.png', role: 'product', slug: 'first' },
        { file: 'product-a.png', role: 'product', slug: 'second' },
      ],
    });
    expect(parseCurationJson(raw, allowed).map((d) => d.slug)).toEqual(['first']);
  });

  test('returns nothing for prose or broken JSON', () => {
    expect(parseCurationJson('I could not read those images.', allowed)).toEqual([]);
    expect(parseCurationJson('{"decisions":[', allowed)).toEqual([]);
  });
});

describe('planCuration', () => {
  test('deletes rejected files and renames survivors with the role prefix', () => {
    const plan = planCuration(
      [
        decision('product-mobile-devices.png', { slug: 'mobile-ambient-ui' }),
        decision('client-logo-home-health.png', { role: 'lifestyle', slug: 'in-home-blood-pressure' }),
        decision('thumbnail-1.png', { keep: false }),
      ],
      ['product-mobile-devices.png', 'client-logo-home-health.png', 'thumbnail-1.png'],
    );
    expect(plan.deletes).toEqual(['thumbnail-1.png']);
    expect(plan.renames).toEqual([
      { from: 'product-mobile-devices.png', to: 'product-mobile-ambient-ui.png' },
      { from: 'client-logo-home-health.png', to: 'lifestyle-in-home-blood-pressure.png' },
    ]);
  });

  test('never clobbers a surviving file and skips no-op renames', () => {
    const plan = planCuration(
      [
        decision('product-a.png', { slug: 'b' }),
        decision('lifestyle-b.png', { role: 'lifestyle', slug: 'b' }),
        decision('product-c.png', { slug: 'c' }),
      ],
      ['product-a.png', 'lifestyle-b.png', 'product-c.png'],
    );
    // product-a wants "product-b.png"? No: role product + slug b collides with nothing, but the
    // lifestyle file keeps lifestyle-b.png, so both survive unchanged except product-a.
    expect(plan.renames).toEqual([{ from: 'product-a.png', to: 'product-b.png' }]);
  });

  test('an empty slug keeps the descriptive part of the current name', () => {
    const plan = planCuration([decision('graphic-ecg-trace-printing-grid.webp', { role: 'decoration', slug: '' })], [
      'graphic-ecg-trace-printing-grid.webp',
    ]);
    expect(plan.renames).toEqual([]);
  });
});

describe('applyCuration', () => {
  test('applies deletes and renames, then refreshes manifest and captured-media', () => {
    const kitDir = makeKit(['product-mobile-devices.png', 'graphic-ecg.webp', 'thumbnail-1.png']);
    writeFileSync(
      join(kitDir, 'assets', 'captured-media.json'),
      JSON.stringify({
        images: [
          { role: 'product', file: 'assets/defaults/product-mobile-devices.png', url: 'https://x/1', alt: 'app' },
          { role: 'thumbnail', file: 'assets/defaults/thumbnail-1.png', url: 'https://x/2', alt: 'thumb' },
        ],
      }),
    );

    const plan = applyCuration(kitDir, [
      decision('product-mobile-devices.png', { slug: 'mobile-ambient-ui' }),
      decision('graphic-ecg.webp', { role: 'decoration', slug: 'ecg-trace' }),
      decision('thumbnail-1.png', { keep: false }),
    ]);

    expect(plan.deletes).toEqual(['thumbnail-1.png']);
    expect(listDefaults(kitDir)).toEqual(['graphic-ecg-trace.webp', 'product-mobile-ambient-ui.png']);

    const manifest = buildMediaManifest(kitDir);
    expect(manifest.assets.map((a) => a.role).sort()).toEqual(['decoration', 'product']);

    const captured = JSON.parse(readFileSync(join(kitDir, 'assets', 'captured-media.json'), 'utf8')) as {
      images: Array<{ file: string; role: string }>;
    };
    expect(captured.images.map((i) => i.file)).toEqual(['assets/defaults/product-mobile-ambient-ui.png']);

    expect(existsSync(join(kitDir, 'assets', 'curation.json'))).toBe(true);
  });

  test('dryRun reports the plan without touching disk', () => {
    const kitDir = makeKit(['thumbnail-1.png']);
    const plan = applyCuration(kitDir, [decision('thumbnail-1.png', { keep: false })], { dryRun: true });
    expect(plan.deletes).toEqual(['thumbnail-1.png']);
    expect(listDefaults(kitDir)).toEqual(['thumbnail-1.png']);
  });
});

describe('curateMedia', () => {
  const respondingExec = (calls: string[][], role: MediaRole = 'product'): CurationExecFn =>
    async (cmd, stdin) => {
      calls.push(cmd);
      const files = [...stdin.matchAll(/^- file=(\S+)/gm)].map((m) => m[1]!);
      const decisions = files.map((file, i) => ({
        file: `assets/defaults/${file}`,
        role,
        slug: `shot-${file.replace(/[^0-9]/g, '')}`,
        keep: true,
      }));
      return { exit: 0, stdout: JSON.stringify({ decisions }) };
    };

  test('batches the library, renames by decision, and reports counts', async () => {
    const names = Array.from({ length: 10 }, (_, i) => `product-${i}.png`);
    const kitDir = makeKit(names);
    const calls: string[][] = [];
    const progress: CurationProgress[] = [];

    const report = await curateMedia(kitDir, {
      brandName: 'Northstar',
      execFn: respondingExec(calls),
      timeoutMs: 5_000,
      onProgress: (p) => progress.push(p),
    });

    expect(report.ok).toBe(true);
    expect(report.total).toBe(10);
    expect(report.batches).toBe(2);
    expect(report.reviewed).toBe(10);
    expect(progress).toEqual([
      { batch: 0, batches: 2, reviewed: 0, total: 10 },
      { batch: 1, batches: 2, reviewed: 8, total: 10 },
      { batch: 2, batches: 2, reviewed: 10, total: 10 },
    ]);
    expect(report.kept).toBe(10);
    expect(report.deleted).toEqual([]);
    expect(report.renamed.length).toBe(10);
    expect(listDefaults(kitDir).every((n) => /^product-shot-\d\.png$/.test(n))).toBe(true);

    expect(calls[0]).toContain('--task');
    expect(calls[0]).toContain('media');
    expect(calls[0]).toContain('--dir');
    expect(calls[0]).toContain(kitDir);
    expect(calls[0]).toContain('--no-auto-escalate');
  });

  test('fails closed when the curator exits non-zero, leaving files in place', async () => {
    const kitDir = makeKit(['product-a.png']);
    const report = await curateMedia(kitDir, { execFn: async () => ({ exit: 1, stdout: '' }) });
    expect(report.ok).toBe(false);
    expect(report.error).toContain('exited with code 1');
    expect(listDefaults(kitDir)).toEqual(['product-a.png']);
  });

  test('fails when the curator returns no usable decisions', async () => {
    const kitDir = makeKit(['product-a.png']);
    const report = await curateMedia(kitDir, { execFn: async () => ({ exit: 0, stdout: 'sorry, no idea' }) });
    expect(report.ok).toBe(false);
    expect(report.error).toContain('no usable decisions');
    expect(listDefaults(kitDir)).toEqual(['product-a.png']);
  });

  test('defers work past the wall-clock budget', async () => {
    const names = Array.from({ length: 10 }, (_, i) => `lifestyle-${i}.png`);
    const kitDir = makeKit(names);
    const calls: string[][] = [];
    const slowExec: CurationExecFn = async (cmd, stdin) => {
      await Bun.sleep(25);
      return respondingExec(calls, 'lifestyle')(cmd, stdin, 5_000);
    };
    const report = await curateMedia(kitDir, { execFn: slowExec, budgetMs: 10 });
    expect(report.ok).toBe(true);
    expect(report.batches).toBe(1);
    expect(report.deferred.length).toBe(2);
    expect(calls.length).toBe(1);
  });

  test('is a no-op when the kit has no media', async () => {
    const kitDir = mkdtempSync(join(tmpdir(), 'magnetize-curate-empty-'));
    try {
      const report = await curateMedia(kitDir, { execFn: async () => ({ exit: 0, stdout: '{}' }) });
      expect(report.ok).toBe(true);
      expect(report.reviewed).toBe(0);
    } finally {
      rmSync(kitDir, { recursive: true, force: true });
    }
  });

  test('runs the whole library with no cap and defers nothing', async () => {
    const names = Array.from({ length: 26 }, (_, i) => `product-${i}.png`);
    const kitDir = makeKit(names);
    const calls: string[][] = [];
    const progress: CurationProgress[] = [];
    const report = await curateMedia(kitDir, {
      execFn: respondingExec(calls),
      onProgress: (p) => progress.push(p),
    });

    expect(report.ok).toBe(true);
    expect(report.total).toBe(26);
    expect(report.batches).toBe(4);
    expect(report.reviewed).toBe(26);
    expect(report.deferred).toEqual([]);
    expect(report.undecided).toEqual([]);
    expect(calls.length).toBe(4);
    expect(progress.map((p) => [p.batch, p.batches, p.reviewed])).toEqual([
      [0, 4, 0],
      [1, 4, 8],
      [2, 4, 16],
      [3, 4, 24],
      [4, 4, 26],
    ]);
    expect(listDefaults(kitDir).length).toBe(26);
  });

  test('maxAssets caps the run and reports the untouched tail as deferred', async () => {
    const names = Array.from({ length: 26 }, (_, i) => `product-${i}.png`);
    const kitDir = makeKit(names);
    const calls: string[][] = [];
    const report = await curateMedia(kitDir, { execFn: respondingExec(calls), maxAssets: 10 });

    expect(report.ok).toBe(true);
    expect(report.total).toBe(26);
    expect(report.batches).toBe(2);
    expect(report.reviewed).toBe(10);
    expect(report.deferred.length).toBe(16);
    expect(calls.length).toBe(2);
  });
});