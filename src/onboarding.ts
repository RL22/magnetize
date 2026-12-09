import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, readSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { newKit } from './kit-tools';
import { syncKitTheme } from './kit-theme';
import { inflateSync } from 'node:zlib';

export type BrandInputs = { brandName?: string; site?: string; primary?: string; logo?: string };
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(data: Buffer) { let crc = 0xffffffff; for (const b of data) crc = CRC_TABLE[(crc ^ b) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }

function readBoundedLogo(path: string, noFollow = false): Buffer {
  const fd = openSync(path, constants.O_RDONLY | (noFollow ? constants.O_NOFOLLOW : 0));
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 2_000_000) throw new Error('logo must be a PNG file up to 2 MB');
    const buffer = Buffer.alloc(2_000_001);
    let count = 0, n: number;
    while (count < buffer.length && (n = readSync(fd, buffer, count, buffer.length - count, null)) > 0) count += n;
    if (count > 2_000_000) throw new Error('logo must be a PNG file up to 2 MB');
    return buffer.subarray(0, count);
  } finally { closeSync(fd); }
}

// PNG is stored as data, never interpreted as markup. Bound both file and decoded canvas size.
export function validateLogoPng(data: Buffer) {
  if (data.length < 45 || data.length > 2_000_000 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('logo must be a PNG up to 2 MB');
  let offset = 8, first = true, sawData = false, sawEnd = false, dataEnded = false, palette = false, width = 0, height = 0, rowBytes = 0, colorType = -1;
  const parts: Buffer[] = [];
  while (offset + 12 <= data.length) {
    const length = data.readUInt32BE(offset), end = offset + 12 + length;
    if (end > data.length) throw new Error('invalid PNG chunk');
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (crc32(data.subarray(offset + 4, end - 4)) !== data.readUInt32BE(end - 4)) throw new Error('PNG checksum mismatch');
    if (first) {
      if (type !== 'IHDR' || length !== 13) throw new Error('invalid PNG header');
      width = data.readUInt32BE(offset + 8); height = data.readUInt32BE(offset + 12);
      if (!width || !height || width > 4096 || height > 4096 || width * height > 16_000_000) throw new Error('PNG dimensions are too large');
      const depth = data[offset + 16]; colorType = data[offset + 17];
      const channels: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };
      const depths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 4: [8, 16], 6: [8, 16] };
      if (!depths[colorType]?.includes(depth) || data[offset + 18] !== 0 || data[offset + 19] !== 0 || data[offset + 20] !== 0) throw new Error('unsupported PNG format; use a non-interlaced PNG');
      rowBytes = Math.ceil(width * channels[colorType] * depth / 8);
      if ((rowBytes + 1) * height > 64_000_000) throw new Error('decoded PNG is too large');
      first = false;
    } else if (type === 'IHDR') throw new Error('duplicate PNG header');
    if (type === 'PLTE') { if (sawData || palette || colorType === 0 || colorType === 4 || !length || length > 768 || length % 3) throw new Error('invalid PNG palette'); palette = true; }
    if (type === 'IDAT') { if (dataEnded) throw new Error('invalid PNG data order'); sawData = true; parts.push(data.subarray(offset + 8, end - 4)); }
    else if (sawData) dataEnded = true;
    if (!['IHDR', 'PLTE', 'IDAT', 'IEND'].includes(type) && /^[A-Z]/.test(type)) throw new Error('unsupported PNG chunk');
    if (type === 'IEND') { if (length !== 0 || end !== data.length) throw new Error('invalid PNG ending'); sawEnd = true; break; }
    offset = end;
  }
  if (!sawData || !sawEnd || (colorType === 3 && !palette)) throw new Error('incomplete PNG');
  let decoded: Buffer;
  try { decoded = inflateSync(Buffer.concat(parts), { maxOutputLength: (rowBytes + 1) * height + 1 }); }
  catch { throw new Error('invalid compressed PNG data'); }
  if (decoded.length !== (rowBytes + 1) * height) throw new Error('invalid PNG row data');
  for (let row = 0; row < height; row++) if (decoded[row * (rowBytes + 1)] > 4) throw new Error('invalid PNG filter');
  return { width, height };
}

export function readBrandLogo(dir: string): Buffer {
  const base = realpathSync(dir);
  if (existsSync(join(base, '.dialed-incomplete'))) throw new Error('brand kit initialization was interrupted');
  const file = realpathSync(join(base, 'assets/logo.png'));
  if (!file.startsWith(base + '/')) throw new Error('logo is outside brand kit');
  // The kit owner is trusted not to replace parent directories concurrently.
  const data = readBoundedLogo(file, true);
  validateLogoPng(data);
  return data;
}

export function initBrandKit(name: string, input: BrandInputs, kitsDir?: string) {
  if (input.brandName !== undefined && (!input.brandName.trim() || input.brandName.length > 80 || /[<>\u0000-\u001f\u007f]/.test(input.brandName))) throw new Error('brand name must be plain text up to 80 characters');
  let site: string | undefined;
  if (input.site !== undefined) {
    let url: URL;
    try { url = new URL(input.site); } catch { throw new Error('site must be an HTTPS URL'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('site must be an HTTPS URL without credentials or a fragment');
    site = url.href;
  }
  if (input.primary !== undefined && !/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(input.primary)) throw new Error('primary color must be a hex color');
  let logo: Buffer | undefined, dimensions: { width: number; height: number } | undefined;
  if (input.logo !== undefined) {
    logo = readBoundedLogo(input.logo); dimensions = validateLogoPng(logo);
  }
  return newKit(name, kitsDir, (dir) => {
  const configPath = join(dir, 'kit.json'), config = JSON.parse(readFileSync(configPath, 'utf8'));
  config.brandName = input.brandName?.trim() || name;
  config.logoAlt = config.brandName;
  if (site) config.homeUrl = site;
  config.footer = 'Draft brand kit · review and replace sample content.';
  config.figureNote = 'Placeholder · replace with verified brand content.';
  const claimsPath = join(dir, 'rules/claims.json'), claims = JSON.parse(readFileSync(claimsPath, 'utf8'));
  claims.name = config.brandName; claims.productNames = []; claims.owners = []; claims.ownerLabel = 'the customer'; claims.allowedUrls = [config.homeUrl];
  writeFileSync(claimsPath, JSON.stringify(claims, null, 2) + '\n');
  writeFileSync(join(dir, 'sources/brand.json'), '{"sources":[]}\n');
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
  if (input.primary) {
    const tokensPath = join(dir, 'tokens.json'), tokens = JSON.parse(readFileSync(tokensPath, 'utf8'));
    tokens.colors['color-primary'] = input.primary;
    // Kits carry both the daisyUI name and the canonical one; keep them in step or the theme
    // writer (which reads the canonical key first) renders the starter colour.
    tokens.colors.primary = input.primary;
    writeFileSync(tokensPath, JSON.stringify(tokens, null, 2) + '\n');
    const themePath = join(dir, 'theme.css'), theme = readFileSync(themePath, 'utf8');
    writeFileSync(themePath, theme.replace(/(--color-primary:\s*)#[a-f\d]+/i, `$1${input.primary}`));
  }
  if (logo && dimensions) {
    writeFileSync(join(dir, 'assets/logo.png'), logo, { flag: 'wx' });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${dimensions.width}" height="${dimensions.height}" viewBox="0 0 ${dimensions.width} ${dimensions.height}"><image width="${dimensions.width}" height="${dimensions.height}" href="data:image/png;base64,${logo.toString('base64')}"/></svg>\n`;
    writeFileSync(join(dir, 'assets/logo.svg'), svg);
    writeFileSync(join(dir, 'assets/logo-on-dark.svg'), svg);
  }
  writeFileSync(join(dir, 'onboarding.json'), JSON.stringify({ source: 'user-provided', automaticallyExtracted: false, provided: { brandName: !!input.brandName, site: !!site, primary: !!input.primary, logo: !!logo }, note: 'Brand name defaults to the kit name; other unprovided details remain sample placeholders. Review before use.' }, null, 2) + '\n');
  syncKitTheme(dir);
  });
}
