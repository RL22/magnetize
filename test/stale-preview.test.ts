// A nulled current.hash must keep the last rendered version previewable.
// Approve and export still refuse that missing hash.
import { expect, test } from 'bun:test';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendEvent } from '../src/store';
import { storyDir } from '../src/source';
import { serve } from '../src/serve';
import { newStory } from './helpers';

const STORED = 'aaaaaaaaaaaaaaaa';
const NEWER = 'bbbbbbbbbbbbbbbb';

function writeVersion(root: string, jobId: string, hash: string, body: string) {
  const dir = join(root, 'jobs', jobId, 'versions', hash, 'source');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'spec.json'), JSON.stringify({
    jobId, storyId: 'unused', agent: 'claude', family: 'text', channel: 'email', layout: 'note',
    slots: { body },
  }));
  writeFileSync(join(dir, 'resolved.json'), JSON.stringify({ values: { body, subject: 'Handoff' }, agency: '' }));
}

test('null hash keeps staleHash preview and refuses approve and export', async () => {
  const { root, storyId } = newStory();
  const jobId = 'stale-job';
  writeVersion(root, jobId, STORED, 'Stored handoff copy that was already rendered.');
  writeVersion(root, jobId, NEWER, 'A later directory that was never the current hash.');
  const newerDir = join(root, 'jobs', jobId, 'versions', NEWER);
  const future = new Date(Date.now() + 60_000);
  utimesSync(newerDir, future, future);
  appendEvent(storyDir(root, storyId), {
    type: 'version.created', person: 'tool', agent: 'claude', data: { jobId, hash: STORED },
  });
  appendEvent(storyDir(root, storyId), {
    type: 'asset.approved', person: 'tester', agent: 'claude', data: { jobId, hash: STORED },
  });
  writeFileSync(join(root, 'jobs', jobId, 'current.json'), JSON.stringify({
    jobId, storyId, agent: 'claude', family: 'text', channel: 'email', layout: 'note',
    hash: null,
    findings: [{ sev: 'BLOCK', jobId, slot: 'body', line: 1, message: 'required slot is empty' }],
  }, null, 2));

  const server = serve(root, 0);
  const headers = { 'content-type': 'application/json', origin: server.url, 'x-magnetize': 'page' };
  const post = (path: string, body: unknown) => fetch(`${server.url}${path}`, {
    method: 'POST', headers, body: JSON.stringify(body),
  });
  try {
    const page = await (await fetch(`${server.url}/review`)).text();
    expect(page).toContain('Changed since approval');
    expect(page).toContain('a.staleHash');
    expect(page).toContain('previewHashOf');
    expect(page).toContain("const canQuickEdit = Boolean(a.hash || slots.length > 0);");
    expect(page).toContain("${a.approved || blocked || !a.hash ? 'disabled' : ''}");

    const view = await (await fetch(`${server.url}/api/stories/${storyId}`)).json() as {
      assets: Array<{
        jobId: string;
        hash: string | null;
        staleHash: string | null;
        changedSinceApproval: boolean;
        approved: boolean;
        text: { body?: string } | null;
      }>;
    };
    const asset = view.assets.find((a) => a.jobId === jobId)!;
    expect(asset.hash).toBeNull();
    expect(asset.staleHash).toBe(STORED);
    expect(asset.staleHash).not.toBe(NEWER);
    expect(asset.changedSinceApproval).toBe(true);
    expect(asset.approved).toBe(false);
    expect(asset.text?.body).toContain('Stored handoff copy');

    const previewUrl = `/api/jobs/${jobId}/html/${asset.staleHash}`;
    const preview = await fetch(`${server.url}${previewUrl}`);
    expect(preview.status).toBe(200);
    expect(await preview.text()).toContain('Stored handoff copy');

    const approve = await post(`/api/jobs/${jobId}/approve`, { hash: STORED });
    expect(approve.status).toBe(409);
    const approveMissing = await post(`/api/jobs/${jobId}/approve`, {});
    expect(approveMissing.status).toBe(400);

    const exported = await post(`/api/stories/${storyId}/export`, {});
    expect(exported.ok).toBe(false);
    const exportBody = await exported.json() as { error?: string; dir?: string };
    expect(exportBody.dir).toBeUndefined();
    expect(exportBody.error).toBeTruthy();

    const changes = await post(`/api/jobs/${jobId}/changes`, { hash: null, text: 'restore the required line' });
    expect(changes.status).toBe(409);
    const after = await (await fetch(`${server.url}/api/stories/${storyId}`)).json() as {
      assets: Array<{ jobId: string; approved: boolean; hash: string | null }>;
    };
    const still = after.assets.find((a) => a.jobId === jobId)!;
    expect(still.hash).toBeNull();
    expect(still.approved).toBe(false);
  } finally {
    await server.stop();
  }
});