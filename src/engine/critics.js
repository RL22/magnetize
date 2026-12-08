import { check } from './claims.js';

export const DEFAULT_REFUSE_TO_SAY = [
  'SOC 2', 'SOC II', 'HITRUST', 'HIPAA-certified', 'guaranteed reimbursement', 'audit-proof',
];
import { normalize } from './grounding.js';

export const DEFAULT_ACRONYMS = {
  OASIS: 'Outcome and Assessment Information Set',
  PDGM: 'Patient-Driven Groupings Model',
  SOC: 'Start of Care',
  QA: 'Quality Assurance',
  EHR: 'Electronic Health Record',
  EMR: 'Electronic Medical Record',
  CMS: 'Centers for Medicare & Medicaid Services',
  HCAHPS: 'Home Health Care Consumer Assessment',
};

const EXPLANATION = /\b(?:assessment|charting|health record|medicare|quality assurance|start of care)\b/i;

function normalizeLine(text) {
  return normalize(String(text ?? '').replace(/\x60|\*\*|__/g, '')).replace(/\s+/g, ' ').trim().toLowerCase();
}

function mapLineNumber(text, sentence) {
  const target = normalizeLine(sentence ?? '');
  if (!target) return 1;
  const lines = text.split('\n').map(normalizeLine);
  const exact = lines.findIndex((line) => line.includes(target));
  if (exact >= 0) return exact + 1;
  const partial = lines.findIndex((line) => line && target.startsWith(line));
  return partial < 0 ? 1 : partial + 1;
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileRefusalPattern(term) {
  const clean = normalize(String(term ?? '').replace(/\x60|\*\*|__/g, ''));
  const parts = clean.split(/[\s-]+/).filter(Boolean);
  if (parts.length === 0) return null;
  let pattern = escapeRegex(parts[0]);
  for (let i = 1; i < parts.length; i++) {
    const boundaryDigit = /[a-z]$/i.test(parts[i - 1]) && /^\d/.test(parts[i]);
    pattern += (boundaryDigit ? '[\\s-]*' : '[\\s-]+') + escapeRegex(parts[i]);
  }
  return new RegExp('(?<!\\w)' + pattern + '(?!\\w)', 'i');
}

function refusalFindings(lines, refuseToSay, footer) {
  const terms = refuseToSay
    .filter((term) => typeof term === 'string' && term.trim())
    .map((term) => [term, compileRefusalPattern(term)])
    .filter(([, pattern]) => Boolean(pattern));
  const seen = new Set();
  const findings = [];

  for (const [index, line] of lines.entries()) {
    const sentence = line.trim();
    const cleaned = normalize(sentence.replace(/\x60|\*\*|__/g, ''));
    if (footer && cleaned.toLowerCase() === footer.toLowerCase()) continue;
    for (const [term, pattern] of terms) {
      if (!pattern.test(cleaned)) continue;
      const key = JSON.stringify([sentence, term.trim().toLowerCase()]);
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        rule: 'R-REFUSE-01', sev: 'BLOCK', critic: 'refuse-to-say', line: index + 1,
        sentence, ids: [], issueIds: [],
        message: 'Matched refuseToSay term: ' + term,
        plain: 'Remove blocked phrase ' + term,
      });
    }
  }
  return findings;
}

function readerFindings(text, lines, acronyms, keepAsIs = []) {
  const findings = [];
  // A kit can declare acronyms that are the domain's own term (OASIS, HIPAA) and must never be
  // expanded in copy aimed at people who use them daily.
  const keep = new Set(keepAsIs.map((a) => String(a).toLowerCase()));
  for (const [acro, expansion] of Object.entries(acronyms)) {
    if (keep.has(acro.toLowerCase())) continue;
    const match = new RegExp('\\b' + escapeRegex(acro) + '\\b').exec(text);
    if (!match) continue;
    const start = match.index;
    const end = start + match[0].length;
    const line = text.slice(0, start).split('\n').length;
    const sentence = lines[line - 1].trim();
    const nearby = normalizeLine(text.slice(Math.max(0, start - 100), end + 100));
    const full = normalizeLine(expansion);
    const prefix = full.split(' ').slice(0, 2).join(' ');
    const lineEnd = text.indexOf('\n', end);
    const following = text.slice(end, lineEnd === -1 ? text.length : lineEnd);
    const preceding = text.slice(text.lastIndexOf('\n', start - 1) + 1, start);
    if (nearby.includes(full) || nearby.includes(prefix) || EXPLANATION.test(nearby)
        || /^\s*\(/.test(following) || /\(\s*$/.test(preceding)) continue;
    findings.push({
      rule: 'R-ADV-01', sev: 'WARN', critic: 'reader-advocate', line,
      sentence, ids: [], issueIds: [],
      message: 'First use of acronym ' + acro + ' has no inline expansion',
      plain: 'Expand ' + acro + ' (' + expansion + ') on first use for clinical/non-technical readers',
    });
  }
  return findings;
}

export function runCritics(draftText, ctx = {}) {
  const {
    facts, knownIssues = [], people = [], allowedUrls = [], refuseToSay = DEFAULT_REFUSE_TO_SAY,
    acronyms = DEFAULT_ACRONYMS, skipClaims = false, brand,
  } = ctx;
  const keepAsIs = Array.isArray(brand && brand.keepAsIs) ? brand.keepAsIs : [];
  const text = String(draftText ?? '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const claims = skipClaims ? [] : check(draftText, facts, knownIssues, people, { allowedUrls, brand })
    .map((finding) => ({ ...finding, critic: 'claims', line: mapLineNumber(text, finding.sentence) }));
  const findings = [
    ...claims,
    ...refusalFindings(lines, refuseToSay, brand?.conceptFooter),
    ...readerFindings(text, lines, acronyms, keepAsIs),
  ];
  const blocks = findings.filter((finding) => finding.sev === 'BLOCK');
  const reviews = findings.filter((finding) => finding.sev === 'REVIEW');
  const warns = findings.filter((finding) => finding.sev === 'WARN');
  const lineEdits = findings.filter(({ sev }) => sev === 'BLOCK' || sev === 'REVIEW')
    .map(({ line, rule, sev, critic, sentence, plain }) => ({
      line, rule, sev, critic, sentence, instruction: plain,
    }));
  return { ok: blocks.length === 0, blocks, reviews, warns, findings, lineEdits };
}
