// Tier 0 E2E matrix: audits every brand kit, probes the review API on copies, and checks rendered templates.
// Run: bun scripts/e2e/matrix.ts [--kits a,b] [--out reports] [--no-api]
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { KITS_DIR, loadKit, sizeFor, type Family, type Kit } from '../../src/kit';
import { checkKit } from '../../src/kit-tools';
import { buildMediaManifest } from '../../src/media-manifest';
import { evaluateMediaGate, mediaGateForKit, type MediaGate } from '../../src/media-gate';
import type { CurationReport } from '../../src/media-curate';
import { resetCurationJobs, drainCurationJobs } from '../../src/media-curate-job';
import { serve } from '../../src/serve';
import { SMOKE_FAMILIES, renderSmokePreview } from '../../src/smoke-preview';

export type CellStatus = 'pass' | 'warn' | 'fail';
export type Cell = { status: CellStatus; detail: string };
export type KitReport = {
  slug: string;
  brandName: string;
  families: string[];
  assets: number;
  byRole: Record<string, number>;
  animated: number;
  gate: MediaGate;
  audit: Record<string, Cell>;
  api: Record<string, Cell>;
  render: Record<string, Cell>;
};

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const index = args.indexOf(name);
  return index >= 0 ? (args[index + 1] ?? '') : null;
};
const withApi = !args.includes('--no-api');
const outDir = flag('--out') ?? 'reports';
// The sample kit is the only one in the repo; a person's test kits live outside git, so pass
// --kits a,b to audit local kits that are not in git.
const requested = (flag('--kits') ?? 'sample').split(',').map((s) => s.trim()).filter(Boolean);

const pass = (detail: string): Cell => ({ status: 'pass', detail });
const warn = (detail: string): Cell => ({ status: 'warn', detail });
const fail = (detail: string): Cell => ({ status: 'fail', detail });

function count(assets: Array<{ role: string }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const asset of assets) out[asset.role] = (out[asset.role] ?? 0) + 1;
  return out;
}

function auditKit(slug: string): KitReport {
  const dir = join(KITS_DIR, slug);
  const report: KitReport = {
    slug, brandName: slug, families: [], assets: 0, byRole: {}, animated: 0,
    gate: evaluateMediaGate([]), audit: {}, api: {}, render: {},
  };
  let kit: Kit;
  try {
    kit = loadKit(dir);
  } catch (error) {
    report.audit.load = fail(`loadKit: ${(error as Error).message}`);
    return report;
  }
  report.brandName = kit.config.brandName;
  report.audit.load = pass(`${kit.config.brandName} · ${kit.config.homeUrl}`);

  const problems = checkKit(dir);
  report.audit.checkKit = problems.length ? fail(problems.join('; ')) : pass('tokens, rules, templates, playbooks present');

  const colors = kit.tokens.colors ?? {};
  const missingColors = ['primary', 'background'].filter((key) => !colors[key]);
  report.audit.tokens = missingColors.length ? fail(`missing colors: ${missingColors.join(', ')}`) : pass(`primary ${colors.primary} · bg ${colors.background}`);

  const declaredFiles = kit.config.fonts.filter((font): font is typeof font & { file: string } => Boolean(font.file));
  const fontFiles = declaredFiles.filter((font) => existsSync(join(dir, 'fonts', font.file)));
  const hasRemote = kit.config.fonts.some((font) => typeof font.url === 'string' && font.url.startsWith('https://'));
  report.audit.fonts = declaredFiles.length === 0 && !hasRemote
    ? warn('no font file URL; falling back to the system font stack')
    : declaredFiles.length && fontFiles.length !== declaredFiles.length
      ? warn(`${declaredFiles.length - fontFiles.length} declared font file(s) missing; renderer skips them`)
      : pass(hasRemote ? `${fontFiles.length} local font file(s), ${kit.config.fonts.length} face(s)` : `${fontFiles.length} font file(s) present`);

  // A logo that points at an external sprite or path is broken inside the isolated preview iframe.
  const logoChecks = ['logo.svg', 'logo-on-dark.svg'].flatMap((name) => {
    const path = join(dir, 'assets', name);
    if (!existsSync(path)) return [];
    const svg = readFileSync(path, 'utf8');
    if (/href="\/|<use\b/i.test(svg)) {
      return [fail(`${name} references an external sprite/path — renders broken in preview`)];
    }
    if (svg.length < 700 && !/<text\b/i.test(svg)) return [warn(`${name} is small and textless (likely an icon)`)];
    return [pass(`${basename(path)} ${svg.length} B`)];
  });
  if (!logoChecks.length) report.audit.logo = warn('no assets/logo.svg|png');
  else if (logoChecks.some((cell) => cell.status === 'fail')) report.audit.logo = logoChecks.find((cell) => cell.status === 'fail')!;
  else if (logoChecks.some((cell) => cell.status === 'warn')) report.audit.logo = logoChecks.find((cell) => cell.status === 'warn')!;
  else report.audit.logo = logoChecks[0]!;

  const voicePath = join(dir, 'playbooks', 'voice.md');
  const voiceBytes = existsSync(voicePath) ? statSync(voicePath).size : 0;
  report.audit.voice = voiceBytes > 200 ? pass(`${voiceBytes} B voice playbook`) : warn(`voice playbook is ${voiceBytes} B`);

  const manifest = buildMediaManifest(dir);
  report.assets = manifest.assets.length;
  report.byRole = count(manifest.assets);
  report.animated = manifest.assets.filter((asset) => asset.animated).length;
  report.gate = evaluateMediaGate(manifest.assets);
  report.audit.media = manifest.assets.length > 0
    ? pass(`${manifest.assets.length} assets · ${manifest.assets.filter((a) => a.animated).length} animated · ${report.gate.summary}`)
    : fail('no media assets in assets/defaults');

  const misclassifiedAnimated = manifest.assets.filter((asset) => asset.animated && asset.role !== 'decoration');
  if (misclassifiedAnimated.length) {
    report.audit.animatedRoles = warn(`${misclassifiedAnimated.length} animated asset(s) outside decoration: ${misclassifiedAnimated.map((a) => a.file).join(', ')}`);
  }

  const tiny = manifest.assets.filter((asset) => asset.qualityScore < 0.3);
  if (tiny.length) report.audit.lowQuality = warn(`${tiny.length} low-quality asset(s): ${tiny.map((a) => a.file).slice(0, 4).join(', ')}`);

  report.families = Object.keys(kit.families).sort();
  report.audit.families = pass(report.families.join(', '));

  for (const family of SMOKE_FAMILIES) {
    if (!kit.families[family]) continue;
    try {
      const html = renderSmokePreview(dir, family);
      if (html.includes('{{')) throw new Error('unresolved {{placeholder}}');
      report.render[family] = html.length > 500 ? pass(`${html.length} B`) : fail(`suspiciously small render (${html.length} B)`);
    } catch (error) {
      report.render[family] = fail((error as Error).message);
    }
  }

  if (kit.families['one-pager']) {
    const size = sizeFor(kit.families['one-pager'], 'case-study', 'pdf');
    report.render['one-pager'] = size && size.width === 1275 && size.height === 1650
      ? pass('case-study 1275×1650')
      : fail(`unexpected one-pager size ${size ? `${size.width}×${size.height}` : 'null'}`);
  }
  return report;
}

type Probe = (kit: KitReport, base: string) => Promise<Record<string, Cell>>;

const fakeCurate = async (): Promise<CurationReport> => ({
  ok: true, durationMs: 1, batches: 1, reviewed: 0, kept: 0, deleted: [], renamed: [],
  undecided: [], deferred: [], dryRun: false, total: 0,
});

async function probeKit(kitReport: KitReport, base: string, fixture: string): Promise<Record<string, Cell>> {
  const cells: Record<string, Cell> = {};
  const headers = { 'content-type': 'application/json', 'x-magnetize': 'page', origin: base };
  const get = (path: string) => fetch(base + path);
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  const slug = kitReport.slug;

  try {
    const res = await get(`/api/brand-kit?kit=${slug}`);
    const data = (await res.json()) as { mediaGate?: MediaGate; families?: unknown };
    cells['brand-kit'] = res.status === 200 && data.mediaGate
      ? pass(`${data.mediaGate.summary}`)
      : fail(`status ${res.status}, gate ${data.mediaGate ? 'present' : 'missing'}`);
    cells['brand-kit.gate'] = data.mediaGate && data.mediaGate.counted === kitReport.gate.counted
      ? pass('gate matches the manifest')
      : fail('gate disagrees with the manifest');
  } catch (error) {
    cells['brand-kit'] = fail((error as Error).message);
  }

  try {
    const res = await get(`/api/media?kit=${slug}`);
    const data = (await res.json()) as { assets?: unknown[]; mediaGate?: MediaGate };
    cells.media = res.status === 200 && Array.isArray(data.assets) && data.assets.length === kitReport.assets
      ? pass(`${data.assets.length} assets`)
      : fail(`status ${res.status}, assets ${Array.isArray(data.assets) ? data.assets.length : 'n/a'} (expected ${kitReport.assets})`);
  } catch (error) {
    cells.media = fail((error as Error).message);
  }

  try {
    const res = await post('/api/media/curate', { kit: slug, trigger: 'manual' });
    const data = (await res.json()) as { job?: { jobId: string; state: string }; reused?: boolean };
    cells['curate.start'] = res.status === 202 && data.job?.state === 'queued'
      ? pass(`202 job ${data.job.jobId.slice(0, 8)}`)
      : fail(`status ${res.status}, state ${data.job?.state ?? 'none'}`);
    await drainCurationJobs();
    const after = await get(`/api/media/curate?kit=${slug}`);
    const view = (await after.json()) as { job?: { state: string } | null };
    cells['curate.finish'] = view.job?.state === 'done' ? pass('job reached done') : fail(`job state ${view.job?.state ?? 'none'}`);
  } catch (error) {
    cells['curate.start'] = fail((error as Error).message);
  }

  try {
    const res = await post('/api/media/gap-crawl', { kit: slug });
    const data = (await res.json()) as { job?: { trigger?: string } };
    cells['gap-crawl'] = res.status === 202 && data.job?.trigger === 'gap-crawl'
      ? pass('202 gap-crawl job')
      : fail(`status ${res.status}, trigger ${data.job?.trigger ?? 'none'}`);
    await drainCurationJobs();
  } catch (error) {
    cells['gap-crawl'] = fail((error as Error).message);
  }

  try {
    const res = await post('/api/stories', { stories: [fixture], audience: 'Demo audience', goal: 'Demo goal', kit: slug });
    const created = (await res.json()) as Array<{ storyId: string; kit?: string }>;
    const storyId = created[0]?.storyId;
    cells['stories.create'] = res.status === 200 && storyId && created[0]?.kit === slug
      ? pass(`story ${storyId} bound to ${slug}`)
      : fail(`status ${res.status}, payload ${JSON.stringify(created).slice(0, 120)}`);
    if (storyId) {
      const view = (await get(`/api/stories/${storyId}`)).status;
      cells['stories.view'] = view === 200 ? pass('story view 200') : fail(`story view ${view}`);
    }
  } catch (error) {
    cells['stories.create'] = fail((error as Error).message);
  }

  try {
    const res = await post('/api/onboarding/activate-kit', { slug });
    const data = (await res.json()) as { mediaGate?: MediaGate; gapsAcknowledged?: boolean };
    cells['activate-kit'] = res.status === 200 && data.mediaGate
      ? pass(`gate ${data.mediaGate.ok ? 'met' : 'missing buckets'}`)
      : fail(`status ${res.status}`);
  } catch (error) {
    cells['activate-kit'] = fail((error as Error).message);
  }

  for (const [path, marker] of [['/media', 'Brand Media Library'], ['/review', 'Campaign Review'], ['/onboarding', 'Magnetize']] as const) {
    try {
      const res = await get(path);
      const body = await res.text();
      cells[`route${path}`] = res.status === 200 && body.includes(marker) ? pass('200') : fail(`status ${res.status}, marker "${marker}" ${body.includes(marker) ? 'found' : 'missing'}`);
    } catch (error) {
      cells[`route${path}`] = fail((error as Error).message);
    }
  }

  return cells;
}

function block(report: KitReport[]): { ok: boolean; lines: string[] } {
  const fails: string[] = [];
  const warnings: string[] = [];
  const lines: string[] = ['| Kit | Assets | Gate | Checks | Families | Failures |', '| --- | --- | --- | --- | --- | --- |'];
  for (const kit of report) {
    const cells = { ...kit.audit, ...kit.api, ...kit.render };
    const entries = Object.entries(cells);
    const failures = entries.filter(([, cell]) => cell.status === 'fail');
    const warns = entries.filter(([, cell]) => cell.status === 'warn');
    for (const [name, cell] of failures) fails.push(`${kit.slug} · ${name}: ${cell.detail}`);
    for (const [name, cell] of warns) warnings.push(`${kit.slug} · ${name}: ${cell.detail}`);
    lines.push(
      `| ${kit.slug} | ${kit.assets} | ${kit.gate.ok ? 'met' : 'gaps'} | ${entries.length - fails.length - warns.length}/${entries.length} pass | ${kit.families.length} | ${failures.length ? failures.map(([name]) => name).join(', ') : '—'} |`,
    );
  }
  lines.push('', '### Gate detail', '');
  for (const kit of report) lines.push(`- **${kit.slug}** — ${kit.gate.summary}`);
  if (warnings.length) {
    lines.push('', '### Warnings (demo talking points, not blockers)', '');
    for (const warning of warnings) lines.push(`- ${warning}`);
  }
  if (fails.length) {
    lines.push('', '### Blockers', '');
    for (const failure of fails) lines.push(`- **${failure}**`);
  }
  return { ok: fails.length === 0, lines };
}

async function main(): Promise<number> {
  const started = new Date().toISOString();
  const audit = requested.map(auditKit);
  const tempHome = mkdtempSync(join(tmpdir(), 'magnetize-e2e-'));
  const root = mkdtempSync(join(tmpdir(), 'magnetize-e2e-root-'));
  const previousHome = process.env.MAGNETIZE_HOME;
  let server: ReturnType<typeof serve> | null = null;

  try {
    if (withApi) {
      for (const kit of requested) {
        cpSync(join(KITS_DIR, kit), join(tempHome, 'brand-kit', kit), { recursive: true });
      }
      process.env.MAGNETIZE_HOME = tempHome;
      resetCurationJobs();
      server = serve(root, 0, {
        curateMedia: fakeCurate,
        discoverMissingMedia: async () => ({ pages: [], saved: 0, skipped: 0, sitemapUrl: null }),
      });
      const fixture = readFileSync(join(import.meta.dir, '..', '..', 'test', 'fixtures', 'stories', 'agency-a.md'), 'utf8');
      for (const kit of audit) kit.api = await probeKit(kit, server.url, fixture);
    }

    const summary = block(audit);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'e2e-matrix.json'), JSON.stringify({ startedAt: started, kits: audit, ok: summary.ok }, null, 2) + '\n');
    writeFileSync(
      join(outDir, 'e2e-matrix.md'),
      ['# Magnetize E2E matrix', '', `Run: ${started}`, '', ...summary.lines, '', '_Cells: see e2e-matrix.json for per-check detail._', ''].join('\n'),
    );
    console.log(summary.lines.join('\n'));
    console.log(`\n${summary.ok ? 'PASS' : 'FAIL'} · report → ${join(outDir, 'e2e-matrix.md')}`);
    return summary.ok ? 0 : 1;
  } finally {
    await server?.stop();
    if (previousHome === undefined) delete process.env.MAGNETIZE_HOME;
    else process.env.MAGNETIZE_HOME = previousHome;
    resetCurationJobs();
    rmSync(tempHome, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
}

process.exit(await main());