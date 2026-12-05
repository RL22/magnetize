import { expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isLinked, pickReviewer, probeProviders } from '../src/reviewer-detect';
import type { Runner } from '../src/reviewer-detect';
import type { Probe, Provider } from '../src/reviewer-types';

function binDir(names: Provider[]): string {
  const d = mkdtempSync(join(tmpdir(), 'bin-'));
  for (const n of names) {
    writeFileSync(join(d, n), '#!/bin/sh\n');
    chmodSync(join(d, n), 0o755);
  }
  return d;
}
const by = (ps: Probe[], p: Provider) => ps.find((x) => x.provider === p)!;
const fake = (out: Partial<Record<Provider, { code: number; stdout: string }>>): Runner => async (cmd) => out[cmd[0] as Provider] ?? { code: 1, stdout: '' };

test('not installed -> install', async () => {
  const ps = await probeProviders({ PATH: binDir([]) }, fake({}));
  expect(ps.map((p) => p.action)).toEqual(['install', 'install', 'install']);
  expect(by(ps, 'codex').installed).toBe(false);
});

test('signed out -> sign-in', async () => {
  const env = { PATH: binDir(['codex', 'claude']) };
  const ps = await probeProviders(env, fake({ codex: { code: 1, stdout: 'Not logged in' }, claude: { code: 1, stdout: '{"loggedIn":false}' } }));
  expect(by(ps, 'codex').action).toBe('sign-in');
  expect(by(ps, 'claude').action).toBe('sign-in');
});

test('subscription', async () => {
  const env = { PATH: binDir(['codex', 'claude']) };
  const ps = await probeProviders(env, fake({ codex: { code: 0, stdout: 'Logged in using ChatGPT' }, claude: { code: 0, stdout: '{"loggedIn":true,"authMethod":"claude.ai"}' } }));
  expect(by(ps, 'codex')).toMatchObject({ signedIn: true, billing: 'subscription', action: 'ready', note: 'ChatGPT is signed in; reviews use your subscription.' });
  expect(by(ps, 'claude').billing).toBe('subscription');
});

test('api-key from status and from env, with a warning', async () => {
  const env = { PATH: binDir(['codex', 'claude']), ANTHROPIC_API_KEY: 'sk-secret-123' };
  const ps = await probeProviders(env, fake({ codex: { code: 0, stdout: 'Logged in using an API key' }, claude: { code: 0, stdout: '{"loggedIn":true,"authMethod":"claude.ai"}' } }));
  expect(by(ps, 'codex').billing).toBe('api-key');
  expect(by(ps, 'claude').billing).toBe('api-key');
  expect(by(ps, 'claude').note).toContain('billed');
});

test('agy with no usable status output: unknown but ready', async () => {
  const ps = await probeProviders({ PATH: binDir(['agy']) }, fake({}));
  expect(by(ps, 'agy')).toMatchObject({ installed: true, signedIn: 'unknown', billing: 'unknown', action: 'ready' });
});

test('agy signed in: usage prints quota lines', async () => {
  const ps = await probeProviders({ PATH: binDir(['agy']) }, fake({ agy: { code: 0, stdout: 'Gemini Models\tFive Hour Limit Remaining\t95%' } }));
  expect(by(ps, 'agy')).toMatchObject({ installed: true, signedIn: true, billing: 'subscription', action: 'ready' });
});

test('garbage status output leaves sign-in unknown', async () => {
  const ps = await probeProviders({ PATH: binDir(['claude']) }, fake({ claude: { code: 0, stdout: 'garbage' } }));
  expect(by(ps, 'claude')).toMatchObject({ signedIn: 'unknown', action: 'ready' });
});

test('env key names only, never values; runner gets scrubbed env', async () => {
  const secrets = ['sk-aaa-111', 'or-bbb-222', 'fal-ccc-333', 'g-ddd-444'];
  const env = { PATH: binDir(['codex']), OPENAI_API_KEY: secrets[0], OPENROUTER_API_KEY: secrets[1], FAL_KEY: secrets[2], GEMINI_API_KEY: secrets[3], NVIDIA_API_KEY: '' };
  let seen: Record<string, string> = {};
  const run: Runner = async (_c, e) => ((seen = e), { code: 0, stdout: 'Logged in using ChatGPT' });
  const ps = await probeProviders(env, run);
  const json = JSON.stringify(ps);
  for (const s of secrets) expect(json).not.toContain(s);
  expect([...ps[0]!.envKeys].sort()).toEqual(['FAL_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY']);
  expect(Object.keys(seen)).not.toContain('OPENAI_API_KEY');
});

const probe = (provider: Provider, action: Probe['action']): Probe => ({ provider, installed: action !== 'install', signedIn: action === 'ready', billing: 'unknown', envKeys: [], action, note: '' });
const all = (a: Record<Provider, Probe['action']>) => (['claude', 'codex', 'agy'] as const).map((p) => probe(p, a[p]));

test('pairing table', () => {
  const R = 'ready', I = 'install';
  expect(pickReviewer('claude', all({ claude: R, codex: R, agy: R }))?.reviewer).toBe('codex');
  expect(pickReviewer('codex', all({ claude: R, codex: R, agy: R }))?.reviewer).toBe('claude');
  expect(pickReviewer('claude', all({ claude: R, codex: I, agy: R }))?.reviewer).toBe('agy');
  expect(pickReviewer('codex', all({ claude: 'sign-in', codex: R, agy: R }))?.reviewer).toBe('agy');
  expect(pickReviewer('agy', all({ claude: R, codex: R, agy: R }))?.reviewer).toBe('codex');
  expect(pickReviewer('agy', all({ claude: R, codex: I, agy: R }))?.reviewer).toBe('claude');
  const same = pickReviewer('claude', all({ claude: R, codex: I, agy: I }));
  expect(same).toEqual({ reviewer: 'claude', sameProvider: true, reason: 'only one account linked; fresh session' });
  expect(pickReviewer('claude', all({ claude: 'sign-in', codex: I, agy: I }))).toBeNull();
  expect(pickReviewer('claude', [])).toBeNull();
  expect(pickReviewer('claude', all({ claude: R, codex: R, agy: I }))?.sameProvider).toBe(false);
});

test('API-key billing is not linked and is never picked automatically', () => {
  const keyed = (provider: Provider): Probe => ({ ...probe(provider, 'ready'), billing: 'api-key' });
  expect(isLinked(keyed('codex'))).toBe(false);
  expect(isLinked(probe('codex', 'ready'))).toBe(true);
  const ps = [probe('claude', 'ready'), keyed('codex'), probe('agy', 'install')];
  expect(pickReviewer('claude', ps)).toEqual({ reviewer: 'claude', sameProvider: true, reason: 'only one account linked; fresh session' });
  expect(pickReviewer('claude', [keyed('claude'), keyed('codex')])).toBeNull();
  expect(pickReviewer('claude', [{ ...probe('claude', 'ready'), signedIn: 'unknown' }])).toBeNull();
});
