# Magnetize — Build Handoff (Updated 2026-12-08)

Read [PVD.md](PVD.md), [AGENTS.md](AGENTS.md), and [CONTEXT.md](CONTEXT.md) first.

## Demo Readiness (2026-12-08)

- **Verification harness (Tier 0):** `bun run e2e` audits all four real kits (`northstar-clinic`, `northstar-labs`, `northstar`, `northstar`) — kit check, tokens, fonts, logo, voice, manifest, animated-role rule, gate, smoke render per family, one-pager size, and API probes against **copies** in a temp `MAGNETIZE_HOME`. Report → `reports/e2e-matrix.md` (gitignored).
- **Demo run (Tier 2/3):** `bun run e2e:demo -- --kit northstar --agent codex --fresh --with-one-pager` generates a real campaign, screenshots `/review`, approves, exports, and verifies the one-pager PDF. Story id is stable (`alhh-83cbfd`) because it comes from the fixture text.
- **Media pipeline:** curation is a background job (`202` + poll, per-batch progress, whole library, no cap) auto-queued at the end of extraction and on uploads; `/media` exposes a slot-ready gate (**20 counted** across product 6 · lifestyle 6 · decoration 4 · client.logo 2 · employee.avatar 2; `og:image` is captured as template refs and never counted) and **Find missing assets** sitemap discovery. The gate is advisory: gaps are recorded in `media-gaps.json` with `acknowledged: true|false`, never a hard block.
- **Demo plan + script:** [docs/dag-demo-e2e.md](docs/dag-demo-e2e.md), [docs/DEMO_RUNBOOK.md](docs/DEMO_RUNBOOK.md).
- **Known blocker:** the `claude` CLI session expired on this machine and cannot be renewed non-interactively (`claude auth login`). `codex` works; the harness defaults to it.
- **One-pager** exists only in `northstar`; it exports PNG **and** a native-size PDF (1275×1650).

## Current State (All Core MVP Steps Shipped & Merged on `main`)
- **Tech Stack (Locked):** Bun (`bun test`), TypeScript (`strict: true`, `noEmit: true`), Basecoat UI (zero React/Vite), `playwright-core`, `unpdf`, `@anthropic-ai/sandbox-runtime`.
- **Hard Boundaries:** Zero `/editor/` or `vendor/stencil-studio/` code. Copy-only agent boundary (`plan.md` + `copy.md`). Page-only approval. Filesystem-backed ICM `brand-kit/<company>/` (never `localStorage`).
- **Git Workflow:** Global hooks installed in `~/.git-templates/hooks/` (`pre-commit`, `post-merge`, `post-checkout`, `pre-push`). Agent manages all branches, commits, merges, and auto-cleanup.

## What's Built & Verified
1. **Clean Path A MVP Engine (`src/`):** 6 deterministic families (`og-card`, `post-card`, `carousel`, `banner`, `text`, `one-pager`), `source.ts`, `plan.ts` (photo-first defaults for crawled kits), `copy.ts`, `assemble.ts`, `check.ts`, `preview.ts`, `export.ts`, `reviewer*.ts`, `loadout.ts`, `serve.ts`.
2. **Blocking `localhost` Browser Bridge (`src/bridge.ts`, [ADR-20261205](docs/adr/ADR-20261205-localhost-browser-bridge.md)):** `bun src/cli.ts bridge onboarding|review` opens `127.0.0.1:<port>` and round-trips browser submissions back to the active agent.
3. **Smart Source-Code Site Crawler (`src/site-crawler.ts`, `src/html-fallback.ts`, `src/media-download.ts`):** Sitemap-first (max 10 pages prod / `MAGNETIZE_CRAWL_MAX_PAGES=4` in test), quota-driven early stop, SSRF guard, `chrome-agent` (`cpa`) → `cloakbrowser` → `playwright-core` fallback chain. Extracts 10-color palette, all site fonts, OpenGraph/JSON-LD, external CSS `background-image` + inline `<svg>` decorations, surrounding-copy-classified `product`/`lifestyle`/`decoration` media (auto-downloaded into `assets/defaults/`), `<h1>`–`<h3>`/`<blockquote>`/`<figcaption>` copy, CTAs, offerings, and ICPs.
4. **ICM Brand Kit & 8-Item Completeness Gate (`brand-kit/CONTEXT.md`, `src/kit-completeness.ts`, `src/kit-theme.ts`):** `syncKitTheme()` rewrites `styles/post.css` (`--c-bg`, `--c-ink`, `--c-accent`, `--c-mesh`, `--font-sans`), `theme.css`, and embeds real downloaded `logo.png` into `logo.svg`. `writeKitCheckMd()` writes `check.md` (`pass` or `fail: ...`) on disk.
5. **Basecoat UI (`web/onboarding.html`, `web/review.html`):**
   - `/onboarding`: 3-step gated wizard (`1. Scan → 2. Review Brand → 3. Approve`) with inline validation, 10-color palette, captured media grid, Brand Guide PDF upload, template inbox upload, Brand Identity Specimen, 8/8 completeness gate, and 5-format smoke proof.
   - `/review`: Collapsible intake (Source + dynamic kit ICP Audience + Goal), formatted copy cards, Quick Edit inline copy endpoint, advisory critic notes, `Needs Review` / `Ready` / `Approved` badges, page-only approval, and bundle export.
6. **Agent Roster (`agents/`):** `brand-extractor.md`, `brand-designer.md`, `copywriter.md`, `brand-critic.md`.
7. **Benchmark Library (`test-co-lib/`):** 4 ICM-compliant real brand kits (`harbor/`, `keel/`, `lumen/`, `northwind/`), `ads-teardown.md`, and 12 agency-grade rendered PNGs.
8. **Product Architecture Diagram:** [docs/architecture-diagram.html](docs/architecture-diagram.html).

## Immediate Next Steps (See [todos.md](todos.md))
1. **Demo dry run:** `bun run e2e` → `bun run e2e:demo -- --kit northstar --agent codex --fresh` → follow [docs/DEMO_RUNBOOK.md](docs/DEMO_RUNBOOK.md) end to end with the server on `4790`.
2. **Post-pilot backlog (`todos.md`):**
   - Port agency-grade layouts from `test-co-lib/` across all 5 base families (`brand-kit/sample/templates/`).
   - Add `carousel` and `text` examples to `test-co-lib/`.
   - Consolidate `brand-kit/<company>/` schema (flatten `assets/defaults/` + `styles/post.css`).
   - Add side-by-side Template Inbox promotion UI.
   - Late-stage governance: `vale.sh` prose linting + opt-in `MAGNETIZE_STRICT_CLAIMS=1`.
