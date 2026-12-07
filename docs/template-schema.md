# Magnetize Template Schema — `slots` / `layers` / `layouts`

- **Status:** Active Specification (P0 Shipped 2026-12-06)
- **Applies To:** `brand-kit/<slug>/templates/<family>/slots.json`, `src/kit.ts`, `src/plan.ts`, `src/check.ts`, `src/families/*.ts`
- **Hard Boundary:** Copy-only agent boundary (Path A). Agents never write raw HTML/CSS—they pick from unlocked `layouts`, fill declared `slots` (including `enum` surface choices and role-matched `default:<key>` media keys), and deterministic templates render the final HTML/PNG.

---

## 1. Three-Tier Declarative Model

Each template family (`og-card`, `post-card`, `carousel`, `banner`, `text`) declares its contract in `templates/<family>/slots.json` using three orthogonal layers:

| Tier | Purpose | Controlled By |
| :--- | :--- | :--- |
| **`layouts`** (+ `layoutMeta`) | Structural grid, canvas dimensions (`sizes`), channel matrix (`combos`), and required media roles (`requiresMedia`). | Kit author / crawler media availability |
| **`layers`** | Visual chrome stack: `surface` palette (`alabaster`, `night`, `cream`, `white`), `backdrop` (`none`, `wave`, `gradient`, `photo-bleed`), and luminance-matched `logo` (`logo.svg` vs `logo-on-dark.svg`). | Kit `tokens.json` + optional `surface` enum slot |
| **`slots`** | Typed copy and media inputs (`free`, `number-id`, `quote-id`, `brand-stat`, `url`, `image`, `enum`) with length budgets, `locked` propagation flags, and `mediaRoles` constraints. | Writer agent (`copy.md`) & human Quick Edit |

---

## 2. TypeScript Contract (`src/kit.ts`)

```ts
export type MediaRole =
  | 'product'
  | 'lifestyle'
  | 'decoration'
  | 'client.logo'
  | 'employee.avatar'
  | 'og:image';

export type SurfaceName = 'alabaster' | 'night' | 'cream' | 'white';
export type BackdropKind = 'none' | 'wave' | 'gradient' | 'photo-bleed';

export type LayoutMeta = {
  requiresMedia?: MediaRole[];
  defaultSurface?: SurfaceName;
  backdrop?: BackdropKind;
  description?: string;
};

export type LayerConfig = {
  surfaces?: SurfaceName[];
  defaultSurface?: SurfaceName;
  backdrop?: BackdropKind;
};

export type SlotDef = {
  name: string;
  kind: 'free' | 'quote-id' | 'number-id' | 'brand-stat' | 'url' | 'image' | 'enum';
  values?: string[];        // Required when kind === 'enum'
  mediaRoles?: MediaRole[]; // Optional role filter when kind === 'image'
  maxLen?: number;
  maxLenByChannel?: Record<string, number>;
  required?: boolean;
  channels?: string[];
  layouts?: string[];
  help?: string;
  locked?: boolean;
};

export type FamilyDef = {
  slots: SlotDef[];
  layouts: string[];
  channels: string[];
  sizes: Record<string, Size>;
  combos?: Record<string, string[]>;
  layers?: LayerConfig;
  layoutMeta?: Record<string, LayoutMeta>;
};
```

---

## 3. Media-Driven Layout Unlocking

Crawler and onboarding assets are stored in `brand-kit/<slug>/assets/defaults/<key>.<ext>`. File key prefixes map deterministically to `MediaRole`:

| Default Key Prefix | `MediaRole` | Typical Use |
| :--- | :--- | :--- |
| `product-*` | `product` | UI screenshots, device mockups, product-split cards |
| `lifestyle-*` | `lifestyle` | People, customers, editorial photography |
| `graphic-*` | `decoration` | Brand shapes, textures, subtle backdrops |
| `client-logo-*` | `client.logo` | Co-marketing partner lockups (`[Brand] × [Partner]`) |
| `avatar-*` / `employee-avatar-*` | `employee.avatar` | Speaker / executive / clinician portraits on quotes & events |
| `og-image-*` | `og:image` | Fallback high-res campaign hero visuals |

### Unlocking Rule (`unlockedLayouts(kit, family)`)
A layout is unlocked for `plan.ts` guidance and scaffolding if and only if **every** role in `layoutMeta[layout].requiresMedia` is present in `availableMediaRoles(kit)` (or `requiresMedia` is empty/omitted). Backward compatibility: kits without `layoutMeta` unlock all listed `layouts`.

### Role-Scoped Image Checking (`src/check.ts`)
When an `image` slot declares `mediaRoles` and the kit has at least one matching default image for those roles, `src/check.ts` blocks mismatched image keys (e.g., passing `default:graphic-1` into a `partnerLogo` slot) and lists only valid role-matched keys in the error hint.

---

## 4. P0 Family Matrix (Shipped)

### `og-card` (`1200×630`, channel: `web`) — **5 Layouts × 4 Surfaces = 20 Variations**
| Layout | `requiresMedia` | Right Panel / Focal Subject | Default Surface |
| :--- | :--- | :--- | :--- |
| `page` | *(none)* | Full-width editorial text (or optional `brandStat` note) | `alabaster` |
| `story` | *(none)* | KPI stat panel (`stat`, `statLabel`, `agency`) | `alabaster` |
| `photo-split` | `['lifestyle']` | Padded, framed lifestyle photo (`image`) | `alabaster` |
| `product-split` | `['product']` | Padded `object-fit: contain` product UI showcase (`image`) | `night` |
| `partner-lockup` | `['client.logo']` | `[Brand Logo] × [Partner Logo]` co-marketing panel (`partnerLogo`) | `white` |

All 5 layouts accept an optional `surface` enum slot (`alabaster | night | cream | white`). On `night`, the template automatically renders `logo-on-dark.svg` (falling back to `logo.svg` with light inversion if absent).

### `post-card` (`1080×1350`, `1080×1080`, `1600×900`, `1080×1920`) — **8 Layouts + `surface` & `avatar` Wiring**
- **`stat` & `quote`:** Accept optional `surface` enum slot (`cream | night | alabaster | white`), replacing the hardcoded `style-cream` class.
- **`quote`:** Accepts optional `avatar` image slot (`mediaRoles: ['employee.avatar', 'lifestyle']`), rendering a framed portrait in the quote attribution bar instead of an empty string.

---

## 5. P1 Family Matrix (Shipped)
- **`carousel` (1 → 3 layouts):** `story` (5 text slides), `product-walkthrough` (`requiresMedia: ['product']`, 4 slides with framed product UI), and `customer-spotlight` (`requiresMedia: ['lifestyle']`, 4 slides with photo cover + quote).
- **`banner` (1 → 3 layouts across `email`, `linkedin`, `web`):** `header` (`1200×400`), `co-brand` (`requiresMedia: ['client.logo']`, `[Brand] × [Partner]`), and `product-strip` (`requiresMedia: ['product']`, padded product UI showcase).
- **`text` (1 → 4 layouts):** `plain`, `launch-release`, `changelog-digest`, and `case-study` structured B2B schemas per [production-asset-workflows.md](production-asset-workflows.md).
