# Linked variants: design draft

Status: implemented 2026-12-03 (steps 1-4 and 6; step 5 dropped, see the ADR) · implements [ADR-20261202 linked variants](adr/ADR-20261202-linked-variants-are-one-set.md)

## Goal

One idea ships in several sizes and channels. Editing a shared value reaches every variant that follows it, each affected variant gets a new version and needs a fresh human approval, and a marketer can deliberately override one variant.

## Finding that shapes the design

The story pipeline already does most of what the ADR asks for, as long as **a variant is a job**:

| ADR need | Already in the story pipeline |
|---|---|
| Per-variant versions | `assemble()` hashes spec plus rendered HTML into a version per `jobId` (`src/assemble.ts`). |
| Edit makes new versions only where affected | Same hash means `skipped: 'unchanged'`; a different hash writes a new version. |
| Per-variant approval of the exact version | `asset.approved` events carry `{ jobId, hash }`; `storyAssets()` shows approved only if the current hash matches (`src/state.ts`). |
| Old approval is not carried to new version | A new hash has no matching approval event, so it is unapproved. |
| Targeted recheck | `checkSpec()` runs per spec on every `assemble()`. |
| Gates on the review page | Accept plan, approve and export are clicks in `serve.ts`; no CLI verb does them. |

Linked variants live exclusively in the `/review` pipeline (no separate visual editor model in MVP).

## Model

```text
story
  plan.md   asset items (today)  +  optional  set: <name>  on an item
  copy.md   one block per job (today)  +  shared block per set
  job = one variant (family, channel, layout, slots)     <- unit of version/approval
  set = named group of jobs that share slot values        <- new, small
```

- **Set** is a `set:` field in `plan.md`. Items with the same set name are linked variants of one asset.
- **Shared values** are written once per set in `copy.md` under a `## set <name>` block, using the same slot syntax and `[[src:ID]]` tags as a job block. Fact-kit rules apply unchanged.
- **Variant** keeps its own job block. A slot the variant block does not write **inherits** the set's value. A slot it writes is an **override**.
- Resolution happens in one place, before `checkSpec()` and `resolveSlots()`: `inherit(spec, setBlock)`. Everything after it sees an ordinary spec, so hashing, checks, approval and export are unchanged.
- Geometry still adapts per family and layout. Only slot inputs are linked.

## Behaviour

1. **Shared edit.** Someone edits the set block in `copy.md`; `magnetize run <story>` calls `assemble()` for every job. Variants whose resolved spec or HTML changed get new hashes. A variant that overrides the edited slot does not change, is skipped as unchanged, and keeps its approval.
2. **Approval.** Unchanged, still-approved variants stay approved. Changed variants show "needs approval". No new approval concept is needed.
3. **Recheck.** Only changed jobs produce new findings; unchanged jobs are skipped, so the recheck is targeted by construction.
4. **Override.** Writing a slot in a variant block overrides the set value for that variant only. The review page marks it as overridden.
5. **Kit restrictions.** A family can mark slots `locked` in the kit's slot list; an override on a locked slot is a BLOCK finding naming the rule. Restrictions are visible in the kit, not hidden in code.
6. **Create path.** `createRequest` already accepts a set (`validateCreateSet`). A created set seeds one `set:` group in `plan.md` instead of a separate store.

## Review page changes (the human-gate surface)

- Group jobs by set. Show per slot: linked or overridden.
- Before a shared edit lands, `magnetize run` prints which jobs will change ("this edit touches: LinkedIn square, portrait"), using a dry run of `assemble()` against the new copy.
- A badge per variant: "approved", "needs approval (changed)", or "unchanged".
- Approval and export stay page clicks. This design adds no CLI approve or export verb.

## Editor path

The editor keeps its own linked-set model for hand editing. The seam is one-directional and small:

- Review page "Open in editor" for a set sends the resolved variants through the existing create request, which already accepts sets.
- Editor exports remain unchecked in dev (see the editor-exports-unchecked-in-dev ADR). They are not versions and not approvals.
- Writing editor edits back into `copy.md` is out of scope. The editor opens a draft; it does not write back.

## Build order (each step shippable, tests first)

1. `plan.md` / `copy.md` parse: `set:` and `## set` blocks, `inherit()`; unit tests for inherit, override, unchanged-skip. (~0.5 day)
2. `locked` slots in the kit and the BLOCK finding. (~0.25 day)
3. Dry run of a shared edit and the "this edit touches" list in `magnetize run` output. (~0.25 day)
4. Review page: group by set, linked/overridden marks, approval badges. (~0.5 day)
5. Seed `plan.md` sets from `createRequest` sets. (~0.25 day)
6. Mark the ADR Accepted; update the README line that says linked variants are not applied.

Total about 1.75 days, down from the earlier 1 to 2 day estimate for the parked WIP approach, because versions, approvals and recheck already exist.

## Open questions

1. Can an override be reverted to "follow the set" from the page, or only by editing `copy.md`? Proposed: `copy.md` only in v1; the page stays read-only for content.
2. Are sets per story only, or can one set span stories? Proposed: per story in v1, since the fact kit is per story.
3. When a shared edit changes one approved variant, should export of the unchanged approved variants wait until the set is reviewed whole? Proposed: no; approval is per variant, per the ADR.

## Risks

- `copy.md` gains a second block type; the agent prompts and the parser both need to learn it. Mitigation: parse tests first, and `check` rejects an unknown set name.
- Inheritance can hide why a variant changed. Mitigation: `magnetize run` lists changed jobs with the slot that caused the change.
- The hash covers rendered HTML, so a kit template change also re-versions every variant. This is existing behaviour and intended.
