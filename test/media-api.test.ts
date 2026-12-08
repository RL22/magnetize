// Job-API behaviour for media curation plus the onboarding save-kit triggers.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve, type ReviewerDeps } from '../src/serve';
import type { CurationOptions, CurationReport } from '../src/media-curate';
import {
  curationJob,
  drainCurationJobs,
  enqueueCuration,
  latestCurationJob,
  resetCurationJobs,
  type CurationJob,
  type CurationTrigger,
  type EnqueueOptions,
} from '../src/media-curate-job';
import type { MediaAssetEntry } from '../src/media-manifest';
import type { MediaGate } from '../src/media-gate';

const doneReport: CurationReport = {
  ok: true,
  durationMs: 12,
  batches: 1,
  reviewed: 3,
  kept: 2,
  deleted: ['thumbnail-1.png'],
  renamed: [{ from: 'product-a.png', to: 'product-clinician-dashboard.png' }],
  undecided: [],
  deferred: [],
  dryRun: false,
  total: 3,
};

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const metGate = (): MediaGate => ({
  ok: true,
  counted: 22,
  minTotal: 20,
  total: 26,
  refs: 4,
  roles: [
    { role: 'product', have: 6, need: 6, missing: 0, met: true },
    { role: 'lifestyle', have: 6, need: 6, missing: 0, met: true },
  ],
  deficits: [],
  summary: '22/20 slot-ready — every role met · 4 OG refs',
});

const gapGate = (): MediaGate => ({
  ok: false,
  counted: 16,
  minTotal: 20,
  total: 20,
  refs: 2,
  roles: [
    { role: 'product', have: 4, need: 6, missing: 2, met: false },
    { role: 'lifestyle', have: 4, need: 6, missing: 2, met: false },
  ],
  deficits: [
    { role: 'product', have: 4, need: 6, missing: 2, met: false },
    { role: 'lifestyle', have: 4, need: 6, missing: 2, met: false },
  ],
  summary: '16/20 slot-ready — missing 2 product, 2 lifestyle · 2 OG refs',
});

const queuedJob = (kitDir: string, trigger: CurationTrigger = 'manual', jobId = 'job-queued-1'): CurationJob => ({
  jobId,
  kitDir,
  slug: kitDir.split('/').at(-1) ?? 'kit',
  trigger,
  state: 'queued',
  queuedAt: '2026-01-01T00:00:00.000Z',
  startedAt: null,
  finishedAt: null,
  progress: null,
  report: null,
  error: null,
});

const deps = (over: Partial<ReviewerDeps> = {}): ReviewerDeps => ({
  probeProviders: async () => [],
  pickReviewer: () => ({ reviewer: 'codex', sameProvider: false, reason: 'test' }),
  readReview: () => null,
  runReview: async () => {
    throw new Error('reviewers are not exercised here');
  },
  curateMedia: async () => doneReport,
  enqueueCuration,
  curationJob,
  latestCurationJob,
  mediaGateForKit: () => metGate(),
  discoverMissingMedia: async () => ({ pages: [], saved: 0, skipped: 0, sitemapUrl: null }),
  ...over,
});

const servers: { stop(): Promise<void> }[] = [];
const roots: string[] = [];
const tempRoot = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'mag-media-api-'));
  roots.push(dir);
  return dir;
};

// activate-kit sets the active kit in process.env; a leak here breaks every later test file.
const ENV_KEYS = ['MAGNETIZE_HOME', 'MAGNETIZE_KIT', 'DIALED_KIT', 'DIALED_BRAND_KIT'] as const;
let envSnapshot: Array<[string, string | undefined]> = [];

beforeEach(() => {
  envSnapshot = ENV_KEYS.map((key) => [key, process.env[key]]);
  resetCurationJobs();
});

afterEach(async () => {
  await drainCurationJobs();
  resetCurationJobs();
  while (servers.length) await servers.pop()!.stop();
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true });
  for (const [key, value] of envSnapshot) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const start = (d: ReviewerDeps) => {
  const s = serve(tempRoot(), 0, d);
  servers.push(s);
  return s;
};

const post = (url: string, path: string, body: unknown = {}) =>
  fetch(url + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-magnetize': 'page', origin: url },
    body: JSON.stringify(body),
  });

const view = async (url: string, kit: string): Promise<{ job: CurationJob | null; assets: MediaAssetEntry[] }> => {
  const res = await fetch(`${url}/api/media/curate?kit=${kit}`);
  expect(res.status).toBe(200);
  return (await res.json()) as { job: CurationJob | null; assets: MediaAssetEntry[] };
};

test('POST /api/media/curate answers 202 with a queued job and GET reports the finished run', async () => {
  const calls: Array<{ kitDir: string; opts: CurationOptions }> = [];
  const s = start(
    deps({
      curateMedia: async (kitDir, opts = {}) => {
        calls.push({ kitDir, opts });
        opts.onProgress?.({ batch: 1, batches: 1, reviewed: 3, total: 3 });
        return doneReport;
      },
    }),
  );

  const res = await post(s.url, '/api/media/curate', { kit: 'sample' });
  expect(res.status).toBe(202);
  const data = (await res.json()) as { job: CurationJob; reused: boolean };
  expect(data.reused).toBe(false);
  expect(data.job.state).toBe('queued');
  expect(data.job.trigger).toBe('manual');
  expect(data.job.slug).toBe('sample');

  await drainCurationJobs();

  const got = await view(s.url, 'sample');
  expect(got.job).not.toBeNull();
  expect(got.job!.jobId).toBe(data.job.jobId);
  expect(got.job!.state).toBe('done');
  expect(got.job!.report?.kept).toBe(2);
  expect(got.job!.report?.renamed).toEqual([{ from: 'product-a.png', to: 'product-clinician-dashboard.png' }]);
  expect(got.job!.progress).toEqual({ batch: 1, batches: 1, reviewed: 3, total: 3 });
  expect(Array.isArray(got.assets)).toBe(true);
  expect(got.assets.length).toBeGreaterThan(0);

  expect(calls.length).toBe(1);
  expect(calls[0]!.kitDir.endsWith('/sample')).toBe(true);
  expect(typeof calls[0]!.opts.brandName).toBe('string');
});

test('a second POST for a kit whose job is still queued reuses that job', async () => {
  const enqueues: Array<{ kitDir: string; opts: EnqueueOptions }> = [];
  let latest: CurationJob | null = null;
  const s = start(
    deps({
      enqueueCuration: (kitDir, opts = {}) => {
        enqueues.push({ kitDir, opts });
        latest = queuedJob(kitDir, opts.trigger ?? 'manual');
        return latest;
      },
      latestCurationJob: (kitDir) => (latest && latest.kitDir === kitDir ? latest : null),
    }),
  );

  const first = await post(s.url, '/api/media/curate', { kit: 'sample' });
  expect(first.status).toBe(202);
  const firstData = (await first.json()) as { job: CurationJob; reused: boolean };
  expect(firstData.reused).toBe(false);

  const second = await post(s.url, '/api/media/curate', { kit: 'sample' });
  expect(second.status).toBe(202);
  const secondData = (await second.json()) as { job: CurationJob; reused: boolean };
  expect(secondData.reused).toBe(true);
  expect(secondData.job.jobId).toBe(firstData.job.jobId);

  expect(enqueues.length).toBe(2);
  expect(typeof enqueues[0]!.opts.runner).toBe('function');
});

test('a failed curation surfaces as state failed on GET instead of a 502', async () => {
  const s = start(
    deps({
      curateMedia: async () => ({ ...doneReport, ok: false, batches: 2, error: 'delegate exited with code 1' }),
    }),
  );

  const res = await post(s.url, '/api/media/curate', { kit: 'sample', trigger: 'upload' });
  expect(res.status).toBe(202);
  const data = (await res.json()) as { job: CurationJob };
  expect(data.job.trigger).toBe('upload');

  await drainCurationJobs();

  const got = await view(s.url, 'sample');
  expect(got.job!.jobId).toBe(data.job.jobId);
  expect(got.job!.state).toBe('failed');
  expect(got.job!.error).toContain('delegate exited with code 1');
  expect(got.job!.report?.ok).toBe(false);
});

test('GET /api/media/curate returns the library when no job exists for the kit', async () => {
  const s = start(deps());
  const got = await view(s.url, 'sample');
  expect(got.job).toBeNull();
  expect(got.assets.length).toBeGreaterThan(0);
});

test('a malformed kit slug is rejected before anything is enqueued', async () => {
  const enqueued: string[] = [];
  const s = start(
    deps({
      enqueueCuration: (kitDir, opts = {}) => {
        enqueued.push(kitDir);
        return queuedJob(kitDir, opts.trigger ?? 'manual');
      },
    }),
  );

  expect((await post(s.url, '/api/media/curate', { kit: '../etc' })).status).toBe(400);
  expect((await post(s.url, '/api/media/curate', {})).status).toBe(400);
  expect((await post(s.url, '/api/media/curate', { kit: 'Not A Slug' })).status).toBe(400);
  expect(enqueued.length).toBe(0);
});

test('saving a kit with an uploaded default image enqueues an upload curation job', async () => {
  const previousHome = process.env.MAGNETIZE_HOME;
  process.env.MAGNETIZE_HOME = tempRoot();

  const enqueued: Array<{ kitDir: string; opts: EnqueueOptions }> = [];
  const server = serve(
    tempRoot(),
    0,
    deps({
      enqueueCuration: (kitDir, opts = {}) => {
        enqueued.push({ kitDir, opts });
        return queuedJob(kitDir, opts.trigger ?? 'manual', 'job-upload-1');
      },
    }),
  );
  servers.push(server);
  const url = server.url;

  try {
    const res = await post(url, '/api/onboarding/save-kit', {
      slug: 'acme-upload',
      brandName: 'Acme Upload',
      primary: '#0f766e',
      triagedFiles: [{ name: 'hero.png', role: 'default-image', contentBase64: PNG_1X1 }],
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      slug: string;
      kitDir: string;
      mediaGate: MediaGate;
      mediaCuration: { jobId: string; state: string; slug: string; url: string } | null;
    };

    expect(data.mediaGate.ok).toBe(true);
    expect(data.mediaGate.minTotal).toBe(20);
    expect(data.mediaGate.summary).toContain('slot-ready');
    expect(data.mediaCuration).toEqual({
      jobId: 'job-upload-1',
      state: 'queued',
      slug: 'acme-upload',
      url: '/media?kit=acme-upload',
    });
    expect(existsSync(join(data.kitDir, 'assets', 'defaults', 'hero.png'))).toBe(true);

    expect(enqueued.length).toBe(1);
    expect(enqueued[0]!.kitDir).toBe(data.kitDir);
    expect(enqueued[0]!.opts.trigger).toBe('upload');
    expect(enqueued[0]!.opts.brandName).toBe('Acme Upload');
    expect(typeof enqueued[0]!.opts.runner).toBe('function');
  } finally {
    if (previousHome === undefined) delete process.env.MAGNETIZE_HOME;
    else process.env.MAGNETIZE_HOME = previousHome;
  }
});

test('saving a kit without media answers mediaCuration null and enqueues nothing', async () => {
  const previousHome = process.env.MAGNETIZE_HOME;
  process.env.MAGNETIZE_HOME = tempRoot();

  const enqueued: string[] = [];
  const server = serve(
    tempRoot(),
    0,
    deps({
      enqueueCuration: (kitDir) => {
        enqueued.push(kitDir);
        return queuedJob(kitDir);
      },
    }),
  );
  servers.push(server);
  const url = server.url;

  try {
    const res = await post(url, '/api/onboarding/save-kit', {
      slug: 'acme-quiet',
      brandName: 'Acme Quiet',
      triagedFiles: [
        { name: 'Inter.woff2', role: 'font', contentBase64: PNG_1X1 },
        { name: 'ignored.png', role: 'skip', contentBase64: PNG_1X1 },
      ],
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { kitDir: string; mediaCuration: unknown };
    expect(data.mediaCuration).toBeNull();
    expect(enqueued.length).toBe(0);
  } finally {
    if (previousHome === undefined) delete process.env.MAGNETIZE_HOME;
    else process.env.MAGNETIZE_HOME = previousHome;
  }
});

test('a failing enqueue leaves the save successful with mediaCuration null', async () => {
  const previousHome = process.env.MAGNETIZE_HOME;
  process.env.MAGNETIZE_HOME = tempRoot();

  const server = serve(
    tempRoot(),
    0,
    deps({
      enqueueCuration: () => {
        throw new Error('job registry unavailable');
      },
    }),
  );
  servers.push(server);
  const url = server.url;

  try {
    const res = await post(url, '/api/onboarding/save-kit', {
      slug: 'acme-broken-queue',
      brandName: 'Acme Broken Queue',
      triagedFiles: [{ name: 'hero.png', role: 'default-image', contentBase64: PNG_1X1 }],
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { slug: string; mediaCuration: unknown };
    expect(data.slug).toBe('acme-broken-queue');
    expect(data.mediaCuration).toBeNull();
  } finally {
    if (previousHome === undefined) delete process.env.MAGNETIZE_HOME;
    else process.env.MAGNETIZE_HOME = previousHome;
  }
});


test('GET /api/brand-kit and GET /api/media report mediaGate for the resolved kit', async () => {
  const asked: string[] = [];
  const s = start(
    deps({
      mediaGateForKit: (kitDir) => {
        asked.push(kitDir);
        return gapGate();
      },
    }),
  );

  const brandRes = await fetch(`${s.url}/api/brand-kit?kit=sample`);
  expect(brandRes.status).toBe(200);
  const brand = (await brandRes.json()) as { slug: string; mediaGate: MediaGate };
  expect(brand.slug).toBe('sample');
  expect(brand.mediaGate).toEqual(gapGate());

  const mediaRes = await fetch(`${s.url}/api/media?kit=sample`);
  expect(mediaRes.status).toBe(200);
  const media = (await mediaRes.json()) as { slug: string; mediaGate: MediaGate; assets: unknown[] };
  expect(media.slug).toBe('sample');
  expect(media.mediaGate).toEqual(gapGate());
  expect(Array.isArray(media.assets)).toBe(true);

  // Both reads score the same resolved kit directory the response describes.
  expect(asked.length).toBe(2);
  expect(asked.every((dir) => dir.endsWith('/sample'))).toBe(true);
});

const activateHome = (): string => {
  const home = tempRoot();
  process.env.MAGNETIZE_HOME = home;
  mkdirSync(join(home, 'brand-kit', 'acme-gaps'), { recursive: true });
  return home;
};

type ActivateReply = {
  ok: boolean;
  slug: string;
  kitDir: string;
  reviewUrl: string;
  mediaGate: MediaGate;
  gapsAcknowledged: boolean;
};

test('activate-kit returns the gate and records unacknowledged gaps without blocking', async () => {
  const previousHome = process.env.MAGNETIZE_HOME;
  const home = activateHome();
  const server = serve(tempRoot(), 0, deps({ mediaGateForKit: () => gapGate() }));
  servers.push(server);

  try {
    const res = await post(server.url, '/api/onboarding/activate-kit', { slug: 'acme-gaps' });
    expect(res.status).toBe(200);
    const data = (await res.json()) as ActivateReply;
    expect(data.ok).toBe(true);
    expect(data.slug).toBe('acme-gaps');
    expect(data.kitDir).toBe(join(home, 'brand-kit', 'acme-gaps'));
    expect(data.reviewUrl).toBe('/review?kit=acme-gaps&new=1');
    expect(data.mediaGate.ok).toBe(false);
    expect(data.mediaGate.deficits.map((d) => d.role)).toEqual(['product', 'lifestyle']);
    expect(data.gapsAcknowledged).toBe(false);

    const gaps = JSON.parse(readFileSync(join(data.kitDir, 'media-gaps.json'), 'utf8')) as {
      at: string;
      acknowledged: boolean;
      gate: MediaGate;
    };
    expect(gaps.acknowledged).toBe(false);
    expect(gaps.gate).toEqual(gapGate());
    expect(Number.isNaN(Date.parse(gaps.at))).toBe(false);
  } finally {
    if (previousHome === undefined) delete process.env.MAGNETIZE_HOME;
    else process.env.MAGNETIZE_HOME = previousHome;
  }
});

test('activate-kit records an acknowledged gap and still succeeds', async () => {
  const previousHome = process.env.MAGNETIZE_HOME;
  const home = activateHome();
  const server = serve(tempRoot(), 0, deps({ mediaGateForKit: () => gapGate() }));
  servers.push(server);

  try {
    const res = await post(server.url, '/api/onboarding/activate-kit', { slug: 'acme-gaps', acknowledgeGaps: true });
    expect(res.status).toBe(200);
    const data = (await res.json()) as ActivateReply;
    expect(data.gapsAcknowledged).toBe(true);
    expect(data.mediaGate.ok).toBe(false);

    const gaps = JSON.parse(readFileSync(join(home, 'brand-kit', 'acme-gaps', 'media-gaps.json'), 'utf8')) as {
      acknowledged: boolean;
      gate: MediaGate;
    };
    expect(gaps.acknowledged).toBe(true);
    expect(gaps.gate.ok).toBe(false);
  } finally {
    if (previousHome === undefined) delete process.env.MAGNETIZE_HOME;
    else process.env.MAGNETIZE_HOME = previousHome;
  }
});

test('activate-kit writes no media-gaps.json when the gate is met', async () => {
  const previousHome = process.env.MAGNETIZE_HOME;
  const home = activateHome();
  const server = serve(tempRoot(), 0, deps({ mediaGateForKit: () => metGate() }));
  servers.push(server);

  try {
    const res = await post(server.url, '/api/onboarding/activate-kit', { slug: 'acme-gaps' });
    expect(res.status).toBe(200);
    const data = (await res.json()) as ActivateReply;
    expect(data.mediaGate.ok).toBe(true);
    expect(data.gapsAcknowledged).toBe(false);
    expect(existsSync(join(home, 'brand-kit', 'acme-gaps', 'media-gaps.json'))).toBe(false);
  } finally {
    if (previousHome === undefined) delete process.env.MAGNETIZE_HOME;
    else process.env.MAGNETIZE_HOME = previousHome;
  }
});

test('POST /api/media/gap-crawl answers 202 and its runner discovers before curating', async () => {
  const calls: string[] = [];
  const discovered: Array<{ kitDir: string; roles: string[] }> = [];
  const enqueued: EnqueueOptions[] = [];
  const s = start(
    deps({
      mediaGateForKit: () => gapGate(),
      discoverMissingMedia: async (kitDir, deficits) => {
        calls.push('discover');
        discovered.push({ kitDir, roles: deficits.map((d) => d.role) });
        return { pages: ['https://acme.test/about'], saved: 3, skipped: 1, sitemapUrl: 'https://acme.test/sitemap.xml' };
      },
      curateMedia: async () => {
        calls.push('curate');
        return doneReport;
      },
      enqueueCuration: (kitDir, opts = {}) => {
        enqueued.push(opts);
        return queuedJob(kitDir, opts.trigger ?? 'manual', 'job-gap-1');
      },
      latestCurationJob: () => null,
    }),
  );

  const res = await post(s.url, '/api/media/gap-crawl', { kit: 'sample' });
  expect(res.status).toBe(202);
  const data = (await res.json()) as { job: CurationJob; reused: boolean };
  expect(data.reused).toBe(false);
  expect(data.job.jobId).toBe('job-gap-1');
  expect(data.job.state).toBe('queued');
  expect(data.job.trigger).toBe('gap-crawl');

  // The route never awaits the job: nothing has run yet.
  expect(calls).toEqual([]);
  expect(enqueued.length).toBe(1);
  expect(enqueued[0]!.trigger).toBe('gap-crawl');
  expect(typeof enqueued[0]!.brandName).toBe('string');
  const run = enqueued[0]!.runner;
  expect(typeof run).toBe('function');

  const report = await run!(data.job.kitDir, {});
  expect(report.ok).toBe(true);
  expect(calls).toEqual(['discover', 'curate']);
  expect(discovered).toEqual([{ kitDir: data.job.kitDir, roles: ['product', 'lifestyle'] }]);
});

test('the gap-crawl runner skips discovery when the gate has no deficits', async () => {
  const calls: string[] = [];
  const enqueued: EnqueueOptions[] = [];
  const s = start(
    deps({
      mediaGateForKit: () => metGate(),
      discoverMissingMedia: async () => {
        calls.push('discover');
        return { pages: [], saved: 0, skipped: 0, sitemapUrl: null };
      },
      curateMedia: async () => {
        calls.push('curate');
        return doneReport;
      },
      enqueueCuration: (kitDir, opts = {}) => {
        enqueued.push(opts);
        return queuedJob(kitDir, opts.trigger ?? 'manual', 'job-gap-met');
      },
    }),
  );

  expect((await post(s.url, '/api/media/gap-crawl', { kit: 'sample' })).status).toBe(202);
  const report = await enqueued[0]!.runner!('/kit/path', {});
  expect(report.ok).toBe(true);
  expect(calls).toEqual(['curate']);
});

test('a throwing discovery still curates the media already on disk', async () => {
  const calls: string[] = [];
  const enqueued: EnqueueOptions[] = [];
  const s = start(
    deps({
      mediaGateForKit: () => gapGate(),
      discoverMissingMedia: async () => {
        calls.push('discover');
        throw new Error('crawl exploded');
      },
      curateMedia: async () => {
        calls.push('curate');
        return doneReport;
      },
      enqueueCuration: (kitDir, opts = {}) => {
        enqueued.push(opts);
        return queuedJob(kitDir, opts.trigger ?? 'manual', 'job-gap-2');
      },
    }),
  );

  const res = await post(s.url, '/api/media/gap-crawl', { kit: 'sample' });
  expect(res.status).toBe(202);
  const run = enqueued[0]!.runner;
  expect(typeof run).toBe('function');

  const report = await run!('/kit/path', {});
  expect(report.ok).toBe(true);
  expect(calls).toEqual(['discover', 'curate']);
});

test('gap-crawl rejects a malformed kit slug before anything is enqueued', async () => {
  const enqueued: string[] = [];
  const s = start(
    deps({
      enqueueCuration: (kitDir, opts = {}) => {
        enqueued.push(kitDir);
        return queuedJob(kitDir, opts.trigger ?? 'manual');
      },
    }),
  );

  expect((await post(s.url, '/api/media/gap-crawl', { kit: '../etc' })).status).toBe(400);
  expect((await post(s.url, '/api/media/gap-crawl', {})).status).toBe(400);
  expect((await post(s.url, '/api/media/gap-crawl', { kit: 'Not A Slug' })).status).toBe(400);
  expect(enqueued.length).toBe(0);
});
