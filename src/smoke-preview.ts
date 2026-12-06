// Renders lightweight themed HTML smoke-proof previews for all 5 MVP families in Phase 1 onboarding.
import { loadKit } from './kit';

export const SMOKE_FAMILIES = ['og-card', 'post-card', 'carousel', 'banner', 'text'] as const;
export type SmokeFamily = (typeof SMOKE_FAMILIES)[number];

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function renderSmokePreview(kitDir: string, family: SmokeFamily): string {
  const kit = loadKit(kitDir);
  const brand = esc(kit.config.brandName || kit.config.name);
  const colors = kit.tokens.colors ?? {};
  const primary = esc(colors.primary || '#2563eb');
  const secondary = esc(colors.secondary || colors.ink || '#1e293b');
  const accent = esc(colors.accent || primary);
  const bg = esc(colors.background || colors.surface || '#ffffff');
  const ink = esc(colors.text || colors.ink || '#111827');
  const font = esc(kit.tokens.fonts?.sans || 'system-ui, -apple-system, sans-serif');
  const isBanner = family === 'banner';

  const sampleCopy: Record<SmokeFamily, { label: string; headline: string; body: string }> = {
    'og-card': { label: 'OG Link Card · 1200×630', headline: `${brand}: Consistent copy at scale`, body: 'On-brand social previews generated from one source brief.' },
    'post-card': { label: 'Social Post Card · 1080×1080', headline: 'Ship on-brand variants without touching layout', body: 'Every headline and stat stays inside your approved visual system.' },
    'carousel': { label: 'Carousel Slide 1/4 · 1080×1350', headline: 'How lean teams scale campaign output', body: 'Swipe through a linked 4-slide story built from a single brief.' },
    'banner': { label: 'Landscape Banner · 1600×900', headline: `Meet ${brand}`, body: 'Ready-to-post channel assets reviewed and approved by your team.' },
    'text': { label: 'Text Post / Email Copy', headline: `Why ${brand} teams ship faster`, body: 'Drop a customer story or brief, review every variant in the browser, and export ready-to-post copy.' },
  };

  const c = sampleCopy[family];
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: ${font}, system-ui, sans-serif;
      background: ${isBanner ? secondary : family === 'text' ? '#f8fafc' : bg};
      color: ${isBanner ? '#ffffff' : ink};
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 18px;
      border-top: 6px solid ${primary};
    }
    .tag { font-size: 11px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: ${isBanner ? accent : primary}; }
    h1 { font-size: 18px; line-height: 1.25; margin: 8px 0; }
    p { font-size: 13px; line-height: 1.45; opacity: 0.85; }
    .footer { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; font-size: 11px; opacity: 0.8; }
    .swatches { display: inline-flex; gap: 4px; align-items: center; }
    .dot { width: 9px; height: 9px; border-radius: 999px; display: inline-block; }
  </style>
</head>
<body>
  <div>
    <div class="tag">${c.label}</div>
    <h1>${c.headline}</h1>
    <p>${c.body}</p>
  </div>
  <div class="footer">
    <span class="swatches">
      <span class="dot" style="background:${primary}"></span>
      <span class="dot" style="background:${secondary}"></span>
      <span class="dot" style="background:${accent}"></span>
      <span style="margin-left:4px">${brand}</span>
    </span>
    <span>${font.split(',')[0]}</span>
  </div>
</body>
</html>`;
}
