# ADR-20261202: Variants of one asset are linked and change as a set

- **Status:** Accepted for the review pipeline, 2026-12-03. The editor's linked sets stay a separate model.
- **Date:** 2026-12-02
- **Affected paths:** `docs/dialed-asset-model-draft.md`, `vendor/stencil-studio/src/dialed-asset-set.js`, branch `cc/codex-multi-asset-wip`

## Context
One idea ships in several sizes and channels. Stencil's size copies are independently editable, so an edit to one does not reach the others (`docs/research/stencil-feasibility.md`).

## Decision
Variants start linked to the asset's shared values. A shared edit creates new versions for the affected variants only, and each needs a fresh approval. A marketer can deliberately override one variant, and the UI shows what is linked and which variants an edit will touch. The set is created and changed as one unit, not variant by variant.

## Rejected
- A rigid single schema for every brand, and a fully custom model per brand: the draft picks a shared core with versioned, kit-defined extensions.

## Built
A variant is a job. A plan line can end in `set:<name>`; `copy.md` holds the shared values in a `## set <name>` block. A variant inherits any slot it leaves empty and overrides one it writes. A kit can mark a slot `locked`, and an override of it is a BLOCK on that variant. Versions, approvals and rechecks are the existing per-job hash machinery, so a shared edit re-versions only the variants it changes. `dialed run` lists which variants got a new version, and the review page groups a set, marks each slot linked or overridden, and badges each variant. Design: `docs/linked-variants-design.md`.

## Limit
- The editor's own linked sets (`dialed-asset-set.js`) are not connected to the review pipeline, and editor edits are not written back to `copy.md`.
- Seeding a set from a create request was dropped: a create request feeds only the editor and never creates a story.
- The page's "Unchanged" detail reflects the last run only; reverting an override from the page is not supported (edit `copy.md`).
