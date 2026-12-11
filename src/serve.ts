// Review page and its API. Loopback only. Every human decision (confirm, accept, approve, export) lives here.
import { strictClaims } from './policy';
import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { appendEvent, readEvents } from './store';
import { addStory, confirm, isConfirmed, readMaterial, storyDir } from './source';
import { acceptedPlan, agentDir, AGENTS, run, textHash } from './run';
import { cancel, generate, shutdownAgents, status } from './agents';
import { jobDir, readCurrent, readVersion, verifyVersion } from './assemble';
import { listStoryIds, storyAssets } from './state';
import { closeBrowser, renderHtml, renderPreview, renderSlide, renderSlideHtml, slideCount } from './preview';
import { exportStory } from './export';
import { activeKitDir, defaultImages, defaultImagesByRoles, KITS_DIR, layoutAllowed, layoutMediaGap, loadKit, sansFontFor, slotsFor, storyKitDir, unlockedLayouts, type Family } from './kit';
import { patchCopySlots, type SlotPatchScope } from './copy-patch';
import { syncKitTheme } from './kit-theme';
import { checkKit } from './kit-tools';
import { initBrandKit } from './onboarding';
import { extractUrlTokens } from './url-tokens';
import { crawlSite, isBlockedUrl } from './site-crawler';
import { crawlBrandDirectory } from './fs-crawler';
import { mineVoiceAndLexicon } from './voice-miner';
import { readGuide } from './kit-guide';
import { renderSmokePreview, SMOKE_FAMILIES, STUDIO_SMOKE_FAMILIES, type SmokeFamily } from './smoke-preview';
import { evaluatePaletteContrast, writeKitCheckMd } from './kit-completeness';
import { downloadCapturedMedia } from './media-download';
import { parseCopy, type AssetSpec } from './copy';
import { parsePlan } from './plan';
import { collectCampaignTraces, buildBrandOntology } from './traces';
import { buildScopedChangeDirective } from './fast-critic';
import { buildMediaManifest, writeMediaManifest } from './media-manifest';
import { curateMedia } from './media-curate';
import { mediaGateForKit } from './media-gate';
import { discoverMissingMedia } from './asset-discovery';
import { curationJob, enqueueCuration, latestCurationJob, type CurationJobState, type CurationTrigger } from './media-curate-job';
import { computeLinkedSetInfo, unlinkVariantSlot } from './inline-guardrails';
import { listLayoutVariants, patchPlanLayout } from './layout-variants';
import { readSetSlots, retargetCopySection } from './layout-copy';
import { surfacePalette } from './surfaces';
import { rewriteSlot, type RewriteMode } from './slot-rewrite';
import { reorderCarouselSlides, duplicateCarouselSlide, addCarouselSlide, deleteCarouselSlide } from './carousel-ops';
import { sanitizeMediaPosition } from './families/shared';
import type { MediaRole } from './kit';
import * as detect from './reviewer-detect';
import * as runner from './reviewer';
import type { Provider, ReviewFile } from './reviewer-types';
import type { BridgeSubmission } from './bridge';

export type BridgeHooks = {
  onBridgeSubmit?: (payload: BridgeSubmission) => void;
};

// Reviewer and media-curation pieces are injectable so tests never touch a real CLI.
export type ReviewerDeps = {
  probeProviders: typeof detect.probeProviders; pickReviewer: typeof detect.pickReviewer;
  readReview: typeof runner.readReview; runReview: typeof runner.runReview;
  curateMedia: typeof curateMedia;
  enqueueCuration: typeof enqueueCuration; curationJob: typeof curationJob; latestCurationJob: typeof latestCurationJob;
  mediaGateForKit: typeof mediaGateForKit; discoverMissingMedia: typeof discoverMissingMedia;
};
type Ctx = { root: string; deps: ReviewerDeps; reviewing: Set<string>; bridge: BridgeHooks };
const realDeps: ReviewerDeps = {
  ...detect, ...runner, curateMedia, enqueueCuration, curationJob, latestCurationJob, mediaGateForKit, discoverMissingMedia,
};
const PROVIDER_LIST: readonly string[] = ['claude', 'codex', 'agy'];

const PKG = resolve(import.meta.dir, '..');

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// Routes that answer 202 hand back this marker so the fetch wrapper can set the status.
class AcceptedReply {
  constructor(public payload: unknown) {}
}

const TRIGGERS: readonly CurationTrigger[] = ['extraction', 'upload', 'manual', 'gap-crawl'];

function curationTrigger(value: unknown): CurationTrigger {
  return typeof value === 'string' && (TRIGGERS as readonly string[]).includes(value) ? (value as CurationTrigger) : 'manual';
}

const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : null);

function kitsRootDir(): string {
  return process.env.MAGNETIZE_HOME
    ? join(process.env.MAGNETIZE_HOME, 'brand-kit')
    : process.env.DIALED_BRAND_KITS_DIR || KITS_DIR;
}

function listInstalledKits(): Array<{ slug: string; brandName: string; isSample: boolean }> {
  const dir = kitsRootDir();
  if (!existsSync(dir)) return [];
  const kits: Array<{ slug: string; brandName: string; isSample: boolean }> = [];
  for (const name of readdirSync(dir)) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) continue;
    const kitPath = join(dir, name);
    if (!existsSync(join(kitPath, 'kit.json'))) continue;
    try {
      const k = loadKit(kitPath);
      kits.push({ slug: k.config.name, brandName: k.config.brandName, isSample: k.config.name === 'sample' });
    } catch {
      // ignore invalid kit directory
    }
  }
  return kits.sort((a, b) => Number(a.isSample) - Number(b.isSample) || a.brandName.localeCompare(b.brandName));
}

function resolveKitDirForRequest(requestedSlug?: string | null): string {
  const slug = (requestedSlug || '').trim().toLowerCase();
  if (slug && /^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    const candidate = join(kitsRootDir(), slug);
    if (existsSync(join(candidate, 'kit.json'))) return candidate;
  }
  return activeKitDir();
}

function readStoryBrief(root: string, id: string): { audience?: string; goal?: string; kit?: string } | null {
  const briefPath = join(storyDir(root, id), 'brief.json');
  if (!existsSync(briefPath)) return null;
  try {
    return JSON.parse(readFileSync(briefPath, 'utf8')) as { audience?: string; goal?: string; kit?: string };
  } catch {
    return null;
  }
}

export function storyTitle(root: string, id: string): string {
  const raw = read(join(storyDir(root, id), 'story.txt'));
  if (raw) {
    for (const line of raw.split(/\r?\n/)) {
      const cleaned = line
        .trim()
        .replace(/^#+\s*/, '')
        .replace(/^\(synthetic[^)]*\)\s*[-:—–]?\s*/i, '')
        .trim();
      if (cleaned) {
        return cleaned.length > 64 ? `${cleaned.slice(0, 61).trimEnd()}...` : cleaned;
      }
    }
  }
  const brief = readStoryBrief(root, id);
  const goal = brief?.goal?.trim();
  if (goal) return goal.length > 64 ? `${goal.slice(0, 61).trimEnd()}...` : goal;
  return id;
}

function lastLogLine(logPath: string, maxLen = 180): string | null {
  const raw = read(logPath);
  if (!raw) return null;
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const last = lines.at(-1);
  if (!last) return null;
  return last.length > maxLen ? `${last.slice(0, maxLen - 3).trimEnd()}...` : last;
}

function slotOptionsFor(
  def: ReturnType<typeof slotsFor>[number],
  kit: ReturnType<typeof loadKit>,
  material: ReturnType<typeof readMaterial>,
): Array<{ value: string; label: string; color?: string }> | null {
  if (def.kind === 'enum') {
    if (def.name === 'surface') {
      // Label, swatch dot and rendered background come from one palette, so an option can
      // never claim a colour the card does not actually use.
      const allowed = new Set(def.values ?? []);
      return surfacePalette(kit.tokens.colors ?? {})
        .filter((s) => allowed.size === 0 || allowed.has(s.id))
        .map((s) => ({ value: s.id, label: s.label, color: s.color }));
    }
    return (def.values ?? []).map((v) => ({ value: v, label: v }));
  }
  if (def.kind === 'brand-stat') {
    return kit.brandSources.map((b) => ({ value: b.id, label: `${b.id} — ${b.value}` }));
  }
  if (def.kind === 'number-id') {
    return material.numbers.map((n) => ({ value: n.id, label: `${n.id} — ${n.text}` }));
  }
  if (def.kind === 'quote-id') {
    return material.quotes.map((q) => ({ value: q.id, label: `${q.id} — "${q.text.slice(0, 60)}"` }));
  }
  if (def.kind === 'url') {
    const urls = [...new Set([...kit.claims.allowedUrls, ...material.urls])];
    return urls.map((u) => ({ value: u, label: u }));
  }
  if (def.kind === 'image') {
    // No fallback when roles are declared: offering a partner logo for a hero slot is how the
    // wrong media class gets picked in the first place.
    const keys = Object.keys(def.mediaRoles?.length ? defaultImagesByRoles(kit, def.mediaRoles) : defaultImages(kit));
    return keys.map((k) => ({ value: `default:${k}`, label: `default:${k}` }));
  }
  return null;
}

function hydrateCopySpec(
  root: string,
  storyId: string,
  agent: string,
  jobId: string,
  kit: ReturnType<typeof loadKit>,
): AssetSpec | null {
  const dir = agentDir(root, storyId, agent);
  const planText = read(join(dir, 'plan.md'));
  const copyText = read(join(dir, 'copy.md'));
  if (!planText || !copyText) return null;
  const plan = parsePlan(planText, storyId, agent, kit);
  const parsed = parseCopy(copyText, plan.items, storyId, agent, kit);
  return parsed.specs.find((s) => s.jobId === jobId) ?? null;
}

type JobStateSnapshot = Array<{ path: string; text: string }>;

// The check result that points the review page at a rendered version. blockJobs() nulls it for
// every asset when copy.md stops parsing, so a failed layout switch restores these.
function snapshotJobState(root: string, storyId: string, agent: string): JobStateSnapshot {
  const dir = join(root, 'jobs');
  if (!existsSync(dir)) return [];
  const snapshots: JobStateSnapshot = [];
  for (const id of readdirSync(dir)) {
    if (!/^[a-z0-9-]+$/.test(id)) continue;
    const path = join(dir, id, 'current.json');
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    try {
      const parsed = JSON.parse(text) as { storyId?: string; agent?: string };
      if (parsed.storyId !== storyId || parsed.agent !== agent) continue;
    } catch {
      continue;
    }
    snapshots.push({ path, text });
  }
  return snapshots;
}

function restoreJobState(snapshots: JobStateSnapshot): void {
  for (const { path, text } of snapshots) writeFileSync(path, text);
}

// Hash of the last rendered version after current.json is nulled. Prefer the hash recorded in
// version.created when that versions/<hash> directory is still on disk (the hash stored before
// the nulling). Otherwise the newest versions/<hash> directory, never the null current hash.
function previousVersionHash(root: string, storyId: string, jobId: string): string | null {
  const versions = join(jobDir(root, jobId), 'versions');
  if (!existsSync(versions)) return null;
  const dirs: { hash: string; mtime: number }[] = [];
  for (const name of readdirSync(versions)) {
    if (!/^[0-9a-f]{16}$/.test(name)) continue;
    const full = join(versions, name);
    try {
      const st = statSync(full);
      if (!st.isDirectory() || !existsSync(join(full, 'source', 'spec.json'))) continue;
      dirs.push({ hash: name, mtime: st.mtimeMs });
    } catch {
      continue;
    }
  }
  if (!dirs.length) return null;
  const present = new Set(dirs.map((d) => d.hash));
  const events = readEvents(storyDir(root, storyId)) as Array<{ type?: string; data?: { jobId?: string; hash?: string } }>;
  for (let i = events.length - 1; i >= 0; i--) {
    const hash = events[i].data?.hash;
    if (events[i].type === 'version.created' && events[i].data?.jobId === jobId && typeof hash === 'string' && present.has(hash)) {
      return hash;
    }
  }
  dirs.sort((a, b) => b.mtime - a.mtime || (a.hash < b.hash ? 1 : -1));
  return dirs[0].hash;
}

function storyView(ctx: Ctx, id: string) {
  const { root } = ctx;
  const dir = storyDir(root, id);
  if (!existsSync(join(dir, 'story.txt'))) throw new HttpError(404, 'no such story');
  const brief = readStoryBrief(root, id);
  const kit = loadKit(resolveKitDirForRequest(brief?.kit));
  const material = readMaterial(root, id);
  const runs = status().filter((r) => r.storyId === id);
  return {
    storyId: id,
    title: storyTitle(root, id),
    text: readFileSync(join(dir, 'story.txt'), 'utf8'),
    kit: material,
    brandKitSlug: kit.config.name,
    brief,
    confirmed: isConfirmed(root, id) || !strictClaims(),
    agents: AGENTS.map((agent) => {
      const dirForAgent = agentDir(root, id, agent);
      const plan = read(join(dirForAgent, 'plan.md'));
      const mine = runs.filter((r) => r.agent === agent);
      const lastRun = mine.at(-1) ?? null;
      return {
        agent,
        plan: plan === null ? null : { hash: textHash(plan), ...parsePlan(plan, id, agent, kit) },
        accepted: !!acceptedPlan(root, id, agent),
        run: lastRun,
        runError: lastRun?.state === 'failed' ? lastLogLine(join(dirForAgent, 'agent.log')) : null,
        review: ((): ReviewFile | null => { try { return ctx.deps.readReview(root, id, agent); } catch { return null; } })(),
        reviewing: ctx.reviewing.has(`${id}:${agent}`),
      };
    }),
    assets: (() => {
      const rawAssets = storyAssets(root, id);
      const specsByJob = new Map<string, AssetSpec | null>();
      for (const a of rawAssets) {
        const version = a.hash ? readVersion(root, a.jobId, a.hash) : null;
        specsByJob.set(a.jobId, version?.spec ?? hydrateCopySpec(root, id, a.agent, a.jobId, kit));
      }
      const linkedInput = rawAssets.map((a) => ({
        jobId: a.jobId,
        setName: specsByJob.get(a.jobId)?.set ?? null,
        channel: a.channel,
        family: a.family,
      }));
      const bannedWords = (kit.rules?.patterns ?? []).map((p) => p.pattern).filter(Boolean);
      const allowedUrls = [...new Set([...kit.claims.allowedUrls, ...material.urls])];
      return rawAssets.map((a) => {
        const staleHash = a.hash ? null : previousVersionHash(root, id, a.jobId);
        const previewHash = a.hash ?? staleHash;
        const version = previewHash ? readVersion(root, a.jobId, previewHash) : null;
        const spec = specsByJob.get(a.jobId) ?? null;
        let slides = 0;
        try { if (a.family === 'carousel' && previewHash) slides = slideCount(root, a.jobId, previewHash, kit.dir); } catch {}
        const slotDefs = spec ? slotsFor(kit, spec.family, spec.layout, spec.channel) : [];
        const slotSources = spec?.slotSources ?? {};
        const slots = spec
          ? slotDefs.map((def) => {
              const rawVal = spec.slots[def.name] ?? version?.resolved.values[def.name] ?? '';
              const src = slotSources[def.name];
              const provenance: 'locked' | 'linked' | 'overridden' | 'direct' =
                def.locked ? 'locked' : src === 'linked' ? 'linked' : src === 'overridden' ? 'overridden' : 'direct';
              const options = slotOptionsFor(def, kit, material);
              return {
                name: def.name,
                value: String(rawVal),
                provenance,
                required: Boolean(def.required || def.requiredOn?.includes(spec?.layout ?? '')),
                locked: Boolean(def.locked),
                maxLen: def.maxLen ?? null,
                kind: def.kind ?? 'free',
                options,
                values: options ? options.map((o) => o.value) : null,
              };
            })
          : [];
        // The card can keep showing the stored render, but the badge must say why it cannot be
        // shipped: an asset rendered before the kit lost the layout's media is stale, and nothing
        // re-runs the check until the next run().
        const gap = layoutMediaGap(kit, a.family as Family, a.layout);
        const alreadyBlocked = a.findings.some((f) => f.sev === 'BLOCK' && f.slot === 'layout');
        const findings =
          gap && !alreadyBlocked
            ? [
                ...a.findings,
                {
                  sev: 'BLOCK' as const,
                  jobId: a.jobId,
                  slot: 'layout',
                  line: 1,
                  message: `layout "${a.layout}" needs a ${gap.join(' and ')} image in assets/defaults/ · add one, or switch to ${unlockedLayouts(kit, a.family as Family).join(', ')}`,
                },
              ]
            : a.findings;
        return {
          ...a,
          findings,
          slides,
          size: spec?.size ?? null,
          set: spec?.set ?? null,
          layout: spec?.layout ?? null,
          layoutVariants: listLayoutVariants(a.family),
          linkedSet: computeLinkedSetInfo(linkedInput, a.jobId),
          bannedWords,
          allowedUrls,
          kitSlug: brief?.kit ?? null,
          slots,
          text: a.family === 'text' && version ? version.resolved.values : null,
          staleHash,
          changedSinceApproval: a.hash === null && !!staleHash,
        };
      });
    })(),
  };
}

function counter(root: string) {
  const ids = listStoryIds(root);
  let assets = 0;
  let first = Infinity;
  let last = 0;
  let pending = false;
  for (const id of ids) {
    const events = readEvents(storyDir(root, id)) as any[];
    const approved = storyAssets(root, id).filter((a) => a.approved);
    assets += approved.length;
    if (!approved.length) pending = true;
    for (const e of events) {
      if (e.type === 'story.added') first = Math.min(first, Date.parse(e.at));
      if (e.type === 'asset.approved') last = Math.max(last, Date.parse(e.at));
    }
  }
  const running = status().some((r) => r.state === 'running' || r.state === 'queued');
  const end = !pending && !running && last ? last : Date.now();
  return { stories: ids.length, assets, elapsedMs: ids.length ? Math.max(0, end - first) : 0, running: pending || running };
}

function approve(root: string, jobId: string, hash: string) {
  const current = readCurrent(root, jobId);
  if (!current) throw new HttpError(404, 'no such asset');
  const asset = storyAssets(root, current.storyId).find((a) => a.jobId === jobId)!;
  if (!asset.hash || asset.hash !== hash) throw new HttpError(409, 'this version changed; review it again');
  if (asset.findings.some((f) => f.sev === 'BLOCK')) throw new HttpError(409, 'blocked assets cannot be approved');
  if (asset.changesRequested) throw new HttpError(409, 'changes were requested on this version');
  // An asset rendered before the kit lost the media its layout needs is not approvable: the card
  // is out of date with the kit, and the check that would say so never re-ran against it.
  const gap = layoutMediaGap(loadKit(storyKitDir(root, current.storyId)), current.family as Family, current.layout);
  if (gap) {
    throw new HttpError(409, `layout "${current.layout}" needs a ${gap.join(' and ')} image in assets/defaults/ · add one, or switch layout`);
  }
  verifyVersion(root, jobId, hash, storyKitDir(root, current.storyId));
  if (!asset.approved) appendEvent(storyDir(root, current.storyId), { type: 'asset.approved', person: 'local', agent: current.agent, data: { jobId, hash } });
}

// Reviewer text goes to feedback.md, which the agent reads as untrusted data on its next run.
function feedback(root: string, storyId: string, agent: string, heading: string, text: string) {
  const dir = agentDir(root, storyId, agent);
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, 'feedback.md'), `\n### ${heading}\n${text.trim().slice(0, 2000)}\n`);
}

const need = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `missing ${name}`);
  return value;
};

async function api(ctx: Ctx, method: string, path: string, body: any, searchParams?: URLSearchParams): Promise<unknown> {
  const { root, deps } = ctx;
  let m: RegExpExecArray | null;
  const at = (re: RegExp) => (m = re.exec(path));
  if (method === 'GET') {
    if (path === '/api/brand-kit') {
      const requestedSlug = searchParams?.get('kit');
      const kitDir = resolveKitDirForRequest(requestedSlug);
      const kit = loadKit(kitDir);
      const font = sansFontFor(kit);
      let audiences: string[] = [];
      let oneLiner = '';
      let offerings: string[] = [];
      try {
        const bizPath = join(kit.dir, 'sources', 'business.json');
        if (existsSync(bizPath)) {
          const biz = JSON.parse(readFileSync(bizPath, 'utf8')) as {
            audiences?: string[];
            oneLiner?: string;
            offerings?: string[];
          };
          if (Array.isArray(biz.audiences)) audiences = biz.audiences;
          if (typeof biz.oneLiner === 'string') oneLiner = biz.oneLiner;
          if (Array.isArray(biz.offerings)) offerings = biz.offerings;
        }
      } catch {}
      return {
        slug: kit.config.name,
        brandName: kit.config.brandName,
        colors: kit.tokens.colors ?? {},
        isSample: kit.config.name === 'sample',
        // The family the cards actually render, plus what the kit's site said, so the review page
        // can say "shown in X; detected Y is not embedded" instead of implying either.
        sansFont: font.family,
        sansFontDetected: font.detected,
        fontSubstituted: font.substituted,
        audiences,
        oneLiner,
        offerings,
        kits: listInstalledKits(),
        mode: ctx.bridge.onBridgeSubmit ? 'bridge' : 'serve',
        mediaGate: deps.mediaGateForKit(kitDir),
        unlockedLayouts: Object.fromEntries(
          (['og-card', 'post-card', 'carousel', 'banner', 'one-pager', 'text'] as Family[]).map((f) => [f, unlockedLayouts(kit, f)]),
        ),
      };
    }
    if (path === '/api/media/curate') {
      const kitDir = resolveKitDirForRequest(searchParams?.get('kit'));
      return { job: deps.latestCurationJob(kitDir), assets: buildMediaManifest(kitDir).assets };
    }
    if (path === '/api/media') {
      const requestedSlug = searchParams?.get('kit');
      const kitDir = resolveKitDirForRequest(requestedSlug);
      const kit = loadKit(kitDir);
      const manifest = buildMediaManifest(kitDir);
      return {
        slug: kit.config.name,
        brandName: kit.config.brandName,
        kits: listInstalledKits(),
        assets: manifest.assets,
        mediaGate: deps.mediaGateForKit(kitDir),
      };
    }
    if (path === '/api/traces') {
      const storyId = searchParams?.get('story') || undefined;
      return { traces: collectCampaignTraces(root, storyId) };
    }
    if (path === '/api/ontology') {
      const requestedSlug = searchParams?.get('kit');
      return { ontology: buildBrandOntology(root, resolveKitDirForRequest(requestedSlug)) };
    }
    if (path === '/api/counter') return counter(root);
    if (path === '/api/stories') return listStoryIds(root).map((id) => {
      const brief = readStoryBrief(root, id);
      const assets = storyAssets(root, id);
      return {
        storyId: id,
        title: storyTitle(root, id),
        confirmed: isConfirmed(root, id) || !strictClaims(),
        kit: brief?.kit ?? null,
        audience: brief?.audience || null,
        goal: brief?.goal || null,
        assetCount: assets.length,
        approvedCount: assets.filter((a) => a.approved).length,
      };
    });
    if (at(/^\/api\/stories\/([a-z0-9-]+)$/)) return storyView(ctx, m![1]);
    if (path === '/api/reviewer') {
      const probes = await deps.probeProviders();
      return { probes, pairs: { claude: deps.pickReviewer('claude', probes), codex: deps.pickReviewer('codex', probes) } };
    }
  }
  if (method !== 'POST') throw new HttpError(404, 'not found');
  if (path === '/api/stories') {
    const stories = body.stories;
    if (!Array.isArray(stories) || stories.length < 1 || stories.length > 3) throw new HttpError(400, 'paste 1 to 3 stories');
    const audience = typeof body.audience === 'string' ? body.audience.trim() : '';
    const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
    const requestedKit = typeof body.kit === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(body.kit.trim().toLowerCase())
      ? body.kit.trim().toLowerCase()
      : undefined;
    return stories.map((text: unknown) => {
      const { storyId } = addStory(root, 'local', { text: need(text, 'story text') });
      if (audience || goal || requestedKit) {
        const briefPayload: { audience: string; goal: string; kit?: string } = { audience, goal };
        if (requestedKit) briefPayload.kit = requestedKit;
        writeFileSync(join(storyDir(root, storyId), 'brief.json'), JSON.stringify(briefPayload, null, 2) + '\n');
      }
      return requestedKit ? { storyId, kit: requestedKit } : { storyId };
    });
  }
  if (at(/^\/api\/jobs\/([a-z0-9-]+)\/slots$/)) {
    const jobId = m![1];
    const current = readCurrent(root, jobId);
    if (!current) throw new HttpError(404, 'no such asset');
    const submittedHash = typeof body.hash === 'string' && body.hash.trim() ? body.hash.trim() : null;
    if (current.hash === null) {
      if (!current.findings.some((f) => f.sev === 'BLOCK') || submittedHash !== null) {
        throw new HttpError(409, 'this version changed; review it again');
      }
    } else if (current.hash !== submittedHash) {
      throw new HttpError(409, 'this version changed; review it again');
    }
    const planText = read(join(agentDir(root, current.storyId, current.agent), 'plan.md'));
    const accepted = acceptedPlan(root, current.storyId, current.agent);
    if (!planText || !accepted) throw new HttpError(409, 'plan must be accepted before editing copy');
    if (typeof body.planHash === 'string' && body.planHash && body.planHash !== textHash(planText)) {
      throw new HttpError(409, 'the plan changed; review it again');
    }
    const brief = readStoryBrief(root, current.storyId);
    const kit = loadKit(resolveKitDirForRequest(brief?.kit));
    const spec = current.hash
      ? readVersion(root, jobId, current.hash).spec
      : hydrateCopySpec(root, current.storyId, current.agent, jobId, kit);
    if (!spec) throw new HttpError(409, 'asset section not found in copy.md');
    const slotDefs = new Map(slotsFor(kit, spec.family, spec.layout, spec.channel).map((d) => [d.name, d]));
    const rawSlots = body.slots && typeof body.slots === 'object' ? (body.slots as Record<string, unknown>) : null;
    if (!rawSlots) throw new HttpError(400, 'missing slots');
    const updates: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawSlots)) {
      if (k === 'mediaPosition' && typeof v === 'string') {
        const cleanPos = sanitizeMediaPosition(v);
        if (cleanPos) updates.mediaPosition = cleanPos;
        continue;
      }
      const def = slotDefs.get(k);
      if (!def) continue;
      if (def.locked) throw new HttpError(409, `slot "${k}" is locked by the brand kit`);
      if (typeof v === 'string') updates[k] = v;
    }
    if (!Object.keys(updates).length) throw new HttpError(400, 'no editable slots provided');
    const scope: SlotPatchScope = body.scope === 'set' && spec.set ? 'set' : 'variant';
    // Fit describes one picture in one frame, so it never lands on a set's shared block.
    if (scope === 'set' && 'mediaFit' in updates) {
      throw new HttpError(400, 'mediaFit applies to one asset · save it with this asset, not the set');
    }
    const dir = agentDir(root, current.storyId, current.agent);
    const copyPath = join(dir, 'copy.md');
    if (!existsSync(copyPath)) throw new HttpError(409, 'copy.md not found');
    const patched = patchCopySlots(readFileSync(copyPath, 'utf8'), {
      jobId,
      setName: spec.set,
      scope,
      updates,
    });
    writeFileSync(copyPath, patched);
    const result = run(root, current.storyId, current.agent);
    return { ok: result.exit === 0, exit: result.exit, out: result.out, scope };
  }
  if (at(/^\/api\/jobs\/([a-z0-9-]+)\/layout$/)) {
    const jobId = m![1];
    const current = readCurrent(root, jobId);
    if (!current) throw new HttpError(404, 'no such asset');
    const newLayout = need(body.layout, 'layout').trim();
    const variants = listLayoutVariants(current.family);
    if (!variants.some((v) => v.id === newLayout)) {
      throw new HttpError(400, `unsupported layout "${newLayout}" for family "${current.family}"`);
    }
    const brief = readStoryBrief(root, current.storyId);
    const kit = loadKit(resolveKitDirForRequest(brief?.kit));
    const family = current.family as Family;
    if (!layoutAllowed(kit.families[family], newLayout, current.channel)) {
      throw new HttpError(400, `layout "${newLayout}" is not available on ${current.channel}`);
    }
    const mediaGap = layoutMediaGap(kit, family, newLayout);
    if (mediaGap) {
      throw new HttpError(
        409,
        `layout "${newLayout}" needs a ${mediaGap.join(' and ')} image in assets/defaults/ · add one, or switch to ${unlockedLayouts(kit, family).join(', ')}`,
      );
    }
    const dir = agentDir(root, current.storyId, current.agent);
    const planPath = join(dir, 'plan.md');
    const copyPath = join(dir, 'copy.md');
    if (!existsSync(planPath)) throw new HttpError(409, 'plan.md not found');
    if (!existsSync(copyPath)) throw new HttpError(409, 'copy.md not found');

    // Slots are layout-specific. Retarget the copy section first: a plan whose layout expects
    // slots the copy does not carry parses as a failure, and that blocks every asset in the
    // story, costing the review page all of its previews.
    const copyBefore = readFileSync(copyPath, 'utf8');
    const spec = hydrateCopySpec(root, current.storyId, current.agent, jobId, kit);
    let retarget;
    try {
      retarget = retargetCopySection({
        md: copyBefore,
        jobId,
        layout: newLayout,
        slotDefs: slotsFor(kit, family, newLayout, current.channel),
        material: readMaterial(root, current.storyId),
        inherited: readSetSlots(copyBefore, spec?.set),
        brandStatIds: kit.brandSources.map((s) => s.id),
        defaultImages: defaultImages(kit),
      });
    } catch (err) {
      throw new HttpError(409, err instanceof Error ? err.message : String(err));
    }
    if (retarget.missingRequired.length) {
      throw new HttpError(
        409,
        `switching to "${newLayout}" needs copy for ${retarget.missingRequired.join(', ')} — fill it in copy.md, or keep the current layout`,
      );
    }

    const planBefore = readFileSync(planPath, 'utf8');
    let updatedPlan: string;
    try {
      updatedPlan = patchPlanLayout(planBefore, jobId, newLayout);
    } catch (err) {
      throw new HttpError(400, err instanceof Error ? err.message : String(err));
    }

    // Any failure below restores these: a layout switch never costs the page a working preview.
    const snapshots = snapshotJobState(root, current.storyId, current.agent);
    writeFileSync(planPath, updatedPlan);
    writeFileSync(copyPath, retarget.md);
    appendEvent(storyDir(root, current.storyId), {
      type: 'plan.accepted',
      person: 'local',
      agent: current.agent,
      data: { planHash: textHash(updatedPlan) },
    });
    const result = run(root, current.storyId, current.agent);
    if (result.exit !== 0) {
      writeFileSync(planPath, planBefore);
      writeFileSync(copyPath, copyBefore);
      restoreJobState(snapshots);
      throw new HttpError(409, `layout switch blocked: ${result.out.split('\n')[0]}`);
    }
    return {
      ok: true,
      exit: 0,
      out: result.out,
      layout: newLayout,
      copy: { carried: retarget.carried, restored: retarget.restored, seeded: retarget.seeded, stashed: retarget.stashed },
    };
  }
  if (at(/^\/api\/jobs\/([a-z0-9-]+)\/rewrite-slot$/)) {
    const jobId = m![1];
    const current = readCurrent(root, jobId);
    if (!current) throw new HttpError(404, 'no such asset');
    const slotName = need(body.slotName, 'slotName').trim();
    const text = typeof body.text === 'string' ? body.text : '';
    const modeRaw = typeof body.mode === 'string' ? body.mode.trim() : 'shorten';
    const mode: RewriteMode =
      modeRaw === 'shorten' || modeRaw === 'punchier' || modeRaw === 'fix-warning' || modeRaw === 'custom'
        ? modeRaw
        : 'shorten';
    const brief = readStoryBrief(root, current.storyId);
    const kit = loadKit(resolveKitDirForRequest(brief?.kit));
    const material = readMaterial(root, current.storyId);
    const bannedWords = (kit.rules?.patterns ?? []).map((p) => p.pattern).filter(Boolean);
    const allowedUrls = [...new Set([...kit.claims.allowedUrls, ...material.urls])];
    const maxChars = typeof body.maxChars === 'number' && Number.isFinite(body.maxChars) ? body.maxChars : undefined;
    const warningMessage = typeof body.warningMessage === 'string' ? body.warningMessage : undefined;
    const instruction = typeof body.instruction === 'string' ? body.instruction : undefined;
    return await rewriteSlot({
      slotName,
      text,
      mode,
      maxChars,
      bannedWords,
      allowedUrls,
      warningMessage,
      instruction,
      brandName: kit.config.brandName || kit.config.name,
    });
  }
  if (at(/^\/api\/jobs\/([a-z0-9-]+)\/carousel-slides$/)) {
    const jobId = m![1];
    const current = readCurrent(root, jobId);
    if (!current) throw new HttpError(404, 'no such asset');
    const action = need(body.action, 'action').trim();
    const dir = agentDir(root, current.storyId, current.agent);
    const copyPath = join(dir, 'copy.md');
    if (!existsSync(copyPath)) throw new HttpError(409, 'copy.md not found');
    const rawMd = readFileSync(copyPath, 'utf8');
    let nextMd: string;
    try {
      if (action === 'reorder') {
        nextMd = reorderCarouselSlides(rawMd, jobId, Number(body.fromIndex), Number(body.toIndex));
      } else if (action === 'duplicate') {
        nextMd = duplicateCarouselSlide(rawMd, jobId, Number(body.index));
      } else if (action === 'add') {
        const afterIdx = typeof body.afterIndex === 'number' ? body.afterIndex : undefined;
        const tmpl = body.template && typeof body.template === 'object' ? (body.template as { headline?: string; body?: string }) : undefined;
        nextMd = addCarouselSlide(rawMd, jobId, afterIdx, tmpl);
      } else if (action === 'delete') {
        nextMd = deleteCarouselSlide(rawMd, jobId, Number(body.index));
      } else {
        throw new HttpError(400, `unknown carousel action "${action}"`);
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, err instanceof Error ? err.message : String(err));
    }
    writeFileSync(copyPath, nextMd);
    const result = run(root, current.storyId, current.agent);
    return { ok: result.exit === 0, exit: result.exit, out: result.out, action };
  }
  if (at(/^\/api\/jobs\/([a-z0-9-]+)\/unlink-slot$/)) {
    const jobId = m![1];
    const current = readCurrent(root, jobId);
    if (!current) throw new HttpError(404, 'no such asset');
    const slotName = need(body.slotName, 'slotName').trim();
    const value = typeof body.value === 'string' ? body.value : '';
    const brief = readStoryBrief(root, current.storyId);
    const kit = loadKit(resolveKitDirForRequest(brief?.kit));
    const spec = current.hash
      ? readVersion(root, jobId, current.hash).spec
      : hydrateCopySpec(root, current.storyId, current.agent, jobId, kit);
    const setName = typeof body.setName === 'string' && body.setName.trim() ? body.setName.trim() : (spec?.set ?? '');
    if (!setName) throw new HttpError(400, 'asset is not linked to a set');
    const dir = agentDir(root, current.storyId, current.agent);
    const copyPath = join(dir, 'copy.md');
    if (!existsSync(copyPath)) throw new HttpError(409, 'copy.md not found');
    const patched = unlinkVariantSlot(readFileSync(copyPath, 'utf8'), { jobId, setName, slotName, value });
    writeFileSync(copyPath, patched);
    const result = run(root, current.storyId, current.agent);
    return { ok: result.exit === 0, exit: result.exit, out: result.out, scope: 'variant' };
  }
  if (at(/^\/api\/stories\/([a-z0-9-]+)\/agents\/(claude|codex)\/copy-inline$/)) {
    const [, id, agent] = m!;
    const copyText = need(body.copy, 'copy');
    const dir = agentDir(root, id, agent);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'copy.md'), copyText);
    const result = run(root, id, agent);
    return { ok: result.exit === 0, exit: result.exit, out: result.out };
  }
  if (at(/^\/api\/stories\/([a-z0-9-]+)\/confirm$/)) {
    const [, id] = m!;
    const agents = body.agents ?? [...AGENTS]; // the page no longer picks; every agent writes
    if (!Array.isArray(agents) || !agents.length || agents.some((a) => !(AGENTS as readonly string[]).includes(a))) throw new HttpError(400, 'pick Claude, ChatGPT or both');
    if (!isConfirmed(root, id)) confirm(root, 'local', id);
    return generate(root, id, agents);
  }
  if (at(/^\/api\/stories\/([a-z0-9-]+)\/agents\/(claude|codex)\/plan\/(accept|revise)$/)) {
    const [, id, agent, action] = m!;
    // A writer still mid-turn rewrites plan.md after acceptance, which strands the accepted hash.
    if (action === 'accept' && status().some((run) => run.storyId === id && run.agent === agent && (run.state === 'queued' || run.state === 'running'))) {
      throw new HttpError(409, 'the writer is still working on this plan; wait for the run to finish');
    }
    const plan = read(join(agentDir(root, id, agent), 'plan.md'));
    if (plan === null) throw new HttpError(409, 'there is no plan yet');
    if (action === 'accept') {
      if (body.planHash !== textHash(plan)) throw new HttpError(409, 'the plan changed; review it again');
      const { errors } = parsePlan(plan, id, agent, loadKit(storyKitDir(root, id)));
      if (errors.length) throw new HttpError(409, 'the plan has errors');
      appendEvent(storyDir(root, id), { type: 'plan.accepted', person: 'local', agent, data: { planHash: textHash(plan) } });
    } else {
      feedback(root, id, agent, 'plan revision', need(body.text, 'text'));
      appendEvent(storyDir(root, id), { type: 'plan.revise', person: 'local', agent, data: { text: body.text } });
    }
    return generate(root, id, [agent]);
  }
  if (at(/^\/api\/stories\/([a-z0-9-]+)\/agents\/(claude|codex)\/review$/)) {
    const [, id, agent] = m!;
    if (!existsSync(join(storyDir(root, id), 'story.txt'))) throw new HttpError(404, 'no such story');
    const pair = deps.pickReviewer(agent as Provider, await deps.probeProviders());
    if (!pair) throw new HttpError(409, 'no second opinion is available on this computer');
    const key = `${id}:${agent}`;
    if (ctx.reviewing.has(key)) return { started: true };
    ctx.reviewing.add(key);
    deps.runReview(root, id, agent as Provider).catch(() => {}).finally(() => ctx.reviewing.delete(key));
    return { started: true };
  }
  if (at(/^\/api\/jobs\/([a-z0-9-]+)\/approve$/)) {
    approve(root, m![1], need(body.hash, 'hash'));
    return { ok: true };
  }
  if (at(/^\/api\/jobs\/([a-z0-9-]+)\/changes$/)) {
    const current = readCurrent(root, m![1]);
    if (!current) throw new HttpError(404, 'no such asset');
    const text = need(body.text, 'text');
    const submittedHash = typeof body.hash === 'string' && body.hash.trim() ? body.hash.trim() : null;
    // A nulled hash is not a version to approve. Changes are allowed only while a BLOCK finding
    // is current and the accepted plan hash still matches. Do not approve.
    if (current.hash === null) {
      if (submittedHash !== null || !current.findings.some((f) => f.sev === 'BLOCK')) {
        throw new HttpError(409, 'this version changed; review it again');
      }
      const planText = read(join(agentDir(root, current.storyId, current.agent), 'plan.md'));
      const accepted = acceptedPlan(root, current.storyId, current.agent);
      if (!planText || !accepted || body.planHash !== textHash(planText)) {
        throw new HttpError(409, 'the plan changed; review it again');
      }
    } else if (current.hash !== submittedHash) {
      throw new HttpError(409, 'this version changed; review it again');
    }
    const currentSlots = current.hash ? readVersion(root, current.jobId, current.hash).spec.slots : {};
    const directive = buildScopedChangeDirective(current.jobId, current.family, currentSlots, text);
    feedback(root, current.storyId, current.agent, `changes for ${current.jobId}`, directive);
    appendEvent(storyDir(root, current.storyId), { type: 'changes.requested', person: 'local', agent: current.agent, data: { jobId: current.jobId, hash: current.hash, text } });
    return generate(root, current.storyId, [current.agent]);
  }
  if (at(/^\/api\/stories\/([a-z0-9-]+)\/approve-clean$/)) {
    const [, id] = m!;
    // Only the versions the page showed, and only those with no BLOCK or REVIEW finding.
    const seen: { jobId: string; hash: string }[] = Array.isArray(body.assets) ? body.assets : [];
    const currentAssets = storyAssets(root, id);
    const skippedStale: string[] = [];
    for (const s of seen) {
      const cur = currentAssets.find((a) => a.jobId === s.jobId);
      if (cur && cur.hash && s.hash && cur.hash !== s.hash) skippedStale.push(s.jobId);
    }
    const clean = currentAssets.filter((a) =>
      a.hash && !a.approved && !a.changesRequested
      && !a.findings.some((f) => f.sev === 'BLOCK' || f.sev === 'REVIEW')
      && seen.some((s) => s.jobId === a.jobId && s.hash === a.hash));
    if (seen.length > 0 && clean.length === 0 && skippedStale.length > 0) {
      throw new HttpError(409, `${skippedStale.length} asset(s) changed since you viewed them; refresh and review again`);
    }
    for (const a of clean) approve(root, a.jobId, a.hash!);
    return { approved: clean.map((a) => a.jobId), skippedStale };
  }
  if (at(/^\/api\/stories\/([a-z0-9-]+)\/export$/)) return exportStory(root, m![1]);
  if (path === '/api/onboarding/extract-url') {
    return extractUrlTokens(need(body.url, 'website URL'));
  }
  if (path === '/api/onboarding/scan-url') {
    const url = need(body.url, 'website URL');
    const guideNotes = typeof body.guideNotes === 'string' ? body.guideNotes : '';
    const crawl = await crawlSite(url);
    const voice = mineVoiceAndLexicon(crawl.brandName, crawl.copySamples, guideNotes);
    const missing: string[] = [];
    if (!crawl.tokens.primary) missing.push('primary-color');
    if (!crawl.tokens.sansFont) missing.push('font');
    if (!crawl.tokens.logoUrl) missing.push('logo');
    if (crawl.copySamples.length < 2 && !guideNotes.trim()) missing.push('copy-samples');
    return {
      brandName: crawl.brandName,
      tokens: { ...crawl.tokens, homepageCopy: crawl.copySamples },
      voice,
      business: crawl.business,
      opengraph: crawl.opengraph,
      images: crawl.images,
      pagesCrawled: crawl.pagesCrawled,
      sitemapUrl: crawl.sitemapUrl,
      missing,
    };
  }
  if (path === '/api/onboarding/scan-folder') {
    const folderPath = need(body.folderPath, 'folder path').trim();
    const guideNotes = typeof body.guideNotes === 'string' ? body.guideNotes : '';
    const crawl = await crawlBrandDirectory(folderPath);
    const voice = mineVoiceAndLexicon(crawl.brandName, crawl.copySamples, guideNotes);
    return {
      brandName: crawl.brandName,
      tokens: { ...crawl.tokens, homepageCopy: crawl.copySamples },
      voice,
      business: crawl.business,
      opengraph: crawl.opengraph,
      images: crawl.images,
      pagesCrawled: crawl.pagesCrawled,
      fontsDetected: crawl.fontFiles,
      guidesDetected: crawl.guideFiles,
      templatesDetected: crawl.templateCandidates,
      missing: [],
    };
  }
  if (path === '/api/onboarding/activate-kit') {
    const slug = need(body.slug, 'kit slug').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new HttpError(400, 'invalid kit slug');
    const kitsDir = process.env.MAGNETIZE_HOME
      ? join(process.env.MAGNETIZE_HOME, 'brand-kit')
      : process.env.DIALED_BRAND_KITS_DIR || KITS_DIR;
    const dir = join(kitsDir, slug);
    if (!existsSync(dir)) throw new HttpError(404, 'no such kit');
    process.env.MAGNETIZE_KIT = slug;
    process.env.DIALED_KIT = slug;
    process.env.DIALED_BRAND_KIT = dir;
    // Media gaps are advisory: activation always succeeds and records what the human acknowledged.
    const mediaGate = deps.mediaGateForKit(dir);
    const gapsAcknowledged = body.acknowledgeGaps === true;
    if (!mediaGate.ok) {
      try {
        writeFileSync(
          join(dir, 'media-gaps.json'),
          JSON.stringify({ at: new Date().toISOString(), acknowledged: gapsAcknowledged, gate: mediaGate }, null, 2) + '\n',
        );
      } catch {}
    }
    return { ok: true, slug, kitDir: dir, reviewUrl: `/review?kit=${encodeURIComponent(slug)}&new=1`, mediaGate, gapsAcknowledged };
  }
  if (path === '/api/onboarding/parse-guide') {
    const filename = need(body.filename, 'filename');
    const base64 = need(body.contentBase64, 'file content');
    const tmpDir = join(root, '.tmp-guide');
    mkdirSync(tmpDir, { recursive: true });
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = join(tmpDir, safeName);
    writeFileSync(filePath, Buffer.from(base64, 'base64'));
    const { text } = await readGuide(filePath);
    return { filename: safeName, text: text.slice(0, 8000) };
  }
  if (path === '/api/onboarding/draft-voice') {
    const brandName = typeof body.brandName === 'string' && body.brandName.trim() ? body.brandName.trim() : 'Brand';
    const samples = Array.isArray(body.samples) ? body.samples.filter((s: unknown): s is string => typeof s === 'string') : [];
    const guideNotes = typeof body.guideNotes === 'string' ? body.guideNotes : '';
    return mineVoiceAndLexicon(brandName, samples, guideNotes);
  }
  if (path === '/api/onboarding/mine-voice-url') {
    const rawInput = typeof body.url === 'string' ? body.url : Array.isArray(body.urls) ? body.urls.join('\n') : '';
    const rawUrls = rawInput
      .split(/[\n,]+/)
      .map((u: string) => u.trim())
      .filter(Boolean)
      .slice(0, 6);
    if (!rawUrls.length) throw new HttpError(400, 'website URL required');
    const validUrls: string[] = [];
    for (const u of rawUrls) {
      if (isBlockedUrl(u)) throw new HttpError(400, `blocked or invalid URL: ${u}`);
      validUrls.push(u);
    }
    const brandName = typeof body.brandName === 'string' && body.brandName.trim() ? body.brandName.trim() : '';
    const guideNotes = typeof body.guideNotes === 'string' ? body.guideNotes : '';
    const existingSamples = Array.isArray(body.existingSamples)
      ? body.existingSamples.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
      : [];

    const settled = await Promise.allSettled(validUrls.map((u) => crawlSite(u, { maxPages: 1 })));
    const extractedSamples: string[] = [];
    const sources: Array<{ url: string; count: number; ok: boolean }> = [];
    let resolvedBrand = brandName;

    for (let i = 0; i < validUrls.length; i++) {
      const r = settled[i];
      if (r.status === 'fulfilled') {
        const pageSamples = r.value.copySamples.slice(0, 8);
        if (!resolvedBrand && r.value.brandName) resolvedBrand = r.value.brandName;
        extractedSamples.push(...pageSamples);
        sources.push({ url: validUrls[i], count: pageSamples.length, ok: true });
      } else {
        sources.push({ url: validUrls[i], count: 0, ok: false });
      }
    }

    const dedupedExtracted = [...new Set(extractedSamples)].slice(0, 24);
    const mergedSamples = [...new Set([...dedupedExtracted, ...existingSamples])].slice(0, 60);
    const voice = mineVoiceAndLexicon(resolvedBrand || 'Brand', mergedSamples, guideNotes);
    return {
      ...voice,
      voice,
      samples: dedupedExtracted,
      extractedSamples: dedupedExtracted,
      sources,
      totalMined: dedupedExtracted.length,
    };
  }
  if (path === '/api/onboarding/save-kit') {
    const slug = need(body.slug, 'kit slug').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new HttpError(400, 'invalid kit slug');
    const brandName = need(body.brandName, 'brand name').trim();
    const kitsDir = process.env.MAGNETIZE_HOME
      ? join(process.env.MAGNETIZE_HOME, 'brand-kit')
      : process.env.DIALED_BRAND_KITS_DIR || KITS_DIR;
    const dir = join(kitsDir, slug);
    if (!existsSync(dir)) {
      initBrandKit(slug, {
        brandName,
        site: typeof body.site === 'string' ? body.site : undefined,
        primary: typeof body.primary === 'string' ? body.primary : undefined,
      }, kitsDir);
    }
    // Persist full 4+ color palette & captured fonts into tokens.json
    const tokensPath = join(dir, 'tokens.json');
    if (existsSync(tokensPath)) {
      const existingTokens = JSON.parse(readFileSync(tokensPath, 'utf8')) as Record<string, any>;
      existingTokens.colors = {
        ...(existingTokens.colors ?? {}),
        ...(typeof body.primary === 'string' && body.primary ? { primary: body.primary } : {}),
        ...(typeof body.secondary === 'string' && body.secondary ? { secondary: body.secondary } : {}),
        ...(typeof body.accent === 'string' && body.accent ? { accent: body.accent } : {}),
        ...(typeof body.background === 'string' && body.background ? { background: body.background } : {}),
        ...(typeof body.darkBackground === 'string' && body.darkBackground ? { darkBackground: body.darkBackground } : {}),
      };
      if (Array.isArray(body.gradients) && body.gradients.length) {
        existingTokens.gradients = body.gradients;
      }
      const resolvedBodyFont = (typeof body.bodyFont === 'string' && body.bodyFont.trim())
        ? body.bodyFont.trim()
        : (typeof body.sansFont === 'string' && body.sansFont.trim() ? body.sansFont.trim() : '');
      const resolvedHeadingFont = (typeof body.headingFont === 'string' && body.headingFont.trim())
        ? body.headingFont.trim()
        : resolvedBodyFont;
      if (resolvedBodyFont) {
        existingTokens.fonts = {
          ...(existingTokens.fonts ?? {}),
          sans: resolvedBodyFont,
          heading: resolvedHeadingFont,
          body: resolvedBodyFont,
        };
      }
      if (Array.isArray(body.fonts) && body.fonts.length) {
        existingTokens.fonts = { ...(existingTokens.fonts ?? {}), detected: body.fonts };
      }
      if (Array.isArray(body.fontDetails) && body.fontDetails.length) {
        existingTokens.fonts = { ...(existingTokens.fonts ?? {}), details: body.fontDetails };
      }
      if (Array.isArray(body.typeScale) && body.typeScale.length) {
        existingTokens.typography = { ...(existingTokens.typography ?? {}), scale: body.typeScale };
      }
      writeFileSync(tokensPath, JSON.stringify(existingTokens, null, 2) + '\n');
      syncKitTheme(dir);
    }
    if (typeof body.voiceMarkdown === 'string' && body.voiceMarkdown.trim()) {
      mkdirSync(join(dir, 'playbooks'), { recursive: true });
      writeFileSync(join(dir, 'playbooks', 'voice.md'), body.voiceMarkdown.trim() + '\n');
    }
    if (Array.isArray(body.bannedPatterns) && body.bannedPatterns.length) {
      mkdirSync(join(dir, 'rules'), { recursive: true });
      const patterns = body.bannedPatterns
        .filter((p: unknown): p is string => typeof p === 'string' && p.trim().length > 0)
        .map((pattern: string) => ({ pattern: pattern.trim(), reason: 'Brand banned rule' }));
      writeFileSync(join(dir, 'rules', 'banned.json'), JSON.stringify({ patterns }, null, 2) + '\n');
    }
    let uploadedDefaultImage = false;
    if (Array.isArray(body.triagedFiles)) {
      for (const f of body.triagedFiles) {
        if (!f || typeof f.name !== 'string' || typeof f.role !== 'string' || f.role === 'skip') continue;
        if (typeof f.contentBase64 !== 'string' || !f.contentBase64) continue;
        const safeName = f.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const isDefaultImage = f.role === 'default-image';
        const subDir =
          f.role === 'font' ? join(dir, 'fonts')
          : isDefaultImage ? join(dir, 'assets', 'defaults')
          : join(dir, 'assets');
        mkdirSync(subDir, { recursive: true });
        writeFileSync(join(subDir, safeName), Buffer.from(f.contentBase64, 'base64'));
        if (isDefaultImage) uploadedDefaultImage = true;
      }
    }
    const oneLiner = typeof body.oneLiner === 'string' ? body.oneLiner.trim() : '';
    const offerings = Array.isArray(body.offerings) ? body.offerings.filter((o: unknown): o is string => typeof o === 'string' && o.trim().length > 0) : [];
    const ctas = Array.isArray(body.ctas) ? body.ctas.filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0) : [];
    const audiences = Array.isArray(body.audiences) ? body.audiences.filter((a: unknown): a is string => typeof a === 'string' && a.trim().length > 0) : [];
    const testimonials = Array.isArray(body.testimonials)
      ? body.testimonials.filter((t: unknown): t is { quote: string; author?: string } => Boolean(t && typeof (t as { quote?: unknown }).quote === 'string' && (t as { quote: string }).quote.trim()))
      : [];
    if (oneLiner || offerings.length || ctas.length || audiences.length || testimonials.length) {
      mkdirSync(join(dir, 'sources'), { recursive: true });
      writeFileSync(join(dir, 'sources', 'business.json'), JSON.stringify({ oneLiner, offerings, ctas, audiences, testimonials }, null, 2) + '\n');
    }
    if (Array.isArray(body.voiceSamples) && body.voiceSamples.length) {
      mkdirSync(join(dir, 'sources'), { recursive: true });
      const samples = body.voiceSamples.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0);
      writeFileSync(join(dir, 'sources', 'voice-corpus.json'), JSON.stringify({ samples }, null, 2) + '\n');
    }
    const capturedImages = Array.isArray(body.capturedImages) && body.capturedImages.length > 0;
    if (capturedImages) {
      await downloadCapturedMedia(dir, body.capturedImages);
    }
    if (Array.isArray(body.templateInboxFiles)) {
      const inboxDir = join(dir, 'templates', 'inbox');
      mkdirSync(inboxDir, { recursive: true });
      for (const t of body.templateInboxFiles) {
        if (!t || typeof t.name !== 'string' || typeof t.contentBase64 !== 'string' || !t.contentBase64) continue;
        const safeName = t.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        writeFileSync(join(inboxDir, safeName), Buffer.from(t.contentBase64, 'base64'));
      }
    }
    const problems = checkKit(dir);
    const completeness = writeKitCheckMd(dir);
    const contrastReport = evaluatePaletteContrast({
      primary: typeof body.primary === 'string' ? body.primary : undefined,
      secondary: typeof body.secondary === 'string' ? body.secondary : undefined,
      accent: typeof body.accent === 'string' ? body.accent : undefined,
      background: typeof body.background === 'string' ? body.background : undefined,
    });
    // Media curation runs in the background: the save never waits on a vision model. Enqueue last,
    // so the curator only ever sees a kit whose files and theme are already on disk.
    const curationTriggerForSave: CurationTrigger | null = capturedImages ? 'extraction' : uploadedDefaultImage ? 'upload' : null;
    let mediaCuration: { jobId: string; state: CurationJobState; slug: string; url: string } | null = null;
    if (curationTriggerForSave) {
      try {
        const job = deps.enqueueCuration(dir, {
          trigger: curationTriggerForSave,
          runner: deps.curateMedia,
          brandName: loadKit(dir).config.brandName,
        });
        mediaCuration = { jobId: job.jobId, state: job.state, slug, url: `/media?kit=${encodeURIComponent(slug)}` };
      } catch {
        mediaCuration = null;
      }
    }
    // The saved kit's readiness is reported, never enforced: onboarding can finish with media gaps.
    const mediaGate = deps.mediaGateForKit(dir);
    return {
      slug,
      kitDir: dir,
      problems,
      families: [...STUDIO_SMOKE_FAMILIES],
      completeness,
      contrastReport,
      mediaCuration,
      mediaGate,
    };
  }
  if (path === '/api/media/reclassify') {
    const slug = need(body.kit, 'kit').trim().toLowerCase();
    const rawFile = need(body.file, 'file').trim().replace(/^assets\/defaults\//, '');
    const newRole = need(body.role, 'role').trim() as MediaRole;
    if (!rawFile || rawFile.includes('/') || rawFile.includes('\\') || rawFile.includes('..')) throw new HttpError(400, 'invalid file name');
    const rolePrefix: Record<MediaRole, string> = {
      product: 'product',
      lifestyle: 'lifestyle',
      decoration: 'graphic',
      'client.logo': 'client-logo',
      'employee.avatar': 'avatar',
      'og:image': 'og-image',
    };
    const prefix = rolePrefix[newRole];
    if (!prefix) throw new HttpError(400, 'invalid media role');
    const kitDir = resolveKitDirForRequest(slug);
    const defaultsDir = join(kitDir, 'assets', 'defaults');
    const srcPath = join(defaultsDir, rawFile);
    if (!existsSync(srcPath)) throw new HttpError(404, 'media file not found');
    const ext = rawFile.split('.').pop()?.toLowerCase() || 'png';
    const rawStem = rawFile.slice(0, -(ext.length + 1));
    const stripRolePrefix = (s: string): string =>
      s.replace(/^(?:client-logo|client-avatar|employee-avatar|og-image|product|lifestyle|graphic|decoration|avatar|thumbnail|icon)-/i, '');
    const customSlug = typeof body.newName === 'string' ? body.newName.trim() : '';
    const basePart = (customSlug ? stripRolePrefix(customSlug) : stripRolePrefix(rawStem))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);

    let nextName: string;
    if (basePart && !/^\d+$/.test(basePart)) {
      nextName = `${prefix}-${basePart}.${ext}`;
      let dup = 2;
      while (existsSync(join(defaultsDir, nextName)) && nextName !== rawFile) {
        nextName = `${prefix}-${basePart}-${dup}.${ext}`;
        dup++;
      }
    } else {
      let idx = 1;
      nextName = `${prefix}-${idx}.${ext}`;
      while (existsSync(join(defaultsDir, nextName)) && nextName !== rawFile) {
        idx++;
        nextName = `${prefix}-${idx}.${ext}`;
      }
    }
    if (nextName !== rawFile) renameSync(srcPath, join(defaultsDir, nextName));
    const manifest = writeMediaManifest(kitDir);
    return { ok: true, oldFile: rawFile, newFile: nextName, role: newRole, assets: manifest.assets };
  }
  if (path === '/api/media/delete') {
    const slug = need(body.kit, 'kit').trim().toLowerCase();
    const rawFile = need(body.file, 'file').trim().replace(/^assets\/defaults\//, '');
    if (!rawFile || rawFile.includes('/') || rawFile.includes('\\') || rawFile.includes('..')) throw new HttpError(400, 'invalid file name');
    const kitDir = resolveKitDirForRequest(slug);
    const targetPath = join(kitDir, 'assets', 'defaults', rawFile);
    if (!existsSync(targetPath)) throw new HttpError(404, 'media file not found');
    rmSync(targetPath, { force: true });
    const manifest = writeMediaManifest(kitDir);
    return { ok: true, deleted: rawFile, assets: manifest.assets };
  }
  if (path === '/api/media/curate') {
    const slug = need(body.kit, 'kit').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new HttpError(400, 'invalid kit');
    const kitDir = resolveKitDirForRequest(slug);
    const kit = loadKit(kitDir);
    const before = deps.latestCurationJob(kitDir);
    // enqueueCuration coalesces a second request onto a queued job for the same kit.
    const job = deps.enqueueCuration(kitDir, {
      trigger: curationTrigger(body.trigger),
      runner: deps.curateMedia,
      brandName: kit.config.brandName,
    });
    return new AcceptedReply({ job, reused: before?.jobId === job.jobId });
  }
  if (path === '/api/media/gap-crawl') {
    const slug = need(body.kit, 'kit').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new HttpError(400, 'invalid kit');
    const kitDir = resolveKitDirForRequest(slug);
    const kit = loadKit(kitDir);
    const before = deps.latestCurationJob(kitDir);
    // Discovery runs inside the job and never throws: a failed crawl still curates the media already on disk.
    const job = deps.enqueueCuration(kitDir, {
      trigger: 'gap-crawl',
      runner: async (dir, opts) => {
        try {
          const gate = deps.mediaGateForKit(dir);
          if (gate.deficits.length) await deps.discoverMissingMedia(dir, gate.deficits);
        } catch {}
        return deps.curateMedia(dir, opts);
      },
      brandName: kit.config.brandName,
    });
    return new AcceptedReply({ job, reused: before?.jobId === job.jobId });
  }
  if (path === '/api/bridge/submit') {
    if (!body || typeof body.kind !== 'string') throw new HttpError(400, 'missing bridge submission kind');
    ctx.bridge.onBridgeSubmit?.(body as BridgeSubmission);
    return { ok: true, message: 'Sent back to your agent.' };
  }
  if (at(/^\/api\/runs\/([a-f0-9]+)\/cancel$/)) {
    cancel(m![1]);
    return { ok: true };
  }
  throw new HttpError(404, 'not found');
}

export function serve(rootDir: string, port = 4790, reviewerDeps: Partial<ReviewerDeps> = {}, bridge: BridgeHooks = {}) {
  mkdirSync(rootDir, { recursive: true });
  const root = realpathSync(rootDir);
  const ctx: Ctx = { root, deps: { ...realDeps, ...reviewerDeps }, reviewing: new Set(), bridge };
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port,
    maxRequestBodySize: 15_000_000,
    // Auto-curate runs several vision batches inline; Bun's default idle timeout would cut it off.
    idleTimeout: 255,
    async fetch(req) {
      const url = new URL(req.url);
      const hosts = [`127.0.0.1:${server.port}`, `localhost:${server.port}`];
      try {
        // DNS rebinding and cross-site requests: this server holds the human gates.
        if (!hosts.includes(req.headers.get('host') ?? '')) throw new HttpError(403, 'wrong host');
        if (req.method === 'POST') {
          const origin = req.headers.get('origin');
          const pageHeader = req.headers.get('x-magnetize') === 'page' || req.headers.get('x-dialed') === 'page';
          if (!origin || !hosts.some((h) => origin === `http://${h}`) || !pageHeader) {
            throw new HttpError(403, 'only the review page can do this');
          }
        }
        if (req.method === 'GET' && url.pathname === '/api/brand-logo') {
          const kitDir = resolveKitDirForRequest(url.searchParams.get('kit'));
          const base = realpathSync(kitDir);
          for (const name of ['logo.svg', 'logo.png']) {
            const candidate = join(base, 'assets', name);
            if (!existsSync(candidate)) continue;
            const file = realpathSync(candidate);
            if (!file.startsWith(base + '/')) throw new HttpError(400, 'logo is outside brand kit');
            const type = name.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
            return new Response(new Uint8Array(readFileSync(file)), {
              headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
            });
          }
          throw new HttpError(404, 'no brand logo');
        }
        if (req.method === 'GET' && url.pathname === '/api/onboarding/media-proxy') {
          const target = url.searchParams.get('url') || '';
          if (!target || isBlockedUrl(target)) throw new HttpError(400, 'invalid media url');
          const upstream = await fetch(target, {
            signal: AbortSignal.timeout(8_000),
            headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36' },
          });
          if (!upstream.ok) throw new HttpError(404, 'media not reachable');
          const ct = (upstream.headers.get('content-type') || '').toLowerCase();
          if (!ct.startsWith('image/')) throw new HttpError(415, 'not an image');
          const buf = new Uint8Array(await upstream.arrayBuffer());
          if (buf.byteLength < 64 || buf.byteLength > 3 * 1024 * 1024) throw new HttpError(415, 'invalid image size');
          return new Response(buf, {
            headers: { 'content-type': ct, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' },
          });
        }
        const smoke = /^\/api\/onboarding\/smoke-preview\/([a-z0-9-]+)\/([a-z-]+)$/.exec(url.pathname);
        if (req.method === 'GET' && smoke) {
          const [, slug, family] = smoke;
          if (!(SMOKE_FAMILIES as readonly string[]).includes(family)) throw new HttpError(404, 'unknown family');
          const kitsDir = process.env.MAGNETIZE_HOME
            ? join(process.env.MAGNETIZE_HOME, 'brand-kit')
            : process.env.DIALED_BRAND_KITS_DIR || KITS_DIR;
          const dir = join(kitsDir, slug);
          if (!existsSync(dir)) throw new HttpError(404, 'no such kit');
          const html = renderSmokePreview(dir, family as SmokeFamily);
          return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'SAMEORIGIN' } });
        }
        if (req.method === 'GET' && url.pathname === '/review') {
          return new Response(Bun.file(join(PKG, 'web/review.html')), {
            headers: { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' },
          });
        }
        if (req.method === 'GET' && url.pathname === '/web/review-editor.js') {
          return new Response(Bun.file(join(PKG, 'web/review-editor.js')), {
            headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' },
          });
        }
        if (req.method === 'GET' && url.pathname === '/web/review-carousel.js') {
          return new Response(Bun.file(join(PKG, 'web/review-carousel.js')), {
            headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' },
          });
        }
        if (req.method === 'GET' && url.pathname === '/onboarding') {
          return new Response(Bun.file(join(PKG, 'web/onboarding.html')), {
            headers: { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' },
          });
        }
        if (req.method === 'GET' && url.pathname === '/api/media/file') {
          const slug = url.searchParams.get('kit');
          const file = (url.searchParams.get('file') || '').trim().replace(/^assets\/defaults\//, '');
          if (!file || file.includes('/') || file.includes('\\') || file.includes('..')) throw new HttpError(400, 'invalid file');
          const kitDir = resolveKitDirForRequest(slug);
          const filePath = join(kitDir, 'assets', 'defaults', file);
          if (!existsSync(filePath)) throw new HttpError(404, 'file not found');
          const ext = file.split('.').pop()?.toLowerCase() || '';
          const ct = ext === 'svg' ? 'image/svg+xml' : ext === 'webp' ? 'image/webp' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'avif' ? 'image/avif' : 'image/png';
          return new Response(Bun.file(filePath), {
            headers: { 'content-type': ct, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
          });
        }
        if (req.method === 'GET' && url.pathname === '/media') {
          return new Response(Bun.file(join(PKG, 'web/media.html')), {
            headers: { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' },
          });
        }
        if (req.method === 'GET' && url.pathname === '/traces') {
          return new Response(Bun.file(join(PKG, 'web/traces.html')), {
            headers: { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' },
          });
        }
        if (req.method === 'GET' && url.pathname === '/') {
          return Response.redirect(new URL('/review', url), 302);
        }
        const htmlSlide = /^\/api\/jobs\/([a-z0-9-]+)\/html\/([0-9a-f]{16})\/slide\/(\d+)$/.exec(url.pathname);
        if (req.method === 'GET' && htmlSlide) {
          const [, jobId, hash, n] = htmlSlide;
          const index = Number(n);
          if (!Number.isSafeInteger(index) || index < 1) throw new HttpError(400, 'slide number must be a positive whole number');
          if (!existsSync(join(jobDir(root, jobId), 'versions', hash))) throw new HttpError(404, 'no such version');
          const cur = readCurrent(root, jobId);
          const brief = cur ? readStoryBrief(root, cur.storyId) : null;
          const kitDir = resolveKitDirForRequest(brief?.kit);
          const html = renderSlideHtml(root, jobId, hash, index, kitDir);
          if (!html) throw new HttpError(404, 'no such slide');
          return new Response(html, {
            headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' },
          });
        }
        const htmlAsset = /^\/api\/jobs\/([a-z0-9-]+)\/html\/([0-9a-f]{16})$/.exec(url.pathname);
        if (req.method === 'GET' && htmlAsset) {
          const [, jobId, hash] = htmlAsset;
          if (!existsSync(join(jobDir(root, jobId), 'versions', hash))) throw new HttpError(404, 'no such version');
          const cur = readCurrent(root, jobId);
          const brief = cur ? readStoryBrief(root, cur.storyId) : null;
          const kitDir = resolveKitDirForRequest(brief?.kit);
          const { html, family } = renderHtml(root, jobId, hash, kitDir);
          return new Response(html, {
            headers: {
              'content-type': family === 'text' ? 'text/plain; charset=utf-8' : 'text/html; charset=utf-8',
              'cache-control': 'no-store',
              'x-frame-options': 'SAMEORIGIN',
            },
          });
        }
        const preview = /^\/api\/jobs\/([a-z0-9-]+)\/preview\/([0-9a-f]{16})$/.exec(url.pathname);
        if (req.method === 'GET' && preview) {
          const [, jobId, hash] = preview;
          if (!existsSync(join(jobDir(root, jobId), 'versions', hash))) throw new HttpError(404, 'no such version');
          const cur = readCurrent(root, jobId);
          const brief = cur ? readStoryBrief(root, cur.storyId) : null;
          const kitDir = resolveKitDirForRequest(brief?.kit);
          const bytes = await renderPreview(root, jobId, hash, kitDir);
          const isText = readVersion(root, jobId, hash).spec.family === 'text';
          return new Response(new Uint8Array(bytes), { headers: { 'content-type': isText ? 'text/plain; charset=utf-8' : 'image/png', 'cache-control': 'no-store' } });
        }
        const slide = /^\/api\/jobs\/([a-z0-9-]+)\/preview\/([0-9a-f]{16})\/slide\/(\d+)$/.exec(url.pathname);
        if (req.method === 'GET' && slide) {
          const [, jobId, hash, n] = slide;
          const index = Number(n);
          if (!Number.isSafeInteger(index) || index < 1) throw new HttpError(400, 'slide number must be a positive whole number');
          if (!existsSync(join(jobDir(root, jobId), 'versions', hash))) throw new HttpError(404, 'no such version');
          const cur = readCurrent(root, jobId);
          const brief = cur ? readStoryBrief(root, cur.storyId) : null;
          const kitDir = resolveKitDirForRequest(brief?.kit);
          let bytes: Uint8Array | null;
          try {
            bytes = await renderSlide(root, jobId, hash, index, kitDir);
          } catch (error) {
            console.error(`slide ${jobId}/${hash}/${index}: ${(error as Error).message}`);
            const changed = /changed on disk|ENOENT|JSON|Unexpected|no such/i.test((error as Error).message);
            throw new HttpError(changed ? 409 : 500, changed ? 'this version is missing or changed; run the agent again and re-review' : 'could not render this slide');
          }
          if (!bytes) throw new HttpError(404, 'no such slide');
          return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
        }
        const body = req.method === 'POST' ? await req.json().catch(() => ({})) : undefined;
        const result = await api(ctx, req.method, url.pathname, body ?? {}, url.searchParams);
        if (result instanceof AcceptedReply) {
          return Response.json(result.payload, { status: 202, headers: { 'cache-control': 'no-store' } });
        }
        return Response.json(result, { headers: { 'cache-control': 'no-store' } });
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 400;
        return Response.json({ error: (error as Error).message }, { status });
      }
    },
  });
  return {
    port: server.port!,
    url: `http://127.0.0.1:${server.port}`,
    async stop() {
      server.stop(true);
      await shutdownAgents();
      await closeBrowser();
    },
  };
}
