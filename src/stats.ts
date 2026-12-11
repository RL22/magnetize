// Stories to assets: minutes, approvals, agent calls and BLOCK rounds, split by agent.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readEvents } from './store';
import { storyDir } from './source';
import { listStoryIds } from './state';
import { AGENTS } from './run';

export type AgentStats = { approved: number; agentCalls: number; blockRounds: number };
export type StoryStats = {
  storyId: string; minutes: number | null; approved: number; blockRounds: number; agentCalls: number;
  byAgent: Record<(typeof AGENTS)[number], AgentStats>;
};
export type Stats = { stories: StoryStats[]; totals: Omit<StoryStats, 'storyId' | 'minutes'> & { minutes: number } };

const empty = (): AgentStats => ({ approved: 0, agentCalls: 0, blockRounds: 0 });

function traceLines(dir: string): any[] {
  const path = join(dir, 'trace.jsonl');
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).flatMap((l) => {
    try { return [JSON.parse(l)]; } catch { return []; }
  });
}

export function stats(root: string): Stats {
  const stories = listStoryIds(root).map((storyId): StoryStats => {
    const dir = storyDir(root, storyId);
    const events = readEvents(dir) as any[];
    const byAgent = { claude: empty(), codex: empty() };
    for (const agent of AGENTS) {
      const lines = traceLines(join(dir, 'agents', agent));
      byAgent[agent].agentCalls = lines.length;
      byAgent[agent].blockRounds = lines.filter((l) => l.exit === 1).length;
    }
    const approvals = new Map<string, any>();
    for (const e of events) if (e.type === 'asset.approved') approvals.set(`${e.data?.jobId}:${e.data?.hash}`, e);
    for (const e of approvals.values()) if (e.agent in byAgent) byAgent[e.agent as keyof typeof byAgent].approved++;
    const added = events.find((e) => e.type === 'story.added');
    const last = [...approvals.values()].map((e) => Date.parse(e.at)).sort((a, b) => a - b).at(-1);
    const minutes = added && last ? Math.max(0, Math.round(((last - Date.parse(added.at)) / 60000) * 10) / 10) : null;
    const sum = (k: keyof AgentStats) => byAgent.claude[k] + byAgent.codex[k];
    return { storyId, minutes, approved: approvals.size, blockRounds: sum('blockRounds'), agentCalls: sum('agentCalls'), byAgent };
  });
  const sum = (f: (s: StoryStats) => number) => stories.reduce((n, s) => n + f(s), 0);
  const totals = {
    minutes: sum((s) => s.minutes ?? 0), approved: sum((s) => s.approved), blockRounds: sum((s) => s.blockRounds), agentCalls: sum((s) => s.agentCalls),
    byAgent: {
      claude: { approved: sum((s) => s.byAgent.claude.approved), agentCalls: sum((s) => s.byAgent.claude.agentCalls), blockRounds: sum((s) => s.byAgent.claude.blockRounds) },
      codex: { approved: sum((s) => s.byAgent.codex.approved), agentCalls: sum((s) => s.byAgent.codex.agentCalls), blockRounds: sum((s) => s.byAgent.codex.blockRounds) },
    },
  };
  return { stories, totals };
}

export function formatStats(s: Stats): string {
  const agents = (a: StoryStats['byAgent']) => AGENTS.map((n) => `${n} ${a[n].approved} approved/${a[n].agentCalls} calls/${a[n].blockRounds} BLOCK`).join(' · ');
  const lines = ['Unofficial concept · magnetize stats', ''];
  if (!s.stories.length) lines.push('no stories yet');
  for (const r of s.stories) {
    lines.push(`${r.storyId}: ${r.minutes === null ? 'not approved yet' : `${r.minutes} min`} · ${r.approved} approved · ${r.agentCalls} agent calls · ${r.blockRounds} BLOCK rounds`, `  ${agents(r.byAgent)}`);
  }
  const t = s.totals;
  lines.push('', `total: ${s.stories.length} stories · ${t.approved} approved · ${t.agentCalls} agent calls · ${t.blockRounds} BLOCK rounds`, `  ${agents(t.byAgent)}`);
  return lines.join('\n');
}
