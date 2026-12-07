# `/review` UI/UX Audit — Dembrandt Pipeline Critique

**Target:** `web/review.html` and supporting `/review` endpoints in `src/serve.ts`  
**Stack Constraints:** Vanilla HTML/ESM + Tailwind CSS v4 CDN + Basecoat CSS `0.3.2` (zero React/Vite), loopback-only human approval gate (`AGENTS.md`).  
**Reference Benchmark:** `web/onboarding.html` (which already establishes Magnetize's AA-compliant `--aa-*` tokens, `.btn-aa` secondary button, and `:focus-visible` focus rings).

---

## Dembrandt Pipeline Coverage (Stages 1–6)

| Stage | Status | Sub-Skills Applied / Rationale |
|---|---|---|
| **Stage 1 — Brand Foundation** | **Skipped (settled)** | Magnetize's neutral monochrome Basecoat chrome (`--aa-ink: #18181b`, `--aa-muted: #52525b`, `--aa-surface: #ffffff`, `--aa-subtle: #f4f4f5`, `--aa-border: #d4d4d8`) is already established in `web/onboarding.html` so app chrome never competes with brand-kit previews. Cross-page drift is audited under Stages 2–3. |
| **Stage 2 — Design Tokens & Scales** | **Ran** | `dmb-button-states`, component-family consistency, status color semantics. |
| **Stage 3 — Layout & Structure** | **Ran** | `dmb-visual-emphasis-and-hierarchy`, `dmb-gestalt-ui-organisation`, macro consistency with `web/onboarding.html`. |
| **Stage 4 — Components & Interaction** | **Ran** | `dmb-form-design`, `dmb-notifications-and-recovery`, `dmb-authentic-product-representation`. |
| **Stage 5 — UX Polish** | **Ran** | `dmb-user-flows-and-guided-paths`, loading states, micro-interactions. |
| **Stage 6 — Accessibility & Technical Gate** | **Ran** | `dmb-wcag-accessibility` (WCAG 2.2 Level AA / EN 301 549), semantic HTML. Hard ship gate. |

---

## 1. Blockers (Must Fix Before Ship)

Fails a hard gate: WCAG 2.2 AA violation, broken core flow, data-loss hazard, or dead end.

### B1. Carousel Multi-Slide Preview Dead End (Cannot Inspect Slides 2..N Before Approving)
- **Stage:** Stage 4 (`dmb-authentic-product-representation`) & Stage 5 (`dmb-user-flows-and-guided-paths`)
- **Element / Lines:** `web/review.html` lines 203–207 (`#assets-grid` preview renderer) vs `src/serve.ts` lines 78–80 (`storyView` returns `slides`) & lines 542–558 (`GET /api/jobs/:jobId/preview/:hash/slide/:n`)
- **What is wrong:** `src/serve.ts` already computes `a.slides` and serves individual carousel slide PNGs at `/api/jobs/:jobId/preview/:hash/slide/:n`, but `web/review.html` ignores `a.slides` and only renders a single `<img src="/api/jobs/${a.jobId}/preview/${a.hash}">`. Because `/review` is Magnetize's mandatory human approval gate, reviewers are forced to approve multi-slide carousels blind without ever seeing slides 2..N.
- **Concrete Basecoat-compatible fix:** When `a.family === 'carousel' && a.slides > 1`, render a vanilla ESM slide pager inside the asset card:
  - Image element starting at `/api/jobs/${a.jobId}/preview/${a.hash}/slide/1` with `data-slide="1"` and `data-total="${a.slides}"`.
  - Controls bar using `.btn-aa` (`Prev` / `Next` buttons with `aria-label`), a live `Slide 1 of N` indicator, and clickable slide pills (`aria-current="true"` on active slide) so reviewers can inspect every slide before approving.

### B2. Destructive Quick Edit Flow + Missing Accessible Label & Disclosure ARIA
- **Stage:** Stage 4 (`dmb-form-design`, `dmb-notifications-and-recovery`) & Stage 6 (`dmb-wcag-accessibility` — WCAG 1.3.1, 3.3.2, 4.1.2)
- **Element / Lines:** `web/review.html` lines 225–230, 245–261 (`.quick-edit-btn`, `#edit-${a.jobId}`, `.save-inline-btn`) vs `src/serve.ts` lines 185–193 (`POST /api/stories/:id/agents/:agent/copy-inline`)
- **What is wrong:**
  1. **Data-loss bug:** `src/serve.ts:190` overwrites the agent's *entire* `copy.md` (`writeFileSync(join(dir, 'copy.md'), copyText)`), but `web/review.html:228` opens an **empty** `<textarea placeholder="Paste updated copy block for ${esc(a.jobId)}…">`. Pasting copy for one job silently wipes every other asset's copy in that agent's `copy.md`.
  2. **WCAG 3.3.2 & 4.1.2 failures:** The `<textarea>` has no `<label>` (relying solely on a disappearing placeholder), and `.quick-edit-btn` lacks `aria-expanded="false"` and `aria-controls="edit-${esc(a.jobId)}"`.
  3. **No Cancel or error handling:** Clicking `.save-inline-btn` with a failing response or `result.exit !== 0` gives zero feedback and leaves the user stuck.
- **Concrete Basecoat-compatible fix:**
  - Include the current agent `copy.md` (or per-job section) in `storyView` (`src/serve.ts:64–75`) so the textarea pre-fills with real content (and label it clearly if it edits the agent's full `copy.md`).
  - Add `<label for="edit-text-${esc(a.jobId)}" class="label text-xs">Updated copy for ${esc(a.jobId)}</label>` and `id="edit-text-${esc(a.jobId)}"`.
  - Add `aria-expanded="false" aria-controls="edit-${esc(a.jobId)}"` to `.quick-edit-btn` and toggle `aria-expanded` on click.
  - Add a `Cancel` `.btn-aa` button, a loading state on `Save & Re-Render`, and an inline `<p class="text-xs text-destructive" role="alert">` displaying server/render errors when `!res.ok || !data.ok`.

### B3. Missing `<h1>`, Broken Heading Hierarchy, Missing Skip Link, and Missing `:focus-visible` Styles
- **Stage:** Stage 6 (`dmb-wcag-accessibility` — WCAG 1.3.1, 2.4.1, 2.4.7, 2.4.11)
- **Element / Lines:** `web/review.html` lines 9–14 (`<style>`, `<body>`), line 17 (`<span>Magnetize</span>`), line 27 (`<main>`), line 65 (`<section>`), line 85 (`<h2>Request a Full Rewrite</h2>`), line 180 (`<h3>`), line 215 (`<h3>`)
- **What is wrong:**
  1. The page has **no `<h1>`** at all. It jumps to `<h3>` inside `#critic-banner` and `#assets-grid` with no parent `<h2>`, while the first `<h2>` appears near the bottom in `#revise-card`.
  2. No "Skip to main content" link as the first focusable element, and `<main>` has no `id="main-content"`.
  3. Unlike `web/onboarding.html:18–21`, `web/review.html` defines **no `:focus-visible` ring**, leaving `<summary>`, links, inputs, and buttons without a guaranteed high-contrast 2px focus indicator.
- **Concrete Basecoat-compatible fix:**
  - Add `<a href="#main-content" class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 btn-aa">Skip to main content</a>` as the first child of `<body>`, and add `id="main-content"` to `<main>`.
  - Add a visible `<h1 class="text-xl font-semibold tracking-tight">Review &amp; Approve</h1>` at the top of `<main>` (or make the campaign review section heading `<h1>` and nest `<h2>` for "New Campaign Brief", "Campaign Assets", and "Request a Full Rewrite", with `<h3>` strictly inside cards/banners).
  - Copy the `:focus-visible` rule from `web/onboarding.html` into `<style>` covering `a, button, summary, input, textarea, select`:
    ```css
    a:focus-visible, button:focus-visible, summary:focus-visible,
    input:focus-visible, textarea:focus-visible, select:focus-visible {
      outline: 2px solid var(--aa-ink);
      outline-offset: 2px;
    }
    ```

### B4. Silent API Failures & Zero Recovery Path Across Core Gate Actions
- **Stage:** Stage 4 (`dmb-notifications-and-recovery`)
- **Element / Lines:** `web/review.html` lines 110–113 (`loadBrandKit`), 139–142 (`loadStories`), 165–169 (`loadStoryView`), 236–243 (`.approve-one-btn`), 251–261 (`.save-inline-btn`), 295–301 (`#approve-clean-btn`), 303–314 (`#export-btn`), 316–323 (`#send-revise-btn`)
- **What is wrong:** Nearly every `fetch()` call ignores non-2xx responses and lacks `try/catch`. When `src/serve.ts` returns `409 Conflict` (e.g. `"this version changed; review it again"`, `"blocked assets cannot be approved"`), `404`, or `500`, the UI shows **nothing**:
  - `#kit-badge` stays stuck on `"Loading brand kit…"` if `/api/brand-kit` fails.
  - Switching campaigns via `#story-select` leaves stale assets on screen if `/api/stories/:id` fails.
  - Clicking `Approve`, `Approve All Ready`, `Export Approved Bundle`, or `Send Feedback` silently fails with no message and no retry/refresh action.
- **Concrete Basecoat-compatible fix:**
  - Introduce a shared `apiFetch(url, opts)` wrapper that parses JSON error payloads (`data.error`) and throws structured `{ status, message }` errors.
  - Render a dismissible section-level error banner (`<div id="review-error" role="alert" class="hidden card border-destructive/50 bg-destructive/5 p-3 flex items-center justify-between gap-3">`) at the top of the review section containing the server error text plus a concrete recovery button (`Refresh Campaign` on `409`, `Try Again` on transient failures).
  - On `loadBrandKit()` failure, set `#kit-badge` to `"Brand kit unavailable"` with a link/retry instead of leaving `"Loading brand kit…"`.

### B5. Post-Intake Confirmation Immediately Hidden by Drawer Auto-Collapse (Dead-End Empty State)
- **Stage:** Stage 5 (`dmb-user-flows-and-guided-paths`) & Stage 4 (`dmb-notifications-and-recovery`)
- **Element / Lines:** `web/review.html` lines 149, 172, 188–191, 291–292
- **What is wrong:** Submitting `#submit-intake-btn` writes `"Campaign ${currentStoryId} created and sent to your assistant."` into `#intake-status` (inside `<details id="intake-drawer">`), then immediately calls `await loadStories()`, which executes `$('intake-drawer').open = false;` (line 149). The confirmation vanishes instantaneously, and the user lands on `"No rendered assets yet for this campaign."` with no explanation of what happens next, no refresh control, and `#revise-card` ("Request a Full Rewrite") prematurely visible (line 172) for a campaign with 0 assets.
- **Concrete Basecoat-compatible fix:**
  - Write the creation confirmation to the visible `#review-status` banner outside the drawer, clear `#source-text` after successful submit, and show a structured empty/waiting state inside `#assets-grid` (`"Waiting for your assistant to generate assets for ${currentStoryId}…"` + a `Refresh Assets` `.btn-aa` button).
  - Only unhide `#revise-card` when `currentView.assets.length > 0`.

### B6. Broken Live-Region Semantics (`role="alert"` Misused; `#review-status` Silent to Screen Readers)
- **Stage:** Stage 6 (`dmb-wcag-accessibility` — WCAG 4.1.3 Status Messages) & Stage 4 (`dmb-notifications-and-recovery`)
- **Element / Lines:** `web/review.html` lines 59 (`#intake-status`), 77 (`#review-status`), 96 (`#revise-status`)
- **What is wrong:**
  - `#review-status` (line 77) has **no `role="status"` or `aria-live="polite"`**, so screen readers never announce export success (`line 309`) or bulk-approval counts.
  - `#intake-status` (line 59) and `#revise-status` (line 96) hardcode `role="alert"` even for routine progress (`"Saving brief…"`) and success messages, aggressively interrupting assistive technology.
- **Concrete Basecoat-compatible fix:**
  - Set `role="status" aria-live="polite"` on `#review-status`, `#intake-status`, and `#revise-status` for progress/success updates.
  - Use a dedicated `role="alert"` element (or dynamically switch `role="alert"` only on error strings with destructive styling and a `✗` prefix) strictly for errors.

### B7. Hardcoded `agent: 'claude'` in Revision Bridge Submission
- **Stage:** Stage 4 / Stage 5 (Broken multi-agent flow)
- **Element / Lines:** `web/review.html` line 320 (`#send-revise-btn` click handler) vs `src/serve.ts` lines 64–75, 231–239
- **What is wrong:** Line 320 hardcodes `agent: 'claude'` when posting `review.revise` to `/api/bridge/submit`, breaking revisions for campaigns authored by `codex` (or multi-agent runs). Additionally, per-asset change requests (`POST /api/jobs/:jobId/changes`) are implemented in `src/serve.ts:231–239` but completely unexposed in the UI.
- **Concrete Basecoat-compatible fix:** Derive the active agent from `currentView.assets[0]?.agent` (or render a `<select>` when multiple agents contributed to the story) instead of hardcoding `'claude'`. Optionally expose a per-asset "Request Changes" toggle wired to `POST /api/jobs/:jobId/changes` with `{ hash, text }`.

---

## 2. Major (Fix This Iteration)

Breaks consistency, visual hierarchy, button contrast, or core UX principles.

### M1. Basecoat `.btn-outline` Low Contrast & Styling Drift vs `web/onboarding.html` (`.btn-aa`)
- **Stage:** Stage 2 (`dmb-button-states`) & Stage 6 (`dmb-wcag-accessibility` — WCAG 1.4.11 Non-text Contrast)
- **Element / Lines:** `web/review.html` lines 22, 58, 72, 95, 225 (`Brand Setup`, `Use my brand positioning as a test brief`, `Approve All Ready`, `Send Feedback to Assistant`, `Quick Edit`)
- **What is wrong:** `web/onboarding.html` (lines 10–29) introduced `--aa-ink: #18181b`, `--aa-border: #d4d4d8`, and `.btn-aa` specifically because Basecoat `0.3.2`'s default `.btn-outline` has faint border contrast and weak hover/active differentiation. `web/review.html` still uses `.btn-outline`, producing low-contrast secondary controls and jarring visual inconsistency between Step 1 (`/onboarding`) and Step 2 (`/review`).
- **Concrete Basecoat-compatible fix:** Port the `:root` `--aa-*` variables and `.btn-aa` styles (rest, hover, active, disabled, focus-visible) from `web/onboarding.html` into `web/review.html` and replace `.btn-outline` on secondary actions with `.btn-aa`.

### M2. Competing Primary CTAs & Inverted Toolbar Hierarchy
- **Stage:** Stage 3 (`dmb-visual-emphasis-and-hierarchy`)
- **Element / Lines:** `web/review.html` lines 57 (`#submit-intake-btn`), 72 (`#approve-clean-btn`), 73 (`#export-btn`), 224 (`.approve-one-btn`), 229 (`.save-inline-btn`)
- **What is wrong:** A campaign with 4 unapproved assets displays **6+ filled primary `.btn` buttons simultaneously**, cancelling out visual hierarchy. Worse, in the campaign toolbar (lines 72–73), `Export Approved Bundle` is styled as the primary `.btn` even when 0 assets are approved (disabled), while `Approve All Ready` — the actual next action — is styled as a recessed `.btn-outline`.
- **Concrete Basecoat-compatible fix:** Enforce **one primary CTA per view state**:
  - When `approvedCount === 0 && readyCount > 0`, style `#approve-clean-btn` as `.btn` (primary) and `#export-btn` as `.btn-aa` (disabled). Once `approvedCount > 0`, promote `#export-btn` to `.btn` (primary) and demote `#approve-clean-btn` to `.btn-aa`.
  - Style per-card `.approve-one-btn` as `.btn-aa` (with a checkmark icon when approved) so individual cards don't compete with the primary toolbar CTA.

### M3. Missing Loading States & Double-Submission Protection on All Async Buttons
- **Stage:** Stage 2 (`dmb-button-states`) & Stage 4 (`dmb-form-design`)
- **Element / Lines:** `web/review.html` lines 236–243, 251–261, 276–323
- **What is wrong:** None of the 6 async buttons disable themselves or show a busy state during `fetch()`. Rapid double-clicks on `Generate On-Brand Assets` create duplicate stories; double-clicking `Export Approved Bundle` or `Send Feedback` triggers duplicate exports and bridge events.
- **Concrete Basecoat-compatible fix:** Add a small `runButtonAction(btn, busyText, fn)` helper that disables `btn`, sets `aria-busy="true"`, preserves button width (`min-w`), displays a lightweight inline CSS spinner + `busyText` (e.g. `"Exporting…"`), and restores the original label/state in `finally`.

### M4. Broken "Approve All Ready" Enabled State & Missing Campaign Progress Summary
- **Stage:** Stage 3 (`dmb-gestalt-ui-organisation`, `dmb-visual-emphasis-and-hierarchy`) & Stage 5 (`dmb-user-flows-and-guided-paths`)
- **Element / Lines:** `web/review.html` lines 66–75, 170–171 vs `src/serve.ts` lines 240–250
- **What is wrong:** Line 170 enables `#approve-clean-btn` whenever `currentView.assets.length > 0`, even when **0 assets are eligible** (e.g. all already approved, or all have `BLOCK`/`REVIEW` findings). Clicking it silently returns `{ approved: [] }`. Additionally, users have no summary count of how many assets are approved, ready, needing review, or blocked.
- **Concrete Basecoat-compatible fix:**
  - Compute `readyAssets` using the exact same predicate as `src/serve.ts:244–246` (`a.hash && !a.approved && !a.changesRequested && !a.findings.some(f => f.sev === 'BLOCK' || f.sev === 'REVIEW')`).
  - Disable `#approve-clean-btn` when `readyAssets.length === 0` and update its label to `Approve All Ready (${readyAssets.length})`.
  - Update `#export-btn` label to `Export Approved Bundle (${approvedCount}/${total})`.
  - Render a compact summary line directly under the toolbar: e.g. `2 of 4 approved · 1 ready · 1 needs fix`.

### M5. Form Design Gaps on Intake & Rewrite Forms (`<form>`, `aria-describedby`, Required Indicator)
- **Stage:** Stage 4 (`dmb-form-design`) & Stage 6 (`dmb-wcag-accessibility` — WCAG 3.3.2)
- **Element / Lines:** `web/review.html` lines 34–61 (Intake), lines 88–98 (Rewrite)
- **What is wrong:**
  1. Neither form is wrapped in a `<form>` element (preventing native submit semantics and form landmarks).
  2. `#goal-input` (line 47) and `#revise-notes` (line 91) have helper `<p>` elements (lines 48, 92) that are **not** linked via `id` + `aria-describedby`.
  3. `Source Material` (line 52) is required to enable submission, but has no required indicator (`*` + legend) while `Goal` is marked `(optional)` and `Audience` has no helper text.
  4. `#source-text` placeholder (`"Paste customer story, transcript, launch brief, or email…"`) is an instruction rather than an example, and leaving it empty on blur gives no inline hint explaining why submit is disabled.
- **Concrete Basecoat-compatible fix:**
  - Wrap both form sections in `<form id="intake-form" novalidate>` and `<form id="revise-form" novalidate>` using `type="submit"` buttons.
  - Add `id="goal-helper"` / `aria-describedby="goal-helper"` and `id="revise-helper"` / `aria-describedby="revise-helper"`.
  - Add `<abbr title="Required" class="no-underline text-destructive ml-0.5">*</abbr>` to `Source Material`, concise helper text under `Audience`, and blur validation that displays an inline hint when `#source-text` is blurred empty.

### M6. All Findings Rendered in Destructive Red & Raw Internal IDs Shown in Campaign/Card Chrome
- **Stage:** Stage 2 (Status Colors) & Stage 4 (`dmb-authentic-product-representation`)
- **Element / Lines:** `web/review.html` lines 150 (`#story-select`), 209 (`findingsHtml`), 215–216 (card header)
- **What is wrong:**
  1. Line 209 wraps **every** finding (`BLOCK`, `REVIEW`, `WARN`, `INFO`) in `<ul class="text-xs space-y-1 text-destructive">`, making advisory warnings look identical to hard approval blockers and relying on color + raw `[SEV]` text without clear status labels.
  2. `#story-select` (line 150) lists only raw `s.storyId` values, and asset cards (lines 215–216) show raw `a.jobId` and unformatted `family · channel` without slide count or agent attribution.
- **Concrete Basecoat-compatible fix:**
  - Differentiate finding severity visually and textually: `BLOCK` items get a red indicator (`✗ Blocker: ...`), while `REVIEW`/`WARN` items use amber/neutral styling (`⚠ Review: ...`) with a note that the human can still approve.
  - Format card subtitles cleanly (e.g. `LinkedIn · Carousel (5 slides) · claude`) and include a human-readable campaign label or snippet in `#story-select` options if exposed by `/api/stories`.

### M7. Race Condition Between `loadBrandKit()` and `loadStories()` Breaks `?new=1` Deep-Link
- **Stage:** Stage 5 (`dmb-user-flows-and-guided-paths`)
- **Element / Lines:** `web/review.html` lines 134–136, 149, 325–326 vs `src/serve.ts` line 307 (`reviewUrl: /review?kit=...&new=1`)
- **What is wrong:** `loadBrandKit()` and `loadStories()` run concurrently on page load. When `/onboarding` finishes and sends the user to `/review?kit=<slug>&new=1`, `loadBrandKit()` sets `$('intake-drawer').open = true` (line 135), but if `loadStories()` resolves after it and any story exists, line 149 (`$('intake-drawer').open = false`) immediately collapses the drawer the user was explicitly routed to open.
- **Concrete Basecoat-compatible fix:** Read `const forceNew = new URLSearchParams(location.search).get('new') === '1';` once at top-level, and guard line 149 with `if (!forceNew) $('intake-drawer').open = false;`.

### M8. Critic Banner Silently Truncates at 6 Items & Lacks Collapse/Dismiss Control
- **Stage:** Stage 3 (`dmb-gestalt-ui-organisation`) & Stage 4 (`dmb-notifications-and-recovery`)
- **Element / Lines:** `web/review.html` lines 78, 177–185 (`#critic-banner`)
- **What is wrong:** `.slice(0, 6)` silently drops findings 7..N with no count (`+N more`), and the banner cannot be collapsed or dismissed once read, pushing the asset grid further down the viewport.
- **Concrete Basecoat-compatible fix:** Render `#critic-banner` as a `<details open class="card bg-muted/40">` with a clear summary (`Second Opinion — ${allCriticNotes.length} advisory suggestions (you decide)`), show the first 5–6 items, and provide a `Show all ${allCriticNotes.length}` toggle button when more exist.

---

## 3. Minor (Backlog / Polish)

### m1. `<details id="intake-drawer">` Removes Disclosure Marker Without Adding a Chevron
- **Stage:** Stage 3 (`dmb-gestalt-ui-organisation`) & Stage 5 (Micro-interactions)
- **Element / Lines:** `web/review.html` lines 29–33 (`details#intake-drawer > summary`)
- **What is wrong:** `list-none` hides the browser's disclosure triangle without replacing it, so the collapsed card header doesn't clearly read as expandable.
- **Concrete Basecoat-compatible fix:** Add a small SVG chevron inside `<summary>` with CSS `details[open] .drawer-chevron { transform: rotate(180deg); }` and a subtle hover background (`hover:bg-muted/40 transition-colors`).

### m2. Missing Loading Skeletons, Preview Image `onerror` Fallback, and CLS Reservation
- **Stage:** Stage 5 (Loading states & perceived performance) & Stage 6 (Web Vitals / CLS)
- **Element / Lines:** `web/review.html` lines 79, 165–169 (`loadStoryView`), 206 (`<img src="/api/jobs/...">`)
- **What is wrong:** Switching campaigns leaves the previous campaign's assets visible until the fetch resolves. Preview images lack `loading="lazy"`, lack reserved height (causing layout shift while Playwright renders PNGs), and have no `onerror` fallback if rendering fails.
- **Concrete Basecoat-compatible fix:** Show 2 lightweight Tailwind `animate-pulse` skeleton cards in `#assets-grid` while `loadStoryView()` fetches; add `min-h-48 bg-muted/30` and `loading="lazy"` on preview `<img>` elements plus an `onerror` handler that swaps in a `"Preview failed to load"` message with a `Retry` `.btn-aa` button.

### m3. Header Container Width & Step Badge Inconsistency With `web/onboarding.html`
- **Stage:** Stage 3 (Macro-scale layout consistency)
- **Element / Lines:** `web/review.html` lines 14–25 (`max-w-6xl`, `py-4`, `Step 2 · Review & Export`) vs `web/onboarding.html` lines 101–109 (`max-w-5xl`, `py-3`, `Brand Setup`)
- **What is wrong:** Navigating between `/onboarding` and `/review` causes the header height and horizontal alignment to shift (`max-w-5xl py-3` vs `max-w-6xl py-4`), and step badges don't match (`Brand Setup` vs `Step 2 · Review & Export`).
- **Concrete Basecoat-compatible fix:** Align header vertical padding (`py-3`) and max-width (`max-w-6xl` on both, or `max-w-5xl` on both) and keep step naming consistent (`Step 1 · Brand Setup` ↔ `Step 2 · Review & Export`).

### m4. Non-Descriptive Preview Image `alt` Attribute
- **Stage:** Stage 6 (`dmb-wcag-accessibility` — WCAG 1.1.1 Non-text Content)
- **Element / Lines:** `web/review.html` line 206 (`alt="${esc(a.jobId)}"`)
- **What is wrong:** Using raw `a.jobId` as `alt` text gives screen-reader users an opaque internal ID instead of describing the previewed asset.
- **Concrete Basecoat-compatible fix:** Set `alt="${esc(a.channel)} ${esc(a.family)} preview for ${esc(a.jobId)}"` (and include `Slide ${n} of ${a.slides}` for carousels).

### m5. Touch Target Comfort & Button Hit Areas on `.btn-sm` Controls
- **Stage:** Stage 6 (`dmb-wcag-accessibility` — WCAG 2.5.8 Target Size)
- **Element / Lines:** `web/review.html` lines 22, 58, 72–73, 224–225, 229
- **What is wrong:** Compact `.btn-sm` buttons render near 28–32px tall; on touch screens, adjacent `Approve` and `Quick Edit` buttons are cramped relative to the 44×44px comfortable target recommendation.
- **Concrete Basecoat-compatible fix:** Add `min-h-9` (36px) on desktop and `@media (pointer: coarse) { button, a.btn-aa, a.btn { min-height: 44px; } }` in `<style>`, with `gap-2.5` between card action buttons.

### m6. Campaign Selection Not Persisted to URL Query (`?story=`)
- **Stage:** Stage 5 (`dmb-user-flows-and-guided-paths`)
- **Element / Lines:** `web/review.html` lines 105, 264–267 (`#story-select` change handler)
- **What is wrong:** Switching campaigns updates `currentStoryId` in memory only; refreshing the browser resets the view back to `stories[0]`.
- **Concrete Basecoat-compatible fix:** Call `history.replaceState(null, '', '?story=' + encodeURIComponent(currentStoryId))` when `#story-select` changes and after creating a new campaign.
