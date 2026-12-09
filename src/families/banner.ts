import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { contrastRatio, pickReadableText } from '../kit-completeness';
import { sansFontFor } from '../kit';
import { decideMediaFit } from '../media-fit';
import { annotateTemplateSlots, asset, esc, fill, fontCss, imageUri, mediaFillCss, resolveMediaPosition, style, template, type ToHtml } from './shared';

function resolveBannerSurface(surface: string, colors: Record<string, string>): { bg: string; ink: string; border: string; panel: string } {
  const primary = colors.primary || '#18181b';
  const secondary = colors.secondary || colors.accent || primary;
  const lightBg = colors.background || '#ffffff';
  const rawDark = colors.darkBackground || (contrastRatio('#ffffff', primary) >= 4.5 ? primary : '#10151b');
  const darkBg = contrastRatio('#ffffff', rawDark) >= 4.5 ? rawDark : '#10151b';

  if (surface === 'night') {
    return { bg: darkBg, ink: '#f8fafc', border: 'rgba(248,250,252,0.16)', panel: 'rgba(255,255,255,0.07)' };
  }
  if (surface === 'cream') {
    return { bg: `color-mix(in srgb, ${secondary} 14%, #ffffff)`, ink: '#111827', border: 'rgba(17,24,39,0.12)', panel: '#ffffff' };
  }
  if (surface === 'white') {
    return { bg: '#ffffff', ink: '#111827', border: 'rgba(17,24,39,0.12)', panel: '#f8fafc' };
  }
  return {
    bg: `color-mix(in srgb, ${primary} 5%, ${lightBg})`,
    ink: pickReadableText(lightBg, '#111827', '#ffffff'),
    border: 'rgba(17,24,39,0.12)',
    panel: '#ffffff',
  };
}

export const banner: ToHtml = ({ values: v }, spec, kit) => {
  const size = spec.size!;
  const mediaPos = resolveMediaPosition(v, spec);
  if (spec.layout === 'header') {
    // The art column is 40% of the frame and full height; a wide shot in it used to be cropped to
    // "left center" no matter what the picture was.
    const media = decideMediaFit(kit, {
      values: v as Record<string, string>,
      image: v.image,
      frame: { width: size.width * 0.4, height: size.height },
    });
    const tpl = annotateTemplateSlots(
      template(kit, 'banner'),
      { headline: 'headline' },
      { image: 'image' },
      media.position,
    );
    return fill(tpl, {
      title: esc(kit.config.brandName),
      width: String(size.width),
      height: String(size.height),
      fontCss: fontCss(kit),
      styleCss: style(kit, 'post.css'),
      logoImg: `${asset(kit, 'logo.svg')}`,
      logoAlt: esc(kit.config.logoAlt),
      image: imageUri(kit, v.image),
      headline: esc(v.headline),
      fit: media.fit,
      focus: media.position,
      fillCss: mediaFillCss(kit, v.image),
    });
  }

  const surface = v.surface || kit.families.banner.layoutMeta?.[spec.layout]?.defaultSurface || 'alabaster';
  const pal = resolveBannerSurface(surface, kit.tokens.colors ?? {});
  const useDarkLogo = surface === 'night' && existsSync(join(kit.dir, 'assets', 'logo-on-dark.svg'));
  const logoSrc = asset(kit, useDarkLogo ? 'logo-on-dark.svg' : 'logo.svg');
  const font = esc(sansFontFor(kit).family);
  const posAttr = mediaPos ? ` style="object-position:${mediaPos};"` : '';

  const rightHtml = spec.layout === 'co-brand' && v.partnerLogo
    ? `<div class="lockup"><img class="mark" src="${logoSrc}" alt="${esc(kit.config.logoAlt)}"><span class="x">×</span><img class="mark" data-media-slot="partnerLogo"${posAttr} src="${imageUri(kit, v.partnerLogo)}" alt="Partner logo"></div>`
    : v.productImage
      ? `<div class="showcase"><img data-media-slot="productImage"${posAttr} src="${imageUri(kit, v.productImage)}" alt="${esc(v.altText || kit.config.brandName)}"></div>`
      : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(kit.config.brandName)}</title>
<style>
${fontCss(kit)}
${style(kit, 'post.css')}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${size.width}px; height: ${size.height}px; overflow: hidden; background: ${pal.bg}; color: ${pal.ink}; font-family: "${font}", ui-sans-serif, system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
.wrap { width: ${size.width}px; height: ${size.height}px; padding: 36px 56px; display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 40px; align-items: center; }
.left { display: flex; flex-direction: column; justify-content: center; gap: 22px; min-width: 0; }
.brand-logo { height: 34px; width: auto; align-self: flex-start; display: block; }
.headline { font-weight: 800; font-size: ${Math.round(size.height * 0.115)}px; line-height: 1.08; letter-spacing: -0.025em; text-wrap: balance; }
.right { height: 100%; display: flex; align-items: center; justify-content: center; min-width: 0; }
.lockup { width: 100%; height: 100%; max-height: ${size.height - 72}px; border-radius: 18px; background: ${pal.panel}; border: 1px solid ${pal.border}; display: flex; align-items: center; justify-content: center; gap: 28px; padding: 24px 32px; }
.lockup .mark { max-width: 190px; max-height: 54px; width: auto; height: auto; object-fit: contain; display: block; }
.lockup .x { font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: 26px; font-weight: 600; opacity: 0.55; }
.showcase { width: 100%; height: 100%; max-height: ${size.height - 64}px; border-radius: 16px; background: ${pal.panel}; border: 1px solid ${pal.border}; padding: 14px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.showcase img { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; border-radius: 8px; display: block; }
</style></head><body>
<div class="wrap">
  <div class="left">
    <img class="brand-logo" src="${logoSrc}" alt="${esc(kit.config.logoAlt)}">
    <div class="headline" data-text-box data-slot="headline">${esc(v.headline)}</div>
  </div>
  <div class="right">${rightHtml}</div>
</div></body></html>`;
};
