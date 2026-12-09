// Claims checker. Brand facts (owners, agencies, links, scoped figures) come from the kit: opts.brand.
// Pure code: no I/O, no network, no model.
//
//   check(draftText, facts, knownIssues, people, opts?) -> findings[]
//
// Finding = { rule, sev: 'BLOCK'|'REVIEW'|'WARN', sentence, ids, issueIds, message, plain }
//   message: technical detail with the rule id. plain: one line for a non-technical reviewer.
// The ack key used by review.js is `${rule}|${sentence}`, so this module emits at most one finding
// per (rule, severity, sentence).
//
// Regexes are kept narrow to limit false positives. Judgement calls are marked "DECISION".
//
// Source tag syntax: [[src:ID]] after the final punctuation of a sentence.
// Lines starting "Ref:" (register ids such as I-02) and the footer line are never scanned for numbers.

// ---------------------------------------------------------------------------------------------
// Rule metadata
// ---------------------------------------------------------------------------------------------

const RULE_TABLE = [
  ['R-SRC-01', 'BLOCK', 'A sentence with a number, a quote or a claim verb carries a source tag'],
  ['R-SRC-02', 'BLOCK', 'A number matches the value but not the unit of its tagged row'],
  ['R-SRC-03', 'REVIEW', 'A tagged figure (or the wording) is part of a known inconsistency'],
  ['R-SRC-04', 'BLOCK', 'A tag id does not exist, or a quote id is used for a number'],
  ['R-SRC-05', 'BLOCK', 'An orphan claim (no source on the site) is asserted'],
  ['R-NUM-01', 'BLOCK', 'Every number comes from a tagged source row; none are computed'],
  ['R-NUM-02', 'BLOCK', 'Percent uses the % sign and has a noun'],
  ['R-NUM-03', 'BLOCK', 'Qualifiers (<, >, roughly, +, ~) survive'],
  ['R-NUM-04', 'REVIEW', 'A time change shows before and after, or the source percent'],
  ['R-NUM-05', 'BLOCK', 'A stat names its owner in the same sentence (REVIEW when the cohort is dropped)'],
  ['R-NUM-06', 'BLOCK', 'No unqualified universals'],
  ['R-NUM-07', 'BLOCK', 'No promise to the reader'],
  ['R-NUM-08', 'REVIEW', 'No typical, average or portfolio framing'],
  ['R-NUM-09', 'BLOCK', 'A scoped figure (kit rule) appears only with its owner'],
  ['R-NUM-10', 'WARN', 'Superlatives need a source'],
  ['R-NUM-11', 'WARN', 'Freshness words in evergreen copy'],
  ['R-QUO-01', 'BLOCK', 'A quoted span is verbatim from the tagged source quote'],
  ['R-QUO-02', 'BLOCK', 'A quote is attributed with the exact name and role'],
  ['R-QUO-03', 'BLOCK', 'No quote marks around text that is not in the sources'],
  ['R-QUO-04', 'REVIEW', 'A quote variant from a conflict pair must use the story-page text'],
  ['R-PER-01', 'BLOCK', 'Names and roles match the people table'],
  ['R-PER-02', 'BLOCK', 'No invented people or agencies'],
  ['R-URL-01', 'BLOCK', 'Every URL is on the allowed list'],
  ['R-COM-01', 'BLOCK', 'No false compliance or certification wording'],
  ['R-COM-02', 'REVIEW', 'Reimbursement promises'],
  ['R-COM-03', 'BLOCK', 'Does not imply replacing clinicians, coders or QA, or diagnosing'],
  ['R-LBL-01', 'WARN', 'Illustrative numbers carry a label'],
  ['R-LBL-02', 'WARN', 'Composite or synthetic scenes are labeled'],
];

export const RULES = RULE_TABLE.map(([id, sev, title]) => ({ id, sev, title }));

// ---------------------------------------------------------------------------------------------
// Regex library (JS ports of claim-rules.md section 6)
// ---------------------------------------------------------------------------------------------

const TAG_G = /\[\[src:([^\]]*)\]\]/g;
const SRC_TAG_START = '[[src:';

const QWORDS = 'roughly|about|approximately|over|under|nearly|almost|up to|at least|more than|less than';
const UNIT_SRC =
  '%|percent|per cent|pct|x|million|min(?:ute)?s?|hours?|hrs?|days?|weeks?|months?|years?|visits?|patients?|clinicians?|agencies|points?';
// A number with optional qualifier, currency, decimals, range, trailing plus and unit.
const NUM_SRC =
  String.raw`(?<![\w.$-])(?:(?<q>[<>~≈≥≤+]|(?:${QWORDS})\s)\s?)?(?<cur>\$)?(?<val>\d{1,3}(?:,\d{3})+|\d+)(?:\.(?<dec>\d+))?` +
  String.raw`(?:\s?[-–]\s?(?<rng>\d+(?:\.\d+)?))?(?<plus>\+)?(?:[\s-]?(?<unit>${UNIT_SRC})(?!\w))?(?!\w)`;

const WORD_NUMS = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, twenty: 20, thirty: 30, fifty: 50, hundred: 100, thousand: 1000,
};
// Number word plus a unit word ("four-week", "eight clinicians"). "one" is left out: too many
// non-numeric uses ("one clinician at a time").
const NUMWORD_SRC = String.raw`(?<![\w.-])(?:(?<q>${QWORDS})\s)?(?<w>${Object.keys(WORD_NUMS).join('|')})(?:\s+|-)(?<unit>percent|min(?:ute)?s?|hours?|days?|weeks?|months?|years?|visits?|patients?|clinicians?|agencies|points?)(?!\w)`;

const PERCENT_WORD = /\b\d+(?:\.\d+)?\s?(?:percent|per cent|pct)\b/i;
const BARE_NUM_BEFORE_CHANGE = /\b\d+(?:\.\d+)?\s+(?:reduction|decrease|increase|savings|improvement|boost|lift)\b/i;
// 100% is handled outside the \b group (a trailing \b after % never matches before a space).
const UNIVERSAL =
  /\b(?:always|never|guarantee[sd]?|every (?:agency|clinician|nurse)|all agencies|everyone|zero (?:errors|defects)|no errors|eliminates?|instantly)\b|(?<![\w.])100\s?%/i;
// DECISION: narrowed from the spec: bare "leading" and "best practice(s)" are not superlatives.
const SUPERLATIVE =
  /\b(?:best(?! practices?\b)|industry-leading|market-leading|(?<!\w)#1|number one|most accurate|most comprehensive|largest|fastest|only (?:tool|platform|solution)|leading (?:provider|platform|solution|vendor|tool))\b/i;
const PROMISE = /\byou(?:'ll| will| can expect| should expect)\b[^.!?]{0,60}\b\d/i;
const PORTFOLIO =
  /\b(?:typical(?:ly)?|on average|most (?:agencies|customers)|(?:agencies|customers|clinicians) (?:save|see|typically))\b/i;
const FRESHNESS = /\b(?:a few days ago|last week|yesterday|today|this week|just announced|recently|breaking)\b/i;
const QUOTE_SPAN = /“([^”]{15,})”|"([^"\n]{15,})"/g;
const PERSON_ROLE =
  /\b(?<name>[A-Z][a-z'-]+(?:\s[A-Z]\.)?\s[A-Z][a-z'-]+),\s(?<role>(?:CEO|CFO|COO|CTO|VP|SVP|Vice President|Chief|Director|Registered Nurse|RN|LVN|Licensed Vocational Nurse|Physical Therapist|PT|Clinical Director|Owner|Administrator)[^,;.\n]*)/g;
const PATIENT_NAMED =
  /\b(?:[Pp]atient|[Rr]esident|[Cc]lient)\s(?:named|called|Mr\.?|Mrs\.?|Ms\.?)\s*[A-Z][a-z]+|\b[A-Z][a-z]+,\s(?:a|an)\s\d{2}[- ]year[- ]old\b/;
const COMPLIANCE_FALSE =
  /\b(?:HIPAA[- ](?:certified|approved|guaranteed)|CMS[- ](?:approved|certified)|audit[- ]proof|guarantees? (?:compliance|reimbursement|accuracy)|zero compliance risk|SOC ?2|HITRUST)\b/i;
const REIMB = /\b(?:maximi[sz]e[sd]?|boost(?:s|ing)?|optimi[sz]e[sd]?)\s(?:your\s)?(?:reimbursement|revenue|coding)\b/i;
const URL_RE = /https?:\/\/[^\s)\]>"]+|\bwww\.[^\s)\]>"]+/gi;
// Claim verb tied to a measure noun (R-SRC-01 "claim verb").
const CLAIM_VERB =
  /\b(?:cut|cuts|reduc(?:e|es|ed|tion)|saves?|saved|saving|increas(?:e|es|ed)|boost(?:s|ed)?|doubled|dropped|shrank|slash(?:ed|es))\b[^.!?]{0,40}\b(?:time|hours|minutes|documentation|notes|workload|revenue|visits|turnover|backlog|errors)\b/i;
const CHANGE_VERB =
  /\b(?:cut|cuts|reduc\w+|sav(?:e|es|ed|ing)|dropp?(?:ed|s)?|slash\w*|shrank|shorten\w*|down to)\b|\bfrom\b[^.!?]{0,60}\bto\b/i;
// DECISION for R-LBL-02: a "named fictional person" is a first name introduced as a clinician
// ("Meet Maria", "Maria, a nurse", "a nurse named Maria") who is not in the people table.
const FICTIONAL_A = /\b(?:[Mm]eet)\s+([A-Z][a-z]+)\b/;
const FICTIONAL_B = /\b([A-Z][a-z]+),\s+an?\s+(?:home health\s+)?(?:nurse|clinician|physical therapist|therapist|aide)\b/;
const FICTIONAL_C = /\b(?:nurse|clinician|therapist|aide|RN|PT)\s+(?:named|called)\s+([A-Z][a-z]+)\b/;

const FOOTER_RE = /^\s*draft,\s*unapproved,\s*unofficial concept\b/i;
const REF_RE = /^\s*ref:/i;
const AGENCY_STOP = new Set(
  'at in for the our with when how why a an of on by and but as if this that these those every many most some to from book see read meet watch ask'.split(' '),
);
// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

// Everything brand-specific. All lists default to empty, which is the strictest reading.
function brandOf(raw) {
  const b = raw ?? {};
  const products = [...(b.productNames ?? []), 'the AI', 'AI'].map(esc).join('|');
  return {
    name: b.name ?? 'the brand',
    ownerLabel: b.ownerLabel ?? 'the source',
    owners: b.owners ?? [],
    agencies: b.agencies ?? [],
    allowedUrls: b.allowedUrls ?? [],
    allowedEmails: (b.allowedEmails ?? []).map((e) => e.toLowerCase()),
    allowedUrlContains: b.allowedUrlContains ?? [],
    illustrativeIds: b.illustrativeIds ?? [],
    scopedFigures: (b.scopedFigures ?? []).map((f) => ({ ...f, find: new RegExp(f.pattern, 'i'), ok: new RegExp(f.unless, 'i') })),
    replaceRe: new RegExp(
      String.raw`\b(?:replac(?:e[sd]?|ing)|eliminates?|no longer needs?)\s(?:your\s)?(?:clinicians?|nurses?|coders?|staff|QA)\b|\b(?:${products})\s+(?:can\s+)?diagnos(?:e|es|ing)\b`, 'i'),
  };
}

function plainChars(s) {
  return String(s ?? '')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/\u00a0/g, ' ');
}

function esc(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Normalization for quote comparison: lowercase, straight quotes, one dash, collapsed spaces.
function normQuote(s) {
  return plainChars(s)
    .replace(/[–—―−]/g, '-')
    .replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
}

function canonUnit(u) {
  const s = String(u ?? '').toLowerCase().trim();
  if (!s) return '';
  if (s === '%' || s === 'percent' || s === 'per cent' || s === 'pct') return '%';
  if (/^min/.test(s)) return 'minute';
  if (/^(?:hours?|hrs?)$/.test(s)) return 'hour';
  if (s === 'agencies') return 'agency';
  if (s === 'x') return 'x';
  return s.replace(/s$/, '');
}

function qClass(q, plus) {
  const s = String(q ?? '').trim().toLowerCase();
  if (['<', '≤', 'under', 'less than', 'up to'].includes(s)) return 'lt';
  if (['>', '≥', 'over', 'more than', 'at least'].includes(s)) return 'gt';
  if (['~', '≈', 'roughly', 'about', 'approximately', 'nearly', 'almost'].includes(s)) return 'approx';
  if (s === '+') return 'plus';
  if (plus) return 'plus';
  return '';
}

const isYear = (t) => /^(?:19|20)\d\d$/.test(t.num) && !t.unit && !t.q && !t.rng;

// Numeric tokens in a piece of text: {raw, num, rng, unit, q}.
function tokenize(text) {
  const t = plainChars(text);
  const out = [];
  for (const m of t.matchAll(new RegExp(NUM_SRC, 'gi'))) {
    const g = m.groups;
    out.push({
      raw: m[0].trim(),
      num: g.val.replace(/,/g, '') + (g.dec ? `.${g.dec}` : ''),
      rng: g.rng || null,
      unit: canonUnit(g.unit),
      q: qClass(g.q, g.plus),
    });
  }
  for (const m of t.matchAll(new RegExp(NUMWORD_SRC, 'gi'))) {
    const g = m.groups;
    out.push({
      raw: m[0].trim(),
      num: String(WORD_NUMS[g.w.toLowerCase()]),
      rng: null,
      unit: canonUnit(g.unit),
      q: qClass(g.q, false),
    });
  }
  return out;
}

const sameNum = (a, b) => a.num === b.num && (a.rng || '') === (b.rng || '');
const unitCompat = (a, b) => !a.unit || !b.unit || a.unit === b.unit;

// Numeric tuples a fact row allows. Real facts.json rows carry one number each
// (value '90', unit 'minutes', qualifier 'roughly', text 'roughly 90 minutes'); register-style
// rows may hold several in `value` ("90 minutes -> <45 minutes"). Context is only a fallback.
function rowTokens(row) {
  const toks = [];
  const valueStr = String(row.value ?? '').trim();
  if (valueStr) {
    const vt = tokenize(valueStr);
    for (const t of vt) {
      if (!t.unit && row.unit) t.unit = canonUnit(row.unit);
      if (!t.q && row.qualifier) t.q = qClass(row.qualifier, false);
      toks.push(t);
    }
  }
  if (typeof row.text === 'string') toks.push(...tokenize(row.text));
  if (toks.length === 0 && typeof row.context === 'string') toks.push(...tokenize(row.context));
  return toks;
}

function wordSet(s) {
  const stop = new Set(['even', 'only', 'the', 'and', 'for', 'with', 'all']);
  return new Set(
    plainChars(s)
      .toLowerCase()
      .replace(/[^a-z0-9% ]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !stop.has(w))
      .map((w) => w.replace(/s$/, '')),
  );
}

function cohortMentioned(cohort, sentence) {
  const need = wordSet(cohort);
  if (need.size === 0) return true;
  const have = wordSet(sentence);
  for (const w of need) if (!have.has(w)) return false;
  return true;
}

function stripMd(line) {
  return line
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*>\s+/, '')
    .replace(/^\s*[-*]\s+/, '')
    .replace(/^\s*\d+[.)]\s+/, '') // list numerals are not claims
    .replace(/\*\*|__|`/g, '')
    .trim();
}

// ---------------------------------------------------------------------------------------------
// Sentence splitting. Tags stay with the sentence they follow. Quotes are not split inside.
// ---------------------------------------------------------------------------------------------

// Returns the index just after the sentence (including trailing tags), or -1 if there is no
// boundary at `pos` (pos is the index right after terminal punctuation).
function boundaryEnd(line, pos) {
  const n = line.length;
  let p = pos;
  let sawGap = false;
  while (p < n && /[)\]]/.test(line[p])) p++;
  while (p < n) {
    while (p < n && /\s/.test(line[p])) {
      p++;
      sawGap = true;
    }
    if (line.startsWith(SRC_TAG_START, p)) {
      const close = line.indexOf(']]', p);
      if (close < 0) break;
      p = close + 2;
      sawGap = true;
    } else break;
  }
  if (p >= n) return n;
  if (!sawGap) return -1; // "1.3%", "p.m.)"
  const c = line[p];
  if (/[-–—]/.test(c) && /\s/.test(line[p + 1] ?? ' ')) return -1; // attribution dash
  if (/[a-z]/.test(c)) return -1; // lowercase continues the sentence
  return p;
}

function splitSentences(line) {
  const out = [];
  const n = line.length;
  let start = 0;
  let curly = false;
  let straight = false;
  let i = 0;
  const push = (end) => {
    const s = line.slice(start, end).trim();
    if (s) out.push(s);
    start = end;
  };
  while (i < n) {
    const ch = line[i];
    let closedQuote = false;
    if (ch === '“') curly = true;
    else if (ch === '”') {
      curly = false;
      closedQuote = true;
    } else if (ch === '"' && !curly) {
      if (straight) {
        straight = false;
        closedQuote = true;
      } else straight = true;
    } else if (!curly && !straight && /[.!?]/.test(ch)) {
      let j = i;
      while (j + 1 < n && /[.!?]/.test(line[j + 1])) j++;
      let skip = false;
      if (ch === '.') {
        const before = line.slice(start, i);
        const w = (/([A-Za-z.]+)$/.exec(before) || [])[1] || '';
        const lw = w.toLowerCase();
        if (['mr', 'mrs', 'ms', 'dr', 'st', 'vs', 'inc', 'approx', 'e.g', 'i.e'].includes(lw)) skip = true;
        else if (/^[A-Za-z]$/.test(w)) skip = true; // initials such as "Rita S."
      }
      if (!skip) {
        const end = boundaryEnd(line, j + 1);
        if (end >= 0) {
          push(end);
          i = end;
          continue;
        }
      }
      i = j;
    }
    if (closedQuote && i > 0 && /[.!?]/.test(line[i - 1])) {
      const end = boundaryEnd(line, i + 1);
      if (end >= 0) {
        push(end);
        i = end;
        continue;
      }
    }
    i++;
  }
  push(n);
  return out;
}

function parseUnits(draft) {
  const lines = String(draft ?? '').replace(/\r\n?/g, '\n').split('\n');
  const units = [];
  const paragraphs = [];
  let para = 0;
  let sawLine = false;
  for (const line of lines) {
    if (!line.trim()) {
      if (sawLine) para++;
      sawLine = false;
      continue;
    }
    sawLine = true;
    if (FOOTER_RE.test(line)) continue;
    const stripped = stripMd(line);
    paragraphs[para] = paragraphs[para] === undefined ? stripped : `${paragraphs[para]}\n${stripped}`;
    const isRef = REF_RE.test(line);
    for (const s of splitSentences(stripped)) units.push({ text: s, para, ref: isRef });
  }
  return { units, paragraphs };
}

function findSpans(text) {
  const spans = [];
  for (const m of text.matchAll(new RegExp(QUOTE_SPAN.source, 'g'))) {
    spans.push({ full: m[0], inner: m[1] ?? m[2], index: m.index });
  }
  return spans;
}

// Pieces of a quoted span split on ellipses; each at least 5 characters, edge punctuation trimmed.
function quotePieces(inner) {
  return normQuote(inner)
    .split(/\[\.\.\.\]|\.\.\.|\. \. \./)
    .map((p) => p.replace(/^[\s.,;:!?-]+|[\s.,;:!?-]+$/g, ''))
    .filter((p) => p.length >= 5);
}

function pieceInQuote(pieces, qtext) {
  const q = normQuote(qtext);
  return pieces.every((p) => q.includes(p));
}

function roleMatches(published, found) {
  const a = normQuote(published);
  const b = normQuote(found);
  return a === b || a.startsWith(`${b},`);
}

// ---------------------------------------------------------------------------------------------
// Context built once per check() call
// ---------------------------------------------------------------------------------------------

function buildContext(facts, knownIssues, people, opts) {
  const brand = brandOf(opts && opts.brand);
  const f = facts && typeof facts === 'object' ? facts : {};
  const numbers = Array.isArray(f.numbers) ? f.numbers : [];
  const quotes = Array.isArray(f.quotes) ? f.quotes : [];
  const numById = new Map(numbers.filter((r) => r && r.id).map((r) => [r.id, r]));
  const quoteById = new Map(quotes.filter((r) => r && r.id).map((r) => [r.id, r]));
  const rowTok = new Map();
  for (const [id, row] of numById) rowTok.set(id, rowTokens(row));

  const peopleAll = [
    ...(Array.isArray(people) ? people : []),
    ...(Array.isArray(f.people) ? f.people : []),
  ].filter((p) => p && typeof p.name === 'string' && p.name);

  // A brand's own published figure is owned by the brand: "Northstar has facilitated $500 million"
  // names its owner. Onboarded kits ship owners: [] because nobody can know customer names at
  // onboarding, so without this a vendor's own metrics were unsatisfiable under R-NUM-05.
  const ownerNames = new Set(brand.owners);
  if (brand.name && brand.name !== 'the brand') ownerNames.add(brand.name);
  // The rule tells writers to name "the customer" — so a kit whose ownerLabel is exactly that must
  // accept it. Onboarded kits ship no owners list, which made R-NUM-05 unsatisfiable for them.
  const labelWords = String(brand.ownerLabel ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'our', 'your', 'source'].includes(w));
  if (labelWords.length === 1) ownerNames.add(labelWords[0]);
  for (const p of peopleAll) {
    if (/\./.test(p.name) || / from /.test(p.name)) continue;
    for (const nm of p.name.split(/\s+and\s+/)) {
      ownerNames.add(nm.trim());
      for (const w of nm.trim().split(/\s+/)) if (w.length >= 3) ownerNames.add(w);
    }
  }
  const ownerRe = ownerNames.size === 0 ? /(?!)/ : new RegExp(
    `(?<![\\w])(?:${[...ownerNames].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\w])`,
    'i',
  );

  const agencies = new Set(brand.agencies.map((s) => s.toLowerCase()));
  for (const p of peopleAll) {
    const tail = String(p.role ?? '').split(',').slice(1).join(',').trim();
    if (tail) agencies.add(tail.toLowerCase());
  }

  const allowedUrls = new Set(
    [...brand.allowedUrls, ...(Array.isArray(f.urls) ? f.urls : []), ...((opts && opts.allowedUrls) || [])].map(normUrl),
  );

  const issues = [];
  for (const it of Array.isArray(knownIssues) ? knownIssues : []) {
    if (!it || typeof it.id !== 'string') continue;
    const res = [];
    for (const p of Array.isArray(it.patterns) ? it.patterns : []) {
      try {
        res.push(new RegExp(p, 'i'));
      } catch {
        // a bad pattern in data must not crash the checker
      }
    }
    issues.push({ ...it, res });
  }
  const sourceIds = (it) => (Array.isArray(it.sources) ? it.sources.map((s) => s.id).filter(Boolean) : []);
  const quoteIssues = issues.filter(
    (it) => it.kind === 'inconsistency' && sourceIds(it).some((id) => /-Q\d+$/.test(id)),
  );
  const factNumberIssues = issues.filter((it) => it.kind === 'inconsistency' && it.severity === 'High');

  return {
    brand, numbers, quotes, numById, quoteById, rowTok, peopleAll, ownerRe, agencies, allowedUrls, issues,
    quoteIssues, factNumberIssues, sourceIds, timeBound: !!(opts && opts.timeBound),
    registerIds: !!(opts && opts.registerIds),
  };
}

function normUrl(u) {
  let s = String(u ?? '').trim().replace(/[.,;:)\]]+$/, '');
  if (/^www\./i.test(s)) s = `https://${s}`;
  return s.replace(/\/+$/, '').toLowerCase();
}

// ---------------------------------------------------------------------------------------------
// The checker
// ---------------------------------------------------------------------------------------------

export function check(draftText, facts, knownIssues, people, opts = {}) {
  const ctx = buildContext(facts, knownIssues, people, opts);
  const { units, paragraphs } = parseUnits(draftText);
  const findings = [];
  const seen = new Map();

  const add = (rule, sev, sentence, ids, issueIds, message, plain) => {
    const key = `${rule}|${sev}|${sentence}`;
    const prev = seen.get(key);
    if (prev) {
      for (const id of ids) if (!prev.ids.includes(id)) prev.ids.push(id);
      for (const id of issueIds) if (!prev.issueIds.includes(id)) prev.issueIds.push(id);
      return;
    }
    const finding = { rule, sev, sentence, ids: [...new Set(ids)], issueIds: [...new Set(issueIds)], message: `${rule}: ${message}`, plain };
    seen.set(key, finding);
    findings.push(finding);
  };

  for (const u of units) analyzeUnit(u, ctx, paragraphs, add);

  // Whole-draft rule R-LBL-02.
  const body = units.filter((u) => !u.ref);
  const all = body.map((u) => plainChars(u.text)).join(' ');
  if (!/composite|synthetic/i.test(all)) {
    const known = new Set(ctx.peopleAll.flatMap((p) => p.name.split(/\s+/)));
    for (const u of body) {
      const t = plainChars(u.text.replace(TAG_G, ''));
      const m = FICTIONAL_A.exec(t) || FICTIONAL_B.exec(t) || FICTIONAL_C.exec(t);
      if (m && !known.has(m[1])) {
        add('R-LBL-02', 'WARN', u.text.trim(), [], [],
          `a named scene person (${m[1]}) appears with no "composite" or "synthetic" label`,
          'A made-up person appears in this draft. Label the scene as composite or synthetic.');
        break;
      }
    }
  }

  return findings;
}

function analyzeUnit(u, ctx, paragraphs, add) {
  const sentence = u.text.trim();
  const tagIds = [...sentence.matchAll(TAG_G)].map((m) => m[1].trim());
  // Quote spans need the curly quotes, so keep the raw characters here.
  const rawNoTags = sentence.replace(TAG_G, '').replace(/\u00a0/g, ' ').replace(/[\u2010\u2011]/g, '-').replace(/\s+/g, ' ').trim();
  const full = plainChars(rawNoTags);
  // URLs are checked by R-URL-01 only; their digits are not claims.
  const rawBody = rawNoTags.replace(URL_RE, ' URL ');

  // --- rules that also run on Ref: lines (identifier and contact safety) ---
  runSafety(u, sentence, full, ctx, add);
  if (u.ref) return;

  const qTags = tagIds.filter((id) => ctx.quoteById.has(id));
  const nTags = tagIds.filter((id) => ctx.numById.has(id));
  const unknownTags = tagIds.filter((id) => !ctx.quoteById.has(id) && !ctx.numById.has(id));
  const hasQTag = qTags.length > 0;

  // --- quote spans (R-QUO-01..04) ---
  const spans = findSpans(rawBody);
  const para = paragraphs[u.para] ?? '';
  const masked = [];
  let unlabeledQuote = false;
  for (const s of spans) {
    const pieces = quotePieces(s.inner);
    const cands = hasQTag ? qTags.map((id) => ctx.quoteById.get(id)) : ctx.quotes;
    const verbatim = pieces.length === 0 || cands.some((q) => pieceInQuote(pieces, q.text));
    const inAny = pieces.length === 0 || ctx.quotes.some((q) => pieceInQuote(pieces, q.text));
    const attributed = hasQTag || attributionNear(para, s.full);
    s.pieces = pieces;
    if (verbatim) {
      if (hasQTag) {
        masked.push(s);
        checkAttribution(s, qTags, para, ctx, add, sentence, tagIds);
      } else {
        unlabeledQuote = true;
        add('R-SRC-01', 'BLOCK', sentence, [], [], 'a quote has no source tag',
          'This quote has no source tag. Add the tag for the quote it comes from.');
      }
    } else if (attributed) {
      const other = inAny ? ctx.quotes.find((q) => pieceInQuote(pieces, q.text)) : null;
      add('R-QUO-01', 'BLOCK', sentence, tagIds, [],
        other ? `quoted text is not in the tagged source quote (it is in ${other.id})` : 'quoted text is not a verbatim part of the tagged source quote',
        'This quote is not word for word from the source. Use the exact words or cut with an ellipsis.');
      const qi = ctx.quoteIssues.filter((it) => it.res.some((re) => re.test(plainChars(s.inner))));
      if (qi.length) {
        add('R-QUO-04', 'REVIEW', sentence, tagIds, qi.map((it) => it.id),
          `this wording is the other page's variant of a quote (${qi.map((it) => it.id).join(', ')}); use the story-page text`,
          `This quote matches a version that differs between pages on ${ctx.brand.name}'s site. Use the story page wording.`);
      }
    } else {
      add('R-QUO-03', 'BLOCK', sentence, tagIds, [], 'text in quote marks is not found in any source quote',
        'Text is in quote marks but is not a real quote from the sources. Remove the quote marks or use a real quote.');
    }
  }

  let outsideSrc = rawBody;
  const insideParts = [];
  for (const s of [...masked].sort((a, b) => b.index - a.index)) {
    outsideSrc = `${outsideSrc.slice(0, s.index)} QUOTE ${outsideSrc.slice(s.index + s.full.length)}`;
    insideParts.push(s.inner);
  }
  const outside = plainChars(outsideSrc);
  const inside = plainChars(insideParts.join(' . '));

  const tokens = [...tokenize(outside)].filter((t) => !isYear(t));
  const claimVerb = CLAIM_VERB.test(outside);

  // --- R-SRC-01 / R-SRC-04 ---
  if ((tokens.length > 0 || claimVerb) && tagIds.length === 0) {
    add('R-SRC-01', 'BLOCK', sentence, [], [],
      tokens.length ? 'a number has no source tag' : 'a claim sentence has no source tag',
      'This sentence states a number or a result with no source tag. Add the tag for the source row.');
  }
  for (const id of unknownTags) {
    add('R-SRC-04', 'BLOCK', sentence, [id], [], `tag id ${id} does not exist in the story facts`,
      'The source tag points to a fact that does not exist. Use an id from the facts list.');
  }
  if (tokens.length > 0 && nTags.length === 0 && qTags.length > 0) {
    add('R-SRC-04', 'BLOCK', sentence, qTags, [], 'a quote id is used as the source of a number',
      'A quote tag is used for a number. Tag numbers with a number id, not a quote id.');
  }

  // --- numeric checks against tagged number rows ---
  if (tokens.length > 0 && nTags.length > 0) {
    const rows = nTags.flatMap((id) => (ctx.rowTok.get(id) || []).map((t) => ({ id, t })));
    const bad = [];
    const unit = [];
    const qual = [];
    const usedIds = new Set();
    for (const tk of tokens) {
      const sameN = rows.filter((r) => sameNum(r.t, tk));
      const compat = sameN.filter((r) => unitCompat(r.t, tk));
      if (compat.length === 0) {
        (sameN.length ? unit : bad).push(tk.raw);
        continue;
      }
      const exact = compat.filter((r) => r.t.q === tk.q);
      if (exact.length === 0) {
        qual.push(`${tk.raw} (source: ${compat.map((r) => r.t.raw || r.t.num).join(' / ')})`);
        continue;
      }
      for (const r of exact) usedIds.add(r.id);
    }
    if (bad.length) {
      add('R-NUM-01', 'BLOCK', sentence, nTags, [], `number not in the tagged source row(s): ${bad.join(', ')}`,
        `The number ${bad.join(', ')} does not match the tagged source. Use only figures the source gives, with no maths.`);
    }
    if (unit.length) {
      add('R-SRC-02', 'BLOCK', sentence, nTags, [], `value matches but the unit differs from the tagged row: ${unit.join(', ')}`,
        `The number ${unit.join(', ')} has the wrong unit compared with the tagged source.`);
    }
    if (qual.length) {
      add('R-NUM-03', 'BLOCK', sentence, nTags, [], `qualifier changed or dropped: ${qual.join('; ')}`,
        'A word or sign like "under", "over", "roughly" or "+" was dropped or changed. Keep the source qualifier.');
    }
    // cohort kept? (REVIEW, rule R-NUM-05)
    const lost = [...usedIds].map((id) => ctx.numById.get(id)).filter((r) => r && r.cohort && !cohortMentioned(r.cohort, full));
    if (lost.length) {
      add('R-NUM-05', 'REVIEW', sentence, lost.map((r) => r.id), [],
        `the cohort is not named in the sentence: ${[...new Set(lost.map((r) => r.cohort))].join(', ')}`,
        'The source gives this figure for a specific group, but the sentence does not name that group.');
    }
  }

  // --- number-format and framing rules ---
  if (PERCENT_WORD.test(outside) || BARE_NUM_BEFORE_CHANGE.test(outside)) {
    add('R-NUM-02', 'BLOCK', sentence, tagIds, [], 'percent not written with % and a noun',
      'Write percentages with the % sign and a noun, for example "80% reduction in documentation time".');
  }
  const durations = tokens.filter((t) => t.unit === 'minute' || t.unit === 'hour');
  if (durations.length > 0 && CHANGE_VERB.test(outside) && durations.length < 2 && !tokens.some((t) => t.unit === '%')) {
    add('R-NUM-04', 'REVIEW', sentence, tagIds, [], 'a time change shows one duration and no before/after or percent',
      'A time saving is shown with one figure. Show the before and after times, or the source percent.');
  }
  if (tokens.length > 0 && !ctx.ownerRe.test(full)) {
    add('R-NUM-05', 'BLOCK', sentence, tagIds, [], `a stat has no owner (agency, person or "${ctx.brand.ownerLabel}") in the sentence`,
      `This figure does not say whose result it is. Name the agency, the person or "${ctx.brand.ownerLabel}".`);
  }
  if (UNIVERSAL.test(outside)) {
    add('R-NUM-06', 'BLOCK', sentence, tagIds, [], 'unqualified universal wording',
      'Words like "always", "never", "instantly" or "every agency" claim too much. Remove or soften them.');
  }
  if (PROMISE.test(outside)) {
    add('R-NUM-07', 'BLOCK', sentence, tagIds, [], 'promise to the reader tied to a number',
      'This promises the reader a result. Report what the named customer got instead.');
  }
  if (PORTFOLIO.test(outside)) {
    const site = tagIds.some((id) => /^SITE-/.test(id));
    add('R-NUM-08', 'REVIEW', sentence, tagIds, [], `typical, average or portfolio wording${site ? ' (site-level tag)' : ''}`,
      'This implies a typical result across customers. Only one customer\'s result is on file.');
  }
  for (const f of ctx.brand.scopedFigures) {
    if (f.find.test(outside) && !f.ok.test(outside)) add('R-NUM-09', 'BLOCK', sentence, tagIds, [], f.message, f.plain);
  }
  if (SUPERLATIVE.test(outside)) {
    add('R-NUM-10', 'WARN', sentence, tagIds, [], 'superlative without a source',
      'This uses a superlative like "best" or "largest" with no source on file.');
  }
  if (!ctx.timeBound && FRESHNESS.test(outside)) {
    add('R-NUM-11', 'WARN', sentence, tagIds, [], 'freshness word in evergreen copy',
      'This uses a time word like "today" or "recently" that will go stale.');
  }

  // --- known issues (R-SRC-03 inconsistencies, R-SRC-05 orphan claims) ---
  const issueIds = new Set();
  let sevRank = 0;
  const rankOf = (it) => (it.severity === 'Low' ? 1 : 2);
  // DECISION: tag-to-register matching is opt-in (opts.registerIds). The register cites the
  // story-facts.md ids, while grounding.js assigns its own N-numbers, so by default the register is
  // matched by wording (patterns) only; matching by id would attach the wrong issue to a figure.
  for (const id of ctx.registerIds ? tagIds : []) {
    if (!/-N\d+$/.test(id)) continue;
    for (const it of ctx.factNumberIssues) {
      if (ctx.sourceIds(it).includes(id)) {
        issueIds.add(it.id);
        sevRank = Math.max(sevRank, rankOf(it));
      }
    }
  }
  const orphanOut = [];
  const orphanIn = [];
  for (const it of ctx.issues) {
    if (it.kind === 'orphan') {
      if (it.res.some((re) => re.test(outside))) orphanOut.push(it.id);
      else if (inside && it.res.some((re) => re.test(inside))) orphanIn.push(it.id);
    } else if (it.kind === 'inconsistency' && it.res.some((re) => re.test(full))) {
      issueIds.add(it.id);
      sevRank = Math.max(sevRank, rankOf(it));
    }
  }
  if (issueIds.size > 0) {
    const ids = [...issueIds].sort();
    const info = ids.map((id) => {
      const it = ctx.issues.find((x) => x.id === id);
      const srcs = it && Array.isArray(it.sources) ? it.sources.map((s) => s.id || s.story).join(' vs ') : '';
      return `${id}${srcs ? ` (${srcs})` : ''}`;
    });
    const high = sevRank >= 2;
    add('R-SRC-03', high ? 'REVIEW' : 'WARN', sentence, tagIds, ids,
      `matches a known inconsistency: ${info.join('; ')}`,
      high
        ? `This figure or wording is shown two different ways on ${ctx.brand.name}'s site. A person must choose the version.`
        : 'This wording differs between pages on the site. Check it before it goes out.');
  }
  if (orphanOut.length) {
    add('R-SRC-05', 'BLOCK', sentence, tagIds, orphanOut, `asserts a claim with no source on the site (${orphanOut.join(', ')})`,
      `This repeats a claim that has no source on ${ctx.brand.name}'s site. Remove it or quote it from a source.`);
  }
  if (orphanIn.length) {
    add('R-SRC-05', 'REVIEW', sentence, tagIds, orphanIn, `a tagged quote contains a claim with no other source (${orphanIn.join(', ')})`,
      'This quote contains a claim with no other support on the site. A person must decide if it can be used.');
  }

  // --- people and agencies ---
  checkPeople(sentence, outside, tagIds, ctx, add);

  // --- compliance ---
  if (COMPLIANCE_FALSE.test(outside)) {
    add('R-COM-01', 'BLOCK', sentence, tagIds, [], 'false compliance or certification wording',
      'This claims a certification or compliance status that is not confirmed. Remove it.');
  } else if (inside && COMPLIANCE_FALSE.test(inside)) {
    add('R-COM-01', 'REVIEW', sentence, tagIds, [], 'compliance wording inside a tagged quote',
      'The quote mentions compliance or security wording. A person must clear it before use.');
  }
  const reimb = REIMB.exec(outside);
  if (reimb) {
    const phrase = reimb[0].toLowerCase();
    const inTile = nTags.some((id) => plainChars(ctx.numById.get(id).context || '').toLowerCase().includes(phrase));
    if (!inTile) {
      add('R-COM-02', 'REVIEW', sentence, tagIds, [], 'reimbursement promise wording',
        'This sounds like a promise about payment or revenue. A person must check it.');
    }
  }
  if (ctx.brand.replaceRe.test(outside)) {
    add('R-COM-03', 'BLOCK', sentence, tagIds, [], 'implies replacing clinicians, coders or QA, or diagnosing',
      'This says the product replaces staff or makes clinical decisions. Say it supports them instead.');
  }

  // --- labels ---
  if (tagIds.some((id) => ctx.brand.illustrativeIds.includes(id)) && !/for example|illustrat/i.test(full)) {
    add('R-LBL-01', 'WARN', sentence, tagIds, [], 'illustrative number without "for example" or "illustrative"',
      'This figure is an example, not a measured result. Say "for example" or "illustrative".');
  }
  void unlabeledQuote;
}

function attributionNear(para, spanFull) {
  const idx = para.indexOf(spanFull);
  if (idx < 0) return false;
  const win = para.slice(Math.max(0, idx - 160), idx + spanFull.length + 160);
  return new RegExp(PERSON_ROLE.source, 'g').test(win);
}

function checkAttribution(span, qTags, para, ctx, add, sentence, tagIds) {
  const idx = para.indexOf(span.full);
  const win = idx < 0 ? para : para.slice(Math.max(0, idx - 160), idx + span.full.length + 160);
  const winN = plainChars(win);
  const pairs = [];
  for (const id of qTags) {
    const q = ctx.quoteById.get(id);
    if (q.speaker && q.role) pairs.push([q.speaker, q.role]);
    for (const p of ctx.peopleAll) if (p.id === id && p.role) pairs.push([p.name, p.role]);
  }
  if (pairs.length === 0) return; // facts give no speaker to compare with
  const ok = pairs.some(([name, role]) => new RegExp(`${esc(plainChars(name))},\\s*${esc(plainChars(role))}`).test(winN));
  if (!ok) {
    add('R-QUO-02', 'BLOCK', sentence, tagIds, [],
      `quote is not attributed with the published name and role (expected: ${pairs.map(([n, r]) => `${n}, ${r}`).join(' | ')})`,
      'The quote needs the speaker named with their exact published role, for example "Name, Role".');
  }
}

function checkPeople(sentence, outside, tagIds, ctx, add) {
  const re = new RegExp(PERSON_ROLE.source, 'g');
  for (const m of outside.matchAll(re)) {
    const { name, role } = m.groups;
    const sameName = ctx.peopleAll.filter((p) => p.name === name || p.name.split(/\s+and\s+/).includes(name));
    if (sameName.length === 0) {
      add('R-PER-02', 'BLOCK', sentence, tagIds, [], `person not in the people table: ${name}`,
        `${name} is not a named person in the source material. Do not invent people.`);
    } else if (!sameName.some((p) => roleMatches(p.role, role))) {
      add('R-PER-01', 'BLOCK', sentence, tagIds, [],
        `role "${role}" for ${name} is not as published (${sameName.map((p) => p.role).join(' | ')})`,
        `${name}'s role is not written as published. Use: ${sameName[0].role}.`);
    }
  }
  const agRe = /\b((?:[A-Z][A-Za-z'-]+\s+){1,3})(Home Healthcare|Home Health|Home Care|Hospice|Healthcare|Health Care)\b/g;
  for (const m of outside.matchAll(agRe)) {
    const words = m[1].trim().split(/\s+/);
    while (words.length && AGENCY_STOP.has(words[0].toLowerCase())) words.shift();
    if (words.length === 0) continue;
    const cand = `${words.join(' ')} ${m[2]}`.toLowerCase();
    // The kit's own name is not an agency claim: "<Brand> Healthcare" matches this pattern whenever
    // a health brand says its own name, and flagging it invented the brand's own identity.
    const brandName = String(ctx.brand.name ?? '').toLowerCase();
    const isBrand = Boolean(brandName) && (cand === brandName || cand.includes(brandName) || brandName.includes(cand));
    const ok = isBrand || [...ctx.agencies].some((a) => a.includes(cand) || cand.includes(a));
    if (!ok) {
      add('R-PER-02', 'BLOCK', sentence, tagIds, [], `agency not in the allowed list: ${words.join(' ')} ${m[2]}`,
        `${words.join(' ')} ${m[2]} is not an agency in the source material. Do not invent agencies.`);
    }
  }
}

function runSafety(u, sentence, full, ctx, add) {
  // URLs
  for (const m of full.matchAll(URL_RE)) {
    const url = normUrl(m[0]);
    if (ctx.allowedUrls.has(url)) continue;
    if (ctx.brand.allowedUrlContains.some((parts) => parts.every((p) => url.includes(p)))) continue;
    add('R-URL-01', 'BLOCK', sentence, [], [], `URL not on the allowed list: ${m[0]}`,
      'This link is not on the list of allowed links. Use only links from the source material.');
  }
}
