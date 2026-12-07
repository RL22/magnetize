---
name: brand-review-contract
role: Shared Brand Extraction & Review Quality Contract
applies_to:
  - brand-extractor
  - brand-designer
  - brand-critic
  - copywriter
max_iterations: 3
standard: WCAG 2.2 AA (EN 301 549)
bound_skills:
  design:
    - dmb-dembrandt
    - dmb-algorithmic-color-palette
    - dmb-brand-visual-language
    - dmb-modular-scale-typography
    - dmb-user-flows-and-guided-paths
    - dmb-button-states
    - dmb-wcag-accessibility
  marketing:
    - chms-product-marketing
    - chms-customer-research
    - chms-copywriting
    - chms-copy-editing
    - chms-ad-creative
    - chms-social
    - chms-onboarding
---

# Brand Review Contract (`magnetize`)

This contract governs the **Phase 1 Brand Extraction → Review Loop** across all Magnetize agents. Its purpose is to guarantee that every generated `brand-kit/<company>/` reaches **studio-grade visual and messaging readiness** before a human reviews it in `/onboarding`.

## 1. Codified Extraction-to-Review Loop (`max_iterations = 3`)

Agents execute this bounded loop whenever scanning a company URL or auditing a brand kit:

1. **External CSS & Token Harvest (`dmb-algorithmic-color-palette`, `dmb-brand-visual-language`):**
   - Fetch and parse external `<link rel="stylesheet">` CSS and inline `<style>` blocks **before** falling back to DOM computed styles.
   - Extract CSS custom properties (`--color-*`, `--brand-*`, `--accent-*`, `--bg-*`, `--surface-*`, `--font-*`) and `@font-face` `font-family` declarations.
   - Reject browser/UA defaults (`#1863dc`, `#0000ee`, `#551a8b`, `#b400aa`, `#006400`, `ui-sans-serif`, `ui-monospace`, `Times New Roman`) when real brand tokens exist in stylesheets.
   - Assign canonical roles:
     - `primary` — dominant brand ink or primary CTA anchor (e.g., Northstar `#1b1b1b` ink or `#ffe148` signature CTA)
     - `secondary` — supporting editorial/data brand tone (e.g., Northstar `#4fb3ee` or `#fff394`)
     - `accent` — high-chroma brand highlight (e.g., Northstar `#ffe148`)
     - `background` — primary page/surface canvas (e.g., Northstar `#ffffff` / `#fffbf0` / `#fffcf4`)
2. **Media Quota & Integrity Pass (`chms-ad-creative`):**
   - Crawl sitemap/key pages (`/`, `/solutions`, `/product`, `/clinicians`, `/customers`, `/about`, `/os`) until reaching **12 minimum / 20 target** usable brand images (`product`, `lifestyle`, `decoration`, plus wordmark/logo).
   - Download and verify every captured image locally into `assets/defaults/` (checking HTTP 200, non-zero bytes, valid image/SVG content-type).
   - Never surface broken `<img>` URLs, 1×1 tracking pixels, favicons, or unrendered cross-origin hotlinks in `/onboarding`.
   - **Decoration layering rule:** `.png` decoration elements layer on top of the card `bg-color` layer and always sit **under** text (never obscuring headlines, body copy, or CTAs).
3. **Marketing Context & ICP Inference (`chms-product-marketing`, `chms-customer-research`, `chms-copywriting`):**
   - Extract real positioning one-liner, offerings, standard CTAs, and voice corpus from page headings, testimonials, and hero copy.
   - Infer **3–6 concrete Target Audiences / ICPs** (role + context, e.g., *Health System CIOs*, *Ambulatory Physicians*, *Clinical Operations Leaders*) so the user confirms via multi-select pills rather than typing from scratch.
4. **Contrast & Studio Smoke Proof (`dmb-wcag-accessibility`, `dmb-authentic-product-representation`, `chms-social`):**
   - Compute deterministic WCAG 2.2 AA contrast ratios for every active foreground/background pairing (`ink` on `background`, `accent` on `background`, `accent` on `primary`, `background` on `primary`, CTA text on CTA fill).
   - Minimums: **4.5:1** for normal text (`< 18pt` / `< 14pt bold`), **3.0:1** for large text and UI components.
   - Render **2–4 studio-grade sample templates** (e.g., OG Link Card, Social Post Card, Landscape Banner, Editorial Stat/Quote Card) using the kit's real tokens, font, logo, and captured photography — never placeholder filler.
5. **Binary Verifier Gate (No Subjective Score Hedging):**
   - Evaluate all 11 checks below as strict `PASS` / `FAIL`.
   - If any check is `FAIL` and `iteration < 3`, run targeted recovery (extra stylesheet fetch, secondary sitemap page crawl, contrast-safe ink/surface swap, or ICP re-inference) and re-verify.
   - If `iteration === 3` and any check remains `FAIL`, surface the exact `MISSING` / `CONTRAST FAIL` item with an **inline one-click remediation control** in `/onboarding` (never a dead-end badge).

## 2. Binary Verifier Checklist (All 11 Must Pass for Studio Readiness)

| # | Check ID | Pass Condition |
|---|---|---|
| 1 | `external_css_tokens_extracted` | Palette includes verified CSS custom properties / stylesheet tokens (not raw browser link/visited defaults). |
| 2 | `custom_fonts_resolved` | Primary display/body font resolves to a real site font (`@font-face`, Google Font, or `--font-*`), not `ui-sans-serif` / `ui-monospace` when custom fonts exist. |
| 3 | `media_quota_min_12_loaded` | At least 12 usable brand images captured (target 20) across `product`, `lifestyle`, `decoration`. |
| 4 | `no_broken_media_images` | 100% of images displayed in `/onboarding` load locally (`naturalWidth > 0`, valid MIME/SVG). |
| 5 | `zero_scroll_onboarding_steps` | `/onboarding` wizard splits review into focused, viewport-sized steps (Identity & Palette → Media → Voice & Positioning → Audience / ICPs → Optional Uploads → Visual Check & Approve). |
| 6 | `icp_pills_prepopulated_and_inline_editable` | Pre-populated multi-select ICP pills exist, plus inline add/confirm directly from any `MISSING` gate item. |
| 7 | `button_contrast_wcag_aa` | All active UI buttons (including `+ Add Example`, `Re-Draft Voice`, secondary outlines) meet WCAG 2.2 AA (`≥ 4.5:1`). |
| 8 | `optional_uploads_explicit_cards_or_tabs` | Optional uploads (voice examples, brand files, template inbox) use clear interactive cards or tabs — never bare text-only `<summary>` accordions. |
| 9 | `studio_smoke_templates_2_to_4` | Visual Brand Check renders 2–4 studio-grade slotted templates with real brand tokens and photography. |
| 10 | `contrast_checker_flags_unreadable_pairs` | Automated WCAG contrast checker reports exact ratios and flags unreadable pairs (e.g., yellow `#ffe148` on white `#ffffff`). |
| 11 | `tests_and_typecheck_pass` | `bun test` and `bunx tsc --noEmit` exit `0`. |

## 3. Hard Boundaries
- **Copy-only writer boundary:** Copywriters never edit HTML/CSS.
- **No synthetic AI photography:** Extract and triage real site/uploaded assets only.
- **Page-only human approval:** No agent or CLI command may auto-approve a brand kit.
