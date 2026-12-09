import { annotateTemplateSlots, asset, esc, figure, fill, fontCss, imageUri, mediaFillCss, resolveMediaPosition, style, template, type ToHtml } from './shared';
import { decideMediaFit } from '../media-fit';
import { surfaceCss } from '../surfaces';

export const postCard: ToHtml = ({ values: v, agency }, spec, kit) => {
  const quote = spec.layout === 'quote';
  const size = spec.size!;
  // `.style-<surface>` is inert without this: the kit ships no rules for it, so the surface
  // control used to re-render the card to identical pixels.
  const css = `${style(kit, 'post.css')}\n${surfaceCss(kit.tokens.colors ?? {})}`;
  const surface = v.surface || 'cream';
  const mediaPos = resolveMediaPosition(v, spec);
  // How the image sits in its frame: decided from the media role and the image's own shape, unless
  // the copy pins it. A hand-set focal point used to be the only control.
  //
  // The frame is the box the layout actually paints, not the card. Announcement's photo is
  // 936x590 at 1080x1350 and product-stat's device is 40% of the width: a 4:5 photo matches the
  // card but is nowhere near those boxes, so passing the card would crop it in the dangerous
  // direction. These numbers mirror the template CSS and move with it.
  const frame = ((): { width: number; height: number } | null => {
    const u = Math.min(size.width, size.height * 1.35) / 1080;
    const box = (width: number, height: number) => ({ width: Math.max(1, width), height: Math.max(1, height) });
    if (spec.layout === 'announcement') return box(size.width - 144 * u, size.height - 760 * u);
    if (spec.layout === 'product-stat') return box(size.width * 0.4, size.height - 300 * u);
    if (['photo-headline', 'before-after'].includes(spec.layout)) return box(size.width, size.height);
    return null;
  })();
  const media = decideMediaFit(kit, { values: v as Record<string, string>, image: v.image, frame });
  const common = {
    width: String(size.width), height: String(size.height), fontCss: fontCss(kit), styleCss: css, title: esc(kit.config.brandName),
    layoutClass: `family-post layout-${spec.layout} style-${esc(surface)}`,
    artLayers: [['glow-top', 'layer-glow'], ['blob-back', 'layer-svg layer-blob-back'], ['blob-front', 'layer-svg layer-blob-front']]
      .map(([f, c]) => `<img class="${c}" src="${asset(kit, `graphics/${f}.svg`)}" alt="">`).join(''),
    logo: `<img class="post-logo" src="${asset(kit, surface === 'night' ? 'logo-on-dark.svg' : 'logo.svg')}" alt="${esc(kit.config.logoAlt)}">`,
    disclaimer: '',
    stripLeft: '', stripRight: esc(agency),
  };
  if (!['stat', 'quote'].includes(spec.layout)) {
    // Fixed layouts that share one variable set: every slot the kit defines, empty unless the agent filled it.
    const vars: Record<string, string> = {
      title: esc(kit.config.brandName), width: String(size.width), height: String(size.height), fontCss: common.fontCss, styleCss: css,
      logoImg: asset(kit, 'logo.svg'), logoOnDark: asset(kit, 'logo-on-dark.svg'), logoAlt: esc(kit.config.logoAlt),
      stripLeft: '', stripRight: esc(agency), focus: media.position, fit: media.fit,
      // A dimmed echo of the same picture behind it: a contained image should not sit on bare card.
      fillCss: mediaFillCss(kit, v.image), image: '',
    };
    const textSlots: Record<string, string> = {};
    const mediaSlots: Record<string, string> = {};
    for (const def of kit.families['post-card'].slots) {
      if (def.kind === 'image') {
        vars[def.name] = v[def.name] ? imageUri(kit, v[def.name]) : '';
        mediaSlots[def.name] = def.name;
      } else {
        vars[def.name] = esc(v[def.name] ?? '');
        textSlots[def.name] = def.name;
      }
    }
    const tpl = annotateTemplateSlots(template(kit, 'post-card', `${spec.layout}.html`), textSlots, mediaSlots, media.position);
    return fill(tpl, vars);
  }
  const avatarPosCss = mediaPos ? `object-position:${mediaPos};` : '';
  const avatarHtml = v.avatar
    ? `<img class="quote-avatar" data-media-slot="avatar" src="${imageUri(kit, v.avatar)}" alt="" style="width:56px;height:56px;border-radius:999px;object-fit:cover;${avatarPosCss}flex-shrink:0;">`
    : '';
  return quote
    ? fill(
        annotateTemplateSlots(template(kit, 'post-card', 'quote.html'), { quote: 'quote', attribution: 'attribution' }),
        { ...common, quote: esc(v.quote), attribution: esc(v.attribution), avatar: avatarHtml, decorMark: '' },
      )
    : fill(
        annotateTemplateSlots(template(kit, 'post-card'), { owner: 'owner', numeral: 'stat', measure: 'headline' }),
        { ...common, siteBadge: '', owner: esc(v.owner), numeral: figure(v.stat), measure: esc(v.headline), sourceLine: '' },
      );
};
