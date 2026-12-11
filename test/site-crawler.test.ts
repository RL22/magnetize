import { describe, expect, test } from 'bun:test';
import {
  applyContrastGuard,
  crawlSite,
  extractBrandName,
  isBlockedUrl,
  MEDIA_ROLE_DESCRIPTIONS,
  rankUrls,
  type FetchFn,
} from '../src/site-crawler';

function mockFetch(routes: Record<string, { status?: number; body: string; contentType?: string }>): FetchFn {
  return async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const hit = routes[url];
    if (!hit) {
      return new Response('Not Found', { status: 404 });
    }
    return new Response(hit.body, {
      status: hit.status ?? 200,
      headers: { 'content-type': hit.contentType ?? 'text/html; charset=utf-8' },
    });
  };
}

describe('site-crawler', () => {
  test('SSRF guard blocks private networks, localhost, and non-http protocols', () => {
    expect(isBlockedUrl('http://localhost:3000')).toBe(true);
    expect(isBlockedUrl('http://sub.localhost/test')).toBe(true);
    expect(isBlockedUrl('http://127.0.0.1/')).toBe(true);
    expect(isBlockedUrl('http://10.0.0.5/')).toBe(true);
    expect(isBlockedUrl('http://192.168.1.10/')).toBe(true);
    expect(isBlockedUrl('http://169.254.169.254/latest/meta-data')).toBe(true);
    expect(isBlockedUrl('http://172.16.0.1/')).toBe(true);
    expect(isBlockedUrl('file:///etc/passwd')).toBe(true);
    expect(isBlockedUrl('ftp://example.com')).toBe(true);
    expect(isBlockedUrl('https://acme.example.com')).toBe(false);
  });

  test('brand name priority: og:site_name -> JSON-LD -> shortest title segment -> hostname', () => {
    expect(extractBrandName('Acme Cloud', 'Acme Corp', 'Home | Acme', 'acme-labs.com')).toBe('Acme Cloud');
    expect(extractBrandName(null, 'Acme Corp', 'Home | Acme', 'acme-labs.com')).toBe('Acme Corp');
    expect(extractBrandName(null, null, 'Enterprise Analytics Platform | Acme', 'acme-labs.com')).toBe('Acme');
    expect(extractBrandName(null, null, 'Fast Workflows — Nova', 'nova.io')).toBe('Nova');
    expect(extractBrandName(null, null, null, 'www.acme-labs.com')).toBe('Acme Labs');
  });

  test('contrast guard never returns primary === background or black-on-white collision', () => {
    expect(applyContrastGuard('#ffffff', '#ffffff', ['#10b981'])).toBe('#10b981');
    expect(applyContrastGuard('#000000', '#ffffff', ['#000000'])).toBe('#2563eb');
    expect(applyContrastGuard('#ffffff', '#000000', [])).toBe('#2563eb');
    expect(applyContrastGuard('#4f46e5', '#ffffff', [])).toBe('#4f46e5');
  });

  test('rankUrls prioritizes homepage and key business pages over legal/deep paths', () => {
    const ranked = rankUrls(
      [
        'https://acme.com/privacy',
        'https://acme.com/blog/2026/01/deep-post',
        'https://acme.com/pricing',
        'https://acme.com/product',
        'https://acme.com/',
        'https://acme.com/logo.png',
      ],
      'https://acme.com/',
    );
    expect(ranked[0]).toBe('https://acme.com/');
    expect(ranked[1]).toBe('https://acme.com/product');
    expect(ranked[2]).toBe('https://acme.com/pricing');
    expect(ranked).not.toContain('https://acme.com/logo.png');
    expect(ranked[ranked.length - 1]).toBe('https://acme.com/privacy');
  });

  test('sitemap-first crawl extracts tokens, opengraph, images, business context, and strips footer/script', async () => {
    const fetchFn = mockFetch({
      'https://acme.com/': {
        body: `<!doctype html>
<html>
<head>
  <title>Revenue Operations Platform | Acme</title>
  <meta property="og:site_name" content="Acme" />
  <meta property="og:title" content="Acme Revenue OS" />
  <meta property="og:description" content="Automate pipeline visibility for B2B teams." />
  <meta property="og:image" content="/assets/og-card.png" />
  <link rel="icon" href="/favicon.svg" />
  <link rel="stylesheet" href="/styles/app.css" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;700&display=swap" />
  <script type="application/ld+json">
    {"@context":"https://schema.org","@type":"Organization","name":"Acme Inc","logo":"https://acme.com/brand-logo.svg"}
  </script>
</head>
<body>
  <header>
    <img src="/header-logo.png" alt="Acme Logo" />
    <a href="/demo">Book a Demo</a>
  </header>
  <main>
    <h1>Revenue intelligence built for high-growth revenue teams.</h1>
    <h2>Pipeline Forecasting</h2>
    <p>Unify CRM signals and forecast quarterly revenue with zero spreadsheet wrangling.</p>
    <img src="/assets/dashboard.webp" alt="Forecast dashboard" />
    <button>Start Free Trial</button>
  </main>
  <script>const secret = "should never appear in copy";</script>
  <footer><p>Copyright 2026 Acme Inc. All rights reserved and boilerplate footer text.</p></footer>
</body>
</html>`,
      },
      'https://acme.com/styles/app.css': {
        contentType: 'text/css',
        body: `:root { --primary: #4f46e5; --accent: #ec4899; --background: #ffffff; --text: #0f172a; }`,
      },
      'https://acme.com/robots.txt': {
        contentType: 'text/plain',
        body: `User-agent: *\nSitemap: https://acme.com/sitemap-index.xml\n`,
      },
      'https://acme.com/sitemap-index.xml': {
        contentType: 'application/xml',
        body: `<?xml version="1.0"?><sitemapindex><sitemap><loc>https://acme.com/sitemap-pages.xml</loc></sitemap></sitemapindex>`,
      },
      'https://acme.com/sitemap-pages.xml': {
        contentType: 'application/xml',
        body: `<?xml version="1.0"?><urlset>
          <url><loc>https://acme.com/</loc></url>
          <url><loc>https://acme.com/product</loc></url>
          <url><loc>https://acme.com/pricing</loc></url>
          <url><loc>https://acme.com/customers</loc></url>
          <url><loc>https://acme.com/privacy</loc></url>
          <url><loc>https://other-domain.com/evil</loc></url>
        </urlset>`,
      },
      'https://acme.com/product': {
        body: `<html><body><main>
          <h1>Automated Deal Inspection</h1>
          <h2>AI Call Summaries</h2>
          <p>Spot at-risk deals early with automated call intelligence across every rep.</p>
          <a href="/signup">Get Started</a>
        </main></body></html>`,
      },
      'https://acme.com/pricing': {
        body: `<html><body><main>
          <h1>Simple Transparent Pricing</h1>
          <h2>Enterprise Plan</h2>
          <p>Scale across global sales organizations with dedicated security controls.</p>
        </main></body></html>`,
      },
      'https://acme.com/customers': {
        body: `<html><body><main>
          <h1>Trusted by modern SaaS leaders.</h1>
          <p>See how finance and revenue leaders cut forecast variance by forty percent.</p>
        </main></body></html>`,
      },
    });

    const result = await crawlSite('https://acme.com/', { maxPages: 4, fetchFn });

    expect(result.brandName).toBe('Acme');
    expect(result.pagesCrawled).toBe(4);
    expect(result.sitemapUrl).toBe('https://acme.com/sitemap-index.xml');
    expect(result.sitemapTotalUrls).toBe(5); // cross-origin URL filtered out

    expect(result.tokens.primary).toBe('#4f46e5');
    expect(result.tokens.accent).toBe('#ec4899');
    expect(result.tokens.background).toBe('#ffffff');
    expect(result.tokens.text).toBe('#0f172a');
    expect(result.tokens.sansFont).toBe('Plus Jakarta Sans');
    expect(result.tokens.logoUrl).toBe('https://acme.com/brand-logo.svg');

    expect(result.opengraph.siteName).toBe('Acme');
    expect(result.opengraph.image).toBe('https://acme.com/assets/og-card.png');

    expect(result.tokens.palette).toHaveLength(10);
    expect(result.images.some((i) => (i.role === 'company.logo' || i.role === 'brand-asset') && i.format === 'svg')).toBe(true);
    expect(result.images.some((i) => ['product', 'lifestyle', 'decoration'].includes(i.role) && i.format === 'webp')).toBe(true);

    expect(result.business.offerings).toContain('Pipeline Forecasting');
    expect(result.business.offerings).toContain('AI Call Summaries');
    expect(result.business.ctas).toContain('Book a Demo');
    expect(result.business.ctas).toContain('Start Free Trial');
    expect(result.business.audiences.some((a) => /high-growth revenue teams/i.test(a))).toBe(true);
    expect(result.business.keyPages).toHaveLength(4);

    expect(result.copySamples.some((c) => /Unify CRM signals/.test(c))).toBe(true);
    expect(result.copySamples.some((c) => /boilerplate footer/.test(c))).toBe(false);
    expect(result.copySamples.some((c) => /should never appear/.test(c))).toBe(false);
  });

  test('falls back to same-origin nav links when no sitemap exists', async () => {
    const fetchFn = mockFetch({
      'https://fallback.example/': {
        body: `<html><head><title>Home - Fallback Studio</title></head><body>
          <nav><a href="/about">About</a><a href="https://external.example/x">External</a></nav>
          <main><p>We design durable industrial hardware for independent makers worldwide.</p></main>
        </body></html>`,
      },
      'https://fallback.example/about': {
        body: `<html><body><main><p>Founded in Portland to craft repairable tools that last decades.</p></main></body></html>`,
      },
    });

    const result = await crawlSite('https://fallback.example/', { maxPages: 4, fetchFn });
    expect(result.sitemapUrl).toBeNull();
    expect(result.sitemapTotalUrls).toBe(0);
    expect(result.pagesCrawled).toBe(2);
    expect(result.business.keyPages).toContain('https://fallback.example/about');
    expect(result.copySamples.some((c) => /Founded in Portland/.test(c))).toBe(true);
  });

  test('rejects blocked SSRF URLs immediately', async () => {
    await expect(crawlSite('http://127.0.0.1:8080/')).rejects.toThrow(/Blocked or invalid URL/);
  });

  test('stops early when homepage meets all media & copy quotas and extracts external CSS + inline SVG decorations', async () => {
    const fetched: string[] = [];
    const routes: Record<string, { body: string; contentType?: string }> = {
      'https://rich.example/': {
        body: `<html><head><title>RichCo</title><link rel="stylesheet" href="/css/theme.css" /></head><body>
          <nav><a href="/blog">Blog</a></nav>
          <main>
            <h1>Ship faster with RichCo</h1>
            <h2>Automated workflows for finance teams</h2>
            <h3>Real-time spend visibility across every team</h3>
            <blockquote>RichCo cut our monthly close from five days to four hours flat.</blockquote>
            <p>Built for modern finance leaders who want zero manual reconciliation.</p>
            <p>Connect your ERP in minutes with full audit trails and automated approvals.</p>
            <img src="/img/product-1.png" alt="Product dashboard view" width="800" height="500" />
            <img src="/img/product-2.png" alt="Mobile app UI screen" width="800" height="500" />
            <img src="/img/product-3.png" alt="Analytics chart interface" width="800" height="500" />
            <img src="/img/product-4.png" alt="Workflow app interface" width="800" height="500" />
            <img src="/img/product-5.png" alt="Desktop product demo" width="800" height="500" />
            <img src="/img/product-6.png" alt="Mobile device card UI" width="800" height="500" />
            <img src="/img/product-7.png" alt="Analytics dashboard screen" width="800" height="500" />
            <img src="/img/product-8.png" alt="Product chart workflow" width="800" height="500" />
            <img src="/img/product-9.png" alt="App screen overview" width="800" height="500" />
            <img src="/img/team-1.jpg" alt="Finance team collaborating" width="800" height="500" />
            <img src="/img/team-2.jpg" alt="Customer office meeting" width="800" height="500" />
            <img src="/img/team-3.jpg" alt="Founder workshop session" width="800" height="500" />
            <img src="/img/team-4.jpg" alt="Clinical team huddle" width="800" height="500" />
            <img src="/img/team-5.jpg" alt="Hospital leaders talking" width="800" height="500" />
            <img src="/img/team-6.jpg" alt="Office collaboration" width="800" height="500" />
            <img src="/img/team-7.jpg" alt="Customer success call" width="800" height="500" />
            <img src="/img/team-8.jpg" alt="Team portrait smiling" width="800" height="500" />
            <img src="/img/team-9.jpg" alt="Executive briefing" width="800" height="500" />
            <svg class="hero-wave-bg" width="400" height="200" viewBox="0 0 400 200"><path d="M0 100 Q 100 0 200 100 T 400 100 L 400 200 L 0 200 Z" fill="#2563eb" /><circle cx="50" cy="50" r="30" fill="#0f766e" /></svg>
          </main>
        </body></html>`,
      },
      'https://rich.example/css/theme.css': {
        contentType: 'text/css',
        body: `:root { --primary: #2563eb; } .hero { background-image: url('../img/hero-mesh.svg'); }`,
      },
      'https://rich.example/blog': {
        body: `<html><body><main><h1>Should not be fetched due to early stop</h1></main></body></html>`,
      },
    };
    const fetchFn: FetchFn = async (input) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      fetched.push(u);
      const entry = routes[u];
      if (!entry) return new Response('Not Found', { status: 404 });
      return new Response(entry.body, { status: 200, headers: { 'content-type': entry.contentType ?? 'text/html' } });
    };

    const result = await crawlSite('https://rich.example/', { maxPages: 4, fetchFn });
    expect(result.pagesCrawled).toBe(1);
    expect(fetched).not.toContain('https://rich.example/blog');
    expect(result.mediaQuotas.met).toBe(true);
    expect(result.images.some((i) => i.url === 'https://rich.example/img/hero-mesh.svg' && i.role === 'decoration')).toBe(true);
    expect(result.images.some((i) => i.url.startsWith('data:image/svg+xml;base64,') && i.role === 'decoration')).toBe(true);
  });

  test('enforces distinct semantic Brand Tokens (primary, accent, secondary, background, darkBackground)', async () => {
    const fetchFn = mockFetch({
      'https://distinct.example/': {
        body: `<html><head><title>Distinct</title><style>
          :root {
            --primary: #012f33;
            --accent: #ffe148;
            --secondary: #012f33;
            --color-teal: #0f766e;
            --background: #ffffff;
            --text: #012f33;
          }
        </style></head><body><main>
          <h1>Distinct semantic tokens for every card surface.</h1>
          <p>Ensure primary, accent, secondary, background, and darkBackground never duplicate each other.</p>
        </main></body></html>`,
      },
    });

    const result = await crawlSite('https://distinct.example/', { maxPages: 1, fetchFn });
    const semantic = [
      result.tokens.primary,
      result.tokens.accent,
      result.tokens.secondary,
      result.tokens.background,
      result.tokens.darkBackground,
    ];
    expect(semantic.every((hex): hex is string => typeof hex === 'string' && /^#[0-9a-f]{6}$/.test(hex))).toBe(true);
    expect(new Set(semantic).size).toBe(5);
    expect(result.tokens.secondary).not.toBe(result.tokens.darkBackground);
    expect(result.tokens.primary).toBe('#012f33');
    expect(result.tokens.accent).toBe('#ffe148');
    expect(result.tokens.background).toBe('#ffffff');
  });

  test('classifies portraits before product and prevents "charting" from triggering chart product role', async () => {
    const fetchFn = mockFetch({
      'https://care.example/': {
        body: `<html><head><title>CareAI</title></head><body><main>
          <h1>Clinical AI that reduces documentation burnout.</h1>
          <p>Built for home health agencies and clinicians across every visit.</p>
          <img src="/img/owner-quote.jpg" alt="&quot;75% less charting every week&quot; — Maria Lopez, Owner" width="600" height="600" />
          <img src="/img/nurse-sarah.webp" alt="Sarah Johnson, Home Health Nurse" width="600" height="600" />
          <img src="/img/dr-lee.avif" alt="Dr. Marcus Lee, CEO &amp; Founder Portrait" width="600" height="600" />
          <img src="/img/clinician-charting.jpg" alt="Clinician spending 75% less charting time with patients" width="800" height="500" />
          <img src="/img/analytics-chart.png" alt="Live analytics chart view" width="800" height="500" />
        </main></body></html>`,
      },
    });

    const result = await crawlSite('https://care.example/', { maxPages: 1, fetchFn });
    const byUrl = new Map(result.images.map((img) => [img.url, img.role]));

    expect(byUrl.get('https://care.example/img/owner-quote.jpg')).toBe('client.avatar');
    expect(byUrl.get('https://care.example/img/nurse-sarah.webp')).toBe('client.avatar');
    expect(byUrl.get('https://care.example/img/dr-lee.avif')).toBe('employee.avatar');
    expect(byUrl.get('https://care.example/img/clinician-charting.jpg')).toBe('lifestyle');
    expect(byUrl.get('https://care.example/img/analytics-chart.png')).toBe('product');
    expect(MEDIA_ROLE_DESCRIPTIONS.decoration).toMatch(/\.png.*bg-color.*under text/i);
  });

  test('pairs figure/blockquote testimonials with figcaption/cite authors and rejects short standalone author lines', async () => {
    const fetchFn = mockFetch({
      'https://proof.example/': {
        body: `<html><head><title>ProofCo</title></head><body><main>
          <h1>Trusted clinical proof</h1>
          <figure>
            <blockquote>&ldquo;ProofCo cut our clinicians&rsquo; charting time by 75% within the first two weeks.&rdquo;</blockquote>
            <figcaption>Sarah Johnson, Home Health Nurse</figcaption>
          </figure>
          <blockquote>
            <p>Our agency recovered twelve hours per clinician every week without disrupting EHR workflows.</p>
            <cite>Dr. Marcus Lee, Owner</cite>
          </blockquote>
          <figcaption>Sarah Johnson Home Health Nurse</figcaption>
          <blockquote>Too short quote here.</blockquote>
        </main></body></html>`,
      },
    });

    const result = await crawlSite('https://proof.example/', { maxPages: 1, fetchFn });
    const testimonials = result.business.testimonials ?? [];

    expect(testimonials).toHaveLength(2);
    expect(testimonials[0]).toEqual({
      quote: '“ProofCo cut our clinicians’ charting time by 75% within the first two weeks.”',
      author: 'Sarah Johnson, Home Health Nurse',
    });
    expect(testimonials[1]).toEqual({
      quote: 'Our agency recovered twelve hours per clinician every week without disrupting EHR workflows.',
      author: 'Dr. Marcus Lee, Owner',
    });
    expect(testimonials.some((t) => t.quote === 'Sarah Johnson Home Health Nurse')).toBe(false);
    expect(testimonials.every((t) => t.quote.length >= 40)).toBe(true);
  });

  test('records @font-face file URLs and does not download the font', async () => {
    const fetchFn = mockFetch({
      'https://acme.com/': {
        body: `<!doctype html><html><head>
          <title>Acme</title>
          <style>
            @font-face { font-family: "Acme Sans"; font-weight: 400; src: url("/fonts/acme-sans.woff2") format("woff2"); }
          </style>
          <link rel="stylesheet" href="/styles/app.css" />
        </head><body><main><h1>Acme charts the day.</h1><p>A sentence long enough to count as copy for the crawler.</p></main></body></html>`,
      },
      'https://acme.com/styles/app.css': {
        contentType: 'text/css',
        body: `@font-face { font-family: "Acme Mono"; font-weight: 500; src: url("./acme-mono.woff") format("woff"), url("./acme-mono.woff2") format("woff2"); }
@font-face { font-family: "Skip Me"; font-weight: 400; src: url("data:font/woff2;base64,AAAA") format("woff2"); }`,
      },
    });
    const result = await crawlSite('https://acme.com/', { maxPages: 1, fetchFn });
    expect(result.tokens.fontFaces).toEqual([
      { family: 'Acme Sans', weight: '400', url: 'https://acme.com/fonts/acme-sans.woff2' },
      { family: 'Acme Mono', weight: '500', url: 'https://acme.com/styles/acme-mono.woff2' },
    ]);
    const sans = result.tokens.fontDetails?.find((d) => d.family === 'Acme Sans');
    expect(sans).toMatchObject({
      url: 'https://acme.com/fonts/acme-sans.woff2',
      weight: '400',
    });
    expect(result.tokens.fontFaces?.some((face) => face.url.startsWith('data:'))).toBe(false);
  });
});
