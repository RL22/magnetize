import { expect, test } from 'bun:test';
import { scaffoldPlan } from '../src/plan';
import { parseCopy, scaffoldCopy } from '../src/copy';
import { checkSpec, formatFindings, scopeMetricValues } from '../src/check';
import { fillCopy, newStory, kit, planItems } from './helpers';

test('a KPI figure is judged with the label that scopes it', () => {
  const scoped = scopeMetricValues([
    { slot: 'metric1Value', text: '27%' },
    { slot: 'metric1Label', text: 'Drop in median charting time at Alder Lantern Home Health' },
    { slot: 'headline', text: 'Charting, quieter' },
  ]);
  // The value carries its own label, so the owner is in the sentence the checker reads.
  expect(scoped[0]!.text).toBe('27% Drop in median charting time at Alder Lantern Home Health');
  // Other slots are untouched.
  expect(scoped[2]!.text).toBe('Charting, quieter');
  // A value with no label stays as written.
  expect(scopeMetricValues([{ slot: 'metric2Value', text: '18 minutes' }])[0]!.text).toBe('18 minutes');
});

function one(planLine: string, slots: string, name = 'agency-a') {
  const story = newStory(undefined, name);
  const items = planItems(story.material, planLine);
  const md = `## ${items[0].jobId} · ${items[0].family} · ${items[0].channel}\n${slots.replace(/\$N/g, story.material.numbers[0].id).replace(/\$Q/g, story.material.quotes[0].id)}`;
  const spec = parseCopy(md, items, story.material.storyId, 'claude', kit).specs[0];
  const findings = checkSpec(spec, story.material, kit, story.storyText);
  return { ...story, findings, blocks: findings.filter((f) => f.sev === 'BLOCK') };
}
const post = '- text · linkedin · plain · a · b';

test('"50%" not in source → BLOCK with copy.md line and allowed IDs', () => {
  const { blocks, material } = one(post, 'body: Charting time fell by 50%.');
  const hit = blocks.find((f) => f.message.includes('"50%" not in source'))!;
  expect(hit.line).toBe(2);
  const text = formatFindings([hit]);
  expect(text).toContain('copy.md:2 body:');
  expect(text).toContain(`allowed: ${material.numbers[0].id}`);
});

test('quote slot with text instead of ID → BLOCK', () => {
  const { blocks, material } = one('- post-card · linkedin · quote · a · b',
    `quote: We wanted a quieter handoff for the team\naltText: A quote card.\nlink: ${kit.config.homeUrl}`);
  expect(blocks).toHaveLength(1);
  expect(blocks[0].slot).toBe('quote');
  expect(blocks[0].allowed![0]).toContain(material.quotes[0].id);
});

test.each([
  ['missing required slot', 'body:', 'required slot is empty'],
  ['unknown slot', 'body: Fine text here.\nbogus: x', 'unknown slot'],
  ['over maxLen', `body: ${'a'.repeat(3001)}`, 'limit 3000'],
  ['banned claim', 'body: We are SOC 2 certified.', 'banned claim'],
  ['invented quote', 'body: One nurse said "this changed absolutely everything for us". [[src:$Q]]', 'R-QUO-01'],
])('%s → BLOCK', (_name, slots, message) => {
  expect(one(post, slots).blocks.map((f) => f.message).join('\n')).toContain(message);
});

test('a cited source figure with a named owner passes', () => {
  const probe = newStory();
  const n = probe.material.numbers.find((x) => x.text.includes('27'))!;
  const { blocks } = one(post, `body: At Alder Lantern Home Health, median charting time fell by 27%. [[src:${n.id}]]`);
  expect(blocks).toEqual([]);
});

test.each(['agency-a', 'agency-b', 'agency-c'])('fixture copy.md for %s → zero BLOCK', (name) => {
  const story = newStory(undefined, name);
  const items = planItems(story.material, scaffoldPlan(story.material, kit));
  const { specs } = parseCopy(fillCopy(scaffoldCopy(story.material, items, kit), story.material), items, story.material.storyId, 'claude', kit);
  for (const spec of specs) {
    expect(checkSpec(spec, story.material, kit, story.storyText).filter((f) => f.sev === 'BLOCK')).toEqual([]);
  }
});
