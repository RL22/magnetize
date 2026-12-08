// Shared delegate.sh plumbing: locate the script, run it with stdin, and bound wall-clock time.
import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type DelegateExecFn = (
  cmd: string[],
  stdin: string,
  timeoutMs: number,
) => Promise<{ exit: number; stdout: string }>;

export type DelegateRunResult =
  | { ok: true; stdout: string }
  | { ok: false; error: string; exit: number; stdout: string };

const DEFAULT_OUTPUT_CAP_BYTES = 64 * 1024;

export function resolveDelegateScript(): string | null {
  const envOverride = process.env.MAGNETIZE_DELEGATE_SH;
  if (envOverride && existsSync(envOverride)) return envOverride;

  const onPath = Bun.which('delegate.sh');
  if (onPath) return onPath;

  const homeDefault = join(homedir(), '.agents', 'skills', 'model-delegation', 'scripts', 'delegate.sh');
  if (existsSync(homeDefault)) return homeDefault;

  return null;
}

export function execDelegateCommand(
  cmd: string[],
  stdin: string,
  timeoutMs: number,
  outputCapBytes = DEFAULT_OUTPUT_CAP_BYTES,
): Promise<{ exit: number; stdout: string }> {
  return new Promise((resolve) => {
    const [bin, ...args] = cmd;
    if (!bin) {
      resolve({ exit: 127, stdout: '' });
      return;
    }

    let stdout = '';
    let settled = false;

    const child = nodeSpawn(bin, args, { detached: true, stdio: ['pipe', 'pipe', 'pipe'] });

    const killGroup = (): void => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Process already exited.
      }
    };

    const finish = (exit: number): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killGroup();
      resolve({ exit, stdout });
    };

    const timer = setTimeout(() => finish(124), timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (Buffer.byteLength(stdout, 'utf8') > outputCapBytes) finish(1);
    });
    child.on('error', () => finish(127));
    child.on('close', (code) => finish(code ?? 1));
    child.stdin.on('error', () => {
      // Child exited before consuming stdin.
    });
    child.stdin.end(stdin);
  });
}

/**
 * Runs a delegate command with a hard timeout that also guards against a wedged child.
 */
export async function runDelegate(
  cmd: string[],
  stdin: string,
  timeoutMs: number,
  execFn: DelegateExecFn = execDelegateCommand,
): Promise<DelegateRunResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const execPromise = execFn(cmd, stdin, timeoutMs).then((res) => ({ timedOut: false as const, res }));
    const timeoutPromise = new Promise<{ timedOut: true }>((resolve) => {
      timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
    });
    const outcome = await Promise.race([execPromise, timeoutPromise]);

    if (outcome.timedOut) {
      return { ok: false, error: `delegate timed out after ${timeoutMs}ms`, exit: 124, stdout: '' };
    }
    const { exit, stdout } = outcome.res;
    if (exit === 124) {
      return { ok: false, error: `delegate timed out after ${timeoutMs}ms`, exit, stdout };
    }
    if (exit !== 0) return { ok: false, error: `delegate exited with code ${exit}`, exit, stdout };
    if (!stdout.trim()) return { ok: false, error: 'delegate returned empty output', exit, stdout };
    return { ok: true, stdout };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
