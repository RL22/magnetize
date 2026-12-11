# `/map-graph` DAG — Close Media Gaps for Northstar Labs, Northstar, and Northstar

> Historical plan. Kit names here were scrubbed. Those kits are not in this repo. The tracked kit is `brand-kit/sample`.

## Step 1: Goal & Output Contract

- **Core Objective:** Fill every remaining media-gate deficit in `northstar-labs` (1 client.logo), `northstar` (2 employee.avatar), and `northstar` (4 product, 1 client.logo, 1 employee.avatar) by re-crawling sitemap pages that plausibly hold those asset types, re-curating each library, and proving the gates now pass — without destroying anything the kits already have.
- **Typed Inputs:**
  - `brand-kit/{northstar-labs,northstar,northstar}` (3.1 MB / 2.1 MB / 9.4 MB)
  - Current gates: `64` / `26` / `23` counted slot-ready assets with the deficits above
  - `src/asset-discovery.ts` (`discoverMissingMedia`, role→sitemap hints), `src/media-curate.ts` (`curateMedia`), `delegate.sh --task media`
  - Live brand sites: northstar.example, northstar.example, northstar.example
- **Output Deliverables:**
  - `scripts/e2e/close-gaps.ts` — repeatable "discover → download → curate → re-measure" runner per kit
  - `reports/gap-close/report.{json,md}` — before/after gates, per-round discovery and curation results
  - `reports/gap-close/backups/<kit>-<stamp>/` — pre-run snapshots (gitignored)
  - All three gates `met`, `bun run e2e` still PASS, and a rename/delete diff the human can review

---

## Step 2: Topology Deconstruction & The Wait Test

### Primitives Mapping

| Node | Primitive | Responsibility | Bound Tier |
| :--- | :--- | :--- | :--- |
| **N1: Snapshot** | Chain | Copy each kit to `reports/gap-close/backups/` before any write | Tier 0 |
| **N2: Discovery** | Diamond ×3 + Chain | Per kit, in parallel across kits: crawl homepage, read sitemap, rank pages against *only* the missing roles, download new media (SHA-256 dedupe, role quotas) | Tier 0 (network only) |
| **N3: Curation** | Chain | Reclassify/rename/prune the library so newly pulled assets land in the right buckets and junk icons disappear | Tier 2 (`delegate --task media`, vision) |
| **N4: Re-measure** | Loop (`maxIterations: 3`) | Recompute the gate; if still short and the round downloaded something, discover again with the new deficits | Tier 0 |
| **N5: Merge Gate** | Chain | All three gates `met`, matrix PASS, report written, backups retained | Tier 0 |
| **N6: Human Review** | Human Gate | Show the rename/delete diff; restore from backup on request | Human |

### Wait Test Audit

| Proposed Link | Wait Test Question | Verdict | Action |
| :--- | :--- | :--- | :--- |
| `N1 -> N2` | Does discovery need the snapshot? | **YES** (safety) | Keep sequential. |
| `N2(function) -> N2(northstar) -> N2(northstar)` | Does one kit's crawl need another's result? | **NO** | **Diamond**: kits are independent directories. Network politeness keeps the *crawl* sequential inside one kit. |
| `N2 -> N3` | Does curation need the downloads on disk? | **YES** | Chain. |
| `N3 -> N4 -> N2` | Must the gate be re-measured before discovering again? | **YES** | Loop with a hard round cap. |
| `N3 -> N5` | Can curation run on kits in parallel? | **NO** (delegate contention) | Curation stays sequential across kits. |

---

## Step 3: Model Tier Routing & Effort Binding

| Node | Tier | Effort | Task Alias | Pareto Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **N1 Snapshot** | Tier 0 | N/A | `cp -R` | Deterministic filesystem copy. |
| **N2 Discovery** | Tier 0 | N/A | `crawlSite` + `discoverMissingMedia` | No model; ranking is a hint table. |
| **N3 Curation** | Tier 2 | Medium | `delegate --task media` | One vision pass per batch of 8; only place a model is needed. |
| **N4 Re-measure** | Tier 0 | N/A | `mediaGateForKit` | Pure manifest math. |
| **N5 Merge Gate** | Tier 0 | N/A | `bun run e2e` | Binary checklist. |

---

## Step 4: Shared State Payload Schema

```ts
export interface GapCloseGraphState {
  taskId: string;
  startedAt: string;
  kits: Array<'northstar-labs' | 'northstar' | 'northstar'>;
  rounds: Array<{
    kit: string;
    round: number;
    deficitsBefore: Array<{ role: string; missing: number }>;
    discovery: { pages: string[]; saved: number; skipped: number; sitemapUrl: string | null; error?: string };
    curation: { ok: boolean; reviewed: number; kept: number; deleted: string[]; renamed: Array<{ from: string; to: string }>; error?: string } | null;
    gateAfter: string;
    ok: boolean;
  }>;
  backups: Record<string, string>;
  finalGates: Record<string, { ok: boolean; summary: string }>;
  iterationCount: number;
  maxIterations: 3;
}
```

---

## Step 5: Visual Diagram

```mermaid
graph TD
  N1["N1 Snapshot kits (Tier 0)"] --> N2["N2a/b/c Discovery ×3 (Tier 0, sitemap-ranked)"]
  N2 --> N3["N3 Curation (Tier 2, sequential)"]
  N3 --> N4{"N4 Gate met? (Tier 0)"}
  N4 -->|no · iter < 3 · new assets| N2
  N4 -->|yes| N5["N5 Merge Gate: all gates met + matrix PASS (Tier 0)"]
  N5 --> N6["N6 Human Review of renames/deletes (Human)"]
```

---

## Step 6: Defensive Guardrail Audit

| Primitive | Failure Mode | Mandatory Guardrail |
| :--- | :--- | :--- |
| **Chain** | Curation deletes or renames something valuable | Full kit snapshot first; `curation.json` audit + rename/delete diff in the report; restore path documented. |
| **Diamond** | Hidden coupling between kits | Each kit writes only inside its own directory and its own report slice; merge validates three distinct gate results. |
| **Branch** | No router needed — kit list is explicit (3). | Rule of 5 respected. |
| **Loop** | Endless re-crawls burning tokens | `maxIterations: 3`; a round that downloads nothing stops that kit; curation errors are recorded, not retried blindly. |
| **Network** | Site blocks the crawler or has no sitemap | Discovery returns `error` and the kit keeps its current library; the loop exits and the report says why. |