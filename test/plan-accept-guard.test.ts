// A plan accepted while its writer is mid-turn strands the accepted hash; the API must refuse it.
import { afterAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cancelAll, shutdownAgents } from '../src/agents';
import { serve } from '../src/serve';
import { newStory } from './helpers';

const stubs = mkdtempSync(join(tmpdir(), 'mag-plan-guard-'));
writeFileSync(join(stubs, 'codex'), '#!/bin/sh\nsleep 30\n');
chmodSync(join(stubs, 'codex'), 0o755);
const previousPath = process.env.PATH ?? '';
process.env.PATH = `${stubs}:${previousPath}`;

const { root, storyId } = newStory();
const server = serve(root, 0, {});
const post = (path: string, body: unknown = {}) =>
  fetch(server.url + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-magnetize': 'page', origin: server.url },
    body: JSON.stringify(body),
  });

afterAll(async () => {
  cancelAll();
  await shutdownAgents();
  await server.stop();
  process.env.PATH = previousPath;
  rmSync(stubs, { recursive: true, force: true });
});

test('accepting a plan while its writer is running is refused with 409', async () => {
  const confirm = await post(`/api/stories/${storyId}/confirm`, { agents: ['codex'] });
  expect(confirm.status).toBe(200);

  const res = await post(`/api/stories/${storyId}/agents/codex/plan/accept`, { planHash: 'deadbeefdeadbeef' });
  expect(res.status).toBe(409);
  const data = (await res.json()) as { error: string };
  expect(data.error).toContain('still working');
});