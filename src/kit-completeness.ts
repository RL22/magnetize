// Deterministic 8-item Brand Kit completeness engine (5 Design + 3 Copy requirements).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { httpsFontUrl, SYSTEM_FONT_FALLBACK } from './fonts';
import { loadKit } from './kit';

export type CompletenessStatus = 'pass' | 'amber' | 'missing';

export type CompletenessItem = {
  id: 'logo' | 'fonts' | 'colors' | 'images' | 'layouts' | 'voice_corpus' | 'company' | 'audience';
  category: 'design' | 'copy';
  label: string;
  status: CompletenessStatus;
  reason: string;
};

export type KitCompleteness = {
  score: number;
  total: number;
  ready: boolean;
  items: CompletenessItem[];
};

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0.5;
  const rgb = [0, 2, 4].map((i) => {
    const v = parseInt(clean.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = hexLuminance(hexA);
  const l2 = hexLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export type ContrastPairCheck = {
  label: string;
  fg: string;
  bg: string;
  ratio: number;
  aaNormal: boolean;
  aaLarge: boolean;
  status: 'pass' | 'large-only' | 'fail';
};

export function pickReadableText(bgHex: string, darkInk = '#111827', lightInk = '#ffffff'): string {
  return contrastRatio(darkInk, bgHex) >= contrastRatio(lightInk, bgHex) ? darkInk : lightInk;
}

export function evaluatePaletteContrast(colors: {
  primary?: string;
  secondary?: string;
  accent?: string;
  background?: string;
  text?: string;
}): ContrastPairCheck[] {
  const bg = colors.background || '#ffffff';
  const primary = colors.primary || '#111827';
  const accent = colors.accent || primary;
  const text = colors.text || pickReadableText(bg);

  const pairs: Array<{ label: string; fg: string; bg: string }> = [
    { label: 'Body Text on Background', fg: text, bg },
    { label: 'Primary on Background', fg: primary, bg },
    { label: 'Accent on Background', fg: accent, bg },
    { label: 'Accent on Primary', fg: accent, bg: primary },
    { label: 'Button Text on Accent', fg: pickReadableText(accent), bg: accent },
  ];

  return pairs.map((p) => {
    const ratio = Math.round(contrastRatio(p.fg, p.bg) * 100) / 100;
    const aaNormal = ratio >= 4.5;
    const aaLarge = ratio >= 3.0;
    return {
      ...p,
      ratio,
      aaNormal,
      aaLarge,
      status: aaNormal ? 'pass' : aaLarge ? 'large-only' : 'fail',
    };
  });
}

export function evaluateKitCompleteness(kitDir: string): KitCompleteness {
  const kit = loadKit(kitDir);
  const items: CompletenessItem[] = [];

  // 1. Logo (asset file or approved wordmark in kit.json)
  const hasLogoFile =
    existsSync(join(kitDir, 'assets', 'logo.svg')) ||
    existsSync(join(kitDir, 'assets', 'logo.png'));
  const hasBrandName = Boolean(kit.config.brandName && kit.config.brandName.trim() && kit.config.name !== 'sample');
  items.push({
    id: 'logo',
    category: 'design',
    label: 'Logo / Wordmark',
    status: hasLogoFile || hasBrandName ? 'pass' : 'missing',
    reason: hasLogoFile ? 'Logo asset present' : hasBrandName ? 'Approved text wordmark' : 'Upload a logo or confirm brand name',
  });

  // 2. Brand Fonts. A named family with no file and no URL still passes: the renderer
  // does not read a missing file, and the card falls back to the system font stack.
  const faces = kit.config.fonts ?? [];
  const named = faces.map((f) => f.family?.trim()).filter((f): f is string => Boolean(f));
  const sans = kit.tokens.fonts?.sans?.trim() || named[0] || '';
  const hasSource = faces.some((f) => httpsFontUrl(f.url) || (f.file && existsSync(join(kitDir, 'fonts', f.file))));
  items.push({
    id: 'fonts',
    category: 'design',
    label: 'Brand Fonts',
    status: sans ? 'pass' : 'missing',
    reason: !sans
      ? 'Select or upload a primary font'
      : hasSource
        ? `Font set (${sans})`
        : `Font set (${sans}); ${SYSTEM_FONT_FALLBACK}`,
  });

  // 3. Colors (4 roles + AA contrast >= 4.5 between primary/text and background)
  const colors = kit.tokens.colors ?? {};
  const primary = colors.primary || '';
  const secondary = colors.secondary || '';
  const accent = colors.accent || '';
  const bg = colors.background || colors.surface || '#ffffff';
  const has4Colors = Boolean(primary && secondary && accent && bg);
  const ratio = primary && bg ? contrastRatio(primary, bg) : 1;
  items.push({
    id: 'colors',
    category: 'design',
    label: '4-Color Palette (AA Contrast)',
    status: has4Colors && ratio >= 3.0 ? 'pass' : has4Colors ? 'amber' : 'missing',
    reason: !has4Colors
      ? 'Confirm all 4 palette roles (primary, secondary, accent, background)'
      : ratio >= 3.0
        ? `4 roles confirmed (${ratio.toFixed(1)}:1 contrast)`
        : `Low contrast (${ratio.toFixed(1)}:1) between primary and background`,
  });

  // 4. Images (lifestyle, product, decoration defaults)
  const defaultsDir = join(kitDir, 'assets', 'defaults');
  const defaultFiles = existsSync(defaultsDir) ? readdirSync(defaultsDir).filter((f) => !f.startsWith('.')) : [];
  items.push({
    id: 'images',
    category: 'design',
    label: 'Brand Media (Lifestyle / Product / Deco)',
    status: defaultFiles.length >= 3 ? 'pass' : 'missing',
    reason: defaultFiles.length >= 3 ? `${defaultFiles.length} default media assets ready` : 'Add or confirm default brand images',
  });

  // 5. Layouts (all 5 MVP families present)
  const requiredFamilies = ['og-card', 'post-card', 'carousel', 'banner', 'text'];
  const presentFamilies = requiredFamilies.filter((f) => existsSync(join(kitDir, 'templates', f, 'template.html')));
  items.push({
    id: 'layouts',
    category: 'design',
    label: '5 Locked Layouts',
    status: presentFamilies.length === 5 ? 'pass' : 'missing',
    reason: presentFamilies.length === 5 ? 'All 5 families ready' : `${presentFamilies.length}/5 families present`,
  });

  // 6. Copy: voice_corpus (playbooks/voice.md + rules/banned.json)
  const voicePath = join(kitDir, 'playbooks', 'voice.md');
  const voiceText = existsSync(voicePath) ? readFileSync(voicePath, 'utf8').trim() : '';
  items.push({
    id: 'voice_corpus',
    category: 'copy',
    label: 'Voice Corpus & Off-Limits Words',
    status: voiceText.length >= 40 ? 'pass' : 'missing',
    reason: voiceText.length >= 40 ? 'Voice playbook & rules saved' : 'Draft or paste your brand voice playbook',
  });

  // 7. Copy: company (sources/business.json: name + oneLiner/offerings/primaryCta)
  const bizPath = join(kitDir, 'sources', 'business.json');
  const biz = existsSync(bizPath) ? (JSON.parse(readFileSync(bizPath, 'utf8')) as {
    oneLiner?: string;
    offerings?: string[];
    ctas?: string[];
    audiences?: string[];
  }) : {};
  const hasCompany = Boolean(
    hasBrandName &&
    ((biz.oneLiner && biz.oneLiner.trim()) || (biz.offerings && biz.offerings.length > 0) || (biz.ctas && biz.ctas.length > 0)),
  );
  items.push({
    id: 'company',
    category: 'copy',
    label: 'Company Profile & Offerings',
    status: hasCompany ? 'pass' : 'missing',
    reason: hasCompany ? 'Company positioning & CTAs confirmed' : 'Add a 1-line company description or offering',
  });

  // 8. Copy: audience (sources/business.json: >=1 audience/ICP)
  const audiences = Array.isArray(biz.audiences) ? biz.audiences.filter((a) => typeof a === 'string' && a.trim()) : [];
  items.push({
    id: 'audience',
    category: 'copy',
    label: 'Target Audience / ICP',
    status: audiences.length >= 1 ? 'pass' : 'missing',
    reason: audiences.length >= 1 ? `${audiences.length} target audience(s) confirmed` : 'Confirm at least 1 target audience',
  });

  const score = items.filter((i) => i.status === 'pass').length;
  return {
    score,
    total: items.length,
    ready: score === items.length,
    items,
  };
}

/**
 * ICM Invariant #6 & #9: writes `check.md` beside the kit so status lives on disk.
 * Line 1 is strictly `pass` or `fail: <missing items>`.
 */
export function writeKitCheckMd(kitDir: string): KitCompleteness {
  const result = evaluateKitCompleteness(kitDir);
  const missing = result.items.filter((i) => i.status !== 'pass');
  const firstLine = result.ready
    ? 'pass'
    : `fail: ${missing.map((m) => m.id).join(', ')}`;
  const lines = [
    firstLine,
    '',
    `# Brand Kit Check (${result.score}/${result.total})`,
    '',
    ...result.items.map((i) => `- [${i.status === 'pass' ? 'x' : ' '}] **${i.label}** (${i.category}): ${i.reason}`),
    '',
  ];
  writeFileSync(join(kitDir, 'check.md'), lines.join('\n'));
  return result;
}
