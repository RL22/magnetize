// Two rules that were unsatisfiable for onboarded kits: a stat must name an owner, and an
// acronym can be a domain term the kit never wants expanded.
import { expect, test } from 'bun:test';
import { runCritics } from '../src/engine/critics';
import { check } from '../src/engine/claims';

const facts = { numbers: [{ id: 'N1', text: '84%', context: 'pilot' }], quotes: [], people: [] };

test('a kit whose ownerLabel is "the customer" accepts that attribution', () => {
  const draft = 'In a synthetic customer pilot, 84% of active members accessed care. [[src:N1]]';
  const brand = { ownerLabel: 'the customer', owners: [], agencies: [], allowedUrls: [] };
  const findings = check(draft, facts, [], [], { brand });
  expect(findings.filter((f) => f.rule === 'R-NUM-05')).toEqual([]);

  // Unattributed still fails: the guard is not disabled.
  const bare = 'In a pilot, 84% of active members accessed care. [[src:N1]]';
  const bareFindings = check(bare, facts, [], [], { brand });
  expect(bareFindings.some((f) => f.rule === 'R-NUM-05')).toBe(true);
});

test('keepAsIs stops an acronym warning without expanding the term', () => {
  const draft = 'Casey completes the OASIS chart from the visit.';
  const expanded = runCritics(draft, { facts, brand: { keepAsIs: [] } }).findings;
  expect(expanded.some((f) => f.rule === 'R-ADV-01')).toBe(true);

  const kept = runCritics(draft, { facts, brand: { keepAsIs: ['OASIS'] } }).findings;
  expect(kept.some((f) => f.rule === 'R-ADV-01')).toBe(false);

  // Case-insensitive, and other acronyms still warn.
  const mixed = runCritics('Casey completes the oasis chart and the PDGM grouping.', { facts, brand: { keepAsIs: ['oasis'] } }).findings;
  expect(mixed.some((f) => f.rule === 'R-ADV-01' && /PDGM/.test(f.message))).toBe(true);
  expect(mixed.some((f) => f.rule === 'R-ADV-01' && /OASIS/i.test(f.message))).toBe(false);
});