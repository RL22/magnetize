import { afterEach, expect, test } from 'bun:test';
import { serve, type ReviewerDeps } from '../src/serve';
import type { Probe, Provider, ReviewFile } from '../src/reviewer-types';
import { newStory } from './helpers';

const probe = (provider: Provider, action: Probe['action'] = 'ready'): Probe => ({ provider, installed: true, signedIn: true, billing: 'subscription', envKeys: [], action, note: `${provider} note` });
const review: ReviewFile = { copyHash: 'h', writer: 'claude', reviewer: 'codex', sameProvider: false, at: 'now', status: 'ok', findings: [] };

function stubs(over: Partial<ReviewerDeps> = {}) {
  const calls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const deps: ReviewerDeps = {
    probeProviders: async () => [probe('claude'), probe('codex')],
    pickReviewer: (writer) => ({ reviewer: writer === 'claude' ? 'codex' : 'claude', sameProvider: false, reason: 'other provider' }),
    readReview: () => null,
    runReview: async (_r, id, w) => { calls.push(`${id}:${w}`); await gate; return review; },
    curateMedia: async () => ({ ok: true, durationMs: 0, batches: 0, reviewed: 0, kept: 0, deleted: [], renamed: [], undecided: [], deferred: [], dryRun: false, total: 0 }),
    enqueueCuration: () => ({ jobId: 'cur-test', kitDir: '', slug: '', trigger: 'manual', state: 'queued', queuedAt: '', startedAt: null, finishedAt: null, progress: null, report: null, error: null }),
    curationJob: () => null,
    latestCurationJob: () => null,
    mediaGateForKit: () => ({ ok: true, counted: 20, minTotal: 20, total: 20, refs: 0, roles: [], deficits: [], summary: '20/20 slot-ready — every role met · 0 OG refs' }),
    discoverMissingMedia: async () => ({ pages: [], saved: 0, skipped: 0, sitemapUrl: null }),
    ...over,
  };
  return { deps, calls, release };
}

const servers: { stop(): Promise<void> }[] = [];
afterEach(async () => { while (servers.length) await servers.pop()!.stop(); });
const start = (root: string, deps: ReviewerDeps) => { const s = serve(root, 0, deps); servers.push(s); return s; };
const post = (url: string, path: string, body: unknown = {}) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dialed': 'page', origin: url }, body: JSON.stringify(body) });

test('GET /api/reviewer returns probes and a pairing per writer', async () => {
  const { root } = newStory();
  const { deps } = stubs();
  const s = start(root, deps);
  const data: any = await (await fetch(`${s.url}/api/reviewer`)).json();
  expect(data.probes.map((p: Probe) => p.provider)).toEqual(['claude', 'codex']);
  expect(data.consent).toBeUndefined();
  expect(data.pairs.claude.reviewer).toBe('codex');
  expect(data.pairs.codex.reviewer).toBe('claude');
});

test('the consent endpoints are gone', async () => {
  const { root } = newStory();
  const s = start(root, stubs().deps);
  expect((await post(s.url, '/api/reviewer/consent', { provider: 'codex' })).status).toBe(404);
  expect((await post(s.url, '/api/reviewer/consent/revoke', { provider: 'codex' })).status).toBe(404);
});

test('review is refused 409 with no pairing, starts in the background with one', async () => {
  const { root, storyId } = newStory();
  const { deps, calls, release } = stubs();
  const s = start(root, deps);
  const path = `/api/stories/${storyId}/agents/claude/review`;
  const t = Date.now();
  const res = await post(s.url, path);
  expect(Date.now() - t).toBeLessThan(500);
  expect(await res.json()).toEqual({ started: true });
  expect(calls).toEqual([`${storyId}:claude`]);
  const view: any = await (await fetch(`${s.url}/api/stories/${storyId}`)).json();
  expect(view.agents.find((a: any) => a.agent === 'claude').reviewing).toBe(true);
  await post(s.url, path); // second click while running does not start another
  expect(calls.length).toBe(1);
  release();
  await Bun.sleep(20);
  const after: any = await (await fetch(`${s.url}/api/stories/${storyId}`)).json();
  expect(after.agents.find((a: any) => a.agent === 'claude').reviewing).toBe(false);
});

test('review is refused when no reviewer is available, and for unknown stories', async () => {
  const { root, storyId } = newStory();
  const { deps } = stubs({ pickReviewer: () => null });
  const s = start(root, deps);
  expect((await post(s.url, `/api/stories/${storyId}/agents/codex/review`)).status).toBe(409);
  expect((await post(s.url, '/api/stories/nope/agents/codex/review')).status).toBe(404);
});

test('story view carries review per agent, null when none', async () => {
  const { root, storyId } = newStory();
  const { deps } = stubs({ readReview: (_r, _i, w) => (w === 'claude' ? review : null) });
  const s = start(root, deps);
  const view: any = await (await fetch(`${s.url}/api/stories/${storyId}`)).json();
  expect(view.agents.find((a: any) => a.agent === 'claude').review).toEqual(review);
  expect(view.agents.find((a: any) => a.agent === 'codex').review).toBeNull();
});
