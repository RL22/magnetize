import { afterEach, beforeEach, expect, test } from 'bun:test';
import { checkSpec } from '../src/check';
import { run } from '../src/run';
import { generate } from '../src/agents';
import { parseCopy, scaffoldCopy } from '../src/copy';
import { fillCopy, newStory, kit, planItems } from './helpers';

let saved: string | undefined;
beforeEach(() => { saved = process.env.DIALED_STRICT_CLAIMS; });
afterEach(() => { if (saved === undefined) delete process.env.DIALED_STRICT_CLAIMS; else process.env.DIALED_STRICT_CLAIMS = saved; });

function postWith(story: ReturnType<typeof newStory>, body: string) {
  const items = planItems(story.material, '- text · linkedin · plain · a · b');
  const md = fillCopy(scaffoldCopy(story.material, items, kit), story.material).replace(/^body: .*$/m, `body: ${body}`);
  return parseCopy(md, items, story.material.storyId, 'claude', kit).specs[0];
}

test('default mode: an ungrounded figure is a WARN, not a BLOCK', () => {
  delete process.env.DIALED_STRICT_CLAIMS;
  const story = newStory();
  const findings = checkSpec(postWith(story, 'Charting time fell by 50% in the pilot. Book a demo.'), story.material, kit, story.storyText);
  expect(findings.some((f) => f.message.includes('"50%" not in source'))).toBe(true);
  expect(findings.filter((f) => f.sev === 'BLOCK')).toEqual([]);
});

test('strict mode: the same figure BLOCKs', () => {
  process.env.DIALED_STRICT_CLAIMS = '1';
  const story = newStory();
  const findings = checkSpec(postWith(story, 'Charting time fell by 50% in the pilot. Book a demo.'), story.material, kit, story.storyText);
  expect(findings.some((f) => f.sev === 'BLOCK' && f.message.includes('"50%" not in source'))).toBe(true);
});

test('default mode: banned patterns and length still BLOCK', () => {
  delete process.env.DIALED_STRICT_CLAIMS;
  const story = newStory();
  const findings = checkSpec(postWith(story, 'x'.repeat(3100)), story.material, kit, story.storyText);
  expect(findings.some((f) => f.sev === 'BLOCK' && f.message.includes('limit'))).toBe(true);
});

test('default mode: run and generate need no confirmation; strict mode still waits', () => {
  const story = newStory(undefined, 'agency-a', false);
  process.env.DIALED_STRICT_CLAIMS = '1';
  expect(run(story.root, story.storyId, 'claude').out).toStartWith('wait:');
  expect(() => generate(story.root, story.storyId, ['claude'])).toThrow('confirm the story');
  delete process.env.DIALED_STRICT_CLAIMS;
  expect(run(story.root, story.storyId, 'claude').out).not.toStartWith('wait: the story is not confirmed');
});
