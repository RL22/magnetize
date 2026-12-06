import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { activeKitDir, resolveKitDir } from '../src/kit';
import { syncKitTheme } from '../src/kit-theme';
import { initBrandKit } from '../src/onboarding';

test('activeKitDir resolves MAGNETIZE_BRAND_KIT dynamically and falls back when unset', () => {
  const prev = process.env.MAGNETIZE_BRAND_KIT;
  const customDir = join(tmpdir(), 'magnetize-dynamic-kit');
  try {
    process.env.MAGNETIZE_BRAND_KIT = customDir;
    expect(activeKitDir()).toBe(resolve(customDir));

    delete process.env.MAGNETIZE_BRAND_KIT;
    expect(activeKitDir()).toBe(resolveKitDir());
  } finally {
    if (prev === undefined) delete process.env.MAGNETIZE_BRAND_KIT;
    else process.env.MAGNETIZE_BRAND_KIT = prev;
  }
});

test('syncKitTheme updates brand SVGs and theme.css from kit config and tokens', () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'magnetize-kit-theme-'));
  try {
    const kitDir = initBrandKit(
      'linear-test',
      { brandName: 'Keel', primary: '#5e6ad2' },
      tmpDir,
    );

    syncKitTheme(kitDir);

    const logoSvg = readFileSync(join(kitDir, 'assets', 'logo.svg'), 'utf8');
    const logoOnDarkSvg = readFileSync(join(kitDir, 'assets', 'logo-on-dark.svg'), 'utf8');
    const themeCss = readFileSync(join(kitDir, 'theme.css'), 'utf8');

    expect(logoSvg).toContain('Keel');
    expect(logoSvg.toLowerCase()).not.toContain('dialed');

    expect(logoOnDarkSvg).toContain('Keel');
    expect(logoOnDarkSvg.toLowerCase()).not.toContain('dialed');

    expect(themeCss.toLowerCase()).toContain('#5e6ad2');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
