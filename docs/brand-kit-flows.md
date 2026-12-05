# Magnetize Brand Kit: Onboarding & Eval Flows

- **Status:** Updated 2026-12-05 (aligned with [PVD.md](../PVD.md))
- **Architecture:** Browser-Only Phase 1 & Phase 2 via the `/impeccable`-style `localhost` bridge; filesystem-backed `brand-kit/<name>/`; zero human CLI.

---

## 1. Brand Kit Structure (Filesystem: `brand-kit/<name>/`)

Brand kits live on disk written by the local app server (never in browser `localStorage`).

1. **Tokens & Identity:** `kit.json`, `tokens.json`, `fonts/`, `assets/` (logos, marks).
2. **Default Media (`assets/defaults/`):** 12 images (`lifestyle-1..4`, `product-1..4`, `graphic-1..4`) with one-line descriptions so the agent chooses deliberately.
3. **Voice, Lexicon & Rules:** `playbooks/voice.md` (tone, audience, terms, standard CTA) and `rules/banned.json` (structured for future `vale.sh` rules). `rules/claims.json` applies only when strict mode is enabled later.
4. **Templates:** 5 pre-built, slot-tested base families (`og-card`, `post-card`, `carousel`, `banner`, `text`) themed automatically on Day 0. Net-new agency Figma designs convert to slotted HTML/CSS asynchronously in `templates/inbox/`.

---

## 2. Phase 1 — Browser-Only Brand Kit Onboarding (Target ~15 min)

Triggered from the user's desktop/agent app (Claude/ChatGPT/Codex), which starts `localhost` and opens the browser automatically.

```mermaid
flowchart TD
  A[User triggers Magnetize in desktop/agent app] --> B[Local bridge starts localhost and opens browser]
  B --> C[Step 1: Drop folder + website URL + brand guide PDF + 3-5 gold-standard copy samples]
  C --> D[Server writes uploads to brand-kit/<name>/ and extracts visual tokens]
  D --> E[Step 2: Agent mines guide + samples to draft playbooks/voice.md & rules/banned.json]
  E --> F[User edits plain-English 1-page voice & lexicon summary in browser]
  F --> G[Step 3: One-screen batch asset triage table — confirm or flip auto-classified files]
  G --> H[Step 4: Bind tokens/assets to 5 base families & run visual kit check]
  H --> I{Leftover placeholders or render errors?}
  I -- yes --> J[Show findings in browser; fix and re-check]
  J --> H
  I -- no --> K[Visual smoke proof in /review — user approves kit]
  K --> L[Ready for Phase 2: Marketer Review]
```

### Internal Agent CLI Only (Hidden from Human Users)
- Human-facing CLI commands (`init`, `kit import`, `story add`, `pin`, `stats`) are removed.
- Under the hood, the desktop/agent bridge calls only minimal internal commands (`serve`, `run`, `kit check`).

---

## 3. Phase 2 — Browser-Only Marketer Review

1. Paste source text (story, transcript, brief, or email), **select audience**, and **state the goal**.
2. Active agent (using the user's existing subscription or API) drafts `plan.md` and `copy.md` only.
3. Deterministic checks (`src/check.ts`) and optional cross-provider advisory critic run automatically.
4. Marketer reviews rendered variants in `/review`, submits any copy edits back to the agent, approves exact hashed versions, and exports ready-to-post PNGs + copy `.txt`/`.md` + `manifest.json`.

---

## 4. Eval & Pilot Readiness

Before broadening claims, run one **timed human pilot** with a non-technical marketer on a prepared kit (measuring actual setup and review time) alongside automated fixtures covering a story, transcript, launch brief, rambling email, and prompt injection.
