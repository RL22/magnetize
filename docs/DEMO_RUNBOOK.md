# Magnetize — Demo Runbook

_Updated 2026-12-10. The only tracked kit is `brand-kit/sample`. `docs/dag-demo-e2e.md` is a historical plan; its kit names are not in this tree._

## Pre-flight (5 minutes, before anyone is watching)

1. **Harness green** — `bun run e2e`
   Expect `PASS` for `sample`. `fail` cells block the demo; `warn` cells are talking points.
2. **Server up** — `bun src/cli.ts serve` → <http://127.0.0.1:4790/onboarding>
3. **Writer authenticated** — the generation step runs the local agent CLI.
   - `codex` works headless today.
   - `claude` needs a fresh login: `claude auth login` (its subscription session expires and cannot be renewed non-interactively).
4. **A story exists** (for the review/export half) — run once if needed:
   `bun run e2e:demo -- --kit sample --agent codex --fresh`
   It creates a story, generates, screenshots `/review`, approves, and leaves the bundle in `reports/demo/export/`.
   `sample` has no one-pager. Do not pass `--with-one-pager`.

## What this tree can show

- `bun run e2e` audits `sample` unless you pass `--kits` for a gitignored local kit.
- A December 2026 demo used kits that are not in this repo. Do not follow those old kit names.

## The demo (7 minutes)

| Step | Where | Say / show |
| --- | --- | --- |
| 1 | `/onboarding` | "One URL becomes a brand kit." Show tokens, voice corpus, and the **media gate** card. |
| 2 | `/media` | Click **Auto-Curate**. Point at the live batch progress (`12 of 26 (batch 2/3)`) — it is a background job, the page stays usable. |
| 3 | `/media` | Read the gate line. If buckets are short, **Find missing assets** ranks sitemap pages by what is actually missing (customers → logos, team → portraits). |
| 4 | `/review?story=<id>` | Plan gate → live HTML previews → approve. |
| 5 | `/review` → Export | Export bundle: PNG per asset, `.md` copy, `manifest.json`. `sample` has no one-pager PDF. |

## Kit status

| Kit | In this repo | Notes |
| --- | --- | --- |
| sample | yes | The only tracked kit. No one-pager. No font files. |

## Fallbacks

- **Writer fails instantly** → `agents/<agent>/agent.log` says `Failed to authenticate`. Switch to `--agent codex` or run `claude auth login`.
- **Generation is slow on stage** → use the pre-generated story already in `data/stories` instead of clicking Generate.
- **Gate shows gaps** → that is the point: click **Continue as is**; the choice is recorded in `media-gaps.json` (`acknowledged: true`).
- **Sitemap crawl finds nothing** → Auto-Curate still runs on what is on disk; say "discovery is additive, never blocking".
- **One-pager absent** → `sample` does not ship that family. Do not promise a PDF.
- **Layout pill refuses to switch** → each layout declares its own copy slots. Switching rewrites that asset's `copy.md` section (values carry over, facts refill from the story), but if the new layout needs prose the copy does not have, the switch is refused with the missing slot names and the card keeps its current preview. Fill those slots in `copy.md` to enable it.
- **Broken logo in a preview** → the crawler can save a UI icon as `assets/logo.svg` (an external sprite `<use>` ref). `bun run e2e` fails that kit; replace the file with a wordmark before demoing.

## Known limitations (say them before someone finds them)

- Client logos and portraits depend on what the brand publishes; the gate never blocks approval.
- Curation renames and deletes files by design; every run writes `assets/curation.json` for audit.
- Local-only: loopback server, no telemetry, no cloud calls except the chosen agent CLI.