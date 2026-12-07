import { expect, test } from 'bun:test';
import { patchCopySlots } from '../src/copy-patch';

const SAMPLE_COPY = `## set launch
headline: Original shared headline
cta: Learn more

## job-01 · og-card · linkedin
headline:
subcopy: Original OG subcopy

## job-02 · post-card · linkedin
headline:
body: Original post body
  Second line of post body
`;

test('patchCopySlots updates shared set block without modifying sibling job sections', () => {
  const out = patchCopySlots(SAMPLE_COPY, {
    jobId: 'job-01',
    setName: 'launch',
    scope: 'set',
    updates: { headline: 'Updated shared headline' },
  });
  expect(out).toContain('## set launch\nheadline: Updated shared headline\ncta: Learn more');
  expect(out).toContain('## job-01 · og-card · linkedin\nheadline:\nsubcopy: Original OG subcopy');
  expect(out).toContain('## job-02 · post-card · linkedin\nheadline:\nbody: Original post body\n  Second line of post body');
});

test('patchCopySlots updates a single variant slot including multiline continuation without wiping siblings', () => {
  const out = patchCopySlots(SAMPLE_COPY, {
    jobId: 'job-02',
    setName: 'launch',
    scope: 'variant',
    updates: { body: 'Line one\nLine two' },
  });
  expect(out).toContain('## set launch\nheadline: Original shared headline');
  expect(out).toContain('## job-01 · og-card · linkedin\nheadline:\nsubcopy: Original OG subcopy');
  expect(out).toContain('body: Line one\n  Line two');
  expect(out).not.toContain('Second line of post body');
});

test('patchCopySlots prepends missing set block when scope is set', () => {
  const noSet = `## job-01 · og-card · linkedin\nsubcopy: Hello\n`;
  const out = patchCopySlots(noSet, {
    jobId: 'job-01',
    setName: 'hero',
    scope: 'set',
    updates: { headline: 'New set headline' },
  });
  expect(out.startsWith('## set hero\nheadline: New set headline\n')).toBe(true);
  expect(out).toContain('## job-01 · og-card · linkedin\nsubcopy: Hello');
});
