// A story scaffolded under one kit and later attached to another keeps stale hints in copy.md;
// those hints are what the writer trusts, so they must follow the story's current kit.
import { expect, test } from 'bun:test';
import { refreshSlotComments, scaffoldCopy } from '../src/copy';
import { scaffoldPlan } from '../src/plan';
import { slotsFor } from '../src/kit';
import { kit, newStory, planItems } from './helpers';

const story = newStory();
const items = planItems(story.material, scaffoldPlan(story.material, kit));
const scaffolded = scaffoldCopy(story.material, items, kit);
// An image-kind slot this kit's scaffold actually writes (the quote card's avatar).
const imageSlot = items
  .flatMap((i) => slotsFor(kit, i.family, i.layout, i.channel))
  .find((s) => s.kind === 'image')!.name;

test('refreshing restores a hint that names a key the kit does not ship', () => {
  const stale = new RegExp(`<!-- ${imageSlot}: [^>]*-->`);
  const corrupted = scaffolded.replace(stale, `<!-- ${imageSlot}: required · allowed: default:gone-key | default:other-key -->`);
  expect(corrupted).not.toBe(scaffolded);

  const { md, changed } = refreshSlotComments(corrupted, items, kit, story.material);
  expect(changed).toBe(1);
  expect(md).toBe(scaffolded);
  expect(md).not.toContain('gone-key');
});

test('a slot value is never rewritten, and a clean file reports no change', () => {
  const withValue = scaffolded.replace(new RegExp(`^${imageSlot}: .*$`, 'm'), `${imageSlot}: default:not-a-real-key`);
  expect(withValue).toContain('default:not-a-real-key');
  const { md, changed } = refreshSlotComments(withValue, items, kit, story.material);
  // The value stays exactly as written — only the check may reject it.
  expect(md).toContain(`${imageSlot}: default:not-a-real-key`);
  expect(changed).toBe(0);

  expect(refreshSlotComments(scaffolded, items, kit, story.material).changed).toBe(0);
});

test('a section that is not in the accepted plan is left alone', () => {
  const stray = `${scaffolded}\n## s-9-claude-99 · post-card · linkedin\n<!-- ${imageSlot}: required · allowed: default:gone-key -->\n${imageSlot}: default:gone-key\n`;
  const { md, changed } = refreshSlotComments(stray, items, kit, story.material);
  expect(changed).toBe(0);
  expect(md).toContain('default:gone-key');
});