// Deterministic checks for one asset spec. BLOCK findings read as an edit list.
import { check as checkClaims } from './engine/claims.js';
import { runCritics } from './engine/critics.js';
import { normalize } from './engine/grounding.js';
import type { Material } from './source';
import { defaultImages, defaultImagesByRoles, layoutMediaGap, slotsFor, unlockedLayouts, type Kit, type SlotDef } from './kit';
import { maxLenFor, type AssetSpec } from './copy';
import { strictClaims } from './policy';
import { sanitizeMediaPosition } from './families/shared';

export type Severity = 'BLOCK' | 'REVIEW' | 'WARN';
export type Finding = { sev: Severity; jobId: string; slot: string; line: number; message: string; allowed?: string[] };

const TAG = /\s*\[\[src:[^\]]*\]\]/g;
export const stripTags = (s: string) => s.replace(TAG, '').trim();

const numberList = (material: Material, kit: Kit) => [
  ...material.numbers.map((n) => `${n.id} ${n.text}`),
  ...kit.brandSources.map((b) => `${b.id} ${b.value}`),
];

// Claims written as words slip past digit checks.
const NUMBER_WORDS = /\b(?:half|halved|halves|halving|doubl(?:e|es|ed|ing)|tripl(?:e|es|ed|ing)|quadrupl\w+|twice as|(?:a|one|two|three) (?:third|quarter)s?(?! of (?:the )?(?:day|hour|year))|[a-z]*(?:two|three|four|five|six|seven|eight|nine|ten|dozen|hundred|thousand|many)[ -]?fold|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[a-z]+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)[ -](?:percent|per cent|fold|times))\b/i;
// claims.js skips these lines, but they would still render.
const RESERVED_LINE = /^[\s>*#-]*(?:ref:|draft,\s*unapproved)/im;

// Every quoted span, even across lines, must be a verbatim part of a source quote.
function badQuotes(text: string, material: Material): string[] {
  const flat = normalize(text.replace(/`/g, '"'));
  const trim = (s: string) => s.toLowerCase().replace(/^[\s.,;:!?-]+|[\s.,;:!?-]+$/g, '');
  const spans = [...flat.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  const unquoted = flat.replace(/"[^"]*"/g, ' ');
  spans.push(...[...unquoted.matchAll(/(?<![\p{L}\p{N}])'(?=\S)(.+?)(?<=\S)'(?![\p{L}\p{N}])/gu)].map((m) => m[1]).filter((s) => /\s/.test(s)));
  if (unquoted.includes('"') || /[«»]/.test(text)) spans.push('unmatched quote mark');
  return spans.filter((s) => !trim(s) || !material.quotes.some((q) => trim(q.text).includes(trim(s))));
}

// Agency names as the story writes them.
export function storyAgencies(storyText: string): string[] {
  const re = /\b(?:[A-Z][A-Za-z'-]+ ){1,3}(?:Home Healthcare|Home Health|Home Care|Hospice)\b/g;
  return [...new Set([...storyText.matchAll(re)].map((m) => m[0].replace(/^(?:(?:At|The|And|For|With|Our) )+/, '')))];
}

// Digit groups, commas removed: "1,200+" -> "1200". Ranges give both ends.
const digitsIn = (s: string) => (s.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? []).map((d) => d.replace(/,/g, ''));

// Final punctuation (closing marks may follow it), or a closing double quote.
const SENTENCE_END = /(?:[.!?…]["”'’)*_]*|["”])$/;

// Tags are stripped on render. A tag written where the fact belongs leaves a hole in the sentence.
function lostFacts(text: string, material: Material): string[] {
  const lost: string[] = [];
  for (const m of text.matchAll(/\[\[src:([^\]]*)\]\]/g)) {
    const id = m[1].trim();
    const before = stripTags(text.slice(0, m.index).replace(TAG, ''));
    const number = material.numbers.find((n) => n.id === id);
    if (number) {
      // The sentence the tag follows must show the figure itself.
      const sentence = before.split(/(?<=[.!?]["”')]?)\s+|\n\s*\n/).at(-1) ?? '';
      const digits = digitsIn(number.value);
      const shown = digits.length
        ? digits.every((d) => digitsIn(sentence).includes(d))
        : sentence.toLowerCase().includes(number.text.toLowerCase());
      if (!shown) lost.push(`[[src:${id}]] is stripped on render and "${number.text}" is not written in its sentence`);
    } else if (material.quotes.some((q) => q.id === id)) {
      const after = text.slice(m.index + m[0].length).replace(TAG, '');
      if (!SENTENCE_END.test(before) || /^\s*\p{Ll}/u.test(after)) {
        lost.push(`[[src:${id}]] is stripped on render and could leave a gap; write the quote or paraphrase out, end the sentence, then put the tag after it`);
      }
    }
  }
  return lost;
}

// Our own provenance labels are not customer copy.
export const INTERNAL_LABEL = /lorem ipsum|\btbd\b|\btodo\b|\[(?:insert|placeholder|your)[^\]]*\]|placeholder|sample content|unofficial concept|synthetic (?:story|stories|data)|draft,?\s+unapproved|per [^.\n]{0,40}public site/i;

// Agencies named in the story own its figures (the kit lists only the brand's published customers).
const storyPeople = (material: Material, storyText: string) =>
  [...material.people, ...storyAgencies(storyText).map((a) => ({ name: a, role: `Agency, ${a}` }))];

/**
 * A KPI block is one unit: the value slot holds the figure and the label slot says whose figure it
 * is ("27%" + "…at Alder Lantern Home Health"). Judged apart, every KPI reads as an orphaned
 * number and R-NUM-05 fires on copy that is in fact scoped.
 */
export function scopeMetricValues(free: { slot: string; text: string }[]): { slot: string; text: string }[] {
  const byName = new Map(free.map((f) => [f.slot, f.text]));
  return free.map((f) => {
    const m = /^metric(\d+)Value$/.exec(f.slot);
    const label = m ? byName.get(`metric${m[1]}Label`) : undefined;
    return { slot: f.slot, text: label ? `${f.text} ${label}` : f.text };
  });
}

export function checkSpec(spec: AssetSpec, material: Material, kit: Kit, storyText = ''): Finding[] {
  const out: Finding[] = [];
  const add = (sev: Severity, slot: string, message: string, allowed?: string[]) =>
    out.push({ sev, jobId: spec.jobId, slot, line: spec.lines[slot] ?? spec.line, message, ...(allowed ? { allowed } : {}) });
  // Claim grounding is advice unless strict: the user owns what the source says.
  const claim = (sev: Severity): Severity => (sev === 'BLOCK' && !strictClaims() ? 'WARN' : sev);
  const defs = new Map<string, SlotDef>(slotsFor(kit, spec.family, spec.layout, spec.channel).map((d) => [d.name, d]));

  // A layout only renders with the media it declares. Plans and layout switches refuse one that
  // cannot be filled, so reaching here means the kit lost that media after the plan was accepted.
  const mediaGap = layoutMediaGap(kit, spec.family, spec.layout);
  if (mediaGap) {
    add(
      'BLOCK',
      'layout',
      `layout "${spec.layout}" needs a ${mediaGap.join(' and ')} image in assets/defaults/ · add one, or switch to ${unlockedLayouts(kit, spec.family).join(', ')}`,
      unlockedLayouts(kit, spec.family),
    );
  }

  for (const [name, value] of Object.entries(spec.slots)) {
    if (!defs.has(name) && value) add('BLOCK', name, `unknown slot "${name}" · slots here: ${[...defs.keys()].join(', ')}`);
  }

  for (const slot of spec.lockedOverrides ?? []) {
    add('BLOCK', slot, `"${slot}" is locked by the kit; this set's value applies, so remove the override`);
  }

  const free: { slot: string; text: string }[] = [];
  const knownDigits = new Set([
    ...material.numbers.flatMap((n) => [...digitsIn(n.value), ...digitsIn(n.text)]),
    ...kit.brandSources.flatMap((b) => digitsIn(b.value)),
  ]);

  for (const def of defs.values()) {
    const value = spec.slots[def.name] ?? '';
    if (!value) {
      if (def.required || def.requiredOn?.includes(spec.layout)) add('BLOCK', def.name, 'required slot is empty');
      continue;
    }
    const max = maxLenFor(def, spec.channel);
    const length = stripTags(value).length;
    if (max && length > max) add('BLOCK', def.name, `${length} chars, limit ${max}`);
    if (def.kind === 'quote-id' && !material.quotes.some((q) => q.id === value)) {
      add('BLOCK', def.name, 'takes a quote ID only, never quote text', material.quotes.map((q) => `${q.id} "${q.text}"`));
    } else if (def.kind === 'number-id' && !material.numbers.some((n) => n.id === value)) {
      add('BLOCK', def.name, `"${value}" is not a source number ID`, material.numbers.map((n) => `${n.id} ${n.text}`));
    } else if (def.kind === 'brand-stat' && !kit.brandSources.some((b) => b.id === value)) {
      add('BLOCK', def.name, `"${value}" is not a brand source ID`, kit.brandSources.map((b) => `${b.id} ${b.value}`));
    } else if (def.kind === 'url') {
      // Match allowed base URL (origin + pathname, normalizing trailing slash & optional www.) and permit utm_* query params only.
      const matchAllowedUrl = (candidate: string, allowed: string): boolean => {
        try {
          const c = new URL(candidate);
          const a = new URL(allowed);
          const normHost = (h: string) => h.replace(/^www\./i, '').toLowerCase();
          const normPath = (p: string) => p.replace(/\/$/, '');
          if (c.protocol !== a.protocol || normHost(c.hostname) !== normHost(a.hostname) || normPath(c.pathname) !== normPath(a.pathname)) {
            return false;
          }
          for (const key of c.searchParams.keys()) {
            if (!/^utm_[a-z0-9_]+$/i.test(key)) return false;
          }
          return true;
        } catch {
          return false;
        }
      };
      const ok = [...kit.claims.allowedUrls, ...material.urls].some((u) => matchAllowedUrl(value, u));
      if (!ok) add('BLOCK', def.name, 'URL is not allowed (only allowed base URLs with optional utm_* parameters)', [...kit.claims.allowedUrls, ...material.urls]);
    } else if (def.kind === 'image') {
      const roles = def.mediaRoles?.length ? def.mediaRoles : null;
      const allowedKeys = Object.keys(roles ? defaultImagesByRoles(kit, roles) : defaultImages(kit)).map((k) => `default:${k}`);
      if (!allowedKeys.includes(value)) {
        // With roles declared there is no fallback: a hero slot must not accept a partner logo or
        // a gradient plate just because the kit has no photo in the role it asked for.
        const hint = roles
          ? allowedKeys.length
            ? `"${value}" does not match allowed media roles (${roles.join(', ')})`
            : `no default image matches the allowed media roles (${roles.join(', ')}) · add one to assets/defaults/`
          : `"${value}" is not a default image`;
        add('BLOCK', def.name, hint, allowedKeys);
      }
    } else if (def.kind === 'media-position') {
      // A focal point like "50% 30%" is coordinates, not prose: validating it as copy would read
      // the percentages as unsourced claims.
      if (!sanitizeMediaPosition(value)) {
        add('BLOCK', def.name, `"${value}" is not a focal point · use two percentages, e.g. "50% 30%"`);
      }
    } else if (def.kind === 'enum') {
      const allowed = def.values ?? [];
      if (allowed.length && !allowed.includes(value)) {
        add('BLOCK', def.name, `"${value}" is not allowed · options: ${allowed.join(', ')}`, allowed);
      }
    } else if (def.kind === 'free') {
      free.push({ slot: def.name, text: value });
    }
  }

  for (const { slot, text } of free) {
    const body = stripTags(text).replace(/https?:\/\/\S+/g, ' ');
    for (const token of body.match(/\d+(?:,\d{3})*(?:\.\d+)?\+?\s?%?/g) ?? []) {
      const [digits] = digitsIn(token);
      if (!knownDigits.has(digits)) add(claim('BLOCK'), slot, `"${token.trim()}" not in source`, numberList(material, kit));
    }
    for (const q of badQuotes(body, material)) {
      add(claim('BLOCK'), slot, `quoted text is not verbatim from a source quote: "${q}"`, material.quotes.map((k) => `${k.id} "${k.text}"`));
    }
    for (const message of lostFacts(text, material)) add(claim('BLOCK'), slot, message);
    const label = INTERNAL_LABEL.exec(normalize(body));
    if (label) add('BLOCK', slot, `"${label[0]}" is an internal label; write customer-facing copy only`);
    if (RESERVED_LINE.test(text)) add('BLOCK', slot, 'lines starting "Ref:" or "Draft, unapproved" are reserved; remove them');
    const words = NUMBER_WORDS.exec(normalize(body.replace(/"[^"]*"/g, ' ')));
    if (words) add(claim('BLOCK'), slot, `"${words[0]}" is a figure in words; cite a source number instead`, numberList(material, kit));
    for (const p of kit.rules.patterns) {
      if (new RegExp(p.pattern, p.flags ?? 'i').test(body)) add('BLOCK', slot, `banned claim: ${p.label}`);
    }
  }

  const checked = scopeMetricValues(free);
  const draft = checked.map((f) => f.text).join('\n\n');
  const facts = { story: material.storyId, numbers: material.numbers, quotes: material.quotes, people: material.people, urls: material.urls };
  const people = storyPeople(material, storyText);
  const slotOf = (sentence: string) => {
    const flat = (s: string) => s.replace(/\*\*|__|`|^\s*(?:#{1,6}|>|[-*]|\d+[.)])\s+/g, '').replace(/\s+/g, ' ').trim();
    const needle = flat(sentence);
    return checked.find((f) => f.text.split('\n').map(flat).join(' ').includes(needle))?.slot ?? free[0]?.slot ?? '';
  };
  for (const f of checkClaims(draft, facts, [], people, { allowedUrls: material.urls, brand: kit.claims }) as any[]) {
    const slot = slotOf(f.sentence);
    const needsIds = /^R-(?:SRC|NUM-0[13]|QUO)/.test(f.rule);
    add(claim(f.sev), slot, `${f.rule}: ${f.plain} ("${stripTags(f.sentence)}")`, needsIds ? numberList(material, kit) : undefined);
  }
  const critics = runCritics(draft, { facts, people, allowedUrls: material.urls, skipClaims: true, brand: kit.claims }) as { findings: any[] };
  for (const f of critics.findings) add(f.sev, slotOf(f.sentence), `${f.rule}: ${f.plain}`);

  return out;
}

export function formatFindings(findings: Finding[]): string {
  return findings.map((f) => {
    const sev = f.sev === 'BLOCK' ? '' : `${f.sev} `;
    const allowed = f.allowed?.length ? ` · allowed: ${f.allowed.join(', ')}` : '';
    return `${sev}copy.md:${f.line} ${f.slot}: ${f.message}${allowed}`;
  }).join('\n');
}
