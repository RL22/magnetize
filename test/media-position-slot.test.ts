// A media focal point is coordinates, not copy: the slot must exist (the editor writes it) and
// must not be read as unsourced percentages.
import { expect, test } from 'bun:test';
import { checkSpec } from '../src/check';
import type { AssetSpec } from '../src/copy';
import { loadKit, sizeFor } from '../src/kit';
import { kit, newStory } from './helpers';

const story = newStory();

function specWith(slots: Record<string, string>): AssetSpec {
  const mediaKit = loadKit(kit.dir);
  return {
    jobId: 's-1-claude-01', storyId: story.material.storyId, agent: 'claude',
    family: 'post-card', channel: 'linkedin', layout: 'product-stat',
    size: sizeFor(mediaKit.families['post-card'], 'product-stat', 'linkedin') ?? { width: 1080, height: 1350 },
    slots, lines: {}, line: 1,
  };
}

const base = () => ({
  headline: 'A calmer handoff for the whole team',
  image: 'default:lifestyle-1',
  altText: 'Card showing a home health team reviewing a chart.',
  link: kit.config.homeUrl,
});

test('mediaPosition is a slot every image layout accepts', () => {
  const names = loadKit(kit.dir).families['post-card'].slots.map((s) => s.name);
  expect(names).toContain('mediaPosition');
  const findings = checkSpec(specWith({ ...base(), mediaPosition: '50% 30%' }), story.material, loadKit(kit.dir), story.storyText);
  expect(findings.filter((f) => f.sev === 'BLOCK')).toEqual([]);
  // Coordinates must not be read as unsourced figures.
  expect(findings.filter((f) => /not in source|R-NUM|R-SRC/.test(f.message))).toEqual([]);
});

test('a malformed focal point is refused with a usable message', () => {
  const findings = checkSpec(specWith({ ...base(), mediaPosition: 'centre' }), story.material, loadKit(kit.dir), story.storyText);
  const block = findings.find((f) => f.slot === 'mediaPosition' && f.sev === 'BLOCK');
  expect(block?.message).toContain('is not a focal point');
});