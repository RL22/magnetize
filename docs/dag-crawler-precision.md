# Map-Graph DAG: Crawler Precision, Token Dedupe & Voice URL Endpoint

## Step 1: Goal & Output Contract

**Goal:** Eliminate semantic brand-token collisions, portrait-vs-product misclassifications, fragmented testimonial captures, and missing single-URL voice mining across Magnetize's crawler and onboarding API.

**Bound Skills:**
- `dmb-algorithmic-color-palette` — distinct semantic token roles (`primary`, `accent`, `secondary`, `background`, `darkBackground`) with WCAG contrast guardrails.
- `chms-ad-creative` — portrait-before-product media classification and `.png` decoration z-index layering (above card `bg-color`, strictly under text).
- `chms-customer-research` — coherent `{ quote, author }` testimonial pairing from `<figure>` / `<blockquote>` + `<figcaption>` / `<cite>` without short name-only noise.
- `chms-copywriting` — single-page voice & lexicon mining via `POST /api/onboarding/mine-voice-url`.

**Input Schema:**
- `src/site-crawler.ts` (token resolution, `classifyMediaRole`, `extractPageContent`, `MEDIA_ROLE_DESCRIPTIONS`)
- `src/serve.ts` (`/api/onboarding/*` route table)
- `agents/brand-review-contract.md` (shared brand extraction & review contract)
- `test/site-crawler.test.ts` (crawler unit & integration test suite)

**Output Deliverable:**
- Updated `src/site-crawler.ts`, `src/serve.ts`, `agents/brand-review-contract.md`, and `test/site-crawler.test.ts` passing `bun test test/site-crawler.test.ts` and `bunx tsc --noEmit` with zero errors.

---

## Step 2: Topology Deconstruction & The Wait Test

| Node | Primitive | Responsibility | Bound Skill | Wait Test Result |
| :--- | :--- | :--- | :--- | :--- |
| N1 | Chain | Audit crawler, server routes, and review contract | — | Genuine root dependency |
| N2a | Diamond | Semantic Brand Token deduplication (`src/site-crawler.ts`) | `dmb-algorithmic-color-palette` | Independent of N2b–N2d -> Parallel |
| N2b | Diamond | Portrait-before-product & `.png` decoration rule (`src/site-crawler.ts`, `agents/brand-review-contract.md`) | `chms-ad-creative` | Independent of N2a, N2c, N2d -> Parallel |
| N2c | Diamond | Coherent `{ quote, author }` testimonial pairing (`src/site-crawler.ts`) | `chms-customer-research` | Independent of N2a, N2b, N2d -> Parallel |
| N2d | Diamond | `POST /api/onboarding/mine-voice-url` endpoint (`src/serve.ts`) | `chms-copywriting` | Independent of N2a–N2c -> Parallel |
| N3 | Chain (Merge Gate) | Author unit/integration tests in `test/site-crawler.test.ts` | — | Strictly requires N2a–N2d |
| N4 | Loop (Verifier) | Run `bun test test/site-crawler.test.ts && bunx tsc --noEmit` (`maxIterations: 3`) | `eval-engine` | Strictly requires N3 |

---

## Step 3: Model Tier Routing & Effort Binding

| Node | Tier | Effort | Task Alias | Pareto Rationale |
| :--- | :--- | :--- | :--- | :--- |
| N1: Codebase Audit | Tier 1 | Light | `delegate.sh --task triage` | Targeted file inspection, low reasoning overhead |
| N2a–N2d: Implementation | Tier 2 | Medium | `delegate.sh --task implement` | Strict TypeScript edits across 3 source/contract files |
| N3: Test Authoring | Tier 2 | Medium | `delegate.sh --task test-author` | Deterministic fixture design for edge cases |
| N4: Binary Verification | Tier 0 | N/A | `bun test && bunx tsc --noEmit` | Deterministic test + typecheck gate, zero LLM cost |

---

## Step 4: Shared State Payload Schema

```ts
export interface BranchResult {
  status: 'pending' | 'pass' | 'fail';
  filesTouched: string[];
  notes: string;
}

export interface CrawlerPrecisionGraphState {
  taskId: string;
  strictBoundary: readonly string[];
  iterationCount: number;
  maxIterations: 3;
  branches: {
    tokenDedupe: BranchResult;
    portraitBeforeProduct: BranchResult;
    coherentTestimonials: BranchResult;
    voiceUrlEndpoint: BranchResult;
  };
  binaryChecks: {
    distinctSemanticTokens: boolean;
    portraitBeforeProductAndChartRegex: boolean;
    coherentTestimonialsMin40Chars: boolean;
    mineVoiceUrlSsrfGuarded: boolean;
    decorationLayeringDocumented: boolean;
    testsPass: boolean;
    typecheckPass: boolean;
  };
  failureReasons: string[];
}
```

---

## Step 5: Visual Diagram

```mermaid
graph TD
  Start([Track B Input Files]) --> N1["N1: Audit Crawler, Serve & Contract (Tier 1)"]

  N1 --> N2a["N2a: Semantic Token Dedupe (Tier 2)<br/>dmb-algorithmic-color-palette"]
  N1 --> N2b["N2b: Portrait-Before-Product &amp; Decoration Rule (Tier 2)<br/>chms-ad-creative"]
  N1 --> N2c["N2c: Coherent Testimonials Pairing (Tier 2)<br/>chms-customer-research"]
  N1 --> N2d["N2d: POST /api/onboarding/mine-voice-url (Tier 2)<br/>chms-copywriting"]

  N2a --> Merge["Merge Gate: File Boundary &amp; Contract Check (Tier 0)"]
  N2b --> Merge
  N2c --> Merge
  N2d --> Merge

  Merge --> N3["N3: Update test/site-crawler.test.ts (Tier 2)"]
  N3 --> N4["N4: Binary Verifier — bun test &amp; tsc --noEmit (Tier 0)"]

  N4 -->|FAIL and iter &lt; 3| N2a
  N4 -->|FAIL and iter == 3| Escalate([Escalate Failure Report])
  N4 -->|ALL PASS| HumanGate["Human / Parent Review Gate"]
```

---

## Step 6: Defensive Guardrail Audit

| Primitive | Failure Mode | Mandatory Guardrail | Status |
| :--- | :--- | :--- | :--- |
| **Chain** | Brittleness & cascading failure | `POST /api/onboarding/mine-voice-url` enforces `isBlockedUrl(url)` SSRF guard and falls back to `crawl.brandName` when `brandName` is omitted. | Verified |
| **Diamond** | False independence & silent drops | Strict 5-file boundary enforced; Tier 0 merge gate verifies all 5 fixes are present before test authoring. | Verified |
| **Branch** | Overengineering & classification drift | `classifyMediaRole` keeps deterministic ordered rules (<= 5 primary media groups: avatars -> product -> client logo -> decoration -> thumbnail/lifestyle) with `\bcharts?\b` word boundaries. | Verified |
| **Loop** | Runaway token burn & subjective hedging | Circuit breaker `maxIterations: 3` bound to deterministic Tier 0 binary checklist (`bun test` + `bunx tsc --noEmit`). | Verified |
