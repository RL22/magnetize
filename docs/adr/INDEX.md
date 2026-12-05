# Decisions (Magnetize)

Core architectural decision records carried forward from the `dialed` prototype (editor/Stencil-only ADRs excluded).

- [ADR-20261130](ADR-20261130-human-gates-and-data.md) — page-only approval, local files, never auto-publishes (PHI rule removed 2026-12-02)
- [ADR-20261202](ADR-20261202-linked-variants-are-one-set.md) — variants are linked and change as a set in the review pipeline
- [ADR-20261204](ADR-20261204-writer-and-code-orchestrator.md) — one writer agent, code runs the flow, cross-provider advisory reviewer
- [ADR-20261204](ADR-20261204-user-owns-claims.md) — the user owns the truth of their source; strict grounding is opt-in
- [ADR-20261204](ADR-20261204-loadout-allowlist-and-sandbox.md) — agents run only allowlisted tools, confined by sandbox-runtime, fail closed
