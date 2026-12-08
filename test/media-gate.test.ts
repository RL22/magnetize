import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MediaRole } from '../src/kit';
import {
  MEDIA_COUNTED_ROLES,
  MEDIA_MIN_BY_ROLE,
  MEDIA_MIN_TOTAL,
  evaluateMediaGate,
  mediaGateForKit,
} from '../src/media-gate';
import type { MediaAssetEntry } from '../src/media-manifest';

function makeAsset(role: MediaRole, index: number): MediaAssetEntry {
  return {
    key: `${role}-${index}`,
    file: `assets/defaults/${role}-${index}.png`,
    role,
    format: 'png',
    bytes: 40_000,
    width: 1200,
    height: 800,
    aspectRatio: 1.5,
    qualityScore: 0.9,
    animated: null,
  };
}

function library(counts: Partial<Record<MediaRole, number>>): MediaAssetEntry[] {
  const assets: MediaAssetEntry[] = [];
  for (const [role, count] of Object.entries(counts) as Array<[MediaRole, number]>) {
    for (let i = 1; i <= count; i++) assets.push(makeAsset(role, i));
  }
  return assets;
}

const MINIMUMS: Record<MediaRole, number> = {
  ...MEDIA_MIN_BY_ROLE,
  'og:image': 0,
};

test('empty library fails the gate with five deficits and a summary naming the 20 minimum', () => {
  const gate = evaluateMediaGate([]);
  expect(gate.ok).toBe(false);
  expect(gate.counted).toBe(0);
  expect(gate.total).toBe(0);
  expect(gate.refs).toBe(0);
  expect(gate.minTotal).toBe(MEDIA_MIN_TOTAL);
  expect(gate.roles).toHaveLength(MEDIA_COUNTED_ROLES.length);
  expect(gate.deficits).toHaveLength(5);
  expect(gate.deficits.map((d) => d.role)).toEqual([...MEDIA_COUNTED_ROLES]);
  expect(gate.deficits.map((d) => d.missing)).toEqual([6, 6, 4, 2, 2]);
  expect(gate.summary).toContain('/20');
  expect(gate.summary).toContain('0/20 slot-ready');
});

test('exactly the per-role minimums passes with no deficits', () => {
  const gate = evaluateMediaGate(library(MINIMUMS));
  expect(gate.ok).toBe(true);
  expect(gate.counted).toBe(20);
  expect(gate.total).toBe(20);
  expect(gate.refs).toBe(0);
  expect(gate.deficits).toEqual([]);
  expect(gate.roles.every((role) => role.met && role.missing === 0)).toBe(true);
  expect(gate.summary).toBe('20 slot-ready — every role met · 0 OG refs');
});

test('og:image assets feed refs only and never count toward the total', () => {
  const gate = evaluateMediaGate(library({ 'og:image': 10, product: 10 }));
  expect(gate.ok).toBe(false);
  expect(gate.refs).toBe(10);
  expect(gate.counted).toBe(10);
  expect(gate.total).toBe(20);
  const product = gate.roles.find((role) => role.role === 'product');
  expect(product).toEqual({ role: 'product', have: 10, need: 6, missing: 0, met: true });
  expect(gate.deficits.map((d) => d.role)).toEqual(['lifestyle', 'decoration', 'client.logo', 'employee.avatar']);
  expect(gate.summary).toBe('10/20 slot-ready — missing 6 lifestyle, 4 decoration, 2 client.logo, 2 employee.avatar · 10 OG refs');
});

test('an over-filled role does not rescue a library that is under 20 counted assets', () => {
  const gate = evaluateMediaGate(library({ product: 10, decoration: 5, lifestyle: 3 }));
  expect(gate.counted).toBe(18);
  expect(gate.ok).toBe(false);
  const product = gate.roles.find((role) => role.role === 'product');
  expect(product?.met).toBe(true);
  expect(product?.missing).toBe(0);
  const decoration = gate.roles.find((role) => role.role === 'decoration');
  expect(decoration?.met).toBe(true);
  expect(gate.deficits.map((d) => d.role)).toEqual(['lifestyle', 'client.logo', 'employee.avatar']);
  expect(gate.summary).toBe('18/20 slot-ready — missing 3 lifestyle, 2 client.logo, 2 employee.avatar · 0 OG refs');
});

test('summary names the short buckets and the ref count', () => {
  const gate = evaluateMediaGate(library({ product: 4, lifestyle: 4, decoration: 4, 'employee.avatar': 4, 'og:image': 4 }));
  expect(gate.counted).toBe(16);
  expect(gate.ok).toBe(false);
  expect(gate.refs).toBe(4);
  expect(gate.summary).toBe('16/20 slot-ready — missing 2 product, 2 lifestyle, 2 client.logo · 4 OG refs');

  const volumeOnly = evaluateMediaGate(library({ product: 2, lifestyle: 6, decoration: 12, 'client.logo': 2, 'employee.avatar': 2 }));
  expect(volumeOnly.counted).toBe(24);
  expect(volumeOnly.ok).toBe(false);
  expect(volumeOnly.summary).toBe('24 slot-ready — missing 4 product · 0 OG refs');
});

test('mediaGateForKit scores a kit dir from disk and tolerates a missing dir', () => {
  const kitDir = mkdtempSync(join(tmpdir(), 'mag-gate-'));
  try {
    expect(mediaGateForKit(join(kitDir, 'nope')).ok).toBe(false);
    expect(mediaGateForKit(join(kitDir, 'nope')).counted).toBe(0);

    const defaults = join(kitDir, 'assets', 'defaults');
    mkdirSync(defaults, { recursive: true });
    for (let i = 1; i <= 3; i++) writeFileSync(join(defaults, `product-${i}.png`), 'not-a-real-png');
    for (let i = 1; i <= 2; i++) writeFileSync(join(defaults, `og-image-${i}.png`), 'not-a-real-png');

    const gate = mediaGateForKit(kitDir);
    expect(gate.counted).toBe(3);
    expect(gate.total).toBe(5);
    expect(gate.refs).toBe(2);
    expect(gate.ok).toBe(false);
    expect(gate.roles.find((role) => role.role === 'product')).toEqual({
      role: 'product',
      have: 3,
      need: 6,
      missing: 3,
      met: false,
    });
  } finally {
    rmSync(kitDir, { recursive: true, force: true });
  }
});
