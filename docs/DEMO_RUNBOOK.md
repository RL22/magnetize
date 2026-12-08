# Magnetize — Demo Runbook

_Last verified: 2026-12-08 · `docs/dag-demo-e2e.md` is the plan this runbook executes._

## Pre-flight (5 minutes, before anyone is watching)

1. **Harness green** — `bun run e2e`
   Expect `PASS` and a table of the four kits. `fail` cells block the demo; `warn` cells are talking points.
2. **Server up** — `bun src/cli.ts serve` → <http://127.0.0.1:4790/onboarding>
3. **Writer authenticated** — the generation step runs the local agent CLI.
   - `codex` works headless today.
   - `claude` needs a fresh login: `claude auth login` (its subscription session expires and cannot be renewed non-interactively).
4. **A story exists** (for the review/export half) — run once if needed:
   `bun run e2e:demo -- --kit northstar --agent codex --fresh --with-one-pager`
   It creates a story, generates, screenshots `/review`, approves, and leaves the bundle in `reports/demo/export/`.
   `--with-one-pager` adds one line to the agent's plan so the demo has a print PDF to show.

## Last verified run (2026-12-08)

- `bun run e2e` → **PASS**, four kits, zero failed cells.
- `bun run e2e:demo -- --kit northstar --agent codex --fresh --with-one-pager`:
  - story `alhh-83cbfd` built from the `agency-a` fixture
  - **6 assets** in ~110s: post-card, 5-slide carousel, og-card, banner, text, one-pager
  - `/review` rendered with **0 console errors**
  - **6/6 approved**, export produced **17 files**, including a native 1275×1650 `one-pager.pdf`
- Artifacts: `reports/demo/review.png`, `reports/demo/export/` (gitignored).

## The demo (7 minutes)

| Step | Where | Say / show |
| --- | --- | --- |
| 1 | `/onboarding` | "One URL becomes a brand kit." Show tokens, voice corpus, and the **media gate** card. |
| 2 | `/media` | Click **Auto-Curate**. Point at the live batch progress (`12 of 26 (batch 2/3)`) — it is a background job, the page stays usable. |
| 3 | `/media` | Read the gate line. If buckets are short, **Find missing assets** ranks sitemap pages by what is actually missing (customers → logos, team → portraits). |
| 4 | `/review?story=<id>` | Plan gate → live HTML previews → approve. Mention the one-pager renders at 1275×1650. |
| 5 | `/review` → Export | Export bundle: PNG per asset, **PDF for one-pagers**, `.md` copy, `manifest.json`. |

## Kit status (from the harness)

| Kit | Assets | Gate | Notes |
| --- | --- | --- | --- |
| northstar-clinic | 40 | **met** | Best "everything works" kit |
| northstar-labs | 95 | **met** | Gap closed 2026-12-08 (was missing 1 client.logo) |
| northstar | 40 | **met** | Gap closed 2026-12-08 (was missing 2 employee.avatar) |
| northstar | 31 | gaps | Only kit with `one-pager`; missing 2 product, 1 client.logo, 1 avatar |
| ro | 15 | gaps | New extract; 14/20 — missing 4 product, 2 logo, 2 avatar |
| northwind | 26 | gaps | New extract; 18/20 — missing 5 product, 4 lifestyle, 2 avatar |

## Fallbacks

- **Writer fails instantly** → `agents/<agent>/agent.log` says `Failed to authenticate`. Switch to `--agent codex` or run `claude auth login`.
- **Generation is slow on stage** → use the pre-generated story already in `data/stories` instead of clicking Generate.
- **Gate shows gaps** → that is the point: click **Continue as is**; the choice is recorded in `media-gaps.json` (`acknowledged: true`).
- **Sitemap crawl finds nothing** → Auto-Curate still runs on what is on disk; say "discovery is additive, never blocking".
- **One-pager absent** → only `northstar` ships that family; do not promise PDFs on the other kits.
- **Layout pill refuses to switch** → each layout declares its own copy slots. Switching rewrites that asset's `copy.md` section (values carry over, facts refill from the story), but if the new layout needs prose the copy does not have, the switch is refused with the missing slot names and the card keeps its current preview. Fill those slots in `copy.md` to enable it.
- **Broken logo in a preview** → the crawler can save a UI icon as `assets/logo.svg` (Northstar did: an external sprite `<use>` ref). `bun run e2e` now fails that kit; replace the file with a wordmark before demoing.

## Known limitations (say them before someone finds them)

- Client logos and portraits depend on what the brand publishes; the gate never blocks approval.
- Curation renames and deletes files by design; every run writes `assets/curation.json` for audit.
- Local-only: loopback server, no telemetry, no cloud calls except the chosen agent CLI.