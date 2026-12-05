// An export must not depend on what the browser rendered just before it.
import { afterAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { agentDir, run } from '../src/run';
import { readCurrent } from '../src/assemble';
import { closeBrowser, renderPages } from '../src/preview';
import { accept, fillCopy, newStory, writeAgentFile } from './helpers';

afterAll(closeBrowser);

test('a card rendered after a carousel is identical to one rendered alone', async () => {
  const { root, storyId, material } = newStory();
  run(root, storyId, 'claude');
  accept(root, storyId, 'claude');
  run(root, storyId, 'claude');
  writeAgentFile(root, storyId, 'claude', 'copy.md', fillCopy(readFileSync(`${agentDir(root, storyId, 'claude')}/copy.md`, 'utf8'), material));
  run(root, storyId, 'claude');
  const render = async (n: string) => {
    const job = readCurrent(root, `${storyId}-claude-${n}`)!;
    const pages = await renderPages(root, job.jobId, job.hash!);
    return pages.map((png) => createHash('sha256').update(png).digest('hex'));
  };
  expect(readCurrent(root, `${storyId}-claude-03`)!.family).toBe('carousel');
  const alone = await render('04');
  await closeBrowser();
  await render('03');
  expect(await render('04')).toEqual(alone);
}, 60_000);
