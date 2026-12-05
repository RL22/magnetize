# ADR-20261204-USER-OWNS-CLAIMS: The user owns the claims

- **Date:** 2026-12-04
- **Status:** Approved
- **Scope:** Compliance

## Context & Problem
Claim grounding against extracted figures and quotes blocked free-form sources (transcripts, briefs) and added a confirmation step that slowed every run.

## Approved Solution
- dialed works only with the source material the user provides. The user is responsible for its truth and permitted use and for what they approve. dialed does not verify facts or vouch for claims.
- `src/policy.ts`: by default grounding findings are WARN and `run`/`generate` do not wait for confirmation. `DIALED_STRICT_CLAIMS=1` restores BLOCKs and the confirm gate.
- Structure still BLOCKs in every mode: empty required slots, length limits, ID kinds, image keys, URLs, banned patterns, internal labels and placeholders. Exported assets carry customer-facing copy only.
- Stricter governance (allowed/restricted claims, regulated modes, provenance, approval roles) is on the roadmap in `todos.md`.
- The test suite runs strict (`test/strict-env.ts`); `test/policy.test.ts` covers the default.

## Alternatives Rejected
1. **Keep strict by default:** blocked the main use case.
2. **Remove all checks:** structural checks still protect layout and brand rules.

## Impacted Files
- `src/policy.ts`, `src/check.ts`, `src/run.ts`, `src/cli.ts`, `src/serve.ts`, `test/policy.test.ts`
