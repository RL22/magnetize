// Regressions from the adversarial review after Task 5.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { parseCopy } from '../src/copy';
import { checkSpec } from '../src/check';
import { addCandidate, addStory, readMaterial } from '../src/source';
import { assemble, readCurrent, resolveSlots, toHtml } from '../src/assemble';
import { agentDir, run } from '../src/run';
import { accept, fillCopy, newStory, kit, planItems, tempRoot, writeAgentFile } from './helpers';

function spec(planLine: string, slots: string) {
  const story = newStory();
  const items = planItems(story.material, planLine);
  const md = `## ${items[0].jobId} · ${items[0].family} · ${items[0].channel}\n${slots.replace(/\$N/g, story.material.numbers[0].id).replace(/\$Q/g, story.material.quotes[0].id)}`;
  const parsed = parseCopy(md, items, story.material.storyId, 'claude', kit).specs[0];
  return { ...story, spec: parsed, blocks: checkSpec(parsed, story.material, kit, story.storyText).filter((f) => f.sev === 'BLOCK') };
}
const post = '- text · linkedin · plain · a · b';

test.each([
  ['quote split across lines', 'body: One nurse told us: "The tool saved my marriage\nand my career."'],
  ['single-quoted invention', "body: One nurse said 'The tool saved my marriage and my whole career.'"],
  ['short double-quoted invention', 'body: They call it "magic" now.'],
  ['Ref: line', 'body: Ref: One nurse said it saved the whole team'],
  ['footer line', 'body: Draft, unapproved, unofficial concept: denials fell sharply.'],
  ['spelled percent', 'body: Denials fell by ninety percent.'],
  ['spelled multiple', 'body: The team tripled revenue.'],
])('%s → BLOCK', (_name, slots) => {
  expect(spec(post, slots).blocks.length).toBeGreaterThan(0);
});

test('a verbatim part of a source quote may be quoted', () => {
  const { blocks } = spec(post, 'body: They wanted "a quieter handoff". [[src:$Q]]');
  expect(blocks.filter((b) => b.message.includes('quoted text'))).toEqual([]);
});

const card = (layout: string, extra: string) =>
  spec(`- og-card · web · ${layout} · a · b`, `eyebrow: Story\nheadline: A calmer handoff\ndescription: A calmer morning review.\naltText: A card.\n${extra}`);

test('URL paths are not free text', () => {
  const { blocks } = card('page', `link: ${kit.config.homeUrl}/95%-fewer-denials-for-Mrs.-Smith`);
  expect(blocks.map((b) => b.slot)).toContain('link');
});

test('brandStat cannot relabel a story card, and renders on the page card', () => {
  const story = card('story', `stat: $N\nstatLabel: from the story\nbrandStat: BR-01\nlink: ${kit.config.homeUrl}`);
  expect(story.blocks.map((b) => b.slot)).toContain('brandStat');
  const page = card('page', `brandStat: BR-01\nlink: ${kit.config.homeUrl}`);
  expect(page.blocks).toEqual([]);
  const html = toHtml(resolveSlots(page.spec, page.material, kit, page.storyText), page.spec, kit);
  expect(html).toContain(kit.brandSources[0].value);
});

test('attribution is derived from the material, never typed', () => {
  const typed = spec('- post-card · linkedin · quote · a · b', `quote: $Q\nattribution: Jane Doe\naltText: A card.\nlink: ${kit.config.homeUrl}`);
  expect(typed.blocks.map((b) => b.slot)).toEqual(['attribution']);
  expect(resolveSlots(typed.spec, typed.material, kit, typed.storyText).values.attribution).not.toContain('Jane');
});

test('agency is shown only when the story names exactly one', () => {
  const s = spec(post, 'body: A calmer handoff.');
  expect(resolveSlots(s.spec, s.material, kit, 'At Sunrise Home Health, it worked.').agency).toBe('Sunrise Home Health');
  expect(resolveSlots(s.spec, s.material, kit, 'Sunrise Home Healthcare said so.').agency).toBe('Sunrise Home Healthcare');
  expect(resolveSlots(s.spec, s.material, kit, 'Sunrise Home Health met Cedar Home Care.').agency).toBe('');
});

test('a candidate cannot be cut out of a longer number', () => {
  const root = tempRoot();
  const { storyId } = addStory(root, 'tester', { text: '# Quiet Fern Home Care\nThe review takes 45 minutes and covers 1,250 visits or 3.5 hours.' });
  for (const part of ['4', '5', '250', '1', '3']) expect(addCandidate(root, storyId, part).id).toBeUndefined();
  expect(readMaterial(root, storyId).numbers.every((n) => !['4', '5', '250', '3'].includes(n.text))).toBe(true);
});

test('parse errors and removed assets leave no approvable version', () => {
  const { root, storyId, material } = newStory();
  run(root, storyId, 'claude');
  accept(root, storyId, 'claude');
  run(root, storyId, 'claude');
  const copy = fillCopy(readFileSync(`${agentDir(root, storyId, 'claude')}/copy.md`, 'utf8'), material);
  writeAgentFile(root, storyId, 'claude', 'copy.md', copy);
  expect(run(root, storyId, 'claude').exit).toBe(0);
  const jobs = () => readdirSync(`${root}/jobs`).map((j) => readCurrent(root, j)).filter(Boolean);
  expect(jobs().every((j) => j!.hash)).toBe(true);

  writeAgentFile(root, storyId, 'claude', 'copy.md', copy.replace(/^body: .*$/m, '$&\n\n## Why it matters\nOnly for pilot users.'));
  expect(run(root, storyId, 'claude').exit).toBe(1);
  expect(jobs().filter((j) => j!.hash)).toEqual([]);
  expect(jobs().every((j) => j!.findings.some((f) => f.sev === 'BLOCK'))).toBe(true);

  // Dropping an asset from the re-accepted plan removes it from review.
  const planPath = `${agentDir(root, storyId, 'claude')}/plan.md`;
  writeAgentFile(root, storyId, 'claude', 'plan.md', readFileSync(planPath, 'utf8').replace(/\n- text · email.*$/m, ''));
  accept(root, storyId, 'claude');
  writeAgentFile(root, storyId, 'claude', 'copy.md', copy.split(/(?=^## )/m).filter((s) => !s.startsWith(`## ${storyId}-claude-08`)).join(''));
  run(root, storyId, 'claude');
  expect(jobs().map((j) => j!.jobId)).not.toContain(`${storyId}-claude-08`);
});
