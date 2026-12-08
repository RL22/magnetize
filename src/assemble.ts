// Spec -> versions/<hash>/source/{spec.json,resolved.json}. Nothing rendered is stored.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { appendEvent, writeAtomic } from './store';
import { readMaterial, storyDir, type Material } from './source';
import { activeKitDir, loadKit, type Kit } from './kit';
import type { AssetSpec, SlotSources } from './copy';
import { checkSpec, storyAgencies, stripTags, type Finding } from './check';
import { carousel } from './families/carousel';
import { ogCard } from './families/og-card';
import { postCard } from './families/post-card';
import { text } from './families/text';
import { banner } from './families/banner';
import { onePager } from './families/one-pager';
import type { Resolved, ToHtml } from './families/shared';

const FAMILIES: Record<string, ToHtml> = { 'post-card': postCard, carousel, 'og-card': ogCard, text, banner, 'one-pager': onePager };

export const toHtml = (resolved: Resolved, spec: AssetSpec, kit: Kit) => FAMILIES[spec.family](resolved, spec, kit);

export function resolveSlots(spec: AssetSpec, material: Material, kit: Kit, storyText: string): Resolved {
  const values: Record<string, string> = {};
  const kinds = new Map((kit.families[spec.family]?.slots ?? []).map((s) => [s.name, s.kind]));
  for (const [name, raw] of Object.entries(spec.slots)) {
    const kind = kinds.get(name);
    if (!raw) continue;
    if (kind === 'quote-id') values[name] = material.quotes.find((q) => q.id === raw)?.text ?? '';
    else if (kind === 'number-id') values[name] = material.numbers.find((n) => n.id === raw)?.text ?? '';
    else if (kind === 'brand-stat') {
      const b = kit.brandSources.find((s) => s.id === raw);
      values[name] = b ? b.text : '';
    } else values[name] = kind === 'free' ? stripTags(raw) : raw;
  }
  // Shown only when unambiguous: with two agencies the card could credit the wrong one.
  const agencies = storyAgencies(storyText);
  const agency = agencies.length === 1 ? agencies[0] : '';
  if (spec.family === 'post-card' && spec.layout === 'quote') {
    const q = material.quotes.find((k) => k.id === spec.slots.quote);
    values.attribution = q?.speaker ? [q.speaker, q.role].filter(Boolean).join(', ') : 'A customer';
  }
  return { values, agency };
}

// Job state outside versions: the newest check result, including blocked ones.
export type Current = {
  jobId: string; storyId: string; agent: string; family: string; channel: string; layout: string;
  hash: string | null; findings: Finding[];
  set?: string; slotSources?: SlotSources; unchanged?: boolean;
};

export const jobDir = (root: string, jobId: string) => {
  if (!/^[a-z0-9-]+$/.test(jobId)) throw new Error(`bad job id: ${jobId}`);
  return join(root, 'jobs', jobId);
};

export function readCurrent(root: string, jobId: string): Current | null {
  const path = join(jobDir(root, jobId), 'current.json');
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

export const sourceDir = (root: string, jobId: string, hash: string) => {
  if (!/^[0-9a-f]{16}$/.test(hash)) throw new Error(`bad version hash: ${hash}`);
  return join(jobDir(root, jobId), 'versions', hash, 'source');
};

// The rendered document covers templates, fonts, art, styles and renderer code.
function versionHash(spec: object, resolved: Resolved, kit: Kit) {
  const stable = spec as AssetSpec; // spec without its copy.md line numbers
  return createHash('sha256').update(JSON.stringify([stable, toHtml(resolved, stable, kit)])).digest('hex').slice(0, 16);
}

// Approve and export call this: the stored source must still be what its hash names.
export function verifyVersion(root: string, jobId: string, hash: string, kitDir = activeKitDir()) {
  const { spec, resolved } = readVersion(root, jobId, hash);
  if (spec.jobId !== jobId || versionHash(spec, resolved, loadKit(kitDir)) !== hash) {
    throw new Error(`${jobId}: version ${hash} changed on disk or its templates changed; run the agent again and re-review`);
  }
}

export type Assembled = { jobId: string; hash?: string; skipped?: 'unchanged'; findings: Finding[] };

export function assemble(root: string, specs: AssetSpec[], kitDir = activeKitDir()): Assembled[] {
  const kit = loadKit(kitDir);
  return specs.map((spec) => {
    const material = readMaterial(root, spec.storyId);
    const dir = storyDir(root, spec.storyId);
    const storyText = readFileSync(join(dir, 'story.txt'), 'utf8');
    const findings = checkSpec(spec, material, kit, storyText);
    const blocked = findings.some((f) => f.sev === 'BLOCK');
    const { lines, line, set, slotSources, ...stable } = spec;
    const resolved = blocked ? null : resolveSlots(spec, material, kit, storyText);
    const hash = resolved
      ? versionHash(stable, resolved, kit)
      : null;
    const previous = readCurrent(root, spec.jobId);
    const unchanged = !!hash && previous?.hash === hash;
    const current: Current = {
      jobId: spec.jobId, storyId: spec.storyId, agent: spec.agent, family: spec.family,
      channel: spec.channel, layout: spec.layout, hash, findings, set, slotSources, unchanged,
    };
    if (hash && !existsSync(join(sourceDir(root, spec.jobId, hash), 'resolved.json'))) {
      writeAtomic(join(sourceDir(root, spec.jobId, hash), 'spec.json'), JSON.stringify(stable, null, 2));
      writeAtomic(join(sourceDir(root, spec.jobId, hash), 'resolved.json'), JSON.stringify(resolved, null, 2));
    }
    writeAtomic(join(jobDir(root, spec.jobId), 'current.json'), JSON.stringify(current, null, 2));
    if (hash && !unchanged) appendEvent(dir, { type: 'version.created', person: 'tool', agent: spec.agent, data: { jobId: spec.jobId, hash } });
    return { jobId: spec.jobId, ...(hash ? { hash } : {}), ...(unchanged ? { skipped: 'unchanged' as const } : {}), findings };
  });
}

export function readVersion(root: string, jobId: string, hash: string): { spec: AssetSpec; resolved: Resolved } {
  const dir = sourceDir(root, jobId, hash);
  return {
    spec: JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8')),
    resolved: JSON.parse(readFileSync(join(dir, 'resolved.json'), 'utf8')),
  };
}

// copy.md no longer parses: nothing of this agent's stays approvable.
export function blockJobs(root: string, storyId: string, agent: string, message: string) {
  for (const c of agentJobs(root, storyId, agent)) {
    const finding: Finding = { sev: 'BLOCK', jobId: c.jobId, slot: 'copy.md', line: 1, message };
    writeAtomic(join(jobDir(root, c.jobId), 'current.json'), JSON.stringify({ ...c, hash: null, findings: [finding] }, null, 2));
  }
}

// Assets dropped from the accepted plan leave the review page. Their versions stay on disk.
export function dropJobs(root: string, storyId: string, agent: string, keep: Set<string>) {
  for (const c of agentJobs(root, storyId, agent)) {
    if (!keep.has(c.jobId)) rmSync(join(jobDir(root, c.jobId), 'current.json'));
  }
}

function agentJobs(root: string, storyId: string, agent: string): Current[] {
  const dir = join(root, 'jobs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((id) => /^[a-z0-9-]+$/.test(id))
    .map((id) => readCurrent(root, id))
    .filter((c): c is Current => c?.storyId === storyId && c.agent === agent);
}
