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

    // B3: WCAG 2.2 AA structure, skip link, headings & focus-visible
    expect(html).toContain('href="#main-content"');
    expect(html).toContain('Skip to main content');
    expect(html).toContain('<main id="main-content"');
    expect(html).toContain('<h1 ');
    expect(html).toContain('New campaign');
    expect(html).toContain(':focus-visible');

    // B5 & M1: High-contrast .btn-aa tokens replacing washed-out .btn-outline
    expect(html).toContain('--aa-ink');
    expect(html).toContain('.btn-aa');
    expect(html).not.toContain('btn-outline');
    expect(html).toContain('Approve All Ready (0)');
    expect(html).toContain('Export Approved Bundle (0/0)');

    // B1: Multi-slide carousel viewer
    expect(html).toContain('/slide/1');
    expect(html).toContain('carousel-prev');
    expect(html).toContain('carousel-next');
    expect(html).toContain('slide-dot');
    expect(html).toContain('Slide 1 of');

    // B2: Safe Quick Edit with label, disclosure ARIA, cancel & inline error
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="edit-');
    expect(html).toContain('<label for="edit-text-');
    expect(html).toContain('cancel-inline-btn');
    expect(html).toContain('edit-error-');

    // B4 & B6: Assertive error recovery banner + polite live status regions
    expect(html).toContain('id="review-error" role="alert" aria-live="assertive"');
    expect(html).toContain('id="review-error-retry"');
    expect(html).toContain('Brand kit unavailable');
    expect(html).toContain('id="review-status" role="status" aria-live="polite"');
    expect(html).toContain('id="intake-status" role="status" aria-live="polite"');
    expect(html).toContain('id="revise-status" role="status" aria-live="polite"');

    // B7: Dynamic active agent selection (no unconditional hardcoded 'claude' in review.revise)
    expect(html).toContain('id="revise-agent"');
    expect(html).not.toContain("kind: 'review.revise', storyId: currentStoryId, agent: 'claude'");

    // Phase 2 PRD: Setup->Create New handoff, Plan Gate, Run Polling, Linked-Set Quick Edit & Request Changes
    expect(html).toContain('id="kit-badge"');
    expect(html).not.toContain('id="kit-select"');
    expect(html).not.toContain('<details id="intake-drawer"');
    expect(html).toContain('id="new-campaign-btn"');
    expect(html).toContain('id="back-to-campaigns-btn"');
    expect(html).toContain('id="bridge-handoff-card"');
    expect(html).toContain('id="run-progress-banner"');
    expect(html).toContain('id="cancel-run-btn"');
    expect(html).toContain('id="plan-gate-panel"');
    expect(html).toContain('accept-plan-btn');
    expect(html).toContain('request-changes-btn');
    expect(html).toContain('/slots');

    // Read-only ?kit=<slug> resolution + mode + kits list
    const kitRes = await fetch(`${server.url}/api/brand-kit?kit=sample`);
    expect(kitRes.status).toBe(200);
    const kitJson = (await kitRes.json()) as { slug: string; mode: string; kits: Array<{ slug: string }> };
    expect(kitJson.slug).toBe('sample');
    expect(kitJson.mode).toBe('serve');
    expect(Array.isArray(kitJson.kits)).toBe(true);
    expect(kitJson.kits.some((k) => k.slug === 'sample')).toBe(true);

    const res = await fetch(`${server.url}/api/stories`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: server.url, 'x-magnetize': 'page' },
      body: JSON.stringify({
        stories: ['# (Synthetic pilot) Home health nurses cut charting time in half'],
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

    // GET /api/stories returns human-readable title, audience, goal, assetCount, approvedCount
    const listRes = await fetch(`${server.url}/api/stories`);
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as Array<{
      storyId: string;
      title: string;
      confirmed: boolean;
      kit: string | null;
      audience: string | null;
      goal: string | null;
      assetCount: number;
      approvedCount: number;
    }>;
    const entry = list.find((s) => s.storyId === storyId);
    expect(entry).toBeDefined();
    expect(entry!.title).toBe('Home health nurses cut charting time in half');
    expect(entry!.title.length).toBeLessThanOrEqual(64);
    expect(entry!.audience).toBe('Clinical Ops & Home Health Leaders');
    expect(entry!.goal).toBe('Book 15-minute product demos');
    expect(entry!.assetCount).toBe(0);
    expect(entry!.approvedCount).toBe(0);

    // GET /api/stories/:id also includes title
    const detailRes = await fetch(`${server.url}/api/stories/${storyId}`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as { storyId: string; title: string };
    expect(detail.title).toBe('Home health nurses cut charting time in half');
  } finally {
    await server.stop();
    rmSync(root, { recursive: true, force: true });
  }
});
