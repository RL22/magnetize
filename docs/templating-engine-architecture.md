# Magnetize Template Engine v2 — Architecture & Framework Proposal

> Historical plan. Kit names here were scrubbed. Those kits are not in this repo. The tracked kit is `brand-kit/sample`.

- **Status:** Architecture Proposal (RFC)
- **Target Stack:** Bun + TypeScript (`strict: true`), vanilla HTML/ESM `/review` (`<iframe>` previews), `playwright-core` (2× Retina PNG export), filesystem-backed `brand-kit/<slug>/`.
- **Hard Invariants Preserved:**
  1. **Copy-only campaign boundary:** During campaign runs, writer agents edit `plan.md` and `copy.md` only—never raw HTML/CSS or Blueprint IR.
  2. **Deterministic version hashing:** Identical `(spec, resolved, kit, blueprint)` inputs always produce the exact same HTML/PNG and SHA-256 version hash.
  3. **Page-only human approval:** Humans inspect live rendered assets in `/review` and approve exact hashed versions before export.
  4. **Zero `/editor/` coupling:** Purely declarative, headless, and filesystem-backed.

---

## 1. Diagnosis: Why Current String-Interpolated Templates Hit a Ceiling

Magnetize v1 (`src/assemble.ts`, `src/families/*.ts`, `src/families/shared.ts`) proved the copy-only workflow with 5 families. However, inspecting the live codebase and real scraped kits (e.g., `brand-kit/northstar/`) exposes 5 structural ceilings that cannot be patched with more `{{placeholder}}` hacks:

1. **Prefix-Based Media Guessing Fails on Real Scraped Assets**
   - `src/kit.ts` (`defaultImages`, `inferMediaRole`) classifies media solely by filename prefix (`product-*`, `lifestyle-*`, `client-logo-*`).
   - In `brand-kit/northstar/assets/defaults/`, `product-1.svg` (1.7 KB icon) and `product-2.svg` (448 B glyph) sit alongside `product-3.png` (173 KB UI screenshot). Worse, `lifestyle-2.svg` and `lifestyle-2.webp` collide on the same stem (`lifestyle-2`), so `Object.fromEntries(...)` silently drops one.
   - Templates have zero knowledge of an image's **dimensions, aspect ratio, alpha channel, luminance, or focal point**. A portrait headshot placed in a 16:9 slot or a dark-ink logo placed on a `night` surface fails silently.

2. **Scraped Brand DNA Is Extracted, Then Ignored**
   - `src/site-crawler.ts` already extracts `tokens.gradients`, `tokens.palette`, `tokens.darkBackground`, `tokens.fontDetails`, and `tokens.typeScale`—yet `src/families/banner.ts` hardcodes a static `SURFACE_STYLES` map (`#f5f6f7`, `#10151b`, `#faf6ef`, `#ffffff`), `og-card.ts` and `carousel.ts` hardcode `graphics/wave-lines.svg`, and `post-card.ts` hardcodes `glow-top`/`blob-back`/`blob-front`.
   - In `brand-kit/northstar/tokens.json`, Northstar's real scraped brand colors (`primary: #6b465e`, `accent: #feda80`, `darkBackground: #a58eb9`) and font (`Inter`) are completely bypassed by sample-theme leftovers (`Plus Jakarta Sans`, `sample-violet`, `sample-night`). Moreover, `#a58eb9` fails WCAG AA contrast with white text (`3.09:1 < 4.5:1`), yet v1 has no runtime surface/ink solver.

3. **Brittle, Non-Composable Aspect-Ratio Scaling**
   - `banner.ts` computes headline size via a magic constant (`Math.round(size.height * 0.115)`), `post-card.ts` hardcodes `focus: 'center 30%'` and inline `style="width:56px;height:56px..."`, and `carousel.ts` embeds raw inline HTML strings per layout (`product-walkthrough`, `customer-spotlight`).
   - `src/preview.ts` even regex-slices `<section class="slide...">` out of assembled HTML to preview individual slides, and renders at 1× DPR instead of the 2× Retina standard documented in `docs/production-asset-workflows.md`.

4. **Combinatorial Explosion Across Families & Micro-Variants**
   - Adding one new benchmark pattern (e.g., Lumen's schematic UI card, Harbor's 50/50 event split, or Northwind's 1/2/4-tile Release Pack) currently requires editing **5+ places**: `slots.json`, `template.html`, `post.css`, `src/families/<family>.ts`, and `src/kit.ts`.
   - One campaign concept cannot be authored as a single master layout and derived across OG (`1200×630`), LinkedIn Post (`1080×1350` / `1080×1080`), and Banner (`1584×396`).

5. **High Friction for Agent & Agency Template Onboarding**
   - When an agency drops a Figma link or PNG into `templates/inbox/`, an agent cannot safely compile it into a reusable template because v1 mixes layout structure, CSS theming, slot validation, and TypeScript branching inside imperative `ToHtml` functions.

---

## 2. Proposed Architecture: Magnetize Template Engine v2

Template Engine v2 replaces imperative string-interpolated family functions with a **5-layer deterministic compilation pipeline**. Templates become **data** (validated Blueprint IR JSON/TS), Brand DNA becomes a **typed graph**, and layout adaptation becomes a **pure constraint solver**.

```mermaid
flowchart LR
  subgraph L1["Layer 1: Brand DNA & Media Graph"]
    Crawl["site-crawler.ts + User Uploads"] --> DNA["brand-dna.json (Tokens, Surfaces, Fonts)"]
    Crawl --> Media["media-manifest.json (Dims, AR, Alpha, Focal, Quality)"]
  end

  subgraph L2["Layer 2: Declarative Blueprint IR"]
    BP["Blueprint JSON/TS (Primitives + Slots + Aspect Rules)"]
    Inbox["templates/inbox/ (Figma / HTML / PNG)"] -->|"Layer 4: Onboarding Compiler (Offline)"| BP
  end

  subgraph Camp["Campaign Run (Copy-Only Boundary)"]
    Copy["plan.md + copy.md (Writer Agent)"]
  end

  DNA --> Solver
  Media --> Solver
  BP --> Solver
  Copy --> Solver

  subgraph L3["Layer 3: Constraint & Auto-Fit Solver"]
    Solver["Deterministic Layout Solver (AR Fit, Optical Logo, WCAG AA, Type Fit)"]
  end

  Solver --> Compile["Deterministic Compiler (HTML/CSS Target)"]
  Compile --> Iframe["/review Live <iframe> (Zero Overhead)"]
  Compile --> L5

  subgraph L5["Layer 5: Visual Self-Check & Export"]
    Gate["Playwright DOM Audit (Overflow, Contrast, Broken Img, Font Load)"]
    Gate -->|"PASS + Human Approval"| Export["2x Retina PNG + manifest.json"]
  end
```

### Layer 1: Typed Brand DNA & Media Asset Graph

Replace flat `tokens.json` + prefix-guessed `assets/defaults/*` with two versioned, crawler-populated, human-editable manifests inside `brand-kit/<slug>/`:

1. **`brand-dna.json` (Semantic Token & Surface System)**
   - **Resolved Color Roles:** `brand.primary`, `brand.secondary`, `brand.accent`, `neutral.light`, `neutral.dark`, plus **auto-synthesized semantic surfaces** (`light`, `tinted`, `brand`, `dark`) where every surface pre-computes `{ bg, panel, border, ink, inkMuted, accentInk, logoVariant: 'dark-on-light' | 'light-on-dark' }`.
   - **Typography Contract:** `heading`, `body`, `mono` with verified local `.woff2` files (or bundled fallback), weights, tracking, and line-height ratios.
   - **Brand Backdrops:** First-class bindings to scraped CSS gradients (`tokens.gradients[]`), subtle vector textures (`decoration` assets), or solid studio grounds—eliminating hardcoded `wave-lines.svg` / `blob-front.svg` leakage from the sample kit.

2. **`media-manifest.json` (Intrinsic Asset Graph)**
   - Populated automatically during `media-download.ts` / Phase 1 upload using lightweight header parsing (SVG `viewBox`, PNG/JPEG/WebP binary headers) + fast pixel sampling (tiny Canvas/Playwright/sharp-free Bun pass):
     ```ts
     export type MediaAssetNode = {
       id: string;                   // stable slug, e.g. "product-card-dashboard" (no ext collisions)
       file: string;                 // "assets/defaults/product-3.png"
       role: MediaRole;              // 'product' | 'lifestyle' | 'client.logo' | 'employee.avatar' | 'decoration' | 'brand.logo'
       width: number;
       height: number;
       aspectRatio: number;          // width / height
       hasAlpha: boolean;            // true for transparent PNG/SVG cutouts & logos
       luminance: 'light' | 'dark' | 'mixed';
       dominantColors: string[];     // top 3 hexes
       focalPoint: { x: number; y: number }; // 0..1 normalized (default 0.5, 0.35 for portraits)
       qualityScore: number;         // 0..1 (penalizes <400px raster or <1KB icon SVGs in hero slots)
       source: 'crawled' | 'uploaded';
       alt: string;
     };
     ```
   - **Deterministic Fit Scoring (`scoreMediaForSlot(asset, slotConstraint)`):** Instead of picking the first `product-*` file, the engine ranks eligible assets by:
     `score = 0.35 * aspectFit + 0.25 * qualityScore + 0.20 * resolutionFit + 0.10 * alphaMatch + 0.10 * luminanceContrast`.
   - Tiny 448-byte SVGs (`product-2.svg`) score `< 0.2` for a `product-showcase` slot and are automatically filtered out in favor of `product-3.png` (173 KB, `qualityScore: 0.92`).

---

### Layer 2: Declarative Component / Scene-Graph IR (JSON/TSX Blueprint)

Templates are defined as a **pure, serializable Scene-Graph IR** (`brand-kit/<slug>/blueprints/<id>.blueprint.json` or shared core blueprints in `src/engine/blueprints/`). A Blueprint is composed strictly of **10 closed, design-system primitives**:

| Primitive | Responsibility | Key Props |
| :--- | :--- | :--- |
| **`Frame`** | Root canvas with safe-area padding, aspect variants, and surface binding | `surface`, `padding`, `variants` (`og`, `post-portrait`, `post-square`, `banner`, `slide`) |
| **`Backdrop`** | Non-interactive decorative background layer | `kind: 'none' \| 'brand-gradient' \| 'mesh' \| 'photo-bleed'`, `opacity`, `scrim` |
| **`Surface`** | Elevated card/panel with semantic token bg, border, radius, and contrast scope | `tone: 'panel' \| 'accent' \| 'inverted'`, `radius`, `border`, `elevation` |
| **`Stack`** | 1D Auto-Layout container (vertical/horizontal flex) | `direction`, `gap`, `align`, `justify`, `fill` |
| **`Split`** | 2-column / 2-row proportional layout that auto-reflows by aspect ratio | `ratio` (e.g. `1.15 / 0.85`), `collapseBelowAr` (switches `row` → `column` on portrait) |
| **`TextBlock`** | Auto-fitting typography bound to a copy slot | `slot`, `role: 'display' \| 'headline' \| 'body' \| 'eyebrow' \| 'caption'`, `maxLines`, `minScale` |
| **`MediaSlot`** | Role- and aspect-constrained media frame | `slot`, `roles[]`, `fit: 'cover' \| 'contain'`, `minQuality`, `frameStyle: 'bleed' \| 'device-card' \| 'circle'` |
| **`LogoLockup`** | Brand wordmark or co-marketing `[Brand] × [Partner]` with optical normalization | `partnerSlot?`, `divider: '×' \| '+' \| '\|'`, `opticalHeightPx`, `monochrome?` |
| **`MetricBlock`** | Structured KPI display (replaces regex `figure()`) | `valueSlot`, `labelSlot`, `footnoteSlot?`, `layout: 'hero' \| 'pill'` |
| **`QuoteBlock`** | Attributed quote with optional circular avatar | `quoteSlot`, `authorSlot`, `avatarSlot?` |
| **`Badge`** | Eyebrow pill, release stamp, or status chip | `slot`, `tone: 'accent' \| 'subtle' \| 'outline'` |

**Dual Compilation Target (Single Source of Truth):**
- The Scene-Graph IR compiles deterministically via a pure function `compileBlueprint(blueprint, resolvedSpec, brandDna, mediaManifest, targetAspect) → CompiledDocument` into **self-contained HTML + CSS** (inlined data-URI fonts & images, CSS custom properties from `brand-dna.json`).
- **Live `/review`:** Served directly into an isolated `<iframe>` (zero Playwright cost, instant edit feedback).
- **Export:** Rendered by `playwright-core` at **`deviceScaleFactor: 2`** (true 2× Retina PNGs: `2400×1260` OG, `2160×2700` portrait post, `3168×792` LinkedIn banner).
- **Carousel slides:** Each slide is a `Frame` node in `blueprint.slides[]`, eliminating regex HTML slicing in `src/preview.ts`.

---

### Layer 3: Constraint-Based Layout & Auto-Fit Solver

Before emitting HTML/CSS, a pure TypeScript solver (`src/engine/solver.ts`) resolves 5 deterministic constraints so templates never break across brands, copy lengths, or aspect ratios:

1. **Multi-Aspect Derivation (1 Master → N Channels)**
   - A single Blueprint declares its **canonical intent** plus compact `aspectOverrides` keyed by aspect bucket (`ultra-wide` AR ≥ 2.5, `landscape` 1.3–2.5, `square` 0.9–1.3, `portrait` < 0.9).
   - Example: A `Split` with `ratio: [1.15, 0.85]` in `landscape` (OG `1200×630`) automatically flips to `direction: 'column'`, `ratio: [0.48, 0.52]` in `portrait` (`1080×1350`), and tightens to `[1.25, 0.75]` with hidden subcopy in `ultra-wide` (Banner `1584×396`).

2. **WCAG AA Surface & Ink Auto-Selection**
   - Given a requested surface (e.g., Northstar's scraped `darkBackground: #a58eb9` or `primary: #6b465e`), the solver computes exact WCAG 2.1 contrast ratios:
     - Body text requires `≥ 4.5:1`; display text (`≥ 24px` bold) requires `≥ 3.0:1`.
     - If a brand's scraped `darkBackground` is mid-tone lavender (`#a58eb9`), the solver automatically darkens it in HSL/OKLCH lightness until `#ffffff` hits `≥ 7:1` (or selects `#111827` dark ink and switches `logoVariant` to `logo.svg`).
   - Logo inversion is automatic: if `surface.logoVariant === 'light-on-dark'` and `logo-on-dark.svg` is missing, the solver inspects `brand.logo` luminance and applies a deterministic CSS `filter: brightness(0) invert(1)` fallback only when the logo is monochrome/dark.

3. **Optical Logo Height Normalization**
   - Wide wordmarks (AR `4.5:1`, e.g., Northstar) and tall/square emblems (AR `1.1:1`, e.g., partner badges) look wildly mismatched at equal CSS `height`.
   - The solver uses the **optical area formula** from `media-manifest.json` (`aspectRatio`):
     $$h_{\text{optical}} = h_{\text{base}} \cdot \text{clamp}\!\left(\left(\frac{\text{AR}_{\text{ref}}}{\text{AR}_{\text{logo}}}\right)^{0.35},\; 0.72,\; 1.35\right)$$
     ensuring balanced `[Brand] × [Partner]` co-marketing lockups across every partner SVG/PNG.

4. **Deterministic Text Overflow Prevention**
   - Rather than brittle `size.height * 0.115` formulas, `TextBlock` declares `{ baseSizePx, minSizePx, maxLines }`.
   - At solve time, a character-width heuristic estimates line count and steps down font size within `[minSizePx, baseSizePx]` using modular scale steps (`0.92×`). During Layer 5 Playwright verification, exact DOM `scrollHeight > clientHeight` triggers a deterministic 1-step reflow or a hard `BLOCK` if `minSizePx` still overflows.

5. **Aspect-Aware Media Framing & Smart Crop**
   - `MediaSlot` reads `asset.focalPoint` and sets `object-position: ${x*100}% ${y*100}%` instead of hardcoded `center 30%`.
   - If `fit: 'contain'` (e.g., `product` UI screenshot), the solver wraps the image in a padded `Surface` frame whose background matches the screenshot's edge luminance (`asset.luminance`) so light UI cards pop on dark surfaces and dark UI cards pop on light surfaces.

---

### Layer 4: Agent-Adaptable Template Authoring & Onboarding Compiler

A critical distinction keeps Magnetize both **infinitely extensible** and **brand-safe**:

| Mode | Who Runs It | Can Author Blueprint IR? | Can Edit Copy? | Approval Gate |
| :--- | :--- | :--- | :--- | :--- |
| **Template Onboarding Mode** *(Phase 1 / Agency Handoff)* | Operator or Onboarding Agent (`templates/inbox/`) | **Yes** — compiles Figma / HTML / PNG reference → Blueprint JSON | Smoke-test fixtures only | Visual Smoke Proof in Browser |
| **Campaign Production Mode** *(Phase 2 / Day-to-Day)* | Writer Agent (`plan.md`, `copy.md`) | **NEVER** (read-only Blueprints) | **Yes** — slots & unlocked layouts only | Human `/review` Page Approval |

**How an Agent Compiles a Net-New Template (`templates/inbox/` → Blueprint IR):**
1. **Ingest:** User or agency drops a Figma export, reference PNG, or HTML snippet into `brand-kit/<slug>/templates/inbox/<name>/`.
2. **Decompose:** An onboarding agent (or vision-assisted compiler) maps the reference strictly into the **10 closed Blueprint primitives** (`Frame`, `Split`, `Stack`, `TextBlock`, `MediaSlot`, etc.) and declares its typed `slots[]` + `requiresMedia[]`. Because the primitive vocabulary is small and JSON-Schema validated, agents cannot hallucinate arbitrary CSS hacks, external CDN links, or layout-breaking absolute positioning.
3. **Smoke-Bind & Self-Check:** The engine binds the kit's `brand-dna.json` + top-scored `media-manifest.json` assets + synthetic copy fixtures, runs Layer 5 verification, and presents the new template in Phase 1 Visual Smoke Proof. Once approved, it is promoted to `brand-kit/<slug>/blueprints/` and immediately available to `plan.ts` and `copy.md`.

---

### Layer 5: Deterministic Verification & Visual Self-Check Loop

Extend `src/check.ts` with a **two-stage verification gate** before any version is marked approvable:

1. **Stage A — Static Pre-Render Gate (0 ms, Pure TS, runs on `assemble`)**
   - Blueprint JSON Schema validation (no unknown primitives, all slot bindings declared).
   - Media manifest validation (asset exists, role matches, `qualityScore >= slot.minQuality`).
   - Computed WCAG AA contrast check on every `(surface.bg, text.ink)` pair.
   - Copy length, banned lexicon (`rules/banned.json`), and locked-slot set propagation checks.

2. **Stage B — Headless Visual Self-Check (Playwright DOM Audit, runs on smoke proof & pre-export)**
   - Renders the compiled HTML in Playwright and executes a 20-line in-page audit script:
     - **Overflow / Clipping:** Every `[data-text-box]` and `[data-frame]` must satisfy `scrollHeight <= clientHeight + 1` and `scrollWidth <= clientWidth + 1`.
     - **Broken / Tiny Images:** Every `<img>` must have `complete === true && naturalWidth > 0` and rendered aspect distortion `< 1.05` (no stretched logos).
     - **Font Hydration:** `document.fonts` confirms the kit's bound font family actually loaded (not silently fallen back to Times/Arial).
     - **Zero External Requests:** Existing `page.route(/^(?!data:|about:)/, abort)` guarantees hermetic offline fidelity.
   - Any failure emits a structured `Finding` (`sev: 'BLOCK'`, exact `nodeId` + `slot`) so the writer agent (for copy overflow) or onboarding agent (for template defect) gets an actionable, deterministic fix loop.

---

## 3. Concrete Blueprint Example (Northstar Multi-Aspect Master)

One master blueprint (`product-spotlight.blueprint.json`) dynamically binding scraped Northstar tokens (`primary: #6b465e`, `accent: #feda80`, `Inter`) + ranked Northstar media (`product-3.png` over `product-1.svg`) across **OG (`1200×630`)**, **LinkedIn Portrait (`1080×1350`)**, and **LinkedIn Banner (`1584×396`)**:

```json
{
  "$schema": "magnetize://blueprint/v2",
  "id": "product-spotlight",
  "version": "2.0.0",
  "requiresMedia": ["product"],
  "slots": [
    { "name": "eyebrow", "kind": "free", "maxLen": 32, "required": false },
    { "name": "headline", "kind": "free", "maxLen": 64, "required": true },
    { "name": "subcopy", "kind": "free", "maxLen": 120, "required": false },
    { "name": "productImage", "kind": "image", "mediaRoles": ["product"], "minQuality": 0.6, "required": true },
    { "name": "link", "kind": "url", "required": true },
    { "name": "surface", "kind": "enum", "values": ["light", "brand", "dark"], "default": "brand" }
  ],
  "targets": {
    "og":            { "width": 1200, "height": 630,  "bucket": "landscape" },
    "post-portrait": { "width": 1080, "height": 1350, "bucket": "portrait" },
    "banner":        { "width": 1584, "height": 396,  "bucket": "ultra-wide" }
  },
  "root": {
    "type": "Frame",
    "surface": { "$slot": "surface", "fallback": "brand" },
    "padding": { "landscape": 56, "portrait": 64, "ultra-wide": [32, 56] },
    "children": [
      { "type": "Backdrop", "kind": "brand-gradient", "opacity": 0.16 },
      {
        "type": "Split",
        "ratio": { "landscape": [1.05, 0.95], "portrait": [0.46, 0.54], "ultra-wide": [1.25, 0.75] },
        "direction": { "landscape": "row", "portrait": "column", "ultra-wide": "row" },
        "gap": { "landscape": 48, "portrait": 40, "ultra-wide": 40 },
        "children": [
          {
            "type": "Stack",
            "direction": "column",
            "justify": "space-between",
            "gap": 24,
            "children": [
              { "type": "LogoLockup", "opticalHeightPx": 34 },
              {
                "type": "Stack",
                "direction": "column",
                "gap": 16,
                "children": [
                  { "type": "Badge", "slot": "eyebrow", "tone": "accent", "hideWhen": ["ultra-wide"] },
                  {
                    "type": "TextBlock",
                    "slot": "headline",
                    "role": "display",
                    "baseSizePx": { "landscape": 52, "portrait": 64, "ultra-wide": 42 },
                    "minSizePx": 30,
                    "maxLines": { "landscape": 3, "portrait": 4, "ultra-wide": 2 }
                  },
                  {
                    "type": "TextBlock",
                    "slot": "subcopy",
                    "role": "body",
                    "baseSizePx": 22,
                    "maxLines": 3,
                    "hideWhen": ["ultra-wide"]
                  }
                ]
              },
              { "type": "TextBlock", "slot": "link", "role": "caption", "format": "domain-only", "hideWhen": ["ultra-wide"] }
            ]
          },
          {
            "type": "Surface",
            "tone": "panel",
            "radius": 20,
            "padding": 18,
            "children": [
              {
                "type": "MediaSlot",
                "slot": "productImage",
                "roles": ["product"],
                "fit": "contain",
                "frameStyle": "device-card"
              }
            ]
          }
        ]
      }
    ]
  }
}
```

**What the Solver Does Automatically for Northstar (`brand-kit/northstar/`):**
- **Surface (`brand` → `#6b465e`):** Contrast against `#ffffff` is `7.64:1` (passes WCAG AAA) → selects `ink: #ffffff`, `accentInk: #feda80`, and `logoVariant: 'light-on-dark'`.
- **Media (`productImage`):** Ranks Northstar's 4 `product-*` files; `product-3.png` (173 KB, raster UI) beats `product-1.svg` (1.7 KB icon) and `product-2.svg` (448 B glyph).
- **Multi-Aspect:** Renders `og` as a 52/48 horizontal split, `post-portrait` as a vertical top-copy/bottom-UI card, and `banner` as a compact ultra-wide strip (automatically hiding `eyebrow`, `subcopy`, and `link` to prevent crowding).

---

## 4. Build vs. Reuse Decision Matrix

| Criterion | **Option A: HTML/CSS + Playwright (Recommended Core)** | **Option B: Satori / Takumi (`@vercel/og`)** | **Option C: Hybrid (IR → HTML/CSS + Optional Satori Fast-Path)** |
| :--- | :--- | :--- | :--- |
| **Bun + Zero-Bundler Fit** | Native—already in `package.json` (`playwright-core`), zero React/JSX build step. | Requires JSX/VDOM + resvg-wasm / native Rust binary (`takumi`). | Adds dual-renderer parity bugs (CSS differences between Satori & Chrome). |
| **CSS & Typography Fidelity** | 100% modern CSS: Grid, `text-wrap: balance`, variable `.woff2` fonts, radial/conic gradients, SVG filters, backdrop blur. | Flexbox subset only; no CSS Grid, limited gradients, no variable `.woff2` (requires static `.ttf`/`.otf`), subtle text-wrapping diffs. | Preview (`<iframe>`) in Chrome won't match Satori PNG pixel-for-pixel. |
| **Live `/review` `<iframe>` Parity** | **100% pixel-identical** between `/review` `<iframe>` and exported 2× PNG (both use Chromium). | Mismatch risk between browser preview and Satori SVG→PNG output. | High maintenance cost to keep two renderers aligned. |
| **Render Latency** | Instant (`<2 ms`) for live `/review` `<iframe>`; ~180–350 ms per 2× PNG on Export (only runs on approval/export). | ~40–90 ms per PNG, but still needs browser for interactive `/review`. | Unnecessary optimization for local single-operator export volume. |
| **Visual Self-Check (Layer 5)** | Native DOM layout queries (`scrollHeight`, `naturalWidth`, `document.fonts`) inside the exact export engine. | Cannot inspect real browser layout/overflow easily. | Still needs Playwright for full DOM verification. |

### Recommendation
**Standardize on Option A: Custom Declarative Blueprint IR → Self-Contained HTML/CSS → Chromium (`<iframe>` for `/review`, `playwright-core` at `deviceScaleFactor: 2` for Export).**

Why: Magnetize's core invariant is **"a human approves the exact rendered version they saw."** Because `/review` renders live HTML/CSS inside an `<iframe>` in the user's browser and Export renders that exact HTML/CSS in Chromium via `playwright-core`, **preview-to-export parity is guaranteed by construction**, variable `.woff2` fonts and scraped CSS gradients work natively, and Playwright gives us Layer 5 DOM overflow/contrast auditing for free. Satori/Takumi only becomes worth adding post-MVP if Magnetize ships a high-throughput cloud batch API (>1,000 PNGs/min).

---

## 5. Phased Migration Roadmap (Zero Pilot Disruption)

Each milestone merges cleanly behind a feature-compatible adapter in `src/assemble.ts` (`if (hasBlueprint(kit, spec)) return renderBlueprint(...) else return LEGACY_FAMILIES[spec.family](...)`) so existing kits and active pilots never stall.

### Milestone 1: Brand DNA, Media Asset Graph & 2× Retina Export (~3–4 days)
- **Deliverables:**
  - Add `src/media-manifest.ts` to probe dimensions, aspect ratio, alpha, luminance, and `qualityScore` during crawl/upload (fixing `lifestyle-2.svg`/`webp` stem collisions and icon-in-hero bugs).
  - Add `src/brand-dna.ts` to synthesize WCAG AA-checked surfaces (`light`, `tinted`, `brand`, `dark`) from `tokens.json` + scraped `gradients`.
  - Upgrade `src/preview.ts` to `deviceScaleFactor: 2` for export PNGs and add the Layer 5 DOM audit helper (`verifyRenderedHtml`: overflow, broken images, loaded fonts).
- **Pilot Impact:** Immediate visual quality jump on Northstar, Northstar, Northstar, and Northstar kits with zero template rewrites.

### Milestone 2: Blueprint IR, Constraint Solver & Core Blueprint Library (~5–7 days)
- **Deliverables:**
  - Implement `src/engine/blueprint-schema.ts` (the 10 primitives + TypeScript types), `src/engine/solver.ts` (multi-aspect reflow, optical logo height, WCAG AA pairing, text auto-fit), and `src/engine/compiler.ts` (IR → self-contained HTML/CSS).
  - Author 6 high-craft master blueprints covering all 4 visual families + benchmark patterns from `docs/production-asset-workflows.md`: `editorial-card`, `product-spotlight`, `partner-lockup`, `kpi-stat`, `quote-spotlight`, and `schematic-ui-carousel`.
  - Wire `src/assemble.ts` to prefer Blueprints when present, keeping `src/families/*.ts` as fallback until all kits migrate.
- **Pilot Impact:** One `copy.md` Release Pack cleanly derives OG, Portrait Post, Square Post, Banner, and Carousel slides with full brand fidelity.

### Milestone 3: Agent Onboarding Compiler (`templates/inbox/`) & Legacy Retirement (~4–5 days)
- **Deliverables:**
  - Build `src/engine/inbox-compiler.ts` + agent prompt contract so Figma/HTML/PNG references dropped into `templates/inbox/` compile into validated Blueprint JSON, run automatic Layer 5 smoke verification, and surface in Phase 1 Visual Smoke Proof.
  - Migrate remaining sample/pilot kits to Blueprint IR and retire imperative HTML string templates in `src/families/{og-card,post-card,carousel,banner}.ts` (keeping `text.ts` for structured Markdown schemas).
- **Pilot Impact:** Net-new agency templates go from Figma/PNG to locked, copy-only production blueprints in minutes instead of manual TypeScript/CSS edits.
