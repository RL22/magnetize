import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initBrandKit } from '../src/onboarding';
import { contrastRatio, evaluateKitCompleteness, writeKitCheckMd } from '../src/kit-completeness';

test('contrastRatio distinguishes AA-passing vs failing pairs', () => {
  expect(contrastRatio('#111827', '#ffffff')).toBeGreaterThan(10);
  expect(contrastRatio('#000000', '#000000')).toBe(1);
});

test('evaluateKitCompleteness blocks incomplete kit and passes when all 8 items are satisfied', () => {
  const kitsDir = mkdtempSync(join(tmpdir(), 'mag-comp-'));
  try {
    initBrandKit('acme', { brandName: 'Acme Health', primary: '#2563eb' }, kitsDir);
    const dir = join(kitsDir, 'acme');

    const before = evaluateKitCompleteness(dir);
    expect(before.total).toBe(8);
    expect(before.ready).toBe(false);
    expect(before.items.find((i) => i.id === 'company')?.status).toBe('missing');
    expect(before.items.find((i) => i.id === 'audience')?.status).toBe('missing');

    // Fill remaining 4-color palette, voice, company, and audience
    const tokensPath = join(dir, 'tokens.json');
    const tokens = JSON.parse(require('node:fs').readFileSync(tokensPath, 'utf8'));
    tokens.colors = { primary: '#2563eb', secondary: '#1e293b', accent: '#0f766e', background: '#ffffff' };
    tokens.fonts = { sans: 'Inter' };
    writeFileSync(tokensPath, JSON.stringify(tokens, null, 2));
    mkdirSync(join(dir, 'playbooks'), { recursive: true });
    writeFileSync(join(dir, 'playbooks', 'voice.md'), '# Acme Voice\nDirect, warm, and evidence-backed copy for clinical leaders.\n');
    mkdirSync(join(dir, 'sources'), { recursive: true });
    writeFileSync(join(dir, 'sources', 'business.json'), JSON.stringify({
      oneLiner: 'AI charting for home health agencies.',
      offerings: ['Automated OASIS charting'],
      ctas: ['Book a demo'],
      audiences: ['Clinical Ops Leaders'],
    }, null, 2));

    const after = writeKitCheckMd(dir);
    expect(after.score).toBe(8);
    expect(after.ready).toBe(true);
    const checkMd = require('node:fs').readFileSync(join(dir, 'check.md'), 'utf8');
    expect(checkMd.split('\n')[0]).toBe('pass');
  } finally {
    rmSync(kitsDir, { recursive: true, force: true });
  }
});
