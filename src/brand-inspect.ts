// Inspect an explicitly supplied local snapshot. No HTML scripts or resource URLs are loaded.
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

type Candidate = { field: 'brandName' | 'primaryColor'; value: string; evidence: string };
const LIMIT = 1_048_576;

function readHtml(path: string): Buffer {
  const fd = openSync(path, 'r');
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > LIMIT) throw new Error('HTML file is too large or not a regular file');
    const bytes = Buffer.alloc(LIMIT + 1); let length = 0, n: number;
    while (length < bytes.length && (n = readSync(fd, bytes, length, bytes.length - length, null)) > 0) length += n;
    if (length > LIMIT) throw new Error('HTML file is too large');
    return bytes.subarray(0, length);
  } finally { closeSync(fd); }
}

export async function inspectBrandHtml(path: string, assertedUrl: string) {
  let url: URL;
  try { url = new URL(assertedUrl); } catch { throw new Error('source must be an HTTPS URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('source must be an HTTPS URL without credentials, query, or fragment');
  const bytes = readHtml(path);
  let html: string;
  try { html = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('HTML must be UTF-8'); }
  if (html.includes('\0')) throw new Error('HTML contains unsupported binary data');
  const candidates: Candidate[] = [];
  const addName = (value: string | null, evidence: string) => {
    if (candidates.length >= 30) return;
    const clean = value?.trim().replace(/\s+/g, ' ') ?? '';
    if (clean && clean.length <= 80 && !/[<>\u0000-\u001f\u007f]/.test(clean) && !candidates.some(item => item.field === 'brandName' && item.value === clean)) candidates.push({ field: 'brandName', value: clean, evidence });
  };
  let title = '';
  const rewriter = new HTMLRewriter()
    .on('head meta', { element(element) {
      const property = element.getAttribute('property')?.toLowerCase(), name = element.getAttribute('name')?.toLowerCase(), content = element.getAttribute('content');
      if (property === 'og:site_name') addName(content, 'meta[property="og:site_name"]');
      if (name === 'application-name') addName(content, 'meta[name="application-name"]');
      if (candidates.length < 30 && name === 'theme-color' && content && /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(content) && !candidates.some(item => item.field === 'primaryColor' && item.value.toLowerCase() === content.toLowerCase())) candidates.push({ field: 'primaryColor', value: content, evidence: 'meta[name="theme-color"]' });
    } })
    .on('head title', { text(chunk) { if (title.length < 200) title += chunk.text.slice(0, 200 - title.length); } });
  await rewriter.transform(new Response(html)).arrayBuffer();
  addName(title, 'title');
  return {
    source: { kind: 'user-supplied-html', assertedUrl: url.href, assertion: 'URL supplied by user; origin was not verified', importedAt: new Date().toISOString(), sha256: createHash('sha256').update(bytes).digest('hex') },
    candidates: candidates.slice(0, 30),
    note: 'Observed metadata is a suggestion; review it before using it to initialize a kit.',
  };
}
