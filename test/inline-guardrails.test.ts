import { describe, expect, test } from 'bun:test';
import {
  computeLinkedSetInfo,
  evaluateSlotGuardrails,
  unlinkVariantSlot,
} from '../src/inline-guardrails';

describe('evaluateSlotGuardrails', () => {
  test('returns ok status when under budget with no banned words or blocked URLs', () => {
    const res = evaluateSlotGuardrails({
      slotName: 'headline',
      value: 'Cut charting time in half',
      maxChars: 60,
      bannedWords: ['guaranteed', 'cure'],
      allowedUrls: ['https://example.com/demo'],
    });
    expect(res).toEqual({
      charCount: 25,
      maxChars: 60,
      remaining: 35,
      isOverBudget: false,
      bannedHits: [],
      urlBlocked: false,
      status: 'ok',
    });
  });

  test('returns warn status when approaching character limit', () => {
    const res = evaluateSlotGuardrails({
      slotName: 'headline',
      value: 'a'.repeat(45),
      maxChars: 50,
    });
    expect(res.charCount).toBe(45);
    expect(res.remaining).toBe(5);
    expect(res.isOverBudget).toBe(false);
    expect(res.status).toBe('warn');
  });

  test('returns error status when over character budget', () => {
    const res = evaluateSlotGuardrails({
      slotName: 'headline',
      value: 'a'.repeat(55),
      maxChars: 50,
    });
    expect(res.charCount).toBe(55);
    expect(res.remaining).toBe(-5);
    expect(res.isOverBudget).toBe(true);
    expect(res.status).toBe('error');
  });

  test('strips provenance tags before counting characters', () => {
    const res = evaluateSlotGuardrails({
      slotName: 'subcopy',
      value: 'Saved 52 minutes per nurse [[src:n1]]',
      maxChars: 40,
    });
    expect(res.charCount).toBe('Saved 52 minutes per nurse'.length);
    expect(res.isOverBudget).toBe(false);
    expect(res.status).toBe('ok');
  });

  test('detects banned words case-insensitively with word boundaries and deduplication', () => {
    const res = evaluateSlotGuardrails({
      slotName: 'body',
      value: 'Our GUARANTEED cure-all is effortless.',
      maxChars: 120,
      bannedWords: ['guaranteed', 'Guaranteed', 'cure', 'effort'],
    });
    expect(res.bannedHits).toEqual(['guaranteed', 'cure']);
    expect(res.status).toBe('error');
  });

  test('validates URLs against allowedUrls including optional utm_* query params', () => {
    const allowed = evaluateSlotGuardrails({
      slotName: 'ctaUrl',
      value: 'https://www.example.com/demo/?utm_source=linkedin&utm_campaign=q4',
      allowedUrls: ['https://example.com/demo'],
    });
    expect(allowed.urlBlocked).toBe(false);
    expect(allowed.status).toBe('ok');

    const badParam = evaluateSlotGuardrails({
      slotName: 'ctaUrl',
      value: 'https://example.com/demo?ref=evil',
      allowedUrls: ['https://example.com/demo'],
    });
    expect(badParam.urlBlocked).toBe(true);
    expect(badParam.status).toBe('error');

    const wrongHost = evaluateSlotGuardrails({
      slotName: 'body',
      value: 'Visit https://other.org/promo today.',
      allowedUrls: ['https://example.com/demo'],
    });
    expect(wrongHost.urlBlocked).toBe(true);
    expect(wrongHost.status).toBe('error');
  });
});

describe('computeLinkedSetInfo', () => {
  const assets = [
    { jobId: 'job-01', setName: 'launch', channel: 'linkedin', family: 'post-card', title: 'LinkedIn Post' },
    { jobId: 'job-02', setName: 'launch', channel: 'web', family: 'og-card' },
    { jobId: 'job-03', setName: 'launch', channel: 'instagram', family: 'carousel' },
    { jobId: 'job-04', setName: null, channel: 'email', family: 'text' },
  ];

  test('computes linked set membership, sibling count, and labels', () => {
    const info = computeLinkedSetInfo(assets, 'job-01');
    expect(info).toEqual({
      setName: 'launch',
      linkedJobIds: ['job-01', 'job-02', 'job-03'],
      siblingCount: 2,
      labels: ['LinkedIn Post', 'web · og-card', 'instagram · carousel'],
    });
  });

  test('returns empty linked info for unlinked or unknown jobs', () => {
    expect(computeLinkedSetInfo(assets, 'job-04')).toEqual({
      setName: null,
      linkedJobIds: [],
      siblingCount: 0,
      labels: [],
    });
    expect(computeLinkedSetInfo(assets, 'missing-job')).toEqual({
      setName: null,
      linkedJobIds: [],
      siblingCount: 0,
      labels: [],
    });
  });
});

describe('unlinkVariantSlot', () => {
  const SAMPLE_COPY = `## set launch
headline: Original shared headline
cta: Learn more

## job-01 · og-card · linkedin
headline:
subcopy: Original OG subcopy

## job-02 · post-card · linkedin
headline:
body: Original post body
`;

  test('writes override directly into target variant without mutating shared set or siblings', () => {
    const out = unlinkVariantSlot(SAMPLE_COPY, {
      jobId: 'job-01',
      setName: 'launch',
      slotName: 'headline',
      value: 'Custom OG-only headline',
    });

    expect(out).toContain('## set launch\nheadline: Original shared headline\ncta: Learn more');
    expect(out).toContain('## job-01 · og-card · linkedin\nheadline: Custom OG-only headline\nsubcopy: Original OG subcopy');
    expect(out).toContain('## job-02 · post-card · linkedin\nheadline:\nbody: Original post body');
  });

  test('appends new slot override when variant does not yet declare that slot', () => {
    const out = unlinkVariantSlot(SAMPLE_COPY, {
      jobId: 'job-02',
      setName: 'launch',
      slotName: 'cta',
      value: 'Book a 15-min demo',
    });

    expect(out).toContain('## set launch\nheadline: Original shared headline\ncta: Learn more');
    expect(out).toContain('## job-02 · post-card · linkedin\nheadline:\nbody: Original post body\ncta: Book a 15-min demo');
  });
});
