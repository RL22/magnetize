# Product Vision Document (PVD) — Magnetize

- **Product Name:** `Magnetize` *(formerly codenamed `dialed`)*
- **Status:** Locked MVP Scope (2026-12-05)
- **Source of Truth:** Consolidates [PRODUCT.md](PRODUCT.md), [README.md](README.md), [docs/agent-contracts.md](docs/agent-contracts.md), and [docs/brand-kit-flows.md](docs/brand-kit-flows.md).

---

## 1. Vision & Core Wedge

**Marketers ship on-brand copy variants without touching layout.**

The real product is **copywriting and brand consistency at scale**: a lean marketing team drops in raw source text (a customer story, transcript, email, or brief) and gets back a linked set of channel-ready assets built strictly inside approved brand templates, fonts, colors, and imagery—reviewed and approved by a human in the browser before export.

---

## 2. Target Buyer & Operating Model

- **Primary Pilot Persona:** Lean Day-0 Head of Marketing (e.g., a Day-0 head of marketing) prioritizing high-impact hires over in-house production designers.
- **Agency Boundary:** The external design agency (or brand designer) produces the brand guidelines and master templates once, and is engaged again for net-new asset designs/templates. Day-to-day campaign production runs in-house without breaking the brand.
- **Compliance & Source Responsibility (MVP):** **No PHI screening in MVP.** The user is solely responsible for providing compliant, permitted source text (public, synthetic, or cleared copy) and editing/approving final copy for compliance.

---

## 3. MVP Scope (Path A — Review Pipeline Only)

### What Ships in MVP
1. **5 Deterministic Pipeline Families:** `og-card`, `post-card`, `carousel`, `banner`, and `text` (`src/families/`).
2. **Copy-Only Agent Boundary:** Agents write `plan.md` and `copy.md` only—never raw HTML/CSS. Approved brand-kit templates assemble the rendered assets.
3. **Linked Asset Sets (`set:<name>`):** Shared copy propagates across variants in a set; explicit per-variant overrides are visible, and locked kit slots block unauthorized changes.
4. **Deterministic Structural & Brand-Rule Checks (`src/check.ts`):** Blocks empty required slots, length overflows, invalid IDs/image keys/URLs, banned wording, and internal labels.
5. **Browser-Only Marketer Review (`/review`):** Marketers paste source text, inspect rendered assets with their brand kit loaded, read advisory cross-provider critic notes, approve the exact hashed version on screen, and export local files. Nothing publishes automatically.

### Explicitly Out of MVP (Deferred)
- **Visual Canvas Editor (`/editor/`, `vendor/stencil-studio/`):** Stays dev-only / operator-only in MVP. Editor exports are unchecked drafts and are **not** connected to `/review` approvals or linked sets. Bridging `/editor/` into versioned approval is **Milestone 2**.
- **Strict Claim Grounding & Deterministic Prose Linting (`vale.sh`):** Turned off by default (`src/policy.ts`, `ADR-20261204-user-owns-claims`). Automated claim/style enforcement (including `vale.sh` integration) is one of the last features to complete.
- **PHI Screening & Regulated-Industry Modes:** Not in MVP.
- **Multi-User Cloud Sharing & Approval Roles:** Local-first single-operator pilot first; hosted team review is post-MVP.

---

## 4. Two-Phase User Journey & Streamlined Onboarding

### Phase 1 — Brand Kit Setup (Browser-Only in MVP, Target ~15 min)
*Target user: non-technical marketers (Claude/ChatGPT Desktop users — **zero terminal or CLI**). Triggered from the user's desktop/agent app, auto-opens `localhost` in the browser, and round-trips edits back to the active agent using their existing subscription or API.*

1. **Drop One Folder + Site URL:** User uploads/drops their website URL, brand guide PDF (if any), 3–5 *"gold standard"* past posts/emails, and a folder of logos/fonts/photos in the browser. Visual tokens (`tokens.json`, colors, font names) are extracted automatically.
2. **Auto-Draft Voice & Lexicon:** System mines the guide + 3–5 gold-standard copy samples to draft `playbooks/voice.md` and `rules/banned.json` (structured for future `vale.sh` rules). User edits a plain-English 1-page summary in the browser.
3. **One-Screen Batch Asset Triage:** Auto-classify uploaded files (`brand-asset`, `fonts/`, `default-image` with drafted 1-line descriptions) in one browser table so the user confirms or flips roles in one click.
4. **Theme-First Base Templates + Visual Smoke Proof:** Bind tokens, fonts, logo, and default images onto the 5 pre-built base families immediately (zero agency wait on Day 0; custom agency designs go to `templates/inbox/` asynchronously). Render 1 sample source across all 5 families, flag any leftover sample placeholders, and let the user visually sign off before Phase 2.

### Phase 2 — Marketer Review (Browser-Only)
Once the brand kit is approved, marketers work solely in the browser:
1. Paste source text (story, transcript, brief, or email), **select audience**, and **state the goal**.
2. Generate and accept the asset set plan.
3. Review rendered variants and advisory critic notes.
4. Approve the exact rendered versions and export files.

*(Human review time is currently unmeasured; validate in a timed human pilot session before making quantitative speed claims.)*

---

## 5. Non-Negotiable Principles

1. **Page-only approval:** No agent or CLI command can approve or export; a human approves the exact version they saw.
2. **Copy + consistency over unconstrained generation:** Layouts stay locked to the brand kit; marketers ship copy variants without touching layout.
3. **Filesystem-backed brand kits:** Brand kits (`brand-kit/<name>/` — logos, fonts, default images, tokens, playbooks, rules) live on the **filesystem** written by the app server, never in browser `localStorage` (which caps at ~5–10 MB and clears with cache). `localStorage` holds tiny UI state only.
4. **Never auto-publishes:** Produces and exports files; the user decides where they go.
5. **Honest boundaries:** Never claim editor drafts are checked, never claim unmeasured review speeds, and never claim automated compliance/PHI protection in MVP.

---

## 6. Immediate Engineering Gaps to Close MVP

1. **One-command `localhost` browser bridge (the `/impeccable` pattern):** Triggered from the user's existing agent/desktop app (Claude/ChatGPT/Codex), auto-opens `http://127.0.0.1:<port>` in the browser, and round-trips browser edits/requests back to the active agent session—zero terminal commands for the user.
2. **In-browser Phase 1 Onboarding UI:** Drag-and-drop folder/URL upload writing to local `brand-kit/<name>/`, one-screen asset triage table, plain-English voice/lexicon editor.
3. **Voice/lexicon miner:** Draft `playbooks/voice.md` + `rules/banned.json` from 3–5 sample copy files.
4. **Visual `kit check`:** Render all 5 families and block unchanged sample placeholders.
5. **Timed human pilot:** Measure real review time with a non-technical marketer.
6. **Late-stage feature:** `vale.sh` prose/style linting + opt-in strict claim grounding (`MAGNETIZE_STRICT_CLAIMS=1`).

---

## 7. Locked Upfront Decisions (2026-12-05)

1. **Distribution & Architecture:** **Localhost browser bridge** (the `/impeccable` pattern)—triggered from the user's desktop/agent app, opens `localhost` in the browser for Phase 1 onboarding and Phase 2 review/edits, and sends browser edits back to the active agent session.
2. **Model Auth:** **User's existing subscription or API** (works natively because execution runs through the user's own local desktop/agent session—no third-party OAuth proxying).
3. **MVP Export Bundle:** **Ready-to-post PNGs + copy `.txt`/`.md` + `manifest.json`** (no editable SVG/print PDF in MVP).
4. **Agency Net-New Template Handoff:** **Agency delivers Figma link** → Magnetize/operator converts it into a slotted HTML/CSS family.
