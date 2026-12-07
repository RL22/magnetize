# PRD — Magnetize Phase 2: Campaign Creation, Review & Approval (`/review`)

- **Status:** Draft v1 (2026-12-06)
- **Owner:** Magnetize Product / Engineering
- **Sources of Truth:** [PVD.md](../PVD.md), [AGENTS.md](../AGENTS.md), [CONTEXT.md](../CONTEXT.md), [ADR-20261205](adr/ADR-20261205-localhost-browser-bridge.md), [review-ux-critique.md](review-ux-critique.md), [production-asset-workflows.md](production-asset-workflows.md)

---

## 1. Objective & Scope

Enable a non-technical marketer to go from a **finished Brand Kit** (`/onboarding`) to an **approved, ready-to-post multi-channel asset bundle** (`/review`) in one browser flow—without touching layout, HTML/CSS, or the terminal.

### Hard Boundaries (Locked)
- **Path A Only:** Zero `/editor/` or `vendor/stencil-studio/` code.
- **Copy-Only Agent Boundary:** Agents edit `plan.md` and `copy.md` only. Layouts stay locked to the brand kit's 5 deterministic families (`og-card`, `post-card`, `carousel`, `banner`, `text`).
- **Page-Only Approval & Export:** No CLI verb or agent can approve or export; a human approves the exact rendered hash in `/review`.
- **Filesystem-Backed Brand Kits:** Brand kits live in `brand-kit/<slug>/` (never `localStorage`).
- **Stack:** Bun HTTP server (`127.0.0.1:<port>`), vanilla HTML/ESM, Basecoat UI `0.3.2` + Tailwind v4 CDN (zero React/Vite).
- **Compliance (MVP):** No PHI screening; user owns source compliance. `vale.sh` and `MAGNETIZE_STRICT_CLAIMS=1` remain deferred to late MVP.

---

## 2. Entry & Transition: Phase 1 Setup → Phase 2 Create New

The transition from `/onboarding` Step 7 ("Launch Campaign in /review") to `/review?kit=<slug>&new=1` is currently leaky. Phase 2 must make this handoff seamless and deterministic.

### Required Transition Behavior
1. **Campaign-Scoped Kit Binding (`?kit=<slug>`):**
   - Never rely solely on process-wide `process.env.MAGNETIZE_KIT` mutation across tabs.
   - `GET /api/brand-kit?kit=<slug>` resolves the requested kit read-only for that tab without stomping sibling tabs.
   - `POST /api/stories` persists `kit: "<slug>"` in `brief.json` at creation time so every campaign is permanently bound to its brand kit.
   - **URL conflict rule:** If both `?kit=<A>` and `?story=<S>` are present and story `<S>` belongs to kit `<B>`, the story's recorded kit `<B>` wins; `/review` syncs the URL to `?kit=<B>&story=<S>` and shows a subtle notice (`Switched to <B> for campaign <S>`).
   - Header includes a **Brand Kit Switcher** (`<select>`) alongside `Brand Setup` (`/onboarding`) that navigates to `/review?kit=<slug>&new=1` cleanly.
2. **Focused "Create New Campaign" Mode (`?new=1` or `+ New Campaign`):**
   - When arriving with `?new=1` (from onboarding) OR when clicking `+ New Campaign` in the campaign toolbar, `/review` enters a clean **Create New** view:
     - The **New Campaign Brief** card is open, focused, and primary (not stacked awkwardly above an unrelated older campaign's asset grid).
     - The campaign switcher shows `New Campaign` as selected; older campaigns remain one click away in `#story-select` or via a `← Back to existing campaigns` link.
     - Pre-populates the **Audience** dropdown with the active kit's confirmed ICPs (`sources/business.json`), and offers a 1-click **"Use my brand positioning as a test brief"** prefill for Day-0 smoke runs.
   - Once the marketer submits the brief, `/review` transitions smoothly to `/review?kit=<slug>&story=<storyId>` (in `serve` mode) or displays the bridge handoff state (in `bridge` mode).
3. **Explicit Execution Modes (`serve` vs. `bridge`):**
   - `GET /api/brand-kit` reports `mode: "bridge" | "serve"`.
   - **In `bridge` mode (`bun src/cli.ts bridge review`):** `runBridge()` (`src/bridge.ts`) intentionally closes the HTTP server 100ms after `/api/bridge/submit`. Therefore, submitting intake, plan revision, or feedback posts to `/api/bridge/submit` and transitions the page to a clean **Handoff Complete** card (*"Sent to your assistant — return to your desktop app; `/review` will reopen when your plan or assets are ready"*) instead of attempting dead polling against a closed server.
   - **In `serve` mode (`bun src/cli.ts serve`):** Submitting intake calls `POST /api/stories/:id/confirm` (never calling `/api/bridge/submit` without a listener), stays open, and polls `GET /api/stories/:id` every `2s` while any run is `queued` or `running` (`Drafting plan…` → `Writing copy…` → `Rendering previews…`) with a `Cancel` button (`POST /api/runs/:runId/cancel`). Plan accept/revise and per-asset changes likewise execute locally via `serve.ts`.

---

## 3. Core Phase 2 User Journey (4 Stages)

### Stage 1 — Campaign Brief Intake
- **Inputs:**
  - `Audience` (`<select>`, populated from active kit's `sources/business.json` ICPs).
  - `Goal` (`<input>`, optional; e.g. `"Book 15-minute product demos"`).
  - `Source Material` (`<textarea>`, required; customer story, transcript, brief, email, or notes).
- **Validation:** Submit button (`Generate On-Brand Assets`) stays disabled until `Source Material` is non-empty; inline helper explains that every stat and quote comes strictly from the source.
- **Output:** Creates `storyId` (`POST /api/stories`), persists `brief.json` (`{ audience, goal }`), and initiates Stage 2 (Plan).

### Stage 2 — Plan Review & Approval Gate (`plan.md`)
*Currently missing from `web/review.html` despite existing backend routes in `src/serve.ts`.*

- **When Shown:** Whenever an agent has written `plan.md` and `!accepted` (before `copy.md` generation begins).
- **What the Marketer Sees:**
  - Proposed asset table/cards parsed from `agents[].plan`: `jobId`, `family` (`og-card`, `post-card`, `carousel`, `banner`, `text`), `channel`, `layout`, `imageKey`, and linked set badge (`set:<name>`).
  - Any `plan.errors` highlighted inline with destructive styling (blocks `Accept Plan` until resolved).
- **Actions:**
  - **Accept Plan** (Primary `.btn` when `plan.errors.length === 0`): calls `POST /api/stories/:id/agents/:agent/plan/accept` with `{ planHash }`, then transitions to live copy/render polling.
  - **Request Plan Changes** (`.btn-aa`): opens an inline feedback input wired to `POST /api/stories/:id/agents/:agent/plan/revise` with `{ text }`.

### Stage 3 — Asset Review, Linked Sets & Dual-Mode Editing
- **Asset Grid (`#assets-grid`):**
  - Displays every variant in the campaign with:
    - Channel + Family label, `set:<name>` badge (indicating shared copy propagation), and status badge (`Blocked`, `Needs Review`, `Ready`, `Approved`).
    - **Visual previews:** `og-card`, `post-card`, `banner` PNG renders with retry fallback; `carousel` renders an interactive **multi-slide pager** (`Prev` / `Next`, `Slide 1 of N`, clickable slide pills via `/api/jobs/:jobId/preview/:hash/slide/:n`).
    - **Text previews:** Structured slot-by-slot formatted cards (`text` family).
  - **Deterministic Checks (`findings`):**
    - `BLOCK` findings render in destructive red and disable `Approve`.
    - `REVIEW` findings render in amber with explicit note `(you can still approve)`.
  - **Advisory Second Opinion (`#critic-banner`):**
    - Collapsible banner showing non-blocking cross-provider critic notes (`jobId · slot (kind): message`), capped at 6 initially with `Show all N`.
    - Optional `Run Second Opinion` button (`POST /api/stories/:id/agents/:agent/review`) when a second provider is detected via `GET /api/reviewer`.
- **Dual-Mode Edit (Safe, Linked-Set Aware, Non-Destructive):**
  1. **Inline Slot Quick Edit (Instant, No Agent Wakeup):**
     - Clicking `Quick Edit` on **any** family (visual OR text) opens structured slot inputs pre-filled from `version.resolved.values` alongside slot provenance (`inherited` from `set:<name>`, `override`, or `locked`)—**never an empty textarea**.
     - **Linked-Set & Lock Safety:**
       - `locked` kit slots render read-only with a lock badge and cannot be edited.
       - Editing a slot inherited from `set:<name>` defaults to **"Update shared set (`set:<name>`)"** (preserving propagation across variants), with an explicit toggle for **"Override this variant only"** so inherited slots never silently turn into overrides.
     - **Precondition Gate:** Requires `{ hash, planHash }` matching the currently rendered asset and accepted plan; returns `409 Conflict` if the plan is unaccepted or the asset changed on disk (never writes `copy.md` before verifying preconditions).
     - Patches only the target slot(s) in `copy.md` (preserving all sibling jobs), re-runs `src/check.ts`, and re-renders in place with inline error feedback on budget/banned-word violations.
  2. **Per-Asset Request Changes (Targeted Agent Revision):**
     - Clicking `Request Changes` on a card opens a compact feedback box wired to `POST /api/jobs/:jobId/changes` (`serve` mode) or `/api/bridge/submit` (`bridge` mode) with `{ hash, text }`, triggering a targeted rewrite for that job while keeping layout locked.
  3. **Request a Full Rewrite (Campaign-Wide Revision):**
     - Shown only when `assets.length > 0`; dynamically selects active agent(s) (never hardcoded `'claude'`) and submits `review.revise` via bridge (in `bridge` mode) or triggers `generate()` (in `serve` mode).

### Stage 4 — Page-Only Approval & Export
- **Single Primary CTA Per State:**
  - `approvedCount === 0 && readyCount > 0` → `Approve All Ready (N)` is primary `.btn`; `Export Approved Bundle (0/T)` is `.btn-aa` (disabled).
  - `approvedCount > 0` → `Export Approved Bundle (A/T)` promotes to primary `.btn`; `Approve All Ready (N)` demotes to `.btn-aa`.
- **Exact-Hash Integrity:**
  - Per-card `Approve` posts `{ hash }` to `POST /api/jobs/:jobId/approve`.
  - Bulk `Approve All Ready` posts the exact `seen` `{ jobId, hash }[]` array to `POST /api/stories/:id/approve-clean`, which returns `{ approved: string[], skippedStale: string[] }` (or `409 Conflict` when all seen assets are stale so stale hashes are never silently skipped).
  - Any `409 Conflict` or non-empty `skippedStale` triggers the assertive `#review-error` banner with a 1-click `Refresh Campaign` recovery button.
- **Export Bundle:**
  - `POST /api/stories/:id/export` writes approved PNG renders, `.txt`/`.md` copy files, and `manifest.json` to the local export directory and displays the exact output path in `#review-status`.

---

## 4. API & Data Contract Deltas (`src/serve.ts`)

Most endpoints already exist in [src/serve.ts](../src/serve.ts). Only **5 small deltas** are needed to close all Phase 2 gaps:

| # | Endpoint / Payload | Current State | Phase 2 Delta |
| :--- | :--- | :--- | :--- |
| 1 | `GET /api/brand-kit?kit=<slug>` & `POST /api/stories` | Ignores `?kit=`; kit state is process-wide only | Resolve `?kit=<slug>` read-only per request, expose `kits[]` + `mode: 'bridge' \| 'serve'`, and persist `kit` slug inside `brief.json` per campaign |
| 2 | `GET /api/stories/:id` (`storyView`) | Returns `text` slots only for `family === 'text'`; omits visual slots & provenance | Include `slots` (`value`, `provenance: 'inherited' \| 'override' \| 'locked'`, `setName`) for **all** families + story's `kit` slug |
| 3 | `POST /api/jobs/:jobId/slots` | `copy-inline` overwrites entire `copy.md` before checking plan acceptance | Require `{ hash, planHash, scope: 'set' \| 'variant', slots }`, verify accepted plan + current hash (`409` on mismatch), patch only targeted slots, then run `run()` |
| 4 | `POST /api/stories/:id/approve-clean` | Silently filters out stale hashes and returns `200` | Return `{ approved, skippedStale }` and `409` when all submitted items are stale so UI prompts `Refresh Campaign` |
| 5 | `POST /api/stories/:id/confirm` & `/plan/accept`, `/plan/revise` | Exist in `serve.ts`, unused by `review.html` | Auto-call `/confirm` in `serve` mode with 2s polling; wire Stage 2 Plan Gate UI; use clean Handoff card in `bridge` mode |

---

## 5. UX, Accessibility & Verification Gates

- **WCAG 2.2 Level AA:** Preserve skip link, `<main id="main-content">`, `<h1>`→`<h2>`→`<h3>` hierarchy, `:focus-visible` outlines, `.btn-aa` contrast tokens, `role="status"` for progress/success, and `role="alert"` strictly for errors.
- **Error Recovery:** Every `fetch()` uses `apiFetch()` with inline or banner recovery (`Refresh Campaign` on `409`, `Try Again` on transient failures).
- **Automated Verification:** Extend `test/review-ui.test.ts` to assert:
  1. `?kit=<slug>&new=1` activates the requested kit and enters clean Create New mode.
  2. Intake triggers `/confirm` in `serve` mode and renders polling state.
  3. Plan Gate renders `plan.md` items and calls `/plan/accept` / `/plan/revise`.
  4. Quick Edit prefills visual card slots and patches only the edited job without wiping siblings.
  5. Per-card `Request Changes` posts `{ hash, text }` to `/api/jobs/:jobId/changes`.
- **Merge Gate:** `bun test` and `bunx tsc --noEmit` must pass with 0 errors.

---

## 6. Phased Delivery Plan

| Slice | Scope | Estimate |
| :--- | :--- | :--- |
| **P0 — Handoff & Live Generation** | `?kit=<slug>` binding, clean `?new=1` Create New view, brand kit switcher, auto-`/confirm` in `serve` mode + 2s run polling + cancel | ~45 min |
| **P0 — Plan Gate UI** | Render `agents[].plan` table/cards with `Accept Plan` and `Request Plan Changes` wired to existing `/plan/accept` & `/plan/revise` | ~30 min |
| **P1 — Safe Slot Quick Edit & Card Changes** | Expose `slots` in `storyView`, job-scoped slot patch endpoint (no full `copy.md` wipe), per-card `Request Changes` button | ~45 min |
| **P1 — Second Opinion Trigger & Polish** | Wire `Run Second Opinion` button when a cross-provider reviewer is available; update `test/review-ui.test.ts` | ~25 min |
| **Deferred (Post-MVP)** | `vale.sh` prose linting, `MAGNETIZE_STRICT_CLAIMS=1`, 2× Retina `partner_logo` / schematic UI card presets (`production-asset-workflows.md`), hosted multi-user review | Post-pilot |
