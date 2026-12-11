import { afterAll, expect, test } from 'bun:test';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendEvent } from '../src/store';
import { storyDir } from '../src/source';
import { agentDir, run } from '../src/run';
import { readCurrent } from '../src/assemble';
import { closeBrowser } from '../src/preview';
import { exportStory } from '../src/export';
import { stats } from '../src/stats';
import { accept, fillCopy, newStory, tempRoot, writeAgentFile } from './helpers';

afterAll(closeBrowser);

const PKG = join(import.meta.dir, '..');
const CLI = join(PKG, 'src/cli.ts');

function cli(args: string[], env: Record<string, string> = {}) {
  const base = { ...process.env, ...env };
  if (!('DIALED_AGENT' in env)) delete base.DIALED_AGENT;
  const r = Bun.spawnSync(['bun', CLI, ...args], { env: base, cwd: env.CWD ?? PKG });
  return { exit: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

function built() {
  const story = newStory();
  const { root, storyId, material } = story;
  run(root, storyId, 'claude');
  accept(root, storyId, 'claude');
  run(root, storyId, 'claude');
  const copy = fillCopy(readFileSync(join(agentDir(root, storyId, 'claude'), 'copy.md'), 'utf8'), material);
  writeAgentFile(root, storyId, 'claude', 'copy.md', copy);
  run(root, storyId, 'claude');
  return story;
}

test('skill passes spec lint (name, description, references resolve)', () => {
  const dir = join(PKG, 'skills/magnetize');
  const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  const lines = skill.trimEnd().split('\n');
  expect(lines.length).toBeLessThanOrEqual(40);
  const front = /^---\n([\s\S]*?)\n---\n/.exec(skill)![1];
  const name = /^name:\s*(.+)$/m.exec(front)![1].trim();
  const description = /^description:\s*(.+)$/m.exec(front)![1].trim();
  expect(name).toBe('magnetize');
  expect(name).toMatch(/^[a-z0-9-]{1,64}$/);
  expect(description.length).toBeGreaterThan(20);
  expect(description.length).toBeLessThanOrEqual(1024);
  const refs = [...skill.matchAll(/\]\((references\/[^)#\s]+)\)/g)].map((m) => m[1]);
  for (const f of ['rules', 'linkedin-post', 'carousel', 'og-card', 'email']) expect(refs).toContain(`references/${f}.md`);
  for (const r of refs) expect(existsSync(join(dir, r))).toBe(true);
  expect(readFileSync(join(dir, 'references/rules.md'), 'utf8').trimEnd().split('\n').length).toBeLessThanOrEqual(80);
  for (const f of ['linkedin-post', 'carousel', 'og-card', 'email']) {
    expect(readFileSync(join(dir, `references/${f}.md`), 'utf8')).toStartWith('Read rules.md first');
  }
  const critic = readFileSync(join(PKG, 'agents/brand-critic.md'), 'utf8');
  expect(critic).toMatch(/^name: brand-critic$/m);
  expect(critic).toMatch(/^tools: Read$/m);
});

test('no CLI verb approves or exports', () => {
  for (const verb of ['approve', 'export', 'confirm', 'accept']) {
    const r = cli([verb]);
    expect(r.exit).toBe(2);
    expect(r.out + r.err).toMatch(/usage/i);
  }
  // A headless agent gets only run and candidate.
  expect(cli(['stats'], { DIALED_AGENT: 'claude', DIALED_ROOT: tempRoot() }).exit).not.toBe(0);
  expect(cli(['serve'], { DIALED_AGENT: 'claude', DIALED_ROOT: tempRoot() }).exit).not.toBe(0);
});

test('cli inbox, story add, run and pin', () => {
  const root = tempRoot();
  const env = { DIALED_ROOT: root };
  expect(cli([], env).out).toContain('Unofficial concept');
  const file = join(root, 'story.md');
  Bun.write(file, readFileSync(join(import.meta.dir, 'fixtures/stories/agency-a.md'), 'utf8'));
  const added = cli(['story', 'add', file], env);
  expect(added.exit).toBe(0);
  const id = /([a-z0-9]+-[0-9a-f]{6})/.exec(added.out)![1];
  expect(cli([], env).out).toContain(id);
  expect(cli(['run', id], env).out).toStartWith('wait:');
  const cwd = tempRoot();
  expect(cli(['pin', 'draft'], { ...env, CWD: cwd }).exit).toBe(0);
  const pinned = join(cwd, '.claude/commands/draft.md');
  expect(readFileSync(pinned, 'utf8')).toContain('/magnetize draft $ARGUMENTS');
  expect(cli(['pin', 'draft'], { ...env, CWD: cwd }).exit).toBe(1);
  expect(cli(['pin', 'approve'], { ...env, CWD: cwd }).exit).not.toBe(0);
});

test('export goes to temp HOME Downloads', async () => {
  const { root, storyId } = built();
  const jobs = readdirSync(join(root, 'jobs')).map((j) => readCurrent(root, j)!);
  const pick = [jobs.find((j) => j.family === 'post-card')!, jobs.find((j) => j.family === 'text')!];
  for (const j of pick) appendEvent(storyDir(root, storyId), { type: 'asset.approved', person: 'local', agent: j.agent, data: { jobId: j.jobId, hash: j.hash } });
  const home = tempRoot();
  const saved = process.env.HOME;
  process.env.HOME = home;
  try {
    const { dir, files } = await exportStory(root, storyId);
    expect(dir.startsWith(join(home, 'Downloads', storyId))).toBe(true);
    expect(files.some((f) => f.endsWith('.png'))).toBe(true);
    expect(files.some((f) => f.endsWith('.md'))).toBe(true);
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.assets.map((a: any) => a.jobId).sort()).toEqual(pick.map((j) => j.jobId).sort());
    expect(manifest.assets[0]).toHaveProperty('hash');
    expect(manifest.assets[0]).toHaveProperty('agent');
    expect(readFileSync(join(dir, files.find((f) => f.endsWith('.md'))!), 'utf8')).toContain(`utm_campaign=${storyId}`);
  } finally {
    process.env.HOME = saved;
  }
}, 60_000);

test('stats splits counts by agent', () => {
  const root = tempRoot();
  const { storyId } = newStory(root);
  const dir = storyDir(root, storyId);
  const trace = (agent: string, exits: number[]) => {
    const d = join(dir, 'agents', agent);
    mkdirSync(d, { recursive: true });
    for (const exit of exits) appendFileSync(join(d, 'trace.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), verb: 'run', exit })}\n`);
  };
  trace('claude', [0, 1, 1, 0]);
  trace('codex', [1, 0]);
  appendEvent(dir, { type: 'asset.approved', person: 'local', agent: 'claude', data: { jobId: 'a', hash: 'h1' } });
  appendEvent(dir, { type: 'asset.approved', person: 'local', agent: 'claude', data: { jobId: 'b', hash: 'h2' } });
  appendEvent(dir, { type: 'asset.approved', person: 'local', agent: 'codex', data: { jobId: 'c', hash: 'h3' } });
  const s = stats(root);
  const row = s.stories.find((r) => r.storyId === storyId)!;
  expect(row.approved).toBe(3);
  expect(row.agentCalls).toBe(6);
  expect(row.blockRounds).toBe(3);
  expect(row.minutes).not.toBeNull();
  expect(row.byAgent.claude).toEqual({ approved: 2, agentCalls: 4, blockRounds: 2 });
  expect(row.byAgent.codex).toEqual({ approved: 1, agentCalls: 2, blockRounds: 1 });
  expect(s.totals.approved).toBe(3);
});
