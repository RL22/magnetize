// Pure, deterministic carousel slide operations on a copy.md string for a target "## <jobId>" section.
// Compatible with src/copy.ts (2-space indented multiline "slides:" slot) and src/families/carousel.ts.

export type CarouselSlideKind = 'cover' | 'body' | 'stat' | 'quote' | 'cta';

export type CarouselSlide = {
  index: number;
  kind?: CarouselSlideKind;
  surface?: string;
  headline: string;
  body: string;
  image?: string;
};

export type AddCarouselSlideTemplate = {
  headline?: string;
  body?: string;
  kind?: CarouselSlideKind;
  surface?: string;
  image?: string;
};

const VALID_KINDS = new Set<CarouselSlideKind>(['cover', 'body', 'stat', 'quote', 'cta']);
const SLOT_KEY_RE = /^([a-z][A-Za-z0-9]*):(?:\s+(.*))?$/;
const HEADING_RE = /^##\s+/;
const SET_HEADING_RE = /^##\s+set\s+/;

type SectionBounds = {
  lines: string[];
  sectionStart: number;
  sectionEnd: number;
};

function findJobSection(md: string, jobId: string): SectionBounds {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let sectionStart = -1;
  let sectionEnd = lines.length;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (sectionStart === -1) {
      if (!HEADING_RE.test(raw) || SET_HEADING_RE.test(raw)) continue;
      const id = raw.replace(HEADING_RE, '').split('·')[0].trim();
      if (id === jobId) sectionStart = i;
    } else if (HEADING_RE.test(raw)) {
      sectionEnd = i;
      break;
    }
  }

  if (sectionStart === -1) {
    throw new Error(`section "## ${jobId}" not found in copy.md`);
  }

  return { lines, sectionStart, sectionEnd };
}

function parseSectionSlots(bodyLines: string[]): Record<string, string> {
  const clean = bodyLines.join('\n').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''));
  const slots: Record<string, string> = {};
  let currentSlot: string | null = null;

  for (const raw of clean.split('\n')) {
    const match = SLOT_KEY_RE.exec(raw);
    if (match) {
      currentSlot = match[1];
      slots[currentSlot] = match[2] ?? '';
    } else if (currentSlot) {
      const text = raw.replace(/^ {2}/, '');
      slots[currentSlot] += `\n${text}`;
    }
  }

  for (const k of Object.keys(slots)) {
    slots[k] = slots[k].trim();
  }
  return slots;
}

function parseSlideBlock(block: string, index: number): CarouselSlide {
  const rawLines = block.split('\n');
  let kind: CarouselSlideKind | undefined;
  let surface: string | undefined;
  let headline = '';
  let body = '';
  let image: string | undefined;

  let activeField: 'headline' | 'body' | null = null;
  let sawStructuredField = false;
  const fallbackLines: string[] = [];

  for (const rawLine of rawLines) {
    const fieldMatch = /^(kind|surface|headline|body|image):(?:\s?(.*))?$/.exec(rawLine);
    if (fieldMatch) {
      sawStructuredField = true;
      const field = fieldMatch[1];
      const val = (fieldMatch[2] ?? '').trimEnd();
      if (field === 'kind') {
        activeField = null;
        if (VALID_KINDS.has(val.trim() as CarouselSlideKind)) {
          kind = val.trim() as CarouselSlideKind;
        }
      } else if (field === 'surface') {
        activeField = null;
        if (val.trim()) surface = val.trim();
      } else if (field === 'image') {
        activeField = null;
        if (val.trim()) image = val.trim();
      } else if (field === 'headline') {
        activeField = 'headline';
        headline = val.trim();
      } else if (field === 'body') {
        activeField = 'body';
        body = val;
      }
      continue;
    }

    if (sawStructuredField && activeField) {
      const cont = rawLine.replace(/^ {2}/, '');
      if (activeField === 'body') {
        body = body ? `${body}\n${cont}` : cont;
      } else if (activeField === 'headline') {
        headline = headline ? `${headline}\n${cont}` : cont;
      }
    } else if (rawLine.trim()) {
      fallbackLines.push(rawLine.trim());
    }
  }

  if (!sawStructuredField && fallbackLines.length > 0) {
    headline = fallbackLines[0];
    body = fallbackLines.slice(1).join('\n');
  }

  const slide: CarouselSlide = {
    index,
    headline: headline.trim(),
    body: body.trim(),
  };
  if (kind) slide.kind = kind;
  if (surface) slide.surface = surface;
  if (image) slide.image = image;
  return slide;
}

function parseSlidesSlot(rawSlides: string): CarouselSlide[] {
  const blocks: string[][] = [[]];
  for (const line of rawSlides.split('\n')) {
    if (line.trim() === '---') {
      blocks.push([]);
    } else {
      blocks[blocks.length - 1].push(line);
    }
  }

  return blocks
    .map((lines) => lines.join('\n').trim())
    .filter((b) => b.length > 0)
    .map((b, i) => parseSlideBlock(b, i));
}

function deriveLegacySlides(slots: Record<string, string>): CarouselSlide[] {
  const out: Omit<CarouselSlide, 'index'>[] = [];
  const hasProductImg = Boolean(slots.productImage);
  const hasPhoto = Boolean(slots.image);
  const hasQuote = Boolean(slots.quote);
  const hasStat = Boolean(slots.stat || slots.statLabel);

  if (hasProductImg && !hasQuote) {
    // product-walkthrough layout (4 slides)
    out.push({
      kind: 'cover',
      surface: slots.surface || 'night',
      headline: slots.title ?? '',
      body: slots.problem ?? '',
    });
    out.push({
      kind: 'body',
      surface: 'alabaster',
      headline: 'Inside the workflow',
      body: slots.change ?? '',
      image: slots.productImage,
    });
    out.push({
      kind: 'stat',
      surface: 'cream',
      headline: slots.stat ?? '',
      body: slots.statLabel ?? '',
    });
    out.push({
      kind: 'cta',
      surface: 'night',
      headline: slots.cta ?? '',
      body: slots.link ?? '',
    });
  } else if (hasPhoto && !hasStat) {
    // customer-spotlight layout (4 slides)
    out.push({
      kind: 'cover',
      surface: slots.surface || 'alabaster',
      headline: slots.title ?? '',
      body: '',
      image: slots.image,
    });
    out.push({
      kind: 'body',
      surface: 'night',
      headline: 'What changed',
      body: [slots.problem, slots.change].filter(Boolean).join('\n'),
    });
    out.push({
      kind: 'quote',
      surface: 'cream',
      headline: slots.quote ?? '',
      body: '',
    });
    out.push({
      kind: 'cta',
      surface: 'night',
      headline: slots.cta ?? '',
      body: slots.link ?? '',
    });
  } else {
    // story / default layout (up to 5 slides)
    if (slots.title || slots.problem) {
      out.push({
        kind: 'cover',
        surface: slots.surface || 'alabaster',
        headline: slots.title ?? '',
        body: slots.problem ?? '',
      });
    }
    if (slots.change) {
      out.push({
        kind: 'body',
        surface: 'night',
        headline: 'What changed',
        body: slots.change,
      });
    }
    if (hasStat) {
      out.push({
        kind: 'stat',
        surface: 'cream',
        headline: slots.stat ?? '',
        body: slots.statLabel ?? '',
      });
    }
    if (hasQuote) {
      out.push({
        kind: 'quote',
        surface: 'alabaster',
        headline: slots.quote ?? '',
        body: '',
      });
    }
    if (slots.cta || slots.link) {
      out.push({
        kind: 'cta',
        surface: 'night',
        headline: slots.cta ?? '',
        body: slots.link ?? '',
      });
    }
  }

  return out.map((slide, index) => ({ index, ...slide }));
}

export function serializeCarouselSlides(slides: CarouselSlide[]): string[] {
  const lines: string[] = ['slides:'];
  slides.forEach((slide, idx) => {
    if (idx > 0) lines.push('  ---');
    if (slide.kind) lines.push(`  kind: ${slide.kind}`);
    if (slide.surface) lines.push(`  surface: ${slide.surface}`);
    const headlineLines = slide.headline.replace(/\r\n/g, '\n').split('\n');
    lines.push(`  headline: ${headlineLines[0] ?? ''}`);
    for (const extra of headlineLines.slice(1)) {
      lines.push(`    ${extra}`);
    }
    const bodyLines = slide.body.replace(/\r\n/g, '\n').split('\n');
    lines.push(`  body: ${bodyLines[0] ?? ''}`);
    for (const extra of bodyLines.slice(1)) {
      lines.push(`    ${extra}`);
    }
    if (slide.image) lines.push(`  image: ${slide.image}`);
  });
  return lines;
}

function writeSlidesSlot(bounds: SectionBounds, slides: CarouselSlide[]): string {
  const { lines, sectionStart, sectionEnd } = bounds;
  const body = lines.slice(sectionStart + 1, sectionEnd);
  const serialized = serializeCarouselSlides(slides);
  const outBody: string[] = [];
  let replaced = false;

  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    const match = SLOT_KEY_RE.exec(line);
    if (match && match[1] === 'slides') {
      outBody.push(...serialized);
      replaced = true;
      // Skip existing continuation lines belonging to the slides: slot
      while (i + 1 < body.length) {
        const next = body[i + 1];
        if (SLOT_KEY_RE.test(next) || /^<!--/.test(next.trim())) break;
        if (next.trim() === '' || /^ {2}/.test(next)) {
          if (
            next.trim() === ''
            && (i + 2 >= body.length || SLOT_KEY_RE.test(body[i + 2]) || /^<!--/.test(body[i + 2].trim()))
          ) {
            break;
          }
          i++;
        } else {
          break;
        }
      }
    } else {
      outBody.push(line);
    }
  }

  if (!replaced) {
    let insertAt = outBody.length;
    while (insertAt > 0 && outBody[insertAt - 1].trim() === '') insertAt--;
    outBody.splice(insertAt, 0, ...serialized);
  }

  return [...lines.slice(0, sectionStart + 1), ...outBody, ...lines.slice(sectionEnd)].join('\n');
}

function assertSlideIndex(index: number, length: number, label: string): void {
  if (!Number.isInteger(index) || index < 0 || index >= length) {
    throw new RangeError(`${label} (${index}) out of bounds for ${length} slide(s)`);
  }
}

export function parseCarouselSlides(md: string, jobId: string): CarouselSlide[] {
  const bounds = findJobSection(md, jobId);
  const bodyLines = bounds.lines.slice(bounds.sectionStart + 1, bounds.sectionEnd);
  const slots = parseSectionSlots(bodyLines);

  if (Object.hasOwn(slots, 'slides') && slots.slides.length > 0) {
    return parseSlidesSlot(slots.slides);
  }
  return deriveLegacySlides(slots);
}

export function reorderCarouselSlides(
  md: string,
  jobId: string,
  fromIndex: number,
  toIndex: number,
): string {
  const bounds = findJobSection(md, jobId);
  const slides = parseCarouselSlides(md, jobId);
  assertSlideIndex(fromIndex, slides.length, 'fromIndex');
  assertSlideIndex(toIndex, slides.length, 'toIndex');

  if (fromIndex === toIndex) return md;

  const next = slides.map((s) => ({ ...s }));
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return writeSlidesSlot(bounds, next.map((s, i) => ({ ...s, index: i })));
}

export function duplicateCarouselSlide(
  md: string,
  jobId: string,
  index: number,
): string {
  const bounds = findJobSection(md, jobId);
  const slides = parseCarouselSlides(md, jobId);
  assertSlideIndex(index, slides.length, 'index');

  const next = slides.map((s) => ({ ...s }));
  const clone: CarouselSlide = { ...next[index] };
  next.splice(index + 1, 0, clone);
  return writeSlidesSlot(bounds, next.map((s, i) => ({ ...s, index: i })));
}

export function addCarouselSlide(
  md: string,
  jobId: string,
  afterIndex?: number,
  template?: AddCarouselSlideTemplate,
): string {
  const bounds = findJobSection(md, jobId);
  const slides = parseCarouselSlides(md, jobId);

  const insertAfter = afterIndex === undefined ? slides.length - 1 : afterIndex;
  if (!Number.isInteger(insertAfter) || insertAfter < -1 || insertAfter >= slides.length) {
    throw new RangeError(`afterIndex (${insertAfter}) out of bounds for ${slides.length} slide(s)`);
  }

  const newSlide: CarouselSlide = {
    index: insertAfter + 1,
    kind: template?.kind ?? 'body',
    surface: template?.surface ?? 'alabaster',
    headline: template?.headline ?? 'New slide',
    body: template?.body ?? '',
  };
  if (template?.image) newSlide.image = template.image;

  const next = slides.map((s) => ({ ...s }));
  next.splice(insertAfter + 1, 0, newSlide);
  return writeSlidesSlot(bounds, next.map((s, i) => ({ ...s, index: i })));
}

export function deleteCarouselSlide(
  md: string,
  jobId: string,
  index: number,
): string {
  const bounds = findJobSection(md, jobId);
  const slides = parseCarouselSlides(md, jobId);
  if (slides.length <= 1) {
    throw new Error('Cannot delete the last remaining carousel slide');
  }
  assertSlideIndex(index, slides.length, 'index');

  const next = slides.map((s) => ({ ...s }));
  next.splice(index, 1);
  return writeSlidesSlot(bounds, next.map((s, i) => ({ ...s, index: i })));
}
