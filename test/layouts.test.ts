import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { toHtml } from '../src/assemble';
import { DEFAULT_KIT_DIR, layoutAllowed, loadKit, sizeFor, unlockedLayouts } from '../src/kit';
import { checkSpec } from '../src/check';
import type { AssetSpec } from '../src/copy';
import { newStory } from './helpers';

const kit = loadKit(DEFAULT_KIT_DIR);
const FILL: Record<string, string> = {
  headline: 'Sample headline', subhead: 'Sample line', supporters: 'Led by Sample', problem: 'Before text', change: 'After text',
  label1: 'one', label2: 'two', label3: 'three', detail1: 'Date', detail2: 'Booth', detail3: 'Place',
  person1: 'Name, role', tagline: 'Sample tagline', image: 'default:graphic-1', stat: '0%', stat1: '1%', stat2: '2%', stat3: '3%',
};
const spec = (family: string, layout: string, channel: string, slots: Record<string, string>): AssetSpec =>
  ({ jobId: 'j', storyId: 's', agent: 'a', family, channel, layout, size: sizeFor(kit.families[family as 'banner'], layout, channel), slots, lines: {}, line: 1 }) as AssetSpec;

test('every new layout renders at its channel size with no unresolved slot', () => {
  for (const family of ['post-card', 'banner'] as const) {
    const def = kit.families[family];
    for (const layout of def.layouts.filter((l) => !['stat', 'quote'].includes(l))) {
      for (const channel of def.channels.filter((c) => layoutAllowed(def, layout, c))) {
        const size = sizeFor(def, layout, channel)!;
        const slots = Object.fromEntries(def.slots.filter((s) => s.name in FILL).map((s) => [s.name, FILL[s.name]]));
        const html = toHtml({ values: slots, agency: '' }, spec(family, layout, channel, slots), kit);
        expect(html).toContain(`width: ${size.width}px`);
        expect(html).not.toContain('{{');
      }
    }
  }
});

test('check rejects an image that is not a kit default', () => {
  const story = newStory();
  const bad = spec('banner', 'header', 'email', { headline: 'x', image: 'default:nope', altText: 'x', link: 'https://www.example.com' });
  expect(checkSpec(bad, story.material, kit, story.storyText).some((f) => f.sev === 'BLOCK' && f.slot === 'image')).toBe(true);
});

test('one story: every layout on every channel plans, fills, checks clean and renders', async () => {
  const { fillCopy, planItems } = await import('./helpers');
  const { parseCopy, scaffoldCopy } = await import('../src/copy');
  const story = newStory();
  const lines: string[] = [];
  for (const [family, def] of Object.entries(kit.families))
    // Only the layouts this kit can actually fill: a layout whose required media is missing is
    // gated by the plan, so planning it here would test a path the engine refuses.
    for (const layout of unlockedLayouts(kit, family as 'post-card'))
      for (const channel of def.channels.filter((c) => layoutAllowed(def, layout, c)))
        if (family !== 'text') lines.push(`- ${family} · ${channel} · ${layout} · angle · why`);
  const items = planItems(story.material, lines.join('\n')).slice(0, 12);
  expect(items.length).toBe(12);
  for (let i = 0; i < lines.length; i += 12) {
    const batch = planItems(story.material, lines.slice(i, i + 12).join('\n'));
    const { specs } = parseCopy(fillCopy(scaffoldCopy(story.material, batch, kit), story.material), batch, story.material.storyId, 'claude', kit);
    for (const spec of specs) {
      const blocks = checkSpec(spec, story.material, kit, story.storyText).filter((f) => f.sev === 'BLOCK');
      expect(blocks).toEqual([]);
      const resolved = (await import('../src/assemble')).resolveSlots(spec, story.material, kit, story.storyText);
      expect(toHtml(resolved, spec, kit)).not.toContain('{{');
    }
  }
});

test('the plan scaffold lists every layout and image key for the agent', async () => {
  const { scaffoldPlan } = await import('../src/plan');
  const md = scaffoldPlan(newStory().material, kit);
  for (const needle of ['photo-headline', 'stat-grid', 'announcement', 'banner · header', 'default:lifestyle-1', 'default:product-1', 'default:graphic-1']) expect(md).toContain(needle);
});

test('the writer prompt points at a writer guide that names every layout', async () => {
  const { promptFor } = await import('../src/agents');
  expect(promptFor('s-1')).toContain('references/writer.md');
  const guide = readFileSync(new URL('../skills/magnetize/references/writer.md', import.meta.url), 'utf8');
  for (const layout of kit.families['post-card'].layouts.filter((l) => l !== 'stat' || true)) expect(guide).toContain(`\`${layout}\``);
  expect(guide).toContain('banner header');
  for (const skill of ['product-marketing', 'copywriting', 'social', 'emails', 'ad-creative', 'copy-editing']) expect(guide).toContain(`\`${skill}\``);
});

test('kit intake guide covers the guide question, the per-file roles and the CLI fallback', () => {
  const g = readFileSync(new URL('../skills/magnetize/references/kit-intake.md', import.meta.url), 'utf8');
  for (const t of ['magnetize kit guide', '--as brand-asset', '--as default-image', '--as template', '--as one-off', 'magnetize kit import']) expect(g).toContain(t);
  expect(g).not.toContain('AskUserQuestion');
  expect(g).not.toMatch(/\bpacks?\b/i);
  expect(readFileSync(new URL('../skills/magnetize/SKILL.md', import.meta.url), 'utf8')).toContain('references/kit-intake.md');
});
