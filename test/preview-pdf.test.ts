// One-pager framing and export: preview must report the native 1275x1650 canvas, and an approved
// one-pager must ship a print-ready PDF beside its PNG.
import { afterAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toHtml } from '../src/assemble';
import { appendEvent } from '../src/store';
import { storyDir } from '../src/source';
import { SAMPLE_KIT_DIR, loadKit, sizeFor } from '../src/kit';
import { closeBrowser, renderHtml, renderPdf } from '../src/preview';
import { exportStory } from '../src/export';
import type { AssetSpec } from '../src/copy';
import { newStory } from './helpers';

afterAll(closeBrowser);

const FIXTURES = join(import.meta.dir, 'fixtures', 'one-pager');
const SLUG = 'onepager-fixture';

function onePagerKit(): { home: string; kitDir: string; cleanup: () => void } {
  const home = mkdtempSync(join(tmpdir(), 'mag-onepager-'));
  const kitDir = join(home, 'brand-kit', SLUG);
  cpSync(SAMPLE_KIT_DIR, kitDir, { recursive: true });
  mkdirSync(join(kitDir, 'templates', 'one-pager'), { recursive: true });
  cpSync(join(FIXTURES, 'slots.json'), join(kitDir, 'templates', 'one-pager', 'slots.json'));
  cpSync(join(FIXTURES, 'template.html'), join(kitDir, 'templates', 'one-pager', 'template.html'));
  return { home, kitDir, cleanup: () => rmSync(home, { recursive: true, force: true }) };
}

function specFor(storyId: string, quoteId: string, homeUrl: string): AssetSpec {
  return {
    jobId: `${storyId}-claude-01`,
    storyId,
    agent: 'claude',
    family: 'one-pager',
    channel: 'pdf',
    layout: 'case-study',
    size: { width: 1275, height: 1650 },
    slots: {
      headline: 'A calmer handoff for the whole team',
      subhead: 'How one home health team moved morning review into the usual meeting',
      atAGlance: 'Practice: Family clinic\nProvider: Dr. Lee',
      metric1Value: 'From the story',
      metric1Label: 'from this story',
      quote: quoteId,
      attribution: 'From the story',
      challenges: 'The team wanted a handoff the team could follow.',
      solutions: 'Morning review moved into the usual team meeting.',
      benefits: 'Fewer handoffs\nOne place to look.\n\nFaster mornings\nThe team starts on time.',
      ctaLabel: 'Learn more at',
      link: homeUrl,
      altText: 'Case study one-pager for a home health team.',
    },
    lines: {},
    line: 1,
  };
}

const resolvedFor = (quote: string): { values: Record<string, string>; agency: string } => ({
  values: {
    headline: 'A calmer handoff for the whole team',
    subhead: 'How one home health team moved morning review into the usual meeting',
    atAGlance: 'Practice: Family clinic\nProvider: Dr. Lee',
    metric1Value: 'From the story',
    metric1Label: 'from this story',
    quote,
    attribution: 'From the story',
    challenges: 'The team wanted a handoff the team could follow.',
    solutions: 'Morning review moved into the usual team meeting.',
    benefits: 'Fewer handoffs\nOne place to look.\n\nFaster mornings\nThe team starts on time.',
    ctaLabel: 'Learn more at',
    link: 'https://example.com',
    altText: 'Case study one-pager for a home health team.',
  },
  agency: '',
});

function writeVersion(root: string, storyId: string, kitDir: string, spec: AssetSpec, resolved: { values: Record<string, string>; agency: string }): string {
  const kit = loadKit(kitDir);
  const hash = createHash('sha256').update(JSON.stringify([spec, toHtml(resolved, spec, kit)])).digest('hex').slice(0, 16);
  const dir = join(root, 'jobs', spec.jobId, 'versions', hash, 'source');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec, null, 2));
  writeFileSync(join(dir, 'resolved.json'), JSON.stringify(resolved, null, 2));
  // Story assets are derived from each job's current.json, not from events.
  writeFileSync(
    join(root, 'jobs', spec.jobId, 'current.json'),
    JSON.stringify(
      {
        jobId: spec.jobId,
        storyId,
        agent: spec.agent,
        family: spec.family,
        channel: spec.channel,
        layout: spec.layout,
        hash,
        findings: [],
      },
      null,
      2,
    ),
  );
  return hash;
}

test('the one-pager canvas is 1275x1650 end to end, not a fallback aspect', () => {
  const { kitDir, cleanup } = onePagerKit();
  const { root, storyId, material } = newStory();
  try {
    const kit = loadKit(kitDir);
    // The kit's own size table wins over the family renderer's default.
    expect(sizeFor(kit.families['one-pager'], 'case-study', 'pdf')).toEqual({ width: 1275, height: 1650 });

    const spec = specFor(storyId, material.quotes[0]!.id, kit.config.homeUrl);
    const hash = writeVersion(root, storyId, kitDir, spec, resolvedFor(material.quotes[0]!.text));

    const preview = renderHtml(root, spec.jobId, hash, kitDir);
    expect(preview.family).toBe('one-pager');
    expect(preview.size).toEqual({ width: 1275, height: 1650 });
    expect(preview.html).toContain('width:1275px');
    expect(preview.html).toContain('height:1650px');
  } finally {
    cleanup();
  }
}, 60_000);

test('renderPdf prints the full page at the native size', async () => {
  const { kitDir, cleanup } = onePagerKit();
  const { root, storyId, material } = newStory();
  try {
    const kit = loadKit(kitDir);
    const spec = specFor(storyId, material.quotes[0]!.id, kit.config.homeUrl);
    const hash = writeVersion(root, storyId, kitDir, spec, resolvedFor(material.quotes[0]!.text));

    const pdf = await renderPdf(root, spec.jobId, hash, kitDir);
    const text = Buffer.from(pdf).toString('latin1');

    expect(text.startsWith('%PDF-')).toBe(true);
    expect(pdf.byteLength).toBeGreaterThan(5_000);

    const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
    expect(box).not.toBeNull();
    const width = Number(box![1]);
    const height = Number(box![2]);
    // Playwright converts CSS px at 96 DPI; the page must keep the 1275:1650 ratio.
    expect(Math.abs(width / height - 1275 / 1650)).toBeLessThan(0.01);
    expect(Math.abs(width - (1275 / 96) * 72)).toBeLessThanOrEqual(1);
    expect(Math.abs(height - (1650 / 96) * 72)).toBeLessThanOrEqual(1);
  } finally {
    cleanup();
  }
}, 60_000);

test('exporting an approved one-pager writes PNG + PDF + copy, and the PDF is real', async () => {
  const { home, kitDir, cleanup } = onePagerKit();
  const { root, storyId, material } = newStory();
  const previousHome = process.env.MAGNETIZE_HOME;
  const out = join(root, 'out');
  try {
    process.env.MAGNETIZE_HOME = home;
    const kit = loadKit(kitDir);
    const spec = specFor(storyId, material.quotes[0]!.id, kit.config.homeUrl);
    const hash = writeVersion(root, storyId, kitDir, spec, resolvedFor(material.quotes[0]!.text));

    writeFileSync(join(storyDir(root, storyId), 'brief.json'), JSON.stringify({ kit: SLUG }));
    appendEvent(storyDir(root, storyId), { type: 'asset.approved', person: 'tester', agent: 'claude', data: { jobId: spec.jobId, hash } });

    const { files } = await exportStory(root, storyId, out);
    const basename = `${spec.jobId}-one-pager`;
    expect(files.sort()).toEqual([`${basename}.md`, `${basename}.pdf`, `${basename}.png`, 'manifest.json'].sort());

    const pdf = readFileSync(join(out, `${basename}.pdf`));
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.byteLength).toBeGreaterThan(5_000);

    const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')) as { assets: Array<{ files: string[] }> };
    expect(manifest.assets[0]!.files).toContain(`${basename}.pdf`);
    expect(readdirSync(out)).toContain(`${basename}.png`);
  } finally {
    if (previousHome === undefined) delete process.env.MAGNETIZE_HOME;
    else process.env.MAGNETIZE_HOME = previousHome;
    cleanup();
  }
}, 60_000);