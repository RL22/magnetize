import { asset, esc, figure, fill, fontCss, template, type ToHtml } from './shared';

export const ogCard: ToHtml = ({ values: v, agency }, spec, kit) => {
  const panel = spec.layout === 'story'
    ? `<aside class="right-panel"><div class="og-stat-value">${figure(v.stat)}</div><div class="og-stat-label">${esc(v.statLabel)}</div><div class="og-stat-note">${esc(agency)}</div></aside>`
    : v.brandStat
      ? `<aside class="right-panel"><div class="og-stat-note">${esc(v.brandStat)}</div></aside>`
      : '';
  return fill(template(kit, 'og-card'), {
    title: esc(kit.config.brandName), fontCss: fontCss(kit), surfaceClass: 'surface-alabaster', variantClass: `variant-${spec.layout}`,
    glowImg: '', waveImg: `<img class="bg-waves" src="${asset(kit, 'graphics/wave-lines.svg')}" alt="">`,
    logoImg: `<img src="${asset(kit, 'logo.svg')}" alt="${esc(kit.config.logoAlt)}">`,
    metaTag: '', eyebrow: esc(v.eyebrow), headlineHtml: esc(v.headline), description: esc(v.description),
    rightPanelHtml: panel,
    footerText: '',
    ctaUrl: esc(v.link.replace(/^https?:\/\//, '')),
  });
};
