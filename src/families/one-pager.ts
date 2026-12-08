import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { annotateTemplateSlots, asset, esc, figure, fill, fontCss, imageUri, resolveMediaPosition, template, type ToHtml } from './shared';

function renderLinesAsBullets(raw: string): string {
  const lines = raw.split(/\r?\n/).map((l) => l.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
  if (!lines.length) return '';
  return `<ul class="glance-list" data-slot="atAGlance">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
}

function renderBenefitBlocks(raw: string): string {
  const blocks = raw.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  if (!blocks.length) return '';
  const items = blocks.map((block) => {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 2) {
      return `<div class="benefit-item"><div class="benefit-title">${esc(lines[0])}</div><p class="body-copy">${esc(lines.slice(1).join(' '))}</p></div>`;
    }
    return `<div class="benefit-item"><p class="body-copy">${esc(lines[0])}</p></div>`;
  }).join('');
  return `<div class="benefits-list" data-slot="benefits">${items}</div>`;
}

export const onePager: ToHtml = ({ values: v, agency }, spec, kit) => {
  const size = spec.size ?? { width: 1275, height: 1650 };
  const logoSrc = asset(kit, existsSync(join(kit.dir, 'assets', 'logo.svg')) ? 'logo.svg' : 'logo.png');
  const mediaPos = resolveMediaPosition(v, spec);
  const posAttr = mediaPos ? ` style="object-position:${mediaPos};"` : '';
  const partnerHtml = v.partnerLogo
    ? `<span class="footer-divider" aria-hidden="true"></span><img class="partner-logo" data-media-slot="partnerLogo"${posAttr} src="${imageUri(kit, v.partnerLogo)}" alt="Partner logo">`
    : '';
  const metric2Html = v.metric2Value
    ? `<div class="metric-row"><div class="metric-num" data-slot="metric2Value">${figure(v.metric2Value)}</div><div class="metric-label" data-slot="metric2Label">${esc(v.metric2Label || '')}</div></div>`
    : '';
  const attribution = v.attribution || agency || '';

  const tpl = annotateTemplateSlots(template(kit, 'one-pager'), {
    headline: 'headline',
    subhead: 'subhead',
    metric1Value: 'metric1Value',
    metric1Label: 'metric1Label',
    quote: 'quote',
    attribution: 'attribution',
    challenges: 'challenges',
    solutions: 'solutions',
    ctaLabel: 'ctaLabel',
    ctaUrl: 'link',
  });

  return fill(tpl, {
    title: esc(kit.config.brandName),
    width: String(size.width),
    height: String(size.height),
    fontCss: fontCss(kit),
    headline: esc(v.headline || ''),
    subhead: esc(v.subhead || ''),
    atAGlanceHtml: renderLinesAsBullets(v.atAGlance || ''),
    metric1Value: figure(v.metric1Value || ''),
    metric1Label: esc(v.metric1Label || ''),
    metric2Html,
    quote: esc(v.quote || ''),
    attribution: attribution ? `&mdash; ${esc(attribution)}` : '',
    challenges: esc(v.challenges || ''),
    solutions: esc(v.solutions || ''),
    benefitsHtml: renderBenefitBlocks(v.benefits || ''),
    logoImg: `<img class="footer-logo" src="${logoSrc}" alt="${esc(kit.config.logoAlt)}">`,
    partnerHtml,
    ctaLabel: esc(v.ctaLabel || 'Learn more at'),
    ctaUrl: esc((v.link || kit.config.homeUrl).replace(/^https?:\/\//, '')),
  });
};
