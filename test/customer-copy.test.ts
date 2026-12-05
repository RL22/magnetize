// Assets carry customer-facing copy only. Internal labels stay on the review page and in the export manifest.
import { expect, test } from 'bun:test';
import { parseCopy, scaffoldCopy } from '../src/copy';
import { checkSpec } from '../src/check';
import { resolveSlots, toHtml } from '../src/assemble';
import { sizeFor, slotsFor } from '../src/kit';
import { fillCopy, newStory, kit, planItems } from './helpers';

const INTERNAL = /unofficial concept|synthetic (?:story|data)|public site|draft, unapproved|name withheld|sample content|placeholder|lorem ipsum/i;
const visible = (html: string) => html.replace(/<(style|script)[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]+>/g, ' ');

test.each(['post-card', 'carousel', 'og-card', 'text', 'banner'] as const)('%s renders no internal label', (family) => {
  const { material } = newStory();
  const def = kit.families[family];
  for (const layout of def.layouts) {
    const values: Record<string, string> = {};
    for (const s of slotsFor(kit, family, layout, def.channels[0])) values[s.name] = s.kind === 'url' ? kit.config.homeUrl : s.kind === 'brand-stat' ? 'BR-01' : s.kind === 'number-id' ? material.numbers[0].id : s.kind === 'quote-id' ? material.quotes[0].id : s.kind === 'image' ? 'default:graphic-1' : 'Copy';
    const spec = { jobId: 'x', storyId: material.storyId, agent: 'claude', family, layout, channel: def.channels[0], size: sizeFor(def, layout, def.channels[0]), slots: values, lines: {}, line: 1 };
    for (const story of ['', 'At Sunrise Home Health, it worked.']) {
      const out = toHtml(resolveSlots(spec, material, kit, story), spec, kit);
      expect(family === 'text' ? out : visible(out)).not.toMatch(INTERNAL);
    }
  }
});

test.each(['Unofficial concept. Book a demo.', 'This is a synthetic story.', "The figure is per the brand's public site."])('agent copy "%s" → BLOCK', (body) => {
  const { material, storyText } = newStory();
  const items = planItems(material, '- text · linkedin · plain · a · b');
  const spec = parseCopy(`## ${items[0].jobId} · text · linkedin\nbody: ${body}`, items, material.storyId, 'claude', kit).specs[0];
  expect(checkSpec(spec, material, kit, storyText).some((f) => f.sev === 'BLOCK' && f.message.includes('internal label'))).toBe(true);
});

test.each(['Lorem ipsum dolor sit amet. Book a demo.', 'TBD. Book a demo.', 'Hello [insert customer name]. Book a demo.', 'Sample content only. Book a demo.'])('placeholder copy "%s" → BLOCK', (body) => {
  const { material, storyText } = newStory();
  const items = planItems(material, '- text · linkedin · plain · a · b');
  const md = fillCopy(scaffoldCopy(material, items, kit), material).replace(/^body: .*$/m, `body: ${body}`);
  const spec = parseCopy(md, items, material.storyId, 'claude', kit).specs[0];
  expect(checkSpec(spec, material, kit, storyText).some((f) => f.sev === 'BLOCK')).toBe(true);
});
