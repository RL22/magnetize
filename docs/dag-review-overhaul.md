# `/map-graph` DAG — `/review` Page Dembrandt Overhaul

## Step 1: Goal & Output Contract

- **Core Objective:** Overhaul `web/review.html` and its verification suite in `test/review-ui.test.ts` to resolve all 7 UX/accessibility blockers (B1–B7) and major hierarchy/contrast defects (M1–M8) under Magnetize's Basecoat + vanilla ESM stack.
- **Typed Inputs:**
  - `docs/review-ux-critique.md` (Dembrandt audit report covering Stages 1–6)
  - `web/review.html` (current vanilla ESM + Basecoat `0.3.2` review gate UI)
  - `web/onboarding.html` (read-only reference for `--aa-*` tokens, `.btn-aa`, `:focus-visible`)
  - `src/serve.ts` (read-only API contract reference for `/api/stories`, `/api/jobs/:jobId/preview/:hash/slide/:n`, `/api/jobs/:jobId/approve`, `/api/stories/:id/approve-clean`, `/api/stories/:id/agents/:agent/copy-inline`)
- **Output Deliverables:**
  - `docs/dag-review-overhaul.md` (this 6-step DAG architecture)
  - `web/review.html` (WCAG 2.2 AA, high-contrast `.btn-aa`, multi-slide carousel viewer, safe quick edit, full `fetch()` error recovery, clear CTA hierarchy)
  - `test/review-ui.test.ts` (automated Bun test assertions covering WCAG structure, carousel pager, `.btn-aa` contrast, and error recovery)
- **Bound Skills:** `dmb-dembrandt`, `dmb-wcag-accessibility`, `dmb-button-states`, `dmb-notifications-and-recovery`, `dmb-visual-emphasis-and-hierarchy`.

---

## Step 2: Topology Deconstruction & The Wait Test

### Primitives Mapping

| Node | Primitive | Responsibility | Bound Skill |
| :--- | :--- | :--- | :--- |
| **N1: Audit & Contract Ingest** | Chain | Read critique, existing `web/review.html`, `web/onboarding.html` tokens, and `src/serve.ts` API contracts | `dmb-dembrandt` |
| **N2a: WCAG Structure & Focus Spec** | Diamond (Branch A) | Skip link, `<main id="main-content">`, `<h1>`–`<h3>` hierarchy, `:focus-visible`, live regions (`B3`, `B6`) | `dmb-wcag-accessibility` |
| **N2b: Token, Contrast & CTA Hierarchy Spec** | Diamond (Branch B) | Port `--aa-*` & `.btn-aa`, single primary CTA per state, busy button states, eligible counts (`B5`, `M1`–`M4`) | `dmb-button-states`, `dmb-visual-emphasis-and-hierarchy` |
| **N2c: Interactive Flows & Recovery Spec** | Diamond (Branch C) | Carousel slide pager (`B1`), safe Quick Edit (`B2`), `apiFetch` + assertive error banner (`B4`), active agent derivation (`B7`) | `dmb-notifications-and-recovery` |
| **N3: Merge Validation Gate** | Chain (Gate) | Reconcile DOM IDs, ARIA attributes, CSS classes, and JS handlers across N2a–N2c before writing HTML | Tier 0 deterministic check |
| **N4: Implement `web/review.html`** | Chain | Apply unified markup, CSS tokens, and vanilla ESM logic to `web/review.html` | `dmb-dembrandt` |
| **N5: Test & Verify Loop** | Loop (`maxIterations: 3`) | Update `test/review-ui.test.ts` and run `bun test test/review-ui.test.ts` against binary acceptance checklist | Tier 0 verifier |
| **N6: Human Approval Gate** | Chain (Gate) | Present diff summary and exact test output to coordinator/human before merge | Human-in-the-loop |

### Wait Test Audit

| Proposed Link | Wait Test Question | Verdict | Action |
| :--- | :--- | :--- | :--- |
| `N1 -> N2a, N2b, N2c` | Do N2a, N2b, and N2c require N1's contract ingest? | **YES** | Maintain sequential dependency from N1. |
| `N2a -> N2b -> N2c` | Does defining `.btn-aa` tokens or `apiFetch` error handling strictly require the skip-link spec first? | **NO** | **Refactored to Diamond** (`N2a || N2b || N2c`) converging at N3. |
| `N2* -> N3 -> N4` | Does editing `web/review.html` strictly require reconciled IDs/classes from all 3 spec branches? | **YES** | Maintain Merge Validation Gate N3 before single-file write N4. |
| `N4 -> N5` | Does running `bun test test/review-ui.test.ts` strictly require `web/review.html` to be written? | **YES** | Maintain sequential link into Loop N5. |

---

## Step 3: Model Tier Routing & Effort Binding

| Node | Tier | Effort | Task Alias | Pareto Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **N1: Audit & Contract Ingest** | Tier 1 | Light | `delegate.sh --task context-extract` | Bounded file reads and contract extraction; no deep reasoning required. |
| **N2a / N2b / N2c: Parallel Specs** | Tier 2 | Medium | `delegate.sh --task ui-spec` | Concrete WCAG/Basecoat component design without over-spending Tier 3. |
| **N3: Merge Validation Gate** | Tier 0 | N/A | `delegate.sh --task schema-check` | Deterministic check that element IDs, `aria-controls`, and JS selectors match 1:1. |
| **N4: Implement `web/review.html`** | Tier 2 | Medium | `delegate.sh --task frontend-impl` | Single-file vanilla HTML/CSS/ESM implementation. |
| **N5: Test & Verify Loop** | Tier 0 + Tier 2 | N/A / Medium | `bun test test/review-ui.test.ts` | Deterministic Bun test runner executes binary checklist; Tier 2 patches failures only if any check fails. |
| **N6: Human Approval Gate** | Human | N/A | Coordinator review | Mandatory human gate per Magnetize workflow. |

---

## Step 4: Shared State Payload Schema

```ts
export interface ReviewOverhaulState {
  taskId: string;
  targetFiles: readonly [
    'docs/dag-review-overhaul.md',
    'web/review.html',
    'test/review-ui.test.ts',
  ];
  boundSkills: readonly [
    'dmb-dembrandt',
    'dmb-wcag-accessibility',
    'dmb-button-states',
    'dmb-notifications-and-recovery',
    'dmb-visual-emphasis-and-hierarchy',
  ];
  branchResults: {
    wcagSpecReady: boolean;
    contrastHierarchyReady: boolean;
    interactiveRecoveryReady: boolean;
  };
  binaryChecklist: {
    b1CarouselMultiSlide: boolean;
    b2SafeQuickEdit: boolean;
    b3WcagStructureAndFocus: boolean;
    b4FetchErrorRecovery: boolean;
    b5PostIntakeAndBtnAa: boolean;
    b6LiveRegionSemantics: boolean;
    b7DynamicReviseAgent: boolean;
    testsPassing: boolean;
  };
  iterationCount: number;
  maxIterations: number; // default: 3
  failureReason: string | null;
}
```

---

## Step 5: Visual Diagram Generation

```mermaid
graph TD
    N1["N1: Audit & Contract Ingest (Tier 1)"] --> N2a["N2a: WCAG Structure & Focus (Tier 2)"]
    N1 --> N2b["N2b: Tokens, .btn-aa & CTA Hierarchy (Tier 2)"]
    N1 --> N2c["N2c: Carousel, Quick Edit & Error Recovery (Tier 2)"]

    N2a --> N3{"N3: Merge Validation Gate (Tier 0)"}
    N2b --> N3
    N2c --> N3

    N3 --> N4["N4: Implement web/review.html (Tier 2)"]
    N4 --> N5["N5: Run bun test test/review-ui.test.ts (Tier 0)"]

    N5 --> Check{"Binary Checklist Pass?"}
    Check -- "FAIL & iter < max_iterations (3)" --> N4
    Check -- "FAIL & iter >= max_iterations" --> Escalate["Escalate Failure Report to Coordinator"]
    Check -- "PASS" --> N6["N6: Human / Coordinator Approval Gate"]
```

---

## Step 6: Defensive Guardrail Audit

| Primitive | Failure Mode | Guardrail Applied in This DAG | Status |
| :--- | :--- | :--- | :--- |
| **Chain** | Brittleness & cascading failure | `N1 -> N3 -> N4` enforces strict file boundary (`web/review.html`, `test/review-ui.test.ts` only); any missing API field falls back cleanly in client UI without touching `src/serve.ts`. | Verified |
| **Diamond** | False independence & silent drops | `N2a`, `N2b`, `N2c` converge at Tier 0 Merge Validation Gate (`N3`) verifying every `id`, `aria-controls`, `aria-describedby`, and CSS class exists before `N4` writes `web/review.html`. | Verified |
| **Branch** | Overengineering & classification drift | **Rule of 5:** Only 3 parallel spec branches (`<= 5`), no speculative router node needed. | Verified |
| **Loop** | Runaway token burn & subjective hedging | **Circuit Breaker & Binary Gate:** `N5` caps retries at `maxIterations = 3` and evaluates strictly via deterministic `bun test test/review-ui.test.ts` binary assertions (no subjective scoring). | Verified |
