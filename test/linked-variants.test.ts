import { expect, test } from 'bun:test';
import { parsePlan } from '../src/plan';
import { parseCopy } from '../src/copy';
import { assemble, readCurrent } from '../src/assemble';
import { checkSpec } from '../src/check';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentDir, run } from '../src/run';
import { accept, newStory, kit } from './helpers';

const PLAN = [
  '- post-card · linkedin · quote · in their words · a quote card · set:quote-card',
  '- og-card · web · story · story page preview · link preview · set:quote-card',
  '- text · email · plain · short email · plain email',
].join('\n');

function items(storyId: string) {
  const parsed = parsePlan(PLAN, storyId, 'claude', kit);
  expect(parsed.errors).toEqual([]);
  return parsed.items;
}

test('plan lines can name a set with a trailing set:<name> field', () => {
  const { material } = newStory();
  const list = items(material.storyId);
  expect(list.map((i) => i.set)).toEqual(['quote-card', 'quote-card', undefined]);
  expect(list[0].why).toBe('a quote card');
});

test('a bad set name is a plan error', () => {
  const { material } = newStory();
  const { errors } = parsePlan('- text · email · plain · a · b · set:Bad Name', material.storyId, 'claude', kit);
  expect(errors[0].message).toContain('set name');
});

test('a variant inherits slots from its set block and an override wins', () => {
  const { material } = newStory();
  const list = items(material.storyId);
  const [a, b] = list;
  const md = [
    '## set quote-card',
    'altText: Shared alt text',
    'quote: ' + material.quotes[0].id,
    '',
    `## ${a.jobId} · post-card · linkedin`,
    'quote: ',
    'altText: ',
    '',
    `## ${b.jobId} · og-card · web`,
    'altText: Variant alt text',
    '',
    `## ${list[2].jobId} · text · email`,
    'subject: Hello',
    'body: Hi',
    '',
  ].join('\n');
  const { specs, errors } = parseCopy(md, list, material.storyId, 'claude', kit);
  expect(errors).toEqual([]);
  const first = specs.find((s) => s.jobId === a.jobId)!;
  const second = specs.find((s) => s.jobId === b.jobId)!;
  expect(first.slots.altText).toBe('Shared alt text');
  expect(first.slots.quote).toBe(material.quotes[0].id);
  expect(second.slots.altText).toBe('Variant alt text');
  // The og-card family has no quote slot, so that shared value is not copied in.
  expect(second.slots.quote).toBeUndefined();
  // An unlinked variant never inherits.
  expect(specs.find((s) => s.jobId === list[2].jobId)!.slots.altText).toBeUndefined();
});

test('set blocks must name a set the plan uses, once', () => {
  const { material } = newStory();
  const list = items(material.storyId);
  const unknown = parseCopy('## set nope\naltText: x\n', list, material.storyId, 'claude', kit);
  expect(unknown.errors.some((e) => e.message.includes('unknown set "nope"'))).toBe(true);
  const twice = parseCopy('## set quote-card\naltText: x\n## set quote-card\naltText: y\n', list, material.storyId, 'claude', kit);
  expect(twice.errors.some((e) => e.message.includes('duplicate section for set quote-card'))).toBe(true);
});

test('a shared edit re-versions inheriting variants and skips overriding ones', () => {
  const { root, material } = newStory();
  const plan = [
    '- text · email · plain · short email · a · set:mail',
    '- text · email · plain · second email · b · set:mail',
    '- text · email · plain · lone email · c',
  ].join('\n');
  const list = parsePlan(plan, material.storyId, 'claude', kit).items;
  const [a, b, c] = list;
  const build = (shared: string) => parseCopy([
    '## set mail',
    `subject: ${shared}`,
    '',
    `## ${a.jobId} · text · email`,
    'subject: ',
    'body: Hi there',
    '',
    `## ${b.jobId} · text · email`,
    'subject: Pinned subject',
    'body: Hello again',
    '',
    `## ${c.jobId} · text · email`,
    'subject: Lone subject',
    'body: Hello alone',
    '',
  ].join('\n'), list, material.storyId, 'claude', kit).specs;
  const first = assemble(root, build('Shared subject one'));
  const second = assemble(root, build('Shared subject two'));
  const by = (rows: ReturnType<typeof assemble>, id: string) => rows.find((r) => r.jobId === id)!;
  expect(by(first, a.jobId).hash).toBeTruthy();
  expect(by(second, a.jobId).hash).not.toBe(by(first, a.jobId).hash);
  expect(by(second, b.jobId).skipped).toBe('unchanged');
  expect(by(second, c.jobId).skipped).toBe('unchanged');
});

test('overriding a slot the kit locks is a BLOCK finding on that variant only', () => {
  const { material, storyText } = newStory();
  const locked = structuredClone(kit);
  for (const slot of locked.families.text.slots) if (slot.name === 'subject') slot.locked = true;
  const list = parsePlan([
    '- text · email · plain · short email · a · set:mail',
    '- text · email · plain · second email · b · set:mail',
  ].join('\n'), material.storyId, 'claude', locked).items;
  const [a, b] = list;
  const { specs, errors } = parseCopy([
    '## set mail', 'subject: Shared subject', '',
    `## ${a.jobId} · text · email`, 'subject: ', 'body: Hi there', '',
    `## ${b.jobId} · text · email`, 'subject: My own subject', 'body: Hello again', '',
  ].join('\n'), list, material.storyId, 'claude', locked);
  expect(errors).toEqual([]);
  const forA = checkSpec(specs.find((s) => s.jobId === a.jobId)!, material, locked, storyText);
  const forB = checkSpec(specs.find((s) => s.jobId === b.jobId)!, material, locked, storyText);
  expect(forA.filter((f) => f.sev === 'BLOCK')).toEqual([]);
  expect(forB.find((f) => f.sev === 'BLOCK')?.message).toContain('"subject" is locked by the kit');
  // Without the lock the same copy passes.
  const open = parseCopy('## set mail\nsubject: Shared subject\n\n' + `## ${b.jobId} · text · email\nsubject: My own subject\nbody: Hello again\n`, list, material.storyId, 'claude', kit).specs;
  expect(checkSpec(open.find((s) => s.jobId === b.jobId)!, material, kit, storyText).filter((f) => f.sev === 'BLOCK')).toEqual([]);
});

test('magnetize run reports which variants of a set got a new version', () => {
  const { root, storyId } = newStory();
  const dir = agentDir(root, storyId, 'claude');
  run(root, storyId, 'claude');
  writeFileSync(join(dir, 'plan.md'), [
    '- text · email · plain · first · a · set:mail',
    '- text · email · plain · second · b · set:mail',
  ].join('\n'));
  accept(root, storyId, 'claude');
  run(root, storyId, 'claude');
  const [a, b] = [`${storyId}-claude-01`, `${storyId}-claude-02`];
  const write = (shared: string) => writeFileSync(join(dir, 'copy.md'), [
    '## set mail', `subject: ${shared}`, '',
    `## ${a} · text · email`, 'subject: ', 'body: Hi there', '',
    `## ${b} · text · email`, 'subject: Pinned subject', 'body: Hello again', '',
  ].join('\n'));
  write('Shared one');
  expect(run(root, storyId, 'claude').out).toContain(`set mail: new version for ${a}, ${b}`);
  write('Shared two');
  expect(run(root, storyId, 'claude').out).toContain(`set mail: new version for ${a}; unchanged: ${b}`);
});

test('assembly updates slot provenance without changing the version hash', () => {
  const { root, storyId } = newStory();
  const [item] = parsePlan('- text · email · plain · first · a · set:mail', storyId, 'claude', kit).items;
  const build = (subject: string) => parseCopy([
    '## set mail', 'subject: Shared subject',
    `## ${item.jobId}`, `subject: ${subject}`, 'body: Hi there',
  ].join('\n'), [item], storyId, 'claude', kit).specs;
  const [first] = assemble(root, build(''));
  expect(first.hash).toBeTruthy();
  expect(readCurrent(root, item.jobId)).toMatchObject({
    set: 'mail', slotSources: { subject: 'linked', body: 'overridden' }, unchanged: false,
  });
  const [second] = assemble(root, build('Shared subject'));
  expect(second.hash).toBe(first.hash);
  expect(readCurrent(root, item.jobId)).toMatchObject({
    set: 'mail', slotSources: { subject: 'overridden', body: 'overridden' }, unchanged: true,
  });
});
