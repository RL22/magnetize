// Role-targeted sitemap discovery: ranking and the discovery run, all network-free via injected fakes.
import { expect, test } from 'bun:test';
import { rankAssetPages, discoverMissingMedia, type DiscoverOptions } from '../src/asset-discovery';
import { loadKit, SAMPLE_KIT_DIR } from '../src/kit';
import type { CountedRole, MediaGateRole } from '../src/media-gate';
import type { FetchFn, SiteImage, SiteImageRole } from '../src/site-crawler';

const kitDir = SAMPLE_KIT_DIR;
const homeUrl = new URL(loadKit(kitDir).config.homeUrl).toString();
const origin = new URL(homeUrl).origin;

function deficit(role: CountedRole, missing: number): MediaGateRole {
  return { role, have: 6 - missing, need: 6, missing, met: missing === 0 };
}

function image(url: string, role: SiteImageRole = 'product'): SiteImage {
  return { url, alt: role, format: 'jpg', role };
}

function urlset(locs: string[]): string {
  const body = locs.map((loc) => `<url><loc>${loc}</loc></url>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
}

function sitemapIndex(locs: string[]): string {
  const body = locs.map((loc) => `<sitemap><loc>${loc}</loc></sitemap>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</sitemapindex>`;
}

function mockFetch(routes: Record<string, string>): FetchFn & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    const body = routes[url];
    if (body === undefined) return new Response('Not Found', { status: 404 });
    return new Response(body, { status: 200, headers: { 'content-type': 'application/xml' } });
  }) as FetchFn & { calls: string[] };
  fn.calls = calls;
  return fn;
}

type CrawlFake = ((url: string) => Promise<{ images: SiteImage[] }>) & { calls: string[] };

function mockCrawl(imagesByUrl: Record<string, SiteImage[]>, throwing: string[] = []): CrawlFake {
  const calls: string[] = [];
  const fn = (async (url: string): Promise<{ images: SiteImage[] }> => {
    calls.push(url);
    if (throwing.includes(url)) throw new Error(`blocked by remote`);
    return { images: imagesByUrl[url] ?? [] };
  }) as CrawlFake;
  fn.calls = calls;
  return fn;
}

type DownloadFake = ((
  dir: string,
  images: SiteImage[],
) => Promise<{ saved: unknown[]; skipped: number }>) & { calls: Array<{ dir: string; images: SiteImage[] }> };

function mockDownload(savedPerCall = 1): DownloadFake {
  const calls: Array<{ dir: string; images: SiteImage[] }> = [];
  const fn = (async (dir: string, images: SiteImage[]): Promise<{ saved: unknown[]; skipped: number }> => {
    calls.push({ dir, images });
    return { saved: images.slice(0, savedPerCall).map((img) => img.url), skipped: images.length - savedPerCall };
  }) as DownloadFake;
  fn.calls = calls;
  return fn;
}

test('rankAssetPages keeps one client.logo entry per URL and prefers the shallower customers page', () => {
  const ranked = rankAssetPages(
    [
      'https://acme.example/customers/acme',
      'https://acme.example/customers',
      'https://acme.example/customers',
      'https://acme.example/customers/',
    ],
    [deficit('client.logo', 2)],
  );

  expect(ranked.map((page) => page.url)).toEqual([
    'https://acme.example/customers',
    'https://acme.example/customers/acme',
  ]);
  expect(ranked.every((page) => page.role === 'client.logo')).toBe(true);
  expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
  expect(ranked[0].reason).toContain('/customers');
});

test('rankAssetPages targets only the missing roles and ignores unrelated, file, and non-http URLs', () => {
  const ranked = rankAssetPages(
    [
      'https://acme.example/product',
      'https://acme.example/features',
      'https://acme.example/blog/post-one',
      'https://acme.example/stories/acme',
      'https://acme.example/pricing',
      'https://acme.example/careers',
      'https://acme.example/team',
      'https://acme.example/logo.png',
      'https://acme.example/resources/guide.pdf',
      'mailto:hello@acme.example',
      'ftp://acme.example/product',
    ],
    [deficit('product', 2), deficit('lifestyle', 3), deficit('employee.avatar', 0)],
  );

  expect(ranked.map((page) => page.url)).toEqual([
    'https://acme.example/product',
    'https://acme.example/stories/acme',
    'https://acme.example/blog/post-one',
    'https://acme.example/features',
  ]);
  expect(ranked.map((page) => page.role)).toEqual(['product', 'lifestyle', 'lifestyle', 'product']);
  expect(ranked.some((page) => page.role === 'employee.avatar')).toBe(false);
});

test('discoverMissingMedia follows a sitemap index into child sitemaps and downloads once', async () => {
  const fetchFn = mockFetch({
    [`${origin}/sitemap.xml`]: sitemapIndex([`${origin}/sitemap-products.xml`, `${origin}/sitemap-blog.xml`]),
    [`${origin}/sitemap-products.xml`]: urlset([`${origin}/product/analytics`, `${origin}/platform/overview`]),
    [`${origin}/sitemap-blog.xml`]: urlset([`${origin}/blog/story-one`]),
  });
  const crawlFn = mockCrawl({
    [homeUrl]: [image(`${origin}/img/hero.jpg`, 'lifestyle')],
    [`${origin}/product/analytics`]: [image(`${origin}/img/dashboard-1.jpg`)],
    [`${origin}/platform/overview`]: [image(`${origin}/img/dashboard-2.jpg`)],
  });
  const downloadFn = mockDownload(2);
  const opts: DiscoverOptions = { fetchFn, crawlFn, downloadFn };

  const result = await discoverMissingMedia(kitDir, [deficit('product', 2)], opts);

  expect(fetchFn.calls).toContain(`${origin}/sitemap-products.xml`);
  expect(fetchFn.calls).toContain(`${origin}/sitemap-blog.xml`);
  expect(result.sitemapUrl).toBe(`${origin}/sitemap.xml`);
  expect(result.error).toBeUndefined();
  expect(result.pages).toEqual([homeUrl, `${origin}/product/analytics`, `${origin}/platform/overview`]);
  expect(crawlFn.calls).toEqual(result.pages);
  expect(downloadFn.calls).toHaveLength(1);
  expect(downloadFn.calls[0].images.map((img) => img.url)).toEqual([
    `${origin}/img/hero.jpg`,
    `${origin}/img/dashboard-1.jpg`,
    `${origin}/img/dashboard-2.jpg`,
  ]);
  expect(result.saved).toBe(2);
  expect(result.skipped).toBe(1);
});

test('discoverMissingMedia crawls only the homepage and reports an error when no sitemap exists', async () => {
  const fetchFn = mockFetch({});
  const crawlFn = mockCrawl({ [homeUrl]: [image(`${origin}/img/only.jpg`)] });
  const downloadFn = mockDownload(1);

  const result = await discoverMissingMedia(kitDir, [deficit('lifestyle', 4)], { fetchFn, crawlFn, downloadFn });

  expect(crawlFn.calls).toEqual([homeUrl]);
  expect(result.pages).toEqual([homeUrl]);
  expect(result.sitemapUrl).toBeNull();
  expect(result.error).toContain('no sitemap found');
  expect(downloadFn.calls).toHaveLength(1);
  expect(result.saved).toBe(1);
});

test('discoverMissingMedia respects maxPages and its hard cap', async () => {
  const productPages = Array.from({ length: 10 }, (_, i) => `${origin}/product/page-${i + 1}`);
  const routes = { [`${origin}/sitemap.xml`]: urlset(productPages) };

  const run = async (maxPages: number): Promise<number> => {
    const crawlFn = mockCrawl({});
    await discoverMissingMedia(kitDir, [deficit('product', 3)], {
      fetchFn: mockFetch(routes),
      crawlFn,
      downloadFn: mockDownload(),
      maxPages,
    });
    return crawlFn.calls.length;
  };

  expect(await run(2)).toBe(3);
  expect(await run(99)).toBe(9);
});

test('discoverMissingMedia makes no calls at all when every role is met', async () => {
  const fetchFn = mockFetch({});
  const crawlFn = mockCrawl({});
  const downloadFn = mockDownload();

  const result = await discoverMissingMedia(
    kitDir,
    [deficit('product', 0), deficit('lifestyle', 0), deficit('decoration', 0)],
    { fetchFn, crawlFn, downloadFn },
  );

  expect(result).toEqual({ pages: [], saved: 0, skipped: 0, sitemapUrl: null });
  expect(fetchFn.calls).toHaveLength(0);
  expect(crawlFn.calls).toHaveLength(0);
  expect(downloadFn.calls).toHaveLength(0);
});

test('discoverMissingMedia hands downloadFn one deduped batch and skips the sitemap fetch when URLs are given', async () => {
  const fetchFn = mockFetch({});
  const shared = image(`${origin}/img/shared.jpg`);
  const crawlFn = mockCrawl({
    [homeUrl]: [shared],
    [`${origin}/product/reports`]: [shared, image(`${origin}/img/reports.jpg`)],
  });
  const downloadFn = mockDownload(2);

  const result = await discoverMissingMedia(kitDir, [deficit('product', 1)], {
    sitemapUrls: [`${origin}/product/reports`],
    fetchFn,
    crawlFn,
    downloadFn,
  });

  expect(fetchFn.calls).toHaveLength(0);
  expect(result.pages).toEqual([homeUrl, `${origin}/product/reports`]);
  expect(downloadFn.calls).toHaveLength(1);
  expect(downloadFn.calls[0].images.map((img) => img.url)).toEqual([
    `${origin}/img/shared.jpg`,
    `${origin}/img/reports.jpg`,
  ]);
});

test('discoverMissingMedia swallows a failing crawl into error and still downloads what it has', async () => {
  const fetchFn = mockFetch({ [`${origin}/sitemap.xml`]: urlset([`${origin}/team/acme`]) });
  const crawlFn = mockCrawl({ [homeUrl]: [image(`${origin}/img/office.jpg`, 'lifestyle')] }, [
    `${origin}/team/acme`,
  ]);
  const downloadFn = mockDownload(1);

  const result = await discoverMissingMedia(kitDir, [deficit('employee.avatar', 1)], {
    fetchFn,
    crawlFn,
    downloadFn,
  });

  expect(result.error).toContain(`crawl failed for ${origin}/team/acme`);
  expect(result.pages).toEqual([homeUrl]);
  expect(downloadFn.calls).toHaveLength(1);
  expect(downloadFn.calls[0].images.map((img) => img.url)).toEqual([`${origin}/img/office.jpg`]);
});
