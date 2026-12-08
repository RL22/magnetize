// Pure inline guardrail evaluation, linked-set metadata, and variant unlinking
// for Magnetize's direct-manipulation review editor.

import { patchCopySlots } from './copy-patch';

export type SlotGuardrailStatus = 'ok' | 'warn' | 'error';

export type SlotGuardrailInput = {
  slotName: string;
  value: string;
  maxChars?: number;
  bannedWords?: string[];
  allowedUrls?: string[];
};

export type SlotGuardrailResult = {
  charCount: number;
  maxChars: number | null;
  remaining: number | null;
  isOverBudget: boolean;
  bannedHits: string[];
  urlBlocked: boolean;
  status: SlotGuardrailStatus;
};

export type LinkedSetAsset = {
  jobId: string;
  setName?: string | null;
  channel?: string;
  family?: string;
  title?: string;
};

export type LinkedSetInfo = {
  setName: string | null;
  linkedJobIds: string[];
  siblingCount: number;
  labels: string[];
};

export type UnlinkVariantSlotInput = {
  jobId: string;
  setName: string;
  slotName: string;
  value: string;
};

const PROVENANCE_TAG_RE = /\s*\[\[src:[^\]]*\]\]/g;
const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"')]+/gi;

function stripProvenanceTags(value: string): string {
  return value.replace(PROVENANCE_TAG_RE, '').trim();
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchBannedWord(text: string, word: string): boolean {
  const trimmed = word.trim();
  if (!trimmed) return false;
  const escaped = escapeRegExp(trimmed);
  const startsWord = /^[A-Za-z0-9]/.test(trimmed);
  const endsWord = /[A-Za-z0-9]$/.test(trimmed);
  const pattern = `${startsWord ? '\\b' : ''}${escaped}${endsWord ? '\\b' : ''}`;
  return new RegExp(pattern, 'i').test(text);
}

function matchAllowedUrl(candidate: string, allowed: string): boolean {
  try {
    const c = new URL(candidate);
    const a = new URL(allowed);
    const normHost = (h: string): string => h.replace(/^www\./i, '').toLowerCase();
    const normPath = (p: string): string => p.replace(/\/$/, '');
    if (
      c.protocol !== a.protocol ||
      normHost(c.hostname) !== normHost(a.hostname) ||
      normPath(c.pathname) !== normPath(a.pathname)
    ) {
      return false;
    }
    for (const key of c.searchParams.keys()) {
      if (!/^utm_[a-z0-9_]+$/i.test(key)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractUrls(text: string): string[] {
  const matches = text.match(URL_IN_TEXT_RE) ?? [];
  return matches.map((raw) => raw.replace(/[.,;:!?]+$/, ''));
}

export function evaluateSlotGuardrails(input: SlotGuardrailInput): SlotGuardrailResult {
  const cleanText = stripProvenanceTags(input.value ?? '');
  const charCount = cleanText.length;
  const maxChars =
    typeof input.maxChars === 'number' && Number.isFinite(input.maxChars) && input.maxChars > 0
      ? Math.floor(input.maxChars)
      : null;
  const remaining = maxChars !== null ? maxChars - charCount : null;
  const isOverBudget = maxChars !== null && charCount > maxChars;

  const bannedHits: string[] = [];
  const seenBanned = new Set<string>();
  for (const word of input.bannedWords ?? []) {
    const normalizedKey = word.trim().toLowerCase();
    if (!normalizedKey || seenBanned.has(normalizedKey)) continue;
    if (matchBannedWord(cleanText, word)) {
      seenBanned.add(normalizedKey);
      bannedHits.push(word.trim());
    }
  }

  let urlBlocked = false;
  if (input.allowedUrls !== undefined) {
    const urls = extractUrls(cleanText);
    if (urls.length > 0) {
      urlBlocked = urls.some(
        (candidate) => !input.allowedUrls!.some((allowed) => matchAllowedUrl(candidate, allowed)),
      );
    }
  }

  let status: SlotGuardrailStatus = 'ok';
  if (isOverBudget || bannedHits.length > 0 || urlBlocked) {
    status = 'error';
  } else if (
    maxChars !== null &&
    remaining !== null &&
    (charCount / maxChars >= 0.85 || remaining <= 5)
  ) {
    status = 'warn';
  }

  return {
    charCount,
    maxChars,
    remaining,
    isOverBudget,
    bannedHits,
    urlBlocked,
    status,
  };
}

function formatAssetLabel(asset: LinkedSetAsset): string {
  const title = asset.title?.trim();
  if (title) return title;
  const parts = [asset.channel?.trim(), asset.family?.trim()].filter(Boolean);
  return parts.length ? parts.join(' · ') : asset.jobId;
}

export function computeLinkedSetInfo(
  assets: Array<LinkedSetAsset>,
  targetJobId: string,
): LinkedSetInfo {
  const target = assets.find((a) => a.jobId === targetJobId);
  const setName = target?.setName?.trim() || null;
  if (!setName) {
    return { setName: null, linkedJobIds: [], siblingCount: 0, labels: [] };
  }

  const linked = assets.filter((a) => (a.setName?.trim() || null) === setName);
  const linkedJobIds = linked.map((a) => a.jobId);
  const siblingCount = Math.max(0, linkedJobIds.length - 1);
  const labels = linked.map(formatAssetLabel);

  return {
    setName,
    linkedJobIds,
    siblingCount,
    labels,
  };
}

export function unlinkVariantSlot(md: string, input: UnlinkVariantSlotInput): string {
  return patchCopySlots(md, {
    jobId: input.jobId,
    setName: input.setName,
    scope: 'variant',
    updates: {
      [input.slotName]: input.value,
    },
  });
}
