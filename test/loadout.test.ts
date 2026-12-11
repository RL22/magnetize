import { expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { doctor, formatDoctor, loadLoadout, sandboxStatus, runTool, spawnConfined, type Loadout } from '../src/loadout';
import { tempRoot } from './helpers';

const base = { tier: 'heavy', kind: 'bin', install: 'brew install x', purpose: 'test' } as const;
const fake: Loadout = {
  limits: { timeoutSeconds: 5, maxOutputBytes: 50 },
  tools: [
    { ...base, id: 'cat', cmd: 'cat', agent: true },
    { ...base, id: 'echo', cmd: 'echo', agent: true },
    { ...base, id: 'sleeper', cmd: 'sleep', agent: true },
    { ...base, id: 'env', cmd: 'env', agent: true },
    { ...base, id: 'ls', cmd: 'ls', agent: false },
    { ...base, id: 'nothere', cmd: 'definitely-not-a-real-tool', agent: true },
    { ...base, id: 'maconly', cmd: 'cat', agent: true, platforms: ['plan9-mips'] },
  ],
};
const dirs = () => { const root = tempRoot(); const work = join(root, 'work'); const other = join(root, 'other'); mkdirSync(work); mkdirSync(other); return { root, work, other }; };

// runTool and spawnConfined fail closed, so tests that spawn through the OS sandbox only run where
// its helper stack exists (seatbelt on macOS, bubblewrap on Linux) and is not disabled for dev.
const sandboxActive = process.env.DIALED_NO_SANDBOX !== '1' && sandboxStatus().ok;

test('loadout.json is valid, unique, and only binaries are agent-allowed', () => {
  const l = loadLoadout();
  expect(l.tools.length).toBeGreaterThan(10);
  expect(l.tools.filter((t) => t.agent).every((t) => t.kind === 'bin')).toBe(true);
  expect(l.tools.some((t) => t.tier === 'core' && !t.agent)).toBe(true);
  expect(doctor(l).length).toBeGreaterThan(0);
});

test.skipIf(!sandboxActive)('an allowed tool runs on a file inside its folder, with no shell', async () => {
  const { work } = dirs();
  writeFileSync(join(work, 'a.txt'), 'hello');
  const r = await runTool('cat', ['a.txt'], { cwd: work, allowed: [work], loadout: fake });
  expect(r).toMatchObject({ code: 0, stdout: 'hello' });
  const e = await runTool('echo', ['$HOME; rm -rf /'], { cwd: work, allowed: [work], loadout: fake });
  expect(e.stdout.trim()).toBe('$HOME; rm -rf /');
});

test('unknown, non-agent, missing and wrong-platform tools are refused', async () => {
  const { work } = dirs();
  const o = { cwd: work, allowed: [work], loadout: fake };
  await expect(runTool('rm', [], o)).rejects.toThrow('unknown tool');
  await expect(runTool('ls', [], o)).rejects.toThrow('not allowed for agents');
  await expect(runTool('nothere', [], o)).rejects.toThrow('not installed');
  await expect(runTool('maconly', [], o)).rejects.toThrow('not available');
});

test('paths outside the allowed folders are refused, including ../ and symlinks', async () => {
  const { work, other } = dirs();
  writeFileSync(join(other, 'secret.txt'), 'no');
  symlinkSync(other, join(work, 'link'));
  const o = { cwd: work, allowed: [work], loadout: fake };
  await expect(runTool('cat', [join(other, 'secret.txt')], o)).rejects.toThrow('outside');
  await expect(runTool('cat', ['../other/secret.txt'], o)).rejects.toThrow('outside');
  await expect(runTool('cat', ['link/secret.txt'], o)).rejects.toThrow('outside');
  await expect(runTool('cat', ['/etc/passwd'], o)).rejects.toThrow('outside');
});

test('network arguments are refused', async () => {
  const { work } = dirs();
  await expect(runTool('cat', ['https://example.com/x'], { cwd: work, allowed: [work], loadout: fake })).rejects.toThrow('network');
});

test.skipIf(!sandboxActive)('secrets are not inherited, output is capped, and slow tools are killed', async () => {
  const { work } = dirs();
  process.env.DIALED_TEST_SECRET = 'hunter2';
  const e = await runTool('env', [], { cwd: work, allowed: [work], loadout: fake });
  expect(e.stdout).not.toContain('hunter2');
  const long = await runTool('echo', ['x'.repeat(500)], { cwd: work, allowed: [work], loadout: fake });
  expect(long.stdout).toContain('[output cut]');
  const t0 = Date.now();
  const s = await runTool('sleeper', ['30'], { cwd: work, allowed: [work], loadout: { ...fake, limits: { timeoutSeconds: 1, maxOutputBytes: 50 } } });
  expect(Date.now() - t0).toBeLessThan(5000);
  expect(s.code).not.toBe(0);
});

// The OS sandbox is the boundary; path checks are only the first layer. These run `sh -c` straight through it.
test.skipIf(!sandboxActive)('the OS sandbox blocks home reads, writes outside the folder, and the network', async () => {
  const { work, other } = dirs();
  writeFileSync(join(work, 'a.txt'), 'hi');
  const o = { cwd: work, allowed: [work], env: { PATH: process.env.PATH!, HOME: work, TMPDIR: work }, loadout: fake };
  const sh = (cmd: string) => spawnConfined('/bin/sh', ['-c', cmd], o);
  expect((await sh('cat a.txt')).stdout).toBe('hi');
  expect((await sh('echo y > w.txt && cat w.txt')).stdout.trim()).toBe('y');
  const home = await sh('ls ~/.ssh /Users 2>&1; echo $?');
  expect(home.stdout + home.stderr).toMatch(/not permitted|denied/i);
  const out = await sh(`echo y > ${join(other, 'w.txt')}`);
  expect(out.code).not.toBe(0);
  const net = await sh('curl -sS -m 8 -o /dev/null -w %{http_code} https://example.com');
  expect(net.stdout).not.toBe('200');
  expect(net.code).not.toBe(0);
});

test('DIALED_NO_SANDBOX=1 is the only way to run unconfined', async () => {
  const { work, other } = dirs();
  const o = { cwd: work, allowed: [work], env: { PATH: process.env.PATH!, HOME: work, TMPDIR: work }, loadout: fake };
  process.env.DIALED_NO_SANDBOX = '1';
  try { expect((await spawnConfined('/bin/sh', ['-c', `echo y > ${join(other, 'w.txt')}`], o)).code).toBe(0); }
  finally { delete process.env.DIALED_NO_SANDBOX; }
});

test('doctor reports the sandbox first, and says what is missing', () => {
  const s = sandboxStatus();
  expect(typeof s.ok).toBe('boolean');
  expect(formatDoctor([], { ok: false, note: 'bwrap missing' })).toBe('MISSING sandbox bwrap missing');
  expect(formatDoctor([], { ok: true, note: 'ready' }).startsWith('ok      sandbox')).toBe(true);
});
