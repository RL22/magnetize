import { afterAll, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readEvents } from '../src/store';
import { storyDir } from '../src/source';
import { agentDir, run } from '../src/run';
import { readCurrent } from '../src/assemble';
import { closeBrowser, renderPages, renderPreview, renderSlide, slideCount } from '../src/preview';
import { accept, fillCopy, newStory, tempRoot, writeAgentFile } from './helpers';

afterAll(closeBrowser);

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));

function built() {
  const story = newStory();
  const { root, storyId, material } = story;
  run(root, storyId, 'claude');
  accept(root, storyId, 'claude');
  run(root, storyId, 'claude');
  const copy = fillCopy(readFileSync(join(agentDir(root, storyId, 'claude'), 'copy.md'), 'utf8'), material);
  writeAgentFile(root, storyId, 'claude', 'copy.md', copy);
  return { ...story, copy };
}

test('run before confirm writes nothing', () => {
  const { root, storyId } = newStory(tempRoot(), 'agency-a', false);
  const before = files(root).sort();
  expect(run(root, storyId, 'claude').out).toStartWith('wait:');
  expect(files(root).sort()).toEqual(before);
});

test('run writes plan scaffold, waits, then copy scaffold after accept', () => {
  const { root, storyId } = newStory();
  expect(run(root, storyId, 'claude').out).toContain('next:');
  expect(existsSync(join(agentDir(root, storyId, 'claude'), 'plan.md'))).toBe(true);
  expect(run(root, storyId, 'claude').out).toContain('wait:');
  expect(existsSync(join(agentDir(root, storyId, 'claude'), 'copy.md'))).toBe(false);
  accept(root, storyId, 'claude');
  expect(run(root, storyId, 'claude').out).toContain('copy.md');
});

test('BLOCK exits 1 with copy.md line; the blocked asset has no version', () => {
  const { root, storyId, copy } = built();
  writeAgentFile(root, storyId, 'claude', 'copy.md', copy.replace(/^body: .*$/m, 'body: Time fell by 50%.'));
  const result = run(root, storyId, 'claude');
  expect(result.exit).toBe(1);
  expect(result.out).toMatch(/copy\.md:\d+ body: "50%" not in source · allowed:/);
  const blocked = readdirSync(join(root, 'jobs')).map((j) => readCurrent(root, j)!).filter((c) => !c.hash);
  expect(blocked).toHaveLength(1);
  expect(existsSync(join(root, 'jobs', blocked[0].jobId, 'versions'))).toBe(false);
});

test('editing one slot re-assembles only that job', () => {
  const { root, storyId, copy } = built();
  expect(run(root, storyId, 'claude').exit).toBe(0);
  const versions = () => readEvents(storyDir(root, storyId)).filter((e: any) => e.type === 'version.created').length;
  expect(versions()).toBe(8);
  expect(run(root, storyId, 'claude').out).toContain('ready:');
  expect(versions()).toBe(8);
  writeAgentFile(root, storyId, 'claude', 'copy.md', copy.replace('subject: A calmer handoff', 'subject: A quieter handoff'));
  run(root, storyId, 'claude');
  expect(versions()).toBe(9);
});

test('previews render every family in memory and no image files exist under jobs/', async () => {
  const { root, storyId } = built();
  run(root, storyId, 'claude');
  for (const jobId of readdirSync(join(root, 'jobs'))) {
    const current = readCurrent(root, jobId)!;
    const bytes = await renderPreview(root, jobId, current.hash!);
    if (current.family === 'text') expect(new TextDecoder().decode(bytes)).not.toContain('Unofficial concept');
    else expect(Buffer.from(bytes.subarray(1, 4)).toString()).toBe('PNG');
    if (current.family === 'carousel') expect((await renderPages(root, jobId, current.hash!)).length).toBe(5);
  }
  expect(files(root).filter((f) => /\.(png|jpe?g|pdf|webp)$/i.test(f))).toEqual([]);
}, 60_000);

test('carousel slides are individually renderable and counted', async () => {
  const { root, storyId } = built();
  run(root, storyId, 'claude');
  let seen = false;
  for (const jobId of readdirSync(join(root, 'jobs'))) {
    const current = readCurrent(root, jobId)!;
    if (current.family !== 'carousel') { expect(slideCount(root, jobId, current.hash!)).toBe(0); expect(await renderSlide(root, jobId, current.hash!, 1)).toBeNull(); continue; }
    seen = true;
    expect(slideCount(root, jobId, current.hash!)).toBe(5);
    const pages = await renderPages(root, jobId, current.hash!);
    const one = await renderSlide(root, jobId, current.hash!, 2);
    expect(Buffer.from(one!).equals(Buffer.from(pages[1]))).toBe(true);
    expect(await renderSlide(root, jobId, current.hash!, 6)).toBeNull();
    expect(await renderSlide(root, jobId, current.hash!, 0)).toBeNull();
  }
  expect(seen).toBe(true);
}, 60_000);

test('slide route rejects bad indexes early and sanitizes tampered or corrupt sources', async () => {
  const { serve } = await import('../src/serve');
  const { root, storyId } = built();
  run(root, storyId, 'claude');
  const jobId = readdirSync(join(root, 'jobs')).find((j) => readCurrent(root, j)!.family === 'carousel')!;
  const hash = readCurrent(root, jobId)!.hash!;
  const server = serve(root, 0);
  try {
    const get = async (n: string) => {
      const r = await fetch(`${server.url}/api/jobs/${jobId}/preview/${hash}/slide/${n}`);
      return { status: r.status, text: r.headers.get('content-type')?.includes('json') ? await r.text() : 'png' };
    };
    expect((await get('2')).text).toBe('png');
    expect((await get('0')).status).toBe(400);
    expect((await get('99999999999999999999')).status).toBe(400);
    expect((await get('6')).status).toBe(404);
    const src = join(root, 'jobs', jobId, 'versions', hash, 'source');
    const spec = readFileSync(join(src, 'spec.json'), 'utf8');
    writeFileSync(join(src, 'spec.json'), spec.replace(jobId, 'other-job'));
    const tampered = await get('1');
    expect(tampered.status).toBe(409);
    writeFileSync(join(src, 'spec.json'), '{not json');
    const corrupt = await get('1');
    for (const r of [tampered, corrupt]) {
      expect(r.text).not.toContain(root);
      expect(r.text).not.toMatch(/ENOENT|at \w+|\.ts/);
    }
  } finally {
    await server.stop();
  }
}, 60_000);
