# Map-Graph DAG: Onboarding Step 4 Voice Studio & Step 5/6 Re-Org

## Step 1: Goal & Output Contract

**Objective:** Upgrade `web/onboarding.html` with a Step 2 duplicate-color guard, an interactive zero-scroll Step 4 Voice Studio (dual-mode upload/URL mining, 4 voice dimensions, clickable off-limits chips, deterministic Live Before/After preview, collapsible raw playbook drawer), and reorganized Step 5 (Testimonials) & Step 6 (Brand Files, Templates, Existing Assets, Voice Examples with URL mining) while preserving Basecoat + vanilla ESM and `/api/onboarding/save-kit` compatibility.

- **Inputs:**
  - `docs/step4-voice-ux-proposal.md` (UX spec, CSS tokens, HTML layout, state contract)
  - `web/onboarding.html` (7-step Basecoat onboarding wizard)
  - `src/voice-miner.ts` & `src/serve.ts` (read-only API contracts: `VoiceDraft`, `/api/onboarding/mine-voice-url`, `/api/onboarding/save-kit`)
  - Bound design & copy skills: `dmb-form-design`, `dmb-micro-interactions`, `dmb-wcag-accessibility`, `dmb-tab-navigation`, `chms-copywriting`, `chms-onboarding`
- **Outputs:**
  - `docs/dag-onboarding-voice-studio.md` (this 6-step DAG)
  - Updated `web/onboarding.html` (syntax-verified, WCAG 2.2 AA compliant, zero-scroll per step)

---

## Step 2: Topology Deconstruction & The Wait Test

| Node | Primitive | Responsibility | Bound Skills | Wait Test Result |
| :--- | :--- | :--- | :--- | :--- |
| **N1: Contract Audit** | Chain (Entry) | Read proposal, existing `onboarding.html`, and backend payload contracts (`save-kit`, `mine-voice-url`). | `chms-onboarding` | Entry node — required before authoring. |
| **N2A: Step 2 Color Guard** | Diamond (Branch A) | Implement duplicate-hex prevention/auto-swap across the 5 semantic Brand Token roles with inline status feedback. | `dmb-form-design`, `dmb-wcag-accessibility` | Independent of Step 4 & Step 5/6 UI — **parallelized**. |
| **N2B: Step 4 Voice Studio** | Diamond (Branch B) | Build dual-mode Import Bar (file + URL mining), 4 interactive Voice Dimensions, clickable Off-Limits chips, Live Before/After deterministic preview, and `<details>` Raw Playbook two-way sync. | `dmb-form-design`, `dmb-micro-interactions`, `dmb-wcag-accessibility`, `chms-copywriting` | Independent of Step 2 & Step 5/6 markup — **parallelized**. |
| **N2C: Step 5/6 Re-Org** | Diamond (Branch C) | Move Testimonials (`"quote" — Author` cards) into Step 5 (`Audience, Positioning & Proof`); update Step 6 tabs to `Brand Files`, `Templates`, `Existing Assets`, and `Voice Examples` (text + URL mining). | `dmb-tab-navigation`, `dmb-form-design`, `chms-onboarding` | Independent of Step 2 & Step 4 — **parallelized**. |
| **N3: Merge & DOM Contract Gate** | Chain (Merge Gate) | Integrate N2A–N2C into `web/onboarding.html`; verify unique DOM IDs, JS ESM syntax via Bun parser, and `save-kit` payload parity. | `dmb-wcag-accessibility` | Strictly requires N2A, N2B, N2C outputs — **genuine wait**. |
| **N4: Critic Loop & Polish** | Loop (Evaluator-Optimizer) | Run deterministic binary verifier checks (syntax, DOM ID integrity, ARIA roles, zero-scroll budget); patch any failures up to `maxIterations = 3`. | `dmb-wcag-accessibility`, `dmb-micro-interactions` | Strictly requires N3 merged artifact — **genuine wait**. |
| **N5: Human Review Gate** | Chain (Approval) | Present changed files, verification output, and live onboarding preview for human sign-off before merge. | `chms-onboarding` | Strictly requires N4 pass — **genuine wait**. |

All non-dependent UI workstreams fail the sequential Wait Test and are refactored into a 3-way **Diamond** (`N2A`, `N2B`, `N2C`).

---

## Step 3: Model Tier Routing & Effort Binding

| Node | Tier | Effort | Task Alias | Pareto Cost/Quality Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **N1: Contract Audit** | Tier 1 | Light | `delegate.sh --task contract-extract` | Fast structured extraction of DOM IDs and API payload shapes. |
| **N2A: Step 2 Color Guard** | Tier 2 | Medium | `delegate.sh --task ui-implement` | Pure state + WCAG inline feedback logic in vanilla ESM. |
| **N2B: Step 4 Voice Studio** | Tier 2 | Medium | `delegate.sh --task ui-implement` | Core interactive studio, deterministic rewrite pipeline, and accessible CSS/HTML. |
| **N2C: Step 5/6 Re-Org** | Tier 2 | Medium | `delegate.sh --task ui-implement` | Tablist ARIA semantics, testimonial cards, and URL-mining integration. |
| **N3: Merge & DOM Contract Gate** | Tier 0 | N/A | `bun` AST/script check | Deterministic JS parse, duplicate-ID scan, and selector cross-check; zero LLM cost. |
| **N4: Critic Loop & Polish** | Tier 0 + Tier 2 | Medium | `delegate.sh --task ui-verify-fix` | Binary verifier runs at Tier 0; only failing checks invoke Tier 2 targeted patch. |
| **N5: Human Review Gate** | Human | N/A | Manual `/onboarding` check | Enforces page-only / human-in-the-loop verification before merge. |

---

## Step 4: Shared State Payload Schema

```ts
export type SemanticRole = 'primary' | 'accent' | 'secondary' | 'background' | 'darkBackground';

export interface VoiceStudioState {
  cadence: 'punchy' | 'direct' | 'editorial';
  formality: 'casual' | 'pro' | 'formal';
  perspective: 'first' | 'third';
  contractions: boolean;
  rawPlaybookDirty: boolean;
  bannedWords: Array<{ label: string; active: boolean; builtin: boolean }>;
  sampleIdx: number;
  injectClicheDemo: boolean;
}

export interface BranchResult {
  branchId: 'N2A' | 'N2B' | 'N2C';
  status: 'pending' | 'passed' | 'failed';
  domIdsAdded: string[];
  notes: string;
}

export interface BinaryCheckResult {
  esmSyntaxValid: boolean;
  noDuplicateDomIds: boolean;
  noBrokenElementRefs: boolean;
  ariaControlsComplete: boolean;
  saveKitPayloadCompatible: boolean;
}

export interface GraphState {
  taskId: string;
  targetFiles: ['docs/dag-onboarding-voice-studio.md', 'web/onboarding.html'];
  semanticTokens: Record<SemanticRole, string>;
  voiceStudio: VoiceStudioState;
  step6Tabs: ['assets', 'templates', 'existing', 'samples'];
  branchResults: Record<'N2A' | 'N2B' | 'N2C', BranchResult>;
  verifierChecks: BinaryCheckResult;
  iterationCount: number;
  maxIterations: 3;
  failureReasons: string[];
  humanApproved: boolean;
}
```

---

## Step 5: Visual Diagram Generation

```mermaid
graph TD
  N1["N1: Contract Audit (Tier 1 · Light)"] --> N2A["N2A: Step 2 Duplicate-Color Guard (Tier 2 · Medium)"]
  N1 --> N2B["N2B: Step 4 Voice Studio (Tier 2 · Medium)"]
  N1 --> N2C["N2C: Step 5/6 Re-Org (Tier 2 · Medium)"]

  N2A --> N3["N3: Merge & DOM/ESM Syntax Gate (Tier 0 · N/A)"]
  N2B --> N3
  N2C --> N3

  N3 --> N4V{"N4: Binary Verifier Checklist Pass? (Tier 0)"}
  N4V -- "FAIL (iter < max_iterations)" --> N4F["N4 Fix: Targeted Patch (Tier 2 · Medium)"]
  N4F --> N3
  N4V -- "FAIL (iter == max_iterations)" --> ESC["Escalate to Human with Failure Ledger"]
  N4V -- "PASS" --> N5["N5: Human Review Gate (/onboarding Visual Check)"]
```

---

## Step 6: Defensive Guardrail Audit

| Primitive | Failure Mode | Mandatory Guardrail Applied |
| :--- | :--- | :--- |
| **Chain** | Brittleness & cascading failure across `mine-voice-url` / `save-kit` | Graceful client-side fallback when `POST /api/onboarding/mine-voice-url` returns non-2xx or network error (inline `role="alert"` status, button re-enabled in `finally`). |
| **Diamond** | False independence & DOM ID collisions between Step 2, Step 4, and Step 5/6 | Scoped DOM ID namespaces (`token-*`, `voice-*` / `dim-*` / `banned-*`, `testimonial-*` / `existing-*` / `sample-url-*`) verified at Tier 0 Merge Gate (`N3`) before completion. |
| **Branch** | Overengineering & classification drift | **Rule of 5:** Step 6 tab router capped at 4 tabs (`assets`, `templates`, `existing`, `samples`) and Voice Dimensions capped at 4 controls (`cadence`, `formality`, `perspective`, `contractions`). |
| **Loop** | Runaway token burn & subjective evaluator hedging | **Circuit Breaker & Binary Gate:** `maxIterations = 3` with hard escalation; verifier uses 5 deterministic boolean checks (`esmSyntaxValid`, `noDuplicateDomIds`, `noBrokenElementRefs`, `ariaControlsComplete`, `saveKitPayloadCompatible`). |
