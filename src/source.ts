import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { extract, ground, normalize } from './engine/grounding.js';
import { appendEvent, readEvents, writeAtomic } from './store';

export type FactOffsets = { start: number; end: number };
type Grounded = ReturnType<typeof ground>['kept'];
export type NumberFact = Grounded['numbers'][number] & FactOffsets;
export type QuoteFact = Grounded['quotes'][number] & FactOffsets;
export type Fact = NumberFact | QuoteFact;
export type Person = { name: string; role: string };
export type Material = {
  storyId: string;
  prefix: string;
  numbers: NumberFact[];
  quotes: QuoteFact[];
  people: Person[];
  urls: string[];
};

export type StoryInput = { text: string; filename?: string };
export type StoryResult = { storyId: string; prefix: string; material: Material };
export type CandidateResult = { id?: string; reason?: 'not-found' };

export function storyDir(root: string, id: string): string {
  if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id) || id.trim() !== id) {
    throw new Error('Invalid story ID. Use lowercase letters, digits, and hyphens.');
  }
  return join(root, 'stories', id);
}

export function clean(raw: string): string {
  const prefix = /^[ \t]*(?:(?:\[\d{1,2}(?::\d{2}){1,2}\]|\(\d{1,2}(?::\d{2}){1,2}\)|\d{1,2}:\d{2}:\d{2}(?!\d))|(?:[A-Z][\p{L}'’.-]*(?:[ \t]+(?:[A-Z][\p{L}'’.-]*|\d+)){0,3}):(?!(?:\/\/)))[ \t]*/u;
  return raw.split(/\r\n|\r|\n/).map((line) => {
    while (prefix.test(line)) line = line.replace(prefix, '');
    return line;
  }).join('\n');
}

function storyPrefix(cleaned: string): string {
  const title = /^[ \t]*#{1,6}[ \t]+(.+)$/m.exec(cleaned)?.[1] ?? cleaned;
  const words = title.match(/[a-z]+/gi) ?? [];
  if (words.length >= 2) return words.slice(0, 5).map((word) => word[0]).join('').toUpperCase();
  const [first = ''] = words;
  return first.length >= 2 ? first.slice(0, 5).toUpperCase() : 'ST';
}

function readJson<T>(dir: string, name: string): T {
  return JSON.parse(readFileSync(join(dir, name), 'utf8'));
}

function writeJson(dir: string, name: string, data: object): void {
  writeAtomic(join(dir, name), JSON.stringify(data, null, 2) + '\n');
}

function withOffsets<T extends { text: string }>(fact: T, start: number): T & FactOffsets {
  return { ...fact, start, end: start + fact.text.length };
}

export function addStory(root: string, person: string, { text, filename }: StoryInput): StoryResult {
  if (/\.(?:vtt|srt|docx)$/i.test(filename ?? '') || text.trimStart().startsWith('WEBVTT')) {
    throw new Error('Transcript file import is planned for M1.5. Paste text or use Markdown.');
  }

  const cleaned = clean(text);
  const storyTxt = normalize(cleaned);
  const prefix = storyPrefix(cleaned);
  const digest = createHash('sha256').update(storyTxt).digest('hex').slice(0, 6);
  const storyId = [prefix.toLowerCase(), digest].join('-');
  const dir = storyDir(root, storyId);
  const path = join(dir, 'story.txt');

  if (existsSync(path) && readFileSync(path, 'utf8') !== storyTxt) {
    throw new Error('Story ID collision.');
  }
  const events = readEvents(dir);
  const confirmed = events.some(({ type }) => type === 'story.confirmed');
  if (confirmed || events.some(({ type }) => type === 'story.added')) {
    return { storyId, prefix, material: readMaterial(root, storyId) };
  }

  const { kept } = ground(storyTxt, extract(cleaned, prefix), prefix);
  const material: Material = {
    ...kept,
    storyId,
    prefix,
    numbers: kept.numbers.map((fact) => withOffsets(fact, storyTxt.indexOf(fact.context) + fact.context.indexOf(fact.text))),
    quotes: kept.quotes.map((fact) => withOffsets(fact, storyTxt.indexOf(fact.text))),
  };

  writeAtomic(path, storyTxt);
  writeJson(dir, 'kit.json', material);
  appendEvent(dir, { type: 'story.added', person });
  return { storyId, prefix, material };
}

export function readMaterial(root: string, storyId: string): Material {
  return readJson<Material>(storyDir(root, storyId), 'kit.json');
}

function nextId(prefix: string, kind: 'N' | 'Q', facts: Fact[]): string {
  const stem = prefix + '-' + kind;
  const highest = facts.reduce((max, { id }) => Math.max(max, Number(id.slice(stem.length))), 0);
  return stem + String(highest + 1).padStart(2, '0');
}

function boundedIndex(text: string, number: string): number {
  for (let i = text.indexOf(number); i !== -1; i = text.indexOf(number, i + 1)) {
    const before = text.slice(Math.max(0, i - 2), i);
    const after = text.slice(i + number.length, i + number.length + 2);
    if (!/[\p{L}\p{N}_]$|\d[.,]$/u.test(before) && !/^(?:\d|[.,]\d)/.test(after)) return i;
  }
  return -1;
}

export function addCandidate(root: string, storyId: string, text: string): CandidateResult {
  const dir = storyDir(root, storyId);
  if (isConfirmed(root, storyId)) throw new Error('Cannot add a candidate to a confirmed story.');

  const storyTxt = readFileSync(join(dir, 'story.txt'), 'utf8');
  const material = readMaterial(root, storyId);
  const normalized = normalize(text);
  const quoteText = normalize(normalized.replace(/^(["'])(.*)\1$/u, '$2'));
  const existing = material.numbers.find((fact) => fact.text === normalized)
    ?? material.quotes.find((fact) => fact.text === quoteText);
  if (existing) return { id: existing.id };

  // The extractor filters standalone list numerals and years. An explicit bare
  // number suggested by the reviewer can still be grounded as a number.
  const isNumber = /^\d+$/.test(normalized)
    || extract(normalized, material.prefix).numbers.some((fact) => fact.text === normalized);
  const candidate = isNumber ? normalized : quoteText;
  // A number must stand alone: never "5" out of "45", "1" out of "1,250" or "3" out of "3.5".
  const start = isNumber ? boundedIndex(storyTxt, candidate) : storyTxt.indexOf(candidate);
  if (start === -1 || (!isNumber && candidate.length < 15)) return { reason: 'not-found' };

  const candidates = isNumber ? { numbers: [{ text: candidate }] } : { quotes: [{ text: candidate }] };
  const { kept } = ground(storyTxt, candidates, material.prefix);
  const [number] = kept.numbers;
  const [quote] = kept.quotes;
  let id: string;
  if (number) {
    id = nextId(material.prefix, 'N', material.numbers);
    material.numbers.push(withOffsets({ ...number, id }, start));
  } else if (quote) {
    id = nextId(material.prefix, 'Q', material.quotes);
    material.quotes.push(withOffsets({ ...quote, id }, start));
  } else {
    return { reason: 'not-found' };
  }
  writeJson(dir, 'kit.json', material);
  return { id };
}

export function confirm(root: string, person: string, storyId: string): void {
  const dir = storyDir(root, storyId);
  readMaterial(root, storyId);
  appendEvent(dir, { type: 'story.confirmed', person });
}

export function isConfirmed(root: string, storyId: string): boolean {
  return readEvents(storyDir(root, storyId)).some(({ type }) => type === 'story.confirmed');
}
