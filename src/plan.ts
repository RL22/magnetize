// plan.md: one "- family · channel · layout · angle · why" line per asset.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Material } from './source';
import { defaultImages, layoutAllowed, sizeFor, slotsFor, type Family, type Kit } from './kit';

export type PlanItem = { jobId: string; family: Family; channel: string; layout: string; angle: string; why: string; line: number; set?: string };
export const SET_NAME = /^[a-z][a-z0-9-]{0,31}$/;
export type LineError = { line: number; message: string };

const SUGGESTED: [Family, string, string, string, string][] = [
  ['post-card', 'linkedin', 'stat', 'headline result', 'lead with the strongest number'],
  ['post-card', 'linkedin', 'quote', 'in their words', 'a customer sentence earns the scroll stop'],
  ['carousel', 'linkedin', 'story', 'before and after', 'walks through problem, change and proof'],
  ['og-card', 'web', 'story', 'story page preview', 'link preview for the story page'],
  ['og-card', 'web', 'page', 'topic preview', 'link preview without a figure'],
  ['text', 'linkedin', 'plain', 'story post', 'post body for the cards'],
  ['text', 'linkedin', 'plain', 'quote post', 'second post around one quote'],
  ['text', 'email', 'plain', 'short email', 'sends the story to prospects'],
];

const IMAGE_SETS: Record<string, string> = {
  lifestyle: 'people and workplace scenes, for human stories',
  product: 'device and interface shots, for product or speed stories',
  graphic: 'abstract brand shapes, when nothing else fits',
};

// The agent's menu, generated from the kit so it cannot drift from what check accepts.
export function layoutGuide(kit: Kit): string[] {
  const lines: string[] = [];
  for (const [family, def] of Object.entries(kit.families)) {
    for (const layout of def.layouts) {
      const channels = def.channels.filter((c) => layoutAllowed(def, layout, c));
      const sizes = channels.map((c) => { const z = sizeFor(def, layout, c); return z ? `${c} ${z.width}x${z.height}` : c; });
      const slots = slotsFor(kit, family as Family, layout, channels[0]).map((d) => `${d.name}${d.required ? '' : '?'}${d.kind === 'image' ? ' (default image key)' : ''}`);
      lines.push(`${family} · ${layout}: ${sizes.join(', ')} · slots ${slots.join(', ')}`);
    }
  }
  const keys = Object.keys(defaultImages(kit));
  for (const [set, what] of Object.entries(IMAGE_SETS)) {
    const k = keys.filter((x) => x.startsWith(`${set}-`));
    if (k.length) lines.push(`image keys, ${what}: ${k.map((x) => `default:${x}`).join(', ')}`);
  }
  return lines;
}

export function scaffoldPlan(material: Material, kit: Kit): string {
  const allowed = Object.entries(kit.families)
    .map(([f, d]) => `<!-- ${f}: channels ${d.channels.join('|')} · layouts ${d.layouts.join('|')} -->`);
  const hasCapturedMedia = existsSync(join(kit.dir, 'assets', 'captured-media.json'));
  const postCardLayouts = kit.families['post-card']?.layouts ?? [];
  const suggested = hasCapturedMedia
    ? SUGGESTED.map((entry): [Family, string, string, string, string] => {
        if (entry[0] === 'post-card' && entry[2] === 'stat' && postCardLayouts.includes('product-stat')) {
          return ['post-card', entry[1], 'product-stat', entry[3], entry[4]];
        }
        if (entry[0] === 'post-card' && entry[2] === 'quote' && postCardLayouts.includes('photo-headline')) {
          return ['post-card', entry[1], 'photo-headline', entry[3], entry[4]];
        }
        return entry;
      })
    : SUGGESTED;
  return [
    `# Asset plan for ${material.storyId}`,
    '<!-- One line per asset: - family · channel · layout · angle · why. Edit, add or remove lines. -->',
    ...allowed,
    ...layoutGuide(kit).map((l) => `<!-- ${l} -->`),
    '',
    ...suggested.map((s) => `- ${s.join(' · ')}`),
    '',
  ].join('\n');
}

export function parsePlan(md: string, storyId: string, agent: string, kit: Kit): { items: PlanItem[]; errors: LineError[] } {
  const items: PlanItem[] = [];
  const errors: LineError[] = [];
  md.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    if (!/^\s*-\s/.test(raw)) return;
    const parts = raw.replace(/^\s*-\s+/, '').split('·').map((p) => p.trim());
    // A trailing "set:<name>" links this asset to the other variants of the same set.
    let set: string | undefined;
    if (parts.length > 5 && /^set:/i.test(parts[parts.length - 1])) {
      const name = parts.pop()!.slice(4).trim();
      if (!SET_NAME.test(name)) {
        errors.push({ line, message: `invalid set name "${name}" · use lowercase letters, digits and hyphens, starting with a letter` });
        return;
      }
      set = name;
    }
    if (parts.length < 5) {
      errors.push({ line, message: 'expected: - family · channel · layout · angle · why' });
      return;
    }
    const [family, channel, layout, angle, ...why] = parts;
    const def = kit.families[family as Family];
    if (!Object.hasOwn(kit.families, family) || !def) {
      errors.push({ line, message: `unknown family "${family}" · allowed: ${Object.keys(kit.families).join(', ')}` });
      return;
    }
    if (!def.channels.includes(channel)) errors.push({ line, message: `unknown channel "${channel}" for ${family} · allowed: ${def.channels.join(', ')}` });
    else if (!def.layouts.includes(layout)) errors.push({ line, message: `unknown layout "${layout}" for ${family} · allowed: ${def.layouts.join(', ')}` });
    else if (!layoutAllowed(def, layout, channel)) errors.push({ line, message: `layout "${layout}" is not offered on ${channel} · allowed: ${def.combos![layout].join(', ')}` });
    else {
      const jobId = `${storyId}-${agent}-${String(items.length + 1).padStart(2, '0')}`;
      items.push({ jobId, family: family as Family, channel, layout, angle, why: why.join(' · '), line, ...(set ? { set } : {}) });
    }
  });
  if (!items.length && !errors.length) errors.push({ line: 1, message: 'the plan has no asset lines' });
  if (items.length > 12) errors.push({ line: 1, message: 'at most 12 assets per plan' });
  return { items, errors };
}
