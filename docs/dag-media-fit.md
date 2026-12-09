# `/map-graph` DAG — Media fit: decide the crop from the media, not from a hand-set pair

## Step 1: Goal & Output Contract

**Goal:** every rendered image is fitted by a rule that reads the image and its frame — `contain` when cropping would cut what the image says, `cover` when it would not — with the hand-set focal point demoted to an explicit override and the banner's hardcoded `left center` gone.

**Inputs**
- `brand-kit/<kit>/assets/defaults/*` (manifest already records `width`, `height`, `aspectRatio`)
- `brand-kit/<kit>/templates/<family>/*.html` (`.art`, `.photo` rules with `object-fit`/`object-position`)
- `src/families/{post-card,banner,carousel,og-card,one-pager}.ts` (inline image HTML)
- `slots.json` per family (image slots, `mediaRoles`)

**Outputs**
- `src/media-fit.ts` — one pure decision: `decideMediaFit(kit, {values, image, frame})` → `{fit, position}`
- `mediaFit` slot (`contain | cover`) on every family with an image slot, all 9 kits + sample
- `{{fit}}` in the templates that crop today; renderers supply it
- tests, 0 BLOCK / 0 WARN on all campaigns, e2e matrix PASS
- one merged commit per concern

---

## Step 2: Topology & Wait Test

| Node | Primitive | Tier | Work |
| --- | --- | --- | --- |
| **N1 Decision rule** | Chain | 0 | `decideMediaFit` + `defaultImageAspect` (manifest dims, cached) |
| **N2 Schema** | Chain | 0 | `mediaFit` slot backfilled into every family with an image slot |
| **N3 Renderers** | Diamond | 0 | post-card, banner, carousel, og-card each consume the decision independently |
| **N4 Templates** | Chain | 0 | replace hardcoded `object-fit` with `{{fit}}` where a crop exists |
| **N5 Verify** | Loop ≤2 | 0 | `bun test`, re-render 12 campaigns, e2e matrix |
| **N6 Review** | Branch | 3 | grok reads the diff for regressions the tests cannot see |
| **N7 Human gate** | Human | — | approve the visual change |

**Wait test:** N1 → N2/N3: **YES** (both need the rule). N3 arms: **NO** between families — parallel by file. N3/N4 → N5: **YES**. N5 → N6: **YES**.

---

## Step 3: Tiers

Everything is deterministic (file dimensions + layout size + slot value). No model in the transform; grok only reviews.

---

## Step 4: Shared state

```ts
type MediaFit = 'contain' | 'cover';
type FitDecision = { fit: MediaFit; position: string; reason: 'explicit' | 'role' | 'aspect' | 'default' };
```

---

## Step 5: Diagram

```mermaid
graph TD
  N1["decision rule"] --> N2["mediaFit slot in 9 kits"]
  N1 --> N3a["post-card"]
  N1 --> N3b["banner header"]
  N1 --> N3c["carousel"]
  N1 --> N3d["og-card"]
  N3a --> N4["templates: {{fit}}"]
  N3b --> N4
  N4 --> N5{"tests + campaigns + matrix"}
  N5 -->|red| N1
  N5 -->|green| N6["grok review"]
  N6 --> N7["human gate"]
```

---

## Step 6: Guardrails

| Primitive | Failure | Guard |
| --- | --- | --- |
| Chain | A wrong default silently re-crops every asset | The rule is pure and unit-tested per role/aspect case before any renderer uses it |
| Diamond | Families disagree on the default | All four read `decideMediaFit`; no family keeps its own `object-fit` literal |
| Loop | Chasing pixels forever | `maxIterations: 2`; the loop ends on the first green test run |
| Human | The look changes without sign-off | Every changed layout is listed with before/after intent for the human gate |