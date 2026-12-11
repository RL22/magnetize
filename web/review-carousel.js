// Vanilla browser ESM module for the Carousel Filmstrip & Slide Operations UI in /review.
// Renders clickable mini-slide thumbnails, HTML5 drag-and-drop reordering, Duplicate/Delete hover actions,
// + Add Slide button, and full keyboard accessibility (ArrowLeft / ArrowRight / Home / End).

const STYLE_ID = 'magnetize-carousel-filmstrip-styles';

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .mag-filmstrip {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 0.5rem;
      overflow-x: hidden;
      overflow-y: auto;
      height: 100%;
      max-height: 100%;
      padding: 0.15rem 0.15rem 0.4rem;
      scrollbar-width: thin;
    }
    .mag-filmstrip-item {
      position: relative;
      flex: 0 0 auto;
      width: 88px;
      border-radius: 0.5rem;
      border: 1.5px solid var(--aa-border, #d4d4d8);
      background: var(--aa-surface, #ffffff);
      transition: border-color 140ms ease, box-shadow 140ms ease, transform 140ms ease, opacity 140ms ease;
      user-select: none;
    }
    .mag-filmstrip-item:hover {
      border-color: #71717a;
    }
    .mag-filmstrip-item[data-active="true"] {
      border-color: var(--aa-ink, #18181b);
      box-shadow: 0 0 0 2px rgba(24, 24, 27, 0.16);
    }
    .mag-filmstrip-item.is-dragging {
      opacity: 0.45;
      transform: scale(0.96);
    }
    .mag-filmstrip-item.is-drop-before {
      box-shadow: -3px 0 0 0 var(--aa-ink, #18181b);
    }
    .mag-filmstrip-item.is-drop-after {
      box-shadow: 3px 0 0 0 var(--aa-ink, #18181b);
    }
    .mag-filmstrip-select {
      display: flex;
      flex-direction: column;
      width: 100%;
      padding: 0;
      border: 0;
      background: transparent;
      cursor: pointer;
      text-align: left;
      border-radius: 0.42rem;
      overflow: hidden;
    }
    .mag-filmstrip-select:focus-visible {
      outline: 2px solid var(--aa-ink, #18181b);
      outline-offset: 2px;
    }
    .mag-filmstrip-thumb {
      position: relative;
      width: 85px;
      height: 106px;
      overflow: hidden;
      background: var(--aa-subtle, #f4f4f5);
      border-bottom: 1px solid var(--aa-border, #d4d4d8);
    }
    .mag-filmstrip-thumb iframe {
      position: absolute;
      top: 0;
      left: 0;
      width: 1080px;
      height: 1350px;
      border: 0;
      transform: scale(0.0787);
      transform-origin: top left;
      pointer-events: none;
      display: block;
    }
    .mag-filmstrip-fallback {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      font-size: 0.72rem;
      font-weight: 600;
      color: var(--aa-muted, #52525b);
    }
    .mag-filmstrip-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.25rem 0.4rem;
      font-size: 0.7rem;
      font-weight: 600;
      color: var(--aa-ink, #18181b);
      background: var(--aa-surface, #ffffff);
    }
    .mag-filmstrip-drag-hint {
      color: var(--aa-muted, #52525b);
      font-size: 0.68rem;
      letter-spacing: -1px;
      cursor: grab;
    }
    .mag-filmstrip-item:active .mag-filmstrip-drag-hint {
      cursor: grabbing;
    }
    .mag-filmstrip-actions {
      position: absolute;
      top: 0.25rem;
      right: 0.25rem;
      display: flex;
      gap: 0.2rem;
      opacity: 0;
      pointer-events: none;
      transition: opacity 120ms ease;
      z-index: 2;
    }
    .mag-filmstrip-item:hover .mag-filmstrip-actions,
    .mag-filmstrip-item:focus-within .mag-filmstrip-actions {
      opacity: 1;
      pointer-events: auto;
    }
    .mag-filmstrip-act-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.45rem;
      height: 1.45rem;
      border-radius: 0.35rem;
      border: 1px solid var(--aa-border, #d4d4d8);
      background: rgba(255, 255, 255, 0.94);
      color: var(--aa-ink, #18181b);
      font-size: 0.72rem;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      padding: 0;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }
    .mag-filmstrip-act-btn:hover:not(:disabled) {
      background: var(--aa-subtle, #f4f4f5);
      border-color: #71717a;
    }
    .mag-filmstrip-act-btn.is-danger:hover:not(:disabled) {
      background: #fef2f2;
      border-color: #fca5a5;
      color: #b91c1c;
    }
    .mag-filmstrip-act-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .mag-filmstrip-add {
      flex: 0 0 auto;
      width: 88px;
      min-height: 132px;
      border-radius: 0.5rem;
      border: 1.5px dashed var(--aa-border, #d4d4d8);
      background: var(--aa-subtle, #f4f4f5);
      color: var(--aa-ink, #18181b);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.25rem;
      font-size: 0.72rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0.5rem;
      transition: background 140ms ease, border-color 140ms ease;
    }
    .mag-filmstrip-add:hover:not(:disabled) {
      background: #e4e4e7;
      border-color: #71717a;
    }
    .mag-filmstrip-add-plus {
      font-size: 1.15rem;
      line-height: 1;
      font-weight: 700;
    }
    @media (pointer: coarse) {
      .mag-filmstrip-actions {
        opacity: 1;
        pointer-events: auto;
      }
      .mag-filmstrip-act-btn {
        width: 1.85rem;
        height: 1.85rem;
      }
    }
  `;
  document.head.appendChild(style);
}

/**
 * Mounts an interactive carousel slide filmstrip with drag-and-drop reordering,
 * Duplicate/Delete hover actions, + Add Slide button, and keyboard navigation.
 *
 * @param {{
 *   containerEl: HTMLElement,
 *   viewerEl?: HTMLElement | null,
 *   jobId: string,
 *   hash?: string,
 *   storyId?: string,
 *   totalSlides: number,
 *   activeSlide?: number,
 *   onSelectSlide?: (slideNum: number) => void,
 *   onSlideAction?: (action: 'reorder' | 'duplicate' | 'add' | 'delete', payload: Record<string, unknown>) => void
 * }} options
 */
export function mountCarouselFilmstrip(options) {
  if (!options || !options.containerEl) {
    throw new Error('mountCarouselFilmstrip requires options.containerEl');
  }

  ensureStyles();

  let state = {
    containerEl: options.containerEl,
    viewerEl: options.viewerEl || null,
    jobId: String(options.jobId || ''),
    hash: String(options.hash || ''),
    storyId: String(options.storyId || ''),
    totalSlides: Math.max(1, Number(options.totalSlides || 1)),
    activeSlide: Math.max(1, Math.min(Math.max(1, Number(options.totalSlides || 1)), Number(options.activeSlide || 1))),
    onSelectSlide: typeof options.onSelectSlide === 'function' ? options.onSelectSlide : null,
    onSlideAction: typeof options.onSlideAction === 'function' ? options.onSlideAction : null,
  };

  let dragFromIndex = null;

  const stripEl = document.createElement('div');
  stripEl.className = 'mag-filmstrip';
  stripEl.setAttribute('role', 'group');
  stripEl.setAttribute('aria-label', 'Carousel slides filmstrip');

  function syncViewer(slideNum) {
    const viewer = state.viewerEl;
    if (!viewer) return;
    const clamped = Math.max(1, Math.min(state.totalSlides, slideNum));
    viewer.dataset.slide = String(clamped);
    const frame = viewer.querySelector('.carousel-img');
    if (frame && state.jobId && state.hash) {
      frame.src = `/api/jobs/${encodeURIComponent(state.jobId)}/html/${encodeURIComponent(state.hash)}/slide/${clamped}`;
    }
    const counter = viewer.querySelector('.carousel-counter');
    if (counter) counter.textContent = `Slide ${clamped} of ${state.totalSlides}`;
    const prevBtn = viewer.querySelector('.carousel-prev');
    if (prevBtn) prevBtn.disabled = clamped <= 1;
    const nextBtn = viewer.querySelector('.carousel-next');
    if (nextBtn) nextBtn.disabled = clamped >= state.totalSlides;
    viewer.querySelectorAll('.slide-dot').forEach((dot) => {
      const isCurrent = Number(dot.dataset.slideTarget) === clamped;
      dot.setAttribute('aria-current', isCurrent ? 'true' : 'false');
    });
  }

  function updateActiveVisuals(focusActive = false) {
    const items = stripEl.querySelectorAll('.mag-filmstrip-item');
    items.forEach((item) => {
      const slideNum = Number(item.dataset.slideNum);
      const isActive = slideNum === state.activeSlide;
      item.dataset.active = isActive ? 'true' : 'false';
      const btn = item.querySelector('.mag-filmstrip-select');
      if (btn) {
        btn.setAttribute('aria-current', isActive ? 'true' : 'false');
        btn.tabIndex = isActive ? 0 : -1;
        if (isActive && focusActive) {
          btn.focus();
          if (typeof item.scrollIntoView === 'function') {
            item.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
          }
        }
      }
    });
  }

  function selectSlide(slideNum, { notify = true, focus = false } = {}) {
    const clamped = Math.max(1, Math.min(state.totalSlides, Number(slideNum || 1)));
    state.activeSlide = clamped;
    updateActiveVisuals(focus);
    syncViewer(clamped);
    if (notify && state.onSelectSlide) {
      state.onSelectSlide(clamped);
    }
  }

  function clearDropIndicators() {
    stripEl.querySelectorAll('.mag-filmstrip-item').forEach((el) => {
      el.classList.remove('is-drop-before', 'is-drop-after', 'is-dragging');
    });
  }

  function render() {
    stripEl.innerHTML = '';

    for (let idx = 0; idx < state.totalSlides; idx++) {
      const slideNum = idx + 1;
      const isActive = slideNum === state.activeSlide;

      const item = document.createElement('div');
      item.className = 'mag-filmstrip-item';
      item.draggable = true;
      item.dataset.slideIndex = String(idx);
      item.dataset.slideNum = String(slideNum);
      item.dataset.active = isActive ? 'true' : 'false';

      // Clickable thumbnail + label button
      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'mag-filmstrip-select';
      selectBtn.setAttribute('aria-label', `Slide ${slideNum} of ${state.totalSlides}`);
      selectBtn.setAttribute('aria-current', isActive ? 'true' : 'false');
      selectBtn.tabIndex = isActive ? 0 : -1;

      const thumb = document.createElement('div');
      thumb.className = 'mag-filmstrip-thumb';
      if (state.jobId && state.hash) {
        const iframe = document.createElement('iframe');
        iframe.src = `/api/jobs/${encodeURIComponent(state.jobId)}/html/${encodeURIComponent(state.hash)}/slide/${slideNum}`;
        iframe.title = `Slide ${slideNum} thumbnail`;
        iframe.setAttribute('sandbox', 'allow-same-origin');
        iframe.setAttribute('loading', 'lazy');
        iframe.setAttribute('tabindex', '-1');
        iframe.setAttribute('aria-hidden', 'true');
        thumb.appendChild(iframe);
      } else {
        const fallback = document.createElement('div');
        fallback.className = 'mag-filmstrip-fallback';
        fallback.textContent = `Slide ${slideNum}`;
        thumb.appendChild(fallback);
      }

      const meta = document.createElement('div');
      meta.className = 'mag-filmstrip-meta';
      const numLabel = document.createElement('span');
      numLabel.textContent = `#${slideNum}`;
      const dragHint = document.createElement('span');
      dragHint.className = 'mag-filmstrip-drag-hint';
      dragHint.setAttribute('aria-hidden', 'true');
      dragHint.title = 'Drag to reorder';
      dragHint.textContent = '⋮⋮';
      meta.append(numLabel, dragHint);

      selectBtn.append(thumb, meta);
      selectBtn.addEventListener('click', () => selectSlide(slideNum, { notify: true, focus: false }));
      selectBtn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          selectSlide(Math.min(state.totalSlides, slideNum + 1), { notify: true, focus: true });
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          selectSlide(Math.max(1, slideNum - 1), { notify: true, focus: true });
        } else if (e.key === 'Home') {
          e.preventDefault();
          selectSlide(1, { notify: true, focus: true });
        } else if (e.key === 'End') {
          e.preventDefault();
          selectSlide(state.totalSlides, { notify: true, focus: true });
        }
      });

      // Hover/focus quick actions: Duplicate & Delete
      const actions = document.createElement('div');
      actions.className = 'mag-filmstrip-actions';

      const dupBtn = document.createElement('button');
      dupBtn.type = 'button';
      dupBtn.className = 'mag-filmstrip-act-btn';
      dupBtn.title = `Duplicate slide ${slideNum}`;
      dupBtn.setAttribute('aria-label', `Duplicate slide ${slideNum}`);
      dupBtn.textContent = '⧉';
      dupBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.onSlideAction) {
          state.onSlideAction('duplicate', {
            index: idx,
            slideNum,
            jobId: state.jobId,
            storyId: state.storyId,
          });
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mag-filmstrip-act-btn is-danger';
      delBtn.title = state.totalSlides <= 1 ? 'At least 1 slide is required' : `Delete slide ${slideNum}`;
      delBtn.setAttribute('aria-label', `Delete slide ${slideNum}`);
      delBtn.textContent = '×';
      delBtn.disabled = state.totalSlides <= 1;
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.totalSlides <= 1) return;
        if (state.onSlideAction) {
          state.onSlideAction('delete', {
            index: idx,
            slideNum,
            jobId: state.jobId,
            storyId: state.storyId,
          });
        }
      });

      actions.append(dupBtn, delBtn);

      // HTML5 Drag-and-Drop reordering
      item.addEventListener('dragstart', (e) => {
        dragFromIndex = idx;
        item.classList.add('is-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(idx));
        }
      });

      item.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        if (dragFromIndex === null || dragFromIndex === idx) return;
        item.classList.toggle('is-drop-before', idx < dragFromIndex);
        item.classList.toggle('is-drop-after', idx > dragFromIndex);
      });

      item.addEventListener('dragleave', () => {
        item.classList.remove('is-drop-before', 'is-drop-after');
      });

      item.addEventListener('drop', (e) => {
        e.preventDefault();
        const rawFrom = dragFromIndex !== null
          ? dragFromIndex
          : Number(e.dataTransfer ? e.dataTransfer.getData('text/plain') : NaN);
        clearDropIndicators();
        dragFromIndex = null;
        if (!Number.isInteger(rawFrom) || rawFrom < 0 || rawFrom >= state.totalSlides || rawFrom === idx) {
          return;
        }
        // Optimistic visual reorder before parent persists & re-renders
        const children = Array.from(stripEl.querySelectorAll('.mag-filmstrip-item'));
        const draggedEl = children[rawFrom];
        const targetEl = children[idx];
        if (draggedEl && targetEl) {
          if (rawFrom < idx) {
            targetEl.after(draggedEl);
          } else {
            targetEl.before(draggedEl);
          }
        }
        if (state.onSlideAction) {
          state.onSlideAction('reorder', {
            fromIndex: rawFrom,
            toIndex: idx,
            jobId: state.jobId,
            storyId: state.storyId,
          });
        }
      });

      item.addEventListener('dragend', () => {
        dragFromIndex = null;
        clearDropIndicators();
      });

      item.append(selectBtn, actions);
      stripEl.appendChild(item);
    }

    // "+ Add Slide" button at the end of the filmstrip
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mag-filmstrip-add';
    addBtn.setAttribute('aria-label', 'Add new slide');
    addBtn.innerHTML = '<span class="mag-filmstrip-add-plus" aria-hidden="true">+</span><span>Add Slide</span>';
    addBtn.addEventListener('click', () => {
      if (state.onSlideAction) {
        state.onSlideAction('add', {
          afterIndex: state.totalSlides - 1,
          jobId: state.jobId,
          storyId: state.storyId,
        });
      }
    });
    stripEl.appendChild(addBtn);
  }

  state.containerEl.innerHTML = '';
  state.containerEl.appendChild(stripEl);
  render();

  return {
    setActiveSlide(slideNum) {
      selectSlide(slideNum, { notify: false, focus: false });
    },
    update(nextOptions = {}) {
      state = {
        ...state,
        ...nextOptions,
        totalSlides: Math.max(1, Number(nextOptions.totalSlides ?? state.totalSlides)),
        activeSlide: Math.max(
          1,
          Math.min(
            Math.max(1, Number(nextOptions.totalSlides ?? state.totalSlides)),
            Number(nextOptions.activeSlide ?? state.activeSlide),
          ),
        ),
      };
      render();
    },
    destroy() {
      stripEl.remove();
    },
  };
}
