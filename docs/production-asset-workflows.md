# Production Asset Workflows — Reverse-Engineered from 4 B2B Benchmarks

> **Evidence Base:** 32 verified live production images + 8 verbatim text assets captured on 2026-12-05 across **Harbor**, **Keel**, **Lumen**, and **Northwind** covering all 5 Magnetize MVP families (`og-card`, `post-card`, `carousel`, `banner`, `text`).

- [Harbor `prod-examples/README.md`](../test-co-lib/harbor/prod-examples/README.md) — 8 images + 2 text examples
- [Keel `prod-examples/README.md`](../test-co-lib/keel/prod-examples/README.md) — 8 images + 2 text examples
- [Lumen `prod-examples/README.md`](../test-co-lib/lumen/prod-examples/README.md) — 8 images + 2 text examples
- [Northwind `prod-examples/README.md`](../test-co-lib/northwind/prod-examples/README.md) — 8 images + 2 text examples

---

## 1. Cross-Company Production Patterns (Working Backwards)

Across all 4 companies, production marketing assets are **not** designed one-off from blank canvases. They are generated from tight, repeatable systems:

| Magnetize Family | How Top B2B Teams Actually Produce It | Fixed Template Elements | Variable Copy / Asset Slots |
| :--- | :--- | :--- | :--- |
| **`og-card`** | **2× Retina (`2400×1260` / `2400×1200`)** or programmatic Edge route (`/api/og/*`), cropped to `1200×627`–`630`. | Brand surface/gradient, corner mark/wordmark rails, strict grid geometry, zero body copy or CTA buttons. | 1 of 4 micro-schemas: **Editorial Title** (3–6 words), **Partner Lockup** (`partner_logo`), **Event Split** (`event`, `venue`, `dates`), or **KPI Release** (`stamp`, `kpi_label`, `kpi_value`). |
| **`post-card`** | **1:1 (`1200×1200`), 3:4 (`1086×1448`), or 16:9 (`2400×1350`)** cards—often **zero-overlay** (headline lives in HTML/social copy, not baked into PNG). | Safe padding, studio backdrop (`#F4F5F6`, `#FAF8F5`, `#0A2540`), fixed bottom/rail wordmark lockups. | Series title + 1-line subtitle, customer photo + name, partner SVG stack, or 2 floating KPI tiles. |
| **`carousel`** | **Abstracted / schematic UI cards** (never raw cluttered full-screen screenshots) telling a 1-concept-per-slide story. | Uniform square (`1520×1520`) or 4:3/5:4 canvas, elevated rounded white/dark UI card, consistent chrome/pills. | 1 focal workflow step per slide (`before`/`after` UI, `Suggestion → Proof → CTA`, or synthetic persona vignette like Northwind's `Alex Rivera`). |
| **`banner`** | **Ultra-wide (`2:1` to `3.6:1`)** hero or co-announcement strips derived from the same launch master as `og-card`. | Neutral/gradient ground, centered focal subject with heavy negative space, fixed `+` divider or left/right brand rails. | `partner_logo` SVG, `champion_headshot` + partner logo, 1–2 word sub-brand title, or 4-tile release strip. |
| **`text`** | **Strict structural schemas** fed by PR lists, telemetry cohorts, or deal sheets—never freeform marketing prose. | Fixed section order, datelines, verb-first bullets, area tags, and explicit caveats/availability. | Atomic fact block (`headline_ratio`, `kpi_pills`, `mechanism`, `caveats`, `availability`, `exec_quotes[]`). |

---

## 2. Reverse-Engineered End-to-End Workflow (Source → Approved Bundle)

Working backwards from the 40 captured assets reveals a 4-stage production pipeline that maps directly onto Magnetize's copy-only architecture:

1. **Stage 1 — Atomic Fact & Asset Extraction (Before Any Layout):**
   - Extract a single verified **Campaign Fact Block** from the raw Source (PR list, telemetry study, customer interview, or deal sheet): `headline` (≤ 6 words), `kpi_pills[]`, `release_stamp`, `partner_logo`, `champion_headshot`, `exec_quotes[]`, and `caveats/availability`.
   - *Why:* Lumen, Northwind, and Harbor reuse the exact same numbers, stamps, and logos across `og-card`, `post-card`, `banner`, and `text`. Validating once prevents cross-asset drift.
2. **Stage 2 — Micro-Variant Selection (`plan.md`):**
   - Instead of forcing every campaign through one generic `og-card` or `post-card`, pick the exact **sub-variant** per family (e.g., `og-partner-lockup` vs. `og-editorial` vs. `og-event-split` vs. `og-kpi-release`).
3. **Stage 3 — Copy-Only Slot Population (`copy.md`) + Deterministic Check (`src/check.ts`):**
   - Writer agents fill only the declared slots—including structured UI fixture slots (`ui_before`, `ui_after`, `line_items[]`, synthetic persona data) for schematic carousels.
   - `src/check.ts` enforces tight real-world budgets: ≤ 6-word display headlines, verb-first changelog bullets, quote attribution format, and zero leftover placeholders.
4. **Stage 4 — Multi-Aspect 2× Retina Render & Human `/review`:**
   - Playwright renders all linked variants at **2× DPR** (`2400×1260` OG, `1200×1200` / `2400×1350` post-card, `1600×800` / `2400×1126` banner) from one `copy.md`, then presents the synchronized **Release Pack** in `/review` for page-only approval.

---

## 3. Prioritized Workflow Suggestions for Magnetize

Ranked by impact-to-effort ratio for Magnetize's MVP (`Path A` — copy-only agent boundary, zero `/editor/`):

### P0 — High Impact, Fits Current Architecture Directly

1. **Single-Source "Release Pack" Derivation (`set:<name>` Fact Block + 2× Retina Export)**
   - *Evidence:* Northwind (`og-2` + `post-2` + `banner-1` + `text`), Harbor (`og-1` + `post-1`), and Lumen (single Sanity master → multi-crop) all derive 3–4 formats from one brief.
   - *Action:* Add an optional `facts:` block at the top of `copy.md` (`headline`, `release_stamp`, `kpis[]`, `partner_logo`) that propagates across all linked variants in a set, and default Playwright rasterization to `deviceScaleFactor: 2`.

2. **Deterministic `partner_logo` & `customer-spotlight` Presets (`og-card`, `post-card`, `banner`)**
   - *Evidence:* All 4 companies ship high-volume co-marketing and customer-story visuals that swap only 1–2 inputs (`partner_logo` SVG + optional `champion_headshot`) with zero marketing taglines.
   - *Action:* Support a `partner_logo` asset slot with automatic optical-height normalization, monochrome filter option, and locked `+` / `×` divider across `og-card`, `post-card`, and `banner`.

3. **Structured `text` Schemas (`changelog-digest`, `launch-release`, `quantified-case-study`)**
   - *Evidence:* Keel (`capability → integrations → caveats → availability` + area-prefixed `Fixes`), Harbor (verb-first bullets + product tags; dateline + 3 quotes), Lumen (ratio headline + skepticism-aware caveat), and Northwind (3 thematic H2s + "Why it matters" callout).
   - *Action:* Add named `text` family templates with deterministic `src/check.ts` validation for slot completeness, verb-first bullets, and quote attribution.

### P1 — Medium Effort, Unlocks Tier-1 Product Marketing

4. **Abstracted / Schematic UI Card Templates for `carousel` & `post-card`**
   - *Evidence:* Lumen's `/intelligence` cards (`Suggestion → Based on 31 requests → Approve`), Northwind's 3-step clinical encounter cards (using synthetic persona `Alex Rivera`), and Keel's before/after UI strips prove B2B teams avoid raw cluttered screenshots.
   - *Action:* Build 2–3 HTML/CSS schematic UI card templates (`ui-action-card`, `ui-before-after`, `ui-checklist-card`) fed purely by structured `copy.md` slots + synthetic persona fixtures in `sources/business.json`.

5. **Zero-Overlay Visual Mode (`overlay: none`) Paired with Companion Social Copy**
   - *Evidence:* Keel (`post-1/2`, `carousel-1/2`), Harbor (`carousel-1/2`), and Lumen (`og-1`, `post-1`) keep images completely free of baked-in marketing headlines/CTAs, placing copy in the surrounding HTML/social post.
   - *Action:* Allow `post-card` and `carousel` variants to declare `overlay: none` so `src/check.ts` does not require a baked-in headline when a paired `text` variant carries the post copy.

---

## 4. Per-Company Highlights & Reference Index

| Company | Signature Production Pattern | Best Reference Assets |
| :--- | :--- | :--- |
| **Harbor** | Co-brand `[Partner] + [stripe]` system; 50/50 event split cards; 2× retina ribbed-gradient OGs | `banner-1.png`, `og-2.png`, `text-examples.md` |
| **Keel** | Edge `/api/og/*` zero-copy lockups; zero-overlay UI-only 16:9 cards; 4-beat `changelog-digest` | `og-1.png`, `carousel-1.png`, `text-examples.md` |
| **Lumen** | Single Sanity master → multi-crop; schematic 1-step UI carousels; ratio + caveat copy grammar | `carousel-1.jpg`, `og-2.jpg`, `text-examples.md` |
| **Northwind** | Synchronized 1/2/4-tile "Release Pack" (OG/Post/Banner); synthetic-persona clinical UI carousels | `og-2.png`, `banner-1.png`, `carousel-1.png` |
