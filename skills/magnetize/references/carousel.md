Read rules.md first.

# Carousel: `carousel` (channel linkedin), layout `story`

Five 1080×1350 slides built from one set of slots.

| Slot | Kind | Limit |
|---|---|---|
| `eyebrow` | free, optional | 40 |
| `title` | free | 80 |
| `problem` | free | 160 |
| `change` | free | 160 |
| `stat` | number ID only | |
| `statLabel` | free | 100 |
| `quote` | quote ID only | |
| `cta` | free | 40: "Book a demo" |
| `altText` | free | 250 |
| `link` | url | |

- `title` states the story's point without digits.
- `problem` then `change`: what the team faced, what moved. Plain and specific.
- `statLabel` names the owner of the `stat` figure (the agency or person) and what it measures.
- Each free slot that mentions a figure or quote ends with `[[src:ID]]`.
