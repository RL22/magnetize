# `/map-graph` DAG — `/review` Design & Blocked-Card Recovery Pass

## Step 1: Goal & Output Contract

- **Core Objective:** Conduct a multi-agent design and recovery pass on `/review` (`web/review.html` + `src/serve.ts`) to eliminate dead-end blocked cards (`a.hash === null` disabling `Quick Edit` & `Request Changes`), fix empty card whitespace, and elevate visual hierarchy and error recovery.
- **Typed Inputs:** `web/review.html`, `src/serve.ts`, `src/copy.ts`, `src/copy-patch.ts`, user bug screenshot (`sassa-d560cb-codex-01` blocked by `"40%" is not a brand source ID` with all actions disabled).
- **Output Deliverables:** `docs/dag-review-design-pass.md`, parallel Kimi + DeepSeek audit findings, upgraded `src/serve.ts` (unrendered/blocked job Quick Edit + Request Changes + allowed-ID hints), upgraded `web/review.html` (compact blocked-card recovery UI, live iframe polish, Basecoat hierarchy), and passing `bun test` + `bunx tsc --noEmit`.

---

## Step 2: Topology Deconstruction & The Wait Test

| Node | Primitive | Responsibility | Executor / Model |
| :--- | :--- | :--- | :--- |
| **N1: Problem Framing** | Chain | Lock screenshot repro (`a.hash === null` dead end) and target files | Driver |
| **N2a: Visual & UX Design Pass** | Diamond (Branch A) | Audit `web/review.html` card density, blocked-card layout, iframe chrome, button hierarchy | `opencode/kimi-k3.1-pro` |
| **N2b: Recovery & API Contract Pass** | Diamond (Branch B) | Audit `src/serve.ts` + `web/review.html` blocked-card slot editing (`copy.md` fallback), `Request Changes` without hash, inline allowed-value hints | `opencode/deepseek-v4-pro` |
| **N3: Synthesis & Merge Gate** | Chain (Gate) | Reconcile Kimi + DeepSeek recommendations into a single surgical edit plan | Driver |
| **N4: Implement Fixes** | Chain | Update `src/serve.ts`, `web/review.html`, and `test/review-ui.test.ts` | Driver |
| **N5: Verify & Restart Loop** | Loop (`maxIterations: 3`) | Run `bun test` + `bunx tsc --noEmit`, restart port 4790 | Tier 0 |

**Wait Test:** N2a (Visual/UX design pass) and N2b (Recovery/API pass) are independent read-only audits → Diamond fan-out running Kimi and DeepSeek in parallel!

---

## Step 3: Model Tier Routing & Effort Binding

| Node | Tier | Effort | Route | Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **N2a: Visual & UX Design** | Tier 2 | High | `opencode` (`opencode/kimi-k3.1-pro`) | Strong visual/UI design critique and layout hierarchy analysis. |
| **N2b: Recovery & API Contract** | Tier 3 | High | `opencode` (`opencode/deepseek-v4-pro`) | Strong technical/contract reasoning for state-machine recovery flows. |
| **N4–N5: Implementation & Gate** | Tier 2 / Tier 0 | Medium / N/A | Driver + `bun test` + `tsc` | Direct workspace edits verified by deterministic binary checks. |

---

## Step 4: Shared State Payload Schema

```ts
export interface ReviewDesignPassState {
  taskId: string;
  kimiAudit: string | null;
  deepseekAudit: string | null;
  binaryChecklist: {
    blockedCardQuickEditEnabled: boolean;
    blockedCardRequestChangesEnabled: boolean;
    blockedCardShowsAllowedHints: boolean;
    compactBlockedCardLayout: boolean;
    testsPass: boolean;
    typecheckPass: boolean;
  };
  iterationCount: number;
  maxIterations: 3;
}
```

---

## Step 5: Visual Diagram Generation

```mermaid
graph TD
    N1["N1: Repro & Scope (Driver)"] --> N2a["N2a: Visual/UX Pass (Kimi K3.1 Pro)"]
    N1 --> N2b["N2b: Recovery/API Pass (DeepSeek V4 Pro)"]

    N2a --> N3{"N3: Synthesis Gate (Driver)"}
    N2b --> N3

    N3 --> N4["N4: Implement src/serve.ts + web/review.html"]
    N4 --> N5["N5: bun test & tsc Loop (Tier 0)"]
    N5 --> Check{"Binary Checks Pass?"}
    Check -- "FAIL & iter < 3" --> N4
    Check -- "PASS" --> Live["Restart Port 4790 & Hand Off"]
```

---

## Step 6: Defensive Guardrail Audit

| Primitive | Failure Mode | Mandatory Guardrail |
| :--- | :--- | :--- |
| **Diamond** | One external model times out or errors | Both run in parallel with explicit timeouts; driver reconciles whichever completes and never blocks indefinitely. |
| **Chain** | Editing blocked cards bypasses hash/plan safety | `POST /api/jobs/:jobId/slots` still requires accepted `planHash` + `hash: null` only when `current.hash === null` (blocked/unrendered); rendered jobs keep strict `409` hash check. |
| **Loop** | Regressing existing `/review` tests | Tier 0 `bun test` + `bunx tsc --noEmit` must exit 0 before restarting the server. |
