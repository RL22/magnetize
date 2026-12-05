import { asset, esc, figure, fill, fontCss, imageUri, style, template, type ToHtml } from './shared';

export const postCard: ToHtml = ({ values: v, agency }, spec, kit) => {
  const quote = spec.layout === 'quote';
  const size = spec.size!;
  const css = style(kit, 'post.css');
  const common = {
    width: String(size.width), height: String(size.height), fontCss: fontCss(kit), styleCss: css, title: esc(kit.config.brandName),
    layoutClass: `family-post layout-${spec.layout} style-cream`,
    artLayers: [['glow-top', 'layer-glow'], ['blob-back', 'layer-svg layer-blob-back'], ['blob-front', 'layer-svg layer-blob-front']]
      .map(([f, c]) => `<img class="${c}" src="${asset(kit, `graphics/${f}.svg`)}" alt="">`).join(''),
    logo: `<img class="post-logo" src="${asset(kit, 'logo.svg')}" alt="${esc(kit.config.logoAlt)}">`,
    disclaimer: '',
    stripLeft: '', stripRight: esc(agency),
  };
  if (!['stat', 'quote'].includes(spec.layout)) {
    // Fixed layouts that share one variable set: every slot the kit defines, empty unless the agent filled it.
    const vars: Record<string, string> = {
      title: esc(kit.config.brandName), width: String(size.width), height: String(size.height), fontCss: common.fontCss, styleCss: css,
      logoImg: asset(kit, 'logo.svg'), logoOnDark: asset(kit, 'logo-on-dark.svg'), logoAlt: esc(kit.config.logoAlt),
      stripLeft: '', stripRight: esc(agency), focus: 'center 30%', image: '',
    };
    for (const def of kit.families['post-card'].slots) vars[def.name] = def.kind === 'image' && v[def.name] ? imageUri(kit, v[def.name]) : esc(v[def.name] ?? '');
    return fill(template(kit, 'post-card', `${spec.layout}.html`), vars);
  }
  return quote
    ? fill(template(kit, 'post-card', 'quote.html'), { ...common, quote: esc(v.quote), attribution: esc(v.attribution), avatar: '', decorMark: '' })
    : fill(template(kit, 'post-card'), { ...common, siteBadge: '', owner: esc(v.owner), numeral: figure(v.stat), measure: esc(v.headline), sourceLine: '' });
};
