import { beforeEach, describe, expect, test } from 'bun:test';
import type { CurationOptions, CurationReport } from '../src/media-curate';
import {
  curationJob,
  drainCurationJobs,
  enqueueCuration,
  latestCurationJob,
  listCurationJobs,
  resetCurationJobs,
  type CurationRunner,
} from '../src/media-curate-job';

function report(over: Partial<CurationReport> = {}): CurationReport {
  return {
    ok: true,
    durationMs: 5,
    batches: 1,
    reviewed: 3,
    kept: 3,
    deleted: [],
    renamed: [],
    undecided: [],
    deferred: [],
    dryRun: false,
    total: 3,
    ...over,
  };
}

type Gate = { promise: Promise<void>; open: () => void };

function gate(): Gate {
  let open: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

const tick = (): Promise<void> => Bun.sleep(0);

beforeEach(() => resetCurationJobs());

describe('enqueueCuration', () => {
  test('returns a queued job synchronously and runs it to done', async () => {
    const hold = gate();
    const calls: Array<{ kitDir: string; opts: CurationOptions }> = [];
    const runner: CurationRunner = async (kitDir, opts) => {
      calls.push({ kitDir, opts });
      opts.onProgress?.({ batch: 0, batches: 1, reviewed: 0, total: 3 });
      await hold.promise;
      opts.onProgress?.({ batch: 1, batches: 1, reviewed: 3, total: 3 });
      return report();
    };

    const job = enqueueCuration('/kits/northstar', { trigger: 'extraction', runner, brandName: 'Northstar' });
    expect(job.state).toBe('queued');
    expect(job.trigger).toBe('extraction');
    expect(job.slug).toBe('northstar');
    expect(job.startedAt).toBeNull();
    expect(job.finishedAt).toBeNull();
    expect(job.progress).toBeNull();
    expect(job.report).toBeNull();
    expect(curationJob(job.jobId)).toEqual(job);

    await tick();
    const running = curationJob(job.jobId);
    expect(running?.state).toBe('running');
    expect(running?.startedAt).not.toBeNull();
    expect(running?.progress).toEqual({ batch: 0, batches: 1, reviewed: 0, total: 3 });
    expect(calls[0]?.kitDir).toBe('/kits/northstar');
    expect(calls[0]?.opts.brandName).toBe('Northstar');

    hold.open();
    await drainCurationJobs();

    const done = curationJob(job.jobId);
    expect(done?.state).toBe('done');
    expect(done?.error).toBeNull();
    expect(done?.finishedAt).not.toBeNull();
    expect(done?.progress).toEqual({ batch: 1, batches: 1, reviewed: 3, total: 3 });
    expect(done?.report?.ok).toBe(true);
  });

  test('defaults the trigger to manual and can run the real runner', async () => {
    expect(enqueueCuration('/kits/plain').trigger).toBe('manual');
    await drainCurationJobs();
  });

  test('coalesces a second enqueue while the first is queued', async () => {
    const hold = gate();
    let calls = 0;
    const runner: CurationRunner = async () => {
      calls++;
      await hold.promise;
      return report();
    };

    const first = enqueueCuration('/kits/one', { runner });
    const second = enqueueCuration('/kits/one', { runner, trigger: 'upload' });

    expect(second.jobId).toBe(first.jobId);
    expect(listCurationJobs().length).toBe(1);

    hold.open();
    await drainCurationJobs();

    expect(calls).toBe(1);
    expect(curationJob(first.jobId)?.state).toBe('done');
  });

  test('queues a second trigger behind a running job for the same kit', async () => {
    const gates = [gate(), gate()];
    let calls = 0;
    const runner: CurationRunner = async () => {
      const current = gates[calls] ?? gates[gates.length - 1]!;
      calls++;
      await current.promise;
      return report();
    };

    const first = enqueueCuration('/kits/serial', { runner });
    await tick();
    expect(curationJob(first.jobId)?.state).toBe('running');

    const second = enqueueCuration('/kits/serial', { runner });
    expect(second.jobId).not.toBe(first.jobId);
    expect(second.state).toBe('queued');
    expect(calls).toBe(1);

    gates[0]!.open();
    await tick();
    expect(curationJob(first.jobId)?.state).toBe('done');
    expect(curationJob(second.jobId)?.state).toBe('running');
    expect(calls).toBe(2);

    gates[1]!.open();
    await drainCurationJobs();
    expect(curationJob(second.jobId)?.state).toBe('done');
  });

  test('runs kits independently and side by side', async () => {
    const gates = new Map<string, Gate>([
      ['/kits/a', gate()],
      ['/kits/b', gate()],
    ]);
    const seen: string[] = [];
    const runner: CurationRunner = async (kitDir) => {
      seen.push(kitDir);
      await gates.get(kitDir)!.promise;
      return report({ total: 1, reviewed: 1, kept: 1 });
    };

    const a = enqueueCuration('/kits/a', { runner });
    const b = enqueueCuration('/kits/b', { runner });
    expect(a.jobId).not.toBe(b.jobId);

    await tick();
    expect(seen.sort()).toEqual(['/kits/a', '/kits/b']);
    expect(listCurationJobs().filter((job) => job.state === 'running').length).toBe(2);

    gates.get('/kits/b')!.open();
    await tick();
    expect(latestCurationJob('/kits/b')?.state).toBe('done');
    expect(curationJob(a.jobId)?.state).toBe('running');

    gates.get('/kits/a')!.open();
    await drainCurationJobs();
    expect(curationJob(a.jobId)?.state).toBe('done');
    expect(latestCurationJob('/kits/a')?.jobId).toBe(a.jobId);
  });

  test('a throwing runner fails the job without throwing out of enqueue', async () => {
    const runner: CurationRunner = async () => {
      throw new Error('delegate disappeared');
    };

    const job = enqueueCuration('/kits/boom', { runner });
    await drainCurationJobs();

    const failed = curationJob(job.jobId);
    expect(failed?.state).toBe('failed');
    expect(failed?.error).toBe('delegate disappeared');
    expect(failed?.report).toBeNull();
    expect(latestCurationJob('/kits/boom')?.state).toBe('failed');
  });

  test('a non-ok report fails the job with the runner error text', async () => {
    const runner: CurationRunner = async () => report({ ok: false, error: 'curator returned no usable decisions' });
    const job = enqueueCuration('/kits/bad-report', { runner });
    await drainCurationJobs();
    expect(curationJob(job.jobId)?.state).toBe('failed');
    expect(curationJob(job.jobId)?.error).toBe('curator returned no usable decisions');
  });

  test('latestCurationJob picks the newest job for a kit and null when none', async () => {
    const runner: CurationRunner = async () => report();
    expect(latestCurationJob('/kits/none')).toBeNull();

    const first = enqueueCuration('/kits/latest', { runner });
    await drainCurationJobs();
    const second = enqueueCuration('/kits/latest', { runner });
    expect(latestCurationJob('/kits/latest')?.jobId).toBe(second.jobId);
    expect(curationJob(first.jobId)?.state).toBe('done');

    await drainCurationJobs();
    expect(listCurationJobs().length).toBe(2);
  });

  test('drain resolves only after queued work settles', async () => {
    const hold = gate();
    let finished = false;
    const runner: CurationRunner = async () => {
      await hold.promise;
      finished = true;
      return report();
    };

    enqueueCuration('/kits/drain', { runner });
    const drained = drainCurationJobs().then(() => finished);
    await tick();
    expect(finished).toBe(false);

    hold.open();
    expect(await drained).toBe(true);
    expect(listCurationJobs().every((job) => job.state === 'done')).toBe(true);
  });

  test('drain resolves immediately when nothing is pending', async () => {
    await drainCurationJobs();
    expect(listCurationJobs()).toEqual([]);
  });

  test('reset clears the registry', async () => {
    const runner: CurationRunner = async () => report();
    const job = enqueueCuration('/kits/reset', { runner });
    await drainCurationJobs();
    expect(curationJob(job.jobId)).not.toBeNull();

    resetCurationJobs();
    expect(listCurationJobs()).toEqual([]);
    expect(curationJob(job.jobId)).toBeNull();
    expect(latestCurationJob('/kits/reset')).toBeNull();
  });

  test('returns defensive copies so callers cannot edit registry state', async () => {
    const runner: CurationRunner = async () => report();
    const job = enqueueCuration('/kits/copy', { runner });
    await drainCurationJobs();

    const view = curationJob(job.jobId);
    expect(view).not.toBeNull();
    view!.state = 'cancelled';
    expect(curationJob(job.jobId)?.state).toBe('done');
  });
});
