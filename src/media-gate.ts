// Media readiness gate: counts slot-ready assets per role and explains the shortfall in one line.
import type { MediaRole } from './kit';
import { buildMediaManifest, type MediaAssetEntry } from './media-manifest';

export const MEDIA_MIN_TOTAL = 20;

export const MEDIA_COUNTED_ROLES = ['product', 'lifestyle', 'decoration', 'client.logo', 'employee.avatar'] as const;

export type CountedRole = (typeof MEDIA_COUNTED_ROLES)[number];

// og:image is captured as reference material for custom templates and is NEVER counted.
export const MEDIA_MIN_BY_ROLE: Record<CountedRole, number> = {
  product: 6,
  lifestyle: 6,
  decoration: 4,
  'client.logo': 2,
  'employee.avatar': 2,
};

export type MediaGateRole = { role: CountedRole; have: number; need: number; missing: number; met: boolean };

export type MediaGate = {
  ok: boolean; // counted >= MEDIA_MIN_TOTAL AND every counted role met
  counted: number;
  minTotal: number;
  total: number; // total = every manifest asset
  refs: number; // og:image assets, reported but not counted
  roles: MediaGateRole[];
  deficits: MediaGateRole[];
  summary: string; // e.g. "16/20 slot-ready — missing 2 product, 2 lifestyle · 4 OG refs"
};

function isCountedRole(role: MediaRole): role is CountedRole {
  return (MEDIA_COUNTED_ROLES as readonly MediaRole[]).includes(role);
}

/**
 * One short line: scored total over the minimum, the first two missing buckets, and the OG ref count.
 */
function summarize(counted: number, deficits: MediaGateRole[], refs: number): string {
  // "23/20 slot-ready" reads like a bug; once the volume floor is met, report the volume alone.
  const head = counted >= MEDIA_MIN_TOTAL ? `${counted} slot-ready` : `${counted}/${MEDIA_MIN_TOTAL} slot-ready`;
  const shown = deficits.map((deficit) => `${deficit.missing} ${deficit.role}`).join(', ');
  const gap = deficits.length > 0 ? `missing ${shown}` : 'every role met';
  return `${head} — ${gap} · ${refs} OG refs`;
}

/**
 * Scores a manifest's assets against the per-role minimums. Pure: same assets, same gate.
 */
export function evaluateMediaGate(assets: MediaAssetEntry[]): MediaGate {
  const have = new Map<CountedRole, number>();
  let refs = 0;

  for (const asset of assets) {
    if (asset.role === 'og:image') {
      refs += 1;
      continue;
    }
    if (!isCountedRole(asset.role)) continue;
    have.set(asset.role, (have.get(asset.role) ?? 0) + 1);
  }

  const roles: MediaGateRole[] = MEDIA_COUNTED_ROLES.map((role) => {
    const count = have.get(role) ?? 0;
    const need = MEDIA_MIN_BY_ROLE[role];
    return { role, have: count, need, missing: Math.max(0, need - count), met: count >= need };
  });

  const counted = roles.reduce((sum, role) => sum + role.have, 0);
  const deficits = roles.filter((role) => !role.met);

  return {
    ok: counted >= MEDIA_MIN_TOTAL && deficits.length === 0,
    counted,
    minTotal: MEDIA_MIN_TOTAL,
    total: assets.length,
    refs,
    roles,
    deficits,
    summary: summarize(counted, deficits, refs),
  };
}

/**
 * Reads a kit's manifest fresh from disk and evaluates it. A missing kit dir scores as empty, never throws.
 */
export function mediaGateForKit(kitDir: string): MediaGate {
  try {
    return evaluateMediaGate(buildMediaManifest(kitDir).assets);
  } catch {
    return evaluateMediaGate([]);
  }
}
