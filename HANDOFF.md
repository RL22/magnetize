# Magnetize — Build Handoff

Read [PVD.md](PVD.md) first. It is the locked MVP source of truth for **Magnetize** *(formerly `dialed`)*.

## Core Product & Architecture (Locked)
- **Wedge:** Marketers ship on-brand copy variants without touching layout. The real product is copywriting + brand consistency at scale.
- **Distribution:** `/impeccable`-style **`localhost` browser bridge** triggered from the user's desktop/agent app (Claude/ChatGPT/Codex). Zero terminal or CLI for the human user; runs on the user's existing subscription or API.
- **Storage:** Filesystem-backed `brand-kit/<name>/` written by the local app server (never `localStorage`).
- **MVP Scope (Path A Only):** 5 deterministic families (`og-card`, `post-card`, `carousel`, `banner`, `text`), copy-only agent boundary (`plan.md` + `copy.md`), linked sets (`set:<name>`), deterministic checks, browser `/review` approval, and ready-to-post PNG + copy `.txt`/`.md` + `manifest.json` export.
- **Hard Exclusions:** **Zero `vendor/stencil-studio/` or `/editor/` code.** No PHI screening in MVP (user owns compliance). `vale.sh` prose linting and strict claim grounding (`MAGNETIZE_STRICT_CLAIMS=1`) are deferred to late MVP.

## Planning & Reference Files Already in This Repo
- [PVD.md](PVD.md) — Locked MVP scope, buyer persona, two-phase journey, upfront decisions.
- [docs/brand-kit-flows.md](docs/brand-kit-flows.md) — Browser-Only Phase 1 onboarding & Phase 2 review flows.
- [docs/layout-catalogue.md](docs/layout-catalogue.md) — 5 MVP deterministic families & default media keys.
- [docs/agent-contracts.md](docs/agent-contracts.md) & [agents/brand-critic.md](agents/brand-critic.md) — Writer + cross-provider advisory critic contract.
- [docs/linked-variants-design.md](docs/linked-variants-design.md) — `set:<name>` linked-variant inheritance.
- [docs/adr/INDEX.md](docs/adr/INDEX.md) — 5 core ADRs carried forward.
- `skills/magnetize/references/` — Writer rules (`rules.md`, `writer.md`) and format specs.
- `brand-kit/sample/` — Reference filesystem brand-kit schema.

## Next Engineering Steps (In Order)
1. **Port clean MVP engine from `../dialed/src/`** (keep `families/`, `assemble.ts`, `plan.ts`, `copy.ts`, `story.ts`→`source.ts`, `check.ts`, `policy.ts`, `engine/`, `state.ts`, `store.ts`, `preview.ts`, `export.ts`, `run.ts`, `serve.ts`, `kit*.ts`, `agents.ts`, `codex-driver.ts`, `reviewer*.ts`, `loadout.ts`, minimal internal `cli.ts`; **exclude** `vendor/stencil-studio/`, `editor-brand.ts`, `create-request.ts`, `create-agent.ts`, `web/editor.html`, and all `/editor/` routes).
2. **Build the `localhost` browser bridge:** Triggered from desktop/agent app, auto-opens `127.0.0.1:<port>`, round-trips Phase 1 + Phase 2 browser submissions back to the active agent.
3. **Build Browser Phase 1 Onboarding UI:** Drop folder + URL + brand guide + 3–5 gold-standard copy samples → auto-draft `playbooks/voice.md` & `rules/banned.json` → one-screen batch asset triage → visual 5-family `kit check` smoke proof.
4. **Update Phase 2 `/review` intake:** Paste source, **select audience**, **state goal** → generate → review/edit → approve → export.
5. **Run 1 timed human pilot** with a non-technical marketer before adding `vale.sh` / strict claims.
