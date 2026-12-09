// Chooses how an image sits in its frame: `contain` when cropping would cut what the image says,
// `cover` when it would not. A hand-set focal point used to be the only control, which made every
// card depend on someone guessing a percentage pair from a thumbnail.
import { defaultImages, inferMediaRole, type Kit, type MediaRole } from './kit';
import { defaultImageAspect } from './media-manifest';
import { sanitizeMediaPosition } from './families/shared';

export type MediaFit = 'contain' | 'cover';
export type FitReason = 'explicit' | 'role' | 'aspect' | 'default';
export type FitDecision = { fit: MediaFit; position: string; reason: FitReason };

const FITS = new Set<string>(['contain', 'cover']);
// Roles whose content is text, UI or a mark: cropping them removes the reason the image exists.
// og:image is deliberately absent — those files are often photographs and deserve the aspect test.
const CONTENT_ROLES = new Set<MediaRole>(['product', 'client.logo']);
// Roles where a centred crop is normally safe (people, texture).
const PHOTO_ROLES = new Set<MediaRole>(['lifestyle', 'employee.avatar', 'decoration']);
// A mark or an icon is drawn to be seen whole, whatever its role.
const IS_MARK = /^(?:icon|client-logo|logo)[-_]/i;
// Below this share of the shorter side, `cover` throws away too much of the image.
const MIN_RETAINED = 0.7;

const keyOf = (value?: string): string | null => (value?.startsWith('default:') ? value.slice('default:'.length) : null);

/**
 * @param frame the image box, when the layout knows it. A full-bleed hero passes the card size; a
 *   boxed thumbnail passes null, and the decision falls back to the media role alone.
 */
export function decideMediaFit(
  kit: Kit,
  opts: { values?: Record<string, string>; image?: string; frame?: { width: number; height: number } | null },
): FitDecision {
  const values = opts.values ?? {};
  const explicit = (values.mediaFit ?? '').trim().toLowerCase();
  const position = sanitizeMediaPosition(values.mediaPosition) ?? 'center';
  if (FITS.has(explicit)) return { fit: explicit as MediaFit, position, reason: 'explicit' };

  const key = keyOf(opts.image) ?? keyOf(values.image);
  const role = key ? inferMediaRole(key) : null;
  if (key && IS_MARK.test(key)) return { fit: 'contain', position, reason: 'role' };
  if (role && CONTENT_ROLES.has(role)) return { fit: 'contain', position, reason: 'role' };

  const file = key ? defaultImages(kit)[key] : undefined;
  const aspect = file ? defaultImageAspect(kit.dir, file) : null;
  const frame = opts.frame;
  if (aspect && frame && frame.width > 0 && frame.height > 0) {
    const frameAspect = frame.width / frame.height;
    const retained = Math.min(aspect, frameAspect) / Math.max(aspect, frameAspect);
    return { fit: retained < MIN_RETAINED ? 'contain' : 'cover', position, reason: 'aspect' };
  }

  // The file is there but its dimensions are not readable (AVIF, a corrupt header). Guessing
  // "cover" here is how a portrait got sliced, so an unreadable photo is fitted whole.
  if (file) return { fit: 'contain', position, reason: 'aspect' };
  // No file to measure (a remote URL): trust the role.
  if (role && PHOTO_ROLES.has(role)) return { fit: 'cover', position, reason: 'role' };
  return { fit: 'contain', position, reason: 'default' };
}