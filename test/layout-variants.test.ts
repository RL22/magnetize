import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { toHtml } from '../src/assemble';
import type { AssetSpec } from '../src/copy';
import { loadKit, SAMPLE_KIT_DIR, sizeFor, type Family } from '../src/kit';
import { listLayoutVariants, patchPlanLayout } from '../src/layout-variants';
import { sanitizeMediaPosition } from '../src/families/shared';

const sampleKit = loadKit(SAMPLE_KIT_DIR);

function makeSpec(
  family: Family,
  layout: string,
  channel: string,
  slots: Record<string, string>,
): AssetSpec {
  return {
    jobId: 's-1-claude-01',
    storyId: 's-1',
    agent: 'claude',
    family,
    channel,
    layout,
    size: sizeFor(sampleKit.families[family], layout, channel) ?? { width: 1200, height: 630 },
    slots,
    lines: {},
    line: 1,
  };
}

const SAMPLE_PLAN = `# Asset plan for s-1
<!-- One line per asset: - family · channel · layout · angle · why. -->

- post-card · linkedin · stat · headline result · lead with the strongest number · set:launch
- post-card · linkedin · quote · in their words · customer sentence earns the scroll stop
- og-card · web · story · story page preview · link preview for the story page
- banner · email · header · header banner · email top visual
`;

test('listLayoutVariants returns approved variants for all six families and empty array for unknown', () => {
  const families: Family[] = ['post-card', 'og-card', 'banner', 'carousel', 'one-pager', 'text'];
  for (const family of families) {
    const variants = listLayoutVariants(family);
    expect(variants.length).toBeGreaterThan(0);
    for (const v of variants) {
      expect(v.id.length).toBeGreaterThan(0);
      expect(v.label.length).toBeGreaterThan(0);
      expect(v.description.length).toBeGreaterThan(0);
    }
    const kitDef = sampleKit.families[family];
    if (kitDef) {
      for (const v of variants) {
        expect(kitDef.layouts).toContain(v.id);
      }
    }
  }

  expect(listLayoutVariants('unknown-family')).toEqual([]);

  // Defensive copy: mutating returned list must not affect future calls
  const copy = listLayoutVariants('og-card');
  copy[0].label = 'Mutated';
  expect(listLayoutVariants('og-card')[0].label).not.toBe('Mutated');
});

test('patchPlanLayout updates only the targeted jobId and preserves sibling jobs and metadata', () => {
  const updated = patchPlanLayout(SAMPLE_PLAN, 's-1-claude-01', 'photo-headline');
  expect(updated).toContain(
    '- post-card · linkedin · photo-headline · headline result · lead with the strongest number · set:launch',
  );
  // Sibling lines untouched
  expect(updated).toContain(
    '- post-card · linkedin · quote · in their words · customer sentence earns the scroll stop',
  );
  expect(updated).toContain(
    '- og-card · web · story · story page preview · link preview for the story page',
  );
  expect(updated).toContain('- banner · email · header · header banner · email top visual');
  // Header & comments untouched
  expect(updated).toContain('# Asset plan for s-1');
  expect(updated).toContain('<!-- One line per asset:');

  const updatedThird = patchPlanLayout(SAMPLE_PLAN, 's-1-claude-03', 'product-split');
  expect(updatedThird).toContain(
    '- og-card · web · product-split · story page preview · link preview for the story page',
  );
  expect(updatedThird).toContain(
    '- post-card · linkedin · stat · headline result · lead with the strongest number · set:launch',
  );
});

test('patchPlanLayout handles unknown jobId and invalid layouts cleanly', () => {
  expect(() => patchPlanLayout(SAMPLE_PLAN, 's-1-claude-99', 'quote')).toThrow(/not found/i);
  expect(() => patchPlanLayout(SAMPLE_PLAN, 's-1-claude-00', 'quote')).toThrow(/not found/i);
  expect(() => patchPlanLayout(SAMPLE_PLAN, 'not-a-valid-job-id', 'quote')).toThrow(/not found/i);
  expect(() => patchPlanLayout(SAMPLE_PLAN, 's-1-claude-01', 'product-strip')).toThrow(/not supported/i);
  expect(() => patchPlanLayout(SAMPLE_PLAN, 's-1-claude-01', 'bad layout!')).toThrow(/invalid layout/i);
});

test('post-card renders data-slot and data-media-slot attributes across layouts', () => {
  const statHtml = toHtml(
    { values: { owner: 'Ops Team', stat: '72%', headline: 'Faster onboarding' }, agency: 'Acme' },
    makeSpec('post-card', 'stat', 'linkedin', { owner: 'Ops Team', stat: '72%', headline: 'Faster onboarding' }),
    sampleKit,
  );
  expect(statHtml).toContain('data-slot="owner"');
  expect(statHtml).toContain('data-slot="stat"');
  expect(statHtml).toContain('data-slot="headline"');

  const quoteHtml = toHtml(
    {
      values: {
        quote: 'Cut review time in half.',
        attribution: 'Jane Doe, VP Ops',
        avatar: 'default:lifestyle-1',
        mediaPosition: '50% 20%',
      },
      agency: 'Acme',
    },
    makeSpec('post-card', 'quote', 'linkedin', { quote: 'q1', avatar: 'default:lifestyle-1' }),
    sampleKit,
  );
  expect(quoteHtml).toContain('data-slot="quote"');
  expect(quoteHtml).toContain('data-slot="attribution"');
  expect(quoteHtml).toContain('data-media-slot="avatar"');
  expect(quoteHtml).toContain('object-position:50% 20%;');

  const photoHtml = toHtml(
    {
      values: {
        headline: 'Field results that scale',
        image: 'default:lifestyle-1',
        altText: 'Team collaborating',
        mediaPosition: '40% 25%',
      },
      agency: 'Acme',
    },
    makeSpec('post-card', 'photo-headline', 'linkedin', {
      headline: 'Field results that scale',
      image: 'default:lifestyle-1',
      altText: 'Team collaborating',
    }),
    sampleKit,
  );
  expect(photoHtml).toContain('data-slot="headline"');
  expect(photoHtml).toContain('data-media-slot="image"');
  expect(photoHtml).toContain('object-position:40% 25%;');
});

test('og-card renders data-slot and data-media-slot attributes across layouts', () => {
  const storyHtml = toHtml(
    {
      values: {
        eyebrow: 'Case Study',
        headline: 'How Acme saved 10 hours weekly',
        description: 'Automated handoffs across three teams.',
        stat: '10h',
        statLabel: 'saved per week',
        link: 'https://example.com/story',
      },
      agency: 'Acme',
    },
    makeSpec('og-card', 'story', 'web', {}),
    sampleKit,
  );
  expect(storyHtml).toContain('data-slot="eyebrow"');
  expect(storyHtml).toContain('data-slot="headline"');
  expect(storyHtml).toContain('data-slot="description"');
  expect(storyHtml).toContain('data-slot="stat"');
  expect(storyHtml).toContain('data-slot="statLabel"');
  expect(storyHtml).toContain('data-slot="link"');

  const pageHtml = toHtml(
    {
      values: {
        eyebrow: 'Overview',
        headline: 'Platform benchmarks',
        description: 'Verified metrics across enterprise accounts.',
        brandStat: '99.9% uptime across 500 clinics',
        link: 'https://example.com',
      },
      agency: 'Acme',
    },
    makeSpec('og-card', 'page', 'web', {}),
    sampleKit,
  );
  expect(pageHtml).toContain('data-slot="brandStat"');

  const photoSplitHtml = toHtml(
    {
      values: {
        eyebrow: 'Story',
        headline: 'Real teams in motion',
        description: 'Inside the rollout.',
        image: 'default:lifestyle-1',
        altText: 'Team photo',
        link: 'https://example.com',
        mediaPosition: '50% 20%',
      },
      agency: 'Acme',
    },
    makeSpec('og-card', 'photo-split', 'web', {}),
    sampleKit,
  );
  expect(photoSplitHtml).toContain('data-media-slot="image"');
  expect(photoSplitHtml).toContain('object-position:50% 20%;');
});

test('banner renders data-slot and data-media-slot attributes across layouts', () => {
  const headerHtml = toHtml(
    {
      values: {
        headline: 'Quarterly product update',
        image: 'default:graphic-1',
        mediaPosition: '30% 60%',
      },
      agency: 'Acme',
    },
    makeSpec('banner', 'header', 'email', {}),
    sampleKit,
  );
  expect(headerHtml).toContain('data-slot="headline"');
  expect(headerHtml).toContain('data-media-slot="image"');
  expect(headerHtml).toContain('object-position:30% 60%;');

  const stripHtml = toHtml(
    {
      values: {
        headline: 'Meet the new workflow',
        productImage: 'default:product-1',
        altText: 'Product screenshot',
        mediaPosition: '50% 10%',
      },
      agency: 'Acme',
    },
    makeSpec('banner', 'product-strip', 'linkedin', {}),
    sampleKit,
  );
  expect(stripHtml).toContain('data-slot="headline"');
  expect(stripHtml).toContain('data-media-slot="productImage"');
  expect(stripHtml).toContain('object-position:50% 10%;');
});

test('carousel renders data-slot and data-media-slot attributes across layouts', () => {
  const storyHtml = toHtml(
    {
      values: {
        eyebrow: 'Customer Story',
        title: 'From manual handoffs to instant sync',
        problem: 'Teams spent hours copying notes.',
        change: 'Now updates flow automatically.',
        stat: '64%',
        statLabel: 'less manual entry',
        quote: 'Our staff got their evenings back.',
        cta: 'See how it works',
        link: 'https://example.com/demo',
      },
      agency: 'Acme',
    },
    makeSpec('carousel', 'story', 'linkedin', {}),
    sampleKit,
  );
  for (const slot of ['eyebrow', 'title', 'problem', 'change', 'stat', 'statLabel', 'quote', 'cta', 'link']) {
    expect(storyHtml).toContain(`data-slot="${slot}"`);
  }

  const spotlightHtml = toHtml(
    {
      values: {
        eyebrow: 'Spotlight',
        title: 'Inside Northstar Clinic',
        problem: 'Long charting queues.',
        change: 'Ambient capture cut backlog.',
        quote: 'Best rollout we have run.',
        image: 'default:lifestyle-1',
        altText: 'Clinic team',
        cta: 'Read the story',
        link: 'https://example.com/northstar',
        mediaPosition: '50% 15%',
      },
      agency: 'Northstar',
    },
    makeSpec('carousel', 'customer-spotlight', 'linkedin', {}),
    sampleKit,
  );
  expect(spotlightHtml).toContain('data-media-slot="image"');
  expect(spotlightHtml).toContain('object-position:50% 15%;');
});

test('mediaPosition validation rejects unsafe or malformed CSS values', () => {
  expect(sanitizeMediaPosition('50% 20%')).toBe('50% 20%');
  expect(sanitizeMediaPosition('  100%   0% ')).toBe('100% 0%');
  expect(sanitizeMediaPosition('50% 20%; background: red')).toBeNull();
  expect(sanitizeMediaPosition('center top')).toBeNull();
  expect(sanitizeMediaPosition('50px 20px')).toBeNull();
  expect(sanitizeMediaPosition('')).toBeNull();

  const html = toHtml(
    {
      values: {
        headline: 'Safe banner',
        image: 'default:graphic-1',
        mediaPosition: '50% 20%; background:url(javascript:alert(1))',
      },
      agency: 'Acme',
    },
    makeSpec('banner', 'header', 'email', {}),
    sampleKit,
  );
  expect(html).not.toContain('javascript:');
  expect(html).not.toContain('background:url');
});

test('one-pager renders data-slot attributes when kit provides one-pager template', () => {
  const northstarDir = join(SAMPLE_KIT_DIR, '..', 'northstar');
  if (!existsSync(join(northstarDir, 'templates', 'one-pager', 'template.html'))) return;
  const northstarKit = loadKit(northstarDir);
  const html = toHtml(
    {
      values: {
        headline: 'Northstar at Northstar',
        subhead: 'Cutting charting time by 72%',
        atAGlance: '- Specialty: Primary Care\n- EHR: Medent',
        metric1Value: '72%',
        metric1Label: 'reduction in charting',
        metric2Value: '+5',
        metric2Label: 'extra patients per day',
        quote: 'It changed our clinic.',
        attribution: 'Dr. Smith',
        challenges: 'Hours of after-hours charting.',
        solutions: 'Ambient clinical documentation.',
        benefits: 'Faster notes\nImmediate EHR sync.',
        ctaLabel: 'Learn more at',
        link: 'https://northstar.example',
      },
      agency: 'Northstar',
    },
    {
      jobId: 's-1-claude-01',
      storyId: 's-1',
      agent: 'claude',
      family: 'one-pager',
      channel: 'pdf',
      layout: 'case-study',
      size: { width: 1275, height: 1650 },
      slots: {},
      lines: {},
      line: 1,
    },
    northstarKit,
  );
  for (const slot of ['headline', 'subhead', 'atAGlance', 'metric1Value', 'metric1Label', 'metric2Value', 'metric2Label', 'quote', 'attribution', 'challenges', 'solutions', 'benefits', 'ctaLabel', 'link']) {
    expect(html).toContain(`data-slot="${slot}"`);
  }
});
