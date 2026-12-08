import { afterEach, expect, test } from 'bun:test';
import { serve, type ReviewerDeps } from '../src/serve';
import type { CurationReport } from '../src/media-curate';

const emptyReport: CurationReport = {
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
};

const deps = (curate: ReviewerDeps['curateMedia'], over: Partial<ReviewerDeps> = {}): ReviewerDeps => ({
  probeProviders: async () => [],
  pickReviewer: () => ({ reviewer: 'codex', sameProvider: false, reason: 'test' }),
  readReview: () => null,
  runReview: async () => {
    throw new Error('reviewers are not exercised here');
  },
  curateMedia: curate,
  ...over,
});

const servers: { stop(): Promise<void> }[] = [];
afterEach(async () => {
  while (servers.length) await servers.pop()!.stop();
});
const start = (d: ReviewerDeps) => {
  const s = serve('/tmp/magnetize-media-api-test', 0, d);
  servers.push(s);
  return s;
};
const post = (url: string, path: string, body: unknown = {}) =>
  fetch(url + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-magnetize': 'page', origin: url },
    body: JSON.stringify(body),
  });

test('POST /api/media/curate runs the curator for the requested kit and returns the refreshed library', async () => {
  const calls: Array<{ kitDir: string; opts: unknown }> = [];
  const s = start(
    deps(async (kitDir, opts) => {
      calls.push({ kitDir, opts });
      return emptyReport;
    }),
  );

  const res = await post(s.url, '/api/media/curate', { kit: 'sample' });
  expect(res.status).toBe(200);

  const data: any = await res.json();
  expect(data.ok).toBe(true);
  expect(data.report.kept).toBe(2);
  expect(data.report.renamed).toEqual([{ from: 'product-a.png', to: 'product-clinician-dashboard.png' }]);
  expect(Array.isArray(data.assets)).toBe(true);

  expect(calls.length).toBe(1);
  expect(calls[0]!.kitDir.endsWith('/sample')).toBe(true);
  expect(calls[0]!.opts).toMatchObject({ dryRun: false });
  expect(typeof (calls[0]!.opts as { brandName?: string }).brandName).toBe('string');
});

test('a failed curation answers 502 instead of reporting success', async () => {
  const s = start(
    deps(async () => ({ ...emptyReport, ok: false, batches: 2, error: 'delegate exited with code 1' })),
  );
  const res = await post(s.url, '/api/media/curate', { kit: 'sample' });
  expect(res.status).toBe(502);
  const data: any = await res.json();
  expect(data.error).toContain('delegate exited with code 1');
});

test('a malformed kit slug is rejected before any curation runs', async () => {
  let called = false;
  const s = start(
    deps(async () => {
      called = true;
      return emptyReport;
    }),
  );
  expect((await post(s.url, '/api/media/curate', { kit: '../etc' })).status).toBe(400);
  expect((await post(s.url, '/api/media/curate', {})).status).toBe(400);
  expect(called).toBe(false);
});