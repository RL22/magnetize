import { afterEach, beforeAll, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cancel, cancelAll, commandFor, generate, status } from '../src/agents';
import { agentDir } from '../src/run';
import { newStory } from './helpers';

// Fake CLIs: append a marker to plan.md in cwd; "hang" mode also leaves a grandchild running.
beforeAll(() => {
  const bin = mkdtempSync(join(tmpdir(), 'magnetize-bin-'));
  for (const name of ['claude', 'codex']) {
    writeFileSync(join(bin, name), `#!/bin/sh
echo "<!-- $DIALED_AGENT -->" >> plan.md
if [ "$FAKE_MODE" = hang ]; then sleep 60 & echo $! > child.pid; wait; fi
`);
    chmodSync(join(bin, name), 0o755);
  }
  process.env.PATH = `${bin}:${process.env.PATH}`;
  process.env.DIALED_KILL_MS = '200';
});
afterEach(async () => {
  cancelAll();
  await until(() => !status().some((r) => r.state === 'running'));
  delete process.env.FAKE_MODE;
});

async function until(ok: () => boolean) {
  for (let i = 0; i < 250; i++) {
    if (ok()) return;
    await Bun.sleep(20);
  }
  throw new Error('timed out');
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const stateOf = (id: string) => status().find((r) => r.runId === id)!.state;

test('claude and codex on one story write to separate folders', async () => {
  const { root, storyId } = newStory();
  const runs = generate(root, storyId, ['claude', 'codex']);
  await until(() => runs.every((r) => stateOf(r.runId) === 'done'));
  for (const agent of ['claude', 'codex']) {
    expect(readFileSync(join(agentDir(root, storyId, agent), 'plan.md'), 'utf8')).toContain(`<!-- ${agent} -->`);
  }
});

test('4th generate queues while 3 run; cancel leaves no child process', async () => {
  process.env.FAKE_MODE = 'hang';
  const a = newStory();
  const b = newStory();
  const runs = [...generate(a.root, a.storyId, ['claude', 'codex']), ...generate(b.root, b.storyId, ['claude', 'codex'])];
  expect(runs.map((r) => stateOf(r.runId))).toEqual(['running', 'running', 'running', 'queued']);
  const pidFile = join(agentDir(a.root, a.storyId, 'claude'), 'child.pid');
  await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim() !== '');
  const grandchild = Number(readFileSync(pidFile, 'utf8'));
  cancel(runs[0].runId);
  expect(stateOf(runs[0].runId)).toBe('cancelled');
  await until(() => !alive(grandchild));
  await until(() => stateOf(runs[3].runId) === 'running');
  expect([runs[1], runs[2]].map((r) => stateOf(r.runId))).toEqual(['running', 'running']);
});

test('generate refuses an unconfirmed story', () => {
  const { root, storyId } = newStory(undefined, 'agency-a', false);
  expect(() => generate(root, storyId, ['claude'])).toThrow('confirm');
});

test('allowedTools has no approve/export', () => {
  const { root, storyId } = newStory();
  const { args } = commandFor('claude', root, storyId);
  const allowed = args[args.indexOf('--allowedTools') + 1];
  expect(allowed).not.toMatch(/approve|export|Bash\(\*|Bash,|(^|,)(Write|Edit|Read)(,|$)/);
  // run, candidate and the allowlisted loadout tools (confined by src/loadout.ts, not by this string).
  expect(allowed.match(/Bash\([^)]*\)/g)!.map((b) => b.replace(/^Bash\(bun .*cli\.ts /, '').replace(/:\*\)$/, ''))).toEqual(['run', 'candidate', 'tool']);
  // Codex is only ever started through the driver, which holds its sandbox settings.
  expect(commandFor('codex', root, storyId).args[0]).toEndWith('codex-driver.ts');
});
