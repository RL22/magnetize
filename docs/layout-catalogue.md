# Magnetize Layout Catalogue (MVP)

- **Status:** Locked MVP Scope (2026-12-05, aligned with [PVD.md](../PVD.md))

## Principle

**Marketers ship on-brand copy variants without touching layout.**

The agent selects layouts from this closed catalogue and fills typed copy/image slots from the user's source text and brand kit. Position, typography, colors, and image framing are locked to the brand-kit templates—nothing is freely designed by the agent or marketer.

---

## Channels & Sizes

| Channel | Size |
| :-- | :-- |
| LinkedIn | `1080 × 1350` portrait |
| Instagram | `1080 × 1080` square, `1080 × 1920` story |
| X / Twitter | `1600 × 900` landscape |
| Email header | `1200 × 400` banner (plain-text email body separate) |
| Web link preview | `1200 × 630` (`og-card`) |

---

## 5 MVP Deterministic Families

Image slots marked **📷** are required and filled from kit defaults (`default:lifestyle-1`, `default:product-2`, `default:graphic-1`) or user-supplied kit assets. A layout never renders without its required image.

| Family | Layouts | Channels | Image | Core Slots |
| :-- | :-- | :-- | :-- | :-- |
| `post-card` | `stat`, `quote`, `photo-headline`, `stat-grid`, `before-after`, `announcement`, `event`, `product-stat` | LinkedIn, Instagram (square + story for `photo-headline`), X | 📷 on `photo-headline` & `before-after` | headline, body/quote/stats, image, altText, link |
| `carousel` | `story` | LinkedIn | – | multi-slide sequence |
| `og-card` | `page`, `story` | Web | – | headline, summary/stat, altText |
| `banner` | `header` | Email header | 📷 graphic | headline, image, link |
| `text` | `plain` | LinkedIn, email | – | body, subject (email) |

*(Note: Visual canvas editing and US Letter / PDF layouts are out of MVP; net-new agency Figma designs are converted into slotted HTML/CSS templates asynchronously.)*

---

## Default Kit Media (`assets/defaults/`)

Each brand kit carries 12 default images on disk with stable keys and one-line descriptions so the agent selects deliberately:
- `lifestyle-1..4`: people and workplace scenes
- `product-1..4`: device and interface shots
- `graphic-1..4`: abstract brand shapes in kit colors
