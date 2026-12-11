// Fake headless agent: follows `magnetize run` like a real one, using fixture copy.
// Its first draft carries one invented figure, so every story shows BLOCK then fix.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fillCopy } from '../../helpers';
import { readMaterial } from '../../../src/source';

const agent = process.env.DIALED_AGENT!;
const root = process.env.DIALED_ROOT!;
const prompt = process.argv.find((a) => a.includes('magnetize writer'))!;
const storyId = /for story ([a-z0-9-]+)\./.exec(prompt)![1];
const cli = resolve(import.meta.dir, '../../../src/cli.ts');
const BAD = 'body: Charting time fell by 99%.';
const edit = (file: string, change: (s: string) => string) => writeFileSync(file, change(readFileSync(file, 'utf8')));

// Codex gets the `magnetize run` output in its prompt and takes one step; Claude runs it itself.
const [, given] = prompt.split('--- magnetize output ---\n');

function step(stdout: string) {
  if (stdout.includes('comments from the reviewer')) {
    if (stdout.includes('plan.md only')) edit('plan.md', (s) => s.replace('lead with the strongest number', 'lead with the reviewer angle'));
    else edit('copy.md', (s) => s.replace('subject: A calmer handoff', 'subject: A quieter handoff'));
  } else if (stdout.includes('fill every slot')) {
    edit('copy.md', (s) => fillCopy(s, readMaterial(root, storyId)).replace(/^body: .*$/m, BAD));
  } else if (stdout.includes('"99%" not in source')) {
    edit(join(process.cwd(), 'copy.md'), (s) => s.replace(BAD, 'body: A home health team wanted a handoff the whole team could follow. Book a demo.'));
  } else if (!stdout.includes("edit the plan's angles")) {
    console.error(`fake ${agent}: unexpected output`);
    process.exit(1);
  }
}

if (given !== undefined) {
  step(given);
  process.exit(0);
}
for (let i = 0; i < 10; i++) {
  const { stdout, stderr } = spawnSync(process.execPath, [cli, 'run', storyId], { encoding: 'utf8' });
  console.log(stdout, stderr);
  if (/^(wait|ready):/m.test(stdout)) process.exit(0);
  step(stdout);
}
process.exit(1);
