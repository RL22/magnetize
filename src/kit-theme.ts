// Synchronizes a brand kit's styles/post.css, theme.css, and wordmark SVGs from kit.json + tokens.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function escXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 128;
}

// theme.css carries one @font-face per shipped file plus body stacks that name the sans family.
// A @font-face family must be a single name (a stack is invalid CSS and the block is dropped), and
// the name has to be the one the src file actually belongs to.
function rewriteThemeFonts(
  css: string,
  stack: string,
  sansNames: Set<string>,
  familyByFile: Map<string, string>,
): string {
  return css
    .split(/(@font-face\s*\{[^}]*\})/g)
    .map((part, i) => {
      if (i % 2 === 1) {
        const file = part.match(/fonts\/([^")]+)/)?.[1];
        const family = file ? familyByFile.get(file) : undefined;
        return family ? part.replace(/font-family:\s*[^;]+;/, `font-family: "${family}";`) : part;
      }
      return part.replace(/font-family:\s*([^;{}]+);/g, (whole, value: string) => {
        if (/monospace/.test(value)) return whole;
        const first = value.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();
        return sansNames.has(first) ? `font-family: ${stack};` : whole;
      });
    })
    .join('');
}

function formatFontStack(raw: string): string {
  const families = raw
    .split(',')
    .map((f) => f.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)
    .map((f) => `"${f}"`);
  if (!families.length) families.push('"Inter"');
  return `${families.join(', ')}, ui-sans-serif, system-ui, -apple-system, sans-serif`;
}

function buildWordmarkSvg(brandName: string, font: string, fg: string, accent: string): string {
  const safeName = escXml(brandName);
  const safeFont = escXml(font);
  const width = Math.max(120, Math.min(360, brandName.length * 14 + 40));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="36" viewBox="0 0 ${width} 36" role="img" aria-label="${safeName}">
  <rect x="0" y="6" width="6" height="24" rx="3" fill="${escXml(accent)}" />
  <text x="16" y="25" font-family="${safeFont}, Inter, system-ui, -apple-system, sans-serif" font-size="20" font-weight="700" letter-spacing="-0.02em" fill="${escXml(fg)}">${safeName}</text>
</svg>\n`;
}

export function syncKitTheme(kitDir: string, opts: { writeLogos?: boolean } = {}): void {
  const kitPath = join(kitDir, 'kit.json');
  const tokensPath = join(kitDir, 'tokens.json');
  if (!existsSync(kitPath) || !existsSync(tokensPath)) return;

  const kit = JSON.parse(readFileSync(kitPath, 'utf8')) as {
    name?: string;
    brandName?: string;
    fonts?: Array<{ family?: string; file?: string; weight?: string }>;
  };
  const tokens = JSON.parse(readFileSync(tokensPath, 'utf8')) as {
    colors?: Record<string, string>;
    fonts?: { sans?: string };
  };

  const brandName = (kit.brandName || kit.name || 'Brand').trim();
  const colors = tokens.colors ?? {};
  const primary = colors.primary || colors['color-primary'] || colors.accent || '#2563eb';
  const secondary = colors.secondary || colors['color-secondary'] || '#1e293b';
  const accent = colors.accent || colors['color-accent'] || primary;
  const bg = colors.background || colors.surface || colors['color-base-100'] || '#ffffff';
  const darkCanvas = isDarkHex(bg);
  const ink = colors.text || (darkCanvas ? '#f7f8f8' : '#111827');
  const muted = darkCanvas ? '#9ca3af' : '#4b5563';
  // Only name a family the kit actually ships. Onboarding records the site's detected family in
  // tokens.fonts.sans but does not capture the font file, so naming it makes every card fall back
  // to whatever the machine has. The shipped family is embedded by fontCss and always renders.
  const shipped = (kit.fonts ?? []).map((f) => (f.family ?? '').trim()).filter(Boolean);
  const tracked = tokens.fonts?.sans?.trim() || '';
  const matched = tracked ? shipped.find((f) => f.toLowerCase() === tracked.toLowerCase()) : undefined;
  const sansFont = matched ?? shipped[0] ?? tracked ?? 'Inter';
  const fontFallbackNote = tracked && !matched && shipped[0]
    ? '/* detected brand font "' + tracked + '" is not embedded in fonts/; using shipped "' + shipped[0] + '" */\n'
    : '';
  const fontStack = formatFontStack(sansFont);

  // 1. Rewrite styles/post.css (the actual CSS vars consumed by post-card, og-card, carousel, banner)
  const stylesDir = join(kitDir, 'styles');
  mkdirSync(stylesDir, { recursive: true });
  const postCss = `/* Generated from tokens.json by Magnetize syncKitTheme */
${fontFallbackNote}:root {
  --c-bg: ${bg};
  --c-ink: ${ink};
  --c-accent: ${accent};
  --c-muted: ${muted};
  --c-num: ${ink};
  --c-shape-1: ${primary};
  --c-shape-2: ${secondary};
  --c-mesh: radial-gradient(at 85% 15%, ${accent}33 0%, transparent 55%), radial-gradient(at 15% 85%, ${primary}22 0%, transparent 55%);
  --font-sans: ${fontStack};
}
body, .card, .slide, .banner, .og, h1, h2, h3, p, .headline, .subhead, .stat, .quote, .caption, .body {
  font-family: var(--font-sans) !important;
}
body, .card, .slide, .banner, .og {
  background-color: var(--c-bg) !important;
  color: var(--c-ink) !important;
}
`;
  writeFileSync(join(stylesDir, 'post.css'), postCss);

  // 2. Sync theme.css variables as well
  const themePath = join(kitDir, 'theme.css');
  if (existsSync(themePath)) {
    let css = readFileSync(themePath, 'utf8');
    css = css
      .replace(/--color-primary:\s*[^;]+;/g, `--color-primary: ${primary};`)
      .replace(/--sample-purple-strong:\s*[^;]+;/g, `--sample-purple-strong: ${primary};`)
      .replace(/--color-secondary:\s*[^;]+;/g, `--color-secondary: ${secondary};`)
      .replace(/--color-accent:\s*[^;]+;/g, `--color-accent: ${accent};`)
      .replace(/--color-base-100:\s*[^;]+;/g, `--color-base-100: ${bg};`)
      .replace(/--color-base-content:\s*[^;]+;/g, `--color-base-content: ${ink};`);
    const familyByFile = new Map(
      (kit.fonts ?? [])
        .filter((f): f is { family: string; file: string } => Boolean(f.family && f.file))
        .map((f) => [f.file, f.family] as const),
    );
    const sansNames = new Set([tracked, 'Plus Jakarta Sans'].map((n) => n.toLowerCase()).filter(Boolean));
    css = rewriteThemeFonts(css, fontStack, sansNames, familyByFile);
    writeFileSync(themePath, css);
  }

  // 3. Replace sample dialed logos with downloaded brand logo.png (embedded) or clean wordmark SVG
  if (opts.writeLogos === false) return;
  const assetsDir = join(kitDir, 'assets');
  mkdirSync(assetsDir, { recursive: true });
  const logoLightPath = join(assetsDir, 'logo.svg');
  const logoDarkPath = join(assetsDir, 'logo-on-dark.svg');
  const logoPngPath = join(assetsDir, 'logo.png');
  const isSampleOrMissing = (p: string): boolean => !existsSync(p) || /dialed|role="img"/i.test(readFileSync(p, 'utf8'));

  if (existsSync(logoPngPath) && readFileSync(logoPngPath).byteLength > 200) {
    const b64 = readFileSync(logoPngPath).toString('base64');
    const embedded = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="36" viewBox="0 0 140 36" role="img" aria-label="${escXml(brandName)}"><image href="data:image/png;base64,${b64}" width="140" height="36" preserveAspectRatio="xMinYMid meet" /></svg>\n`;
    if (isSampleOrMissing(logoLightPath)) writeFileSync(logoLightPath, embedded);
    if (isSampleOrMissing(logoDarkPath)) writeFileSync(logoDarkPath, embedded);
  } else {
    if (isSampleOrMissing(logoLightPath)) {
      writeFileSync(logoLightPath, buildWordmarkSvg(brandName, sansFont, ink, accent));
    }
    if (isSampleOrMissing(logoDarkPath)) {
      writeFileSync(logoDarkPath, buildWordmarkSvg(brandName, sansFont, '#ffffff', accent));
    }
  }
}
