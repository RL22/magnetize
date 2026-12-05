// Derived review state. Human decisions are events; nothing here is stored.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readEvents } from './store';
import { storyDir } from './source';
import { readCurrent, type Current } from './assemble';

export type Asset = Current & { approved: boolean; changesRequested: boolean };

export const listStoryIds = (root: string): string[] => {
  const dir = join(root, 'stories');
  return existsSync(dir) ? readdirSync(dir).filter((n) => /^[a-z0-9-]+$/.test(n) && existsSync(join(dir, n, 'story.txt'))) : [];
};

export function storyAssets(root: string, storyId: string): Asset[] {
  const jobs = join(root, 'jobs');
  if (!existsSync(jobs)) return [];
  const events = readEvents(storyDir(root, storyId)) as any[];
  const has = (type: string, jobId: string, hash: string | null) =>
    !!hash && events.some((e) => e.type === type && e.data?.jobId === jobId && e.data?.hash === hash);
  return readdirSync(jobs).sort()
    .map((id) => (/^[a-z0-9-]+$/.test(id) ? readCurrent(root, id) : null))
    .filter((c): c is Current => c?.storyId === storyId)
    .map((c) => {
      // Any change request on a version blocks approval of that version.
      const changesRequested = has('changes.requested', c.jobId, c.hash);
      return { ...c, changesRequested, approved: !changesRequested && has('asset.approved', c.jobId, c.hash) };
    });
}

export const approvedAssets = (root: string, storyId: string) =>
  storyAssets(root, storyId).filter((a) => a.approved).map((a) => ({ jobId: a.jobId, hash: a.hash! }));
