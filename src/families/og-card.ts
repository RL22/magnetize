import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { asset, esc, figure, fill, fontCss, imageUri, template, type ToHtml } from './shared';

export const ogCard: ToHtml = ({ values: v, agency }, spec, kit) => {
  const meta = kit.families['og-card'].layoutMeta?.[spec.layout];
  const surface = v.surface || meta?.defaultSurface || kit.families['og-card'].layers?.defaultSurface || 'alabaster';
  const useDarkLogo = surface === 'night' && existsSync(join(kit.dir, 'assets', 'logo-on-dark.svg'));
  const logoSrc = asset(kit, useDarkLogo ? 'logo-on-dark.svg' : 'logo.svg');
  const backdrop = meta?.backdrop ?? kit.families['og-card'].layers?.backdrop ?? 'wave';

  let panel = '';
  if (spec.layout === 'story') {
    panel = `<aside class="right-panel"><div class="og-stat-value">${figure(v.stat)}</div><div class="og-stat-label">${esc(v.statLabel)}</div><div class="og-stat-note">${esc(agency)}</div></aside>`;
  } else if (spec.layout === 'photo-split' && v.image) {
    panel = `<aside class="right-panel media-panel"><img class="og-photo" src="${imageUri(kit, v.image)}" alt="${esc(v.altText || kit.config.brandName)}"></aside>`;
  } else if (spec.layout === 'product-split' && v.productImage) {
    panel = `<aside class="right-panel media-panel"><img class="og-product" src="${imageUri(kit, v.productImage)}" alt="${esc(v.altText || kit.config.brandName)}"></aside>`;
  } else if (spec.layout === 'partner-lockup' && v.partnerLogo) {
    panel = `<aside class="right-panel partner-lockup-box"><img class="partner-mark" src="${logoSrc}" alt="${esc(kit.config.logoAlt)}"><span class="partner-lockup-x">×</span><img class="partner-mark" src="${imageUri(kit, v.partnerLogo)}" alt="Partner logo"></aside>`;
  } else if (v.brandStat) {
    panel = `<aside class="right-panel"><div class="og-stat-note">${esc(v.brandStat)}</div></aside>`;
  }

  return fill(template(kit, 'og-card'), {
    title: esc(kit.config.brandName),
    fontCss: fontCss(kit),
    surfaceClass: `surface-${esc(surface)}`,
    variantClass: `variant-${spec.layout}`,
    glowImg: '',
    waveImg: backdrop === 'none' ? '' : `<img class="bg-waves" src="${asset(kit, 'graphics/wave-lines.svg')}" alt="">`,
    logoImg: `<img src="${logoSrc}" alt="${esc(kit.config.logoAlt)}">`,
    metaTag: '',
    eyebrow: esc(v.eyebrow),
    headlineHtml: esc(v.headline),
    description: esc(v.description),
    rightPanelHtml: panel,
    footerText: '',
    ctaUrl: esc(v.link.replace(/^https?:\/\//, '')),
  });
};
