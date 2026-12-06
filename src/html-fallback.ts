// Rendered HTML fallback chain for JS-only SPAs or WAF-blocked sites:
// 1. chrome-agent (cpa CLI) if installed & CDP session active
// 2. cloakbrowser (stealth Playwright) if installed, else playwright-core headless Chromium
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';

export type FallbackResult = {
  html: string;
  method: 'chrome-agent' | 'cloakbrowser' | 'playwright';
};

function tryChromeAgent(url: string, timeoutMs: number): string | null {
  try {
    const res = spawnSync('cpa', ['fetch', url], {
      encoding: 'utf8',
      timeout: Math.min(timeoutMs, 8000),
      maxBuffer: 2 * 1024 * 1024,
    });
    if (res.status === 0 && res.stdout && res.stdout.includes('<html')) {
      return res.stdout;
    }
  } catch {
    // Non-fatal: fall through to stealth Playwright.
  }
  return null;
}

export async function fetchRenderedHtml(url: string, timeoutMs = 15_000): Promise<FallbackResult | null> {
  // 1. Try chrome-agent (cpa)
  const cpaHtml = tryChromeAgent(url, timeoutMs);
  if (cpaHtml) return { html: cpaHtml, method: 'chrome-agent' };

  // 2. Try cloakbrowser-playwright if installed, else playwright-core
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let method: 'cloakbrowser' | 'playwright' = 'playwright';
  try {
    try {
      const cloakMod = await import('cloakbrowser' as string);
      if (typeof cloakMod.launch === 'function') {
        browser = await cloakMod.launch({ headless: true });
        method = 'cloakbrowser';
      }
    } catch {
      // cloakbrowser not installed locally; use playwright-core
    }
    if (!browser) {
      browser = await chromium.launch({ headless: true });
      method = 'playwright';
    }
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    // Brief settle for client-side SPA hydration
    await page.waitForTimeout(1200);
    const html = await page.content();
    return html ? { html, method } : null;
  } catch {
    return null;
  } finally {
    await browser?.close();
  }
}
