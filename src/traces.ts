// Observability traces (OTel-compatible spans) and brand provenance ontology.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readEvents, type Event } from './store';
import { isConfirmed, readMaterial, storyDir, type Material } from './source';
import { listStoryIds, storyAssets, type Asset } from './state';
import { readVersion } from './assemble';
import { defaultImages, loadKit } from './kit';
import type { ReviewFile } from './reviewer-types';

export type SpanKind = 'agent.run' | 'review.critic' | 'lifecycle.event';
export type SpanStatus = 'ok' | 'error' | 'warn';
export type SpanAttributes = Record<string, string | number | boolean | null>;
export type SpanDiff = Record<string, string>;

export type TraceSpan = {
  traceId: string;
  spanId: string;
  name: string;
  kind: SpanKind;
  startedAt: string;
  durationMs: number;
  status: SpanStatus;
  attributes: SpanAttributes;
  diff?: SpanDiff;
};

export type CampaignTraceMetrics = {
  totalDurationMs: number;
  avgDurationMs: number;
  blockerCount: number;
  approvedCount: number;
  runCount: number;
  reviewCount: number;
  eventCount: number;
};

export type CampaignTrace = {
  storyId: string;
  title: string;
  traceId: string;
  spans: TraceSpan[];
  totalDurationMs: number;
  blockerCount: number;
  approvedCount: number;
  runCount: number;
  metrics: CampaignTraceMetrics;
};

export type OntologyNodeType =
  | 'BrandKit'
  | 'Campaign'
  | 'SourceFact'
  | 'LinkedSet'
  | 'AssetVersion'
  | 'Export';

export type OntologyEdgeRelation =
  | 'governs'
  | 'extracts'
  | 'grounds'
  | 'groups'
  | 'contains'
  | 'produces'
  | 'exported_to';

export type OntologyNodeStatus =
  | 'ok'
  | 'approved'
  | 'blocked'
  | 'changes_requested'
  | 'pending'
  | 'exported';

export type OntologyNode = {
  id: string;
  type: OntologyNodeType;
  label: string;
  subtitle?: string;
  status?: OntologyNodeStatus;
  meta: Record<string, unknown>;
};

export type OntologyEdge = {
  from: string;
  to: string;
  relation: OntologyEdgeRelation;
};

export type BrandOntologySummary = {
  campaigns: number;
  facts: number;
  linkedSets: number;
  assets: number;
  approvedAssets: number;
  exports: number;
};

export type BrandOntology = {
  kitSlug: string;
  brandName: string;
  generatedAt: string;
  nodes: OntologyNode[];
  edges: OntologyEdge[];
  summary: BrandOntologySummary;
};

type RawTraceEntry = {
  at?: unknown;
  verb?: unknown;
  exit?: unknown;
  findings?: unknown;
  ms?: unknown;
  next?: unknown;
  diff?: unknown;
};

type StoryBrief = {
  audience?: string;
  goal?: string;
  kit?: string;
};

function shortHex(input: string, length: number): string {
  return createHash('sha256').update(input).digest('hex').slice(0, length);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStoryTitle(root: string, storyId: string): string {
  const path = join(storyDir(root, storyId), 'story.txt');
  if (!existsSync(path)) return storyId;
  const raw = readFileSync(path, 'utf8');
  const firstLine = raw
    .split('\n')
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .find(Boolean);
  return firstLine ? firstLine.slice(0, 96) : storyId;
}

function readStoryBrief(root: string, storyId: string): StoryBrief | null {
  const path = join(storyDir(root, storyId), 'brief.json');
  if (!existsSync(path)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!isRecord(parsed)) return null;
    const brief: StoryBrief = {};
    if (typeof parsed.audience === 'string') brief.audience = parsed.audience;
    if (typeof parsed.goal === 'string') brief.goal = parsed.goal;
    if (typeof parsed.kit === 'string') brief.kit = parsed.kit;
    return brief;
  } catch {
    return null;
  }
}

function listAgentDirs(storyPath: string): string[] {
  const agentsPath = join(storyPath, 'agents');
  if (!existsSync(agentsPath)) return [];
  return readdirSync(agentsPath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[a-z0-9-]+$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function parseTraceLines(tracePath: string): RawTraceEntry[] {
  if (!existsSync(tracePath)) return [];
  const entries: RawTraceEntry[] = [];
  for (const line of readFileSync(tracePath, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (isRecord(parsed)) entries.push(parsed as RawTraceEntry);
    } catch {
      // Ignore torn JSONL lines.
    }
  }
  return entries;
}

function parseReviewFiles(agentPath: string): Array<{ file: string; review: ReviewFile }> {
  if (!existsSync(agentPath)) return [];
  const results: Array<{ file: string; review: ReviewFile }> = [];
  for (const name of readdirSync(agentPath).sort()) {
    if (!/^review\.[0-9a-f]+\.json$/.test(name)) continue;
    try {
      const parsed: unknown = JSON.parse(readFileSync(join(agentPath, name), 'utf8'));
      if (
        isRecord(parsed) &&
        typeof parsed.copyHash === 'string' &&
        typeof parsed.writer === 'string' &&
        typeof parsed.reviewer === 'string' &&
        typeof parsed.at === 'string' &&
        (parsed.status === 'ok' || parsed.status === 'unavailable') &&
        Array.isArray(parsed.findings)
      ) {
        results.push({ file: name, review: parsed as ReviewFile });
      }
    } catch {
      // Ignore malformed review cache files.
    }
  }
  return results;
}

function extractDiff(raw: unknown): SpanDiff | undefined {
  if (!isRecord(raw)) return undefined;
  const diff: SpanDiff = {};
  let hasContent = false;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim().length > 0) {
      diff[key] = value;
      hasContent = true;
    }
  }
  return hasContent ? diff : undefined;
}

function countTraceBlockers(findings: unknown, exitCode: number): { total: number; blockers: number } {
  if (!Array.isArray(findings)) {
    return { total: exitCode === 1 ? 1 : 0, blockers: exitCode === 1 ? 1 : 0 };
  }
  let blockers = 0;
  for (const item of findings) {
    if (!isRecord(item)) continue;
    if (item.sev === 'BLOCK' || item.sev === undefined) {
      blockers++;
    }
  }
  if (exitCode === 1 && blockers === 0) {
    blockers = 1;
  }
  return { total: findings.length, blockers };
}

function flattenEventAttributes(event: Event): SpanAttributes {
  const attrs: SpanAttributes = {
    eventId: event.id,
    person: event.person,
  };
  if (event.agent) attrs.agent = event.agent;
  if (isRecord(event.data)) {
    for (const [key, value] of Object.entries(event.data)) {
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null
      ) {
        attrs[key] = value;
      } else if (Array.isArray(value)) {
        attrs[`${key}Count`] = value.length;
      }
    }
  }
  return attrs;
}

function countApprovedFromEvents(events: Event[]): number {
  const approved = new Set<string>();
  const changesRequested = new Set<string>();
  for (const event of events) {
    if (!isRecord(event.data)) continue;
    const jobId = typeof event.data.jobId === 'string' ? event.data.jobId : null;
    const hash = typeof event.data.hash === 'string' ? event.data.hash : null;
    if (!jobId || !hash) continue;
    const key = `${jobId}:${hash}`;
    if (event.type === 'asset.approved') approved.add(key);
    if (event.type === 'changes.requested') changesRequested.add(key);
  }
  let count = 0;
  for (const key of approved) {
    if (!changesRequested.has(key)) count++;
  }
  return count;
}

function collectSingleStoryTrace(root: string, storyId: string): CampaignTrace {
  const dir = storyDir(root, storyId);
  const traceId = shortHex(`trace:${storyId}`, 32);
  const spans: TraceSpan[] = [];

  const events = readEvents(dir);
  for (const event of events) {
    const status: SpanStatus = event.type === 'changes.requested' ? 'warn' : 'ok';
    spans.push({
      traceId,
      spanId: shortHex(`event:${storyId}:${event.id}`, 16),
      name: event.type,
      kind: 'lifecycle.event',
      startedAt: event.at,
      durationMs: 0,
      status,
      attributes: flattenEventAttributes(event),
    });
  }

  let runCount = 0;
  let reviewCount = 0;
  let blockerCount = 0;
  let totalDurationMs = 0;

  for (const agent of listAgentDirs(dir)) {
    const agentPath = join(dir, 'agents', agent);
    const traceEntries = parseTraceLines(join(agentPath, 'trace.jsonl'));
    traceEntries.forEach((entry, index) => {
      const startedAt = typeof entry.at === 'string' ? entry.at : new Date(0).toISOString();
      const verb = typeof entry.verb === 'string' ? entry.verb : 'run';
      const exitCode = typeof entry.exit === 'number' ? entry.exit : 0;
      const durationMs = typeof entry.ms === 'number' && Number.isFinite(entry.ms) ? Math.max(0, Math.round(entry.ms)) : 0;
      const { total: findingsCount, blockers } = countTraceBlockers(entry.findings, exitCode);
      const status: SpanStatus = exitCode === 1 || blockers > 0 ? 'error' : findingsCount > 0 ? 'warn' : 'ok';
      const diff = extractDiff(entry.diff);
      const attributes: SpanAttributes = {
        agent,
        verb,
        exit: exitCode,
        findingsCount,
        blockers,
        next: typeof entry.next === 'string' ? entry.next : null,
      };

      runCount++;
      blockerCount += blockers;
      totalDurationMs += durationMs;

      spans.push({
        traceId,
        spanId: shortHex(`run:${storyId}:${agent}:${index}:${startedAt}`, 16),
        name: `${agent}.${verb}`,
        kind: 'agent.run',
        startedAt,
        durationMs,
        status,
        attributes,
        ...(diff ? { diff } : {}),
      });
    });

    const reviews = parseReviewFiles(agentPath);
    for (const { file, review } of reviews) {
      reviewCount++;
      const status: SpanStatus =
        review.status === 'unavailable' ? 'error' : review.findings.length > 0 ? 'warn' : 'ok';
      const attributes: SpanAttributes = {
        agent,
        writer: review.writer,
        reviewer: review.reviewer,
        sameProvider: review.sameProvider,
        copyHash: review.copyHash,
        status: review.status,
        findingsCount: review.findings.length,
        reason: review.reason ?? null,
      };
      spans.push({
        traceId,
        spanId: shortHex(`review:${storyId}:${agent}:${file}:${review.at}`, 16),
        name: `review.${review.reviewer}`,
        kind: 'review.critic',
        startedAt: review.at,
        durationMs: 0,
        status,
        attributes,
      });
    }
  }

  spans.sort((a, b) => {
    const ta = Date.parse(a.startedAt);
    const tb = Date.parse(b.startedAt);
    const na = Number.isNaN(ta) ? 0 : ta;
    const nb = Number.isNaN(tb) ? 0 : tb;
    return na - nb || a.spanId.localeCompare(b.spanId);
  });

  const approvedCount = countApprovedFromEvents(events);
  const avgDurationMs = runCount > 0 ? Math.round(totalDurationMs / runCount) : 0;

  return {
    storyId,
    title: readStoryTitle(root, storyId),
    traceId,
    spans,
    totalDurationMs,
    blockerCount,
    approvedCount,
    runCount,
    metrics: {
      totalDurationMs,
      avgDurationMs,
      blockerCount,
      approvedCount,
      runCount,
      reviewCount,
      eventCount: events.length,
    },
  };
}

export function collectCampaignTraces(root: string, storyId?: string): CampaignTrace[] {
  if (storyId !== undefined) {
    const dir = storyDir(root, storyId);
    if (!existsSync(dir)) return [];
    return [collectSingleStoryTrace(root, storyId)];
  }
  return listStoryIds(root)
    .sort()
    .map((id) => collectSingleStoryTrace(root, id));
}

function assetStatus(asset: Asset): OntologyNodeStatus {
  if (asset.approved) return 'approved';
  if (asset.changesRequested) return 'changes_requested';
  if (!asset.hash || asset.findings.some((f) => f.sev === 'BLOCK')) return 'blocked';
  return 'pending';
}

function groundedFactsForAsset(root: string, asset: Asset, factIds: Set<string>): string[] {
  if (!asset.hash) return [];
  try {
    const { spec } = readVersion(root, asset.jobId, asset.hash);
    const matched = new Set<string>();
    for (const value of Object.values(spec.slots)) {
      if (typeof value === 'string' && factIds.has(value)) {
        matched.add(value);
      }
    }
    return [...matched].sort();
  } catch {
    return [];
  }
}

function readMaterialSafe(root: string, storyId: string): Material | null {
  try {
    return readMaterial(root, storyId);
  } catch {
    return null;
  }
}

type ExportedAssetRef = { jobId: string; hash: string };

function parseExportedAssets(data: object): ExportedAssetRef[] {
  if (!isRecord(data) || !Array.isArray(data.assets)) return [];
  const refs: ExportedAssetRef[] = [];
  for (const item of data.assets) {
    if (isRecord(item) && typeof item.jobId === 'string' && typeof item.hash === 'string') {
      refs.push({ jobId: item.jobId, hash: item.hash });
    }
  }
  return refs;
}

export function buildBrandOntology(root: string, kitDir: string): BrandOntology {
  const kit = loadKit(kitDir);
  const media = defaultImages(kit);
  const mediaKeys = Object.keys(media);
  const nodes: OntologyNode[] = [];
  const edges: OntologyEdge[] = [];

  const kitNodeId = `kit:${kit.config.name}`;
  nodes.push({
    id: kitNodeId,
    type: 'BrandKit',
    label: kit.config.brandName,
    subtitle: kit.config.name,
    status: 'ok',
    meta: {
      slug: kit.config.name,
      brandName: kit.config.brandName,
      theme: kit.config.theme,
      homeUrl: kit.config.homeUrl,
      tokens: kit.tokens,
      rules: {
        bannedPatterns: kit.rules.patterns.map((p) => p.label),
        bannedCount: kit.rules.patterns.length,
        allowedUrls: kit.claims.allowedUrls,
        productNames: kit.claims.productNames ?? [],
      },
      mediaCount: mediaKeys.length,
      mediaKeys,
      playbookCount: kit.playbooks.length,
      brandSourceCount: kit.brandSources.length,
    },
  });

  let campaignCount = 0;
  let factCount = 0;
  let linkedSetCount = 0;
  let assetCount = 0;
  let approvedAssetCount = 0;
  let exportCount = 0;

  for (const storyId of listStoryIds(root).sort()) {
    const brief = readStoryBrief(root, storyId);
    if (brief?.kit && brief.kit.trim().toLowerCase() !== kit.config.name.toLowerCase()) {
      continue;
    }

    campaignCount++;
    const campaignNodeId = `campaign:${storyId}`;
    const material = readMaterialSafe(root, storyId);
    const confirmed = isConfirmed(root, storyId);
    const numbers = material?.numbers ?? [];
    const quotes = material?.quotes ?? [];
    const factIdSet = new Set<string>([
      ...numbers.map((n) => n.id),
      ...quotes.map((q) => q.id),
    ]);

    nodes.push({
      id: campaignNodeId,
      type: 'Campaign',
      label: readStoryTitle(root, storyId),
      subtitle: storyId,
      status: confirmed ? 'ok' : 'pending',
      meta: {
        storyId,
        confirmed,
        brief,
        numberCount: numbers.length,
        quoteCount: quotes.length,
        factIds: [...factIdSet],
      },
    });
    edges.push({ from: kitNodeId, to: campaignNodeId, relation: 'governs' });

    for (const num of numbers) {
      factCount++;
      const factNodeId = `fact:${storyId}:${num.id}`;
      nodes.push({
        id: factNodeId,
        type: 'SourceFact',
        label: num.id,
        subtitle: num.text,
        status: 'ok',
        meta: {
          storyId,
          factId: num.id,
          kind: 'number',
          text: num.text,
          context: num.context,
        },
      });
      edges.push({ from: campaignNodeId, to: factNodeId, relation: 'extracts' });
    }

    for (const quote of quotes) {
      factCount++;
      const factNodeId = `fact:${storyId}:${quote.id}`;
      nodes.push({
        id: factNodeId,
        type: 'SourceFact',
        label: quote.id,
        subtitle: quote.text.slice(0, 72),
        status: 'ok',
        meta: {
          storyId,
          factId: quote.id,
          kind: 'quote',
          text: quote.text,
          speaker: quote.speaker ?? null,
          role: quote.role ?? null,
        },
      });
      edges.push({ from: campaignNodeId, to: factNodeId, relation: 'extracts' });
    }

    const assets = storyAssets(root, storyId);
    const setGroups = new Map<string, Asset[]>();
    for (const asset of assets) {
      if (asset.set) {
        const list = setGroups.get(asset.set) ?? [];
        list.push(asset);
        setGroups.set(asset.set, list);
      }
    }

    for (const [setName, members] of [...setGroups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      linkedSetCount++;
      const setNodeId = `set:${storyId}:${setName}`;
      nodes.push({
        id: setNodeId,
        type: 'LinkedSet',
        label: `set:${setName}`,
        subtitle: `${members.length} variant${members.length === 1 ? '' : 's'}`,
        status: members.every((m) => m.approved) ? 'approved' : 'pending',
        meta: {
          storyId,
          setName,
          assetCount: members.length,
          jobIds: members.map((m) => m.jobId),
        },
      });
      edges.push({ from: campaignNodeId, to: setNodeId, relation: 'groups' });
    }

    const assetNodeIdByKey = new Map<string, string>();
    for (const asset of assets) {
      assetCount++;
      if (asset.approved) approvedAssetCount++;
      const status = assetStatus(asset);
      const versionTag = asset.hash ?? 'blocked';
      const assetNodeId = `asset:${asset.jobId}:${versionTag}`;
      const groundedFacts = groundedFactsForAsset(root, asset, factIdSet);
      const blockerCount = asset.findings.filter((f) => f.sev === 'BLOCK').length;

      nodes.push({
        id: assetNodeId,
        type: 'AssetVersion',
        label: asset.jobId,
        subtitle: `${asset.family} · ${asset.channel}${asset.hash ? ` · ${asset.hash.slice(0, 8)}` : ''}`,
        status,
        meta: {
          storyId,
          jobId: asset.jobId,
          agent: asset.agent,
          family: asset.family,
          channel: asset.channel,
          layout: asset.layout,
          hash: asset.hash,
          status,
          set: asset.set ?? null,
          findingsCount: asset.findings.length,
          blockerCount,
          groundedFactIds: groundedFacts,
        },
      });

      if (asset.hash) {
        assetNodeIdByKey.set(`${asset.jobId}:${asset.hash}`, assetNodeId);
      }

      if (asset.set) {
        edges.push({ from: `set:${storyId}:${asset.set}`, to: assetNodeId, relation: 'contains' });
      } else {
        edges.push({ from: campaignNodeId, to: assetNodeId, relation: 'produces' });
      }

      for (const factId of groundedFacts) {
        edges.push({ from: `fact:${storyId}:${factId}`, to: assetNodeId, relation: 'grounds' });
      }
    }

    const events = readEvents(storyDir(root, storyId));
    for (const event of events) {
      if (event.type !== 'story.exported') continue;
      exportCount++;
      const exportedAssets = parseExportedAssets(event.data);
      const exportNodeId = `export:${storyId}:${event.id}`;
      nodes.push({
        id: exportNodeId,
        type: 'Export',
        label: `Export ${event.at.slice(0, 10)}`,
        subtitle: `${exportedAssets.length} asset${exportedAssets.length === 1 ? '' : 's'}`,
        status: 'exported',
        meta: {
          storyId,
          eventId: event.id,
          exportedAt: event.at,
          person: event.person,
          assetCount: exportedAssets.length,
          assets: exportedAssets,
        },
      });

      let linkedAny = false;
      for (const ref of exportedAssets) {
        const assetNodeId = assetNodeIdByKey.get(`${ref.jobId}:${ref.hash}`);
        if (assetNodeId) {
          edges.push({ from: assetNodeId, to: exportNodeId, relation: 'exported_to' });
          linkedAny = true;
        }
      }
      if (!linkedAny) {
        edges.push({ from: campaignNodeId, to: exportNodeId, relation: 'exported_to' });
      }
    }
  }

  return {
    kitSlug: kit.config.name,
    brandName: kit.config.brandName,
    generatedAt: new Date().toISOString(),
    nodes,
    edges,
    summary: {
      campaigns: campaignCount,
      facts: factCount,
      linkedSets: linkedSetCount,
      assets: assetCount,
      approvedAssets: approvedAssetCount,
      exports: exportCount,
    },
  };
}
