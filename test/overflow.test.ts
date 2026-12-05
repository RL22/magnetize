import { afterAll, expect, test } from 'bun:test';
import { chromium, type Browser } from 'playwright-core';
import { toHtml } from '../src/assemble';
import { kit } from './helpers';

let browser: Browser;
afterAll(async () => { await browser?.close(); });

test('long figures with units fit on every visual layout', async () => {
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  const cases = [['post-card', 'stat'], ['carousel', 'story'], ['og-card', 'story']] as const;
  for (const [family, layout] of cases) {
    for (const stat of ['12 clinicians', 'under 45 minutes', '1,250 visits']) {
      const size = kit.families[family].sizes[layout];
      const spec = { jobId: 'x', storyId: 'x', agent: 'claude', family, channel: 'linkedin', layout, size, slots: {}, lines: {}, line: 1 };
      const values = { stat, statLabel: 'from this story', headline: 'A calmer handoff', owner: 'From the story', title: 't', problem: 'p', change: 'c', quote: 'q', cta: 'Book a demo', link: kit.config.homeUrl, eyebrow: 'e', description: 'd', altText: 'a' };
      await page.setViewportSize(size);
      await page.setContent(toHtml({ values, agency: 'Alder Lantern Home Health' }, spec, kit));
      await page.evaluate(() => (document as any).fonts.ready);
      const clipped = await page.evaluate(() => [...document.querySelectorAll('.num, .stat-figure, .og-stat-value')]
        .filter((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect().right > el.getBoundingClientRect().right + 1;
        }).length);
      expect(`${family} "${stat}" clipped=${clipped}`).toEndWith('clipped=0');
    }
  }
}, 60_000);
