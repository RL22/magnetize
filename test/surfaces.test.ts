// The `surface` control must change pixels: the swatch label, the dot and the card all come
// from one palette, and the card CSS applies on `.style-<surface>`.
import { expect, test } from 'bun:test';
import { toHtml } from '../src/assemble';
import type { AssetSpec } from '../src/copy';
import { loadKit, SAMPLE_KIT_DIR, sizeFor } from '../src/kit';
import { contrastRatio } from '../src/kit-completeness';
import { mixHex, surfaceCss, surfacePalette } from '../src/surfaces';

const kit = loadKit(SAMPLE_KIT_DIR);
const colors = kit.tokens.colors ?? {};

test('the four surfaces resolve to four distinct, readable backgrounds', () => {
  const palette = surfacePalette(colors);
  expect(palette.map((s) => s.id)).toEqual(['cream', 'night', 'alabaster', 'white']);

  const hexes = palette.map((s) => s.color);
  expect(new Set(hexes).size).toBe(4);
  for (const hex of hexes) expect(hex).toMatch(/^#[0-9a-f]{6}$/);

  for (const s of palette) {
    // Every label states the colour the card actually renders.
    expect(s.label).toContain(s.color);
    expect(contrastRatio(s.ink, s.color)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(s.num, s.color)).toBeGreaterThanOrEqual(4.5);
  }
  const night = palette.find((s) => s.id === 'night')!;
  expect(night.dark).toBe(true);
  expect(night.ink).toBe('#f8fafc');
  // The old bug: "Brand Light" and "Clean White" both printed #ffffff.
  const light = palette.find((s) => s.id === 'alabaster')!;
  const white = palette.find((s) => s.id === 'white')!;
  expect(light.color).not.toBe(white.color);
});

test('mixHex walks toward the overlay without string hacks', () => {
  expect(mixHex('#ffffff', '#000000', 0)).toBe('#ffffff');
  expect(mixHex('#ffffff', '#000000', 1)).toBe('#000000');
  expect(mixHex('#ffffff', '#000000', 0.5)).toBe('#808080');
  expect(mixHex('not-a-hex', '#000000', 1)).toBe('#000000');
});

test('surfaceCss emits bare rules a kit template can splice inside its own <style>', () => {
  const css = surfaceCss(colors);
  const cream = surfacePalette(colors).find((s) => s.id === 'cream')!;
  expect(css).toContain(`.card.style-cream{--c-bg:${cream.color};`);
  // A nested <style> element would end the template's stylesheet early and print the rest as text.
  expect(css).not.toContain('<style');
});

test('a rendered post-card carries the surface rules and the night palette', () => {
  const spec: AssetSpec = {
    jobId: 's-1-claude-01', storyId: 's-1', agent: 'claude',
    family: 'post-card', channel: 'linkedin', layout: 'stat',
    size: sizeFor(kit.families['post-card'], 'stat', 'linkedin') ?? { width: 1080, height: 1350 },
    slots: {}, lines: {}, line: 1,
  };
  const html = toHtml(
    { values: { owner: 'Acme', stat: '27%', headline: 'Charting time fell', surface: 'night' }, agency: 'Acme' },
    spec,
    kit,
  );
  expect(html).toContain('style-night');
  expect(html).toContain('.card.style-night{--c-bg:#');
  expect(html).toContain('--c-ink:#f8fafc');
  expect(html).not.toContain('<style>\n.card.style-');
});