// The writer agents' tool allowlist. loadout.json lists what exists; only agent:true binaries may be run by a
// writer, through `magnetize tool`. Code enforces the rules: no shell, paths confined to given folders, no secrets
// in the environment, a time and output cap. The model's own permission settings are not the boundary.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import type { Probe } from './reviewer-types';
import { SandboxManager } from '@anthropic-ai/sandbox-runtime';

export type Tool = {
  id: string; tier: 'core' | 'heavy' | 'mlx'; kind: 'npm' | 'bin'; purpose: string; agent: boolean; install: string;
  module?: string; cmd?: string; platforms?: string[];
};
export type Loadout = { limits: { timeoutSeconds: number; maxOutputBytes: number }; tools: Tool[] };

const FILE = join(import.meta.dir, '..', 'loadout.json');

export function loadLoadout(path = FILE): Loadout {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const ids = new Set<string>();
  for (const t of raw.tools ?? []) {
    if (!/^[a-z0-9-]+$/.test(t.id ?? '') || ids.has(t.id)) throw new Error(`loadout: bad or duplicate id "${t.id}"`);
    ids.add(t.id);
    if (t.kind === 'npm' ? !t.module : t.kind === 'bin' ? !/^[A-Za-z0-9._-]+$/.test(t.cmd ?? '') : true) throw new Error(`loadout: ${t.id} needs a module (npm) or a plain command name (bin)`);
    if (t.agent && t.kind !== 'bin') throw new Error(`loadout: ${t.id} is agent-allowed but not a binary`);
    if (!['core', 'heavy', 'mlx'].includes(t.tier) || typeof t.install !== 'string') throw new Error(`loadout: ${t.id} has a bad tier or install hint`);
  }
  return { limits: { timeoutSeconds: 60, maxOutputBytes: 1_048_576, ...raw.limits }, tools: raw.tools };
}

const platform = () => `${process.platform}-${process.arch}`;
const onThisPlatform = (t: Tool) => !t.platforms || t.platforms.includes(platform());

export type Status = { tool: Tool; ok: boolean; note: string };
export function doctor(loadout = loadLoadout()): Status[] {
  return loadout.tools.filter(onThisPlatform).map((tool) => {
    if (tool.kind === 'bin') {
      const found = Bun.which(tool.cmd!);
      return { tool, ok: !!found, note: found ?? `missing · ${tool.install}` };
    }
    try { return { tool, ok: true, note: Bun.resolveSync(tool.module!, process.cwd()) }; }
    catch { return { tool, ok: false, note: `not installed · ${tool.install}` }; }
  });
}

// The OS sandbox that confines agent binaries: supported platform plus its helpers (Linux: bubblewrap, socat; Windows: the one-time srt-win install).
export type SandboxStatus = { ok: boolean; note: string };
export function sandboxStatus(): SandboxStatus {
  if (process.env.DIALED_NO_SANDBOX === '1') return { ok: true, note: 'disabled by DIALED_NO_SANDBOX=1 (development only)' };
  if (!SandboxManager.isSupportedPlatform()) return { ok: false, note: `no OS sandbox on ${process.platform}; agent binaries are refused` };
  const { errors, warnings } = SandboxManager.checkDependencies();
  if (errors.length) return { ok: false, note: `${errors.join('; ')} · agent binaries are refused until fixed` };
  return { ok: true, note: `${process.platform} sandbox ready${warnings.length ? ` · ${warnings.join('; ')}` : ''}` };
}

// Every argument that names a place on disk must sit inside one of the allowed folders.
function confined(arg: string, cwd: string, allowed: string[]): boolean {
  const looksLikePath = isAbsolute(arg) || arg.startsWith('.') || arg.includes('/') || arg.includes(sep);
  if (!looksLikePath) return true;
  const target = resolve(cwd, arg);
  let real = target;
  for (let p = target; ; p = dirname(p)) { // the file may not exist yet: resolve its nearest existing parent
    if (existsSync(p)) { real = join(realpathSync(p), target.slice(p.length)); break; }
    if (dirname(p) === p) break;
  }
  return allowed.some((dir) => { const d = realpathSync(dir); return real === d || real.startsWith(d + sep); });
}

export type RunOptions = { cwd: string; allowed: string[]; loadout?: Loadout };
export async function runTool(id: string, args: string[], { cwd, allowed, loadout = loadLoadout() }: RunOptions) {
  const tool = loadout.tools.find((t) => t.id === id);
  if (!tool) throw new Error(`unknown tool "${id}"`);
  if (!tool.agent) throw new Error(`"${id}" is not allowed for agents`);
  if (!onThisPlatform(tool)) throw new Error(`"${id}" is not available on ${platform()}`);
  const bin = Bun.which(tool.cmd!);
  if (!bin) throw new Error(`"${id}" is not installed · ${tool.install}`);
  for (const a of args) {
    if (a.includes('\0')) throw new Error('bad argument');
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(a) || /^-.*=\w+:\/\//.test(a)) throw new Error(`network arguments are not allowed: ${a}`);
    if (!confined(a, cwd, allowed)) throw new Error(`path outside the allowed folders: ${a}`);
  }
  // No shell of ours, no inherited secrets: only the few variables a tool needs.
  const env = { PATH: process.env.PATH ?? '', HOME: cwd, LANG: 'C.UTF-8', TMPDIR: cwd };
  return spawnConfined(bin, args, { cwd, allowed, env, loadout });
}

const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
// Home folders are unreadable except for the allowed folders; the network is closed; only cwd is writable.
const HOMES = ['/Users', '/home', '/root'];
let ready: Promise<void> | undefined;
const startSandbox = () => ready ??= SandboxManager.initialize({ network: { allowedDomains: [], deniedDomains: [] }, filesystem: { denyRead: HOMES, allowWrite: [], denyWrite: [] } });

export type Confine = { cwd: string; allowed: string[]; env: Record<string, string>; loadout: Loadout };
// Runs bin under the OS sandbox (sandbox-exec on macOS, bubblewrap on Linux). Fails closed if it cannot start;
// DIALED_NO_SANDBOX=1 runs unconfined, for development only.
export async function spawnConfined(bin: string, args: string[], { cwd, allowed, env, loadout }: Confine) {
  let argv = [bin, ...args], runEnv = env;
  if (process.env.DIALED_NO_SANDBOX !== '1') {
    if (!SandboxManager.isSupportedPlatform()) throw new Error('no OS sandbox on this platform; set DIALED_NO_SANDBOX=1 to run unconfined (development only)');
    await startSandbox();
    const real = (d: string) => realpathSync(d);
    const wrapped = await SandboxManager.wrapWithSandboxArgv([bin, ...args].map(shq).join(' '), undefined, {
      network: { allowedDomains: [], deniedDomains: [] },
      filesystem: { denyRead: HOMES, allowRead: allowed.map(real), allowWrite: [real(cwd)], denyWrite: [] },
    }, undefined, cwd);
    argv = wrapped.argv;
    runEnv = { ...env, ...(wrapped.env as Record<string, string>) };
  }
  const proc = Bun.spawn(argv, { cwd, env: runEnv, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', timeout: loadout.limits.timeoutSeconds * 1000, killSignal: 'SIGKILL' });
  const cap = loadout.limits.maxOutputBytes;
  const read = async (s: ReadableStream<Uint8Array>) => { const t = await new Response(s).text(); return t.length > cap ? t.slice(0, cap) + '\n[output cut]' : t; };
  const [stdout, stderr, code] = await Promise.all([read(proc.stdout), read(proc.stderr), proc.exited]);
  return { code, stdout, stderr };
}

export const formatDoctor = (rows: Status[], sandbox = sandboxStatus()) =>
  [`${sandbox.ok ? 'ok     ' : 'MISSING'} sandbox ${sandbox.note}`, ...rows.map((r) => `${r.ok ? 'ok     ' : 'MISSING'} ${r.tool.tier.padEnd(5)} ${r.tool.id.padEnd(12)} ${r.tool.purpose} · ${r.note}`)].join('\n');

// Rows for `magnetize doctor`: which accounts magnetize can see, and what each reviewer would use.
export const formatReviewerRows = (probes: Probe[]) =>
  probes.map((p) => `${p.action === 'ready' ? 'ok     ' : 'MISSING'} review ${p.provider.padEnd(7)} ${p.note}`).join('\n');
