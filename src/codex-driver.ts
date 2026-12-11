// Runs the Codex writer without giving Codex the data folder. This process is trusted and calls
// `magnetize run` itself. Each Codex turn works on copies of plan.md and copy.md in a throwaway folder,
// the only place its sandbox can write; only those two come back, and only as plain files.
import { spawn } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentDir, run } from './run';
import { writeAtomic } from './store';
import { promptFor } from './agents';

const FILES = ['plan.md', 'copy.md'];
const MAX_TURNS = 8;
const MAX_BYTES = 200_000;
// Tools that act outside the shell sandbox.
const OFF = ['apps', 'plugins', 'remote_plugin', 'hooks', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access',
  'computer_use', 'in_app_browser', 'in_app_local_automation', 'multi_agent', 'image_generation', 'skill_mcp_dependency_install', 'tool_suggest'];

export function codexArgs(prompt: string): string[] {
  const model = process.env.DIALED_CODEX_MODEL;
  const effort = process.env.DIALED_CODEX_EFFORT;
  const config = [
    'sandbox_workspace_write.writable_roots=[]', 'sandbox_workspace_write.exclude_slash_tmp=true',
    'sandbox_workspace_write.exclude_tmpdir_env_var=true', 'sandbox_workspace_write.network_access=false',
    'web_search="disabled"', ...(effort ? [`model_reasoning_effort="${effort}"`] : []),
  ];
  // --ignore-user-config drops the user's MCP servers, plugins and sandbox settings.
  return ['exec', '--sandbox', 'workspace-write', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--ephemeral',
    ...config.flatMap((c) => ['-c', c]), ...OFF.flatMap((f) => ['--disable', f]), ...(model ? ['--model', model] : []), prompt];
}

// A link could point the copy at another file, so only a small single-link regular file is accepted.
function readPlain(path: string): string {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || info.size > MAX_BYTES) throw new Error(`codex left an unusable file: ${path}`);
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}

// Async, so a TERM to the process group leaves this process alive to clean up.
const codex = (work: string, prompt: string) => new Promise<string | number>((resolve) => {
  const child = spawn('codex', codexArgs(prompt), { cwd: work, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, TMPDIR: work } });
  child.on('error', (e) => resolve(e.message));
  child.on('exit', (code, signal) => resolve(code ?? signal ?? 'unknown'));
});

async function turn(storyId: string, dir: string, output: string, stopped: () => boolean): Promise<void> {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'magnetize-codex-')));
  const made = lstatSync(work);
  try {
    const names = FILES.filter((f) => existsSync(join(dir, f)));
    for (const f of names) writeFileSync(join(work, f), readFileSync(join(dir, f)));
    const prompt = promptFor(storyId, output.replaceAll(`${dir}/`, `${work}/`));
    const result = await codex(work, prompt);
    if (stopped()) throw new Error('codex run was stopped');
    if (result !== 0) throw new Error(`codex exited with ${result}`);
    // O_NOFOLLOW covers only the file, so the folder must still be the one made above.
    const now = lstatSync(work);
    if (!now.isDirectory() || now.dev !== made.dev || now.ino !== made.ino) throw new Error('codex replaced its scratch folder');
    // Read both before writing either.
    const edited = names.map((f) => [f, readPlain(join(work, f))] as const);
    for (const [f, text] of edited) writeAtomic(join(dir, f), text);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function drive(root: string, storyId: string): Promise<number> {
  const dir = agentDir(root, storyId, 'codex');
  let stop = false;
  process.on('SIGTERM', () => { stop = true; });
  for (let i = 0; i <= MAX_TURNS && !stop; i++) {
    let markRead: (() => void) | undefined;
    const { out } = run(root, storyId, 'codex', (m) => { markRead = m; });
    console.log(out);
    if (/^(wait|ready):/.test(out.split('\n').at(-1)!)) return 0;
    if (i === MAX_TURNS) break;
    await turn(storyId, dir, out, () => stop);
    markRead?.();
  }
  console.error(`codex did not finish in ${MAX_TURNS} turns`);
  return 1;
}

if (import.meta.main) {
  const [root, storyId] = process.argv.slice(2);
  process.exitCode = await drive(realpathSync(root), storyId);
}
