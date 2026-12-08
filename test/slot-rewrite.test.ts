import { describe, expect, test } from 'bun:test';
import {
  rewriteSlot,
  rewriteSlotDeterministic,
  type SlotRewriteExecFn,
} from '../src/slot-rewrite';

describe('rewriteSlotDeterministic', () => {
  test('shorten strips filler phrases/adverbs and fits strictly <= maxChars without mid-word truncation', () => {
    const text =
      'It is important to note that our team really actually built a very comprehensive workflow in order to save clinicians hours every single week.';
    const res = rewriteSlotDeterministic({
      slotName: 'headline',
      text,
      mode: 'shorten',
      maxChars: 65,
    });

    expect(res.provider).toBe('deterministic');
    expect(res.mode).toBe('shorten');
    expect(res.original).toBe(text);
    expect(res.charCount).toBe(res.rewritten.length);
    expect(res.maxChars).toBe(65);
    expect(res.rewritten.length).toBeLessThanOrEqual(65);
    expect(res.rewritten.toLowerCase()).not.toContain('really');
    expect(res.rewritten.toLowerCase()).not.toContain('actually');
    expect(res.rewritten.toLowerCase()).not.toContain('very');
    expect(res.rewritten.toLowerCase()).not.toContain('in order to');
    // Must not end with dangling punctuation or prepositions
    expect(res.rewritten).not.toMatch(/[,;:\-—(]$/);
    expect(res.rewritten).not.toMatch(/\b(?:to|for|with|and|the|a|of|in)$/i);
    // Must not truncate mid-word (every word in rewritten appears as a full word in the cleaned source or replacement)
    const lastWord = res.rewritten.split(/\s+/).at(-1)?.replace(/[.!?]+$/, '') ?? '';
    expect(lastWord.length).toBeGreaterThan(0);
    expect(text.toLowerCase()).toContain(lastWord.toLowerCase());
  });

  test('shorten trims multi-sentence copy cleanly at sentence boundary when possible', () => {
    const text = 'Cut intake time by 40%. Teams also get automated routing and full audit logs across every region.';
    const res = rewriteSlotDeterministic({
      slotName: 'subhead',
      text,
      mode: 'shorten',
      maxChars: 40,
    });

    expect(res.rewritten).toBe('Cut intake time by 40%.');
    expect(res.charCount).toBeLessThanOrEqual(40);
  });

  test('punchier removes weak hedging and converts passive lead-ins to crisp active voice', () => {
    const text =
      'Our platform helps you to actually really streamline patient intake in order to just save hours every day.';
    const res = rewriteSlotDeterministic({
      slotName: 'headline',
      text,
      mode: 'punchier',
      maxChars: 60,
    });

    expect(res.provider).toBe('deterministic');
    expect(res.rewritten.length).toBeLessThanOrEqual(60);
    expect(res.rewritten).toMatch(/^Streamline patient intake/);
    expect(res.rewritten.toLowerCase()).not.toContain('helps you');
    expect(res.rewritten.toLowerCase()).not.toContain('in order to');
    expect(res.rewritten.toLowerCase()).not.toContain('actually');
    expect(res.rewritten.toLowerCase()).not.toContain('really');
    expect(res.rewritten.toLowerCase()).not.toContain('just');
  });

  test('punchier tightens passive "There is" / "is powered by" lead-ins', () => {
    const res = rewriteSlotDeterministic({
      slotName: 'body',
      text: 'There is a very simple workflow that is powered by real-time sync.',
      mode: 'punchier',
    });

    expect(res.rewritten).toBe('Simple workflow that runs on real-time sync.');
  });

  test('fix-warning removes banned words cleanly', () => {
    const res = rewriteSlotDeterministic({
      slotName: 'body',
      text: 'Our revolutionary, HIPAA-certified workflow delivers faster charting.',
      mode: 'fix-warning',
      bannedWords: ['revolutionary', 'HIPAA-certified'],
      warningMessage: 'banned claim: HIPAA-certified',
    });

    expect(res.rewritten.toLowerCase()).not.toContain('revolutionary');
    expect(res.rewritten.toLowerCase()).not.toContain('hipaa-certified');
    expect(res.rewritten).toBe('Our workflow delivers faster charting.');
    expect(res.notes.some((n) => n.includes('Removed banned term'))).toBe(true);
  });

  test('fix-warning adds customer pilot attribution prefix for R-NUM-05 unattributed metric warnings', () => {
    const res = rewriteSlotDeterministic({
      slotName: 'stat_line',
      text: 'Clinicians reduced charting time by 42%.',
      mode: 'fix-warning',
      warningMessage: 'R-NUM-05: A stat names its owner in the same sentence',
    });

    expect(res.rewritten).toBe('In a customer pilot, clinicians reduced charting time by 42%.');
    expect(res.notes.some((n) => n.includes('R-NUM-05'))).toBe(true);

    // Calling again on already-attributed text does not double-prefix
    const second = rewriteSlotDeterministic({
      slotName: 'stat_line',
      text: res.rewritten,
      mode: 'fix-warning',
      warningMessage: 'R-NUM-05: A stat names its owner in the same sentence',
    });
    expect(second.rewritten).toBe(res.rewritten);
  });

  test('fix-warning replaces disallowed URLs with allowedUrls[0] and keeps allowed URLs intact', () => {
    const inlineRes = rewriteSlotDeterministic({
      slotName: 'cta_body',
      text: 'Book a demo at https://evil.example.com/signup today.',
      mode: 'fix-warning',
      allowedUrls: ['https://acme.example.com/demo'],
      warningMessage: 'R-URL-01: Every URL is on the allowed list',
    });

    expect(inlineRes.rewritten).toBe('Book a demo at https://acme.example.com/demo today.');

    const urlSlotRes = rewriteSlotDeterministic({
      slotName: 'cta_url',
      text: 'https://other.example.com/promo',
      mode: 'fix-warning',
      allowedUrls: ['https://acme.example.com/demo'],
      warningMessage: 'URL is not allowed',
    });
    expect(urlSlotRes.rewritten).toBe('https://acme.example.com/demo');

    const utmAllowedRes = rewriteSlotDeterministic({
      slotName: 'cta_url',
      text: 'https://www.acme.example.com/demo/?utm_source=linkedin',
      mode: 'fix-warning',
      allowedUrls: ['https://acme.example.com/demo'],
      warningMessage: 'URL check',
    });
    expect(utmAllowedRes.rewritten).toBe('https://www.acme.example.com/demo/?utm_source=linkedin');
  });

  test('custom mode scrubs banned words and enforces maxChars', () => {
    const res = rewriteSlotDeterministic({
      slotName: 'headline',
      text: 'Guaranteed zero-effort onboarding for every agency across the entire country today',
      mode: 'custom',
      bannedWords: ['guaranteed'],
      maxChars: 48,
      instruction: 'Keep it concise and grounded',
    });

    expect(res.rewritten.toLowerCase()).not.toContain('guaranteed');
    expect(res.charCount).toBeLessThanOrEqual(48);
    expect(res.rewritten).toBe(res.rewritten.trim());
  });
});

describe('rewriteSlot', () => {
  test('falls back immediately to deterministic when useLlm is false', async () => {
    let called = false;
    const execFn: SlotRewriteExecFn = async () => {
      called = true;
      return { exit: 0, stdout: '{"rewritten":"Should not run"}' };
    };

    const res = await rewriteSlot(
      {
        slotName: 'headline',
        text: 'Our platform helps you really save time.',
        mode: 'punchier',
        useLlm: false,
      },
      { execFn },
    );

    expect(called).toBe(false);
    expect(res.provider).toBe('deterministic');
    expect(res.rewritten).toBe('Save time.');
  });

  test('uses LLM output when valid and passes maxChars and bannedWords checks', async () => {
    const execFn: SlotRewriteExecFn = async () => ({
      exit: 0,
      stdout: '{"rewritten":"Cut charting time in half."}',
    });

    const res = await rewriteSlot(
      {
        slotName: 'headline',
        text: 'Our platform really helps you cut charting time in order to get home earlier.',
        mode: 'shorten',
        maxChars: 40,
        bannedWords: ['guaranteed'],
      },
      { execFn, timeoutMs: 1000 },
    );

    expect(res.provider).toBe('llm');
    expect(res.rewritten).toBe('Cut charting time in half.');
    expect(res.charCount).toBe(26);
  });

  test('falls back seamlessly to deterministic when LLM violates maxChars, bannedWords, HTML boundary, or times out', async () => {
    const overLimitExec: SlotRewriteExecFn = async () => ({
      exit: 0,
      stdout: '{"rewritten":"This rewritten sentence is way too long for the slot limit."}',
    });
    const r1 = await rewriteSlot(
      {
        slotName: 'headline',
        text: 'Our platform really helps you save time every week.',
        mode: 'shorten',
        maxChars: 30,
      },
      { execFn: overLimitExec },
    );
    expect(r1.provider).toBe('deterministic');
    expect(r1.charCount).toBeLessThanOrEqual(30);

    const bannedExec: SlotRewriteExecFn = async () => ({
      exit: 0,
      stdout: '{"rewritten":"Guaranteed faster charting."}',
    });
    const r2 = await rewriteSlot(
      {
        slotName: 'headline',
        text: 'Guaranteed faster charting for teams.',
        mode: 'fix-warning',
        bannedWords: ['guaranteed'],
      },
      { execFn: bannedExec },
    );
    expect(r2.provider).toBe('deterministic');
    expect(r2.rewritten.toLowerCase()).not.toContain('guaranteed');

    const htmlExec: SlotRewriteExecFn = async () => ({
      exit: 0,
      stdout: '{"rewritten":"<div>Faster charting</div>"}',
    });
    const r3 = await rewriteSlot(
      {
        slotName: 'headline',
        text: 'Really faster charting.',
        mode: 'punchier',
      },
      { execFn: htmlExec },
    );
    expect(r3.provider).toBe('deterministic');
    expect(r3.rewritten).not.toContain('<div>');

    const timeoutExec: SlotRewriteExecFn = async () =>
      new Promise((resolve) => {
        setTimeout(() => resolve({ exit: 0, stdout: '{"rewritten":"Too late"}' }), 200);
      });
    const r4 = await rewriteSlot(
      {
        slotName: 'headline',
        text: 'Really faster charting.',
        mode: 'punchier',
      },
      { execFn: timeoutExec, timeoutMs: 25 },
    );
    expect(r4.provider).toBe('deterministic');
    expect(r4.notes.some((n) => n.includes('timed out'))).toBe(true);
  });
});
