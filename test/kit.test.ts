import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_KIT_DIR, defaultImages, layoutAllowed, layoutMediaGap, loadKit, sizeFor, slotsFor, unlockedLayouts } from '../src/kit';
import { layoutGuide, parsePlan } from '../src/plan';
import { checkSpec } from '../src/check';
import { newStory } from './helpers';
import type { Family } from '../src/kit';

test('5 families load', () => {
  const kit = loadKit(DEFAULT_KIT_DIR);
  expect(kit.dir).toBe(DEFAULT_KIT_DIR);
  expect(Object.keys(kit.families).sort()).toEqual(['banner', 'carousel', 'og-card', 'post-card', 'text']);
  const post = kit.families['post-card'];
  expect(post.layouts).toEqual(['stat', 'quote', 'photo-headline', 'stat-grid', 'before-after', 'announcement', 'event', 'product-stat']);
  expect(sizeFor(post, 'stat', 'linkedin')).toEqual({ width: 1080, height: 1350 });
  expect(sizeFor(post, 'stat-grid', 'instagram')).toEqual({ width: 1080, height: 1080 });
  expect(sizeFor(post, 'stat-grid', 'x')).toEqual({ width: 1600, height: 900 });
  expect(sizeFor(post, 'photo-headline', 'instagram-story')).toEqual({ width: 1080, height: 1920 });
  expect(layoutAllowed(post, 'stat', 'instagram')).toBe(false);
  expect(sizeFor(kit.families.banner, 'header', 'email')).toEqual({ width: 1200, height: 400 });
  expect(kit.families.carousel.sizes).toEqual({
    story: { width: 1080, height: 1350 },
    'product-walkthrough': { width: 1080, height: 1350 },
    'customer-spotlight': { width: 1080, height: 1350 },
  });
  expect(kit.families['og-card'].sizes).toEqual({
    page: { width: 1200, height: 630 },
    story: { width: 1200, height: 630 },
    'photo-split': { width: 1200, height: 630 },
    'product-split': { width: 1200, height: 630 },
    'partner-lockup': { width: 1200, height: 630 },
  });
  expect(kit.families.text.sizes).toEqual({});
});

test('image families require altText, and link only where a template renders it', () => {
  const kit = loadKit(DEFAULT_KIT_DIR);
  const families = ['post-card', 'carousel', 'og-card', 'banner'] as const;
  // carousel prints the link as its CTA, og-card and one-pager render it as ctaUrl. post-card and
  // banner never show it — there it only feeds the export sidecar, so requiring it made writers
  // produce a URL the card cannot display (and a wrong one blocked the asset).
  const rendersLink = new Set(['carousel', 'og-card']);
  for (const family of families) {
    const { layouts, channels } = kit.families[family];
    for (const layout of layouts) {
      for (const channel of channels) {
        if (!layoutAllowed(kit.families[family], layout, channel)) continue;
        const slots = slotsFor(kit, family, layout, channel);
        const alt = slots.find(({ name }) => name === 'altText');
        if (alt) {
          expect(alt).toMatchObject({ kind: 'free', maxLen: 250 });
          // Demanded only on the layouts whose template/renderer emits it, never at slot level.
          expect(alt.required).toBe(false);
        }
        const link = slots.find(({ name }) => name === 'link');
        expect(link).toMatchObject({ kind: 'url', required: rendersLink.has(family) });
      }
    }
  }
});

test('altText is demanded on image layouts and not on a card without one', () => {
  const kit = loadKit(DEFAULT_KIT_DIR);
  const alt = (layout: string) =>
    slotsFor(kit, 'post-card', layout, 'linkedin').find(({ name }) => name === 'altText');
  const demands = (layout: string) => {
    const slot = alt(layout);
    return Boolean(slot && (slot.required || slot.requiredOn?.includes(layout)));
  };

  expect(demands('photo-headline')).toBe(true);
  expect(demands('announcement')).toBe(true);
  expect(demands('product-stat')).toBe(true);
  // No image to describe.
  expect(demands('stat')).toBe(false);
  // Renders alt="" today, so the writer is not asked for text nobody sees.
  expect(demands('before-after')).toBe(false);
});

test('the plan guide marks a slot required only on the layouts that render it', () => {
  const kit = loadKit(DEFAULT_KIT_DIR);
  const guide = layoutGuide(kit);
  const line = (prefix: string) => guide.find((l) => l.startsWith(prefix))!;

  // photo-headline renders the image, so altText is not optional there …
  expect(line('post-card · photo-headline')).toContain('altText,');
  // … and a stat card has no image, so the writer is not asked for one.
  expect(line('post-card · stat')).toContain('altText?');
});

test('a layout whose media the kit lacks cannot be planned, offered or rendered', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'magnetize-media-'));
  try {
    // A kit with a decoration graphic and no photo: exactly the case the layout gate exists for.
    mkdirSync(join(tmp, 'assets', 'defaults'), { recursive: true });
    writeFileSync(join(tmp, 'assets', 'defaults', 'graphic-1.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const noPhoto = { ...loadKit(DEFAULT_KIT_DIR), dir: tmp };

    expect(unlockedLayouts(noPhoto, 'post-card')).not.toContain('photo-headline');
    expect(layoutMediaGap(noPhoto, 'post-card', 'photo-headline')).toEqual(['lifestyle']);

    const plan = '# Asset plan\n\n- post-card · linkedin · photo-headline · hero · shows the app\n';
    const parsed = parsePlan(plan, 'story-media', 'claude', noPhoto);
    // The line is an error — accept refuses it — but it stays in the items so an asset accepted
    // while the media existed is reported as blocked instead of disappearing from review.
    expect(parsed.errors[0]!.message).toContain('needs a lifestyle image');
    expect(parsed.items.map((i) => i.layout)).toEqual(['photo-headline']);

    // A plan accepted while the media existed, then a kit that lost it: name the missing role
    // instead of rendering a card with no photo.
    const story = newStory();
    const findings = checkSpec(
      {
        jobId: 'story-media-claude-01',
        storyId: 'story-media',
        agent: 'claude',
        family: 'post-card',
        channel: 'linkedin',
        layout: 'photo-headline',
        size: null,
        slots: { image: 'default:graphic-1' },
        lines: {},
        line: 1,
      },
      story.material,
      noPhoto,
    );
    expect(findings.some((f) => f.sev === 'BLOCK' && f.slot === 'layout' && /needs a lifestyle image/.test(f.message))).toBe(true);
    expect(findings.some((f) => f.sev === 'BLOCK' && f.slot === 'image')).toBe(true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('an image slot with roles never falls back to a media class it did not ask for', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'magnetize-roles-'));
  try {
    mkdirSync(join(tmp, 'assets', 'defaults'), { recursive: true });
    writeFileSync(join(tmp, 'assets', 'defaults', 'graphic-1.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const noPhoto = { ...loadKit(DEFAULT_KIT_DIR), dir: tmp };
    const story = newStory();

    const findings = checkSpec(
      {
        jobId: 'story-roles-claude-01',
        storyId: 'story-roles',
        agent: 'claude',
        family: 'post-card',
        channel: 'linkedin',
        layout: 'photo-headline',
        size: null,
        slots: { image: 'default:graphic-1' },
        lines: {},
        line: 1,
      },
      story.material,
      noPhoto,
    );
    const image = findings.find((f) => f.slot === 'image');
    expect(image).toMatchObject({ sev: 'BLOCK' });
    expect(image!.message).toMatch(/matches the allowed media roles|does not match allowed media roles/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('brand sources carry an attribution and an allowed URL', () => {
  const { brandSources, claims } = loadKit(DEFAULT_KIT_DIR);
  expect(brandSources.length).toBeGreaterThan(0);
  for (const source of brandSources) {
    expect(source.attribution).toStartWith('per ');
    expect(claims.allowedUrls).toContain(source.url);
    expect(source.id).toMatch(/^BR-\d{2}$/);
    expect(source.text).toContain(source.value);
  }
});

test('slotsFor filters layout and channel restrictions', () => {
  const kit = loadKit(DEFAULT_KIT_DIR);
  const names = (family: Family, layout: string, channel: string) =>
    slotsFor(kit, family, layout, channel).map(({ name }) => name);
  expect(names('post-card', 'stat', 'linkedin')).toEqual(['headline', 'owner', 'stat', 'surface', 'altText', 'link']);
  expect(names('post-card', 'quote', 'linkedin')).toEqual(['quote', 'surface', 'avatar', 'mediaPosition', 'mediaFit', 'altText', 'link']);
  expect(names('carousel', 'story', 'linkedin')).toEqual([
    'eyebrow', 'title', 'problem', 'change', 'stat', 'statLabel', 'quote', 'cta', 'altText', 'link',
  ]);
  expect(names('og-card', 'page', 'web')).toEqual(['eyebrow', 'headline', 'description', 'surface', 'brandStat', 'altText', 'link']);
  expect(names('og-card', 'story', 'web')).toEqual([
    'eyebrow', 'headline', 'description', 'surface', 'stat', 'statLabel', 'altText', 'link',
  ]);
  expect(names('text', 'plain', 'linkedin')).toEqual(['body']);
  expect(slotsFor(kit, 'text', 'plain', 'email')).toEqual([
    { name: 'body', kind: 'free', required: true, maxLenByChannel: { linkedin: 3000, email: 2000 }, layouts: ['plain'] },
    { name: 'subject', kind: 'free', required: true, maxLen: 80, channels: ['email'] },
  ]);
  expect(names('post-card', 'stat', 'email')).toEqual([]);
});

test('banned rules include claim patterns from both source files', () => {
  const { rules } = loadKit(DEFAULT_KIT_DIR);
  const patterns = rules.patterns.map(({ pattern, flags }) => new RegExp(pattern, flags));
  for (const claim of ['SOC 2', 'HIPAA-certified', 'CMS-approved', 'zero errors', 'on average', 'just announced']) {
    expect(patterns.some((pattern) => pattern.test(claim))).toBe(true);
  }
});

test('every image slot has default images to pick from', () => {
  const kit = loadKit(DEFAULT_KIT_DIR);
  const keys = Object.keys(defaultImages(kit));
  for (const set of ['lifestyle', 'product', 'graphic']) expect(keys.filter((k) => k.startsWith(`${set}-`))).toHaveLength(4);
});
