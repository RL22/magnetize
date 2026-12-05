import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '../src/serve';
import { extractTokensFromHtml } from '../src/url-tokens';
import { mineVoiceAndLexicon } from '../src/voice-miner';

test('extractTokensFromHtml pulls title, primary color, and Google font', () => {
  const html = `<!doctype html><html><head>
    <title>Harbor Health</title>
    <meta name="theme-color" content="#0f766e" />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600" rel="stylesheet" />
  </head><body></body></html>`;
  const tokens = extractTokensFromHtml('https://harbor.example', html);
  expect(tokens.title).toBe('Harbor Health');
  expect(tokens.primary).toBe('#0f766e');
  expect(tokens.sansFont).toBe('Inter');
  expect(tokens.method).toBe('fetch');
});

test('mineVoiceAndLexicon drafts voice.md and banned.json from samples', () => {
  const draft = mineVoiceAndLexicon('Harbor Health', [
    "We're cutting charting time for home health nurses. Short sentences win.",
    "Our team built this with clinicians, not consultants.",
  ]);
  expect(draft.stats.sampleCount).toBe(2);
  expect(draft.stats.usesContractions).toBe(true);
  expect(draft.stats.usesFirstPerson).toBe(true);
  expect(draft.voiceMarkdown).toContain('# Harbor Health Voice Playbook');
  expect(draft.bannedRules.patterns.length).toBeGreaterThan(0);
});

test('GET /onboarding and POST /api/onboarding/save-kit write kit to disk', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mag-onb-root-'));
  const home = mkdtempSync(join(tmpdir(), 'mag-onb-home-'));
  const prevHome = process.env.MAGNETIZE_HOME;
  process.env.MAGNETIZE_HOME = home;
  const server = serve(root, 0);
  try {
    const page = await fetch(`${server.url}/onboarding`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Magnetize — Brand Kit Onboarding');

    const res = await fetch(`${server.url}/api/onboarding/save-kit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: server.url, 'x-magnetize': 'page' },
      body: JSON.stringify({
        slug: 'acme-health',
        brandName: 'Acme Health',
        primary: '#0f766e',
        voiceMarkdown: '# Acme Voice\nDirect and warm.',
        bannedPatterns: ['synergy', 'delve'],
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { slug: string; kitDir: string; problems: string[] };
    expect(data.slug).toBe('acme-health');
    expect(existsSync(join(data.kitDir, 'playbooks', 'voice.md'))).toBe(true);
    expect(readFileSync(join(data.kitDir, 'playbooks', 'voice.md'), 'utf8')).toContain('Direct and warm.');
    expect(readFileSync(join(data.kitDir, 'rules', 'banned.json'), 'utf8')).toContain('synergy');
  } finally {
    await server.stop();
    if (prevHome === undefined) delete process.env.MAGNETIZE_HOME;
    else process.env.MAGNETIZE_HOME = prevHome;
    rmSync(root, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});
