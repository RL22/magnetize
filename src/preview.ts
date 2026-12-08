// On-demand rendering in memory: playwright-core driving the system Chrome, one browser, 4 pages.
import { chromium, type Browser, type Page } from 'playwright-core';
import { activeKitDir, loadKit } from './kit';
import { readVersion, toHtml, verifyVersion } from './assemble';

let browser: Promise<Browser> | null = null;
const MAX_PAGES = 4;
const waiting: (() => void)[] = [];
let open = 0;

function launch() {
  return (browser ??= chromium.launch(
    process.env.DIALED_CHROME ? { executablePath: process.env.DIALED_CHROME } : { channel: 'chrome' },
  ).catch((e) => { browser = null; throw e; }));
}

async function newPage() {
  const context = await (await launch()).newContext();
  const page = await context.newPage();
  // Templates are self-contained; nothing may leave this machine.
  await page.route(/^(?!data:|about:)/, (route) => route.abort());
  return page;
}

// A page is used once: a reused page carried the last render's scroll surface into the next screenshot
// (a card exported after a carousel lost its footer).
async function withPage<T>(use: (page: Page) => Promise<T>): Promise<T> {
  while (open >= MAX_PAGES) await new Promise<void>((resolve) => waiting.push(resolve));
  open++;
  let page: Page | undefined;
  try {
    page = await newPage();
    return await use(page);
  } finally {
    await page?.context().close().catch(() => {});
    open--;
    waiting.shift()?.();
  }
}

export async function closeBrowser() {
  const b = browser;
  browser = null;
  if (b) await (await b).close();
}

function load(root: string, jobId: string, hash: string, kitDir: string) {
  const { spec, resolved } = readVersion(root, jobId, hash);
  return { spec, html: toHtml(resolved, spec, loadKit(kitDir)) };
}

async function show(page: Page, html: string, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => (document as any).fonts.ready);
}

// Self-contained live HTML for isolated <iframe> previews in /review (zero Playwright overhead).
export function renderHtml(root: string, jobId: string, hash: string, kitDir = activeKitDir()): { html: string; size: { width: number; height: number } | null; family: string } {
  const { spec, html } = load(root, jobId, hash, kitDir);
  return { html, size: spec.size ?? null, family: spec.family };
}

// Single 1-based carousel slide as self-contained HTML for live <iframe> preview.
export function renderSlideHtml(root: string, jobId: string, hash: string, n: number, kitDir = activeKitDir()): string | null {
  if (!Number.isSafeInteger(n) || n < 1) return null;
  const { spec, html } = load(root, jobId, hash, kitDir);
  if (spec.family !== 'carousel') return null;
  const slides = [...html.matchAll(/<section class="slide\b[\s\S]*?<\/section>/g)].map((m) => m[0]);
  if (n > slides.length) return null;
  // Replace all slides with only the requested slide so the iframe renders exactly one canvas.
  const firstIdx = html.indexOf(slides[0]);
  const lastSlide = slides[slides.length - 1];
  const lastEnd = html.lastIndexOf(lastSlide) + lastSlide.length;
  return `${html.slice(0, firstIdx)}${slides[n - 1]}${html.slice(lastEnd)}`;
}

// PNG of the whole asset (a carousel shows its slides stacked). Text assets return their markdown.
export async function renderPreview(root: string, jobId: string, hash: string, kitDir = activeKitDir()): Promise<Uint8Array> {
  const { spec, html } = load(root, jobId, hash, kitDir);
  if (spec.family === 'text') return new TextEncoder().encode(html);
  return withPage(async (page) => {
    await show(page, html, spec.size!);
    return page.screenshot({ fullPage: true });
  });
}

// PDF of the whole asset at its native page size (the print deliverable for one-pagers).
export async function renderPdf(root: string, jobId: string, hash: string, kitDir = activeKitDir()): Promise<Uint8Array> {
  const { spec, html } = load(root, jobId, hash, kitDir);
  const size = spec.size ?? { width: 1275, height: 1650 };
  return withPage(async (page) => {
    await show(page, html, size);
    return page.pdf({
      width: `${size.width}px`,
      height: `${size.height}px`,
      printBackground: true,
      margin: { top: '0', right: '0', bottom: '0', left: '0' },
      preferCSSPageSize: false,
    });
  });
}

// One PNG per file to export: one per carousel slide, otherwise one.
export async function renderPages(root: string, jobId: string, hash: string, kitDir = activeKitDir()): Promise<Uint8Array[]> {
  const { spec, html } = load(root, jobId, hash, kitDir);
  return withPage(async (page) => {
    await show(page, html, spec.size!);
    if (spec.family !== 'carousel') return [await page.screenshot()];
    const shots: Uint8Array[] = [];
    for (const slide of await page.locator('.slide').all()) shots.push(await slide.screenshot());
    return shots;
  });
}

// Slides in a carousel version (0 for other families), counted from the assembled HTML; no render.
export function slideCount(root: string, jobId: string, hash: string, kitDir = activeKitDir()): number {
  const { spec, html } = load(root, jobId, hash, kitDir);
  return spec.family === 'carousel' ? (html.match(/<section class="slide[ "]/g) ?? []).length : 0;
}

// One carousel slide as a PNG at its native size (n is 1-based). Null when n is out of range or not a carousel.
// The version is verified against its hash and the bound is checked before a browser page is used.
export async function renderSlide(root: string, jobId: string, hash: string, n: number, kitDir = activeKitDir()): Promise<Uint8Array | null> {
  if (!Number.isSafeInteger(n) || n < 1) return null;
  verifyVersion(root, jobId, hash, kitDir);
  const { spec, html } = load(root, jobId, hash, kitDir);
  if (spec.family !== 'carousel' || n > (html.match(/<section class="slide[ "]/g) ?? []).length) return null;
  return withPage(async (page) => {
    await show(page, html, spec.size!);
    const slides = page.locator('.slide');
    if (n > (await slides.count())) return null;
    return slides.nth(n - 1).screenshot();
  });
}
