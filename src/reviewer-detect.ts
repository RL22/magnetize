// Account detection, pairing. Owned by the detect track; contract in reviewer-types.ts.
// Only the CLIs' own status commands are asked; no other tool's token files, cookies or keychain are read.
import { PROVIDERS } from './reviewer-types';
import type { Pairing, Probe, Provider } from './reviewer-types';

export type RunResult = { code: number; stdout: string };
export type Runner = (cmd: string[], env: Record<string, string>, timeoutMs: number) => Promise<RunResult>;

const TIMEOUT_MS = 5000;
const EXTRA_KEYS = ['OPENROUTER_API_KEY', 'NVIDIA_API_KEY', 'FAL_KEY'];
const PREFERRED_KEYS: Record<Provider, string[]> = {
  claude: ['ANTHROPIC_API_KEY'],
  codex: ['OPENAI_API_KEY'],
  agy: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
};
const NAMES: Record<Provider, string> = { claude: 'Claude', codex: 'ChatGPT', agy: 'Gemini' };
const STATUS_CMD: Partial<Record<Provider, string[]>> = {
  claude: ['claude', 'auth', 'status'],
  codex: ['codex', 'login', 'status'],
  agy: ['agy', 'usage'], // prints the account's quota when signed in
};

export const defaultRun: Runner = async (cmd, env, timeoutMs) => {
  try {
    const proc = Bun.spawn(cmd, { env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
    const timer = setTimeout(() => proc.kill(), timeoutMs);
    // codex prints its status on stderr, so read both.
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    clearTimeout(timer);
    return { code, stdout: out + err };
  } catch {
    return { code: -1, stdout: '' };
  }
};

// Only what a status command needs: no API keys, no tokens.
function scrubbedEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['PATH', 'HOME', 'USER', 'LANG', 'TMPDIR', 'XDG_CONFIG_HOME', 'CODEX_HOME']) {
    const v = env[k];
    if (v) out[k] = v;
  }
  return out;
}

type Status = { signedIn: boolean | 'unknown'; method: 'subscription' | 'api-key' | 'unknown' };

function parseStatus(provider: Provider, r: RunResult): Status {
  const unknown: Status = { signedIn: 'unknown', method: 'unknown' };
  if (provider === 'codex') {
    const t = r.stdout.toLowerCase();
    if (r.code === 0 && t.includes('logged in')) return { signedIn: true, method: t.includes('api key') ? 'api-key' : t.includes('chatgpt') ? 'subscription' : 'unknown' };
    if (t.includes('not logged in') || (r.code > 0 && t.trim() !== '')) return { signedIn: false, method: 'unknown' };
    return unknown;
  }
  if (provider === 'claude') {
    try {
      const j = JSON.parse(r.stdout) as { loggedIn?: unknown; authMethod?: unknown };
      if (j.loggedIn === false) return { signedIn: false, method: 'unknown' };
      if (j.loggedIn === true) {
        const m = String(j.authMethod ?? '').toLowerCase();
        return { signedIn: true, method: m.includes('claude.ai') ? 'subscription' : m.includes('key') ? 'api-key' : 'unknown' };
      }
    } catch {}
    return unknown;
  }
  if (provider === 'agy') {
    // `agy usage` prints the account's quota lines when signed in; anything else is not proof either way.
    if (r.code === 0 && /limit remaining/i.test(r.stdout)) return { signedIn: true, method: 'subscription' };
    return unknown;
  }
  return unknown;
}

function note(p: { provider: Provider; installed: boolean; signedIn: boolean | 'unknown'; billing: Probe['billing']; keyed: boolean }): string {
  const n = NAMES[p.provider];
  if (!p.installed) return `${n} is not installed on this computer.`;
  if (p.signedIn === false) return `${n} is installed but not signed in.`;
  if (p.keyed) return `${n} has an API key set, so reviews are billed to that key instead of your subscription, so it is not used for automatic reviews.`;
  if (p.billing === 'api-key') return `${n} is set up with an API key; reviews are billed to that key, so it is not used for automatic reviews.`;
  if (p.signedIn === true && p.billing === 'subscription') return `${n} is signed in; reviews use your subscription.`;
  if (p.signedIn === true) return `${n} is signed in.`;
  return `${n} is installed; magnetize cannot tell if it is signed in, so it will try.`;
}

export async function probeProviders(env: NodeJS.ProcessEnv = process.env, run: Runner = defaultRun): Promise<Probe[]> {
  const clean = scrubbedEnv(env);
  const envKeys = [...new Set([...Object.values(PREFERRED_KEYS).flat(), ...EXTRA_KEYS])].filter((k) => (env[k] ?? '') !== '');
  return Promise.all(
    PROVIDERS.map(async (provider): Promise<Probe> => {
      const installed = Bun.which(provider, { PATH: env.PATH ?? '' }) !== null;
      let status: Status = { signedIn: 'unknown', method: 'unknown' };
      const cmd = STATUS_CMD[provider];
      if (installed && cmd) {
        try {
          status = parseStatus(provider, await run(cmd, clean, TIMEOUT_MS));
        } catch {}
      }
      const keyed = PREFERRED_KEYS[provider].some((k) => envKeys.includes(k));
      const billing: Probe['billing'] = keyed || status.method === 'api-key' ? 'api-key' : status.method;
      const action: Probe['action'] = !installed ? 'install' : status.signedIn === false ? 'sign-in' : 'ready';
      return { provider, installed, signedIn: installed ? status.signedIn : false, billing, envKeys, action, note: note({ provider, installed, signedIn: status.signedIn, billing, keyed }) };
    }),
  );
}

const PREFERENCE: Record<Provider, Provider[]> = {
  claude: ['codex', 'agy'],
  codex: ['claude', 'agy'],
  agy: ['codex', 'claude'],
};

// "Linked" = signed in with a subscription-style account. An API-key-billed provider is never used automatically, so nothing bills silently.
export const isLinked = (x: Probe) => x.signedIn === true && x.billing !== 'api-key';

// Linking an account is the consent. Codex reviews Claude, Claude reviews Codex, Gemini is the fallback;
// with exactly one linked account the same provider reviews in a fresh session. None linked: no review.
export function pickReviewer(writer: Provider, probes: Probe[]): Pairing {
  const linked = (p: Provider) => probes.some((x) => x.provider === p && isLinked(x));
  for (const p of PREFERENCE[writer]) {
    if (linked(p)) return { reviewer: p, sameProvider: false, reason: `${NAMES[p]} reviews the work of ${NAMES[writer]}, so the second opinion comes from a different provider.` };
  }
  if (linked(writer)) return { reviewer: writer, sameProvider: true, reason: 'only one account linked; fresh session' };
  return null;
}
