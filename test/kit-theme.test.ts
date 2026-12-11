import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

test('a comment or query string inside @font-face does not break the family rewrite', () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'magnetize-kit-face-'));
  try {
    const kitDir = initBrandKit('face-test', { brandName: 'Face Test', primary: '#123456' }, tmpDir);
    const tokensPath = join(kitDir, 'tokens.json');
    const tokens = JSON.parse(readFileSync(tokensPath, 'utf8'));
    tokens.fonts = { ...(tokens.fonts ?? {}), sans: 'Inter' };
    writeFileSync(tokensPath, JSON.stringify(tokens, null, 2) + '\n');

    const kitPath = join(kitDir, 'kit.json');
    const kitJson = JSON.parse(readFileSync(kitPath, 'utf8'));
    kitJson.fonts[0] = { ...kitJson.fonts[0], file: 'FaceTest-latin.woff2' };
    writeFileSync(kitPath, JSON.stringify(kitJson, null, 2) + '\n');
    const shipped = kitJson.fonts[0];
    const face = [
      '/* a comment with a brace } before any rule */',
      `@font-face { font-family: "Inter", ui-sans-serif, system-ui; font-style: normal; src: url('fonts/${shipped.file}?v=1'); }`,
      `@font-face { font-family: "Inter", ui-sans-serif, system-ui; /* subset latin } */ src: url("../fonts/${shipped.file}"); }`,
      // An unquoted URL may legally contain a brace, and CSS keywords are case-insensitive.
      '/* @font-face is written below in upper case */',
      `@FONT-FACE { font-family: "Inter", ui-sans-serif; src: url(fonts/${shipped.file}?cache=}); }`,
      // Whitespace between url and its paren is legal CSS.
      `@font-face { font-family: "Inter", ui-sans-serif; src: url\n("../fonts/${shipped.file}?cache=}"); }`,
      'body { font-family: "Inter", ui-sans-serif, system-ui, -apple-system, sans-serif; }',
      '',
    ].join('\n');
    const themePath = join(kitDir, 'theme.css');
    writeFileSync(themePath, face);

    syncKitTheme(kitDir, { writeLogos: false });

    const css = readFileSync(themePath, 'utf8');
    // Every face loads the shipped file, so each names that one family — not a stack.
    expect(css.match(new RegExp(`font-family: "${shipped.family}";`, 'g'))?.length).toBe(4);
    // The body stack names the family the kit embeds, so the card does not fall back.
    expect(css).toContain(`font-family: "${shipped.family}", ui-sans-serif`);
    expect(css).not.toContain('font-family: "Inter", ui-sans-serif, system-ui, -apple-system');
    // Text outside the rules is preserved.
    expect(css).toContain('/* a comment with a brace } before any rule */');
    expect(css).toContain('/* subset latin } */');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('a detected font with no embedded file never becomes the rendered font', () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'magnetize-kit-font-'));
  try {
    const kitDir = initBrandKit('font-test', { brandName: 'Font Test', primary: '#123456' }, tmpDir);
    // Onboarding records the site's detected family; its font file is not captured.
    const tokensPath = join(kitDir, 'tokens.json');
    const tokens = JSON.parse(readFileSync(tokensPath, 'utf8'));
    tokens.fonts = { ...(tokens.fonts ?? {}), sans: 'Haffer Mono' };
    writeFileSync(tokensPath, JSON.stringify(tokens, null, 2) + '\n');

    syncKitTheme(kitDir, { writeLogos: false });

    const shipped = JSON.parse(readFileSync(join(kitDir, 'kit.json'), 'utf8')).fonts[0].family;
    expect(shipped).not.toBe('Haffer Mono');

    const postCss = readFileSync(join(kitDir, 'styles', 'post.css'), 'utf8');
    // Cards must name a family the kit embeds, or the browser falls back to the system sans.
    expect(postCss).toContain(`--font-sans: "${shipped}"`);
    expect(postCss).not.toContain('--font-sans: "Haffer Mono"');
    // The reviewer is told what happened instead of silently getting a different typeface.
    expect(postCss).toContain('Haffer Mono');

    const themeCss = readFileSync(join(kitDir, 'theme.css'), 'utf8');
    // @font-face must declare one family name; a stack is invalid and drops the block.
    for (const block of themeCss.match(/@font-face\s*\{[^}]*\}/g) ?? []) {
      expect(block).toMatch(/font-family:\s*"[^",]+";/);
    }
    expect(themeCss).not.toContain('font-family: "Haffer Mono",');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('syncKitTheme writes crawled font file URLs onto kit.json and does not download them', () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'magnetize-kit-url-'));
  try {
    const kitDir = initBrandKit('url-test', { brandName: 'Url Test', primary: '#123456' }, tmpDir);
    const tokensPath = join(kitDir, 'tokens.json');
    const tokens = JSON.parse(readFileSync(tokensPath, 'utf8'));
    tokens.fonts = {
      ...(tokens.fonts ?? {}),
      sans: 'Newsreader',
      details: [{
        family: 'Newsreader',
        role: 'body',
        weights: ['400', '700'],
        url: 'https://fonts.example/newsreader-400.woff2',
        weight: '400',
        faces: [
          { family: 'Newsreader', weight: '400', url: 'https://fonts.example/newsreader-400.woff2' },
          { family: 'Newsreader', weight: '700', url: 'https://fonts.example/newsreader-700.woff2' },
          { family: 'Newsreader', weight: '400', url: 'http://fonts.example/insecure.woff2' },
        ],
      }],
    };
    writeFileSync(tokensPath, JSON.stringify(tokens, null, 2) + '\n');

    syncKitTheme(kitDir, { writeLogos: false });

    const fonts = JSON.parse(readFileSync(join(kitDir, 'kit.json'), 'utf8')).fonts;
    expect(fonts).toEqual([
      { family: 'Newsreader', weight: '400', url: 'https://fonts.example/newsreader-400.woff2' },
      { family: 'Newsreader', weight: '700', url: 'https://fonts.example/newsreader-700.woff2' },
    ]);
    expect(fonts.some((font: { file?: string }) => font.file)).toBe(false);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});