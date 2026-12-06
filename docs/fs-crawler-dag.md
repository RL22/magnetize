# Filesystem Brand Crawler — `/map-graph` DAG Specification

This specification architects Magnetize's local **Filesystem Brand Crawler** (`src/fs-crawler.ts`) as a 6-step directed agent graph (DAG) aligned with `AGENTS.md` and `agents/brand-review-contract.md`.

---

## Step 1: Goal & Output Contract

### Core Objective
Deterministically scan a user-selected local brand directory (guides, fonts, logos, icons, product screenshots, client assets, CSS/JSON tokens, and agency templates) inside strict path-traversal boundaries to produce a `SiteCrawlResult`-compatible `FsCrawlResult` ready for `/onboarding` and the Brand Review Contract.

### Input Schema
```ts
export type FsCrawlOptions = {
  /** Maximum subdirectory depth relative to rootDir (default: 5). */
  maxDepth?: number;
  /** Maximum total files scanned before stopping (default: 500). */
  maxFiles?: number;
  /** Maximum single-file size in bytes (default: 15 * 1024 * 1024 = 15 MB). */
  maxFileBytes?: number;
  /** Maximum classified visual assets returned (default: 50). */
  maxAssets?: number;
  /** Optional explicit brand name override. */
  brandName?: string;
};
```
- **Primary Input**: `rootDir: string` (local directory path), `options?: FsCrawlOptions`.
- **Trusted Local Modules**: `readGuide` (`src/kit-guide.ts`), `normalizeColor` / `applyContrastGuard` / `SiteCrawlResult` types (`src/site-crawler.ts`).

### Output Deliverable
- **Primary Artifact**: `FsCrawlResult` (a strict superset of `SiteCrawlResult` with `source: 'filesystem'`, `rootDir`, `filesScanned`, `skipped`, `localAssets`, `fontFiles`, `guideFiles`, `tokenFiles`, and `templateCandidates`) so `/onboarding` consumes it identically to a URL crawl.
- **Downstream Consumer**: `/onboarding` wizard → Human approval in `/review` (page-only approval boundary).

---

## Step 2: Topology Deconstruction & The Wait Test

### Canonical Graph Primitives
| Phase | Node(s) | Primitive | Purpose |
| :--- | :--- | :--- | :--- |
| **1. Containment & Walk** | `N1: Root Canonicalizer & Safe Walker` | **Chain** (Entry) | Canonicalize `rootDir` via `realpathSync`, reject symlink escapes, skip `node_modules`, `.git`, `.DS_Store`, hidden dirs, and files `> 15MB`, enforcing `maxDepth = 5` and `maxFiles = 500`. |
| **2. File Classification** | `N2: File Bucket Router` | **Branch** (5 routes) | Deterministically route each discovered file into $\le 5$ typed buckets: `visual`, `font`, `tokens`, `guide`, `template`. |
| **3. Parallel Extraction** | `N3a..N3e` | **Diamond** (Fan-out) | Five independent extractors run concurrently over disjoint file buckets. |
| **4. Synthesis & Quota Gate** | `N4: Merge Validation & Contrast Gate` | **Chain** (Merge Gate) | Reconcile tokens, apply WCAG contrast guard, cap visual assets at 50 with balanced role quotas, and validate `FsCrawlResult` invariants. |
| **5. Studio Readiness Check** | `N5: Binary Verifier Critic` ↔ `N6: Targeted Recovery` | **Loop** (`maxIterations = 3`) | Evaluate Brand Review Contract binary checks (`PASS`/`FAIL`); run bounded recovery if needed before handing off to `/onboarding`. |
| **6. Human Gate** | `N7: Human Review & Approval (/onboarding → /review)` | **Human Gate** | Human inspects extracted tokens, media, copy, and ICPs; page-only approval. |

### The Wait Test Audit
Every sequential link was audited with: *"Does this step strictly require the output of the step immediately before it?"*

| Edge | Wait Test Result | Decision |
| :--- | :--- | :--- |
| `N1 (Safe Walker)` → `N2 (File Bucket Router)` | **PASS (YES)** — Routing requires the canonicalized, containment-verified file manifest. | Keep sequential **Chain**. |
| `N2` → `N3a (Visual Classifier)` / `N3b (Font Detector)` / `N3c (Token Extractor)` / `N3d (Guide Miner)` / `N3e (Template Scanner)` | **FAIL (NO)** if run sequentially — Each extractor reads an independent file bucket with zero cross-dependency. | Refactor into **Diamond** (5-way parallel fan-out). |
| `N3a..N3e` → `N4 (Merge Validation Gate)` | **PASS (YES)** — Palette resolution needs CSS/JSON + guide hexes; font resolution needs `@font-face` + local font files + guide typography; `logoUrl` needs classified `brand-asset`. | Converge at Tier 0 **Merge Validation Gate**. |
| `N4` → `N5 (Binary Verifier Critic)` | **PASS (YES)** — Verifier checks the assembled `FsCrawlResult`. | Keep sequential **Chain** into bounded **Loop**. |
| `N5` → `N7 (Human Approval Gate)` | **PASS (YES)** — Human reviews verified kit or explicit `MISSING`/`CONTRAST FAIL` remediation items. | Keep sequential **Human Gate**. |

---

## Step 3: Model Tier Routing & Effort Binding

Per the Pareto Model Catalog Heuristic, the entire local filesystem crawler (`N1`–`N4`) executes deterministically at **Tier 0** (zero LLM tokens, sub-second local latency). LLM tiers are reserved strictly for optional downstream enrichment or review-loop recovery when invoked by the onboarding workflow.

| Node | Tier | Effort | Task Alias / Executor | Pareto Cost & Quality Rationale |
| :--- | :---: | :--- | :--- | :--- |
| `N1: Root Canonicalizer & Safe Walker` | **Tier 0** | `N/A` | `src/fs-crawler.ts` (`walkSafeDirectory`) | Pure filesystem + `realpathSync` containment; deterministic security boundary. |
| `N2: File Bucket Router` | **Tier 0** | `N/A` | `src/fs-crawler.ts` (`routeFileBuckets`) | Extension + path-segment rules across $\le 5$ buckets; zero ambiguity. |
| `N3a: Visual Asset Classifier` | **Tier 0** | `N/A` | `src/fs-crawler.ts` (`classifyLocalImageRole`) | Folder/filename taxonomy mapped to `SiteImageRole` with 50-asset balanced cap. |
| `N3b: Font Inventory & Family Resolver` | **Tier 0** | `N/A` | `src/fs-crawler.ts` (`extractFontAsset`) | Parses `.woff2`/`.woff`/`.ttf`/`.otf` filenames into clean family/weight/style tokens. |
| `N3c: CSS & JSON Token Extractor` | **Tier 0** | `N/A` | `src/fs-crawler.ts` (`extractCssSignals` / `extractJsonTokens`) | Regex + JSON parser for CSS vars, `@font-face`, gradients, W3C/Style Dictionary tokens. |
| `N3d: Brand Guide & Copy/ICP Miner` | **Tier 0** | `N/A` | `src/kit-guide.ts` (`readGuide`) + `src/fs-crawler.ts` | Parses `.pdf`/`.md`/`.txt` via `unpdf`/UTF-8; noun-only ICP filter and quote extraction. |
| `N3e: Agency Template Scanner` | **Tier 0** | `N/A` | `src/fs-crawler.ts` (`scanTemplateCandidates`) | Flags `templates/*` and `.fig`/`.html`/`.pdf`/`.svg` layout candidates. |
| `N4: Merge Validation & Contrast Gate` | **Tier 0** | `N/A` | `src/fs-crawler.ts` (`assembleFsCrawlResult`) | Enforces WCAG contrast guard, 50-asset cap, schema completeness, and zero silent drops. |
| `N5: Binary Verifier Critic` | **Tier 0 / Tier 1** | `Light` | `delegate.sh --task brand-verify` | Deterministic 11-check binary rubric (`PASS`/`FAIL`); Tier 1 only for semantic ICP sanity check. |
| `N6: Targeted Recovery` | **Tier 2** | `Medium` | `delegate.sh --task brand-recover` | Triggered only on `FAIL` when `iterationCount < 3` (e.g., secondary token/ICP recovery). |
| `N7: Human Approval Gate` | **Human** | `N/A` | `/onboarding` → `/review` | Page-only approval boundary; no agent may auto-approve or export. |

---

## Step 4: Shared State Payload Schema

```ts
import type { FsCrawlOptions, FsCrawlResult } from '../src/fs-crawler';

export type FileBucketKind = 'visual' | 'font' | 'tokens' | 'guide' | 'template';

export interface DiscoveredFile {
  absolutePath: string;
  relativePath: string;
  ext: string;
  sizeBytes: number;
  depth: number;
}

export interface BranchResult<T> {
  status: 'pending' | 'ok' | 'degraded' | 'failed';
  data: T;
  warnings: string[];
  error?: string;
}

export interface BinaryCheckOutcome {
  checkId: string;
  passed: boolean;
  detail: string;
}

export interface GraphState {
  // Task identifiers & user parameters
  taskId: string;
  rootDir: string;
  canonicalRoot: string;
  options: Required<Omit<FsCrawlOptions, 'brandName'>> & { brandName?: string };

  // Node 1 & 2 outputs
  manifest: DiscoveredFile[];
  buckets: Record<FileBucketKind, DiscoveredFile[]>;
  skipped: {
    symlinkEscapes: number;
    brokenSymlinks: number;
    hiddenOrIgnored: number;
    oversizedFiles: number;
    maxDepthSkipped: number;
    maxFilesTruncated: boolean;
  };

  // Node 3a..3e parallel branch result maps
  branchResults: {
    visual: BranchResult<FsCrawlResult['localAssets']>;
    font: BranchResult<FsCrawlResult['fontFiles']>;
    tokens: BranchResult<FsCrawlResult['tokenFiles']>;
    guide: BranchResult<FsCrawlResult['guideFiles']>;
    template: BranchResult<FsCrawlResult['templateCandidates']>;
  };

  // Node 4 merged deliverable
  result: FsCrawlResult | null;

  // Node 5/6 loop counters & binary verification
  maxIterations: 3;
  iterationCount: number;
  verifierChecks: BinaryCheckOutcome[];
  allChecksPassed: boolean;

  // Failure & escalation flags
  failureReasons: string[];
  requiresHumanRemediation: boolean;
  humanApproved: boolean;
}
```

---

## Step 5: Visual Diagram Generation

```mermaid
graph TD
    Start(["User selects local brand folder"]) --> N1["N1: Root Canonicalizer & Safe Walker (Tier 0)"]
    N1 -->|"Canonical manifest"| N2{"N2: File Bucket Router (Tier 0)"}

    %% Diamond: Wait-tested parallel fan-out (<= 5 branches)
    N2 -->|"visual"| N3a["N3a: Visual Asset Classifier (Tier 0)"]
    N2 -->|"font"| N3b["N3b: Font Inventory & Family Resolver (Tier 0)"]
    N2 -->|"tokens"| N3c["N3c: CSS & JSON Token Extractor (Tier 0)"]
    N2 -->|"guide"| N3d["N3d: Brand Guide & Copy/ICP Miner (Tier 0)"]
    N2 -->|"template"| N3e["N3e: Agency Template Scanner (Tier 0)"]

    %% Merge Validation Gate
    N3a --> N4["N4: Merge Validation & Contrast Gate (Tier 0)"]
    N3b --> N4
    N3c --> N4
    N3d --> N4
    N3e --> N4

    %% Bounded Verification Loop
    N4 --> N5{"N5: Binary Verifier Critic (Tier 0/1)"}
    N5 -->|"All PASS"| N7["N7: Human Approval Gate — /onboarding to /review (Human)"]
    N5 -->|"FAIL & iter < maxIterations (3)"| N6["N6: Targeted Recovery (Tier 2)"]
    N6 -->|"Increment iterationCount"| N4
    N5 -->|"FAIL & iter == 3 (Circuit Breaker)"| Escalate["Surface MISSING / CONTRAST FAIL inline controls"]
    Escalate --> N7

    N7 --> Done(["Approved Brand Kit saved to ./brand-kit/<name>/"])
```

---

## Step 6: Defensive Guardrail Audit

| Primitive | Failure Mode | Mandatory Guardrail | Concrete Enforcement in `fs-crawler` |
| :--- | :--- | :--- | :--- |
| **Chain** (`N1 → N2 → N4`) | Path traversal, symlink escape, corrupt PDF/JSON crashing the pipeline | Containment boundary + per-file isolation & graceful degradation | `realpathSync` validates every directory and file remains inside `canonicalRoot`; symlink cycles tracked via `visitedDirs` set; `readGuide` and `JSON.parse` wrapped in `try/catch` with `warnings` recorded instead of aborting the crawl. |
| **Diamond** (`N3a..N3e → N4`) | False independence, memory blowup on huge folders, or silent drops | Scoped inputs + strict resource caps + Tier 0 Merge Validation Gate | Disjoint file buckets; hard caps (`maxDepth = 5`, `maxFiles = 500`, `maxFileBytes = 15 MB`, `maxAssets = 50`); `N4` asserts balanced role quotas, WCAG contrast guard, and non-empty fallback tokens before returning `FsCrawlResult`. |
| **Branch** (`N2` Router) | Overengineering & classification drift | **The Rule of 5**: Cap router at $\le 5$ branches | Exactly 5 canonical buckets (`visual`, `font`, `tokens`, `guide`, `template`). Visual role sub-classification uses deterministic ordered regexes matching `SiteImageRole` with `lifestyle` as the safe fallback. |
| **Loop** (`N5 ↔ N6`) | Runaway token burn, infinite retries, subjective score hedging | **Circuit Breaker & Binary Gate** (`maxIterations = 3`) | `maxIterations: 3` hard cap; strict `PASS`/`FAIL` binary verifier checklist from `agents/brand-review-contract.md`; on iteration 3 failure, escalates directly to inline remediation in `/onboarding` with page-only human approval. |
