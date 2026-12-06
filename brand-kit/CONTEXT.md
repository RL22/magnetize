# Brand Kits — Shelf Catalog

- **Role:** Factory reference shelf (stable across campaign runs; never stores run-specific drafts or exports).
- **Unit:** One folder per brand (`brand-kit/<company-slug>/`), instantiated by copying `brand-kit/sample/`.
- **Single Source of Truth per Kit:**
  - `kit.json` — brand identity & active template configuration
  - `tokens.json` — canonical 10-color palette & fonts (`styles/post.css` and `theme.css` are generated from this)
  - `playbooks/voice.md` + `rules/banned.json` — brand voice & off-limits terms
  - `sources/business.json` + `sources/voice-corpus.json` — company positioning, offerings, CTAs, target audiences (ICPs), and voice corpus
  - `assets/` — brand logo/wordmark & default media (`product`, `lifestyle`, `decoration`)
  - `templates/` — 5 locked MVP families (`og-card`, `post-card`, `carousel`, `banner`, `text`) + `inbox/`
- **Check:** Every kit carries a generated `check.md` whose first line is `pass` or `fail: <reasons>`.
