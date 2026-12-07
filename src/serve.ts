// Review page and its API. Loopback only. Every human decision (confirm, accept, approve, export) lives here.
import { strictClaims } from './policy';
import { appendFileSync, existsSync, readFileSync, realpathSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { appendEvent, readEvents } from './store';
import { addStory, confirm, isConfirmed, readMaterial, storyDir } from './source';
import { acceptedPlan, agentDir, AGENTS, run, textHash } from './run';
import { cancel, generate, shutdownAgents, status } from './agents';
import { jobDir, readCurrent, readVersion, verifyVersion } from './assemble';
import { listStoryIds, storyAssets } from './state';
import { closeBrowser, renderPreview, renderSlide, slideCount } from './preview';
import { exportStory } from './export';
import { activeKitDir, KITS_DIR, loadKit } from './kit';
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
import { parsePlan } from './plan';
import { readBrandLogo } from './onboarding';
import * as detect from './reviewer-detect';
import * as runner from './reviewer';
import type { Provider, ReviewFile } from './reviewer-types';
import type { BridgeSubmission } from './bridge';

export type BridgeHooks = {
  onBridgeSubmit?: (payload: BridgeSubmission) => void;
};

// Reviewer pieces are injectable so tests never touch a real CLI.
export type ReviewerDeps = {
  probeProviders: typeof detect.probeProviders; pickReviewer: typeof detect.pickReviewer;
  readReview: typeof runner.readReview; runReview: typeof runner.runReview;
};
type Ctx = { root: string; deps: ReviewerDeps; reviewing: Set<string>; bridge: BridgeHooks };
const realDeps: ReviewerDeps = { ...detect, ...runner };
const PROVIDER_LIST: readonly string[] = ['claude', 'codex', 'agy'];

const PKG = resolve(import.meta.dir, '..');

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : null);

function storyView(ctx: Ctx, id: string) {
  const { root } = ctx;
  const dir = storyDir(root, id);
  if (!existsSync(join(dir, 'story.txt'))) throw new HttpError(404, 'no such story');
  const kit = loadKit(activeKitDir());
  const runs = status().filter((r) => r.storyId === id);
  return {
    storyId: id,
    text: readFileSync(join(dir, 'story.txt'), 'utf8'),
    kit: readMaterial(root, id),
    confirmed: isConfirmed(root, id) || !strictClaims(),
    agents: AGENTS.map((agent) => {
      const plan = read(join(agentDir(root, id, agent), 'plan.md'));
      const mine = runs.filter((r) => r.agent === agent);
      return {
        agent,
        plan: plan === null ? null : { hash: textHash(plan), ...parsePlan(plan, id, agent, kit) },
        accepted: !!acceptedPlan(root, id, agent),
        run: mine.at(-1) ?? null,
        review: ((): ReviewFile | null => { try { return ctx.deps.readReview(root, id, agent); } catch { return null; } })(),
        reviewing: ctx.reviewing.has(`${id}:${agent}`),
      };
    }),
    assets: storyAssets(root, id).map((a) => {
      const version = a.hash ? readVersion(root, a.jobId, a.hash) : null;
      let slides = 0;
      try { if (a.family === 'carousel' && a.hash) slides = slideCount(root, a.jobId, a.hash); } catch {}
      return { ...a, slides, text: a.family === 'text' && version ? version.resolved.values : null };
    }),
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
  verifyVersion(root, jobId, hash);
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

async function api(ctx: Ctx, method: string, path: string, body: any): Promise<unknown> {
  const { root, deps } = ctx;
  let m: RegExpExecArray | null;
  const at = (re: RegExp) => (m = re.exec(path));
  if (method === 'GET') {
    if (path === '/api/brand-kit') {
      const kit = loadKit(activeKitDir());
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
        sansFont: kit.tokens.fonts?.sans ?? null,
        audiences,
        oneLiner,
        offerings,
      };
    }
    if (path === '/api/counter') return counter(root);
    if (path === '/api/stories') return listStoryIds(root).map((id) => ({ storyId: id, confirmed: isConfirmed(root, id) || !strictClaims() }));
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
    return stories.map((text: unknown) => {
      const { storyId } = addStory(root, 'local', { text: need(text, 'story text') });
      if (audience || goal) {
        writeFileSync(join(storyDir(root, storyId), 'brief.json'), JSON.stringify({ audience, goal }, null, 2) + '\n');
      }
      return { storyId };
    });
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
    const plan = read(join(agentDir(root, id, agent), 'plan.md'));
    if (plan === null) throw new HttpError(409, 'there is no plan yet');
    if (action === 'accept') {
      if (body.planHash !== textHash(plan)) throw new HttpError(409, 'the plan changed; review it again');
      const { errors } = parsePlan(plan, id, agent, loadKit(activeKitDir()));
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
    if (current.hash !== (body.hash ?? null)) throw new HttpError(409, 'this version changed; review it again');
    feedback(root, current.storyId, current.agent, `changes for ${current.jobId}`, text);
    appendEvent(storyDir(root, current.storyId), { type: 'changes.requested', person: 'local', agent: current.agent, data: { jobId: current.jobId, hash: current.hash, text } });
    return generate(root, current.storyId, [current.agent]);
  }
  if (at(/^\/api\/stories\/([a-z0-9-]+)\/approve-clean$/)) {
    const [, id] = m!;
    // Only the versions the page showed, and only those with no BLOCK or REVIEW finding.
    const seen: { jobId: string; hash: string }[] = Array.isArray(body.assets) ? body.assets : [];
    const clean = storyAssets(root, id).filter((a) =>
      a.hash && !a.approved && !a.changesRequested
      && !a.findings.some((f) => f.sev === 'BLOCK' || f.sev === 'REVIEW')
      && seen.some((s) => s.jobId === a.jobId && s.hash === a.hash));
    for (const a of clean) approve(root, a.jobId, a.hash!);
    return { approved: clean.map((a) => a.jobId) };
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
    return { ok: true, slug, kitDir: dir, reviewUrl: `/review?kit=${encodeURIComponent(slug)}&new=1` };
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
    const url = need(body.url, 'website URL').trim();
    if (isBlockedUrl(url)) throw new HttpError(400, 'blocked or invalid URL');
    const brandName = typeof body.brandName === 'string' && body.brandName.trim() ? body.brandName.trim() : '';
    const guideNotes = typeof body.guideNotes === 'string' ? body.guideNotes : '';
    const crawl = await crawlSite(url, { maxPages: 1 });
    const voice = mineVoiceAndLexicon(brandName || crawl.brandName, crawl.copySamples, guideNotes);
    return {
      ...voice,
      samples: crawl.copySamples.slice(0, 6),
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
    if (Array.isArray(body.triagedFiles)) {
      for (const f of body.triagedFiles) {
        if (!f || typeof f.name !== 'string' || typeof f.role !== 'string' || f.role === 'skip') continue;
        if (typeof f.contentBase64 !== 'string' || !f.contentBase64) continue;
        const safeName = f.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const subDir =
          f.role === 'font' ? join(dir, 'fonts')
          : f.role === 'default-image' ? join(dir, 'assets', 'defaults')
          : join(dir, 'assets');
        mkdirSync(subDir, { recursive: true });
        writeFileSync(join(subDir, safeName), Buffer.from(f.contentBase64, 'base64'));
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
    if (Array.isArray(body.capturedImages) && body.capturedImages.length) {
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
    return {
      slug,
      kitDir: dir,
      problems,
      families: [...STUDIO_SMOKE_FAMILIES],
      completeness,
      contrastReport,
    };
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
          try {
            const bytes = readBrandLogo(activeKitDir());
            return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(404, 'no brand logo');
            throw error;
          }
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
        if (req.method === 'GET' && url.pathname === '/onboarding') {
          return new Response(Bun.file(join(PKG, 'web/onboarding.html')), {
            headers: { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' },
          });
        }
        if (req.method === 'GET' && url.pathname === '/') {
          return Response.redirect(new URL('/review', url), 302);
        }
        const preview = /^\/api\/jobs\/([a-z0-9-]+)\/preview\/([0-9a-f]{16})$/.exec(url.pathname);
        if (req.method === 'GET' && preview) {
          const [, jobId, hash] = preview;
          if (!existsSync(join(jobDir(root, jobId), 'versions', hash))) throw new HttpError(404, 'no such version');
          const bytes = await renderPreview(root, jobId, hash);
          const isText = readVersion(root, jobId, hash).spec.family === 'text';
          return new Response(new Uint8Array(bytes), { headers: { 'content-type': isText ? 'text/plain; charset=utf-8' : 'image/png', 'cache-control': 'no-store' } });
        }
        const slide = /^\/api\/jobs\/([a-z0-9-]+)\/preview\/([0-9a-f]{16})\/slide\/(\d+)$/.exec(url.pathname);
        if (req.method === 'GET' && slide) {
          const [, jobId, hash, n] = slide;
          const index = Number(n);
          if (!Number.isSafeInteger(index) || index < 1) throw new HttpError(400, 'slide number must be a positive whole number');
          if (!existsSync(join(jobDir(root, jobId), 'versions', hash))) throw new HttpError(404, 'no such version');
          let bytes: Uint8Array | null;
          try {
            bytes = await renderSlide(root, jobId, hash, index);
          } catch (error) {
            console.error(`slide ${jobId}/${hash}/${index}: ${(error as Error).message}`);
            const changed = /changed on disk|ENOENT|JSON|Unexpected|no such/i.test((error as Error).message);
            throw new HttpError(changed ? 409 : 500, changed ? 'this version is missing or changed; run the agent again and re-review' : 'could not render this slide');
          }
          if (!bytes) throw new HttpError(404, 'no such slide');
          return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
        }
        const body = req.method === 'POST' ? await req.json().catch(() => ({})) : undefined;
        return Response.json(await api(ctx, req.method, url.pathname, body ?? {}), { headers: { 'cache-control': 'no-store' } });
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
