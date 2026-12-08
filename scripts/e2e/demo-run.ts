// Tier 2/3 demo run: drives the real review API end to end on one kit, screenshots /review, approves, exports.
// Run: bun scripts/e2e/demo-run.ts [--kit northstar] [--fixture agency-a] [--timeout 900]
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { serve } from '../../src/serve';

const PKG = resolve(import.meta.dir, '..', '..');
const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const index = args.indexOf(name);
  return index >= 0 ? (args[index + 1] ?? '') : null;
};
const kit = flag('--kit') ?? 'northstar';
const fixture = flag('--fixture') ?? 'agency-a';
// claude needs an interactive re-login when its subscription session expires; codex runs headless.
const agent = (flag('--agent') ?? 'codex') as 'claude' | 'codex';
// Same fixture text means the same story id, so a stale run can strand an accepted plan hash.
const fresh = args.includes('--fresh');
// The writer chooses its own assets; a print PDF needs a one-pager, so the harness can add one line.
const withOnePager = args.includes('--with-one-pager');
// A tag changes the story text hash, so two brands never share one fixture story in data/.
const tag = flag('--tag') ?? '';
const timeoutMs = Number(flag('--timeout') ?? 900) * 1000;
const outDir = flag('--out') ?? 'reports/demo';
const root = join(PKG, 'data');
// Keep the bundle: it is the artifact a demo shows, and the PDF proof lives here.
const exportDir = join(outDir, 'export');
mkdirSync(outDir, { recursive: true });
rmSync(exportDir, { recursive: true, force: true });
mkdirSync(exportDir, { recursive: true });

const started = Date.now();
const log = (message: string): void => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${message}`);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

type StoryView = {
  storyId: string;
  confirmed: boolean;
  agents: Array<{ agent: string; plan: { hash: string; items: unknown[] } | null; run: { state: string; error?: string } | null; accepted: boolean }>;
  assets: Array<{ jobId: string; hash: string | null; family: string; approved: boolean; findings: Array<{ sev: string }> }>;
};

const server = serve(root, 0, {});
const base = server.url;
const headers = { 'content-type': 'application/json', 'x-magnetize': 'page', origin: base };
const get = async <T>(path: string): Promise<T> => {
  const res = await fetch(base + path);
  if (!res.ok) throw new Error(`GET ${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
};
const post = async <T>(path: string, body: unknown = {}): Promise<T> => {
  const res = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`POST ${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
};

async function waitFor<T>(label: string, check: () => Promise<T | null>, everyMs = 5000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await sleep(everyMs);
  }
  throw new Error(`timed out after ${timeoutMs / 1000}s waiting for ${label}`);
}

const report: Record<string, unknown> = { kit, fixture, agent, startedAt: new Date(started).toISOString() };

function resetStory(storyId: string): void {
  rmSync(join(root, 'stories', storyId), { recursive: true, force: true });
  const jobsDir = join(root, 'jobs');
  if (!existsSync(jobsDir)) return;
  for (const jobId of readdirSync(jobsDir)) {
    const current = join(jobsDir, jobId, 'current.json');
    if (!existsSync(current)) continue;
    try {
      if ((JSON.parse(readFileSync(current, 'utf8')) as { storyId?: string }).storyId === storyId) {
        rmSync(join(jobsDir, jobId), { recursive: true, force: true });
      }
    } catch {
      // A job we cannot read is not ours to delete.
    }
  }
}

try {
  const text = readFileSync(join(PKG, 'test', 'fixtures', 'stories', `${fixture}.md`), 'utf8') + (tag ? `\n\nPrepared for the ${tag} demo.\n` : '');
  const body = { stories: [text], audience: 'Demo audience', goal: 'Demo goal', kit };
  let created = await post<Array<{ storyId: string }>>('/api/stories', body);
  if (fresh) {
    resetStory(created[0]!.storyId);
    created = await post<Array<{ storyId: string }>>('/api/stories', body);
  }
  const storyId = created[0]!.storyId;
  report.storyId = storyId;
  report.agent = agent;
  log(`story ${storyId} created for ${kit} · writer ${agent}`);

  await post(`/api/stories/${storyId}/confirm`, { agents: [agent] });
  log('confirmed; waiting for the plan');

  const waitForPlan = async (): Promise<{ hash: string; items: unknown[] }> =>
    waitFor('plan', async () => {
      const view = await get<StoryView>(`/api/stories/${storyId}`);
      const worker = view.agents.find((a) => a.agent === agent);
      if (worker?.run?.state === 'failed') throw new Error(`plan run failed: ${worker.run.error ?? 'see agents/${agent}/agent.log'}`);
      // The driver writes plan.md back as its turn ends; accepting mid-run would strand the hash.
      const settled = worker?.run?.state !== 'running' && worker?.run?.state !== 'queued';
      return settled && worker?.plan && worker.plan.items.length > 0 ? worker.plan : null;
    });

  let planned = await waitForPlan();
  if (withOnePager) {
    const planPath = join(root, 'stories', storyId, 'agents', agent, 'plan.md');
    const planText = readFileSync(planPath, 'utf8');
    if (!/^- one-pager\b/m.test(planText)) {
      writeFileSync(planPath, `${planText.trimEnd()}\n- one-pager · pdf · case-study · print-ready case study · one sheet a rep can leave behind\n`);
      log('added a one-pager line to the plan (demo steering)');
      planned = await waitForPlan();
    }
  }
  log(`plan ready: ${planned.items.length} items · hash ${planned.hash.slice(0, 8)}`);

  await post(`/api/stories/${storyId}/agents/${agent}/plan/accept`, { planHash: planned.hash });
  log('plan accepted; waiting for copy + assembly');

  const assets = await waitFor('assets', async () => {
    const view = await get<StoryView>(`/api/stories/${storyId}`);
    const worker = view.agents.find((a) => a.agent === agent);
    if (worker?.run?.state === 'failed') throw new Error(`copy run failed: ${worker.run.error ?? 'see agents/${agent}/agent.log'}`);
    return view.assets.length > 0 && worker?.run?.state !== 'running' ? view.assets : null;
  });
  log(`${assets.length} asset(s) assembled`);

  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && !message.text().includes('favicon')) consoleErrors.push(message.text());
    });
    await page.goto(`${base}/review?story=${storyId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.live-iframe-stage iframe', { timeout: 30_000 });
    await sleep(1500);
    const geometry = await page.evaluate(() => {
      const stages = [...document.querySelectorAll('.live-iframe-stage')];
      return stages.slice(0, 3).map((stage) => {
        const frame = stage.querySelector('iframe');
        const box = frame?.getBoundingClientRect();
        return { w: Math.round(box?.width ?? 0), h: Math.round(box?.height ?? 0), ratio: box && box.height ? +(box.width / box.height).toFixed(3) : 0 };
      });
    });
    await page.screenshot({ path: join(outDir, 'review.png'), fullPage: false });
    report.review = { geometry, consoleErrors };
    log(`review rendered · ${geometry.length} stage(s) · ${consoleErrors.length} console error(s)`);
  } finally {
    await browser.close();
  }

  const approvable = assets.filter((asset) => asset.hash && !asset.findings.some((f) => f.sev === 'BLOCK' || f.sev === 'REVIEW'));
  for (const asset of approvable) await post(`/api/jobs/${asset.jobId}/approve`, { hash: asset.hash });
  report.approved = approvable.length;
  log(`approved ${approvable.length}/${assets.length} clean asset(s)`);

  const previousDownloads = process.env.DIALED_DOWNLOADS;
  process.env.DIALED_DOWNLOADS = exportDir;
  let exported: { dir: string; files: string[] };
  try {
    exported = await post<{ dir: string; files: string[] }>(`/api/stories/${storyId}/export`);
  } finally {
    if (previousDownloads === undefined) delete process.env.DIALED_DOWNLOADS;
    else process.env.DIALED_DOWNLOADS = previousDownloads;
  }
  // exportStory writes into <base>/<story>-<date>/, so read the dir it reports, not the base.
  const files = readdirSync(exported.dir);
  const pdfs = files.filter((name) => name.endsWith('.pdf'));
  const onePagerPng = files.some((name) => name.includes('one-pager') && name.endsWith('.png'));
  report.export = { dir: exported.dir, files, pdfs, onePagerPng };

  for (const name of pdfs) {
    const head = readFileSync(join(exported.dir, name)).subarray(0, 5).toString('latin1');
    if (head !== '%PDF-') throw new Error(`${name} is not a PDF`);
  }
  if (withOnePager && pdfs.length === 0) throw new Error('asked for a one-pager but the export has no PDF');
  log(`exported ${files.length} file(s) · ${pdfs.length} PDF(s)`);

  const manifest = JSON.parse(readFileSync(join(exported.dir, 'manifest.json'), 'utf8')) as { assets: unknown[] };
  report.ok = true;
  report.manifestAssets = manifest.assets.length;
  writeFileSync(join(outDir, 'demo-run.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  report.ok = false;
  report.error = (error as Error).message;
  writeFileSync(join(outDir, 'demo-run.json'), JSON.stringify(report, null, 2) + '\n');
  console.error(`FAILED: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await server.stop();
}

