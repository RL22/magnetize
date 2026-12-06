// Phase 1 website URL token extractor: Playwright computed styles with plain fetch fallback.
import { chromium } from 'playwright-core';

export type ExtractedBrandTokens = {
  url: string;
  title: string | null;
  primary: string | null;
  background: string | null;
  text: string | null;
  sansFont: string | null;
  logoUrl: string | null;
  homepageCopy: string[];
  method: 'playwright' | 'fetch';
};

function rgbToHex(rgb: string): string | null {
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(rgb.trim());
  if (!m) return null;
  const hex = [m[1], m[2], m[3]]
    .map((n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'))
    .join('');
  return `#${hex}`;
}

export function extractTokensFromHtml(url: string, html: string): ExtractedBrandTokens {
  const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
  const themeMatch = /<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-f]{3,8})["']/i.exec(html);
  const hexes = [...html.matchAll(/#([0-9a-fA-F]{6})\b/g)].map((m) => `#${m[1].toLowerCase()}`);
  const counts = new Map<string, number>();
  for (const h of hexes) {
    if (h === '#ffffff' || h === '#000000') continue;
    counts.set(h, (counts.get(h) ?? 0) + 1);
  }
  const topHex = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const fontMatch = /fonts\.googleapis\.com\/css2?\?[^"']*family=([^"&:]+)/i.exec(html);
  const sansFont = fontMatch ? decodeURIComponent(fontMatch[1]).replace(/\+/g, ' ') : null;
  const ogImg = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ?? null;

  const descMatch = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(html);
  const h1Matches = [...html.matchAll(/<h1[^>]*>([^<]+)<\/h1>/gi)].map((m) => m[1].trim()).filter(Boolean);
  const homepageCopy = [...h1Matches, ...(descMatch ? [descMatch[1].trim()] : [])].slice(0, 5);

  return {
    url,
    title: titleMatch ? titleMatch[1].trim() : null,
    primary: themeMatch?.[1]?.toLowerCase() ?? topHex,
    background: '#ffffff',
    text: '#111827',
    sansFont,
    logoUrl: ogImg ? new URL(ogImg, url).toString() : null,
    homepageCopy,
    method: 'fetch',
  };
}

export async function extractUrlTokens(url: string, timeoutMs = 12_000): Promise<ExtractedBrandTokens> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('URL must start with http:// or https://');
  }

  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(parsed.toString(), { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    const data = await page.evaluate(() => {
      const bodyStyle = getComputedStyle(document.body);
      const h1 = document.querySelector('h1');
      const h1Style = h1 ? getComputedStyle(h1) : bodyStyle;
      const btn = document.querySelector('a[href], button, [role="button"]');
      const btnStyle = btn ? getComputedStyle(btn) : null;
      const icon =
        document.querySelector('link[rel~="icon"]')?.getAttribute('href') ??
        document.querySelector('meta[property="og:image"]')?.getAttribute('content') ??
        null;
      const copyNodes = [...document.querySelectorAll('h1, h2, main p, header p')]
        .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter((t) => t.length >= 20 && t.length <= 320)
        .slice(0, 6);
      return {
        title: document.title || null,
        bg: bodyStyle.backgroundColor,
        text: bodyStyle.color,
        font: h1Style.fontFamily || bodyStyle.fontFamily || null,
        accent: btnStyle?.backgroundColor || btnStyle?.color || null,
        icon,
        copyNodes,
      };
    });
    const firstFont = data.font ? data.font.split(',')[0].replace(/["']/g, '').trim() : null;
    return {
      url: parsed.toString(),
      title: data.title,
      primary: (data.accent && rgbToHex(data.accent)) || null,
      background: (data.bg && rgbToHex(data.bg)) || '#ffffff',
      text: (data.text && rgbToHex(data.text)) || '#111827',
      sansFont: firstFont,
      logoUrl: data.icon ? new URL(data.icon, parsed).toString() : null,
      homepageCopy: data.copyNodes || [],
      method: 'playwright',
    };
  } catch {
    const res = await fetch(parsed.toString(), { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`Failed to fetch ${parsed.toString()} (${res.status})`);
    const html = await res.text();
    return extractTokensFromHtml(parsed.toString(), html);
  } finally {
    await browser?.close();
  }
}
