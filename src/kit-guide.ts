// Read a brand or style guide (file or https URL) and save its text into the brand-kit.
// All source text is untrusted DATA: it is only extracted and saved, never executed, and links are never followed.
import { existsSync } from 'node:fs';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

export type GuideKind = 'pdf' | 'md' | 'html' | 'txt' | 'url';
type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const MAX_FILE = 25 * 1024 * 1024;
const MAX_BODY = 2 * 1024 * 1024;
const MAX_CHARS = 200_000;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;

function htmlToText(html: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article)\s*>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
      }
      return named[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function pdfToText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

function privateHost(h: string): boolean {
  h = h.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h.includes(':')) return h === '::1' || h === '::' || /^(fc|fd|fe80)/.test(h) || h.startsWith('::ffff:');
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return /^\d+$/.test(h) || /^0x/i.test(h);
}

export function checkGuideUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error(`not a valid URL: ${raw}`); }
  if (u.protocol !== 'https:') throw new Error('guide URL must be https');
  if (u.username || u.password) throw new Error('guide URL must not contain credentials');
  if (u.hash) throw new Error('guide URL must not contain a fragment');
  if (privateHost(u.hostname)) throw new Error(`guide URL host is private or loopback: ${u.hostname}`);
  return u;
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > MAX_BODY) throw new Error('guide URL body is over 2 MB');
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BODY) { await reader.cancel(); throw new Error('guide URL body is over 2 MB'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

async function readUrl(src: string, fetchImpl: FetchFn): Promise<string> {
  let url = checkGuideUrl(src);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  for (let hops = 0; ; hops++) {
    const res = await fetchImpl(url.href, { redirect: 'manual', signal, headers: { accept: 'text/html,text/plain,application/pdf' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      if (hops >= MAX_REDIRECTS) throw new Error('guide URL redirected more than 3 times');
      url = checkGuideUrl(new URL(res.headers.get('location')!, url).href);
      continue;
    }
    if (!res.ok) throw new Error(`guide URL returned HTTP ${res.status}`);
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (type !== 'text/html' && type !== 'text/plain' && type !== 'application/pdf') throw new Error(`guide URL content type not accepted: ${type || 'none'}`);
    const body = await readCapped(res);
    if (type === 'application/pdf') return pdfToText(body);
    const text = new TextDecoder().decode(body);
    return type === 'text/html' ? htmlToText(text) : text;
  }
}

export async function readGuide(src: string, fetchImpl: FetchFn = fetch as FetchFn): Promise<{ text: string; kind: GuideKind }> {
  let text: string;
  let kind: GuideKind;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(src)) {
    kind = 'url';
    text = await readUrl(src, fetchImpl);
  } else {
    const ext = extname(src).toLowerCase();
    const map: Record<string, GuideKind> = { '.pdf': 'pdf', '.md': 'md', '.txt': 'txt', '.html': 'html', '.htm': 'html' };
    kind = map[ext];
    if (!kind) throw new Error(`unsupported guide file type "${ext || 'none'}" (use .pdf .md .txt .html .htm)`);
    const st = await stat(src);
    if (!st.isFile()) throw new Error(`not a file: ${src}`);
    if (st.size > MAX_FILE) throw new Error('guide file is over 25 MB');
    if (kind === 'pdf') text = await pdfToText(new Uint8Array(await Bun.file(src).arrayBuffer()));
    else {
      const raw = await Bun.file(src).text();
      text = kind === 'html' ? htmlToText(raw) : raw;
    }
  }
  if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS) + `\n\n[truncated at ${MAX_CHARS} characters]\n`;
  return { text, kind };
}

function label(src: string): string {
  if (/^https:\/\//i.test(src)) { const u = new URL(src); return u.host + u.pathname; }
  return basename(src);
}

export async function kitGuide(kitDir: string, src: string): Promise<{ file: string; chars: number }> {
  const { text, kind } = await readGuide(src);
  const dir = join(kitDir, 'sources');
  await mkdir(dir, { recursive: true });
  let file = join(dir, 'guide.md');
  for (let n = 2; existsSync(file); n++) file = join(dir, `guide.${n}.md`);
  const header = `<!-- source: ${label(src).replace(/-->/g, '--&gt;')} | date: ${new Date().toISOString().slice(0, 10)} | kind: ${kind} -->\n\n`;
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, header + text, { flag: 'wx' });
  await rename(tmp, file);
  return { file, chars: text.length };
}
