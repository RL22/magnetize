import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '../src/serve';
import { storyDir } from '../src/source';

test('GET /review serves Basecoat review UI and POST /api/stories persists audience + goal brief', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mag-rev-'));
  const server = serve(root, 0);
  try {
    const page = await fetch(`${server.url}/review`);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('Magnetize — Review &amp; Approve');
    expect(html).toContain('audience-select');
    expect(html).toContain('goal-input');

    const res = await fetch(`${server.url}/api/stories`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: server.url, 'x-magnetize': 'page' },
      body: JSON.stringify({
        stories: ['Home health nurses cut charting time in half during the Q3 pilot.'],
        audience: 'Clinical Ops & Home Health Leaders',
        goal: 'Book 15-minute product demos',
      }),
    });
    expect(res.status).toBe(200);
    const [{ storyId }] = (await res.json()) as Array<{ storyId: string }>;
    const briefPath = join(storyDir(root, storyId), 'brief.json');
    expect(existsSync(briefPath)).toBe(true);
    const brief = JSON.parse(readFileSync(briefPath, 'utf8'));
    expect(brief).toEqual({
      audience: 'Clinical Ops & Home Health Leaders',
      goal: 'Book 15-minute product demos',
    });
  } finally {
    await server.stop();
    rmSync(root, { recursive: true, force: true });
  }
});
