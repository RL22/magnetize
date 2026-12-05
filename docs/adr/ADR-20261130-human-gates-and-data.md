# ADR-20261130: Page-only approval and local only

- **Status:** Accepted (user decision, 2026-11-30); rule 3 removed 2026-12-02
- **Affected paths:** `src/serve.ts`, `src/cli.ts`, `src/export.ts`, `PRODUCT.md`

## Decision
Rules 1 and 2 are permanent:
1. No agent or CLI command approves or exports. A person does it on the page.
2. dialed runs locally and only exports files. It posts and sends nothing.
3. ~~No patient data; PHI check and attestation.~~ Removed by the user on 2026-12-02: it came from the earlier client-centered build. `src/engine/phi.js`, the intake scan, the copy-level PHI BLOCKs and the attestation checkbox are deleted. Stories on disk keep an unused `phi.json`.

## Not decided
"Agents write no HTML" is current behavior; the user did not select it as permanent.

## Limit
The gate is not a boundary against a hostile process on the same Mac (see `README.md`, Limits).
