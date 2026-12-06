# Brand Kit Contract (`sample`)

- **Role:** Starter template kit copied when creating a new `brand-kit/<company-slug>/`.
- **Canonical Inputs:** `kit.json`, `tokens.json`, `playbooks/voice.md`, `rules/banned.json`, `sources/business.json`, `assets/`.
- **Generated Outputs:** `styles/post.css`, `theme.css`, `assets/logo.svg`, `assets/logo-on-dark.svg`, and `check.md`.
- **Check:** `evaluateKitCompleteness(kitDir)` writes `check.md` (`pass` when all 8 Design + Copy requirements pass; `fail: <items>` otherwise).
