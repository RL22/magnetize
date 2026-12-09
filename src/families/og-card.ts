import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { decideMediaFit } from '../media-fit';
import { contrastRatio, pickReadableText } from '../kit-completeness';
import { annotateTemplateSlots, asset, esc, figure, fill, fontCss, imageUri, mediaFillCss, template, type ToHtml } from './shared';

function brandSurfaceCss(surface: string, colors: Record<string, string>): string {
  const primary = colors.primary || '#18181b';
  const secondary = colors.secondary || colors.accent || primary;
  const accent = colors.accent || primary;
  const lightBg = colors.background || '#ffffff';
  const rawDark = colors.darkBackground || (contrastRatio('#ffffff', primary) >= 4.5 ? primary : '#10151b');
  const darkBg = contrastRatio('#ffffff', rawDark) >= 4.5 ? rawDark : '#10151b';

  let bg = lightBg;
  if (surface === 'night') bg = darkBg;
  else if (surface === 'cream') bg = `color-mix(in srgb, ${secondary} 14%, #ffffff)`;
  else if (surface === 'white') bg = '#ffffff';
  else if (surface === 'alabaster') bg = `color-mix(in srgb, ${primary} 5%, ${lightBg})`;

  const isDark = surface === 'night';
  const ink = isDark ? '#f8fafc' : pickReadableText(lightBg, '#111827', '#ffffff');
  const body = isDark ? 'rgba(248,250,252,0.82)' : 'rgba(17,24,39,0.74)';
  const safeAccent = isDark
    ? (contrastRatio(accent, darkBg) >= 3.5 ? accent : '#f8fafc')
    : (contrastRatio(primary, '#ffffff') >= 4.5 ? primary : '#111827');
  const panelBg = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.92)';
  const panelBorder = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(17,24,39,0.12)';

  return `<style>
    .surface-${esc(surface)} {
      --s-bg: ${bg};
      --s-ink: ${ink};
      --s-body: ${body};
      --s-eyebrow: ${safeAccent};
      --s-accent: ${safeAccent};
      --s-panel-bg: ${panelBg};
      --s-panel-border: ${panelBorder};
    }
  </style>`;
}

export const ogCard: ToHtml = ({ values: v, agency }, spec, kit) => {
  const meta = kit.families['og-card'].layoutMeta?.[spec.layout];
  const surface = v.surface || meta?.defaultSurface || kit.families['og-card'].layers?.defaultSurface || 'alabaster';
  const useDarkLogo = surface === 'night' && existsSync(join(kit.dir, 'assets', 'logo-on-dark.svg'));
  const logoSrc = asset(kit, useDarkLogo ? 'logo-on-dark.svg' : 'logo.svg');
  const backdrop = meta?.backdrop ?? kit.families['og-card'].layers?.backdrop ?? 'wave';

  // The media panel is a fixed 360px box (minus 18px padding) about 30% of the card wide; without
  // it a 16:9 photo never reaches the aspect test and is cropped in a 1:1 panel.
  const panelFrame = spec.size ? { width: Math.max(1, spec.size.width * 0.3), height: 324 } : null;
  const photoFit = decideMediaFit(kit, { values: v as Record<string, string>, image: v.image, frame: panelFrame });
  const productFit = decideMediaFit(kit, { values: v as Record<string, string>, image: v.productImage, frame: panelFrame });
  const fitAttr = (fit: { fit: string; position: string }, image?: string) =>
    ` style="object-fit:${fit.fit};object-position:${fit.position};${mediaFillCss(kit, image)}"`;

  let panel = '';
  if (spec.layout === 'story') {
    panel = `<aside class="right-panel"><div class="og-stat-value" data-slot="stat">${figure(v.stat)}</div><div class="og-stat-label" data-slot="statLabel">${esc(v.statLabel)}</div><div class="og-stat-note">${esc(agency)}</div></aside>`;
  } else if (spec.layout === 'photo-split' && v.image) {
    panel = `<aside class="right-panel media-panel"><img class="og-photo" data-media-slot="image"${fitAttr(photoFit, v.image)} src="${imageUri(kit, v.image)}" alt="${esc(v.altText || kit.config.brandName)}"></aside>`;
  } else if (spec.layout === 'product-split' && v.productImage) {
    panel = `<aside class="right-panel media-panel"><img class="og-product" data-media-slot="productImage"${fitAttr(productFit, v.productImage)} src="${imageUri(kit, v.productImage)}" alt="${esc(v.altText || kit.config.brandName)}"></aside>`;
  } else if (spec.layout === 'partner-lockup' && v.partnerLogo) {
    panel = `<aside class="right-panel partner-lockup-box"><img class="partner-mark" src="${logoSrc}" alt="${esc(kit.config.logoAlt)}"><span class="partner-lockup-x">×</span><img class="partner-mark" data-media-slot="partnerLogo"${fitAttr(photoFit, v.partnerLogo)} src="${imageUri(kit, v.partnerLogo)}" alt="Partner logo"></aside>`;
  } else if (v.brandStat) {
    panel = `<aside class="right-panel"><div class="og-stat-note" data-slot="brandStat">${esc(v.brandStat)}</div></aside>`;
  }

  const tpl = annotateTemplateSlots(template(kit, 'og-card'), {
    eyebrow: 'eyebrow',
    headlineHtml: 'headline',
    description: 'description',
    ctaUrl: 'link',
  });

  const html = fill(tpl, {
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
  return html.replace('</head>', `${brandSurfaceCss(surface, kit.tokens.colors ?? {})}</head>`);
};
