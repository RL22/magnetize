// One source of truth for the `surface` slot: the swatch label, the swatch dot and the
// rendered card all come from the same effective colour, so a pick can never look inert.
import { contrastRatio, pickReadableText } from './kit-completeness';

export type SurfaceSpec = {
  id: string;
  /** Reviewer-facing name, e.g. "Brand Tint". */
  name: string;
  /** Effective background, resolved to a hex (never a color-mix() the UI cannot show). */
  color: string;
  /** Label shown in the swatch and the quick-edit menu. */
  label: string;
  ink: string;
  num: string;
  accent: string;
  dark: boolean;
};

const SIX = /^#[0-9a-f]{6}$/i;
const safeHex = (value: unknown, fallback: string): string =>
  typeof value === 'string' && SIX.test(value.trim()) ? value.trim().toLowerCase() : fallback;

/** sRGB mix of `overlay` into `base` at `weight` (0..1), returned as a hex. */
export function mixHex(base: string, overlay: string, weight: number): string {
  const from = safeHex(base, '#ffffff');
  const to = safeHex(overlay, '#000000');
  const channel = (hex: string, index: number) => parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
  const mixed = [0, 1, 2].map((i) => Math.round(channel(from, i) * (1 - weight) + channel(to, i) * weight));
  return `#${mixed.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export function surfacePalette(colors: Record<string, string> = {}): SurfaceSpec[] {
  const primary = safeHex(colors.primary, '#18181b');
  const secondary = safeHex(colors.secondary, safeHex(colors.accent, primary));
  const accent = safeHex(colors.accent, primary);
  const lightBg = safeHex(colors.background, '#ffffff');
  const rawDark = safeHex(colors.darkBackground, contrastRatio('#ffffff', primary) >= 4.5 ? primary : '#10151b');
  const darkBg = contrastRatio('#ffffff', rawDark) >= 4.5 ? rawDark : '#10151b';

  const base: Array<{ id: string; name: string; color: string }> = [
    { id: 'cream', name: 'Brand Tint', color: mixHex('#ffffff', secondary, 0.14) },
    { id: 'night', name: 'Brand Dark', color: darkBg },
    { id: 'alabaster', name: 'Brand Light', color: mixHex(lightBg, primary, 0.05) },
    { id: 'white', name: 'Clean White', color: '#ffffff' },
  ];

  return base.map((entry) => {
    const dark = contrastRatio('#ffffff', entry.color) >= 4.5;
    return {
      ...entry,
      label: `${entry.name} (${entry.color})`,
      dark,
      ink: dark ? '#f8fafc' : pickReadableText(entry.color, '#111827', '#ffffff'),
      num: dark ? '#f8fafc' : '#111827',
      accent: dark && contrastRatio(accent, entry.color) < 3.5 ? '#f8fafc' : accent,
    };
  });
}

/**
 * Rules that make `style-<surface>` on a card resolve to the swatch colour.
 * Bare declarations only: callers splice this inside the kit template's `<style>` block,
 * so wrapping it in its own <style> element would nest tags and print the rest of the
 * stylesheet as text.
 */
export function surfaceCss(colors: Record<string, string> = {}): string {
  return surfacePalette(colors)
    .map(
      (s) =>
        `.card.style-${s.id}{--c-bg:${s.color};--c-ink:${s.ink};--c-num:${s.num};--c-accent:${s.accent};}`,
    )
    .join('\n');
}