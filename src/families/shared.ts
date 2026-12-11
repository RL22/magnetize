import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultImages, type Kit } from '../kit';
import type { AssetSpec } from '../copy';
import { fontFormat, remoteFontFaceCss } from '../fonts';

export type Resolved = { values: Record<string, string>; agency: string };
export type ToHtml = (r: Resolved, spec: AssetSpec, kit: Kit) => string;

export const LABEL = 'Unofficial concept';

export const esc = (s: string) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// Single pass, so a slot value containing "{{x}}" is never expanded. Unknown placeholders throw.
export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (!Object.hasOwn(vars, key)) throw new Error(`unresolved template slot {{${key}}}`);
    return vars[key];
  });
}

const cache = new Map<string, string>();
const dataUri = (path: string, mime: string) => {
  let hit = cache.get(path);
  if (!hit) cache.set(path, (hit = `data:${mime};base64,${readFileSync(path).toString('base64')}`));
  return hit;
};
const MIME: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
};
const mimeFor = (file: string): string => MIME[file.split('.').pop()?.toLowerCase() ?? ''] ?? 'image/svg+xml';

// Brand art lives in the kit. logo-on-dark.svg is the variant for dark slides.
export const asset = (kit: Kit, rel: string) => dataUri(join(kit.dir, 'assets', rel), mimeFor(rel));
export const style = (kit: Kit, file: string) => readFileSync(join(kit.dir, 'styles', file), 'utf8');

// The figure stays large; its unit and qualifier words are set small so long facts fit.
export function figure(text: string): string {
  const m = /^(.*?)([<>~+$]?\d[\d,.]*(?:[-–]\d[\d,.]*)?[%+x]?)(.*)$/.exec(text);
  if (!m) return esc(text);
  const small = (s: string) => (s.trim() ? `<span style="display:block;font-size:.34em;line-height:1.2;letter-spacing:0">${esc(s.trim())}</span>` : '');
  return `${small(m[1])}${esc(m[2])}${small(m[3])}`;
}

export function fontCss(kit: Kit): string {
  const rules: string[] = [];
  for (const face of kit.config.fonts ?? []) {
    const remote = remoteFontFaceCss(face);
    if (remote) {
      rules.push(remote);
      continue;
    }
    const file = face.file?.trim();
    if (!file) continue;
    const path = join(kit.dir, 'fonts', file);
    if (!existsSync(path)) continue;
    const format = fontFormat(file) ?? 'woff2';
    rules.push(
      `@font-face { font-family: "${face.family}"; font-weight: ${face.weight}; font-display: block; src: url("${dataUri(path, 'font/woff2')}") format("${format}"); }`,
    );
  }
  return rules.join('\n');
}

export const template = (kit: Kit, family: string, file = 'template.html') =>
  readFileSync(join(kit.dir, 'templates', family, file), 'utf8');

// An image slot value is "default:<key>"; check has already rejected unknown keys.
export function imageUri(kit: Kit, value: string): string {
  const file = defaultImages(kit)[value.replace(/^default:/, '')];
  if (!file) throw new Error(`unknown default image "${value}"`);
  return dataUri(join(kit.dir, 'assets', 'defaults', file), mimeFor(file));
}

const MEDIA_POSITION_RE = /^\d{1,3}%\s+\d{1,3}%$/;

export function sanitizeMediaPosition(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return MEDIA_POSITION_RE.test(trimmed) ? trimmed.replace(/\s+/, ' ') : null;
}

export function resolveMediaPosition(values: Record<string, string>, spec?: AssetSpec): string | null {
  return sanitizeMediaPosition(values.mediaPosition ?? spec?.slots?.mediaPosition);
}

/**
 * A dimmed, cover-scaled echo of the same image behind it, so a contained photo never sits on bare
 * card colour. Hidden automatically when the image covers its frame.
 */
export function mediaFillCss(kit: Kit, value?: string): string {
  if (!value) return '';
  let uri: string;
  try {
    uri = imageUri(kit, value);
  } catch {
    return '';
  }
  return `background-image: linear-gradient(rgba(0,0,0,0.34), rgba(0,0,0,0.34)), url("${uri}");background-size: cover;background-position: center;background-repeat: no-repeat;`;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function injectAttr(openTag: string, attr: string, value: string): string {
  if (new RegExp(`\\b${escapeRegExp(attr)}=`, 'i').test(openTag)) return openTag;
  return openTag.replace(/(\s*\/?)>$/, ` ${attr}="${esc(value)}"$1>`);
}

function injectObjectPosition(openTag: string, pos: string): string {
  const styleRe = /\bstyle="([^"]*)"/i;
  if (styleRe.test(openTag)) {
    return openTag.replace(styleRe, (_m, existing: string) => {
      const cleaned = existing.replace(/object-position\s*:[^;]*;?/gi, '').trim();
      const sep = cleaned && !cleaned.endsWith(';') ? ';' : '';
      return `style="${cleaned}${sep}object-position:${pos};"`;
    });
  }
  return openTag.replace(/(\s*\/?)>$/, ` style="object-position:${pos};"$1>`);
}

// Instrument raw HTML template elements inside <body> with data-slot / data-media-slot
// (and optional object-position) before placeholder expansion so DOM structure stays identical.
export function annotateTemplateSlots(
  html: string,
  textSlots: Record<string, string>,
  mediaSlots: Record<string, string> = {},
  mediaPosition: string | null = null,
): string {
  const bodyIdx = html.search(/<body\b[^>]*>/i);
  const head = bodyIdx >= 0 ? html.slice(0, bodyIdx) : '';
  let body = bodyIdx >= 0 ? html.slice(bodyIdx) : html;

  for (const [placeholder, slotName] of Object.entries(textSlots)) {
    const ph = escapeRegExp(placeholder);
    const re = new RegExp(`(<[a-zA-Z][a-zA-Z0-9-]*\\b[^>]*>)(\\s*(?:&ldquo;|“)?\\s*\\{\\{${ph}\\}\\})`, 'g');
    body = body.replace(re, (_m, openTag: string, trailing: string) => {
      return `${injectAttr(openTag, 'data-slot', slotName)}${trailing}`;
    });
  }

  for (const [placeholder, slotName] of Object.entries(mediaSlots)) {
    const ph = escapeRegExp(placeholder);
    const re = new RegExp(`<img\\b[^>]*\\bsrc="\\{\\{${ph}\\}\\}"[^>]*>`, 'gi');
    body = body.replace(re, (imgTag: string) => {
      let updated = injectAttr(imgTag, 'data-media-slot', slotName);
      if (mediaPosition) updated = injectObjectPosition(updated, mediaPosition);
      return updated;
    });
  }

  return head + body;
}
