// A [[src:ID]] tag is stripped on render, so it must never stand in for the fact itself.
import { expect, test } from 'bun:test';
import { parseCopy, scaffoldCopy } from '../src/copy';
import { checkSpec } from '../src/check';
import { newStory, kit, planItems } from './helpers';

function lost(body: string) {
  const { material, storyText } = newStory();
  const n = material.numbers[0];
  const q = material.quotes[0];
  const items = planItems(material, '- text · linkedin · plain · a · b');
  const text = body.replace(/\$N/g, `[[src:${n.id}]]`).replace(/\$Q/g, `[[src:${q.id}]]`).replace(/\$FIG/g, n.text);
  const spec = parseCopy(`## ${items[0].jobId} · text · linkedin\nbody: ${text}`, items, material.storyId, 'claude', kit).specs[0];
  return checkSpec(spec, material, kit, storyText).filter((f) => f.sev === 'BLOCK' && f.message.includes('stripped'));
}

// Shapes seen in real agent output.
test.each([
  'A pilot with $N ran the new handoff.',
  'The morning review took $N.',
  'Charting time fell by $N in the pilot.',
  'The pilot team, $N',
  'The team kept the review. The morning review took $N.',
  'Charting time was $FIG. The review took $N.',
  'One nurse said, $Q',
  'The team wanted $Q and got it.',
  'The team wanted $Q.',
  'The team wanted $Q',
  'The team wanted $Q!',
  'The team’s answer was $Q.',
  'The team kept the review. One nurse wanted $Q.',
  'The team wanted a quieter handoff $Q.',
  '$Q',
])('%s → BLOCK', (body) => {
  expect(lost(body).length).toBeGreaterThan(0);
});

test.each([
  'The pilot reported $FIG. $N',
  'The pilot reported $FIG $N.',
  'The pilot reported $FIG. $N $Q',
  'The pilot reported $FIG.\n$N',
  'The pilot reported\n$FIG. $N',
  'The team wanted a quieter handoff. $Q',
  'Could the handoff be quieter? $Q',
  'The team wanted a quieter handoff… $Q',
  'The pilot reported $FIG. $Q',
  'One nurse said, "A quieter handoff." $Q',
  'One nurse said, “A quieter handoff.” $Q',
  'One nurse asked for "a quieter handoff" $Q.',
  '**The team wanted a quieter handoff.** $Q',
  'The team wanted a quieter handoff (all of it.) $Q',
  'The team wanted a quieter handoff.\n$Q',
])('%s → allowed', (body) => {
  expect(lost(body)).toEqual([]);
});

test('the scaffold does not invite using a tag as a placeholder', () => {
  const { material } = newStory();
  const md = scaffoldCopy(material, planItems(material, '- text · linkedin · plain · a · b'), kit);
  expect(md).not.toContain('cite facts inline');
  expect(md).toContain('write the figure or quote out');
});
