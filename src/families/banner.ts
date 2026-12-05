import { esc, fill, fontCss, imageUri, style, template, asset, type ToHtml } from './shared';

// Email header banner: one layout, text plus a required default image.
export const banner: ToHtml = ({ values: v }, spec, kit) => {
  const size = spec.size!;
  return fill(template(kit, 'banner'), {
    title: esc(kit.config.brandName), width: String(size.width), height: String(size.height), fontCss: fontCss(kit), styleCss: style(kit, 'post.css'),
    logoImg: `${asset(kit, 'logo.svg')}`, logoAlt: esc(kit.config.logoAlt), image: imageUri(kit, v.image), headline: esc(v.headline),
  });
};
