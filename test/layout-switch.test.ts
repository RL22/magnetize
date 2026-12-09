// A layout switch rewrites copy.md to the new layout's slots; a switch it cannot fill must not
// cost the asset its preview.
import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCopy, scaffoldCopy } from '../src/copy';
import { parsePlan } from '../src/plan';
import { readCurrent } from '../src/assemble';
import { agentDir, run, textHash } from '../src/run';
import { slotsFor } from '../src/kit';
import { appendEvent } from '../src/store';
import { storyDir } from '../src/source';
import { retargetCopySection } from '../src/layout-copy';
import { serve } from '../src/serve';
import { fillCopy, kit, newStory } from './helpers';

const STAT_LINE = '- post-card · linkedin · stat · headline result · lead with the strongest number';
const QUOTE_LINE = '- post-card · linkedin · quote · in their words · customer sentence earns the stop';

function planFor(story: ReturnType<typeof newStory>, line: string) {
  const plan = `# Asset plan for ${story.material.storyId}\n<!-- One line per asset. -->\n\n${line}\n`;
  return parsePlan(plan, story.material.storyId, 'codex', kit).items;
}

function statSection(story: ReturnType<typeof newStory>, jobId: string, angle = 'lead with the number') {
  return [
    `## ${jobId} · post-card · linkedin`,
    `<!-- layout stat · angle: ${angle} -->`,
    'headline: Charting time fell for the whole team',
    'owner: Alder Lantern Home Health',
    `stat: ${story.material.numbers[0].id}`,
    'surface: cream',
    'altText: Card showing a charting time figure.',
    `link: ${kit.config.homeUrl}`,
    '',
  ].join('\n');
}

test('a fit chosen for one picture is not carried onto the next layout picture', () => {
  const story = newStory();
  const [item] = planFor(story, STAT_LINE);
  const announcement = [
    `## ${item.jobId} · post-card · linkedin`,
    '<!-- layout announcement · angle: announcement -->',
    'headline: Charting time fell for the whole team',
    'image: default:lifestyle-1',
    'mediaFit: cover',
    'altText: A team reviewing charts together.',
    `link: ${kit.config.homeUrl}`,
    '',
  ].join('\n');

  const out = retargetCopySection({
    md: announcement,
    jobId: item.jobId,
    layout: 'product-stat',
    slotDefs: slotsFor(kit, 'post-card', 'product-stat', 'linkedin'),
    material: story.material,
  });

  // The slot line stays, but `cover` is dropped: forced onto product-stat it would crop the
  // product, so the rule re-decides for the new picture.
  expect(out.md).toMatch(/^mediaFit:s*$/m);
});

test('a switch to a layout that renders an image demands the description it renders', () => {
  const story = newStory();
  const [item] = planFor(story, STAT_LINE);
  const section = statSection(story, item.jobId).replace('altText: Card showing a charting time figure.', 'altText: ');

  // stat renders no image, so an empty altText is fine there …
  const out = retargetCopySection({
    md: section,
    jobId: item.jobId,
    layout: 'photo-headline',
    slotDefs: slotsFor(kit, 'post-card', 'photo-headline', 'linkedin'),
    material: story.material,
  });

  // … and photo-headline does render one, so the switch has to ask for it.
  expect(out.missingRequired).toContain('altText');
});

test('stat → quote carries shared slots, seeds the quote, and stashes what the new layout drops', () => {
  const story = newStory();
  const [item] = planFor(story, STAT_LINE);
  const out = retargetCopySection({
    md: statSection(story, item.jobId),
    jobId: item.jobId,
    layout: 'quote',
    slotDefs: slotsFor(kit, 'post-card', 'quote', 'linkedin'),
    material: story.material,
  });

  expect(out.missingRequired).toEqual([]);
  expect(out.carried).toEqual(expect.arrayContaining(['surface', 'altText', 'link']));
  expect(out.seeded).toEqual(['quote']);
  expect(out.stashed).toMatchObject({
    headline: 'Charting time fell for the whole team',
    owner: 'Alder Lantern Home Health',
    stat: story.material.numbers[0].id,
  });

  // The rewritten section parses against the new layout: same section, new slots, no stray keys.
  const parsed = parseCopy(out.md, [{ ...item, layout: 'quote' }], story.material.storyId, 'codex', kit);
  expect(parsed.errors).toEqual([]);
  expect(parsed.specs[0].layout).toBe('quote');
  expect(parsed.specs[0].slots.quote).toBe(story.material.quotes[0].id);
  expect(parsed.specs[0].slots.headline).toBeUndefined();
});

test('switching back restores the stashed prose instead of demanding it again', () => {
  const story = newStory();
  const [item] = planFor(story, STAT_LINE);
  const toQuote = retargetCopySection({
    md: statSection(story, item.jobId),
    jobId: item.jobId,
    layout: 'quote',
    slotDefs: slotsFor(kit, 'post-card', 'quote', 'linkedin'),
    material: story.material,
  });
  const backToStat = retargetCopySection({
    md: toQuote.md,
    jobId: item.jobId,
    layout: 'stat',
    slotDefs: slotsFor(kit, 'post-card', 'stat', 'linkedin'),
    material: story.material,
  });

  expect(backToStat.missingRequired).toEqual([]);
  expect(backToStat.restored).toEqual(expect.arrayContaining(['headline', 'owner', 'stat']));
  const parsed = parseCopy(backToStat.md, [item], story.material.storyId, 'codex', kit);
  expect(parsed.errors).toEqual([]);
  expect(parsed.specs[0].slots.headline).toBe('Charting time fell for the whole team');
});

test('quote → stat with nothing stashed reports the prose it cannot invent', () => {
  const story = newStory();
  const [item] = planFor(story, QUOTE_LINE);
  const quoteSection = [
    `## ${item.jobId} · post-card · linkedin`,
    '<!-- layout quote · angle: customer sentence -->',
    `quote: ${story.material.quotes[0].id}`,
    'altText: Quote card.',
    `link: ${kit.config.homeUrl}`,
    '',
  ].join('\n');
  const out = retargetCopySection({
    md: quoteSection,
    jobId: item.jobId,
    layout: 'stat',
    slotDefs: slotsFor(kit, 'post-card', 'stat', 'linkedin'),
    material: story.material,
  });
  expect(out.missingRequired).toEqual(expect.arrayContaining(['headline', 'owner']));
  expect(out.seeded).toEqual(['stat']);
});

// --- API: a refused switch leaves the working preview alone -------------------------------

const story = newStory();
const [quoteItem] = planFor(story, QUOTE_LINE);
const dir = agentDir(story.root, story.storyId, 'codex');
mkdirSync(dir, { recursive: true });
const planText = `# Asset plan for ${story.material.storyId}\n<!-- One line per asset. -->\n\n${QUOTE_LINE}\n`;
writeFileSync(join(dir, 'plan.md'), planText);
writeFileSync(join(dir, 'copy.md'), fillCopy(scaffoldCopy(story.material, [quoteItem], kit), story.material));
appendEvent(storyDir(story.root, story.storyId), {
  type: 'plan.accepted', person: 'tester', agent: 'codex', data: { planHash: textHash(planText) },
});
const firstRun = run(story.root, story.storyId, 'codex');
const before = readCurrent(story.root, quoteItem.jobId);
const server = serve(story.root, 0, {});

afterAll(async () => {
  await server.stop();
});

const post = (path: string, body: unknown = {}) =>
  fetch(server.url + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-magnetize': 'page', origin: server.url },
    body: JSON.stringify(body),
  });

test('a blocked layout switch answers 409 and keeps the previous version and copy', async () => {
  expect(firstRun.exit).toBe(0);
  expect(before?.hash).toBeTruthy();
  const copyBefore = readFileSync(join(dir, 'copy.md'), 'utf8');
  const planBefore = readFileSync(join(dir, 'plan.md'), 'utf8');

  const res = await post(`/api/jobs/${quoteItem.jobId}/layout`, { layout: 'stat' });
  expect(res.status).toBe(409);
  const data = (await res.json()) as { error: string };
  expect(data.error).toContain('headline');
  expect(data.error).toContain('owner');

  const after = readCurrent(story.root, quoteItem.jobId);
  expect(after?.hash).toBe(before!.hash);
  expect(after?.layout).toBe('quote');
  expect(readFileSync(join(dir, 'copy.md'), 'utf8')).toBe(copyBefore);
  expect(readFileSync(join(dir, 'plan.md'), 'utf8')).toBe(planBefore);
});

test('a layout the channel does not offer is refused with 400', async () => {
  const res = await post(`/api/jobs/${quoteItem.jobId}/layout`, { layout: 'photo-headline@x' });
  expect(res.status).toBe(400);
});