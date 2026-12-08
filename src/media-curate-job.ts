// In-memory media-curation job registry: one run per kit, coalesced enqueues, no fs and no timers.
import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { curateMedia, type CurationOptions, type CurationProgress, type CurationReport } from './media-curate';

export type CurationTrigger = 'extraction' | 'upload' | 'manual' | 'gap-crawl';
export type CurationJobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export type CurationJob = {
  jobId: string;
  kitDir: string;
  slug: string;
  trigger: CurationTrigger;
  state: CurationJobState;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  progress: CurationProgress | null;
  report: CurationReport | null;
  error: string | null;
};

export type CurationRunner = (kitDir: string, opts: CurationOptions) => Promise<CurationReport>;

export type EnqueueOptions = {
  trigger?: CurationTrigger;
  runner?: CurationRunner;
  brandName?: string;
};

const jobs = new Map<string, CurationJob>();
const runners = new Map<string, CurationRunner>();
const brandNames = new Map<string, string | undefined>();
let pumpScheduled = false;
let drainWaiters: Array<() => void> = [];

const defaultRunner: CurationRunner = (kitDir, opts) => curateMedia(kitDir, opts);

function snapshot(job: CurationJob): CurationJob {
  return {
    ...job,
    progress: job.progress ? { ...job.progress } : null,
    report: job.report ? { ...job.report } : null,
  };
}

function hasActiveJob(): boolean {
  for (const job of jobs.values()) {
    if (job.state === 'queued' || job.state === 'running') return true;
  }
  return false;
}

function settleIfIdle(): void {
  if (hasActiveJob()) return;
  const waiters = drainWaiters;
  drainWaiters = [];
  for (const resolve of waiters) resolve();
}

function schedulePump(): void {
  if (pumpScheduled) return;
  pumpScheduled = true;
  queueMicrotask(() => {
    pumpScheduled = false;
    pump();
  });
}

/**
 * Starts every queued job whose kit is idle, so a kit's jobs run one at a time in enqueue order.
 */
function pump(): void {
  const busy = new Set<string>();
  for (const job of jobs.values()) {
    if (job.state === 'running') busy.add(job.kitDir);
  }
  for (const job of jobs.values()) {
    if (job.state !== 'queued') continue;
    if (busy.has(job.kitDir)) continue;
    busy.add(job.kitDir);
    void runJob(job);
  }
  settleIfIdle();
}

async function runJob(job: CurationJob): Promise<void> {
  job.state = 'running';
  job.startedAt = new Date().toISOString();
  const runner = runners.get(job.jobId) ?? defaultRunner;
  const brandName = brandNames.get(job.jobId);

  try {
    const report = await runner(job.kitDir, {
      brandName,
      onProgress: (progress: CurationProgress) => {
        job.progress = { ...progress };
      },
    });
    job.report = report;
    if (report.ok) {
      job.state = 'done';
    } else {
      job.state = 'failed';
      job.error = report.error ?? 'media curation failed';
    }
  } catch (error) {
    job.state = 'failed';
    job.error = error instanceof Error ? error.message : String(error);
  } finally {
    job.finishedAt = new Date().toISOString();
    schedulePump();
  }
}

/**
 * Queues a curation run for a kit and returns the job immediately. Coalesces onto an already-queued
 * job for the same kit so a burst of triggers runs the curator once. Never throws.
 */
const MAX_FINISHED_JOBS_PER_KIT = 10;

// Finished jobs only feed the UI and the audit trail; keep the registry bounded on a long-lived server.
function pruneFinished(kitDir: string): void {
  const finished = [...jobs.values()].filter(
    (job) => job.kitDir === kitDir && (job.state === 'done' || job.state === 'failed' || job.state === 'cancelled'),
  );
  for (const stale of finished.slice(0, Math.max(0, finished.length - MAX_FINISHED_JOBS_PER_KIT))) {
    jobs.delete(stale.jobId);
    runners.delete(stale.jobId);
    brandNames.delete(stale.jobId);
  }
}

export function enqueueCuration(kitDir: string, opts: EnqueueOptions = {}): CurationJob {
  for (const existing of jobs.values()) {
    if (existing.kitDir === kitDir && existing.state === 'queued') return snapshot(existing);
  }

  const job: CurationJob = {
    jobId: randomUUID(),
    kitDir,
    slug: basename(kitDir),
    trigger: opts.trigger ?? 'manual',
    state: 'queued',
    queuedAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    progress: null,
    report: null,
    error: null,
  };
  pruneFinished(kitDir);
  jobs.set(job.jobId, job);
  runners.set(job.jobId, opts.runner ?? defaultRunner);
  brandNames.set(job.jobId, opts.brandName);
  schedulePump();
  return snapshot(job);
}

export function curationJob(jobId: string): CurationJob | null {
  const job = jobs.get(jobId);
  return job ? snapshot(job) : null;
}

export function latestCurationJob(kitDir: string): CurationJob | null {
  let latest: CurationJob | null = null;
  for (const job of jobs.values()) {
    if (job.kitDir === kitDir) latest = job;
  }
  return latest ? snapshot(latest) : null;
}

export function listCurationJobs(): CurationJob[] {
  return [...jobs.values()].map((job) => snapshot(job));
}

/**
 * Resolves once no job is queued or running; pending jobs are started first.
 */
export function drainCurationJobs(): Promise<void> {
  if (!hasActiveJob()) return Promise.resolve();
  const drained = new Promise<void>((resolve) => {
    drainWaiters.push(resolve);
  });
  schedulePump();
  return drained;
}

// Test hook: forget every job and release anyone still draining.
export function resetCurationJobs(): void {
  jobs.clear();
  runners.clear();
  brandNames.clear();
  settleIfIdle();
}
