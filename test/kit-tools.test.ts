import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkKit, newKit } from '../src/kit-tools';
import { loadKit, KITS_DIR, resolveKitDir } from '../src/kit';
import { tempRoot } from './helpers';

test('the sample kit passes its own check', () => {
  expect(checkKit(join(KITS_DIR, 'sample'))).toEqual([]);
});

test('failed preparation publishes no kit and interrupted kits are reported', () => {
  const root = tempRoot();
  expect(() => newKit('acme', root, (staged) => { expect(statSync(staged).mode & 0o077).toBe(0); throw new Error('injected failure'); })).toThrow('injected failure');
  expect(existsSync(join(root, 'acme'))).toBe(false);
  mkdirSync(join(root, 'acme'));
  writeFileSync(join(root, 'acme', '.dialed-incomplete'), 'incomplete');
  expect(checkKit(join(root, 'acme'))).toEqual(['kit: initialization was interrupted; inspect or remove the incomplete brand kit before retrying']);
  expect(() => loadKit(join(root, 'acme'))).toThrow('initialization was interrupted');
});

test('copy failure preserves a marked incomplete kit without touching an existing kit', () => {
  const root = tempRoot(), destination = join(root, 'acme');
  let observedMarker = false;
  expect(() => newKit('acme', root, undefined, () => {
    observedMarker = existsSync(join(destination, '.dialed-incomplete'));
    writeFileSync(join(destination, 'partial'), 'partial');
    throw new Error('injected copy failure');
  })).toThrow('injected copy failure');
  expect(observedMarker).toBe(true);
  expect(existsSync(join(destination, '.dialed-incomplete'))).toBe(true);
  expect(existsSync(join(destination, 'partial'))).toBe(true);
  expect(statSync(destination).mode & 0o077).toBe(0);
  expect(checkKit(destination)[0]).toContain('initialization was interrupted');
  writeFileSync(join(destination, 'keep'), 'original');
  expect(() => newKit('acme', root, undefined, () => { throw new Error('must not copy'); })).toThrow('already exists');
  expect(existsSync(join(destination, 'keep'))).toBe(true);
});

test('a new kit has all four parts, and is never overwritten', () => {
  const kits = tempRoot();
  const dir = newKit('acme', kits);
  expect(checkKit(dir)).toEqual([]);
  expect(loadKit(dir).config.name).toBe('acme');
  expect(() => newKit('acme', kits)).toThrow('already exists');
  expect(() => newKit('../x', kits)).toThrow('kit names');
});

test('a new kit does not inherit the sample kit\'s own brand notes or logo concepts', () => {
  const dir = newKit('acme', tempRoot());
  expect(existsSync(join(dir, 'BRAND.md'))).toBe(false);
  expect(existsSync(join(dir, 'assets/concepts'))).toBe(false);
  expect(existsSync(join(dir, 'assets/logo.svg'))).toBe(true);
});

test('check names the missing part', () => {
  const dir = newKit('acme', tempRoot());
  writeFileSync(join(dir, 'playbooks/voice.md'), '  \n');
  expect(checkKit(dir)).toEqual(['playbooks: add at least one non-empty playbooks/*.md']);
  rmSync(join(dir, 'rules/claims.json'));
  expect(checkKit(dir)).toEqual(['rules: missing rules/claims.json']);
});

test('the only installed brand kit wins over the sample; two need a choice', () => {
  const kits = tempRoot();
  expect(resolveKitDir('', kits)).toBe(join(kits, 'sample'));
  newKit('acme', kits);
  expect(resolveKitDir('', kits)).toBe(join(kits, 'acme'));
  newKit('beta', kits);
  expect(() => resolveKitDir('', kits)).toThrow('DIALED_KIT');
  expect(resolveKitDir('beta', kits)).toBe(join(kits, 'beta'));
});
