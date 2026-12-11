# `/map-graph` DAG — P0 Template Schema (`slots` / `layers` / `layouts`)

> Historical plan. Kit names here were scrubbed. Those kits are not in this repo. The tracked kit is `brand-kit/sample`.

## Step 1: Goal & Output Contract

- **Core Objective:** Implement the declarative `slots / layers / layouts` template schema ([template-schema.md](template-schema.md)) across `src/kit.ts`, `src/check.ts`, `src/plan.ts`, `og-card` (5 layouts × 4 surfaces), and `post-card` (`surface` + `avatar`), unlocking media-driven visual variations automatically per brand kit.
- **Typed Inputs:** `src/kit.ts`, `src/check.ts`, `src/plan.ts`, `src/families/{og-card,post-card}.ts`, `brand-kit/sample/templates/{og-card,post-card}/*`, `brand-kit/northstar/templates/*`.
- **Output Deliverables:** `docs/template-schema.md`, `docs/dag-p0-templates.md`, updated engine modules, upgraded `og-card` & `post-card` templates (synced to `sample` and `northstar`), and `test/template-schema.test.ts` passing `bun test` + `bunx tsc --noEmit`.

---

## Step 2: Topology Deconstruction & The Wait Test

| Node | Primitive | Responsibility | Tier |
| :--- | :--- | :--- | :--- |
| **N1: Schema Spec (`docs/template-schema.md`)** | Chain | Lock `MediaRole`, `SurfaceName`, `LayoutMeta`, `LayerConfig`, `enum` slot kind, and `mediaRoles` | Tier 2 |
| **N2a: Engine Schema (`src/kit.ts`, `src/check.ts`, `src/plan.ts`)** | Diamond (Branch A) | Add types, `inferMediaRole()`, `unlockedLayouts()`, `enum` & `mediaRoles` checks, role-grouped `layoutGuide()` | Tier 2 |
| **N2b: `og-card` Upgrade (5 layouts × 4 surfaces)** | Diamond (Branch B) | Update `og-card/slots.json`, `og-card/template.html`, `src/families/og-card.ts` | Tier 2 |
| **N2c: `post-card` Upgrade (`surface` + `avatar`)** | Diamond (Branch C) | Update `post-card/slots.json`, `src/families/post-card.ts` | Tier 2 |
| **N3: Kit Sync & Typecheck Gate** | Chain (Gate) | Sync upgraded templates to `brand-kit/northstar/` and run `bunx tsc --noEmit` | Tier 0 |
| **N4: Test & Render Verification Loop** | Loop (`maxIterations: 3`) | Run `test/template-schema.test.ts`, `test/kit.test.ts`, `test/check.test.ts`, `test/copy.test.ts`, and verify HTML output for Northstar's 5 OG layouts | Tier 0 + Tier 2 |

**Wait Test:** `N2a`, `N2b`, and `N2c` do not wait on each other once N1 locks the exact JSON/TS field names → Diamond converging at Tier 0 Gate N3.

---

## Step 3: Model Tier Routing & Effort Binding

| Node | Tier | Effort | Task Alias | Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **N1–N2c** | Tier 2 | Medium | `implement` / driver | Schema spec, TypeScript engine updates, and HTML/CSS template upgrades. |
| **N3–N4** | Tier 0 | N/A | `bunx tsc --noEmit` + `bun test` | Deterministic type, schema, and render verification. |

---

## Step 4: Shared State Payload Schema

```ts
export interface P0TemplatesGraphState {
  taskId: string;
  specPath: 'docs/template-schema.md';
  branchResults: {
    engineSchemaReady: boolean;
    ogCardUpgraded: boolean;
    postCardUpgraded: boolean;
  };
  binaryChecklist: {
    mediaRoleInference: boolean;
    unlockedLayoutsFiltering: boolean;
    enumAndRoleValidation: boolean;
    ogCardFiveLayoutsFourSurfaces: boolean;
    postCardAvatarAndSurface: boolean;
    northstarSyncedAndRendered: boolean;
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
    N1["N1: Schema Spec (Tier 2)"] --> N2a["N2a: Engine Schema (Tier 2)"]
    N1 --> N2b["N2b: og-card 5x4 (Tier 2)"]
    N1 --> N2c["N2c: post-card Avatar+Surface (Tier 2)"]

    N2a --> N3{"N3: Kit Sync & tsc Gate (Tier 0)"}
    N2b --> N3
    N2c --> N3

    N3 --> N4["N4: bun test & Render Loop (Tier 0)"]
    N4 --> Check{"All Binary Checks Pass?"}
    Check -- "FAIL & iter < 3" --> N4
    Check -- "PASS" --> Done["Ready for Human Review"]
```

---

## Step 6: Defensive Guardrail Audit

| Primitive | Failure Mode | Mandatory Guardrail |
| :--- | :--- | :--- |
| **Chain** | Breaking existing brand kits that lack `layoutMeta` or `layers` | All new `slots.json` fields (`layers`, `layoutMeta`, `mediaRoles`, `values`) are optional with safe defaults; legacy kits remain 100% valid. |
| **Diamond** | Drift between `slots.json` names and `src/families/*.ts` | Tier 0 Gate verifies `bunx tsc --noEmit` + `test/kit.test.ts` + `test/template-schema.test.ts`. |
| **Branch** | Invalid `surface` value or wrong image role in `copy.md` | Deterministic `BLOCK` in `src/check.ts` with allowed enum values / role-matched keys listed. |
| **Loop** | Infinite test retries | `maxIterations: 3` circuit breaker with exact failure reporting. |
