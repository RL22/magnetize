import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyLocalImageRole, crawlBrandDirectory } from '../src/fs-crawler';
import type { SiteCrawlResult } from '../src/site-crawler';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'magnetize-fs-crawler-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeRel(root: string, relPath: string, content: string | Uint8Array = 'stub'): void {
  const full = join(root, relPath);
  const parent = join(full, '..');
  mkdirSync(parent, { recursive: true });
  writeFileSync(full, content);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('classifyLocalImageRole', () => {
  test('classifies all 8 SiteImageRole categories from folders and filenames', () => {
    expect(classifyLocalImageRole('logos/acme-wordmark.svg')).toBe('brand-asset');
    expect(classifyLocalImageRole('brand-logo-dark.png')).toBe('brand-asset');
    expect(classifyLocalImageRole('icons/shield-check.svg')).toBe('icon');
    expect(classifyLocalImageRole('ui/sparkle-icon.png')).toBe('icon');
    expect(classifyLocalImageRole('screenshots/dashboard-overview.png')).toBe('product');
    expect(classifyLocalImageRole('assets/mobile-app-mockup.webp')).toBe('product');
    expect(classifyLocalImageRole('client-logos/mayo-clinic.svg')).toBe('client.logo');
    expect(classifyLocalImageRole('assets/partner-logo-stripe.png')).toBe('client.logo');
    expect(classifyLocalImageRole('avatars/dr-jane-smith.jpg')).toBe('client.avatar');
    expect(classifyLocalImageRole('team/ceo-headshot.png')).toBe('client.avatar');
    expect(classifyLocalImageRole('blog/2026-ai-guide.png')).toBe('blog-tile');
    expect(classifyLocalImageRole('editorial/og-image-launch.jpg')).toBe('blog-tile');
    expect(classifyLocalImageRole('backgrounds/hero-mesh-gradient.png')).toBe('decoration');
    expect(classifyLocalImageRole('assets/subtle-wave-pattern.svg')).toBe('decoration');
    expect(classifyLocalImageRole('photos/office-collaboration.jpg')).toBe('lifestyle');
    expect(classifyLocalImageRole('hero/happy-team.webp')).toBe('lifestyle');
  });
});

describe('crawlBrandDirectory', () => {
  test('throws on nonexistent or non-directory rootDir', async () => {
    const root = makeTempDir();
    const filePath = join(root, 'not-a-dir.txt');
    writeFileSync(filePath, 'hello');

    await expect(crawlBrandDirectory(join(root, 'does-not-exist'))).rejects.toThrow(
      /does not exist/i,
    );
    await expect(crawlBrandDirectory(filePath)).rejects.toThrow(/not a directory/i);
  });

  test('rejects symlinks escaping rootDir and handles broken symlinks and symlink loops', async () => {
    const outsideDir = makeTempDir('magnetize-outside-');
    writeRel(outsideDir, 'secret-tokens.css', ':root { --color-primary: #ff1234; }');
    writeRel(outsideDir, 'nested/secret.md', '# Secret Brand\nBuilt for Secret Teams.');

    const root = makeTempDir('magnetize-inside-');
    writeRel(root, 'logos/acme-logo.svg', '<svg viewBox="0 0 10 10"></svg>');
    writeRel(root, 'styles/brand.css', ':root { --color-primary: #0f4c81; }');

    // Escape symlinks (file and directory)
    symlinkSync(join(outsideDir, 'secret-tokens.css'), join(root, 'escape-file.css'));
    symlinkSync(outsideDir, join(root, 'escape-dir'));
    // Broken symlink
    symlinkSync(join(root, 'missing-target.png'), join(root, 'broken-link.png'));
    // Internal symlink cycle back to root
    symlinkSync(root, join(root, 'self-loop'));

    const result = await crawlBrandDirectory(root);

    expect(result.skipped.symlinkEscapes).toBe(2);
    expect(result.skipped.brokenSymlinks).toBe(1);
    expect(result.tokens.primary).toBe('#0f4c81');
    expect(result.tokens.palette).not.toContain('#ff1234');
    expect(result.guideFiles).toHaveLength(0);
    expect(result.localAssets).toHaveLength(1);
  });

  test('skips node_modules, .git, .DS_Store, hidden directories, oversized files, and honors maxDepth', async () => {
    const root = makeTempDir();
    writeRel(root, 'logos/main-logo.svg', '<svg></svg>');
    writeRel(root, 'node_modules/pkg/logo.svg', '<svg></svg>');
    writeRel(root, '.git/config', '[core]');
    writeRel(root, '.DS_Store', 'binary');
    writeRel(root, '.hidden-folder/secret-logo.png', 'png');
    writeRel(root, '.env', 'SECRET=1');
    writeRel(root, 'oversized-banner.png', 'x'.repeat(2048));
    writeRel(root, 'a/b/c/too-deep.png', 'png');

    const result = await crawlBrandDirectory(root, {
      maxDepth: 2,
      maxFileBytes: 1024,
    });

    expect(result.skipped.hiddenOrIgnored).toBe(5);
    expect(result.skipped.oversizedFiles).toBe(1);
    expect(result.skipped.maxDepthSkipped).toBe(1);
    expect(result.localAssets.map((a) => a.relativePath)).toEqual(['logos/main-logo.svg']);
  });

  test('extracts CSS and JSON design tokens, gradients, and heading/body fonts', async () => {
    const root = makeTempDir();
    writeRel(
      root,
      'styles/tokens.css',
      `
      @font-face {
        font-family: 'Fraunces';
        src: url('./Fraunces-Bold.woff2') format('woff2');
      }
      :root {
        --color-primary: #0f4c81;
        --color-accent: #f59e0b;
        --color-secondary: #10b981;
        --color-bg: #fffdf7;
        --color-dark-bg: #0b192c;
        --color-text: #111827;
        --font-heading: 'Fraunces', Georgia, serif;
        --font-body: 'Plus Jakarta Sans', system-ui, sans-serif;
      }
      .hero {
        background-image: linear-gradient(135deg, #0f4c81 0%, #10b981 100%);
      }
      a { color: #0000ee; }
      `,
    );
    writeRel(
      root,
      'design-tokens.json',
      JSON.stringify({
        brand: { name: 'Northstar Health' },
        color: {
          primary: { $value: '#0f4c81', $type: 'color' },
          accent: { value: '#f59e0b', type: 'color' },
        },
        typography: {
          heading: { $value: 'Fraunces', $type: 'fontFamily' },
          body: { $value: 'Plus Jakarta Sans', $type: 'fontFamily' },
        },
      }),
    );

    const result = await crawlBrandDirectory(root);

    expect(result.brandName).toBe('Northstar Health');
    expect(result.tokenFiles).toHaveLength(2);
    expect(result.tokens.primary).toBe('#0f4c81');
    expect(result.tokens.accent).toBe('#f59e0b');
    expect(result.tokens.secondary).toBe('#10b981');
    expect(result.tokens.background).toBe('#fffdf7');
    expect(result.tokens.darkBackground).toBe('#0b192c');
    expect(result.tokens.text).toBe('#111827');
    expect(result.tokens.headingFont).toBe('Fraunces');
    expect(result.tokens.bodyFont).toBe('Plus Jakarta Sans');
    expect(result.tokens.sansFont).toBe('Plus Jakarta Sans');
    expect(result.tokens.gradients?.length).toBeGreaterThanOrEqual(1);
    expect(result.tokens.gradients?.[0]?.css).toContain('linear-gradient(135deg');
    expect(result.tokens.palette).not.toContain('#0000ee');
  });

  test('detects .woff2, .woff, .ttf, and .otf font files and parses family/weight/style', async () => {
    const root = makeTempDir();
    writeRel(root, 'fonts/PlusJakartaSans-SemiBold.woff2', 'woff2-bytes');
    writeRel(root, 'fonts/Fraunces-BoldItalic.otf', 'otf-bytes');
    writeRel(root, 'fonts/DM_Sans_Regular.ttf', 'ttf-bytes');
    writeRel(root, 'fonts/Satoshi-Medium.woff', 'woff-bytes');

    const result = await crawlBrandDirectory(root);

    expect(result.fontFiles).toHaveLength(4);
    const byPath = new Map(result.fontFiles.map((f) => [f.relativePath, f]));

    expect(byPath.get('fonts/PlusJakartaSans-SemiBold.woff2')).toMatchObject({
      format: 'woff2',
      family: 'Plus Jakarta Sans',
      weight: 600,
      style: 'normal',
    });
    expect(byPath.get('fonts/Fraunces-BoldItalic.otf')).toMatchObject({
      format: 'otf',
      family: 'Fraunces',
      weight: 700,
      style: 'italic',
    });
    expect(byPath.get('fonts/DM_Sans_Regular.ttf')).toMatchObject({
      format: 'ttf',
      family: 'DM Sans',
      weight: 400,
      style: 'normal',
    });
    expect(byPath.get('fonts/Satoshi-Medium.woff')).toMatchObject({
      format: 'woff',
      family: 'Satoshi',
      weight: 500,
      style: 'normal',
    });

    expect(result.tokens.fonts).toContain('Plus Jakarta Sans');
    expect(result.tokens.fonts).toContain('Fraunces');
    expect(result.tokens.fonts).toContain('DM Sans');
    expect(result.tokens.fonts).toContain('Satoshi');
  });

  test('parses local brand guides for copy, testimonials, noun-only ICPs, and detects agency templates', async () => {
    const root = makeTempDir();
    writeRel(
      root,
      'guides/brand-guide.md',
      `# Acme Cloud Brand Guide

Acme Cloud helps clinical operations leaders automate patient intake with zero manual re-entry.

## Colors
- Primary: #1d4ed8
- Accent: #f97316
- Background: #ffffff

## Offerings
- Automated Intake Engine
- Real-Time Eligibility Verification

## Target Audiences
Built for a different era.
Built for health systems and clinical operations leaders who need reliable automation.
Designed for engineering teams scaling healthcare APIs.

## Testimonials
> "Acme Cloud cut our intake turnaround time by 64% in the first month." — Dr. Elena Vance, Chief Medical Officer

## CTAs
- Book a Demo
- Start Free Trial
`,
    );
    writeRel(root, 'templates/social-card.html', '<html><body>Template</body></html>');
    writeRel(root, 'templates/one-pager.pdf', 'not-a-real-pdf-but-template');
    writeRel(root, 'templates/badge.svg', '<svg></svg>');
    writeRel(root, 'design/agency-master.fig', 'figma-binary');

    const result = await crawlBrandDirectory(root);

    // SiteCrawlResult structural compatibility check
    const siteCompat: SiteCrawlResult = result;
    expect(siteCompat.url.startsWith('file://')).toBe(true);
    expect(siteCompat.tokens.primary).toBe('#1d4ed8');
    expect(siteCompat.tokens.accent).toBe('#f97316');

    expect(result.guideFiles.some((g) => g.relativePath === 'guides/brand-guide.md')).toBe(true);
    expect(result.copySamples.some((c) => c.includes('automate patient intake'))).toBe(true);
    expect(result.business.offerings).toContain('Automated Intake Engine');
    expect(result.business.ctas).toContain('Book a Demo');
    expect(result.business.testimonials).toEqual([
      {
        quote: 'Acme Cloud cut our intake turnaround time by 64% in the first month.',
        author: 'Dr. Elena Vance, Chief Medical Officer',
      },
    ]);

    // Noun-only ICPs: accepts people/org nouns, rejects abstract clauses like "a different era"
    const lowerAudiences = result.business.audiences.map((a) => a.toLowerCase());
    expect(lowerAudiences.some((a) => a.includes('different era'))).toBe(false);
    expect(result.business.audiences).toContain('Health Systems');
    expect(result.business.audiences).toContain('Clinical Operations Leaders');
    expect(result.business.audiences).toContain('Engineering Teams');

    // Agency template candidates
    const templatePaths = result.templateCandidates.map((t) => t.relativePath).sort();
    expect(templatePaths).toEqual([
      'design/agency-master.fig',
      'templates/badge.svg',
      'templates/one-pager.pdf',
      'templates/social-card.html',
    ]);
  });

  test('enforces the 50-asset cap with balanced role distribution', async () => {
    const root = makeTempDir();
    // Create 75 visual assets across all roles
    for (let i = 1; i <= 5; i++) writeRel(root, `logos/logo-${i}.svg`, '<svg></svg>');
    for (let i = 1; i <= 15; i++) writeRel(root, `icons/icon-${i}.svg`, '<svg></svg>');
    for (let i = 1; i <= 20; i++) writeRel(root, `screenshots/dashboard-${i}.png`, 'png');
    for (let i = 1; i <= 10; i++) writeRel(root, `client-logos/client-${i}.png`, 'png');
    for (let i = 1; i <= 8; i++) writeRel(root, `avatars/person-${i}.jpg`, 'jpg');
    for (let i = 1; i <= 8; i++) writeRel(root, `photos/scene-${i}.jpg`, 'jpg');
    for (let i = 1; i <= 9; i++) writeRel(root, `backgrounds/pattern-${i}.png`, 'png');

    const result = await crawlBrandDirectory(root);

    expect(result.filesScanned).toBe(75);
    expect(result.images).toHaveLength(50);
    expect(result.localAssets).toHaveLength(50);
    expect(result.mediaQuotas.met).toBe(true);
    expect(result.mediaQuotas.product.count).toBeGreaterThanOrEqual(3);
    expect(result.mediaQuotas.lifestyle.count).toBeGreaterThanOrEqual(3);
    expect(result.mediaQuotas.decoration.count).toBeGreaterThanOrEqual(1);
    expect(result.tokens.logoUrl).not.toBeNull();
  });
});
