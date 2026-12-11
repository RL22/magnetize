# `/map-graph` DAG — Magnetize Phase 2: `/review` End-to-End Implementation

> Historical plan. Kit names here were scrubbed. Those kits are not in this repo. The tracked kit is `brand-kit/sample`.

## Step 1: Goal & Output Contract

- **Core Objective:** Implement the Phase 2 `/review` workflow ([phase-2-review-prd.md](phase-2-review-prd.md)) so marketers transition seamlessly from `/onboarding` → `/review?kit=<slug>&new=1`, run live generation or bridge handoff, approve `plan.md`, perform linked-set-safe slot edits, and approve/export with strict hash integrity.
- **Typed Inputs:**
  - [docs/phase-2-review-prd.md](phase-2-review-prd.md) (approved Phase 2 PRD)
  - `src/serve.ts` (HTTP API, `storyView`, `/api/brand-kit`, `/api/stories`, `/api/jobs/:jobId/*`)
  - `src/copy.ts` (`parseCopy`, `set:<name>` block syntax, slot resolution)
  - `web/review.html` (Basecoat `0.3.2` + vanilla ESM review UI)
  - `test/review-ui.test.ts` (Bun UI/API verification suite)
- **Output Deliverables:**
  - `docs/dag-phase2-review.md` (this 6-step DAG)
  - `src/copy-patch.ts` (pure, deterministic `copy.md` slot patcher for `scope: 'set' | 'variant'`)
  - Updated `src/serve.ts` (campaign-scoped `?kit=`, `kits[]` + `mode`, visual slot provenance in `storyView`, `POST /api/jobs/:jobId/slots`, `skippedStale` in `approve-clean`)
  - Updated `web/review.html` (Brand Kit Switcher, clean `?new=1` Create New view, `serve` vs `bridge` execution + 2s polling, Stage 2 Plan Gate UI, Linked-Set-Safe Slot Quick Edit, per-card Request Changes, Run Second Opinion)
  - Updated `test/review-ui.test.ts` + `test/copy-patch.test.ts` passing `bun test` and `bunx tsc --noEmit`.

---

## Step 2: Topology Deconstruction & The Wait Test

### Primitives Mapping

| Node | Primitive | Responsibility | Bound Tier / Tool |
| :--- | :--- | :--- | :--- |
| **N1: Contract Lock** | Chain | Verify exact `copy.md` syntax (`src/copy.ts`), `storyView` shape (`src/serve.ts`), and `review.html` selectors | Tier 1 (Context Extract) |
| **N2a: Slot Patcher Module (`src/copy-patch.ts`)** | Diamond (Branch A) | Pure function to patch `set:<name>` or `## <jobId>` slots in `copy.md` without wiping siblings or clobbering inheritance | Tier 2 (`implement`) |
| **N2b: Server APIs (`src/serve.ts`)** | Diamond (Branch B) | `?kit=<slug>` read-only resolution, `kits[]` + `mode`, `brief.json` kit persistence, `storyView` slot provenance, `POST /api/jobs/:jobId/slots`, `approve-clean` `skippedStale` | Tier 2 (`implement`) |
| **N2c: Review UI (`web/review.html`)** | Diamond (Branch C) | Kit Switcher, clean Create New mode, `serve` polling / `bridge` handoff card, Plan Gate UI, Linked-Set Slot Quick Edit, per-card Request Changes, Second Opinion trigger | Tier 2 (`implement`) |
| **N3: Merge & Typecheck Gate** | Chain (Gate) | Reconcile API payload shapes between `src/serve.ts`, `src/copy-patch.ts`, and `web/review.html`; run `bunx tsc --noEmit` | Tier 0 (Deterministic) |
| **N4: Test & Verify Loop** | Loop (`maxIterations: 3`) | Run `bun test test/copy-patch.test.ts test/review-ui.test.ts` + full `bun test`; fix any failing binary check | Tier 0 + Tier 2 |
| **N5: Skeptic Diff Review** | Chain (Gate) | Independent cross-model audit of staged changes (`delegate --task review`) before merge | Tier 3 (`review`) |
| **N6: Human Pilot Verification** | Chain (Gate) | Restart local server on port 4790 and hand off `/review?kit=northstar&new=1` to user | Human-in-the-loop |

### Wait Test Audit

| Proposed Link | Wait Test Question | Verdict | Action |
| :--- | :--- | :--- | :--- |
| `N1 -> N2a, N2b, N2c` | Do N2a, N2b, and N2c require the locked API/payload contract from N1? | **YES** | Keep sequential from N1. |
| `N2a -> N2b -> N2c` | Does implementing `src/copy-patch.ts`, `src/serve.ts`, or `web/review.html` strictly require waiting for the other files once payload contracts are locked in N1? | **NO** | **Refactored to Diamond** (`N2a \|\| N2b \|\| N2c`) converging at Tier 0 Gate N3. |
| `N2* -> N3 -> N4` | Does `bun test` require all three branches merged and typechecking cleanly? | **YES** | Maintain Merge Gate N3 → Loop N4. |

---

## Step 3: Model Tier Routing & Effort Binding

| Node | Tier | Effort | Task Alias | Pareto Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **N1: Contract Lock** | Tier 1 | Light | `bulk` / direct read | Bounded file reads of `src/copy.ts` and `src/serve.ts`. |
| **N2a / N2b / N2c: Implementation** | Tier 2 | Medium | `implement` / driver | Frontier code generation for TypeScript modules and vanilla ESM UI. |
| **N3: Merge & Typecheck Gate** | Tier 0 | N/A | `bunx tsc --noEmit` | Zero-cost deterministic type and contract verification. |
| **N4: Test & Verify Loop** | Tier 0 + Tier 2 | N/A / Medium | `bun test` | Deterministic binary verifier; Tier 2 patches only on red tests. |
| **N5: Skeptic Diff Review** | Tier 3 | High | `delegate --task review` | Cross-model adversarial check reserved strictly for final diff audit. |
| **N6: Human Verification** | Human | N/A | Live browser pilot | Mandatory human sign-off on `/review?kit=northstar&new=1`. |

---

## Step 4: Shared State Payload Schema

```ts
export interface Phase2ReviewGraphState {
  taskId: string;
  prdPath: 'docs/phase-2-review-prd.md';
  branchResults: {
    copyPatchReady: boolean;
    serveApiReady: boolean;
    reviewUiReady: boolean;
  };
  binaryChecklist: {
    kitParamAndBriefBinding: boolean;
    cleanCreateNewMode: boolean;
    serveAutoConfirmAndPoll: boolean;
    bridgeHandoffCard: boolean;
    planGateAcceptAndRevise: boolean;
    linkedSetSafeQuickEdit: boolean;
    perAssetRequestChanges: boolean;
    approveCleanStaleContract: boolean;
    typecheckPass: boolean;
    testsPass: boolean;
  };
  iterationCount: number;
  maxIterations: 3;
  failureReason: string | null;
}
```

---

## Step 5: Visual Diagram Generation

```mermaid
graph TD
    N1["N1: Contract Lock (Tier 1)"] --> N2a["N2a: src/copy-patch.ts (Tier 2)"]
    N1 --> N2b["N2b: src/serve.ts APIs (Tier 2)"]
    N1 --> N2c["N2c: web/review.html UI (Tier 2)"]

    N2a --> N3{"N3: Merge & tsc Gate (Tier 0)"}
    N2b --> N3
    N2c --> N3

    N3 --> N4["N4: bun test Loop (Tier 0 / Tier 2)"]
    N4 --> Check{"Binary Checklist Pass?"}
    Check -- "FAIL & iter < 3" --> N4
    Check -- "FAIL & iter >= 3" --> Escalate["Escalate to User"]
    Check -- "PASS" --> N5["N5: Cross-Model Skeptic Review (Tier 3)"]
    N5 --> N6["N6: Live Server & Human Pilot Gate"]
```

---

## Step 6: Defensive Guardrail Audit

| Primitive | Failure Mode | Mandatory Guardrail |
| :--- | :--- | :--- |
| **Chain** | Cascading mismatch between `src/serve.ts` and `web/review.html` | Lock JSON request/response shapes in N1 before editing; verify via `bunx tsc --noEmit` + `test/review-ui.test.ts`. |
| **Diamond** | Parallel branches drift on field names (`slots`, `skippedStale`, `mode`) | Explicit Tier 0 Merge Gate (N3) + integration test exercising live HTTP calls against `serve()`. |
| **Branch** | Mode drift between `serve` and `bridge` execution | Strictly 2 modes (`serve` vs `bridge`) derived from `Boolean(ctx.bridge.onBridgeSubmit)` — never guessed on the client. |
| **Loop** | Infinite test-fix cycle or subjective pass claims | `maxIterations: 3` circuit breaker + 10-item deterministic binary verifier checklist in `test/review-ui.test.ts` and `test/copy-patch.test.ts`. |
