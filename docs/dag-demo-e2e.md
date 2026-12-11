# `/map-graph` DAG — Magnetize Demo Readiness: Four-Kit End-to-End Verification

> Historical plan. Kit names here were scrubbed. Those kits are not in this repo. The tracked kit is `brand-kit/sample`.

## Step 1: Goal & Output Contract

- **Core Objective:** Prove the full Magnetize demo path (kit → media/gate → story → generation → review → approve → export) works against the four real brand kits, fix every blocker it exposes, and leave a one-command harness that can be re-run before any demo.
- **Typed Inputs:**
  - `brand-kit/{northstar-clinic,northstar-labs,northstar,northstar}` — real kits, 26–64 assets each; only `northstar` ships the `one-pager` family
  - `data/` story root (gitignored), `test/fixtures/stories/*.md` intake fixtures
  - `claude` + `codex` CLIs (`src/run.ts` writer/critic), system Chrome (`playwright-core`)
  - Current API surface: `/api/brand-kit`, `/api/media`, `/api/media/curate`, `/api/media/gap-crawl`, `/api/stories`, `/api/onboarding/activate-kit`
- **Output Deliverables:**
  - `docs/dag-demo-e2e.md` (this 6-step DAG)
  - `scripts/e2e/matrix.ts` + `bun run e2e` — Tier 0 audit/API/render matrix over all kits, writes `reports/e2e-matrix.{json,md}`
  - `scripts/e2e/demo-run.ts` — Tier 2/3 real generation → review → approve → export on the demo kit
  - Fixes for every `BLOCK` blocker found, plus `docs/DEMO_RUNBOOK.md`
  - A committed readiness snapshot the demo starts from

---

## Step 2: Topology Deconstruction & The Wait Test

### Primitives Mapping

| Node | Primitive | Responsibility | Bound Tier / Tool |
| :--- | :--- | :--- | :--- |
| **N1: Contract Lock** | Chain | Lock kit template schemas, route shapes, story fixture, and the matrix cell schema before any probe runs | Tier 1 (`bulk`, local reads) |
| **N2a: Kit Audit ×4** | Diamond (A) | Per kit: `checkKit`, family/template presence, `renderSmokePreview` per family, manifest by role, animated classification, gate, fonts/logo/voice | Tier 0 (`bun scripts/e2e/matrix.ts`) |
| **N2b: API Probe ×4** | Diamond (B) | Isolated server on a temp `MAGNETIZE_HOME` (kits copied, models stubbed): brand-kit, media, curate 202→job→done, gap-crawl 202, story intake + brief binding, activate-kit gap audit | Tier 0 |
| **N2c: Render Probe ×4** | Diamond (C) | Static HTML checks per family + `/media`, `/review`, `/onboarding` routes serve 200 with expected markers | Tier 0 |
| **N3: Merge Gate** | Chain (Gate) | Aggregate cells into one matrix; binary checklist must be all-`pass`/`warn`; zero `fail` | Tier 0 (deterministic) |
| **N4: Demo Generation** | Chain | Real `dialed run` on `northstar` (writer + critic), then `/review` browser pass, approve, export, verify PNG + PDF + MD | Tier 2 + Tier 3 (`implement` / `review`) |
| **N5: Blocker Loop** | Loop (`maxIterations: 3`) | Fix `fail` cells and N4 blockers; re-run N2*/N4 until the binary checklist is green | Tier 2 (`implement`) |
| **N6: Human Pilot** | Human Gate | Open the demo route for sign-off; **real curation/gap-crawl on the user's kits only on explicit approval** | Human |

### Wait Test Audit

| Proposed Link | Wait Test Question | Verdict | Action |
| :--- | :--- | :--- | :--- |
| `N1 -> N2a, N2b, N2c` | Do the probes need the matrix cell schema and fixture choices? | **YES** | Keep one-shot sequential contract lock. |
| `N2a -> N2b -> N2c` | Does the API probe need the static audit's result, or the render probe the API's? | **NO** | **Refactored to Diamond** — all three read the same kits independently. |
| `N2* -> N4` | Does real generation depend on the matrix result? | **NO** (but it is the long pole) | **Run N4 in parallel with N2***; merge both at N3/N5. |
| `N2*/N4 -> N5 -> N6` | Must every blocker be fixed before the human pilot? | **YES** | Maintain sequential gates. |

---

## Step 3: Model Tier Routing & Effort Binding

| Node | Tier | Effort | Task Alias | Pareto Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **N1: Contract Lock** | Tier 1 | Light | local reads | Bounded file reads; no reasoning beyond schemas. |
| **N2a: Kit Audit** | Tier 0 | N/A | `bun scripts/e2e/matrix.ts` | Deterministic filesystem + renderer checks. |
| **N2b: API Probe** | Tier 0 | N/A | same harness, stubbed deps | HTTP status + payload assertions, no model calls. |
| **N2c: Render Probe** | Tier 0 | N/A | same harness | String/route assertions; browser only in N4. |
| **N4: Demo Generation** | Tier 2 | Medium | `run` (claude writer) | Real campaign copy is the demo's core artifact. |
| **N4 critic** | Tier 3 | High | `review` (codex) | Independent adversarial review already wired in `src/run.ts`. |
| **N5: Blocker Loop** | Tier 2 | Medium | `implement` | Fixes are scoped to failing cells; Tier 0 re-verifies. |
| **N6: Human Pilot** | Human | N/A | browser | Mandatory sign-off before any demo. |

---

## Step 4: Shared State Payload Schema

```ts
export type E2ECell = { status: 'pass' | 'warn' | 'fail'; detail: string };

export interface DemoE2EGraphState {
  taskId: string;
  startedAt: string;
  kits: Array<'northstar-clinic' | 'northstar-labs' | 'northstar' | 'northstar'>;
  demoKit: 'northstar';
  branchResults: {
    audit: Record<string, { gate: string; families: string[]; assets: number; cells: Record<string, E2ECell> }>;
    api: Record<string, Record<string, E2ECell>>;
    render: Record<string, Record<string, E2ECell>>;
    generate: { storyId: string; jobs: number; approved: number; exported: string[] } | null;
  };
  binaryChecklist: {
    allKitsLoad: boolean;
    allTemplatesRender: boolean;
    mediaGateReported: boolean;
    curationJobLifecycle: boolean;
    storyIntakeBindsKit: boolean;
    routesServe: boolean;
    demoStoryGenerated: boolean;
    exportContainsOnePagerPdf: boolean;
  };
  blockers: Array<{ node: 'audit' | 'api' | 'render' | 'generate'; kit?: string; severity: 'BLOCK' | 'WARN'; detail: string }>;
  iterationCount: number;
  maxIterations: 3;
}
```

---

## Step 5: Visual Diagram

```mermaid
graph TD
  N1["N1 Contract Lock (Tier 1)"] --> N2a["N2a Kit Audit ×4 (Tier 0)"]
  N1 --> N2b["N2b API Probe ×4 (Tier 0, stubbed models)"]
  N1 --> N2c["N2c Render Probe ×4 (Tier 0)"]
  N1 --> N4["N4 Demo Generation — northstar (Tier 2 + critic Tier 3)"]
  N2a --> N3["N3 Merge Gate (Tier 0 binary checklist)"]
  N2b --> N3
  N2c --> N3
  N4 --> N3
  N3 -->|fail cells| N5["N5 Blocker Loop (Tier 2, iter < 3)"]
  N5 --> N3
  N3 -->|all pass/warn| N6["N6 Human Pilot (Human Gate)"]
```

---

## Step 6: Defensive Guardrail Audit

| Primitive | Failure Mode | Mandatory Guardrail |
| :--- | :--- | :--- |
| **Chain** | A brittle API probe blocks the whole matrix | Each probe cell is isolated; a thrown probe records `fail` for that cell only. N4 retries once, then reports instead of hanging. |
| **Diamond** | False independence / silent drops | Probes never write to real kits: API probe copies kits into a temp `MAGNETIZE_HOME`; merges are validated by exact kit count and cell count (4 kits × expected cells). |
| **Branch** | Classification drift | No router node; kit selection is a closed list of 4 (Rule of 5 respected). |
| **Loop** | Runaway fixes / subjective "looks fine" | `maxIterations: 3`; acceptance is the binary checklist above (no scores). Escalation = stop, report blockers, ask the human. |

**Human-mutation boundary:** N2b runs against copies, never the user's `brand-kit/*`. `activate-kit` in the probe writes `media-gaps.json` only inside the temp copy. Real curation and gap-crawl on the four kits remain behind N6 approval.