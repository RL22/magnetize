import { describe, expect, test } from 'bun:test';
import {
  COMPACT_PROMPT_MAX_BYTES,
  MAX_FAST_FINDINGS,
  MAX_FINDING_MESSAGE,
  buildCompactCriticPrompt,
  buildScopedChangeDirective,
  parseFastCriticJson,
  runFastCritic,
  type FastCriticExecFn,
} from '../src/fast-critic';

describe('buildCompactCriticPrompt', () => {
  test('builds a compact prompt with brand, voice, assets, and strict JSON contract', () => {
    const prompt = buildCompactCriticPrompt({
      brandName: 'Acme Health',
      voiceSummary: 'Warm, concrete, zero hype, one clear CTA per asset.',
      assets: [
        {
          jobId: 'job-social-1',
          family: 'social-card',
          slots: {
            headline: 'Same-day labs without the wait',
            body: 'Book in two minutes and see results on your phone.',
          },
        },
      ],
    });

    expect(Buffer.byteLength(prompt, 'utf8')).toBeLessThan(6144);
    expect(prompt).toContain('Acme Health');
    expect(prompt).toContain('Warm, concrete, zero hype');
    expect(prompt).toContain('jobId=job-social-1');
    expect(prompt).toContain('family=social-card');
    expect(prompt).toContain('headline: Same-day labs without the wait');
    expect(prompt).toContain('{"findings":[');
    expect(prompt).toContain('BEGIN DATA');
    expect(prompt).toContain('END DATA');
  });

  test('enforces strict <6 KB UTF-8 cap on oversized bundles with multibyte text', () => {
    const hugeVoice = 'Clear, direct voice. '.repeat(200);
    const assets = Array.from({ length: 40 }, (_, i) => ({
      jobId: `job-${i + 1}`,
      family: 'linkedin-carousel',
      slots: {
        headline: `Slide ${i + 1} headline — café naïve 🚀 ` + 'word '.repeat(80),
        body: 'Detailed body copy that would otherwise overflow the prompt budget. '.repeat(20),
      },
    }));

    const prompt = buildCompactCriticPrompt({
      brandName: 'Oversized Brand',
      voiceSummary: hugeVoice,
      assets,
    });

    const bytes = Buffer.byteLength(prompt, 'utf8');
    expect(bytes).toBeLessThanOrEqual(COMPACT_PROMPT_MAX_BYTES);
    expect(bytes).toBeLessThan(6144);
    expect(prompt).toContain('[truncated]');
    expect(prompt.endsWith('END DATA')).toBe(true);
  });

  test('handles empty assets and empty voice summary cleanly', () => {
    const prompt = buildCompactCriticPrompt({
      brandName: 'MinimalCo',
      voiceSummary: '',
      assets: [],
    });

    expect(prompt).toContain('Voice: (none)');
    expect(prompt).toContain('Assets:\n(none)');
    expect(Buffer.byteLength(prompt, 'utf8')).toBeLessThan(6144);
  });
});

describe('parseFastCriticJson', () => {
  const allowed = new Set(['job-1', 'job-2']);

  test('parses valid strict JSON findings', () => {
    const raw = JSON.stringify({
      findings: [
        { jobId: 'job-1', slot: 'headline', kind: 'hook', message: 'Lead with the concrete patient benefit.' },
        { jobId: 'job-2', slot: 'cta', kind: 'voice', message: 'Two CTAs compete; pick one.' },
      ],
    });

    const findings = parseFastCriticJson(raw, allowed);
    expect(findings).toEqual([
      { jobId: 'job-1', slot: 'headline', kind: 'hook', message: 'Lead with the concrete patient benefit.' },
      { jobId: 'job-2', slot: 'cta', kind: 'voice', message: 'Two CTAs compete; pick one.' },
    ]);
  });

  test('strips markdown code fences and surrounding prose', () => {
    const raw = [
      'Here are the advisory findings:',
      '```json',
      '{"findings":[{"jobId":"job-1","slot":"body","kind":"redundancy","message":"Repeats the headline verbatim."}]}',
      '```',
      'Done.',
    ].join('\n');

    const findings = parseFastCriticJson(raw, allowed);
    expect(findings).toEqual([
      { jobId: 'job-1', slot: 'body', kind: 'redundancy', message: 'Repeats the headline verbatim.' },
    ]);
  });

  test('filters unknown jobIds, invalid kinds, and malformed entries', () => {
    const raw = JSON.stringify({
      findings: [
        { jobId: 'job-unknown', slot: 'headline', kind: 'hook', message: 'Should be rejected.' },
        { jobId: 'job-1', slot: 'headline', kind: 'bogus-kind', message: 'Invalid kind.' },
        { jobId: 'job-1', slot: 'headline', kind: 'fit', message: 12345 },
        null,
        { jobId: 'job-2', slot: 'subhead', kind: 'consistency', message: 'Matches allowed jobId and kind.' },
      ],
    });

    const findings = parseFastCriticJson(raw, allowed);
    expect(findings).toEqual([
      { jobId: 'job-2', slot: 'subhead', kind: 'consistency', message: 'Matches allowed jobId and kind.' },
    ]);
  });

  test('sanitizes control characters, strips angle brackets, and caps message length and count at 30', () => {
    const many = Array.from({ length: 45 }, (_, i) => ({
      jobId: 'job-1',
      slot: `slot\u0007-${i}`,
      kind: 'support',
      message: `Issue\u0000\n\t#${i} <script>alert(1)</script> ` + 'x'.repeat(250),
    }));

    const findings = parseFastCriticJson(JSON.stringify({ findings: many }), allowed);
    expect(findings.length).toBe(MAX_FAST_FINDINGS);
    expect(findings[0].slot).toBe('slot -0');
    expect(findings[0].message).not.toMatch(/[\u0000-\u001f<>]/);
    expect(findings[0].message.length).toBeLessThanOrEqual(MAX_FINDING_MESSAGE);
  });

  test('returns empty array on malformed JSON or non-JSON text without throwing', () => {
    expect(parseFastCriticJson('not json at all', allowed)).toEqual([]);
    expect(parseFastCriticJson('{"findings": [', allowed)).toEqual([]);
    expect(parseFastCriticJson('{"findings": "wrong"}', allowed)).toEqual([]);
    expect(parseFastCriticJson('', allowed)).toEqual([]);
  });
});

describe('runFastCritic', () => {
  test('invokes delegate.sh with --task cheap --no-auto-escalate and returns stdout on success', async () => {
    let seenCmd: string[] = [];
    let seenStdin = '';
    let seenTimeout = 0;

    const execFn: FastCriticExecFn = async (cmd, stdin, timeoutMs) => {
      seenCmd = cmd;
      seenStdin = stdin;
      seenTimeout = timeoutMs;
      return {
        exit: 0,
        stdout: '{"findings":[{"jobId":"job-1","slot":"headline","kind":"hook","message":"Sharpen opener."}]}',
      };
    };

    const res = await runFastCritic('PROMPT_BODY', { timeoutMs: 5000, execFn });
    expect(res.ok).toBe(true);
    expect(res.error).toBeUndefined();
    expect(res.raw).toContain('Sharpen opener.');
    expect(res.durationMs).toBeGreaterThanOrEqual(0);
    expect(seenCmd.slice(1)).toEqual(['--task', 'cheap', '--no-auto-escalate']);
    expect(seenStdin).toBe('PROMPT_BODY');
    expect(seenTimeout).toBe(5000);
  });

  test('returns clean timeout error when execFn hangs past timeoutMs', async () => {
    const hangingExec: FastCriticExecFn = () => new Promise(() => {});

    const res = await runFastCritic('PROMPT_BODY', { timeoutMs: 30, execFn: hangingExec });
    expect(res.ok).toBe(false);
    expect(res.raw).toBe('');
    expect(res.error).toContain('timed out');
    expect(res.durationMs).toBeGreaterThanOrEqual(20);
  });

  test('returns clean error on non-zero exit, empty output, or thrown exception', async () => {
    const failRes = await runFastCritic('PROMPT', {
      execFn: async () => ({ exit: 2, stdout: '' }),
    });
    expect(failRes.ok).toBe(false);
    expect(failRes.error).toContain('code 2');

    const emptyRes = await runFastCritic('PROMPT', {
      execFn: async () => ({ exit: 0, stdout: '   \n' }),
    });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.error).toContain('empty');

    const throwRes = await runFastCritic('PROMPT', {
      execFn: async () => {
        throw new Error('spawn ENOENT');
      },
    });
    expect(throwRes.ok).toBe(false);
    expect(throwRes.error).toContain('spawn ENOENT');
  });
});

describe('buildScopedChangeDirective', () => {
  test('produces a tight single-job edit directive protecting sibling variants', () => {
    const directive = buildScopedChangeDirective(
      'job-email-2',
      'email-banner',
      {
        headline: 'Spring checkups are open',
        cta: 'Book now',
      },
      'Make the headline punchier and mention evening appointments.',
    );

    expect(directive).toContain('job-email-2');
    expect(directive).toContain('email-banner');
    expect(directive).toContain('Modify ONLY the slots for jobId "job-email-2"');
    expect(directive).toContain('Do NOT rewrite, alter, or remove sibling variants');
    expect(directive).toContain('Requested change: Make the headline punchier and mention evening appointments.');
    expect(directive).toContain('- headline: Spring checkups are open');
    expect(directive).toContain('- cta: Book now');
    expect(directive.length).toBeLessThanOrEqual(2000);
  });

  test('sanitizes control characters and caps length below feedback.md limit', () => {
    const hugeSlots: Record<string, string> = {};
    for (let i = 0; i < 20; i++) {
      hugeSlots[`slot_${i}`] = `Line\u0000\nvalue ${i} ` + 'z'.repeat(300);
    }

    const directive = buildScopedChangeDirective('job-3', 'poster', hugeSlots, 'Tighten\u0007 copy\nnow');
    expect(directive.length).toBeLessThanOrEqual(1950);
    expect(directive).toContain('Tighten copy now');
    expect(directive).not.toMatch(/[\u0000-\u0008\u000b-\u001f]/);
  });
});
