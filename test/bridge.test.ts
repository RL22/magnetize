import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBridge } from '../src/bridge';

test('runBridge starts localhost server, receives browser submission, and shuts down cleanly', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mag-bridge-'));
  let readyUrl = '';
  try {
    const bridgePromise = runBridge({
      root,
      route: '/review',
      storyId: 'demo-123456',
      port: 0,
      open: false,
      timeoutMs: 10_000,
      onReady(url) {
        readyUrl = url;
      },
    });

    // Wait briefly for onReady to fire
    while (!readyUrl) await Bun.sleep(10);
    expect(readyUrl).toContain('/review?story=demo-123456');

    const origin = new URL(readyUrl).origin;
    const res = await fetch(`${origin}/api/bridge/submit`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        'x-magnetize': 'page',
      },
      body: JSON.stringify({
        kind: 'review.revise',
        storyId: 'demo-123456',
        agent: 'claude',
        feedback: 'Tighten the headline to 6 words.',
      }),
    });

    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean };
    expect(json.ok).toBe(true);

    const submitted = await bridgePromise;
    expect(submitted).toEqual({
      kind: 'review.revise',
      storyId: 'demo-123456',
      agent: 'claude',
      feedback: 'Tighten the headline to 6 words.',
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
