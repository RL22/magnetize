import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fontCss } from '../src/families/shared';
import { SYSTEM_FONT_FALLBACK } from '../src/fonts';
import { evaluateKitCompleteness } from '../src/kit-completeness';
import { initBrandKit } from '../src/onboarding';
import type { Kit } from '../src/kit';

test('fontCss points at an https URL and skips a missing local file', () => {
  const kit = {
    dir: '/tmp/magnetize-no-font-kit',
    config: {
      fonts: [
        { family: 'Newsreader', weight: '400', url: 'https://fonts.example/newsreader.woff2' },
        { family: 'Missing', weight: '400', file: 'missing.woff2' },
        { family: 'Named only', weight: '500' },
      ],
    },
  } as Kit;
  const css = fontCss(kit);
  expect(css).toContain('url("https://fonts.example/newsreader.woff2")');
  expect(css).toContain('font-family: "Newsreader"');
  expect(css).not.toContain('missing.woff2');
  expect(css).not.toContain('Named only');
});

test('fontCss embeds a local file only when it is on disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'magnetize-font-file-'));
  try {
    mkdirSync(join(dir, 'fonts'));
    writeFileSync(join(dir, 'fonts', 'present.woff2'), 'font-bytes');
    const kit = {
      dir,
      config: { fonts: [{ family: 'Present', weight: '400', file: 'present.woff2' }] },
    } as Kit;
    const css = fontCss(kit);
    expect(css).toContain('data:font/woff2;base64,');
    expect(css).toContain('font-family: "Present"');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a named family with no URL is not a hard completeness fail and states the system fallback', () => {
  const kitsDir = mkdtempSync(join(tmpdir(), 'magnetize-font-check-'));
  try {
    const kitDir = initBrandKit('fallback', { brandName: 'Fallback', primary: '#2563eb' }, kitsDir);
    const item = evaluateKitCompleteness(kitDir).items.find((entry) => entry.id === 'fonts');
    expect(item?.status).not.toBe('missing');
    expect(item?.reason).toContain(SYSTEM_FONT_FALLBACK);
  } finally {
    rmSync(kitsDir, { recursive: true, force: true });
  }
});