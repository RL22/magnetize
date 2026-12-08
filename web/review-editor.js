// Direct-manipulation inline editor for Magnetize's /review live iframe stage.
// Vanilla browser ESM + Basecoat UI classes (zero bundler).

const PROVENANCE_TAG_RE = /\s*\[\[src:[^\]]*\]\]/g;
const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"')]+/gi;

const FOCAL_POINTS = [
  { label: 'Top Left', value: '20% 20%' },
  { label: 'Top Center', value: '50% 20%' },
  { label: 'Top Right', value: '80% 20%' },
  { label: 'Center Left', value: '20% 50%' },
  { label: 'Center', value: '50% 50%' },
  { label: 'Center Right', value: '80% 50%' },
  { label: 'Bottom Left', value: '20% 80%' },
  { label: 'Bottom Center', value: '50% 80%' },
  { label: 'Bottom Right', value: '80% 80%' },
];

const DEFAULT_SURFACE_COLORS = {
  light: '#ffffff',
  paper: '#fafaf9',
  cream: '#f7f4ee',
  subtle: '#f4f4f5',
  dark: '#18181b',
  ink: '#111827',
  accent: '#2563eb',
  brand: '#18181b',
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

function escapeRegExp(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function evaluateInlineGuardrails({ value, maxChars, bannedWords = [], allowedUrls }) {
  const clean = String(value ?? '').replace(PROVENANCE_TAG_RE, '').trim();
  const charCount = clean.length;
  const limit = typeof maxChars === 'number' && Number.isFinite(maxChars) && maxChars > 0
    ? Math.floor(maxChars)
    : null;
  const remaining = limit !== null ? limit - charCount : null;
  const isOverBudget = limit !== null && charCount > limit;

  const bannedHits = [];
  const seen = new Set();
  for (const raw of bannedWords || []) {
    const word = String(raw || '').trim();
    const key = word.toLowerCase();
    if (!key || seen.has(key)) continue;
    const escaped = escapeRegExp(word);
    const startsWord = /^[A-Za-z0-9]/.test(word);
    const endsWord = /[A-Za-z0-9]$/.test(word);
    const re = new RegExp(`${startsWord ? '\\b' : ''}${escaped}${endsWord ? '\\b' : ''}`, 'i');
    if (re.test(clean)) {
      seen.add(key);
      bannedHits.push(word);
    }
  }

  let urlBlocked = false;
  if (Array.isArray(allowedUrls)) {
    const urls = (clean.match(URL_IN_TEXT_RE) || []).map((u) => u.replace(/[.,;:!?]+$/, ''));
    if (urls.length > 0) {
      urlBlocked = urls.some((candidate) => !allowedUrls.some((allowed) => matchAllowedUrl(candidate, allowed)));
    }
  }

  let status = 'ok';
  if (isOverBudget || bannedHits.length > 0 || urlBlocked) {
    status = 'error';
  } else if (limit !== null && remaining !== null && (charCount / limit >= 0.85 || remaining <= 5)) {
    status = 'warn';
  }

  return { charCount, maxChars: limit, remaining, isOverBudget, bannedHits, urlBlocked, status };
}

function matchAllowedUrl(candidate, allowed) {
  try {
    const c = new URL(candidate);
    const a = new URL(allowed);
    const normHost = (h) => h.replace(/^www\./i, '').toLowerCase();
    const normPath = (p) => p.replace(/\/$/, '');
    if (c.protocol !== a.protocol || normHost(c.hostname) !== normHost(a.hostname) || normPath(c.pathname) !== normPath(a.pathname)) {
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

function normalizeSlotDefs(asset) {
  const map = new Map();
  const rawDefs = asset?.slotDefs;
  if (Array.isArray(rawDefs)) {
    for (const d of rawDefs) {
      if (d && d.name) map.set(d.name, d);
    }
  } else if (rawDefs && typeof rawDefs === 'object') {
    for (const [name, d] of Object.entries(rawDefs)) {
      map.set(name, { name, ...(d || {}) });
    }
  }
  if (Array.isArray(asset?.slots)) {
    for (const s of asset.slots) {
      if (s && s.name && !map.has(s.name)) {
        map.set(s.name, s);
      } else if (s && s.name) {
        map.set(s.name, { ...s, ...map.get(s.name) });
      }
    }
  }
  return map;
}

function normalizeSurfaceOption(opt) {
  if (typeof opt === 'string') {
    const key = opt.trim();
    const lower = key.toLowerCase();
    return {
      id: key,
      label: key.charAt(0).toUpperCase() + key.slice(1),
      color: DEFAULT_SURFACE_COLORS[lower] || (key.startsWith('#') ? key : '#e4e4e7'),
    };
  }
  const id = String(opt?.id ?? opt?.name ?? opt?.value ?? '');
  return {
    id,
    label: String(opt?.label ?? id),
    color: String(opt?.color ?? opt?.bg ?? opt?.hex ?? DEFAULT_SURFACE_COLORS[id.toLowerCase()] ?? '#e4e4e7'),
  };
}

function normalizeLayoutOption(opt) {
  if (typeof opt === 'string') {
    const label = opt
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    return { id: opt, label: label || opt };
  }
  const id = String(opt?.id ?? opt?.name ?? opt?.value ?? '');
  return { id, label: String(opt?.label ?? id) };
}

function isMediaElement(el) {
  return el.hasAttribute('data-media-slot') || el.getAttribute('data-primitive') === 'MediaSlot';
}

function getMediaSlotName(el) {
  return el.getAttribute('data-media-slot') || el.getAttribute('data-slot') || 'image';
}

function checkElementOverflow(el) {
  if (!el) return false;
  return el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2;
}

function getIframeScale(stageEl, iframe) {
  const nativeW = Number(stageEl.dataset.w || iframe.offsetWidth || 1);
  const avail = stageEl.clientWidth || nativeW;
  if (!nativeW || !avail) return 1;
  return avail / nativeW;
}

function computeViewportRect(stageEl, iframe, el) {
  const stageRect = stageEl.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  const scale = getIframeScale(stageEl, iframe);
  return {
    left: stageRect.left + elRect.left * scale,
    top: stageRect.top + elRect.top * scale,
    width: elRect.width * scale,
    height: elRect.height * scale,
    bottom: stageRect.top + elRect.bottom * scale,
    right: stageRect.left + elRect.right * scale,
  };
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function resolveMediaThumbUrl(item, kitSlug) {
  if (item.url) return item.url;
  if (item.src) return item.src;
  const baseName = String(item.file || item.path || '').replace(/^assets\/defaults\//, '');
  const qs = new URLSearchParams();
  if (kitSlug) qs.set('kit', kitSlug);
  if (baseName) qs.set('file', baseName);
  if (item.bytes) qs.set('v', String(item.bytes));
  return `/api/media/file?${qs.toString()}`;
}

function resolveMediaPathValue(item) {
  if (item.key) return item.key.startsWith('default:') ? item.key : `default:${item.key}`;
  if (item.mediaPath) return item.mediaPath;
  if (item.file) {
    const base = String(item.file).replace(/^assets\/defaults\//, '');
    return `default:${base}`;
  }
  return String(item.path || item.url || item.src || '');
}

const mediaCache = new Map();

async function fetchMediaAssets(kitSlug, fallbackList) {
  if (Array.isArray(fallbackList)) return fallbackList;
  const cacheKey = kitSlug || '__default__';
  if (mediaCache.has(cacheKey)) return mediaCache.get(cacheKey);
  const qs = kitSlug ? `?kit=${encodeURIComponent(kitSlug)}` : '';
  const res = await fetch(`/api/media${qs}`);
  if (!res.ok) throw new Error(`Failed to load media (${res.status})`);
  const data = await res.json();
  const assets = Array.isArray(data?.assets) ? data.assets : Array.isArray(data) ? data : [];
  mediaCache.set(cacheKey, assets);
  return assets;
}

/**
 * Mounts direct-manipulation editing controls onto a `.live-iframe-stage`.
 *
 * @param {object} options
 * @param {HTMLElement} options.stageEl
 * @param {object} options.asset
 * @param {Array} [options.mediaList]
 * @param {Array} [options.surfaceOptions]
 * @param {Array} [options.layoutVariants]
 * @param {(slotName: string, value: string, scope: 'set' | 'variant') => void} [options.onSlotChange]
 * @param {(slotName: string, mediaPath: string, focalPoint: string) => void} [options.onMediaChange]
 * @param {(surface: string) => void} [options.onSurfaceChange]
 * @param {(layout: string) => void} [options.onLayoutChange]
 * @param {(slotName: string, mode: 'shorten' | 'punchier' | 'fix-warning', currentValue: string) => Promise<{ rewritten: string }>} [options.onMicroRewrite]
 * @param {(slotName: string, value: string) => void} [options.onUnlinkSlot]
 */
export function mountDirectEditor(options) {
  const {
    stageEl,
    asset = {},
    mediaList,
    onSlotChange,
    onMediaChange,
    onSurfaceChange,
    onLayoutChange,
    onMicroRewrite,
    onUnlinkSlot,
  } = options || {};

  if (!stageEl) {
    return { destroy() {}, refresh() {}, getScope: () => 'variant', setScope() {} };
  }

  const iframe = stageEl.querySelector('iframe');
  if (!iframe) {
    return { destroy() {}, refresh() {}, getScope: () => 'variant', setScope() {} };
  }

  const slotDefMap = normalizeSlotDefs(asset);
  const surfaceOptions = (options.surfaceOptions || asset.surfaceOptions || []).map(normalizeSurfaceOption).filter((o) => o.id);
  const layoutVariants = (options.layoutVariants || asset.layoutVariants || []).map(normalizeLayoutOption).filter((o) => o.id);
  const hasLinkedSet = Boolean(asset.setName && Number(asset.linkedSetCount) > 1);

  let currentScope = hasLinkedSet ? 'set' : 'variant';
  let currentSurface = asset.currentSurface || (surfaceOptions[0]?.id ?? '');
  let currentLayout = asset.currentLayout || asset.layout || '';
  let activeTextEl = null;
  let activeSlotName = '';
  let activeMediaEl = null;
  let activeMediaSlotName = '';
  let activeMediaPath = '';
  let activeFocalPoint = '50% 50%';
  let destroyed = false;

  const prevPointerEvents = iframe.style.pointerEvents;
  iframe.style.pointerEvents = 'auto';

  // Floating overlay root attached to document.body so stage overflow:hidden never clips it
  const overlayRoot = document.createElement('div');
  overlayRoot.className = 'mag-direct-editor-overlay';
  overlayRoot.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:60;';
  document.body.appendChild(overlayRoot);

  // Floating Guardrail + Micro-Rewrite Pill
  const textToolbar = document.createElement('div');
  textToolbar.setAttribute('role', 'toolbar');
  textToolbar.setAttribute('aria-label', 'Inline slot guardrails and micro-rewrite');
  textToolbar.className = 'hidden rounded-lg border bg-card text-foreground shadow-md px-2.5 py-1.5 flex flex-wrap items-center gap-2 text-xs';
  textToolbar.style.cssText = 'position:fixed;pointer-events:auto;max-width:min(92vw, 34rem);';
  overlayRoot.appendChild(textToolbar);

  // Floating Media & Focal-Point Popover
  const mediaPopover = document.createElement('div');
  mediaPopover.setAttribute('role', 'dialog');
  mediaPopover.setAttribute('aria-label', 'Swap media and focal point');
  mediaPopover.className = 'hidden card shadow-lg p-3 space-y-3 text-xs';
  mediaPopover.style.cssText = 'position:fixed;pointer-events:auto;width:min(92vw, 21rem);max-height:75vh;overflow-y:auto;';
  overlayRoot.appendChild(mediaPopover);

  // Control bar below the preview stage (Surface Swatches + Layout Switcher + Linked-Set Cascade Pill)
  let controlBar = null;
  const shouldRenderControlBar = surfaceOptions.length > 0 || layoutVariants.length > 0 || hasLinkedSet;
  if (shouldRenderControlBar) {
    controlBar = document.createElement('div');
    controlBar.className = 'mag-direct-controls flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/25 px-2.5 py-2 text-xs';
    stageEl.insertAdjacentElement('afterend', controlBar);
  }

  function renderControlBar() {
    if (!controlBar) return;
    const parts = [];

    if (surfaceOptions.length > 0) {
      const swatches = surfaceOptions.map((s) => {
        const active = s.id === currentSurface;
        return `
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${active ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100'}"
            data-surface-id="${esc(s.id)}"
            aria-pressed="${active ? 'true' : 'false'}"
          >
            <span class="inline-block w-3 h-3 rounded-full border border-black/15 shrink-0" style="background:${esc(s.color)};" aria-hidden="true"></span>
            <span>${esc(s.label)}</span>
          </button>
        `;
      }).join('');
      parts.push(`<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Brand surface"><span class="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Surface</span>${swatches}</div>`);
    }

    if (layoutVariants.length > 0) {
      const pills = layoutVariants.map((l) => {
        const active = l.id === currentLayout;
        return `
          <button
            type="button"
            class="step-pill text-[11px] py-0.5 px-2 ${active ? 'active' : ''}"
            data-layout-id="${esc(l.id)}"
            aria-pressed="${active ? 'true' : 'false'}"
          >${esc(l.label)}</button>
        `;
      }).join('');
      parts.push(`<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Layout variant"><span class="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mr-0.5">Layout</span>${pills}</div>`);
    }

    if (hasLinkedSet) {
      const linked = currentScope === 'set';
      parts.push(`
        <div class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] ${linked ? 'border-zinc-300 bg-white text-zinc-800' : 'border-amber-300 bg-amber-50 text-amber-900'}" data-linked-set-pill="true">
          <span class="font-medium">${linked ? `Syncs to ${Number(asset.linkedSetCount)} assets` : 'Unlinked · this variant only'}</span>
          <span aria-hidden="true" class="text-muted-foreground">·</span>
          <button type="button" class="underline font-semibold cursor-pointer bg-transparent border-0 p-0 text-inherit" data-toggle-unlink="true">${linked ? 'Unlink' : 'Relink'}</button>
        </div>
      `);
    }

    controlBar.innerHTML = parts.join('');

    controlBar.querySelectorAll('[data-surface-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.surfaceId;
        if (!next) return;
        currentSurface = next;
        renderControlBar();
        if (typeof onSurfaceChange === 'function') onSurfaceChange(next);
      });
    });

    controlBar.querySelectorAll('[data-layout-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.layoutId;
        if (!next || next === currentLayout) return;
        const previous = currentLayout;
        currentLayout = next;
        renderControlBar();
        if (typeof onLayoutChange !== 'function') return;
        // A refused switch (missing copy, blocked check) leaves the asset on its old layout, so the
        // pill must go back with it — otherwise the control bar claims a layout the preview is not.
        Promise.resolve(onLayoutChange(next))
          .then((result) => {
            if (result === false) {
              currentLayout = previous;
              renderControlBar();
            }
          })
          .catch(() => {
            currentLayout = previous;
            renderControlBar();
          });
      });
    });

    const unlinkBtn = controlBar.querySelector('[data-toggle-unlink]');
    if (unlinkBtn) {
      unlinkBtn.addEventListener('click', () => {
        if (currentScope === 'set') {
          currentScope = 'variant';
          renderControlBar();
          if (typeof onUnlinkSlot === 'function' && activeSlotName && activeTextEl) {
            onUnlinkSlot(activeSlotName, readElementText(activeTextEl));
          } else if (typeof onUnlinkSlot === 'function') {
            onUnlinkSlot(activeSlotName || '', activeTextEl ? readElementText(activeTextEl) : '');
          }
        } else {
          currentScope = 'set';
          renderControlBar();
        }
      });
    }
  }

  function readElementText(el) {
    return String(el?.innerText ?? el?.textContent ?? '').replace(/\r\n/g, '\n');
  }

  function positionFloatingBox(boxEl, anchorEl) {
    if (!anchorEl || boxEl.classList.contains('hidden')) return;
    const rect = computeViewportRect(stageEl, iframe, anchorEl);
    const boxRect = boxEl.getBoundingClientRect();
    const margin = 8;
    const desiredTop = rect.top - boxRect.height - margin;
    const top = desiredTop >= margin
      ? desiredTop
      : clamp(rect.bottom + margin, margin, Math.max(margin, window.innerHeight - boxRect.height - margin));
    const left = clamp(rect.left, margin, Math.max(margin, window.innerWidth - boxRect.width - margin));
    boxEl.style.top = `${Math.round(top)}px`;
    boxEl.style.left = `${Math.round(left)}px`;
  }

  function updateOverflowVisual(el) {
    if (!el) return false;
    const overflowing = checkElementOverflow(el);
    if (overflowing) {
      el.setAttribute('data-mag-overflow', 'true');
    } else {
      el.removeAttribute('data-mag-overflow');
    }
    return overflowing;
  }

  function renderTextToolbar() {
    if (!activeTextEl || !activeSlotName) {
      textToolbar.classList.add('hidden');
      return;
    }

    const def = slotDefMap.get(activeSlotName) || {};
    const maxChars = def.maxChars ?? def.maxLen ?? undefined;
    const value = readElementText(activeTextEl);
    const guard = evaluateInlineGuardrails({
      value,
      maxChars,
      bannedWords: asset.bannedWords || [],
      allowedUrls: asset.allowedUrls,
    });
    const overflowing = updateOverflowVisual(activeTextEl);

    const counterTone = guard.status === 'error'
      ? 'bg-red-50 border-red-300 text-red-900'
      : guard.status === 'warn'
        ? 'bg-amber-50 border-amber-300 text-amber-900'
        : 'bg-zinc-100 border-zinc-300 text-zinc-800';

    const counterLabel = guard.maxChars !== null
      ? `${guard.charCount} / ${guard.maxChars}`
      : `${guard.charCount} chars`;

    const badges = [
      `<span class="font-mono text-[10px] font-semibold text-muted-foreground">${esc(activeSlotName)}</span>`,
      `<span class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${counterTone}" data-guardrail-counter="true">${esc(counterLabel)}</span>`,
    ];

    if (overflowing) {
      badges.push('<span class="inline-flex items-center rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-900" data-overflow-badge="true">Overflow</span>');
    }
    if (guard.bannedHits.length > 0) {
      badges.push(`<span class="inline-flex items-center rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-900" data-banned-badge="true">Banned: ${esc(guard.bannedHits.join(', '))}</span>`);
    }
    if (guard.urlBlocked) {
      badges.push('<span class="inline-flex items-center rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-900">URL blocked</span>');
    }

    const rewriteActions = typeof onMicroRewrite === 'function'
      ? `
        <span aria-hidden="true" class="h-4 w-px bg-zinc-200"></span>
        <div class="inline-flex items-center gap-1" data-rewrite-group="true">
          <button type="button" class="btn-aa text-[11px] py-0.5 px-2 min-h-0 h-6" data-rewrite-mode="shorten">Shorten</button>
          <button type="button" class="btn-aa text-[11px] py-0.5 px-2 min-h-0 h-6" data-rewrite-mode="punchier">Punchier</button>
          <button type="button" class="btn-aa text-[11px] py-0.5 px-2 min-h-0 h-6" data-rewrite-mode="fix-warning">Fix warning</button>
        </div>
      `
      : '';

    textToolbar.innerHTML = `<div class="flex flex-wrap items-center gap-1.5">${badges.join('')}${rewriteActions}</div>`;
    textToolbar.classList.remove('hidden');

    textToolbar.querySelectorAll('[data-rewrite-mode]').forEach((btn) => {
      btn.addEventListener('mousedown', (ev) => ev.preventDefault());
      btn.addEventListener('click', async () => {
        if (!activeTextEl || !activeSlotName || typeof onMicroRewrite !== 'function') return;
        const mode = btn.dataset.rewriteMode;
        const allBtns = Array.from(textToolbar.querySelectorAll('[data-rewrite-mode]'));
        const origLabel = btn.textContent;
        allBtns.forEach((b) => { b.disabled = true; });
        btn.innerHTML = '<span class="busy-spinner" aria-hidden="true"></span>';
        try {
          const currentVal = readElementText(activeTextEl);
          const result = await onMicroRewrite(activeSlotName, mode, currentVal);
          if (destroyed || !activeTextEl) return;
          if (result && typeof result.rewritten === 'string') {
            activeTextEl.textContent = result.rewritten;
            if (typeof onSlotChange === 'function') {
              onSlotChange(activeSlotName, result.rewritten, currentScope);
            }
            renderTextToolbar();
          }
        } catch {
          // Restore button state without breaking inline editing
          if (!destroyed) {
            btn.textContent = origLabel;
            allBtns.forEach((b) => { b.disabled = false; });
          }
        }
      });
    });

    positionFloatingBox(textToolbar, activeTextEl);
  }

  function closeTextEditor() {
    if (activeTextEl) {
      activeTextEl.removeAttribute('data-mag-active');
      activeTextEl.contentEditable = 'false';
    }
    activeTextEl = null;
    activeSlotName = '';
    textToolbar.classList.add('hidden');
  }

  function closeMediaPopover() {
    if (activeMediaEl) {
      activeMediaEl.removeAttribute('data-mag-active');
    }
    activeMediaEl = null;
    activeMediaSlotName = '';
    mediaPopover.classList.add('hidden');
  }

  async function openMediaPopover(el) {
    closeTextEditor();
    activeMediaEl = el;
    activeMediaSlotName = getMediaSlotName(el);
    el.setAttribute('data-mag-active', 'true');

    const img = el.tagName === 'IMG' ? el : el.querySelector('img');
    activeFocalPoint = img?.style?.objectPosition || '50% 50%';
    activeMediaPath = img?.getAttribute('data-media-path') || img?.getAttribute('src') || '';

    mediaPopover.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="font-semibold text-xs">Media · <span class="font-mono text-[11px] text-muted-foreground">${esc(activeMediaSlotName)}</span></span>
        <button type="button" class="btn-aa text-[11px] py-0.5 px-2 min-h-0 h-6" data-close-media="true" aria-label="Close media picker">Close</button>
      </div>
      <div class="flex items-center gap-2 text-muted-foreground py-3" data-media-loading="true">
        <span class="busy-spinner" aria-hidden="true"></span>
        <span>Loading media library…</span>
      </div>
    `;
    mediaPopover.classList.remove('hidden');
    mediaPopover.querySelector('[data-close-media]')?.addEventListener('click', closeMediaPopover);
    positionFloatingBox(mediaPopover, el);

    let items = [];
    let loadErr = '';
    try {
      items = await fetchMediaAssets(asset.kit || '', mediaList);
    } catch (err) {
      loadErr = err && err.message ? err.message : 'Could not load media library';
    }
    if (destroyed || activeMediaEl !== el) return;

    const thumbsHtml = loadErr
      ? `<p class="text-destructive text-[11px]">${esc(loadErr)}</p>`
      : items.length
        ? `<div class="grid grid-cols-3 gap-1.5 max-h-44 overflow-y-auto pr-0.5">${items.map((item, idx) => {
            const thumbSrc = resolveMediaThumbUrl(item, asset.kit || '');
            const mediaPath = resolveMediaPathValue(item);
            const label = item.label || String(item.file || item.key || `Image ${idx + 1}`).replace(/^assets\/defaults\//, '');
            const selected = mediaPath === activeMediaPath;
            return `
              <button
                type="button"
                class="rounded border p-1 bg-muted/20 hover:border-zinc-900 transition-colors text-left cursor-pointer ${selected ? 'border-zinc-900 ring-1 ring-zinc-900' : 'border-zinc-200'}"
                data-media-thumb="true"
                data-media-src="${esc(thumbSrc)}"
                data-media-path="${esc(mediaPath)}"
                title="${esc(label)}"
              >
                <div class="aspect-square w-full overflow-hidden rounded bg-zinc-100">
                  <img src="${esc(thumbSrc)}" alt="${esc(label)}" class="w-full h-full object-cover" loading="lazy" />
                </div>
                <div class="truncate text-[10px] mt-1 text-muted-foreground">${esc(label)}</div>
              </button>
            `;
          }).join('')}</div>`
        : '<p class="text-[11px] text-muted-foreground">No media assets found in this brand kit.</p>';

    const focalGridHtml = `
      <div class="space-y-1.5 pt-2 border-t">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-semibold text-muted-foreground">Focal Point</span>
          <span class="font-mono text-[10px] text-muted-foreground" data-focal-readout="true">${esc(activeFocalPoint)}</span>
        </div>
        <div class="grid grid-cols-3 gap-1 w-28" role="group" aria-label="Image focal point">
          ${FOCAL_POINTS.map((fp) => {
            const active = activeFocalPoint === fp.value;
            return `
              <button
                type="button"
                class="h-7 rounded border text-[10px] flex items-center justify-center cursor-pointer transition-colors ${active ? 'bg-zinc-900 text-white border-zinc-900' : 'bg-white text-zinc-700 border-zinc-300 hover:bg-zinc-100'}"
                data-focal-point="${esc(fp.value)}"
                title="${esc(fp.label)} (${esc(fp.value)})"
                aria-label="${esc(fp.label)}"
                aria-pressed="${active ? 'true' : 'false'}"
              >•</button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    mediaPopover.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="font-semibold text-xs">Media · <span class="font-mono text-[11px] text-muted-foreground">${esc(activeMediaSlotName)}</span></span>
        <button type="button" class="btn-aa text-[11px] py-0.5 px-2 min-h-0 h-6" data-close-media="true" aria-label="Close media picker">Close</button>
      </div>
      ${thumbsHtml}
      ${focalGridHtml}
    `;

    mediaPopover.querySelector('[data-close-media]')?.addEventListener('click', closeMediaPopover);

    mediaPopover.querySelectorAll('[data-media-thumb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSrc = btn.dataset.mediaSrc || '';
        const nextPath = btn.dataset.mediaPath || '';
        activeMediaPath = nextPath;
        const targetImg = el.tagName === 'IMG' ? el : el.querySelector('img');
        if (targetImg && nextSrc) {
          targetImg.src = nextSrc;
          targetImg.setAttribute('data-media-path', nextPath);
          targetImg.style.objectPosition = activeFocalPoint;
        }
        mediaPopover.querySelectorAll('[data-media-thumb]').forEach((b) => {
          const isSel = b === btn;
          b.classList.toggle('border-zinc-900', isSel);
          b.classList.toggle('ring-1', isSel);
          b.classList.toggle('ring-zinc-900', isSel);
          b.classList.toggle('border-zinc-200', !isSel);
        });
        if (typeof onMediaChange === 'function') {
          onMediaChange(activeMediaSlotName, nextPath, activeFocalPoint);
        }
      });
    });

    mediaPopover.querySelectorAll('[data-focal-point]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fp = btn.dataset.focalPoint || '50% 50%';
        activeFocalPoint = fp;
        const targetImg = el.tagName === 'IMG' ? el : el.querySelector('img');
        if (targetImg) {
          targetImg.style.objectPosition = fp;
        }
        const readout = mediaPopover.querySelector('[data-focal-readout]');
        if (readout) readout.textContent = fp;
        mediaPopover.querySelectorAll('[data-focal-point]').forEach((b) => {
          const isSel = b === btn;
          b.setAttribute('aria-pressed', isSel ? 'true' : 'false');
          b.classList.toggle('bg-zinc-900', isSel);
          b.classList.toggle('text-white', isSel);
          b.classList.toggle('border-zinc-900', isSel);
          b.classList.toggle('bg-white', !isSel);
          b.classList.toggle('text-zinc-700', !isSel);
          b.classList.toggle('border-zinc-300', !isSel);
        });
        if (typeof onMediaChange === 'function') {
          onMediaChange(activeMediaSlotName, activeMediaPath, fp);
        }
      });
    });

    positionFloatingBox(mediaPopover, el);
  }

  function enablePlaintextEditable(el) {
    try {
      el.contentEditable = 'plaintext-only';
      if (el.contentEditable !== 'plaintext-only') {
        el.contentEditable = 'true';
      }
    } catch {
      el.contentEditable = 'true';
    }
  }

  function wireIframeDocument() {
    if (destroyed) return;
    let doc;
    try {
      doc = iframe.contentDocument;
    } catch {
      return;
    }
    if (!doc || !doc.body) return;

    // Inject scoped direct-manipulation affordance styles into the iframe document
    if (!doc.querySelector('style[data-mag-editor-style]')) {
      const style = doc.createElement('style');
      style.setAttribute('data-mag-editor-style', 'true');
      style.textContent = `
        [data-slot]:not([data-media-slot]):not([data-primitive="MediaSlot"]) {
          transition: outline-color 120ms ease, background-color 120ms ease;
          cursor: text;
        }
        [data-slot]:not([data-media-slot]):not([data-primitive="MediaSlot"]):hover {
          outline: 2px dashed rgba(24, 24, 27, 0.45);
          outline-offset: 2px;
        }
        [data-slot][data-mag-active="true"] {
          outline: 2px solid #18181b !important;
          outline-offset: 2px;
        }
        [data-slot][data-mag-overflow="true"] {
          outline: 2px dashed #dc2626 !important;
          outline-offset: 2px;
        }
        [data-media-slot], [data-primitive="MediaSlot"] {
          cursor: pointer;
          transition: outline-color 120ms ease;
        }
        [data-media-slot]:hover, [data-primitive="MediaSlot"]:hover {
          outline: 2px dashed #2563eb;
          outline-offset: 2px;
        }
        [data-media-slot][data-mag-active="true"], [data-primitive="MediaSlot"][data-mag-active="true"] {
          outline: 2px solid #2563eb !important;
          outline-offset: 2px;
        }
      `;
      (doc.head || doc.body).appendChild(style);
    }

    const slotEls = Array.from(doc.querySelectorAll('[data-slot], [data-media-slot], [data-primitive="MediaSlot"]'));
    const seen = new Set();

    for (const el of slotEls) {
      if (seen.has(el)) continue;
      seen.add(el);

      if (isMediaElement(el)) {
        el.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openMediaPopover(el);
        });
        continue;
      }

      const slotName = el.getAttribute('data-slot');
      if (!slotName) continue;
      const def = slotDefMap.get(slotName);
      if (def?.locked) continue;

      // Initial overflow check so overflowing slots are highlighted immediately
      updateOverflowVisual(el);

      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeMediaPopover();
        if (activeTextEl && activeTextEl !== el) {
          activeTextEl.removeAttribute('data-mag-active');
          activeTextEl.contentEditable = 'false';
        }
        activeTextEl = el;
        activeSlotName = slotName;
        el.setAttribute('data-mag-active', 'true');
        enablePlaintextEditable(el);
        el.focus();
        renderTextToolbar();
      });

      el.addEventListener('input', () => {
        const value = readElementText(el);
        renderTextToolbar();
        if (typeof onSlotChange === 'function') {
          onSlotChange(slotName, value, currentScope);
        }
      });

      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          el.blur();
          closeTextEditor();
        }
      });
    }

    doc.addEventListener('click', (ev) => {
      const target = ev.target;
      if (activeTextEl && target instanceof doc.defaultView.Node && !activeTextEl.contains(target)) {
        closeTextEditor();
      }
      if (activeMediaEl && target instanceof doc.defaultView.Node && !activeMediaEl.contains(target)) {
        closeMediaPopover();
      }
    });
  }

  function handleWindowReposition() {
    if (activeTextEl) positionFloatingBox(textToolbar, activeTextEl);
    if (activeMediaEl) positionFloatingBox(mediaPopover, activeMediaEl);
  }

  function handleOuterClick(ev) {
    const target = ev.target;
    if (!(target instanceof Node)) return;
    if (overlayRoot.contains(target) || stageEl.contains(target) || (controlBar && controlBar.contains(target))) {
      return;
    }
    closeTextEditor();
    closeMediaPopover();
  }

  function handleOuterKeydown(ev) {
    if (ev.key === 'Escape') {
      closeTextEditor();
      closeMediaPopover();
    }
  }

  iframe.addEventListener('load', wireIframeDocument);
  window.addEventListener('scroll', handleWindowReposition, true);
  window.addEventListener('resize', handleWindowReposition);
  document.addEventListener('click', handleOuterClick);
  document.addEventListener('keydown', handleOuterKeydown);

  renderControlBar();

  // If the iframe already loaded synchronously before mountDirectEditor ran
  try {
    if (iframe.contentDocument?.readyState === 'complete' && iframe.contentDocument.body?.children.length > 0) {
      wireIframeDocument();
    }
  } catch {}

  return {
    destroy() {
      destroyed = true;
      closeTextEditor();
      closeMediaPopover();
      iframe.removeEventListener('load', wireIframeDocument);
      window.removeEventListener('scroll', handleWindowReposition, true);
      window.removeEventListener('resize', handleWindowReposition);
      document.removeEventListener('click', handleOuterClick);
      document.removeEventListener('keydown', handleOuterKeydown);
      iframe.style.pointerEvents = prevPointerEvents;
      overlayRoot.remove();
      controlBar?.remove();
    },
    refresh() {
      wireIframeDocument();
      renderControlBar();
      handleWindowReposition();
    },
    getScope() {
      return currentScope;
    },
    setScope(nextScope) {
      if (nextScope === 'set' || nextScope === 'variant') {
        currentScope = nextScope;
        renderControlBar();
      }
    },
  };
}
