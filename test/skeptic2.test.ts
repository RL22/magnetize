// Regressions from the adversarial review after Task 9.
import { beforeAll, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendEvent } from '../src/store';
import { storyDir } from '../src/source';
import { parseCopy } from '../src/copy';
import { checkSpec } from '../src/check';
import { agentDir, run } from '../src/run';
import { readCurrent, sourceDir, verifyVersion } from '../src/assemble';
import { exportStory } from '../src/export';
import { cancel, cancelAll, generate, shutdownAgents, status } from '../src/agents';
import { accept, fillCopy, newStory, kit, planItems, tempRoot, writeAgentFile } from './helpers';

test.each([
  'Denials fell by a third.', 'Denials fell by two thirds.', 'Revenue grew tenfold.',
  'One nurse said `The tool saved my whole career`.',
])('%s → BLOCK', (body) => {
  const { material, storyText } = newStory();
  const items = planItems(material, '- text · linkedin · plain · a · b');
  const spec = parseCopy(`## ${items[0].jobId} · text · linkedin\nbody: ${body}`, items, material.storyId, 'claude', kit).specs[0];
  expect(checkSpec(spec, material, kit, storyText).some((f) => f.sev === 'BLOCK')).toBe(true);
});

function built() {
  const story = newStory();
  const { root, storyId, material } = story;
  run(root, storyId, 'claude');
  accept(root, storyId, 'claude');
  run(root, storyId, 'claude');
  const copy = fillCopy(readFileSync(`${agentDir(root, storyId, 'claude')}/copy.md`, 'utf8'), material)
    .replace(/^body: .*$/m, `body: Read the story at ${kit.config.homeUrl} and book a demo.`);
  writeAgentFile(root, storyId, 'claude', 'copy.md', copy);
  run(root, storyId, 'claude');
  const job = (n: string) => readCurrent(root, `${storyId}-claude-${n}`)!;
  const approve = (n: string) => appendEvent(storyDir(root, storyId), { type: 'asset.approved', person: 't', agent: 'claude', data: { jobId: job(n).jobId, hash: job(n).hash } });
  return { ...story, job, approve };
}

test('re-export removes files that are no longer approved, and tags body links', async () => {
  const { root, storyId, job, approve } = built();
  const out = join(tempRoot(), 'out');
  approve('06');
  approve('07');
  await exportStory(root, storyId, out);
  const body = readFileSync(join(out, `${job('06').jobId}-text.md`), 'utf8');
  expect(body).toContain(`${kit.config.homeUrl}/?utm_source=linkedin`);
  expect(body.split(new URL(kit.config.homeUrl).host)).toHaveLength(2);
  writeFileSync(join(out, 'my-notes.txt'), 'keep');
  appendEvent(storyDir(root, storyId), { type: 'changes.requested', person: 't', agent: 'claude', data: { jobId: job('07').jobId, hash: job('07').hash } });
  await exportStory(root, storyId, out);
  expect(readdirSync(out).sort()).toEqual(['manifest.json', 'my-notes.txt', `${job('06').jobId}-text.md`].sort());
});

test('a version edited on disk is refused', async () => {
  const { root, storyId, job, approve } = built();
  const { jobId, hash } = job('06');
  expect(() => verifyVersion(root, jobId, hash!)).not.toThrow();
  approve('06');
  const path = join(sourceDir(root, jobId, hash!), 'resolved.json');
  writeFileSync(path, readFileSync(path, 'utf8').replace('Read the story', 'Denials fell by 99%'));
  expect(exportStory(root, storyId, join(tempRoot(), 'out'))).rejects.toThrow('changed on disk');
});

beforeAll(() => {
  const bin = mkdtempSync(join(tmpdir(), 'dialed-stubborn-'));
  for (const name of ['claude', 'codex']) {
    // Ignores SIGTERM, like a CLI that is slow to wind down.
    writeFileSync(join(bin, name), '#!/bin/sh\ntrap "" TERM\necho $$ >> pids\nsleep 60 &\nwait\n');
    chmodSync(join(bin, name), 0o755);
  }
  process.env.PATH = `${bin}:${process.env.PATH}`;
});

test('a cancelled run holds its slot until it exits, and shutdown leaves nothing alive', async () => {
  process.env.DIALED_KILL_MS = '600';
  const a = newStory();
  const b = newStory();
  const runs = [...generate(a.root, a.storyId, ['claude', 'codex']), ...generate(b.root, b.storyId, ['claude'])];
  const pids = join(agentDir(a.root, a.storyId, 'claude'), 'pids');
  while (!existsSync(pids)) await Bun.sleep(20);
  await Bun.sleep(100);
  cancel(runs[0].runId);
  const [again] = generate(a.root, a.storyId, ['claude']);
  const [other] = generate(b.root, b.storyId, ['codex']);
  const state = (id: string) => status().find((r) => r.runId === id)!.state;
  expect([again, other].map((r) => state(r.runId))).toEqual(['queued', 'queued']);
  await Bun.sleep(1200);
  expect(state(again.runId)).toBe('running');
  const all = () => readFileSync(pids, 'utf8').trim().split('\n').map(Number);
  await shutdownAgents();
  for (const pid of all()) expect(() => process.kill(pid, 0)).toThrow();
  cancelAll();
}, 20_000);
