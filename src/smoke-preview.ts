// Renders studio-grade, contrast-safe HTML template previews for Phase 1 onboarding.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { loadKit, sansFontFor } from './kit';
import { contrastRatio, pickReadableText } from './kit-completeness';

export const STUDIO_SMOKE_FAMILIES = ['og-card', 'post-card', 'banner', 'carousel'] as const;
export const SMOKE_FAMILIES = ['og-card', 'post-card', 'carousel', 'banner', 'text'] as const;
export type SmokeFamily = (typeof SMOKE_FAMILIES)[number];

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function loadDefaultImageDataUri(kitDir: string, preferPrefixes: string[]): string | null {
  const defaultsDir = join(kitDir, 'assets', 'defaults');
  if (!existsSync(defaultsDir)) return null;
  const entries = readdirSync(defaultsDir)
    .filter((f) => /\.(png|jpe?g|webp|svg|avif)$/i.test(f) && !/^client-logo/i.test(f))
    .map((name) => {
      try {
        const buf = readFileSync(join(defaultsDir, name));
        const ext = extname(name).toLowerCase().replace('.', '');
        const isRaster = ext !== 'svg';
        return { name, buf, ext, isRaster, size: buf.byteLength };
      } catch {
        return null;
      }
    })
    .filter((e): e is NonNullable<typeof e> => Boolean(e && e.size > 0 && e.size <= 1_500_000));

  if (!entries.length) return null;

  // Prefer high-res raster images (>= 12KB) over tiny icons or SVGs
  const pickFrom = (pool: typeof entries) => {
    for (const prefix of preferPrefixes) {
      const matches = pool
        .filter((e) => e.name.toLowerCase().startsWith(prefix))
        .sort((a, b) => b.size - a.size);
      if (matches.length) return matches[0];
    }
    return [...pool].sort((a, b) => b.size - a.size)[0];
  };

  const highResRaster = entries.filter((e) => e.isRaster && e.size >= 12_000);
  const anyRaster = entries.filter((e) => e.isRaster);
  const chosen = highResRaster.length
    ? pickFrom(highResRaster)
    : anyRaster.length
      ? pickFrom(anyRaster)
      : pickFrom(entries);

  if (!chosen) return null;
  const mime =
    chosen.ext === 'svg' ? 'image/svg+xml'
    : chosen.ext === 'jpg' || chosen.ext === 'jpeg' ? 'image/jpeg'
    : chosen.ext === 'webp' ? 'image/webp'
    : chosen.ext === 'avif' ? 'image/avif'
    : 'image/png';
  return `data:${mime};base64,${chosen.buf.toString('base64')}`;
}

function loadBusinessCopy(kitDir: string): { oneLiner: string; offering: string; cta: string } {
  const bizPath = join(kitDir, 'sources', 'business.json');
  if (!existsSync(bizPath)) return { oneLiner: '', offering: '', cta: 'Learn more' };
  try {
    const biz = JSON.parse(readFileSync(bizPath, 'utf8')) as {
      oneLiner?: string;
      offerings?: string[];
      ctas?: string[];
    };
    return {
      oneLiner: (biz.oneLiner || '').trim(),
      offering: Array.isArray(biz.offerings) && biz.offerings[0] ? String(biz.offerings[0]).trim() : '',
      cta: Array.isArray(biz.ctas) && biz.ctas[0] ? String(biz.ctas[0]).trim() : 'Learn more',
    };
  } catch {
    return { oneLiner: '', offering: '', cta: 'Learn more' };
  }
}

function safeAccentOn(accent: string, surface: string, fallback: string): string {
  return contrastRatio(accent, surface) >= 3.0 ? accent : fallback;
}

export function renderSmokePreview(kitDir: string, family: SmokeFamily): string {
  const kit = loadKit(kitDir);
  const brand = esc(kit.config.brandName || kit.config.name);
  const colors = kit.tokens.colors ?? {};
  const primary = colors.primary || '#1b1b1b';
  const secondary = colors.secondary || '#4fb3ee';
  const accent = colors.accent || primary;
  const bg = colors.background || colors.surface || '#ffffff';
  const ink = colors.text || pickReadableText(bg, '#111827', '#ffffff');
  const font = esc(sansFontFor(kit).family);
  const biz = loadBusinessCopy(kitDir);

  const headline = esc((biz.offering || `${brand}: Built for modern teams`).slice(0, 64));
  const subcopy = esc((biz.oneLiner || 'On-brand campaign assets generated directly from your approved visual system.').slice(0, 120));
  const cta = esc(biz.cta.slice(0, 26));

  // Ensure dark surface is truly dark for high-contrast editorial cards
  const darkSurface = contrastRatio('#ffffff', primary) >= 4.5 ? primary : '#1b1b1b';
  const darkInk = pickReadableText(darkSurface, '#111827', '#ffffff');
  const accentOnDark = safeAccentOn(accent, darkSurface, '#ffe148');
  const accentOnLight = safeAccentOn(accent, bg, primary);
  const ctaFg = pickReadableText(accent, '#111827', '#ffffff');
  const photo = loadDefaultImageDataUri(
    kitDir,
    family === 'banner' ? ['product', 'og-image', 'lifestyle'] : ['og-image', 'product', 'lifestyle'],
  );

  if (family === 'og-card') {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; font-family: "${font}", system-ui, sans-serif; background: ${esc(bg)}; color: ${esc(ink)}; }
  .frame { display: grid; grid-template-columns: 1.35fr 0.95fr; height: 100%; }
  .left { padding: 20px 22px; display: flex; flex-direction: column; justify-content: space-between; border-left: 5px solid ${esc(accent)}; }
  .eyebrow { display: inline-flex; align-items: center; gap: 6px; font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: ${esc(accentOnLight)}; }
  h1 { font-size: 19px; line-height: 1.15; letter-spacing: -0.025em; font-weight: 700; margin: 8px 0 6px; }
  p { font-size: 11.5px; line-height: 1.4; opacity: 0.8; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .foot { display: flex; align-items: center; justify-content: space-between; padding-top: 10px; border-top: 1px solid rgba(128,128,128,0.2); }
  .brand { font-size: 12px; font-weight: 700; letter-spacing: -0.01em; }
  .cta { background: ${esc(accent)}; color: ${esc(ctaFg)}; font-size: 10.5px; font-weight: 600; padding: 5px 10px; border-radius: 6px; }
  .right { position: relative; background: ${esc(darkSurface)}; overflow: hidden; display: flex; align-items: center; justify-content: center; padding: 14px; }
  .right img { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; border-radius: 8px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22); display: block; }
  .bars { display: flex; gap: 6px; align-items: flex-end; height: 70px; }
  .bar { width: 6px; border-radius: 3px; }
</style></head><body>
  <div class="frame">
    <div class="left">
      <div>
        <div class="eyebrow">OG Link Card · 1200×630</div>
        <h1>${headline}</h1>
        <p>${subcopy}</p>
      </div>
      <div class="foot">
        <span class="brand">${brand}</span>
        <span class="cta">${cta} →</span>
      </div>
    </div>
    <div class="right">
      ${photo ? `<img src="${photo}" alt="${brand}" />` : `<div class="bars">
        <div class="bar" style="height:40%;background:${esc(accentOnDark)}"></div>
        <div class="bar" style="height:75%;background:${esc(secondary)}"></div>
        <div class="bar" style="height:55%;background:${esc(accentOnDark)}"></div>
        <div class="bar" style="height:95%;background:${esc(secondary)}"></div>
        <div class="bar" style="height:65%;background:${esc(accentOnDark)}"></div>
      </div>`}
    </div>
  </div>
</body></html>`;
  }

  if (family === 'banner') {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; font-family: "${font}", system-ui, sans-serif; background: ${esc(darkSurface)}; color: ${esc(darkInk)}; }
  .wrap { height: 100%; padding: 20px 24px; display: flex; flex-direction: column; justify-content: space-between; background: radial-gradient(circle at 88% 18%, ${esc(secondary)}33 0%, transparent 52%); }
  .top { display: flex; justify-content: space-between; align-items: center; }
  .pill { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: ${esc(ctaFg)}; background: ${esc(accent)}; padding: 3px 8px; border-radius: 4px; }
  .brand { font-size: 12px; font-weight: 700; opacity: 0.9; }
  .mid { border-left: 4px solid ${esc(accentOnDark)}; padding-left: 14px; }
  h1 { font-size: 20px; line-height: 1.15; letter-spacing: -0.03em; font-weight: 700; margin-bottom: 6px; }
  p { font-size: 11.5px; line-height: 1.4; opacity: 0.82; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .foot { display: flex; justify-content: space-between; align-items: center; font-size: 10.5px; opacity: 0.78; }
</style></head><body>
  <div class="wrap">
    <div class="top"><span class="pill">Campaign Banner · 1600×900</span><span class="brand">${brand}</span></div>
    <div class="mid">
      <h1>${headline}</h1>
      <p>${subcopy}</p>
    </div>
    <div class="foot"><span>${font}</span><span>${cta} →</span></div>
  </div>
</body></html>`;
  }

  if (family === 'carousel') {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; font-family: "${font}", system-ui, sans-serif; background: ${esc(bg)}; color: ${esc(ink)}; }
  .wrap { height: 100%; padding: 20px 22px; display: flex; flex-direction: column; justify-content: space-between; border-top: 6px solid ${esc(accent)}; }
  .top { display: flex; justify-content: space-between; align-items: center; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
  .num { background: ${esc(darkSurface)}; color: ${esc(darkInk)}; padding: 3px 7px; border-radius: 4px; }
  h1 { font-size: 20px; line-height: 1.15; letter-spacing: -0.025em; font-weight: 700; margin: 10px 0 6px; }
  .rule { width: 42px; height: 4px; background: ${esc(accent)}; border-radius: 2px; margin-bottom: 8px; }
  p { font-size: 11.5px; line-height: 1.4; opacity: 0.82; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .foot { display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 600; padding-top: 8px; border-top: 1px solid rgba(128,128,128,0.2); }
</style></head><body>
  <div class="wrap">
    <div class="top"><span>Carousel Cover · 1080×1350</span><span class="num">01 / 04</span></div>
    <div>
      <div class="rule"></div>
      <h1>${headline}</h1>
      <p>${subcopy}</p>
    </div>
    <div class="foot"><span>${brand}</span><span>Swipe →</span></div>
  </div>
</body></html>`;
  }

  // post-card (and fallback text)
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; font-family: "${font}", system-ui, sans-serif; background: ${esc(bg)}; color: ${esc(ink)}; }
  .wrap { height: 100%; padding: 20px 22px; display: flex; flex-direction: column; justify-content: space-between; background: linear-gradient(135deg, ${esc(bg)} 62%, ${esc(accent)}26 100%); }
  .top { display: flex; justify-content: space-between; align-items: center; }
  .tag { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: ${esc(accentOnLight)}; }
  .dots { display: inline-flex; gap: 5px; }
  .dot { width: 10px; height: 10px; border-radius: 999px; border: 1px solid rgba(0,0,0,0.12); }
  h1 { font-size: 19px; line-height: 1.18; letter-spacing: -0.025em; font-weight: 700; margin: 8px 0 6px; }
  p { font-size: 11.5px; line-height: 1.4; opacity: 0.82; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .foot { display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 600; padding-top: 8px; border-top: 1px solid rgba(128,128,128,0.2); }
</style></head><body>
  <div class="wrap">
    <div class="top">
      <span class="tag">${family === 'text' ? 'Editorial Text Post' : 'Social Post Card · 1080×1080'}</span>
      <span class="dots">
        <span class="dot" style="background:${esc(primary)}"></span>
        <span class="dot" style="background:${esc(secondary)}"></span>
        <span class="dot" style="background:${esc(accent)}"></span>
      </span>
    </div>
    <div>
      <h1>${headline}</h1>
      <p>${subcopy}</p>
    </div>
    <div class="foot"><span>${brand}</span><span>${font}</span></div>
  </div>
</body></html>`;
}
