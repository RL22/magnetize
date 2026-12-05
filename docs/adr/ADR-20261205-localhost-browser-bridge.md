# ADR-20261205 — Blocking Localhost Browser Bridge

- **Status:** Accepted (2026-12-05)
- **Context:** Target users are non-technical marketers running Magnetize from a desktop/agent app (Claude Desktop, ChatGPT, Codex, Antigravity) with zero terminal usage. They need a rich browser UI for Phase 1 brand-kit onboarding and Phase 2 review/approval, while still using their active agent session and existing subscription.
- **Decision:** Magnetize uses a blocking `127.0.0.1:<port>` localhost bridge (`src/bridge.ts`). The active agent invokes the bridge, which starts the local Bun server, auto-opens `/onboarding` or `/review` in the user's browser, and blocks until the user submits or approves (`POST /api/bridge/submit`). The bridge then shuts down cleanly and returns the structured JSON payload to the active agent.
- **Consequences:**
  - Zero third-party OAuth proxying; runs natively on the user's existing desktop/agent subscription.
  - CLI subprocess spawning (`src/agents.ts`, `src/reviewer.ts`) remains available as a fallback and for cross-provider advisory critic passes.
  - Inline copy edits in `/review` save directly to `copy.md` and re-render immediately without waking the agent; "Ask agent to revise" submits back through the bridge.
