// copy.md: one "## <jobId> · <family> · <channel>" section per asset, "slot: value" lines.
// The agent writes values only; specs are derived here.
import type { Material } from './source';
import { defaultImages, defaultImagesByRoles, sizeFor, slotsFor, type Family, type Kit, type SlotDef } from './kit';
import type { LineError, PlanItem } from './plan';

export type SlotSources = Record<string, 'linked' | 'overridden'>;

export type AssetSpec = {
  jobId: string; storyId: string; agent: string; family: Family; channel: string; layout: string;
  size: { width: number; height: number } | null;
  slots: Record<string, string>; lines: Record<string, number>; line: number;
  set?: string;
  slotSources?: SlotSources;
  lockedOverrides?: string[]; // locked slots this variant wrote itself while its set also sets them
};

export const maxLenFor = (s: SlotDef, channel: string) => s.maxLenByChannel?.[channel] ?? s.maxLen;

const short = (s: string) => (s.length > 70 ? `${s.slice(0, 67)}...` : s).replace(/--+>/g, '->');

function slotComment(s: SlotDef, channel: string, material: Material, kit: Kit): string {
  const bits: string[] = [s.required ? 'required' : 'optional'];
  const max = maxLenFor(s, channel);
  if (max) bits.push(`max ${max} chars`);
  if (s.kind === 'free') bits.push('write the figure or quote out, then add [[src:ID]] after the sentence; the tag is removed on render');
  if (s.kind === 'quote-id') bits.push(`ID only · allowed: ${material.quotes.map((q) => `${q.id} "${short(q.text)}"`).join(' | ')}`);
  if (s.kind === 'number-id') bits.push(`ID only · allowed: ${material.numbers.map((n) => `${n.id} ${n.text}`).join(' | ')}`);
  if (s.kind === 'brand-stat') bits.push(`brand source ID only · allowed: ${kit.brandSources.map((b) => `${b.id} ${b.value}`).join(' | ')}`);
  if (s.kind === 'image') {
    // The hint is what the writer trusts, so it must offer exactly what the check accepts — the
    // slot's media roles, not every key in the kit.
    const keys = Object.keys(s.mediaRoles?.length ? defaultImagesByRoles(kit, s.mediaRoles) : defaultImages(kit));
    bits.push(
      keys.length
        ? `default image key only · allowed: ${keys.map((k) => `default:${k}`).join(' | ')}`
        : `default image key only · this kit has no ${s.mediaRoles!.join(' or ')} image in assets/defaults/`,
    );
  }
  if (s.kind === 'url') bits.push(`${kit.config.homeUrl} or a story URL`);
  if (s.help) bits.push(s.help);
  return `<!-- ${s.name}: ${bits.join(' · ')} -->`;
}

export function scaffoldCopy(material: Material, items: PlanItem[], kit: Kit): string {
  const out = [
    `# Copy for ${material.storyId}`,
    '<!-- Fill each "slot:" line. Continue long text on following lines. Leave optional slots empty. -->',
    '',
    '<!-- Numbers in the source (write the figure, then tag it [[src:ID]]): -->',
    ...material.numbers.map((n) => `<!--   ${n.id} ${n.text} · ${short(n.context)} -->`),
    '<!-- Quotes in the source: -->',
    ...material.quotes.map((q) => `<!--   ${q.id} "${short(q.text)}" -->`),
    '',
  ];
  for (const it of items) {
    out.push(`## ${it.jobId} · ${it.family} · ${it.channel}`, `<!-- layout ${it.layout} · angle: ${short(it.angle)} -->`);
    for (const s of slotsFor(kit, it.family, it.layout, it.channel)) {
      const required = Boolean(s.required || s.requiredOn?.includes(it.layout));
      out.push(slotComment({ ...s, required }, it.channel, material, kit), `${s.name}: `);
    }
    out.push('');
  }
  return out.join('\n');
}

/**
 * Rewrites the generated slot hints in copy.md against the story's current kit.
 * A story scaffolded under one kit and later attached to another keeps the old kit's media keys
 * and home URL in those hints — the writer trusts them and produces values the check rejects.
 * Only comment lines are touched; no slot value is ever changed.
 */
export function refreshSlotComments(
  md: string,
  items: PlanItem[],
  kit: Kit,
  material: Material,
): { md: string; changed: number } {
  const byId = new Map(items.map((i) => [i.jobId, i]));
  let section: PlanItem | null = null;
  let changed = 0;
  const out = md.replace(/\r\n/g, '\n').split('\n').map((line) => {
    if (/^##\s+/.test(line)) {
      section = /^##\s+set\s+/.test(line) ? null : (byId.get(line.replace(/^##\s+/, '').split('·')[0].trim()) ?? null);
      return line;
    }
    if (!section) return line;
    const hint = /^<!--\s*([a-z][A-Za-z0-9]*):\s/.exec(line);
    if (!hint) return line;
    const def = slotsFor(kit, section.family, section.layout, section.channel).find((s) => s.name === hint[1]);
    if (!def) return line;
    const required = Boolean(def.required || def.requiredOn?.includes(section.layout));
    const next = slotComment({ ...def, required }, section.channel, material, kit);
    if (next !== line) changed += 1;
    return next;
  });
  return { md: out.join('\n'), changed };
}

export function parseCopy(md: string, items: PlanItem[], storyId: string, agent: string, kit: Kit): { specs: AssetSpec[]; errors: LineError[] } {
  const byId = new Map(items.map((i) => [i.jobId, i]));
  const specs = new Map<string, AssetSpec>();
  // "## set <name>" holds values the set's variants inherit when their own block leaves a slot empty.
  const sets = new Map<string, { slots: Record<string, string>; lines: Record<string, number> }>();
  const usedSets = new Set(items.flatMap((i) => (i.set ? [i.set] : [])));
  const errors: LineError[] = [];
  let spec: { jobId: string; slots: Record<string, string>; lines: Record<string, number> } | null = null;
  let slot: string | null = null;
  // Comments are blanked, keeping newlines so line numbers hold.
  const clean = md.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''));
  clean.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const setHead = /^##\s+set\s+(\S+)/.exec(raw);
    if (setHead) {
      const name = setHead[1];
      slot = null;
      spec = null;
      if (!usedSets.has(name)) errors.push({ line, message: `unknown set "${name}" (no asset in the accepted plan uses it)` });
      else if (sets.has(name)) errors.push({ line, message: `duplicate section for set ${name}` });
      else {
        const block = { slots: {} as Record<string, string>, lines: {} as Record<string, number> };
        sets.set(name, block);
        spec = { jobId: `set ${name}`, ...block };
      }
      return;
    }
    if (/^##\s/.test(raw)) {
      const id = raw.replace(/^##\s+/, '').split('·')[0].trim();
      const item = byId.get(id);
      slot = null;
      spec = null;
      if (!item) errors.push({ line, message: `unknown asset "${id}" (not in the accepted plan)` });
      else if (specs.has(id)) errors.push({ line, message: `duplicate section for ${id}` });
      else {
        const next: AssetSpec = {
          jobId: id, storyId, agent, family: item.family, channel: item.channel, layout: item.layout,
          size: sizeFor(kit.families[item.family], item.layout, item.channel), slots: {}, lines: {}, line,
          set: item.set,
        };
        spec = next;
        specs.set(id, next);
      }
      return;
    }
    if (!spec) return;
    const key = /^([a-z][A-Za-z0-9]*):(?:\s+(.*))?$/.exec(raw);
    if (key) {
      slot = key[1];
      if (Object.hasOwn(spec.slots, slot)) errors.push({ line, message: `${spec.jobId}: slot "${slot}" appears twice` });
      spec.slots[slot] = key[2] ?? '';
      spec.lines[slot] = line;
    } else if (slot) {
      const text = raw.replace(/^ {2}/, '');
      if (text.trim() && !spec.slots[slot]) spec.lines[slot] = line;
      spec.slots[slot] += `\n${text}`;
    } else if (raw.trim()) errors.push({ line, message: `${spec.jobId}: text outside a slot` });
  });
  for (const s of specs.values()) for (const k of Object.keys(s.slots)) s.slots[k] = s.slots[k].trim();
  for (const block of sets.values()) for (const k of Object.keys(block.slots)) block.slots[k] = block.slots[k].trim();
  // Inherit only slots the variant's own family offers; an empty slot follows the set, a written one overrides it.
  for (const s of specs.values()) {
    if (!s.set) continue;
    const sources: SlotSources = Object.fromEntries(
      Object.keys(s.slots).filter((k) => s.slots[k]).map((k) => [k, 'overridden']),
    );
    s.slotSources = sources;
    const block = sets.get(s.set);
    if (!block) continue;
    const defs = new Map(slotsFor(kit, s.family, s.layout, s.channel).map((d) => [d.name, d]));
    for (const [k, v] of Object.entries(block.slots)) {
      if (!v || !defs.has(k)) continue;
      if (!s.slots[k]) {
        s.slots[k] = v;
        s.lines[k] = block.lines[k];
        sources[k] = 'linked';
      } else if (defs.get(k)!.locked && s.slots[k] !== v) (s.lockedOverrides ??= []).push(k);
    }
  }
  for (const it of items) if (!specs.has(it.jobId)) errors.push({ line: 1, message: `missing section "## ${it.jobId} · ${it.family} · ${it.channel}"` });
  return { specs: [...specs.values()], errors };
}
