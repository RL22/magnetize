import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { KitConfig, Tokens } from './kit';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function replaceCssVar(css: string, name: string, value: string): string {
  const re = new RegExp(`(--${name}:\\s*)([^;]+)(;)`, 'g');
  return css.replace(re, `$1${value}$3`);
}

function buildWordmarkSvg(brandName: string, fontFamily: string, fill: string, accent: string): string {
  const safeName = escapeXml(brandName);
  const safeFont = escapeXml(fontFamily);
  const width = Math.max(168, Math.round(brandName.length * 14 + 36));
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 40" width="${width}" height="40">`,
    `<title>${safeName}</title>`,
    `<rect x="0" y="8" width="6" height="24" rx="3" fill="${escapeXml(accent)}"/>`,
    `<text x="16" y="28" font-family="'${safeFont}', 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" font-size="22" font-weight="800" letter-spacing="-0.5" fill="${escapeXml(fill)}">${safeName}</text>`,
    `</svg>\n`,
  ].join('');
}

export function syncKitTheme(kitDir: string): void {
  const kitPath = join(kitDir, 'kit.json');
  const tokensPath = join(kitDir, 'tokens.json');
  if (!existsSync(kitPath) || !existsSync(tokensPath)) return;

  const config = JSON.parse(readFileSync(kitPath, 'utf8')) as KitConfig;
  const tokens = JSON.parse(readFileSync(tokensPath, 'utf8')) as Tokens;
  const colors = tokens.colors ?? {};

  const primary = colors.primary || colors['color-primary'];
  const secondary = colors.secondary || colors['color-secondary'];
  const accent = colors.accent || colors['color-accent'];
  const background = colors.background || colors['color-base-100'];
  const text = colors.text || colors['color-base-content'];
  const sansFont = tokens.fonts?.sans?.trim() || 'Plus Jakarta Sans';

  const themePath = join(kitDir, 'theme.css');
  if (existsSync(themePath)) {
    let css = readFileSync(themePath, 'utf8');
    if (primary) {
      css = replaceCssVar(css, 'color-primary', primary);
      css = replaceCssVar(css, 'sample-purple-strong', primary);
    }
    if (secondary) css = replaceCssVar(css, 'color-secondary', secondary);
    if (accent) css = replaceCssVar(css, 'color-accent', accent);
    if (background) css = replaceCssVar(css, 'color-base-100', background);
    if (text) css = replaceCssVar(css, 'color-base-content', text);

    const fontStack = sansFont === 'Plus Jakarta Sans'
      ? '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif'
      : `"${sansFont}", "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif`;
    css = css.replace(
      /font-family:\s*"[^"]+",(?:\s*"Plus Jakarta Sans",)?\s*ui-sans-serif,\s*system-ui,\s*sans-serif;/g,
      `font-family: ${fontStack};`,
    );
    writeFileSync(themePath, css);
  }

  const brandName = config.brandName?.trim() || config.name || 'Brand';
  const logoPath = join(kitDir, 'assets', 'logo.svg');
  if (existsSync(logoPath) && /dialed/i.test(readFileSync(logoPath, 'utf8'))) {
    writeFileSync(logoPath, buildWordmarkSvg(brandName, sansFont, primary || '#10131f', primary || '#3b3bd0'));
  }

  const logoDarkPath = join(kitDir, 'assets', 'logo-on-dark.svg');
  if (existsSync(logoDarkPath) && /dialed/i.test(readFileSync(logoDarkPath, 'utf8'))) {
    writeFileSync(logoDarkPath, buildWordmarkSvg(brandName, sansFont, '#ffffff', accent || secondary || '#a3a3f5'));
  }
}
