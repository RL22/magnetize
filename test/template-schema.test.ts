import { expect, test } from 'bun:test';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  availableMediaRoles,
  defaultImagesByRoles,
  inferMediaRole,
  loadKit,
  SAMPLE_KIT_DIR,
  unlockedLayouts,
} from '../src/kit';
import { checkSpec } from '../src/check';
import { carousel } from '../src/families/carousel';
import { banner } from '../src/families/banner';
import { ogCard } from '../src/families/og-card';
import { postCard } from '../src/families/post-card';
import { text as textFamily } from '../src/families/text';
import { layoutGuide } from '../src/plan';
import type { Material } from '../src/source';

function makeMediaKit() {
  const dir = mkdtempSync(join(tmpdir(), 'mag-tpl-kit-'));
  cpSync(SAMPLE_KIT_DIR, dir, { recursive: true });
  writeFileSync(join(dir, 'assets', 'defaults', 'client-logo-1.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 30"><rect width="100" height="30" fill="#111"/></svg>');
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const DUMMY_MATERIAL: Material = {
  storyId: 'test-01',
  prefix: 'test',
  numbers: [{ id: 'N1', value: '85%', unit: '%', qualifier: '', cohort: '', text: '85% repeat transactions', context: '85% repeat transactions', line: 1, start: 0, end: 3 }],
  quotes: [{ id: 'Q1', text: 'Care became affordable overnight.', speaker: 'Jordan Lee', role: 'VP Benefits', line: 2, start: 0, end: 33 }],
  people: [{ name: 'Jordan Lee', role: 'VP Benefits' }],
  urls: ['https://www.northstar.example'],
};

test('inferMediaRole maps all 6 default image prefixes deterministically', () => {
  expect(inferMediaRole('product-3')).toBe('product');
  expect(inferMediaRole('lifestyle-5')).toBe('lifestyle');
  expect(inferMediaRole('client-logo-1')).toBe('client.logo');
  expect(inferMediaRole('og-image-1')).toBe('og:image');
  expect(inferMediaRole('avatar-1')).toBe('employee.avatar');
  expect(inferMediaRole('employee-avatar-2')).toBe('employee.avatar');
  expect(inferMediaRole('graphic-1')).toBe('decoration');
});

test('unlockedLayouts unlocks media-driven og-card layouts based on collected kit assets', () => {
  const sample = loadKit(SAMPLE_KIT_DIR);
  const sampleUnlocked = unlockedLayouts(sample, 'og-card');
  expect(sampleUnlocked).toContain('page');
  expect(sampleUnlocked).toContain('story');
  // sample kit has no client-logo-* assets, so partner-lockup stays locked
  expect(sampleUnlocked).not.toContain('partner-lockup');

  const tmp = makeMediaKit();
  try {
    const kit = loadKit(tmp.dir);
    const roles = availableMediaRoles(kit);
    expect(roles.has('lifestyle')).toBe(true);
    expect(roles.has('product')).toBe(true);
    expect(roles.has('client.logo')).toBe(true);
    expect(unlockedLayouts(kit, 'og-card')).toEqual([
      'page',
      'story',
      'photo-split',
      'product-split',
      'partner-lockup',
    ]);

    const guide = layoutGuide(kit).join('\n');
    expect(guide).toContain('og-card · partner-lockup');
    expect(guide).toContain('surface? (alabaster|night|cream|white)');
    expect(guide).toContain('default:client-logo-1');
  } finally {
    tmp.cleanup();
  }
});

test('checkSpec validates enum surfaces and role-scoped mediaRoles', () => {
  const tmp = makeMediaKit();
  try {
    const kit = loadKit(tmp.dir);
    const partnerKeys = Object.keys(defaultImagesByRoles(kit, ['client.logo']));
    expect(partnerKeys.length).toBeGreaterThan(0);

    const badSurface = checkSpec(
      {
        jobId: 'j1', storyId: 'test-01', agent: 'claude', family: 'og-card', channel: 'web', layout: 'partner-lockup',
        size: { width: 1200, height: 630 }, line: 1, lines: {},
        slots: {
          eyebrow: 'Partnership',
          headline: 'Northstar and Partner expand access',
          description: 'Zero-interest health payment accounts for members.',
          surface: 'neon-pink',
          partnerLogo: 'default:graphic-1',
          altText: 'Northstar and Partner partnership lockup',
          link: 'https://www.northstar.example',
        },
      },
      DUMMY_MATERIAL,
      kit,
      'Northstar and Partner expand zero-interest health payment accounts.',
    );
    expect(badSurface.some((f) => f.slot === 'surface' && f.sev === 'BLOCK')).toBe(true);
    expect(badSurface.some((f) => f.slot === 'partnerLogo' && f.sev === 'BLOCK')).toBe(true);

    const valid = checkSpec(
      {
        jobId: 'j2', storyId: 'test-01', agent: 'claude', family: 'og-card', channel: 'web', layout: 'partner-lockup',
        size: { width: 1200, height: 630 }, line: 1, lines: {},
        slots: {
          eyebrow: 'Partnership',
          headline: 'Northstar and Partner expand access',
          description: 'Zero-interest health payment accounts for members.',
          surface: 'night',
          partnerLogo: `default:${partnerKeys[0]}`,
          altText: 'Northstar and Partner partnership lockup',
          link: 'https://www.northstar.example',
        },
      },
      DUMMY_MATERIAL,
      kit,
      'Northstar and Partner expand zero-interest health payment accounts.',
    );
    expect(valid.filter((f) => f.sev === 'BLOCK')).toEqual([]);
  } finally {
    tmp.cleanup();
  }
});

test('ogCard renders photo-split, product-split, and partner-lockup with surface themes; postCard renders quote avatar', () => {
  const tmp = makeMediaKit();
  try {
    const kit = loadKit(tmp.dir);
    const baseSpec = {
      jobId: 'j1', storyId: 'test-01', agent: 'claude', family: 'og-card' as const, channel: 'web',
      size: { width: 1200, height: 630 }, line: 1, lines: {}, slots: {},
    };

    const photoHtml = ogCard(
      {
        values: {
          eyebrow: 'Member Story', headline: 'Afford care on your terms', description: 'Interest-free health payment accounts.',
          surface: 'cream', image: 'default:lifestyle-1', altText: 'Member using Northstar', link: 'https://www.northstar.example',
        },
        agency: 'Northstar',
      },
      { ...baseSpec, layout: 'photo-split' },
      kit,
    );
    expect(photoHtml).toContain('surface-cream');
    expect(photoHtml).toContain('variant-photo-split');
    expect(photoHtml).toContain('class="og-photo"');

    const productHtml = ogCard(
      {
        values: {
          eyebrow: 'Platform', headline: 'Real-time benefits visibility', description: 'Track utilization and member activation.',
          productImage: 'default:product-1', altText: 'Northstar dashboard', link: 'https://www.northstar.example',
        },
        agency: 'Northstar',
      },
      { ...baseSpec, layout: 'product-split' },
      kit,
    );
    expect(productHtml).toContain('surface-night');
    expect(productHtml).toContain('class="og-product"');

    const partnerHtml = ogCard(
      {
        values: {
          eyebrow: 'Partner', headline: 'Built for health plans', description: 'Bundle affordability into every plan.',
          partnerLogo: 'default:client-logo-1', altText: 'Partner lockup', link: 'https://www.northstar.example',
        },
        agency: 'Northstar',
      },
      { ...baseSpec, layout: 'partner-lockup' },
      kit,
    );
    expect(partnerHtml).toContain('surface-white');
    expect(partnerHtml).toContain('partner-lockup-box');
    expect(partnerHtml).toContain('×');

    const quoteHtml = postCard(
      {
        values: {
          quote: 'Care became affordable overnight.', attribution: 'Jordan Lee, VP Benefits',
          surface: 'night', avatar: 'default:lifestyle-1',
        },
        agency: 'Northstar',
      },
      {
        jobId: 'j2', storyId: 'test-01', agent: 'claude', family: 'post-card', channel: 'linkedin',
        layout: 'quote', size: { width: 1080, height: 1350 }, line: 1, lines: {}, slots: {},
      },
      kit,
    );
    expect(quoteHtml).toContain('style-night');
    expect(quoteHtml).toContain('class="quote-avatar"');
  } finally {
    tmp.cleanup();
  }
});

test('P1 templates: carousel (3 layouts), banner (3 layouts x 3 channels), and text (4 structured layouts)', () => {
  const tmp = makeMediaKit();
  try {
    const kit = loadKit(tmp.dir);
    expect(unlockedLayouts(kit, 'carousel')).toEqual(['story', 'product-walkthrough', 'customer-spotlight']);
    expect(unlockedLayouts(kit, 'banner')).toEqual(['header', 'co-brand', 'product-strip']);
    expect(unlockedLayouts(kit, 'text')).toEqual(['plain', 'launch-release', 'changelog-digest', 'case-study']);

    const carHtml = carousel(
      {
        values: {
          eyebrow: 'Walkthrough', title: 'Cut charting time in half', problem: 'Clinicians spend hours after shift.',
          change: 'Ambient capture drafts notes live.', stat: '85%', statLabel: 'repeat transactions',
          productImage: 'default:product-1', cta: 'See it live', altText: 'Product walkthrough', link: 'https://www.northstar.example',
        },
        agency: 'Northstar',
      },
      {
        jobId: 'c1', storyId: 'test-01', agent: 'claude', family: 'carousel', channel: 'linkedin',
        layout: 'product-walkthrough', size: { width: 1080, height: 1350 }, line: 1, lines: {}, slots: {},
      },
      kit,
    );
    expect((carHtml.match(/<section class="slide\b/g) ?? []).length).toBe(4);
    expect(carHtml).toContain('data:image/');

    const banHtml = banner(
      {
        values: {
          headline: 'Built for health plans', surface: 'white', partnerLogo: 'default:client-logo-1',
          altText: 'Co-brand banner', link: 'https://www.northstar.example',
        },
        agency: 'Northstar',
      },
      {
        jobId: 'b1', storyId: 'test-01', agent: 'claude', family: 'banner', channel: 'linkedin',
        layout: 'co-brand', size: { width: 1584, height: 396 }, line: 1, lines: {}, slots: {},
      },
      kit,
    );
    expect(banHtml).toContain('width: 1584px');
    expect(banHtml).toContain('class="lockup"');
    expect(banHtml).toContain('×');

    const releaseMd = textFamily(
      {
        values: {
          subject: 'New Release', headline: 'Instant Benefits Visibility', summary: 'Track utilization in real time.',
          bullets: '- Monitor activation\n- Spot trends', availability: 'Available now for all plans', cta: 'Explore solutions',
        },
        agency: 'Northstar',
      },
      {
        jobId: 't1', storyId: 'test-01', agent: 'claude', family: 'text', channel: 'email',
        layout: 'launch-release', size: null, line: 1, lines: {}, slots: {},
      },
      kit,
    );
    expect(releaseMd).toContain('Subject: New Release');
    expect(releaseMd).toContain('Instant Benefits Visibility');
    expect(releaseMd).toContain('Availability: Available now for all plans');
  } finally {
    tmp.cleanup();
  }
});
