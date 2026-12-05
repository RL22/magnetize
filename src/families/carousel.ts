import { asset, esc, figure, fill, fontCss, template, type ToHtml } from './shared';

export const carousel: ToHtml = ({ values: v, agency }, spec, kit) => {
  const headline = (t: string) => `<h1 class="headline">${esc(t)}</h1>`;
  const slides: [string, string, string][] = [
    ['alabaster', 'carousel-slide', `${headline(v.title)}<p class="lead">${esc(v.problem)}</p>`],
    ['night', 'carousel-slide', `${headline('What changed')}<p class="lead">${esc(v.change)}</p>`],
    ['cream', 'stat-hero', `<div class="stat-block"><div class="stat-figure"><span class="stat-value">${figure(v.stat)}</span></div><div class="stat-label">${esc(v.statLabel ?? '')}</div></div>`],
    ['alabaster', 'quote-card', `<div class="quote-panel"><div class="quote-mark">&ldquo;</div><blockquote class="quote-text">${esc(v.quote)}</blockquote><div class="quote-attribution"><div><div class="quote-author">${esc(agency)}</div></div></div></div>`],
    ['night', 'carousel-slide', `${headline(v.cta)}<div class="action-row"><span class="cta-url">${esc(v.link.replace(/^https?:\/\//, ''))}</span></div>`],
  ];
  const html = slides.map(([surface, layout, body], i) => `
<section class="slide surface-${surface} layout-${layout}">
  <div class="bg-stage"><div class="bg-glow"></div><img class="bg-waves" src="${asset(kit, 'graphics/wave-lines.svg')}" alt=""></div>
  <header class="slide-header">${v.eyebrow ? `<div class="eyebrow"><span class="eyebrow-dot"></span><span>${esc(v.eyebrow)}</span></div>` : '<div></div>'}<img class="header-logo" src="${asset(kit, surface === 'night' ? 'logo-on-dark.svg' : 'logo.svg')}" alt="${esc(kit.config.logoAlt)}"></header>
  <div class="slide-content" data-content-box>${body}</div>
  <footer class="slide-footer"><span class="footer-concept"></span><span class="footer-counter">${i + 1} / ${slides.length}</span></footer>
</section>`).join('');
  return fill(template(kit, 'carousel').replace(/\{\{(TITLE|FONT_CSS|SLIDES_HTML)\}\}/g, (_, k: string) => `{{${k}}}`), {
    TITLE: esc(kit.config.brandName), FONT_CSS: fontCss(kit), SLIDES_HTML: html,
  });
};
