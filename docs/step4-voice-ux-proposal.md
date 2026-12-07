# Step 4 Redesign Proposal: Brand Voice & Guardrails Studio

**Target file:** `web/onboarding.html` (`#step-4`)  
**Supporting modules:** `src/voice-miner.ts`, `src/serve.ts`  
**Stack:** Basecoat CSS + Tailwind CDN + Vanilla ESM (zero React/Vite)  
**Constraint:** Zero-scroll wizard step inside `max-w-5xl` (~580–620px card height on 1440×900 desktop)

---

## 1. Why Redesign Step 4?

Today `#step-4` presents a file dropzone above two tall, static textareas (`Drafted Brand Voice` and `Off-Limits Words`). For a marketer onboarding a brand:
- **High friction, low signal:** Editing raw markdown bullets feels like config-file maintenance, not shaping a brand voice.
- **No feedback loop:** Toggling a rule like "no contractions" or banning `"seamless"` has no visible effect until a campaign is generated later.
- **Hidden intelligence:** `src/voice-miner.ts` already computes `avgWordsPerSentence`, `usesContractions`, and `usesFirstPerson` from crawled site copy, yet those mined signals are flattened into static prose and never surfaced as interactive controls.
- **Missing URL import:** Marketers often have a gold-standard founder post, Substack essay, or About page URL—not a `.md` file on disk.

### Design Principles Applied
- **Diagnose-first copywriting (`chms-copywriting`):** Treat crawled copy as a real existing voice (Situation B). Pre-select the mined baseline dimensions instead of forcing a blank slate, and bake anti-AI-tell guardrails into the default off-limits chips.
- **Three-layer form guidance (`dmb-form-design`):** Every input has a visible `<label>`, concise helper text, a realistic format placeholder, and real-time/blur validation with `aria-describedby`.
- **Stable, physical micro-interactions (`dmb-micro-interactions`):** Zero button scaling or layout shift. Use a spring-eased toggle thumb, subtle remote-change highlight fades on the Live Sample Card, and `prefers-reduced-motion` support.
- **WCAG 2.2 Level AA (`dmb-wcag-accessibility`):** ≥ 4.5:1 text contrast, `<fieldset>`/`<legend>` grouping, full keyboard navigation, `aria-live="polite"` announcements, and never relying on colour alone.

---

## 2. Zero-Scroll Layout Architecture (`max-w-5xl`)

The entire step fits in **one viewport** (~590px tall) using a compact top Import Bar, a balanced 2-column studio workspace, a collapsed-by-default Raw Playbook disclosure, and the standard Back/Next footer.

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ 4. Brand Voice & Guardrails           [Mined: 6 samples · ~13 words/sentence]│
│ Tune your voice dimensions and guardrails—your live sample updates instantly.│
├──────────────────────────────────────────────────────────────────────────────┤
│ IMPORT BAR (Optional · 1 compact row, ~54px)                                 │
│ [ 📎 Drop/Upload .md .txt .pdf ]   OR   [ https://brand.com/blog/post ] [Mine]│
│ Status: "Imported founder-letter.md · updated baseline dimensions"           │
├──────────────────────────────────────┬───────────────────────────────────────┤
│ LEFT COLUMN (55% · Controls)         │ RIGHT COLUMN (45% · Live Proof)       │
│                                      │                                       │
│ 1. VOICE DIMENSIONS                  │ 2. LIVE BEFORE / AFTER SAMPLE         │
│ ┌──────────────────────────────────┐ │ ┌───────────────────────────────────┐ │
│ │ Cadence                          │ │ │ BEFORE (from your site) [↻ Next]  │ │
│ │ [ Punchy ] [● Direct ] [Editorial]│ │ │ "We deliver a seamless,           │ │
│ │                                  │ │ │  game-changer experience that     │ │
│ │ Formality                        │ │ │  does not slow your team down."   │ │
│ │ [ Casual ] [● Clear Pro] [Formal]│ │ ├───────────────────────────────────┤ │
│ │                                  │ │ │ AFTER (with your voice rules)     │ │
│ │ Perspective      Contractions    │ │ │ "We deliver a clear experience    │ │
│ │ [● We / You ]    [● On (we're)]  │ │ │  that doesn't slow your team      │ │
│ │ [ Third-Person]                  │ │ │  down."                           │ │
│ └──────────────────────────────────┘ │ │ [2 clichés stripped] [We/You]     │ │
│                                      │ └───────────────────────────────────┘ │
│                                      │                                       │
│ 3. OFF-LIMITS WORDS & AI TELLS       │ (Compact status + quick rule note)    │
│ [× game-changer] [× revolutionize]   │ Guardrails enforced by writer agents  │
│ [× synergy] [× delve] [× seamless]   │ in playbooks/voice.md & banned.json.  │
│ [+ unlock] [+ streamline] [+ robust] │                                       │
│ [ Add word or phrase…      ] [+ Add] │                                       │
├──────────────────────────────────────┴───────────────────────────────────────┤
│ ▸ View / Edit Raw Playbook (playbooks/voice.md)         [Auto-synced ✓]      │
├──────────────────────────────────────────────────────────────────────────────┤
│ [ ← Back ]                                    [ Next: Audience & Positioning →]│
└──────────────────────────────────────────────────────────────────────────────┘
```

**Vertical Budget (Desktop 1440×900):**
- Header: ~52px
- Import Bar: ~58px
- 2-Column Studio Grid: ~340px (Left: Dimensions ~190px + Chips ~135px; Right: Before/After Card ~270px + Enforcement note ~55px)
- Collapsible Raw Playbook summary row: ~38px (expands on demand only)
- Footer nav: ~48px
- **Total collapsed height:** ~575px (zero page scroll).

---

## 3. Component-by-Component Specification

### 3.1 Compact Dual-Mode Import Bar
Replaces the full-width dropzone with a single-row Basecoat bar supporting both file upload and URL mining:
- **Left half (File Dropzone):** Compact drag-and-drop strip + styled file trigger accepting `.md, .txt, .pdf`. Reuses `POST /api/onboarding/parse-guide` + `POST /api/onboarding/draft-voice`.
- **Right half (Voice Example URL):** `type="url"` input with visible `<label>` (sr-only or compact inline label), realistic placeholder (`https://yourbrand.com/blog/founder-letter`), and a `"Mine URL"` button.
  - **Validation (`dmb-form-design`):** Button stays `disabled` until `/^https?:\/\/[^.\s]+\.[^.\s]+/i` matches. Shows inline error via `aria-describedby` + `role="alert"` on blur/invalid input.
  - **Loading state:** Disables button, swaps label to `Mining…` to prevent double-submit.
  - **Feedback:** Single `aria-live="polite"` status line below the bar confirms what changed (e.g., `Mined 14 sentences from /blog/launch — updated Cadence to Direct`).

### 3.2 Interactive Voice Dimension Controls
Four compact, tactile controls inside semantic `<fieldset>` groups that map directly to `playbooks/voice.md`:

| Dimension | Control Type | Options | Playbook Rule Emitted |
|---|---|---|---|
| **Cadence** | 3-stop segmented pill group (`role="radiogroup"`) | `Punchy (<12w)` · `Direct (12–18w)` · `Editorial (18w+)` | `- Short, punchy sentences (under 12 words on average).` / `Clear, direct…` / `Measured, editorial…` |
| **Formality** | 3-stop segmented pill group (`role="radiogroup"`) | `Conversational` · `Clear Pro` · `Formal` | `- Register: Conversational and warm.` / `Professional, plainspoken, and direct.` / `Formal, measured, and executive.` |
| **Perspective** | 2-stop segmented pill group (`role="radiogroup"`) | `We / You` · `Third-Person` | `- Perspective: Speak directly in first-person plural ("we", "our") to the reader ("you").` / `Keep perspective objective and third-person.` |
| **Contractions** | Physical spring toggle (`role="switch"`, `aria-checked`) | `On (we're, don't)` · `Off (we are, do not)` | `- Contractions: Use natural contractions (we're, don't, it's).` / `Prefer full forms over contractions.` |

- **Mined Baseline Hydration:** When `hydrateScanData()` or URL/file mining runs, `voice.stats` automatically sets the initial selections (`avgWordsPerSentence` → Cadence, `usesContractions` → Contractions, `usesFirstPerson` → Perspective) and updates the header badge (`Mined: 6 samples · ~13w/sentence`).
- **One-Click "Reset to Mined":** Appears subtly next to the dimension legend only after the user diverges from the mined baseline.

### 3.3 Live Before / After Sample Card
Gives marketers immediate, zero-latency proof of how their choices affect real brand copy—implemented as a **pure deterministic client-side transform** (zero LLM latency, zero API cost):
- **Source Sentence Picker:** Picks the cleanest declarative sentence (45–170 chars) from `crawledCopySamples` (or `company-oneliner`, or a realistic brand-named fallback if the user clicked "Enter brand manually"). If multiple sentences exist, a compact `↻ Next sample` button cycles through them.
- **Deterministic Live Transform Pipeline:**
  1. **Off-Limits Stripping:** Scans the source sentence against all active off-limits words/phrases. If none appear in the crawled sentence, injects a subtle optional demo toggle (`"Test with cliché"`) OR highlights clean pass (`✓ 0 banned terms found`). When a banned term is present (e.g., `seamless`, `game-changer`, `delve`, `synergy`, `revolutionize`), strikes it in the **Before** pane (`<del>`) and replaces/tightens it in the **After** pane with a plainspoken substitute (e.g., `seamless` → `smooth`, `delve` → `look`, `utilize` → `use`, or removes filler).
  2. **Contractions Transform:** Bidirectional deterministic map (`do not ↔ don't`, `we are ↔ we're`, `you are ↔ you're`, `it is ↔ it's`, `cannot ↔ can't`, `will not ↔ won't`, `we have ↔ we've`, `that is ↔ that's`).
  3. **Perspective Transform:** Switches first-person plural (`We help you…`, `Our platform…`) ↔ third-person (`{BrandName} helps teams…`, `{BrandName}'s platform…`).
  4. **Cadence & Formality Transform:**
     - `Punchy`: Splits compound clauses at `, and` / `;` / `—` into crisp short sentences and trims hedging adverbs (`really`, `very`, `actually`, `simply`).
     - `Direct`: Balanced declarative sentence; strips fluff qualifiers.
     - `Editorial`: Joins short fragments with measured transitions and formal connectors when `Formal` is active.
- **Visual Diff & Remote-Change Cue (`dmb-micro-interactions`):**
  - Every time a control on the left changes, the **After** box triggers a single non-looping `450ms` highlight fade (`.voice-flash`) so the user's eye immediately catches the live rewrite.
  - Diff badges below the After text summarize active transforms in plain words (e.g., `Contractions: On`, `We/You`, `2 clichés blocked`), announced via `aria-live="polite"`.

### 3.4 Clickable Off-Limits Word Chips
Replaces the raw newline textarea with interactive, scannable chips:
- **Active Guardrail Chips (Pre-loaded):** `game-changer`, `revolutionize`, `synergy`, `delve`, `seamless` (matching `DEFAULT_BANNED` in `src/voice-miner.ts`). Rendered as high-contrast dark chips (`aria-pressed="true"`) with a clear `×` remove action or click-to-toggle.
- **Suggested AI-Tell Chips (Inactive by default, 1-click to block):** `unlock`, `streamline`, `best-in-class`, `robust`, `leverage`, `in today's fast-paced world` (sourced from `chms-copywriting`'s No AI Tells list). Rendered as outlined `+ word` chips (`aria-pressed="false"`); clicking promotes them into the active blocked set immediately.
- **Custom Chip Input:** Compact inline input (`placeholder="e.g. cutting-edge, disrupt"`) + `+ Block` button. Supports `Enter` key, comma-separated entry, case-insensitive deduplication, and inline validation message if duplicate.
- **Backwards-Compatible Serialization:** Syncs seamlessly to the `bannedPatterns` array sent to `POST /api/onboarding/save-kit` (preserving regex patterns for built-in defaults and escaping custom phrases).

### 3.5 Collapsible "View / Edit Raw Playbook" Drawer
For power users who want full markdown control without cluttering the default zero-scroll view:
- Native `<details id="raw-playbook-details">` styled with Basecoat border/surface tokens.
- Summary bar displays: `View / Edit Raw Playbook (playbooks/voice.md)` + live sync status badge (`Auto-synced` vs `Custom edited`).
- **Two-Way Sync Guardrail:**
  - While untouched (`rawPlaybookDirty === false`), every dimension toggle regenerates `#voice-md` live and preserves any `## Brand Guide Notes` section appended from uploaded docs.
  - If the user manually edits `#voice-md`, `rawPlaybookDirty` flips to `true` and the badge reads `Custom edited` with a one-click `Re-sync from controls` button—never silently clobbering their manual prose.

---

## 4. Drop-In Basecoat + Vanilla HTML/CSS Specification

### 4.1 Minimal CSS Additions (to `<style>` in `web/onboarding.html`)
```css
/* Step 4: Voice Studio Controls (WCAG AA + Layout Stability) */
.seg-group {
  display: inline-flex; width: 100%; padding: 2px; border-radius: 0.5rem;
  border: 1px solid var(--aa-border); background: var(--aa-subtle); gap: 2px;
}
.seg-btn {
  flex: 1; min-height: 2rem; padding: 0.25rem 0.5rem; border-radius: 0.375rem;
  font-size: 0.75rem; font-weight: 500; border: 0; background: transparent;
  color: var(--aa-muted); cursor: pointer;
  transition: background-color 150ms ease-out, color 150ms ease-out, box-shadow 150ms ease-out;
}
.seg-btn:hover:not([aria-checked="true"]) { color: var(--aa-ink); background: rgba(24, 24, 27, 0.05); }
.seg-btn[aria-checked="true"] {
  background: var(--aa-surface); color: var(--aa-ink); font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

/* Physical Spring Switch (thumb moves; outer track stays layout-stable) */
.voice-switch {
  position: relative; display: inline-flex; align-items: center;
  width: 2.5rem; height: 1.4rem; border-radius: 999px; border: 1px solid var(--aa-border);
  background: #e4e4e7; cursor: pointer; padding: 2px;
  transition: background-color 180ms ease-out, border-color 180ms ease-out;
}
.voice-switch[aria-checked="true"] { background: var(--aa-ink); border-color: var(--aa-ink); }
.voice-switch-thumb {
  width: 1rem; height: 1rem; border-radius: 999px; background: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18);
  transition: transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.voice-switch[aria-checked="true"] .voice-switch-thumb { transform: translateX(1.08rem); }

/* Off-Limits Chips (active blocked vs suggested 1-click) */
.ban-chip {
  display: inline-flex; align-items: center; gap: 0.3rem; min-height: 1.75rem;
  padding: 0.18rem 0.58rem; border-radius: 999px; font-size: 0.72rem; font-weight: 500;
  border: 1px solid var(--aa-border); background: var(--aa-surface); color: var(--aa-muted);
  cursor: pointer; transition: background-color 140ms ease-out, border-color 140ms ease-out, color 140ms ease-out;
}
.ban-chip:hover { border-color: #71717a; color: var(--aa-ink); }
.ban-chip[aria-pressed="true"] {
  background: var(--aa-ink); color: #ffffff; border-color: var(--aa-ink);
}

/* Remote-change highlight fade on Live After Sample */
@keyframes voice-flash {
  0%   { background-color: rgba(24, 24, 27, 0.08); }
  100% { background-color: transparent; }
}
.voice-sample-updated { animation: voice-flash 450ms ease-out; }

@media (prefers-reduced-motion: reduce) {
  .seg-btn, .voice-switch, .voice-switch-thumb, .ban-chip { transition-duration: 0.01ms !important; }
  .voice-sample-updated { animation-duration: 0.01ms !important; }
}
```

### 4.2 Basecoat HTML Markup (`#step-4`)
```html
<section id="step-4" class="hidden card">
  <header>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2>4. Brand Voice &amp; Guardrails</h2>
      <span id="voice-stats-badge" class="badge-secondary text-xs">Mined baseline ready</span>
    </div>
    <p>Shape how your brand sounds and block off-limits clichés—watch a real sentence from your site update live.</p>
  </header>

  <section class="space-y-3">
    <!-- 1. Compact Dual-Mode Import Bar (Optional) -->
    <div id="voice-file-dropzone" class="rounded-lg border border-dashed p-2.5 bg-muted/20 space-y-1.5">
      <div class="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
        <div class="md:col-span-5 flex items-center gap-2">
          <label for="voice-doc-file" class="btn-aa text-xs shrink-0">Upload .md/.txt/.pdf</label>
          <input id="voice-doc-file" type="file" accept=".md,.txt,.pdf" class="sr-only" />
          <span class="text-[11px] text-muted-foreground truncate">Or drop a voice guide here</span>
        </div>
        <div class="md:col-span-1 text-center text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">OR</div>
        <div class="md:col-span-6 space-y-1">
          <div class="flex items-center gap-1.5">
            <label for="voice-example-url" class="sr-only">Voice Example URL</label>
            <input id="voice-example-url" type="url" class="input flex-1 h-8 text-xs"
              placeholder="https://yourbrand.com/blog/founder-letter"
              aria-describedby="voice-url-error voice-upload-status" />
            <button id="mine-voice-url-btn" type="button" class="btn-aa h-8 text-xs shrink-0" disabled>Mine URL</button>
          </div>
          <p id="voice-url-error" role="alert" class="hidden text-[11px] text-destructive"></p>
        </div>
      </div>
      <div id="voice-upload-status" role="status" aria-live="polite" class="text-[11px] text-muted-foreground">
        Optional: import a tone guide or blog post URL to sharpen your mined voice baseline.
      </div>
    </div>

    <!-- 2. Two-Column Zero-Scroll Studio Workspace -->
    <div class="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-start">
      <!-- LEFT COLUMN (7 cols): Voice Dimensions + Off-Limits Chips -->
      <div class="md:col-span-7 space-y-3">
        <!-- Voice Dimension Controls -->
        <div class="rounded-lg border p-3 bg-card space-y-2.5">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Voice Dimensions</span>
            <button id="voice-reset-btn" type="button" class="hidden text-[11px] underline text-muted-foreground hover:text-foreground">Reset to mined</button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <fieldset class="space-y-1">
              <legend class="text-xs font-medium">Sentence Cadence</legend>
              <div id="dim-cadence" class="seg-group" role="radiogroup" aria-label="Sentence cadence">
                <button type="button" role="radio" class="seg-btn" data-val="punchy" aria-checked="false">Punchy</button>
                <button type="button" role="radio" class="seg-btn" data-val="direct" aria-checked="true">Direct</button>
                <button type="button" role="radio" class="seg-btn" data-val="editorial" aria-checked="false">Editorial</button>
              </div>
            </fieldset>

            <fieldset class="space-y-1">
              <legend class="text-xs font-medium">Formality</legend>
              <div id="dim-formality" class="seg-group" role="radiogroup" aria-label="Formality">
                <button type="button" role="radio" class="seg-btn" data-val="casual" aria-checked="false">Casual</button>
                <button type="button" role="radio" class="seg-btn" data-val="pro" aria-checked="true">Clear Pro</button>
                <button type="button" role="radio" class="seg-btn" data-val="formal" aria-checked="false">Formal</button>
              </div>
            </fieldset>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center pt-0.5">
            <fieldset class="space-y-1">
              <legend class="text-xs font-medium">Perspective</legend>
              <div id="dim-perspective" class="seg-group" role="radiogroup" aria-label="Perspective">
                <button type="button" role="radio" class="seg-btn" data-val="first" aria-checked="true">We / You</button>
                <button type="button" role="radio" class="seg-btn" data-val="third" aria-checked="false">Third-Person</button>
              </div>
            </fieldset>

            <div class="flex items-center justify-between rounded-md border px-2.5 py-1.5 bg-muted/20">
              <div>
                <div id="contractions-label" class="text-xs font-medium">Contractions</div>
                <div id="contractions-hint" class="text-[11px] text-muted-foreground">Natural (we're, don't)</div>
              </div>
              <button id="dim-contractions" type="button" role="switch" aria-checked="true"
                aria-labelledby="contractions-label" class="voice-switch">
                <span class="voice-switch-thumb" aria-hidden="true"></span>
              </button>
            </div>
          </div>
        </div>

        <!-- Clickable Off-Limits Word Chips -->
        <div class="rounded-lg border p-3 bg-card space-y-2">
          <div class="flex items-center justify-between">
            <label for="add-banned-input" class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Off-Limits Words &amp; Clichés (<span id="banned-count">5</span> blocked)
            </label>
            <span class="text-[11px] text-muted-foreground">Click to toggle</span>
          </div>
          <div id="banned-chips-wrap" class="flex flex-wrap gap-1.5" role="group" aria-label="Off-limits words"></div>
          <div class="flex items-center gap-1.5 pt-0.5">
            <input id="add-banned-input" type="text" class="input flex-1 h-8 text-xs"
              placeholder="Add custom off-limits word (e.g. cutting-edge, disrupt)…"
              aria-describedby="banned-input-error" />
            <button id="add-banned-btn" type="button" class="btn-aa h-8 text-xs shrink-0">+ Block</button>
          </div>
          <p id="banned-input-error" role="alert" class="hidden text-[11px] text-destructive"></p>
        </div>
      </div>

      <!-- RIGHT COLUMN (5 cols): Live Before / After Sample Card -->
      <div class="md:col-span-5 space-y-2.5">
        <div class="rounded-lg border bg-card overflow-hidden">
          <div class="px-3 py-2 border-b bg-muted/30 flex items-center justify-between gap-2">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Live Voice Preview</span>
            <div class="flex items-center gap-1.5">
              <button id="toggle-cliche-demo-btn" type="button" class="btn-aa py-0.5 px-2 text-[10px]" aria-pressed="false">Inject Cliché</button>
              <button id="cycle-sample-btn" type="button" class="btn-aa py-0.5 px-2 text-[10px]">↻ Next Sample</button>
            </div>
          </div>

          <div class="p-3 space-y-2.5">
            <div class="space-y-1">
              <div class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Before · Site Copy</div>
              <p id="voice-before-text" class="text-xs leading-relaxed text-muted-foreground bg-muted/20 rounded-md p-2.5 border"></p>
            </div>

            <div class="space-y-1">
              <div class="text-[10px] font-semibold uppercase tracking-wider text-foreground">After · With Your Rules</div>
              <div id="voice-after-box" class="rounded-md p-2.5 border border-foreground/20 bg-background" aria-live="polite">
                <p id="voice-after-text" class="text-xs leading-relaxed font-medium text-foreground"></p>
              </div>
            </div>

            <div id="voice-diff-badges" class="flex flex-wrap gap-1 pt-0.5"></div>
          </div>
        </div>

        <p class="text-[11px] text-muted-foreground px-1">
          Saved to <code>playbooks/voice.md</code> and <code>rules/banned.json</code>. Writer agents follow these rules on every variant.
        </p>
      </div>
    </div>

    <!-- 3. Collapsible Power-User Raw Playbook Drawer -->
    <details id="raw-playbook-details" class="rounded-lg border bg-card">
      <summary class="cursor-pointer px-3 py-2 flex items-center justify-between text-xs font-medium list-none">
        <span>▸ View / Edit Raw Playbook (<code>playbooks/voice.md</code>)</span>
        <div class="flex items-center gap-2">
          <span id="playbook-sync-badge" class="badge-secondary text-[10px]">Auto-synced</span>
          <button id="playbook-resync-btn" type="button" class="hidden btn-aa py-0 px-2 text-[10px]">Re-sync</button>
        </div>
      </summary>
      <div class="px-3 pb-3 pt-1 border-t space-y-1.5">
        <label for="voice-md" class="sr-only">Raw Brand Voice Playbook Markdown</label>
        <textarea id="voice-md" class="textarea h-36 text-xs font-mono"></textarea>
      </div>
    </details>

    <div class="flex items-center justify-between pt-2 border-t">
      <button type="button" class="btn-aa" data-nav="3">← Back</button>
      <button type="button" class="btn" data-nav="5">Next: Audience &amp; Positioning →</button>
    </div>
  </section>
</section>
```

---

## 5. Client-Side State Model & Two-Way Sync (Vanilla ESM)

```js
const voiceState = {
  cadence: 'direct',       // 'punchy' | 'direct' | 'editorial'
  formality: 'pro',        // 'casual' | 'pro' | 'formal'
  perspective: 'first',    // 'first' | 'third'
  contractions: true,      // boolean
  baseline: null,          // snapshot from last mine (powers "Reset to mined")
  rawPlaybookDirty: false, // true if user manually edits #voice-md
  guideNotesSection: '',   // preserved ## Brand Guide Notes block
  sampleIdx: 0,
  injectClicheDemo: false,
  bannedWords: [
    // Built-in defaults (active: true) + suggested AI tells (active: false)
    { label: 'game-changer', active: true, builtin: true },
    { label: 'revolutionize', active: true, builtin: true },
    { label: 'synergy', active: true, builtin: true },
    { label: 'delve', active: true, builtin: true },
    { label: 'seamless', active: true, builtin: true },
    { label: 'unlock', active: false, builtin: true },
    { label: 'streamline', active: false, builtin: true },
    { label: 'best-in-class', active: false, builtin: true },
    { label: 'robust', active: false, builtin: true },
  ],
};
```

### Key Behaviors
1. **`compileVoiceMarkdown()`**: Pure function that builds `# {Brand} Voice Playbook` (`## Tone & Cadence`, `## Guardrails`, plus preserved `## Brand Guide Notes`) from `voiceState`. Called whenever a dimension changes (unless `rawPlaybookDirty` is `true`, in which case it flashes the `Re-sync` button).
2. **`renderLiveVoicePreview()`**: Pure function that picks `crawledCopySamples[voiceState.sampleIdx]` (falling back to `$('company-oneliner').value` or a clean brand-named sentence), applies the deterministic transforms (off-limits replacement → contractions → perspective → cadence/formality), renders `<del>` highlights in Before and transformed copy in After, and re-triggers `.voice-sample-updated` on `#voice-after-box`.
3. **`saveAndCheckKit()` compatibility**: Reads `bannedPatterns` directly from `voiceState.bannedWords.filter((w) => w.active).map((w) => w.label)` and `voiceMarkdown` from `$('voice-md').value`—zero breaking changes to `/api/onboarding/save-kit`.

---

## 6. Minimal Backend Additions

### 6.1 `src/serve.ts` — Add `POST /api/onboarding/mine-voice-url`
A lightweight, focused endpoint (~35 lines) that fetches a single article/blog URL, strips nav/script/style/footer HTML into clean paragraphs, and feeds them into `mineVoiceAndLexicon()`:
- **Request:** `{ url: string, brandName?: string, existingSamples?: string[], guideNotes?: string }`
- **Extraction:** `fetch(url)` with 8s timeout + HTML text extraction (paragraphs `<p>`, `<h1>`–`<h3>`, `<blockquote>`, min 40 chars, max 25 sentences). Rejects non-HTTP(S) URLs and private/loopback IPs.
- **Response:** `{ url, extractedSamples: string[], voice: VoiceDraft }`
- **Client handling:** Merges `extractedSamples` into `crawledCopySamples` (so the Live Before/After card can immediately preview sentences from the pasted blog post!), updates `voiceState` from `voice.stats`, and refreshes the UI.

### 6.2 `src/voice-miner.ts` — Optional `formality` Inference
Extend `VoiceDraft.stats` with a lightweight `formality: 'casual' | 'pro' | 'formal'` heuristic (checking contractions + conversational openers vs formal latinate verbs/long average word length) so all 4 UI controls hydrate accurately from mined copy.

---

## 7. Verification & Accessibility Checklist

- **Zero-scroll check:** Verify `#step-4` fits within 900px viewport height with zero vertical scrollbar when Raw Playbook `<details>` is closed.
- **Keyboard-only flow:** Tab through Upload → URL input → Mine URL → 4 Voice Dimension groups → Off-Limits chips → Custom word input → Next Sample → Raw Playbook `<summary>` → Next button.
- **WCAG 2.2 AA:** All active text ≥ 4.5:1 (`#18181b` on `#ffffff` = 17.7:1; `#52525b` on `#ffffff` = 7.2:1; `#ffffff` on `#18181b` = 17.7:1). Focus rings visible on every control.
- **Save-kit parity:** Run `bun test` and `bunx tsc --noEmit` after implementation; confirm `playbooks/voice.md` and `rules/banned.json` match the UI selections.
