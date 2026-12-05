// grounding: deterministic extraction plus the exact-substring gate.
//
//   normalize(text)                       -> text with quotes, dashes, spaces made comparable
//   extract(text, prefix)                 -> candidate facts (regexes only, no model)
//   ground(source, candidates, prefix)    -> {kept, dropped}; a fact is kept only if its text
//                                            is an exact substring of the normalized source
//   buildFacts(story, sourcePath, prefix) -> facts.json object (extract, then ground)
//
// Stored fact text is the NORMALIZED form (straight quotes, '-' dashes, single spaces).
// Compare drafts after normalize() too. Ids are assigned here, never by an agent.


// ---------- normalization ----------

export function normalize(text) {
  return String(text ?? '')
    .replace(/[​‌‍⁠﻿]/g, '')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−﹘﹣－]/g, '-')
    .replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizedLines(text) {
  return String(text ?? '').split(/\r\n|\n|\r/).map(normalize);
}

// Normalized source with a map from offset to the original 1-based line number.
// norm === normalize(source) (blank lines vanish, lines join with one space).
function indexSource(source) {
  const lines = normalizedLines(source);
  const starts = []; // {offset, line}
  let norm = '';
  lines.forEach((ln, i) => {
    if (!ln) return;
    if (norm) norm += ' ';
    starts.push({ offset: norm.length, line: i + 1 });
    norm += ln;
  });
  return { norm, starts };
}

function lineAt(index, offset) {
  let line = index.starts.length ? index.starts[0].line : 1;
  for (const s of index.starts) {
    if (s.offset <= offset) line = s.line;
    else break;
  }
  return line;
}

function occurrences(hay, needle) {
  const out = [];
  if (!needle) return out;
  let i = hay.indexOf(needle);
  while (i !== -1) {
    out.push(i);
    i = hay.indexOf(needle, i + 1);
  }
  return out;
}

// ---------- regexes (claim-rules.md section 6, ported from Python to JS) ----------

const NUM_TOKEN_SRC =
  String.raw`(?<![\w.$])(?<q>[<>~≈≥≤]|\+|(?:roughly|about|approximately|over|under|nearly|almost|up to|at least|more than|less than)\s)?\s?(?<cur>\$)?(?<val>\d{1,3}(?:,\d{3})+|\d+)(?:\.(?<dec>\d+))?(?<rng>\s?[-–]\s?\d+(?:\.\d+)?)?(?<plus>\+)?\s?(?<unit>%|x\b|X\b|[Mm]\b|million\b|percent\b|min(?:ute)?s?\b|hours?\b|hrs?\b|days?\b|weeks?\b|months?\b|years?\b|visits?\b|patients?\b|clinicians?\b|agencies\b|points?\b)?`;
const numToken = () => new RegExp(NUM_TOKEN_SRC, 'gi');
const QUOTE_SPAN = /"([^"\n]{15,})"/g; // applied to normalized lines, so curly quotes are already straight
const URL_RE = /https?:\/\/[^\s)\]>"]+/g;

const UNIT_WORDS = /^(?:%|x|m|million|percent|min(?:ute)?s?|hours?|hrs?|days?|weeks?|months?|years?|visits?|patients?|clinicians?|agencies|points?)$/i;

// Cohort phrases, most specific first. The slice is taken from the context as written.
const COHORTS = [
  /\beven first[- ]time users\b/i,
  /\bfirst[- ]time users\b/i,
  /\bheavy adopters\b/i,
  /\bnew hires only\b/i,
  /\bnew hires\b/i,
  /\bexisting (?:employees|clinicians)\b/i,
  /\bvolunteer clinicians\b/i,
  /\bevery user\b/i,
];

const ROLE_WORD = /\b(?:Chief|Officer|CEO|CFO|COO|CTO|VP|Vice President|Directors?|Nurse|Therapist|Administrator|Owner|Manager|President|Clinician|Coordinator|RN|LVN)\b/;
const NAME_RE = /^[A-Z][A-Za-z'.-]+(?: [A-Z][A-Za-z'.-]+){1,3}(?: and [A-Z][A-Za-z'.-]+(?: [A-Z][A-Za-z'.-]+){1,2})?$/;
const NAME_ROLE_RE = /^([A-Z][A-Za-z'.-]+(?: [A-Z][A-Za-z'.-]+){1,3}), (.+)$/;
const INLINE_SPEAKER = /^[\s",.;:-]*(?:expressed|said|says|recalls|noted|explained)\s+(?:(?<role>[A-Z]{2,4}|[A-Z][a-z]+(?: [A-Z][a-z]+)*)\s+)?(?<name>[A-Z][a-z]+(?: [A-Z][a-z]+)+)/;

function isNameLine(s) {
  return NAME_RE.test(s) && !ROLE_WORD.test(s) && !/^The /.test(s);
}
function isRoleLine(s) {
  return !!s && ROLE_WORD.test(s) && s.split(' ').length <= 6 && !/[.!?"]$/.test(s);
}
function isLabelLine(s) {
  return !!s && s.split(' ').length <= 5 && !/[.!?",]$/.test(s) && !s.includes('"');
}

// ---------- number parsing ----------

function sentenceSpans(line) {
  const spans = [];
  const re = /(?<=[.!?])\s+(?=["A-Z0-9<>~+])/g;
  let last = 0;
  let m;
  while ((m = re.exec(line))) {
    spans.push([last, m.index]);
    last = m.index + m[0].length;
  }
  spans.push([last, line.length]);
  return spans;
}

function cohortOf(context, after = '') {
  const tail = /^\s*of\s+(patients|clinicians|users|staff)\b/i.exec(after);
  if (tail) return tail[1];
  for (const re of COHORTS) {
    const m = re.exec(context);
    if (m) return m[0];
  }
  return '';
}

function unitFallback(after, labelText = '') {
  let m = /^\s*([ap]\.m\.)/i.exec(after);
  if (m) return m[1].toLowerCase();
  m = /^\s*(per\s+(?:day|week|month|year|hour|visit))s?\b/i.exec(after);
  if (m) return m[1].toLowerCase().replace(/\s+/g, ' ');
  const words = (after || '').trim().split(/\s+/).slice(0, 4);
  for (const w of words) {
    const bare = w.replace(/[^\w%]/g, '');
    if (/\d/.test(bare)) break;
    if (UNIT_WORDS.test(bare)) return bare.toLowerCase();
  }
  if (labelText) {
    for (const w of labelText.split(/\s+/).slice(0, 6)) {
      const bare = w.replace(/[^\w%]/g, '');
      if (UNIT_WORDS.test(bare)) return bare.toLowerCase();
    }
  }
  return '';
}

function tokenFields(m) {
  const g = m.groups;
  const qualifier = g.q ? g.q.trim().toLowerCase() : g.plus ? '+' : '';
  let value = g.val + (g.dec ? '.' + g.dec : '');
  if (g.rng) value += g.rng.replace(/\s+/g, '').replace(/[–]/g, '-');
  const unit = g.unit ? g.unit.toLowerCase() : g.cur ? '$' : '';
  return { value, unit, qualifier };
}

// Parse one number token written as free text (used to fill agent-added facts).
function parseTokenText(text) {
  const re = numToken();
  const m = re.exec(text);
  return m ? { ...tokenFields(m), text: m[0].trim() } : null;
}

// ---------- extract ----------

function bodyBounds(lines) {
  let start = 0;
  const back = lines.findIndex((l) => l === 'Back to Customer Stories');
  if (back !== -1) start = back + 2; // skip the H1 title line: a headline is not a quote or a result
  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    if (lines[i] === 'Customer Stories' || /^Serving \d+\+/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return [start, end];
}

export function extract(text, storyPrefix) {
  if (typeof storyPrefix !== 'string' || !/^[A-Z]{2,5}$/.test(storyPrefix)) {
    throw new Error(`grounding.extract: story prefix must be 2-5 capital letters (got ${JSON.stringify(storyPrefix)})`);
  }
  const lines = normalizedLines(text);
  const [start, end] = bodyBounds(lines);
  const prevNonBlank = (i) => {
    for (let j = i - 1; j >= start; j--) if (lines[j]) return j;
    return -1;
  };
  const nextNonBlank = (i, n = 1) => {
    let j = i;
    let seen = 0;
    while (++j < end) {
      if (lines[j]) {
        seen++;
        if (seen === n) return j;
      }
    }
    return -1;
  };

  const numbers = [];
  const quotes = [];
  const people = [];
  const urls = [];

  // ---- numbers ----
  for (let i = start; i < end; i++) {
    const ln = lines[i];
    if (!ln || /^0\d$/.test(ln)) continue; // list numerals "01".."05"
    const matches = [...ln.matchAll(numToken())].filter((m) => {
      const f = tokenFields(m);
      if (/^(?:19|20)\d{2}$/.test(f.value) && !f.unit && !f.qualifier) return false; // years
      return true;
    });
    if (!matches.length) continue;

    const spans = sentenceSpans(ln);
    const wholeLine = matches.length === 1 && matches[0][0].trim() === ln;
    const tileFields = wholeLine ? tokenFields(matches[0]) : null;
    const isTile = wholeLine && (!tileFields.unit || tileFields.unit === '%' || tileFields.unit === 'x') && nextNonBlank(i) !== -1;

    for (const m of matches) {
      const raw = m[0];
      const lead = raw.length - raw.trimStart().length;
      const tokenText = raw.trim();
      const idx = m.index + lead;
      const f = tokenFields(m);
      let context;
      let unit = f.unit;
      const after = ln.slice(idx + tokenText.length);

      if (isTile) {
        const j1 = nextNonBlank(i);
        const j2 = nextNonBlank(i, 2);
        const parts = [ln, lines[j1]];
        if (j2 !== -1 && j2 < end && lines[j2].split(' ').length >= 6 && /[.!?]$/.test(lines[j2])) parts.push(lines[j2]);
        context = parts.join(' ');
        if (!unit) unit = unitFallback('', lines[j1]);
      } else {
        const span = spans.find(([a, b]) => idx >= a && idx < b) || [0, ln.length];
        context = ln.slice(span[0], span[1]);
        // A short unpunctuated line ("120+ Clinicians") gets its short label line ("Employees").
        const p = prevNonBlank(i);
        if (context === ln && ln.split(' ').length <= 3 && !/[.!?]$/.test(ln) && p !== -1 && lines[p].split(' ').length <= 3) {
          context = `${lines[p]} ${ln}`;
        }
        if (!unit) unit = unitFallback(after);
      }
      numbers.push({
        text: tokenText,
        value: f.value,
        unit,
        qualifier: f.qualifier,
        cohort: cohortOf(context, after),
        context,
        line: i + 1,
      });
    }
  }

  // ---- quotes, speakers ----
  const consumed = new Set();
  let spotlight = null; // {speaker, role, line}
  for (let i = start; i < end; i++) {
    const ln = lines[i];
    if (!ln || !ln.includes('"')) continue;
    for (const m of ln.matchAll(QUOTE_SPAN)) {
      const qtext = m[1];
      let speaker = '';
      let role = '';
      const afterQuote = ln.slice(m.index + m[0].length);

      const inl = INLINE_SPEAKER.exec(afterQuote);
      if (inl) {
        speaker = inl.groups.name;
        role = inl.groups.role || '';
      }
      if (!speaker && m.index === 0) {
        const n1 = nextNonBlank(i);
        const n2 = nextNonBlank(i, 2);
        if (n1 !== -1 && !consumed.has(n1)) {
          const nr = NAME_ROLE_RE.exec(lines[n1]);
          if (nr && ROLE_WORD.test(nr[2]) && isNameLine(nr[1])) {
            speaker = nr[1];
            role = nr[2];
            consumed.add(n1);
          } else if (isNameLine(lines[n1]) && n2 !== -1 && isRoleLine(lines[n2])) {
            speaker = lines[n1];
            role = lines[n2];
            consumed.add(n1);
            consumed.add(n2);
          }
        }
      }
      if (!speaker && m.index === 0) {
        const p1 = prevNonBlank(i);
        const p2 = p1 === -1 ? -1 : prevNonBlank(p1);
        if (p1 !== -1 && p2 !== -1 && !consumed.has(p1) && !consumed.has(p2) && isRoleLine(lines[p1]) && isNameLine(lines[p2])) {
          speaker = lines[p2];
          role = lines[p1];
          consumed.add(p1);
          consumed.add(p2);
          spotlight = { speaker, role, line: i };
        }
      }
      if (!speaker && m.index === 0 && spotlight && i - spotlight.line <= 12) {
        const p1 = prevNonBlank(i);
        if (p1 !== -1 && isLabelLine(lines[p1])) {
          speaker = spotlight.speaker;
          role = spotlight.role;
        }
      }
      quotes.push({ text: qtext, speaker, role, line: i + 1 });
      if (speaker) {
        for (const name of speaker.split(' and ')) {
          if (!people.some((p) => p.name === name && p.role === role)) people.push({ name, role });
        }
      }
    }
  }

  // ---- urls ----
  for (let i = start; i < end; i++) {
    for (const m of lines[i].matchAll(URL_RE)) {
      const u = m[0].replace(/[.,;:]+$/, '');
      if (!urls.includes(u)) urls.push(u);
    }
  }

  return { prefix: storyPrefix, numbers, quotes, people, urls };
}

// ---------- ground ----------

const pad = (n) => String(n).padStart(2, '0');

export function ground(sourceText, candidateFacts, prefix) {
  if (typeof prefix !== 'string' || !/^[A-Z]{2,5}$/.test(prefix)) {
    throw new Error(`grounding.ground: story prefix must be 2-5 capital letters (got ${JSON.stringify(prefix)})`);
  }
  const cand = candidateFacts || {};
  const index = indexSource(sourceText);
  const { norm } = index;
  const dropped = [];
  const drop = (kind, fact, reason) => dropped.push({ kind, fact, reason });
  const has = (s) => !!s && norm.includes(s);

  // Pick the occurrence of `needle` nearest the hinted line (first one if no hint matches).
  const locate = (needle, hintLine) => {
    const occ = occurrences(norm, needle);
    if (!occ.length) return null;
    const hit = occ.find((o) => lineAt(index, o) === hintLine);
    return hit !== undefined ? hit : occ[0];
  };

  // ---- numbers ----
  const numbers = [];
  const seenNum = new Set();
  for (const c of cand.numbers || []) {
    const text = normalize(c && c.text);
    if (!text) { drop('number', c, 'missing-text'); continue; }
    if (!has(text)) { drop('number', c, 'text-not-in-source'); continue; }

    const context = normalize(c.context) || text;
    if (!has(context)) { drop('number', c, 'context-not-in-source'); continue; }
    const inCtx = context.indexOf(text);
    if (inCtx === -1) { drop('number', c, 'text-not-in-context'); continue; }

    // Fill fields an agent-added fact leaves out; explicit values are checked as given.
    const parsed = parseTokenText(text) || {};
    const value = c.value !== undefined && c.value !== null ? normalize(String(c.value)) : parsed.value || '';
    const unit = c.unit !== undefined && c.unit !== null ? normalize(c.unit) : parsed.unit || '';
    const qualifier = c.qualifier !== undefined && c.qualifier !== null ? normalize(c.qualifier) : parsed.qualifier || '';
    const after = context.slice(inCtx + text.length);
    const cohort = c.cohort !== undefined && c.cohort !== null ? normalize(c.cohort) : cohortOf(context, after);

    if (!value) { drop('number', c, 'missing-value'); continue; }
    if (!text.includes(value)) { drop('number', c, 'value-not-in-text'); continue; }
    if (unit && !context.toLowerCase().includes(unit.toLowerCase())) { drop('number', c, 'unit-not-in-context'); continue; }
    if (qualifier && !text.toLowerCase().includes(qualifier.toLowerCase())) { drop('number', c, 'qualifier-not-in-text'); continue; }
    if (cohort && !context.includes(cohort)) { drop('number', c, 'cohort-not-in-context'); continue; }

    const ctxOffset = locate(context, c.line);
    const offset = ctxOffset + inCtx;
    const key = `${offset}:${text}`;
    if (seenNum.has(key)) { drop('number', c, 'duplicate'); continue; }
    seenNum.add(key);
    numbers.push({ offset, fact: { value, unit, qualifier, cohort, context, line: lineAt(index, offset), text } });
  }

  // ---- quotes ----
  const quotes = [];
  const seenQuote = new Set();
  for (const c of cand.quotes || []) {
    const text = normalize(c && c.text);
    if (!text) { drop('quote', c, 'missing-text'); continue; }
    if (!has(text)) { drop('quote', c, 'text-not-in-source'); continue; }
    const speaker = normalize(c.speaker);
    const role = normalize(c.role);
    if (speaker && !has(speaker)) { drop('quote', c, 'speaker-not-in-source'); continue; }
    if (role && !has(role)) { drop('quote', c, 'role-not-in-source'); continue; }
    const offset = locate(text, c.line);
    const key = `${offset}:${text}`;
    if (seenQuote.has(key)) { drop('quote', c, 'duplicate'); continue; }
    seenQuote.add(key);
    quotes.push({ offset, fact: { text, speaker, role, line: lineAt(index, offset) } });
  }

  // ---- people, urls ----
  const people = [];
  for (const c of cand.people || []) {
    const name = normalize(c && c.name);
    const role = normalize(c && c.role);
    if (!name || !has(name)) { drop('person', c, 'name-not-in-source'); continue; }
    if (role && !has(role)) { drop('person', c, 'role-not-in-source'); continue; }
    if (!people.some((p) => p.name === name && p.role === role)) people.push({ name, role });
  }
  const urls = [];
  for (const u of cand.urls || []) {
    const url = normalize(u);
    if (!url || !has(url)) { drop('url', u, 'url-not-in-source'); continue; }
    if (!urls.includes(url)) urls.push(url);
  }

  // Ids by code, in source order.
  const byOffset = (a, b) => a.offset - b.offset;
  const keptNumbers = numbers.sort(byOffset).map((n, i) => {
    const { value, unit, qualifier, cohort, context, line, text } = n.fact;
    return { id: `${prefix}-N${pad(i + 1)}`, value, unit, qualifier, cohort, context, line, text };
  });
  // Attributed quotes first (page order), then unattributed phrases (page order), as in story-facts.md.
  const byAttribution = (a, b) => (a.fact.speaker ? 0 : 1) - (b.fact.speaker ? 0 : 1) || a.offset - b.offset;
  const keptQuotes = quotes.sort(byAttribution).map((q, i) => ({ id: `${prefix}-Q${pad(i + 1)}`, ...q.fact }));

  return { kept: { numbers: keptNumbers, quotes: keptQuotes, people, urls }, dropped };
}
