// Codex must never be able to write the data folder: the driver runs `magnetize run` and hands Codex copies.
import { beforeAll, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { codexArgs } from '../src/codex-driver';
import { agentDir, run, unreadFeedback } from '../src/run';
import { storyDir } from '../src/source';
import { newStory } from './helpers';

const DRIVER = resolve(import.meta.dir, '../src/codex-driver.ts');
let bin: string;
beforeAll(() => {
  bin = mkdtempSync(join(tmpdir(), 'magnetize-codex-bin-'));
  writeFileSync(join(bin, 'codex'), `#!/bin/sh
pwd -P > "$SEEN"
ls -A >> "$SEEN"
case "$FAKE_MODE" in
  symlink) rm plan.md; ln -s "$TARGET" plan.md ;;
  hardlink) rm plan.md; ln "$TARGET" plan.md ;;
  huge) head -c 300000 /dev/zero > plan.md ;;
  remove) rm plan.md ;;
  swapdir) mv "$PWD" "$PWD.moved"; ln -s "$OUTSIDE" "$PWD" ;;
  hang) sleep 60 ;;
  fail) echo "<!-- half done -->" >> plan.md; exit 3 ;;
  *) echo "<!-- edited by codex -->" >> plan.md; echo stray > extra.txt ;;
esac
`);
  chmodSync(join(bin, 'codex'), 0o755);
});

function drive(mode = '') {
  const story = newStory();
  const seen = join(mkdtempSync(join(tmpdir(), 'magnetize-seen-')), 'seen');
  const material = join(storyDir(story.root, story.storyId), 'kit.json');
  const result = spawnSync(process.execPath, [DRIVER, story.root, story.storyId], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SEEN: seen, TARGET: material, FAKE_MODE: mode },
  });
  const [cwd, ...files] = readFileSync(seen, 'utf8').trim().split('\n');
  const dir = agentDir(story.root, story.storyId, 'codex');
  return { ...story, result, cwd, files, dir, plan: readFileSync(join(dir, 'plan.md'), 'utf8') };
}

test('codex works on copies outside the data folder and only plan.md comes back', () => {
  const d = drive();
  expect(d.result.status).toBe(0);
  expect(d.cwd.startsWith(realpathSync(d.root))).toBe(false);
  expect(d.files).toEqual(['plan.md']);
  expect(d.plan).toContain('edited by codex');
  expect(existsSync(join(d.dir, 'extra.txt'))).toBe(false);
  expect(existsSync(d.cwd)).toBe(false);
  expect(d.result.stdout).toContain('wait:');
});

test.each(['symlink', 'hardlink', 'huge', 'remove', 'fail'])('a %s result is not copied back', (mode) => {
  const d = drive(mode);
  expect(d.result.status).toBe(1);
  expect(d.plan).toContain('- ');
  expect(d.plan).not.toContain('half done');
  expect(d.plan).not.toContain('"storyId"');
  expect(d.plan.length).toBeLessThan(100_000);
});

test('codex is launched with only its scratch folder writable and no user tools', () => {
  const args = codexArgs('prompt');
  const joined = args.join(' ');
  expect(args).not.toContain('--add-dir');
  for (const needed of [
    '--sandbox workspace-write', '--ignore-user-config', '--ignore-rules',
    'sandbox_workspace_write.writable_roots=[]', 'sandbox_workspace_write.exclude_slash_tmp=true',
    'sandbox_workspace_write.exclude_tmpdir_env_var=true', 'sandbox_workspace_write.network_access=false',
    'web_search="disabled"', '--disable hooks', '--disable plugins', '--disable apps',
    '--disable browser_use', '--disable computer_use', '--disable multi_agent',
  ]) expect(joined).toContain(needed);
});

const env = (extra: Record<string, string>) => ({ ...process.env, PATH: `${bin}:${process.env.PATH}`, ...extra });
const seenFile = () => join(mkdtempSync(join(tmpdir(), 'magnetize-seen-')), 'seen');

test.each(['fail', 'symlink'])('a reviewer comment stays unread after a %s turn', (mode) => {
  const { root, storyId } = newStory();
  run(root, storyId, 'codex');
  writeFileSync(join(agentDir(root, storyId, 'codex'), 'feedback.md'), 'Lead with the team.\n');
  const material = join(storyDir(root, storyId), 'kit.json');
  spawnSync(process.execPath, [DRIVER, root, storyId], { env: env({ SEEN: seenFile(), TARGET: material, FAKE_MODE: mode }) });
  expect(unreadFeedback(root, storyId, 'codex').fresh).toContain('Lead with the team.');
});

test('a comment is marked read after a good turn', () => {
  const { root, storyId } = newStory();
  run(root, storyId, 'codex');
  writeFileSync(join(agentDir(root, storyId, 'codex'), 'feedback.md'), 'Lead with the team.\n');
  expect(spawnSync(process.execPath, [DRIVER, root, storyId], { env: env({ SEEN: seenFile(), FAKE_MODE: '' }) }).status).toBe(0);
  expect(unreadFeedback(root, storyId, 'codex').fresh).toBe('');
});

test('a scratch folder swapped for a link is refused', () => {
  const outside = mkdtempSync(join(tmpdir(), 'magnetize-outside-'));
  writeFileSync(join(outside, 'plan.md'), 'someone else\n');
  const { root, storyId } = newStory();
  const seen = seenFile();
  const result = spawnSync(process.execPath, [DRIVER, root, storyId], { env: env({ SEEN: seen, OUTSIDE: outside, FAKE_MODE: 'swapdir' }) });
  expect(result.status).toBe(1);
  expect(readFileSync(join(agentDir(root, storyId, 'codex'), 'plan.md'), 'utf8')).not.toContain('someone else');
  // The fake moved the real scratch folder aside; remove it.
  const moved = `${readFileSync(seen, 'utf8').split('\n')[0]}.moved`;
  rmSync(moved, { recursive: true, force: true });
});

test('cancel removes the scratch folder', async () => {
  const { root, storyId } = newStory();
  const seen = seenFile();
  const child = spawn(process.execPath, [DRIVER, root, storyId], { detached: true, stdio: 'ignore', env: env({ SEEN: seen, FAKE_MODE: 'hang' }) });
  const exited = new Promise((r) => child.on('exit', r));
  for (let i = 0; i < 250 && !(existsSync(seen) && readFileSync(seen, 'utf8').includes('plan.md')); i++) await Bun.sleep(20);
  const [cwd] = readFileSync(seen, 'utf8').split('\n');
  process.kill(-child.pid!, 'SIGTERM');
  await exited;
  expect(existsSync(cwd)).toBe(false);
});
