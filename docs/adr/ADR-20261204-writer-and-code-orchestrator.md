# ADR-20261204-WRITER-AND-CODE-ORCHESTRATOR: One writer, a code orchestrator, an advisory reviewer

- **Date:** 2026-12-04
- **Status:** Approved (writer and orchestrator built; reviewer is a contract only)
- **Scope:** Architecture

## Context & Problem
Marketers turn any text (story, transcript, brief, email, notes) into on-brand assets. We needed an agent shape that is simple, testable and does not let an LLM approve its own work.

## Approved Solution
- One writer agent edits only `plan.md` and `copy.md`, guided by `skills/dialed/references/writer.md` (a skill chain that runs behind the scenes, never user-invoked). The kit playbook wins over any skill.
- Code runs the flow in a fixed order: writer, `check`, reviewer, then a human clicks approve. No LLM project-manager agent.
- The reviewer is a different provider from the writer when one is installed (Codex reviews Claude and the reverse), else the same provider with fresh context. It is read-only and advisory: tab-separated output parsed by code, stored as `review.<copyhash>.json`, "review unavailable" on failure. Contract: `docs/agent-contracts.md`.
- Confirm, accept plan, approve and export stay page clicks.

## Alternatives Rejected
1. **Many tightly scoped agents:** more hand-offs and state with no gain for one linear flow.
2. **An LLM orchestrator:** nondeterministic control flow; code does it exactly.
3. **Same-provider reviewer only:** shares the writer's blind spots.

## Impacted Files
- `skills/dialed/references/writer.md`, `src/agents.ts`, `docs/agent-contracts.md`

## Update 2026-12-04: reviewer built (Option 1)
Chosen after a three-provider UX brainstorm (Codex, Gemini and Claude all ranked it first): use the CLI logins the user already has. dialed detects installed and signed-in CLIs, the billing mode and the names of set API-key variables, but never reads another tool's credentials and never logs anyone in; the page shows the login command. Consent per receiving provider is a page click (superseded by ADR-20261205 reviewer-auto-enabled-no-consent: linking an account is the consent). Option 2 (an OpenAI-compatible API slot) stays as a later escape hatch behind the same interface.
