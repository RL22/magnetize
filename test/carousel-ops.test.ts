import { expect, test } from 'bun:test';
import {
  addCarouselSlide,
  deleteCarouselSlide,
  duplicateCarouselSlide,
  parseCarouselSlides,
  reorderCarouselSlides,
} from '../src/carousel-ops';

const COPY_WITH_SLIDES = `# Copy for story-42

## set launch
headline: Shared campaign headline
cta: Book a demo

## job-01 · og-card · linkedin
headline: OG Card Headline
subcopy: Untouched sibling OG subcopy

## job-02 · carousel · linkedin
<!-- layout story · angle: before and after -->
eyebrow: Clinical Ops
title: Charting should not take 90 minutes
problem: Nurses spend 90 minutes charting every shift.
cta: See how it works
altText: Five slide carousel on charting time
link: https://example.com/demo
slides:
  kind: cover
  surface: alabaster
  headline: Slide One Headline
  body: First slide body text
  ---
  kind: body
  surface: night
  headline: Slide Two Headline
  body: Line A of slide two
    Line B of slide two
  ---
  kind: cta
  surface: night
  headline: Book a Demo
  body: https://example.com/demo

## job-03 · post-card · linkedin
headline: Untouched sibling post headline
body: Sibling body line 1
  Sibling body line 2
`;

const LEGACY_STORY_COPY = `## job-01 · og-card · linkedin
headline: Keep me untouched

## job-02 · carousel · linkedin
eyebrow: Q3 Pilot
title: Cut charting time in half
problem: 42 nurses spent 90 min per day charting.
change: Ambient notes drafted visits automatically.
stat: N1
statLabel: 58% less daily charting time
quote: Q1
cta: Book a 15-min demo
altText: Carousel showing Q3 pilot results
link: https://example.com/pilot

## job-03 · text · email
subject: Follow-up email
body: Keep this email untouched.
`;

test('parseCarouselSlides parses explicit slides: slot including multiline body', () => {
  const slides = parseCarouselSlides(COPY_WITH_SLIDES, 'job-02');
  expect(slides).toHaveLength(3);
  expect(slides[0]).toEqual({
    index: 0,
    kind: 'cover',
    surface: 'alabaster',
    headline: 'Slide One Headline',
    body: 'First slide body text',
  });
  expect(slides[1]).toEqual({
    index: 1,
    kind: 'body',
    surface: 'night',
    headline: 'Slide Two Headline',
    body: 'Line A of slide two\nLine B of slide two',
  });
  expect(slides[2]).toEqual({
    index: 2,
    kind: 'cta',
    surface: 'night',
    headline: 'Book a Demo',
    body: 'https://example.com/demo',
  });
});

test('parseCarouselSlides derives 5 slides from legacy story carousel slots', () => {
  const slides = parseCarouselSlides(LEGACY_STORY_COPY, 'job-02');
  expect(slides).toHaveLength(5);
  expect(slides.map((s) => s.kind)).toEqual(['cover', 'body', 'stat', 'quote', 'cta']);
  expect(slides[0].headline).toBe('Cut charting time in half');
  expect(slides[0].body).toBe('42 nurses spent 90 min per day charting.');
  expect(slides[2].headline).toBe('N1');
  expect(slides[2].body).toBe('58% less daily charting time');
  expect(slides[4].headline).toBe('Book a 15-min demo');
  expect(slides[4].body).toBe('https://example.com/pilot');
});

test('parseCarouselSlides throws when target jobId section is missing', () => {
  expect(() => parseCarouselSlides(COPY_WITH_SLIDES, 'job-99')).toThrow('section "## job-99" not found');
});

test('reorderCarouselSlides moves slide forward and backward while preserving siblings and non-slide slots', () => {
  const forward = reorderCarouselSlides(COPY_WITH_SLIDES, 'job-02', 0, 2);
  const forwardSlides = parseCarouselSlides(forward, 'job-02');
  expect(forwardSlides.map((s) => s.headline)).toEqual([
    'Slide Two Headline',
    'Book a Demo',
    'Slide One Headline',
  ]);
  expect(forwardSlides.map((s) => s.index)).toEqual([0, 1, 2]);
  // Multiline body round-trips cleanly
  expect(forwardSlides[0].body).toBe('Line A of slide two\nLine B of slide two');

  // Reorder backward
  const back = reorderCarouselSlides(forward, 'job-02', 2, 0);
  expect(parseCarouselSlides(back, 'job-02').map((s) => s.headline)).toEqual([
    'Slide One Headline',
    'Slide Two Headline',
    'Book a Demo',
  ]);

  // Sibling sections and non-slide slots remain verbatim
  expect(forward).toContain('## set launch\nheadline: Shared campaign headline\ncta: Book a demo');
  expect(forward).toContain('## job-01 · og-card · linkedin\nheadline: OG Card Headline\nsubcopy: Untouched sibling OG subcopy');
  expect(forward).toContain('## job-03 · post-card · linkedin\nheadline: Untouched sibling post headline\nbody: Sibling body line 1\n  Sibling body line 2');
  expect(forward).toContain('<!-- layout story · angle: before and after -->');
  expect(forward).toContain('eyebrow: Clinical Ops');
  expect(forward).toContain('altText: Five slide carousel on charting time');
  expect(forward).toContain('link: https://example.com/demo');
});

test('reorderCarouselSlides validates bounds and handles no-op', () => {
  expect(reorderCarouselSlides(COPY_WITH_SLIDES, 'job-02', 1, 1)).toBe(COPY_WITH_SLIDES);
  expect(() => reorderCarouselSlides(COPY_WITH_SLIDES, 'job-02', -1, 1)).toThrow(RangeError);
  expect(() => reorderCarouselSlides(COPY_WITH_SLIDES, 'job-02', 0, 3)).toThrow(RangeError);
  expect(() => reorderCarouselSlides(COPY_WITH_SLIDES, 'job-02', 1.5, 0)).toThrow(RangeError);
});

test('duplicateCarouselSlide inserts a copy immediately after index', () => {
  const out = duplicateCarouselSlide(COPY_WITH_SLIDES, 'job-02', 1);
  const slides = parseCarouselSlides(out, 'job-02');
  expect(slides).toHaveLength(4);
  expect(slides.map((s) => s.headline)).toEqual([
    'Slide One Headline',
    'Slide Two Headline',
    'Slide Two Headline',
    'Book a Demo',
  ]);
  expect(slides[2].body).toBe('Line A of slide two\nLine B of slide two');
  expect(slides[2].surface).toBe('night');
  expect(slides.map((s) => s.index)).toEqual([0, 1, 2, 3]);
  // Siblings preserved
  expect(out).toContain('## job-01 · og-card · linkedin\nheadline: OG Card Headline');
  expect(out).toContain('## job-03 · post-card · linkedin\nheadline: Untouched sibling post headline');
});

test('duplicateCarouselSlide throws on out-of-bounds index', () => {
  expect(() => duplicateCarouselSlide(COPY_WITH_SLIDES, 'job-02', -1)).toThrow(RangeError);
  expect(() => duplicateCarouselSlide(COPY_WITH_SLIDES, 'job-02', 3)).toThrow(RangeError);
});

test('addCarouselSlide appends by default and supports afterIndex + template', () => {
  const appended = addCarouselSlide(COPY_WITH_SLIDES, 'job-02', undefined, {
    headline: 'Bonus Proof',
    body: 'Measured across 12 clinics.',
  });
  const appendedSlides = parseCarouselSlides(appended, 'job-02');
  expect(appendedSlides).toHaveLength(4);
  expect(appendedSlides[3]).toMatchObject({
    index: 3,
    headline: 'Bonus Proof',
    body: 'Measured across 12 clinics.',
  });

  const insertedMid = addCarouselSlide(COPY_WITH_SLIDES, 'job-02', 0, {
    headline: 'Inserted Second',
    body: 'Right after cover',
  });
  expect(parseCarouselSlides(insertedMid, 'job-02').map((s) => s.headline)).toEqual([
    'Slide One Headline',
    'Inserted Second',
    'Slide Two Headline',
    'Book a Demo',
  ]);

  const prepended = addCarouselSlide(COPY_WITH_SLIDES, 'job-02', -1, {
    headline: 'New Cover',
  });
  expect(parseCarouselSlides(prepended, 'job-02')[0].headline).toBe('New Cover');

  expect(() => addCarouselSlide(COPY_WITH_SLIDES, 'job-02', -2)).toThrow(RangeError);
  expect(() => addCarouselSlide(COPY_WITH_SLIDES, 'job-02', 3)).toThrow(RangeError);
});

test('deleteCarouselSlide removes target slide and refuses to delete the last remaining slide', () => {
  const afterFirst = deleteCarouselSlide(COPY_WITH_SLIDES, 'job-02', 1);
  const remaining2 = parseCarouselSlides(afterFirst, 'job-02');
  expect(remaining2.map((s) => s.headline)).toEqual(['Slide One Headline', 'Book a Demo']);

  const afterSecond = deleteCarouselSlide(afterFirst, 'job-02', 1);
  const remaining1 = parseCarouselSlides(afterSecond, 'job-02');
  expect(remaining1).toHaveLength(1);
  expect(remaining1[0].headline).toBe('Slide One Headline');

  // Refuses to delete last remaining slide
  expect(() => deleteCarouselSlide(afterSecond, 'job-02', 0)).toThrow(
    'Cannot delete the last remaining carousel slide',
  );

  // Siblings remain intact after deletes
  expect(afterSecond).toContain('## job-01 · og-card · linkedin\nheadline: OG Card Headline');
  expect(afterSecond).toContain('## job-03 · post-card · linkedin\nheadline: Untouched sibling post headline');
});

test('mutating a legacy carousel section materializes slides: without modifying existing slots or siblings', () => {
  const updated = reorderCarouselSlides(LEGACY_STORY_COPY, 'job-02', 0, 1);
  const slides = parseCarouselSlides(updated, 'job-02');
  expect(slides).toHaveLength(5);
  expect(slides[0].headline).toBe('What changed');
  expect(slides[1].headline).toBe('Cut charting time in half');

  // Original non-slide slots and sibling sections preserved verbatim
  expect(updated).toContain('eyebrow: Q3 Pilot');
  expect(updated).toContain('title: Cut charting time in half');
  expect(updated).toContain('altText: Carousel showing Q3 pilot results');
  expect(updated).toContain('## job-01 · og-card · linkedin\nheadline: Keep me untouched');
  expect(updated).toContain('## job-03 · text · email\nsubject: Follow-up email\nbody: Keep this email untouched.');
});
