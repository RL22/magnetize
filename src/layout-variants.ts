// Approved layout variants per family and deterministic plan.md layout patcher.

export type LayoutVariantOption = {
  id: string;
  label: string;
  description: string;
};

const LAYOUT_VARIANTS: Record<string, readonly LayoutVariantOption[]> = {
  'post-card': [
    {
      id: 'stat',
      label: 'Stat Hero',
      description: 'Single oversized KPI figure with headline and owner label',
    },
    {
      id: 'quote',
      label: 'Customer Quote',
      description: 'Pull-quote card with attribution and optional portrait avatar',
    },
    {
      id: 'photo-headline',
      label: 'Photo + Headline',
      description: 'Full-bleed lifestyle photo with gradient scrim and bold headline',
    },
    {
      id: 'stat-grid',
      label: '3-Stat Grid',
      description: 'Three KPI figures paired with labels under a single headline',
    },
    {
      id: 'before-after',
      label: 'Before & After',
      description: 'Two-panel problem vs. change contrast with proof stat badge',
    },
    {
      id: 'announcement',
      label: 'Announcement',
      description: 'High-impact news card with headline, subhead, photo, and supporters',
    },
    {
      id: 'event',
      label: 'Event Card',
      description: 'Event promo with headline, details row, and speakers',
    },
    {
      id: 'product-stat',
      label: 'Product + Stat',
      description: 'Split layout pairing a bold stat headline with a product screenshot',
    },
  ],
  'og-card': [
    {
      id: 'page',
      label: 'Editorial Page',
      description: 'Full-width editorial link preview (or optional brand stat panel)',
    },
    {
      id: 'story',
      label: 'Story + Stat',
      description: 'Split link preview with right-side KPI stat panel',
    },
    {
      id: 'photo-split',
      label: 'Photo Split',
      description: 'Split link preview with framed lifestyle photo',
    },
    {
      id: 'product-split',
      label: 'Product Split',
      description: 'Split link preview with padded product UI showcase',
    },
    {
      id: 'partner-lockup',
      label: 'Partner Lockup',
      description: 'Co-marketing [Brand] × [Partner] logo lockup',
    },
  ],
  banner: [
    {
      id: 'header',
      label: 'Email Header',
      description: 'Email header banner with right-side hero image',
    },
    {
      id: 'co-brand',
      label: 'Co-Brand Strip',
      description: 'Co-marketing [Brand] × [Partner] banner strip',
    },
    {
      id: 'product-strip',
      label: 'Product Strip',
      description: 'Wide product UI showcase banner',
    },
  ],
  carousel: [
    {
      id: 'story',
      label: 'Story Arc',
      description: '5-slide narrative carousel (Problem → Change → Stat → Quote → CTA)',
    },
    {
      id: 'product-walkthrough',
      label: 'Product Walkthrough',
      description: '4-slide product showcase carousel with framed UI screenshot',
    },
    {
      id: 'customer-spotlight',
      label: 'Customer Spotlight',
      description: '4-slide customer story carousel with photo cover and quote',
    },
  ],
  'one-pager': [
    {
      id: 'case-study',
      label: 'Case Study Sheet',
      description: 'Two-column hairline-ruled editorial case study sheet',
    },
  ],
  text: [
    {
      id: 'plain',
      label: 'Plain Post / Email',
      description: 'Freeform body copy for LinkedIn post or email',
    },
    {
      id: 'launch-release',
      label: 'Launch Release',
      description: 'Structured launch announcement with headline, summary, bullets, and CTA',
    },
    {
      id: 'changelog-digest',
      label: 'Changelog Digest',
      description: 'Structured release digest with tag, capability, details, and availability',
    },
    {
      id: 'case-study',
      label: 'Case Study Post',
      description: 'Structured customer story with hook, challenge, solution, stat, quote, and CTA',
    },
  ],
};

export function listLayoutVariants(family: string): LayoutVariantOption[] {
  const options = LAYOUT_VARIANTS[family];
  if (!options) return [];
  return options.map((opt) => ({ ...opt }));
}

const LAYOUT_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export function patchPlanLayout(planMd: string, jobId: string, newLayout: string): string {
  const layout = newLayout.trim();
  if (!LAYOUT_SLUG_RE.test(layout)) {
    throw new Error(`invalid layout "${newLayout}"`);
  }

  const indexMatch = /-(\d+)$/.exec(jobId.trim());
  const targetIndex = indexMatch ? Number.parseInt(indexMatch[1], 10) : 0;
  if (!Number.isInteger(targetIndex) || targetIndex < 1) {
    throw new Error(`job "${jobId}" not found in plan.md`);
  }

  const eol = planMd.includes('\r\n') ? '\r\n' : '\n';
  const lines = planMd.split(/\r?\n/);
  let assetIndex = 0;
  let patched = false;

  const out = lines.map((raw) => {
    const bulletMatch = /^(\s*-\s+)(.*)$/.exec(raw);
    if (!bulletMatch) return raw;

    const prefix = bulletMatch[1];
    const parts = bulletMatch[2].split('·').map((p) => p.trim());
    if (parts.length < 5) return raw;

    assetIndex += 1;
    if (assetIndex !== targetIndex) return raw;

    const family = parts[0];
    const allowed = LAYOUT_VARIANTS[family];
    if (allowed && !allowed.some((v) => v.id === layout)) {
      throw new Error(`layout "${layout}" is not supported for family "${family}"`);
    }

    parts[2] = layout;
    patched = true;
    return `${prefix}${parts.join(' · ')}`;
  });

  if (!patched) {
    throw new Error(`job "${jobId}" not found in plan.md`);
  }

  return out.join(eol);
}
