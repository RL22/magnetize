import { afterEach, expect, test } from 'bun:test';
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendEvent, hashTree, readEvents, writeAtomic } from '../src/store';

const roots: string[] = [];

function workspace(): string {
  const dir = mkdtempSync(join(import.meta.dir, '.store-'));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test('writeAtomic leaves no .tmp', () => {
  const dir = join(workspace(), 'nested', 'parent');
  const path = join(dir, 'story.txt');
  writeAtomic(path, 'original');
  expect(readFileSync(path, 'utf8')).toBe('original');

  const replacement = Uint8Array.of(0, 255);
  writeAtomic(path, replacement);
  expect([...readFileSync(path)]).toEqual([...replacement]);
  expect(readdirSync(dir)).toEqual(['story.txt']);
});

test('hashTree stable across creation order', () => {
  const first = workspace();
  const second = workspace();
  for (const [dir, paths] of [[first, ['z', 'a/nested']], [second, ['a/nested', 'z']]] as const) {
    mkdirSync(join(dir, 'a'));
    for (const path of paths) writeFileSync(join(dir, path), path);
  }
  const hash = hashTree(first);
  expect(hash).toMatch(/^[a-f0-9]{16}$/);
  expect(hashTree(second)).toBe(hash);
  writeFileSync(join(second, 'z'), 'changed');
  expect(hashTree(second)).not.toBe(hash);
});

test('readEvents skips a torn last line', () => {
  const dir = join(workspace(), 'story');
  expect(readEvents(dir)).toEqual([]);
  const first = appendEvent(dir, { type: 'story.added', person: 'Reviewer' });
  const log = join(dir, 'events.jsonl');
  appendFileSync(log, '{"id":');
  expect(readEvents(dir)).toEqual([{ ...first, type: 'story.added', person: 'Reviewer', data: {} }]);

  const second = appendEvent(dir, { type: 'version.created', person: 'Reviewer', agent: 'codex', data: { hash: 'abc' } });
  expect(readFileSync(log, 'utf8')).toContain('{"id":\n');
  expect(readEvents(dir)).toEqual([
    { ...first, type: 'story.added', person: 'Reviewer', data: {} },
    { ...second, type: 'version.created', person: 'Reviewer', agent: 'codex', data: { hash: 'abc' } },
  ]);
});
