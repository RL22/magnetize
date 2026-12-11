// Switching an asset's layout variant rewrites its copy.md section, because each layout
// declares its own slots. Values carry across by name, values the new layout does not
// render are kept in a stash comment (so switching back restores them), and factual slots
// (quote / number / brand stat / url) seed from the story material. Prose slots are never
// invented: if a required one cannot be filled, the caller refuses the switch and the
// asset keeps its working preview.
import type { SlotDef } from './kit';
import type { Material } from './source';

export type RetargetInput = {
  md: string;
  jobId: string;
  layout: string;
  slotDefs: SlotDef[];
  material: Pick<Material, 'numbers' | 'quotes'> & { urls?: string[] };
  /** Values the job's `## set <name>` block supplies; checked but never written into the variant. */
  inherited?: Record<string, string>;
  brandStatIds?: string[];
  /** Kit default image keys. An image slot seeds default:<key> so a layout click can render. */
  defaultImages?: Record<string, string>;
};

export type RetargetResult = {
  md: string;
  carried: string[];
  restored: string[];
  seeded: string[];
  stashed: Record<string, string>;
  missingRequired: string[];
};

const HEADING = /^##\s+/;
const SET_HEADING = /^##\s+set\s+/;
const SLOT_LINE = /^([a-z][A-Za-z0-9]*):(?:\s+(.*))?$/;

function isJobHeading(line: string, jobId: string): boolean {
  if (!HEADING.test(line) || SET_HEADING.test(line)) return false;
  return line.replace(/^##\s+/, '').split('·')[0].trim() === jobId;
}

export function readSetSlots(md: string, setName: string | undefined | null): Record<string, string> {
  if (!setName) return {};
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => new RegExp(`^##\\s+set\\s+${setName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`).test(l));
  if (start === -1) return {};
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (HEADING.test(lines[i])) { end = i; break; }
  return readSlots(lines.slice(start + 1, end));
}

function readSlots(lines: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  let key: string | null = null;
  for (const raw of lines) {
    if (/^\s*<!--/.test(raw)) continue;
    const match = SLOT_LINE.exec(raw);
    if (match) {
      key = match[1];
      out[key] = match[2] ?? '';
      continue;
    }
    if (key) out[key] = `${out[key]}\n${raw.replace(/^ {2}/, '')}`;
  }
  for (const name of Object.keys(out)) out[name] = out[name].trim();
  return out;
}

function readStash(body: string): Record<string, string> {
  for (const line of body.split('\n')) {
    if (!line.includes('layout-switch:') || !line.includes('stash ')) continue;
    const from = line.indexOf('{');
    const to = line.lastIndexOf('}');
    if (from === -1 || to <= from) continue;
    try {
      const parsed = JSON.parse(line.slice(from, to + 1));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const values: Record<string, string> = {};
      for (const [name, value] of Object.entries(parsed)) if (typeof value === 'string' && value.trim()) values[name] = value;
      return values;
    } catch {
      return {};
    }
  }
  return {};
}

/** Facts can be looked up; prose cannot. Only the former are seeded. */
function imageKey(def: SlotDef, images: Record<string, string>): string {
  const keys = Object.keys(images);
  if (!keys.length) return '';
  const prefer = (pred: (key: string) => boolean) => keys.find(pred);
  const avatar = /avatar/i.test(def.name);
  const key = avatar
    ? prefer((k) => /avatar/i.test(k)) ?? prefer((k) => k.startsWith('lifestyle-')) ?? keys[0]
    : prefer((k) => k.startsWith('product-')) ?? prefer((k) => k.startsWith('lifestyle-')) ?? keys[0];
  return key ? 'default:' + key : '';
}

function seedFor(
  def: SlotDef,
  material: RetargetInput['material'],
  brandStatIds: string[],
  images: Record<string, string>,
): string {
  if (def.kind === 'quote-id') return material.quotes[0]?.id ?? '';
  if (def.kind === 'number-id') {
    const indexed = /^stat(\d)$/.exec(def.name);
    const fallback = material.numbers[0]?.id ?? '';
    if (!indexed) return fallback;
    return (material.numbers[Number(indexed[1]) - 1] ?? material.numbers[0])?.id ?? '';
  }
  if (def.kind === 'brand-stat') return brandStatIds[0] ?? '';
  if (def.kind === 'url') return material.urls?.[0] ?? '';
  if (def.kind === 'image') return imageKey(def, images);
  return '';
}

function formatSlot(name: string, value: string): string[] {
  const normalized = value.replace(/\r\n/g, '\n').trim();
  if (!normalized.includes('\n')) return [`${name}: ${normalized}`.trimEnd()];
  const [first, ...rest] = normalized.split('\n');
  return [`${name}: ${first}`.trimEnd(), ...rest.map((line) => (line ? `  ${line}` : '  '))];
}

const escapeStash = (json: string) => json.replace(/</g, '\\u003c');

export function retargetCopySection(input: RetargetInput): RetargetResult {
  const { jobId, layout, slotDefs, material } = input;
  const md = input.md.replace(/\r\n/g, '\n');
  const lines = md.split('\n');

  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (start === -1) {
      if (isJobHeading(lines[i], jobId)) start = i;
    } else if (HEADING.test(lines[i])) {
      end = i;
      break;
    }
  }
  if (start === -1) throw new Error(`copy.md has no section for ${jobId}`);

  const heading = lines[start];
  const bodyLines = lines.slice(start + 1, end);
  const body = bodyLines.join('\n');
  const previous = readSlots(bodyLines);
  const stash = readStash(body);
  const pool: Record<string, string> = { ...stash };
  for (const [name, value] of Object.entries(previous)) if (value) pool[name] = value;

  // The first comment carries the layout and the reviewer-facing angle.
  const commentIndex = bodyLines.findIndex((l) => /^\s*<!--\s*layout\b/.test(l));
  const angle = commentIndex >= 0 ? (/angle:\s*(.*?)\s*-->$/.exec(bodyLines[commentIndex].trim())?.[1] ?? '') : '';
  const previousLayout = commentIndex >= 0 ? (/^<!--\s*layout\s+([a-z0-9-]+)/.exec(bodyLines[commentIndex].trim())?.[1] ?? '') : '';

  const names = new Set(slotDefs.map((def) => def.name));
  const carried: string[] = [];
  const restored: string[] = [];
  const seeded: string[] = [];
  const values: Record<string, string> = {};

  for (const def of slotDefs) {
    // A fit chosen for one picture does not transfer to the next layout's picture: carrying
    // `cover` from a photo onto product-stat would crop the product. Let the rule re-decide.
    if (def.name === 'mediaFit') continue;
    const prior = previous[def.name]?.trim() ? previous[def.name] : '';
    if (prior) {
      values[def.name] = prior;
      carried.push(def.name);
      continue;
    }
    if (stash[def.name]?.trim()) {
      values[def.name] = stash[def.name];
      restored.push(def.name);
      continue;
    }
    const seed = seedFor(def, material, input.brandStatIds ?? [], input.defaultImages ?? {});
    if (seed) {
      values[def.name] = seed;
      seeded.push(def.name);
      continue;
    }
    values[def.name] = '';
  }

  const stashed: Record<string, string> = {};
  for (const [name, value] of Object.entries(pool)) {
    if (names.has(name) || !value.trim()) continue;
    stashed[name] = value;
  }

  const inherited = input.inherited ?? {};
  const missingRequired = slotDefs
    .filter(
      (def) =>
        (def.required || def.requiredOn?.includes(layout)) &&
        !(values[def.name] ?? '').trim() &&
        !(inherited[def.name] ?? '').trim(),
    )
    .map((def) => def.name);

  const block: string[] = [heading];
  const comment = angle
    ? `<!-- layout ${layout} · angle: ${angle} -->`
    : `<!-- layout ${layout} -->`;
  block.push(comment);
  const stashNames = Object.keys(stashed);
  if (stashNames.length) {
    const payload = JSON.stringify(Object.fromEntries(stashNames.map((n) => [n, stashed[n]])));
    const from = previousLayout && previousLayout !== layout ? ` from ${previousLayout}` : '';
    block.push(`<!-- layout-switch:${from} · stash ${escapeStash(payload)} -->`);
  }
  for (const def of slotDefs) block.push(...formatSlot(def.name, values[def.name] ?? ''));
  block.push('');

  return {
    md: [...lines.slice(0, start), ...block, ...lines.slice(end)].join('\n'),
    carried,
    restored,
    seeded,
    stashed,
    missingRequired,
  };
}