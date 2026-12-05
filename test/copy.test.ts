import { expect, test } from 'bun:test';
import { parsePlan, scaffoldPlan } from '../src/plan';
import { parseCopy, scaffoldCopy } from '../src/copy';
import { fillCopy, newStory, kit, planItems } from './helpers';

test('parsePlan rejects unknown family with allowed values', () => {
  const { errors, items } = parsePlan('- billboard · web · page · a · b\n', 'x-1', 'claude', kit);
  expect(items).toHaveLength(0);
  expect(errors[0].message).toContain('allowed: post-card, carousel, og-card, text');
});

test('scaffoldPlan suggests 8 assets that all validate', () => {
  const { material } = newStory();
  const { items, errors } = parsePlan(scaffoldPlan(material, kit), material.storyId, 'claude', kit);
  expect(errors).toEqual([]);
  expect(items).toHaveLength(8);
  expect(items[0].jobId).toBe(`${material.storyId}-claude-01`);
});

test('scaffoldCopy has one section per plan item, listing allowed IDs', () => {
  const { material } = newStory();
  const items = planItems(material, scaffoldPlan(material, kit));
  const md = scaffoldCopy(material, items, kit);
  expect(md.match(/^## /gm)).toHaveLength(items.length);
  expect(md).toContain(material.quotes[0].id);
});

test('parseCopy keeps line numbers across comments and reads multi-line slots', () => {
  const { material } = newStory();
  const items = planItems(material, '- text · email · plain · a · b');
  const md = `<!-- two\nlines -->\n## ${items[0].jobId} · text · email\nsubject: Hello\nbody:\nFirst line.\n\nSecond line.\n`;
  const { specs, errors } = parseCopy(md, items, material.storyId, 'claude', kit);
  expect(errors).toEqual([]);
  expect(specs[0].slots.body).toBe('First line.\n\nSecond line.');
  expect(specs[0].lines.subject).toBe(4);
  expect(specs[0].lines.body).toBe(6);
});

test('fillCopy fixture parses cleanly', () => {
  const { material } = newStory();
  const items = planItems(material, scaffoldPlan(material, kit));
  expect(parseCopy(fillCopy(scaffoldCopy(material, items, kit), material), items, material.storyId, 'claude', kit).errors).toEqual([]);
});
