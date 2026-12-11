# Skin compiler

Designed 2026-12-10 with gpt-6.2-astra (`delegate --task astra`). Not built.

## 1. Goal

Compile a company's existing design assets into private, slotted HTML templates that preserve its typography, color, logo, and photo treatment while letting the live Magnetize renderer reflow a new story.

## 2. What it writes, and what it must not write

Each compile produces a versioned candidate in `brand-kit/<kit>/templates/inbox/`.

| Artifact | Contents |
|---|---|
| Candidate HTML | One `.html` file staged through the existing `kit add --as template` path, with private skin CSS in `<style>` and the exact `{{KEY}}` placeholders the target family renderer already fills. |
| Candidate `slots.json` | The proposed family schema, preserving existing layouts, channels, sizes, constraints, and unrelated slots. Review shows the diff against the current schema. |
| Review evidence | Source revision, frame or page, target family and live filename, per-file lock decision, slot map, original proof values, longer headline, referenced kit assets, and unresolved decisions. |

The compiler writes only to the inbox. It cannot replace a live template, alter shared kit assets or tokens, write campaign `plan.md` or `copy.md`, or create an approval or export. Copy agents keep the two-file boundary. `src/blueprint.ts` has no role. The sample kit supplies the slot contract. The company asset supplies the skin.

## 3. Pipeline

| Stage | Module | One job |
|---|---|---|
| Ingest | `src/compile-fig.ts` | OpenFig `inspect` and `list-text` on a local `.fig`. Keep frame and layer identities, text, and the design properties those commands actually expose. Not its HTML converter. |
| Ingest | `src/compile-figma-link.ts` | Figma REST spec plus figmash. Keep text, hierarchy, auto-layout, paints, and media references. |
| Ingest | `src/compile-pdf.ts` | `unpdf` for page-local text. Docling only if a Python sidecar is allowed. A print page always enters reconstruction review. |
| Ingest | `src/compile-raster.ts` | `tesseract.js` for words and boxes. rembg for subject isolation. vtracer and SVGO for a flat logo. Keep photos raster. Keep the Apache-2.0 notice. |
| Slot map | `src/compile-slot-map.ts` | Match source evidence to the selected family, layout, channel, and renderer bindings. Record every guess, conflict, and proposal. |
| Generalize | `src/compile-layout.ts` | Derive text flow, spacing, logo placement, and media-frame constraints. Fixed legal geometry only for a human-locked source. Yoga checks the flex constraints at compile time. |
| Emit | `src/compile-emit.ts` | In-repo HTML/CSS. CSSTree maps evidenced hex to defined `var(--c-*)`. parse5 checks the document and placeholder contexts. `fill()` stays the only slot expander. |
| Inbox | `src/compile-inbox.ts` | Stage HTML through `src/kit-add.ts`. Associate schema and evidence by candidate digest. An incomplete write leaves no reviewable candidate. |
| Human gate | `src/compile-review.ts` | Record slot decisions and the checklist signature against the candidate digest. The signed candidate becomes eligible only after both proofs pass. |
| Two proofs | `src/compile-proof.ts` | Render two ordinary specs against an isolated copy of the kit with the candidate at its intended live path. Use `src/assemble.ts`. Serve each proof in an iframe on `127.0.0.1`. |

Proof 1 uses the original words and media. Proof 2 changes only the headline to a longer value within the slot limit that forces another line. The reviewer checks that the words stay visible, the logo stays clear, and the photo keeps its frame, crop, focal subject, and mask. A layout with no photo skips that item.

Activation rechecks the candidate digest and the kit revision used for proof. A changed input requires a fresh review. Kit sign-off is not campaign approval. Each campaign version still needs its content-hash click in `/review`.

## 4. Slot map

Start from `slotsFor(kit, family, layout, channel)` and the sample contract. For each source element, record layer ID or page bounds, original value, proposed role, schema slot, case-sensitive renderer key, and why it matched. Fixed brand art, decoration, and renderer-supplied values are not writer slots.

A text layer named `headline` can bind to `{{headline}}`. A large OCR box in the same place is a guess until a human confirms it. A hero photo binds to the image slot through a kit media key. The company logo binds to the renderer-supplied logo, not a new writer slot.

A match must satisfy `name`, `kind`, `maxLen`, `required`, `layouts`, and `help`, plus channel limits and media roles. A printed quote or number can mark a region. A `quote-id` or `number-id` still needs a valid material reference for proof.

An unmatched editable region is a proposal: suggested `SlotDef`, source crop, example value, and why existing slots do not fit. It stays out of the schema and the markup until the human accepts it. Acceptance is not enough. Activation also needs an explicit binding in the existing family renderer. An unsupported binding stays blocked.

## 5. Generalize vs trace

Generalize is the default. Keep the evidenced type hierarchy, palette, logo proportions and clear space, and photo treatment. Turn observed auto-layout into CSS flex. Keep the canvas at the family's declared size. Let the headline wrap.

`locked: true` is the only trace flag. A human sets it on one legal-layout source file, tied to that file's revision. Trace keeps measured geometry and legal placements. Copy slots stay editable. A replacement file starts in generalize mode. File type, a failed reconstruction, and compiler confidence cannot choose trace. If the longer headline clips inside a locked box, the proof fails.

## 6. What the human sees when it stops

| Condition | What they see |
|---|---|
| Flat PNG or print PDF | Always stop. Original, numbered regions, proposed reading order, extracted words, logo and photo crops. They confirm or correct before signing. |
| `.fig` or Figma link, guessed or missing required slot | The layer and the competing matches next to the schema requirement. They pick the layer, supply the missing evidence, or change the target layout. |
| Source cannot be inspected | File, frame or page, failed operation, and the missing evidence. A screenshot of the source is not a template. |
| Color, art, or font cannot be resolved | Swatch or crop beside kit choices. `KitFont` is `{ family, weight, file?, url? }`. No download. No vendored file. A face with no https URL says "Using the system-font fallback" in both proofs. |
| Schema or placeholder disagrees with the family | The slot, the exact placeholder spelling, and the filename the family reads. Unknown `fill()` keys, invalid HTML, and an accepted slot with no renderer binding block activation. |
| Reflow fails or the candidate changes | Both proofs, with the clip, overlap, or lost photo subject marked. The candidate stays in the inbox. An edit voids the earlier signature. |

## 7. Out of scope for the first build

The first end-to-end target is `banner/header`. Its live renderer already reads `templates/banner/template.html`.

The target check must recognize all six families. `carousel` builds slide bodies in its family module. Some banner layouts generate HTML inline. `text` emits Markdown. Those paths keep their current behavior. The compiler must refuse an unsupported target before it emits a candidate the live renderer would ignore.

Not in this build: an editor, a generic scene renderer, OpenFig HTML conversion, a second template language, automatic promotion, font acquisition, CLI approval or export. No Penpot, Satori, Mitosis, or AGPL. Email and MJML wait.

## 8. Build order

| Day | Deliverable | Tests before a kit goes live |
|---|---|---|
| 1 | `banner/header` contract and inbox candidate format. | Exact template selection and case-sensitive keys against the real family module. All six families get a supported or unsupported result. A failed write leaves the live kit intact. |
| 2 | Ingest adapters and evidence. | Fixtures for a local `.fig`, a recorded Figma REST response, a print PDF, and a flat PNG. Flat file always stops. PDF path works without Python. OCR notice is present. |
| 3 | Mapping, generalize, emit. | Guessed required layer, duplicate match, proposed slot, renderer-only logo, per-file lock. Valid HTML, defined token refs, font fallback, escaped copy, single-pass `fill()`. A copy value containing braces stays literal. An unknown key throws. |
| 4 | Slot checklist and both proofs. | Original words, then a longer headline that gains a line without clipping. Logo stays clear. Photo treatment holds. One locked layout fails the longer-headline proof on purpose. |
| 5 | Human activation. | Missing `slots.json`, unsigned decisions, failed proofs, and a stale digest each block activation. The activated family matches its proof HTML. Activation does not approve or export a campaign. |