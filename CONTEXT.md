# Magnetize — Domain Glossary

- **Brand Kit:** A named, filesystem-backed collection of brand tokens (`tokens.json`), fonts, logos, default media (`lifestyle-1..4`, `product-1..4`, `graphic-1..4`), voice playbook (`playbooks/voice.md`), banned-word rules (`rules/banned.json`), and slotted HTML/CSS templates.
- **Family:** One of the 5 deterministic MVP template types (`og-card`, `post-card`, `carousel`, `banner`, `text`) with fixed slots and layout rules.
- **Source:** Raw input text provided by the marketer (customer story, transcript, brief, email, or notes) alongside a selected **Audience** and stated **Goal**. Replaces the legacy `story` term.
- **Linked Set (`set:<name>`):** A group of asset variants generated from one Source that share core copy slots; changes propagate across the set unless explicitly overridden per variant.
- **Plan (`plan.md`):** The writer's proposed list of asset variants, families, channels, and image keys for a Source.
- **Copy (`copy.md`):** The writer's slot-by-slot copy values for each variant in a Plan.
- **Deterministic Check:** Automated structural and brand-rule validation (`src/check.ts`) that blocks empty required slots, length overflows, invalid IDs/image keys/URLs, banned wording, and internal labels.
- **Advisory Critic:** A cross-provider (or fresh-session) read-only review pass that surfaces non-blocking suggestions beside each asset in `/review`.
- **Browser Bridge:** A blocking `127.0.0.1:<port>` local HTTP server launched by the active desktop/agent session that auto-opens the browser for Phase 1 onboarding or Phase 2 review and returns the user's submission back to the active agent.
- **Dual-Mode Edit:** In `/review`, marketers can either inline-edit slot copy directly (instant save, re-check, and re-render) or click "Ask agent to revise" to send feedback back through the Browser Bridge.
- **Export Bundle:** Ready-to-post PNG renders, copy `.txt`/`.md` files, and `manifest.json` produced only after human page-only approval.
