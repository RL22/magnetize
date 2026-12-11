// Onboards a brand from its URL end to end: scan -> save kit (auto-queues curation) -> wait -> gate.
// Run: bun scripts/e2e/brand-onboard.ts --url https://example.com --slug example [--timeout 900]
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '../../src/serve';
import { KITS_DIR } from '../../src/kit';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const index = args.indexOf(name);
  return index >= 0 ? (args[index + 1] ?? '') : null;
};
const url = flag('--url');
const slug = (flag('--slug') ?? '').trim().toLowerCase();
const timeoutMs = Number(flag('--timeout') ?? 900) * 1000;
const outDir = flag('--out') ?? 'reports/brand-onboard';
if (!url || !/^https?:\/\//.test(url)) throw new Error('pass --url https://…');
if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error('pass --slug (lowercase, hyphenated)');

type Scan = {
  brandName?: string;
  tokens?: Record<string, unknown> & { homepageCopy?: string[]; sansFont?: string; primary?: string; background?: string };
  voice?: { voiceMarkdown?: string; bannedRules?: { patterns?: Array<{ pattern: string }> } };
  business?: { oneLiner?: string; offerings?: string[]; ctas?: string[]; audiences?: string[] };
  images?: unknown[];
  missing?: string[];
};
type Job = { jobId: string; state: string; progress: { reviewed: number; total: number; batch: number; batches: number } | null; report: { ok: boolean; renamed?: unknown[]; deleted?: unknown[]; error?: string } | null; error: string | null };
type SaveReply = { slug: string; kitDir: string; completeness?: { score: number; total: number; ready: boolean }; mediaGate?: { ok: boolean; summary: string }; mediaCuration?: { jobId: string; state: string } | null };

const started = Date.now();
const log = (message: string): void => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${slug} ${message}`);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const root = mkdtempSync(join(tmpdir(), 'magnetize-onboard-'));
const server = serve(root, 0, {});
const headers = { 'content-type': 'application/json', 'x-magnetize': 'page', origin: server.url };
const post = async <T>(path: string, body: unknown): Promise<T> => {
  const res = await fetch(server.url + path, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`POST ${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
};
const get = async <T>(path: string): Promise<T> => {
  const res = await fetch(server.url + path);
  if (!res.ok) throw new Error(`GET ${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
};

const report: Record<string, unknown> = { slug, url, startedAt: new Date(started).toISOString() };
mkdirSync(outDir, { recursive: true });

try {
  const scan = await post<Scan>('/api/onboarding/scan-url', { url });
  log(`scanned: ${scan.brandName ?? '(no name)'} · ${scan.images?.length ?? 0} image(s) · missing ${scan.missing?.join(', ') || 'none'}`);
  report.scan = { brandName: scan.brandName, images: scan.images?.length ?? 0, missing: scan.missing ?? [] };

  const tokens = scan.tokens ?? {};
  const fonts = [...new Set([tokens.sansFont].filter((f): f is string => typeof f === 'string' && f.trim().length > 0))];
  const bannedPatterns = (scan.voice?.bannedRules?.patterns ?? []).map((p) => p.pattern).filter(Boolean);
  const saved = await post<SaveReply>('/api/onboarding/save-kit', {
    slug,
    brandName: scan.brandName ?? slug,
    site: url,
    primary: tokens.primary,
    background: tokens.background,
    sansFont: tokens.sansFont,
    headingFont: tokens.sansFont,
    bodyFont: tokens.sansFont,
    fonts,
    voiceMarkdown: scan.voice?.voiceMarkdown,
    voiceSamples: tokens.homepageCopy ?? [],
    bannedPatterns,
    oneLiner: scan.business?.oneLiner,
    offerings: scan.business?.offerings ?? [],
    ctas: scan.business?.ctas ?? [],
    audiences: scan.business?.audiences ?? [],
    capturedImages: scan.images ?? [],
    triagedFiles: [],
    templateInboxFiles: [],
  });
  report.kitDir = saved.kitDir;
  report.completeness = saved.completeness;
  log(`saved kit → ${saved.kitDir} · completeness ${saved.completeness?.score}/${saved.completeness?.total} · gate ${saved.mediaGate?.summary ?? 'n/a'}`);

  let job: Job | null = null;
  if (saved.mediaCuration?.jobId) {
    const deadline = Date.now() + timeoutMs;
    let last = '';
    while (Date.now() < deadline) {
      const view = await get<{ job: Job | null }>(`/api/media/curate?kit=${slug}`);
      job = view.job;
      if (!job) break;
      if (job.state === 'done' || job.state === 'failed' || job.state === 'cancelled') break;
      const line = job.progress ? `${job.progress.reviewed}/${job.progress.total} (batch ${job.progress.batch}/${job.progress.batches})` : job.state;
      if (line !== last) { log(`curating ${line}`); last = line; }
      await sleep(5000);
    }
    report.curation = job ? { state: job.state, error: job.error, report: job.report } : null;
    log(`curation ${job?.state ?? 'missing'}${job?.report ? ` · renamed ${job.report.renamed?.length ?? 0} · deleted ${job.report.deleted?.length ?? 0}` : ''}`);
  }

  const brand = await get<{ mediaGate?: { ok: boolean; summary: string } }>(`/api/brand-kit?kit=${slug}`);
  const media = await get<{ assets: unknown[]; mediaGate?: { ok: boolean; summary: string } }>(`/api/media?kit=${slug}`);
  report.assets = media.assets.length;
  report.gate = brand.mediaGate ?? media.mediaGate;
  log(`assets ${media.assets.length} · gate ${report.gate && (report.gate as { summary: string }).summary}`);

  report.ok = job ? job.state === 'done' : true;
  writeFileSync(join(outDir, `${slug}.json`), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  report.ok = false;
  report.error = (error as Error).message;
  writeFileSync(join(outDir, `${slug}.json`), JSON.stringify(report, null, 2) + '\n');
  console.error(`FAILED ${slug}: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await server.stop();
  rmSync(root, { recursive: true, force: true });
}