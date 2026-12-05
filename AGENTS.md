# Magnetize — Engineering Standards & Agent Workflow

Source of truth: [PVD.md](PVD.md) and [CONTEXT.md](CONTEXT.md).

## Tech Stack (Locked)
- **Runtime & Tests:** Bun (`bun test`, native TypeScript execution).
- **Language:** TypeScript (`strict: true`, ESM `"type": "module"`, `noEmit: true`).
- **Local Server & UI:** Bun HTTP server on `127.0.0.1:<port>` serving vanilla HTML/ESM styled with **Basecoat UI** (Tailwind CSS + Basecoat classes, zero React/Vite bundler). Brand-kit asset previews render inside isolated `<iframe>`s so app UI CSS never leaks into brand templates.
- **Core Dependencies:** `playwright-core` (PNG rasterization + Phase 1 URL computed-style token extraction), `unpdf` (brand guide PDF parsing), `@anthropic-ai/sandbox-runtime` (agent sandboxing).

## Hard Boundaries (MVP — Path A Only)
- **Zero `/editor/` or `vendor/stencil-studio/` code.** Never port `editor-brand.ts`, `create-request.ts`, `create-agent.ts`, `web/editor.html`, or `/editor/*` routes.
- **Copy-only agent boundary:** Writer agents edit `plan.md` and `copy.md` only—never raw HTML/CSS.
- **Page-only approval:** No agent or CLI command can approve or export; a human approves the exact hashed version in `/review`.
- **Filesystem-backed brand kits:** Store kits in `./brand-kit/<name>/` (or `MAGNETIZE_HOME` / `~/.magnetize/brand-kit/`). Never store brand kits in browser `localStorage` (tiny UI state only).
- **No PHI screening in MVP:** User owns source compliance. `vale.sh` and `MAGNETIZE_STRICT_CLAIMS=1` are deferred to late MVP.

## Code Standards
- Small, single-purpose kebab-case modules in `src/`.
- Pure functions where possible; explicit return types on exported functions; no `any`.
- Before merging any step to `main`: `bun test` and `bunx tsc --noEmit` must pass.

## Git Workflow (Agent-Managed)
- Human never runs `git`. Agent creates a feature branch per milestone, commits clean increments, verifies tests + typecheck, merges to `main`, and lets global hooks auto-clean merged branches and worktrees.
