import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectCampaignTraces, buildBrandOntology } from '../src/traces';
import { SAMPLE_KIT_DIR } from '../src/kit';
import { appendEvent } from '../src/store';
import { storyDir } from '../src/source';
import { assemble } from '../src/assemble';
import { agentDir } from '../src/run';
import { newStory, tempRoot } from './helpers';
import type { AssetSpec } from '../src/copy';

const roots: string[] = [];

function makeRoot(): string {
  const r = tempRoot();
  roots.push(r);
  return r;
}

afterEach(() => {
  while (roots.length) {
    const r = roots.pop();
    if (r) rmSync(r, { recursive: true, force: true });
  }
});

describe('collectCampaignTraces', () => {
  test('collects events, agent trace spans with diffs, and critic reviews in chronological order', () => {
    const root = makeRoot();
    const { storyId } = newStory(root, 'agency-a', true);
    const sDir = storyDir(root, storyId);
    const claudeDir = agentDir(root, storyId, 'claude');
    mkdirSync(claudeDir, { recursive: true });

    // Write two trace.jsonl entries (one blocked with diff, one clean)
    const t1 = '2026-12-07T10:00:01.000Z';
    const t2 = '2026-12-07T10:00:03.000Z';
    const t3 = '2026-12-07T10:00:05.000Z';
    const traceLines = [
      JSON.stringify({
        at: t1,
        verb: 'run',
        exit: 1,
        findings: [{ sev: 'BLOCK', jobId: 'job-01', slot: 'headline', line: 12, message: 'banned word' }],
        ms: 140,
        next: 'next: edit copy.md, then run magnetize run again',
        diff: { 'copy.md': '-headline: Revolutionary care\n+headline: Calmer handoffs' },
      }),
      JSON.stringify({
        at: t3,
        verb: 'run',
        exit: 0,
        findings: [],
        ms: 60,
        next: 'ready: 1 asset(s) are in the review page.',
        diff: { 'copy.md': '' },
      }),
    ].join('\n') + '\n';
    writeFileSync(join(claudeDir, 'trace.jsonl'), traceLines);

    // Write a critic review file between t1 and t3
    writeFileSync(
      join(claudeDir, 'review.abcdef1234567890.json'),
      JSON.stringify({
        copyHash: 'abcdef1234567890',
        writer: 'claude',
        reviewer: 'codex',
        sameProvider: false,
        at: t2,
        status: 'ok',
        findings: [{ jobId: 'job-01', slot: 'headline', kind: 'hook', message: 'Tighten opening verb' }],
      }),
    );

    // Append approval and revoked-approval events
    appendEvent(sDir, {
      type: 'asset.approved',
      person: 'reviewer',
      agent: 'claude',
      data: { jobId: 'job-01', hash: '1111111111111111' },
    });
    appendEvent(sDir, {
      type: 'asset.approved',
      person: 'reviewer',
      agent: 'claude',
      data: { jobId: 'job-02', hash: '2222222222222222' },
    });
    appendEvent(sDir, {
      type: 'changes.requested',
      person: 'reviewer',
      agent: 'claude',
      data: { jobId: 'job-02', hash: '2222222222222222' },
    });

    const all = collectCampaignTraces(root);
    expect(all).toHaveLength(1);

    const trace = all[0];
    expect(trace.storyId).toBe(storyId);
    expect(trace.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(trace.runCount).toBe(2);
    expect(trace.totalDurationMs).toBe(200);
    expect(trace.metrics.avgDurationMs).toBe(100);
    expect(trace.blockerCount).toBe(1);
    expect(trace.approvedCount).toBe(1);

    // Verify chronological sorting
    const timestamps = trace.spans.map((s) => Date.parse(s.startedAt));
    for (let i = 1; i < timestamps.length; i++) {
      expect(timestamps[i]).toBeGreaterThanOrEqual(timestamps[i - 1]);
    }

    // Verify OTel-like span fields & diff attachment
    const blockedSpan = trace.spans.find((s) => s.kind === 'agent.run' && s.status === 'error');
    expect(blockedSpan).toBeDefined();
    expect(blockedSpan?.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(blockedSpan?.durationMs).toBe(140);
    expect(blockedSpan?.diff?.['copy.md']).toContain('+headline: Calmer handoffs');

    const reviewSpan = trace.spans.find((s) => s.kind === 'review.critic');
    expect(reviewSpan).toBeDefined();
    expect(reviewSpan?.name).toBe('review.codex');
    expect(reviewSpan?.status).toBe('warn');
    expect(reviewSpan?.attributes.findingsCount).toBe(1);

    // Single-story filter works and missing story returns []
    expect(collectCampaignTraces(root, storyId)).toHaveLength(1);
    expect(collectCampaignTraces(root, 'missing-story-000000')).toEqual([]);
  });
});

describe('buildBrandOntology', () => {
  test('links BrandKit -> Campaign -> SourceFacts -> LinkedSet -> AssetVersion -> Export', () => {
    const root = makeRoot();
    const { storyId, material } = newStory(root, 'agency-a', true);
    const sDir = storyDir(root, storyId);

    writeFileSync(
      join(sDir, 'brief.json'),
      JSON.stringify({ audience: 'Clinical ops leads', goal: 'Demo signups', kit: 'sample' }),
    );

    const firstNumber = material.numbers[0];
    const firstQuote = material.quotes[0];
    expect(firstNumber).toBeDefined();
    expect(firstQuote).toBeDefined();

    const spec: AssetSpec = {
      jobId: 'launch-stat-li',
      storyId,
      agent: 'claude',
      family: 'post-card',
      channel: 'linkedin',
      layout: 'stat',
      size: { width: 1080, height: 1350 },
      set: 'launch',
      line: 1,
      lines: {},
      slots: {
        headline: 'A calmer handoff for the team',
        owner: 'From the story',
        stat: firstNumber.id,
        altText: 'Card summarizing a home health team story.',
        link: 'https://www.example.com',
      },
    };

    const assembled = assemble(root, [spec], SAMPLE_KIT_DIR);
    expect(assembled).toHaveLength(1);
    const hash = assembled[0].hash;
    expect(hash).toBeTruthy();

    appendEvent(sDir, {
      type: 'asset.approved',
      person: 'reviewer',
      agent: 'claude',
      data: { jobId: spec.jobId, hash },
    });
    appendEvent(sDir, {
      type: 'story.exported',
      person: 'local',
      data: { assets: [{ jobId: spec.jobId, hash }] },
    });

    const ontology = buildBrandOntology(root, SAMPLE_KIT_DIR);
    expect(ontology.kitSlug).toBe('sample');
    expect(ontology.summary.campaigns).toBe(1);
    expect(ontology.summary.facts).toBe(material.numbers.length + material.quotes.length);
    expect(ontology.summary.linkedSets).toBe(1);
    expect(ontology.summary.assets).toBe(1);
    expect(ontology.summary.approvedAssets).toBe(1);
    expect(ontology.summary.exports).toBe(1);

    const kitNode = ontology.nodes.find((n) => n.type === 'BrandKit');
    expect(kitNode).toBeDefined();
    expect(typeof kitNode?.meta.mediaCount).toBe('number');
    expect(kitNode?.meta.tokens).toBeDefined();
    expect(kitNode?.meta.rules).toBeDefined();

    const campaignNode = ontology.nodes.find((n) => n.type === 'Campaign');
    expect(campaignNode?.id).toBe(`campaign:${storyId}`);

    const setNode = ontology.nodes.find((n) => n.type === 'LinkedSet');
    expect(setNode?.label).toBe('set:launch');

    const assetNode = ontology.nodes.find((n) => n.type === 'AssetVersion');
    expect(assetNode?.meta.jobId).toBe('launch-stat-li');
    expect(assetNode?.meta.hash).toBe(hash);
    expect(assetNode?.status).toBe('approved');

    const exportNode = ontology.nodes.find((n) => n.type === 'Export');
    expect(exportNode).toBeDefined();

    // Verify key provenance edges
    expect(ontology.edges).toContainEqual({
      from: 'kit:sample',
      to: `campaign:${storyId}`,
      relation: 'governs',
    });
    expect(ontology.edges).toContainEqual({
      from: `campaign:${storyId}`,
      to: `fact:${storyId}:${firstNumber.id}`,
      relation: 'extracts',
    });
    expect(ontology.edges).toContainEqual({
      from: `campaign:${storyId}`,
      to: `set:${storyId}:launch`,
      relation: 'groups',
    });
    expect(ontology.edges).toContainEqual({
      from: `set:${storyId}:launch`,
      to: `asset:launch-stat-li:${hash}`,
      relation: 'contains',
    });
    expect(ontology.edges).toContainEqual({
      from: `fact:${storyId}:${firstNumber.id}`,
      to: `asset:launch-stat-li:${hash}`,
      relation: 'grounds',
    });
    expect(ontology.edges).toContainEqual({
      from: `asset:launch-stat-li:${hash}`,
      to: exportNode!.id,
      relation: 'exported_to',
    });
  });
});

describe('web/traces.html', () => {
  test('includes Magnetize Basecoat header, tabs, and trace/ontology API calls', () => {
    const html = readFileSync(join(import.meta.dir, '..', 'web', 'traces.html'), 'utf8');
    expect(html).toContain('basecoat-css@0.3.2');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('Run Traces');
    expect(html).toContain('Brand Ontology');
    expect(html).toContain('/api/traces');
    expect(html).toContain('/api/ontology');
  });
});
