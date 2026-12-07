import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendEvent } from '../src/store';
import { addStory, confirm, storyDir, type Material } from '../src/source';
import { parseCopy } from '../src/copy';
import { parsePlan, type PlanItem } from '../src/plan';
import { DEFAULT_KIT_DIR, loadKit } from '../src/kit';
import { agentDir, textHash } from '../src/run';

export const kit = loadKit(DEFAULT_KIT_DIR);
export const FIXTURES = join(import.meta.dir, 'fixtures/stories');
export const tempRoot = () => mkdtempSync(join(tmpdir(), 'dialed-'));
export const fixture = (name = 'agency-a') => readFileSync(join(FIXTURES, `${name}.md`), 'utf8');

export function newStory(root = tempRoot(), name = 'agency-a', confirmed = true) {
  const added = addStory(root, 'tester', { text: fixture(name) });
  if (confirmed) confirm(root, 'tester', added.storyId);
  return { root, ...added, storyText: readFileSync(join(storyDir(root, added.storyId), 'story.txt'), 'utf8') };
}

export function accept(root: string, storyId: string, agent: string) {
  const plan = readFileSync(join(agentDir(root, storyId, agent), 'plan.md'), 'utf8');
  appendEvent(storyDir(root, storyId), { type: 'plan.accepted', person: 'tester', agent, data: { planHash: textHash(plan) } });
}

export const planItems = (material: Material, md: string): PlanItem[] => parsePlan(md, material.storyId, 'claude', kit).items;

// Fills a scaffolded copy.md with text that passes every check.
export function fillCopy(md: string, material: Material): string {
  const num = material.numbers[0].id;
  const quote = material.quotes[0].id;
  const values: Record<string, string> = {
    eyebrow: 'Home health story', title: 'A calmer handoff for the whole team', headline: 'A calmer handoff for the team',
    description: 'How one team made morning review part of the usual meeting.',
    problem: 'The team wanted a handoff the team could follow.', change: 'Morning review moved into the usual team meeting.',
    owner: 'From the story', statLabel: 'from this story', cta: 'Book a demo',
    altText: 'Card summarizing a home health team story.', link: kit.config.homeUrl,
    body: 'A home health team wanted a handoff the team could follow. Book a demo.', subject: 'A calmer handoff',
    stat: num, quote, image: 'default:lifestyle-1', productImage: 'default:product-1', partnerLogo: 'default:graphic-1',
    stat1: num, stat2: num, stat3: num, label1: 'first figure', label2: 'second figure', label3: 'third figure',
    subhead: 'How one team made morning review part of the usual meeting.', supporters: '', detail1: 'Live demo', detail2: '', detail3: '',
    person1: '', person2: '', person3: '', tagline: '',
  };
  let layout = '';
  return md.split('\n').map((line) => {
    const l = /^<!-- layout (\S+)/.exec(line);
    if (l) layout = l[1];
    const m = /^([a-z][A-Za-z0-9]*): $/.exec(line);
    if (!m || m[1] === 'brandStat') return line;
    // A stat layout's headline names the figure's owner without stating a number.
    return `${m[1]}: ${values[m[1]] ?? ''}`;
  }).join('\n');
}

export function specsFor(root: string, storyId: string, material: Material, copy: string, items: PlanItem[]) {
  return parseCopy(copy, items, storyId, 'claude', kit);
}

export const writeAgentFile = (root: string, storyId: string, agent: string, file: string, text: string) =>
  writeFileSync(join(agentDir(root, storyId, agent), file), text);
