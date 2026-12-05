import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { addCandidate, addStory, clean, confirm, isConfirmed, readMaterial, storyDir } from '../src/source';
import { readEvents } from '../src/store';

const fixtures = ['agency-a', 'agency-b', 'agency-c'].map((agency) =>
  readFileSync(join(import.meta.dir, 'fixtures', 'stories', agency + '.md'), 'utf8'),
);
const roots: string[] = [];

function workspace(): string {
  const root = mkdtempSync(join(import.meta.dir, '.story-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test('story.txt has no speaker labels/timestamps', () => {
  expect(clean('[00:02:15] DANA: First\r\nDana Ruiz: 00:02:15 Second\n(2:15) Interviewer: Third'))
    .toBe('First\nSecond\nThird');
  const root = workspace();
  const { storyId, prefix } = addStory(root, 'Reviewer', { text: fixtures[0] });
  const canonical = readFileSync(join(storyDir(root, storyId), 'story.txt'), 'utf8');
  expect(canonical).not.toMatch(/[\r\n]|\d{2}:\d{2}|\b(?:Dana Vale|DANA|INTERVIEWER):/);
  expect(canonical).toContain('"We wanted a quieter handoff... one the whole team could follow."');
  expect(storyId).toBe(prefix.toLowerCase() + '-' + createHash('sha256').update(canonical).digest('hex').slice(0, 6));
});

test("every fact's start/end slices story.txt to its text", () => {
  const root = workspace();
  const prefixes = new Set<string>();
  for (const text of fixtures) {
    const { storyId, prefix, material } = addStory(root, 'Reviewer', { text });
    prefixes.add(prefix);
    expect(prefix).toMatch(/^[A-Z]{2,5}$/);
    const canonical = readFileSync(join(storyDir(root, storyId), 'story.txt'), 'utf8');
    expect(material.numbers.length).toBeGreaterThanOrEqual(3);
    expect(material.quotes.length).toBeGreaterThanOrEqual(3);
    expect(material.people).toHaveLength(1);
    for (const fact of [...material.numbers, ...material.quotes]) {
      expect(fact.start).toBeGreaterThanOrEqual(0);
      expect(canonical.slice(fact.start, fact.end)).toBe(fact.text);
    }
    for (const number of material.numbers) {
      expect(number.start).toBe(canonical.indexOf(number.context) + number.context.indexOf(number.text));
    }
    expect(readMaterial(root, storyId)).toEqual(material);
  }
  expect(prefixes.size).toBe(3);
});

test('.vtt rejected with "M1.5"', () => {
  const root = workspace();
  expect(() => addStory(root, 'Reviewer', { text: 'Caption text', filename: 'captions.VTT' })).toThrow('M1.5');
  expect(() => addStory(root, 'Reviewer', { text: '\uFEFFWEBVTT\n\nCaption text' })).toThrow('M1.5');
});

test('confirm records one event and marks the story confirmed', () => {
  const root = workspace();
  const { storyId } = addStory(root, 'Reviewer', { text: 'Redacted for a synthetic test.' });
  const dir = storyDir(root, storyId);
  expect(isConfirmed(root, storyId)).toBe(false);
  confirm(root, 'Reviewer', storyId);
  expect(isConfirmed(root, storyId)).toBe(true);
  expect(readEvents(dir).map(({ type }) => type)).toEqual(['story.added', 'story.confirmed']);
});

test('addCandidate grounds exact text and preserves IDs through confirmation and re-add', () => {
  const root = workspace();
  const raw = fixtures[0];
  const { storyId, prefix, material } = addStory(root, 'Reviewer', { text: raw });
  const quote = 'We kept the old checklist beside the new one.';
  const number = addCandidate(root, storyId, ' 12 ');
  expect(number).toEqual({ id: prefix + '-N04' });
  expect(addCandidate(root, storyId, '“' + quote + '”')).toEqual({ id: prefix + '-Q04' });
  expect(addCandidate(root, storyId, material.quotes[0].text)).toEqual({ id: material.quotes[0].id });
  expect(addCandidate(root, storyId, 'no such sentence in this story')).toEqual({ reason: 'not-found' });
  expect(addCandidate(root, storyId, 'old checklist')).toEqual({ reason: 'not-found' });

  const edited = readMaterial(root, storyId);
  expect(edited.numbers.slice(0, -1)).toEqual(material.numbers);
  expect(edited.quotes.slice(0, -1)).toEqual(material.quotes);
  const canonical = readFileSync(join(storyDir(root, storyId), 'story.txt'), 'utf8');
  for (const fact of [...edited.numbers, ...edited.quotes]) {
    expect(canonical.slice(fact.start, fact.end)).toBe(fact.text);
  }
  confirm(root, 'Reviewer', storyId);
  expect(() => addCandidate(root, storyId, quote)).toThrow(/confirmed/i);
  expect(addStory(root, 'Another reviewer', { text: raw }).material).toEqual(edited);
  expect(readEvents(storyDir(root, storyId)).map(({ type }) => type)).toEqual(['story.added', 'story.confirmed']);
});

test('story APIs reject invalid IDs', () => {
  const root = workspace();
  const id = '../other';
  expect(() => storyDir(root, id)).toThrow(/story id/i);
  expect(() => readMaterial(root, id)).toThrow(/story id/i);
  expect(() => isConfirmed(root, id)).toThrow(/story id/i);
  expect(() => confirm(root, 'Reviewer', id)).toThrow(/story id/i);
  expect(() => addCandidate(root, id, 'candidate')).toThrow(/story id/i);
});
