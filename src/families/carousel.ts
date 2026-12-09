import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { decideMediaFit } from '../media-fit';
import { asset, esc, figure, fill, fontCss, imageUri, mediaFillCss, resolveMediaPosition, template, type ToHtml } from './shared';

export const carousel: ToHtml = ({ values: v, agency }, spec, kit) => {
  const headline = (t: string, slot?: string) => `<h1 class="headline"${slot ? ` data-slot="${slot}"` : ''}>${esc(t)}</h1>`;
  const coverSurface = v.surface || kit.families.carousel.layoutMeta?.[spec.layout]?.defaultSurface || 'alabaster';
  const hasDarkLogo = existsSync(join(kit.dir, 'assets', 'logo-on-dark.svg'));
  const logoFor = (surface: string) => asset(kit, surface === 'night' && hasDarkLogo ? 'logo-on-dark.svg' : 'logo.svg');
  const mediaPos = resolveMediaPosition(v, spec);
  const posCss = mediaPos ? `object-position:${mediaPos};` : '';
  // The spotlight photo box is the card width by 480px.
  // The slide has 72px padding each side; the photo box is the text column by a fixed 480px.
  const spotlight = decideMediaFit(kit, {
    values: v as Record<string, string>,
    image: v.image,
    frame: { width: Math.max(1, spec.size!.width - 144), height: 480 },
  });
  const spotlightCss = `object-fit:${spotlight.fit};object-position:${spotlight.position};${mediaFillCss(kit, v.image)}`;

  let slides: [string, string, string][];
  if (spec.layout === 'product-walkthrough') {
    const productImg = v.productImage
      ? `<div style="margin-top:28px;padding:18px;border-radius:18px;background:rgba(255,255,255,0.08);border:1px solid rgba(128,128,128,0.25);display:flex;align-items:center;justify-content:center;max-height:540px;overflow:hidden;"><img data-media-slot="productImage" src="${imageUri(kit, v.productImage)}" alt="${esc(v.altText || kit.config.brandName)}" style="max-width:100%;max-height:500px;width:auto;height:auto;object-fit:contain;${posCss}border-radius:10px;display:block;"></div>`
      : '';
    slides = [
      [coverSurface, 'carousel-slide', `${headline(v.title, 'title')}<p class="lead" data-slot="problem">${esc(v.problem)}</p>`],
      ['alabaster', 'carousel-slide', `${headline('Inside the workflow')}<p class="lead" data-slot="change">${esc(v.change)}</p>${productImg}`],
      ['cream', 'stat-hero', `<div class="stat-block"><div class="stat-figure"><span class="stat-value" data-slot="stat">${figure(v.stat)}</span></div><div class="stat-label" data-slot="statLabel">${esc(v.statLabel ?? '')}</div></div>`],
      ['night', 'carousel-slide', `${headline(v.cta, 'cta')}<div class="action-row"><span class="cta-url" data-slot="link">${esc(v.link.replace(/^https?:\/\//, ''))}</span></div>`],
    ];
  } else if (spec.layout === 'customer-spotlight') {
    const photoBlock = v.image
      ? `<div style="margin-top:24px;height:480px;border-radius:18px;overflow:hidden;border:1px solid rgba(128,128,128,0.2);"><img data-media-slot="image" src="${imageUri(kit, v.image)}" alt="${esc(v.altText || kit.config.brandName)}" style="width:100%;height:100%;${spotlightCss}display:block;"></div>`
      : '';
    slides = [
      [coverSurface, 'carousel-slide', `${headline(v.title, 'title')}${photoBlock}`],
      ['night', 'carousel-slide', `${headline('What changed')}<p class="lead" data-slot="problem">${esc(v.problem)}</p><p class="lead" data-slot="change" style="margin-top:20px;opacity:0.9;">${esc(v.change)}</p>`],
      ['cream', 'quote-card', `<div class="quote-panel"><div class="quote-mark">&ldquo;</div><blockquote class="quote-text" data-slot="quote">${esc(v.quote)}</blockquote><div class="quote-attribution"><div><div class="quote-author">${esc(agency)}</div></div></div></div>`],
      ['night', 'carousel-slide', `${headline(v.cta, 'cta')}<div class="action-row"><span class="cta-url" data-slot="link">${esc(v.link.replace(/^https?:\/\//, ''))}</span></div>`],
    ];
  } else {
    slides = [
      ['alabaster', 'carousel-slide', `${headline(v.title, 'title')}<p class="lead" data-slot="problem">${esc(v.problem)}</p>`],
      ['night', 'carousel-slide', `${headline('What changed')}<p class="lead" data-slot="change">${esc(v.change)}</p>`],
      ['cream', 'stat-hero', `<div class="stat-block"><div class="stat-figure"><span class="stat-value" data-slot="stat">${figure(v.stat)}</span></div><div class="stat-label" data-slot="statLabel">${esc(v.statLabel ?? '')}</div></div>`],
      ['alabaster', 'quote-card', `<div class="quote-panel"><div class="quote-mark">&ldquo;</div><blockquote class="quote-text" data-slot="quote">${esc(v.quote)}</blockquote><div class="quote-attribution"><div><div class="quote-author">${esc(agency)}</div></div></div></div>`],
      ['night', 'carousel-slide', `${headline(v.cta, 'cta')}<div class="action-row"><span class="cta-url" data-slot="link">${esc(v.link.replace(/^https?:\/\//, ''))}</span></div>`],
    ];
  }

  const html = slides.map(([surface, layout, body], i) => `
<section class="slide surface-${surface} layout-${layout}">
  <div class="bg-stage"><div class="bg-glow"></div><img class="bg-waves" src="${asset(kit, 'graphics/wave-lines.svg')}" alt=""></div>
  <header class="slide-header">${v.eyebrow ? `<div class="eyebrow" data-slot="eyebrow"><span class="eyebrow-dot"></span><span>${esc(v.eyebrow)}</span></div>` : '<div></div>'}<img class="header-logo" src="${logoFor(surface)}" alt="${esc(kit.config.logoAlt)}"></header>
  <div class="slide-content" data-content-box>${body}</div>
  <footer class="slide-footer"><span class="footer-concept"></span><span class="footer-counter">${i + 1} / ${slides.length}</span></footer>
</section>`).join('');
  return fill(template(kit, 'carousel').replace(/\{\{(TITLE|FONT_CSS|SLIDES_HTML)\}\}/g, (_, k: string) => `{{${k}}}`), {
    TITLE: esc(kit.config.brandName), FONT_CSS: fontCss(kit), SLIDES_HTML: html,
  });
};
