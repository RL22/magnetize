Read rules.md first.

# OG card: `og-card` (channel web), layouts `page` and `story`

One 1200×630 link-preview card.

| Slot | Kind | Limit |
|---|---|---|
| `eyebrow` | free | 40 |
| `headline` | free | 70 |
| `description` | free | 160 |
| `stat` | number ID only | `story` layout only |
| `statLabel` | free | 60, `story` layout only; names the owner |
| `brandStat` | brand source ID only | optional; brand figure, shown with the kit's attribution |
| `altText` | free | 250 |
| `link` | url | |

- Headline reads well alone in a link preview. No digits unless tagged.
- `description` adds one concrete detail from the story, not a restatement of the headline.
- Use `brandStat` only with an ID from the allowed list in the copy.md comment.
