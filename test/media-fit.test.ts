// The fit rule replaces a hand-set focal point: it reads the media role and the image's own shape,
// and only crops when the crop keeps what the image says.
import { expect, test } from 'bun:test';
import { DEFAULT_KIT_DIR, loadKit } from '../src/kit';
import { decideMediaFit } from '../src/media-fit';

const kit = loadKit(DEFAULT_KIT_DIR);

test('product media and logos are fitted whole, never cropped', () => {
  for (const image of ['default:product-1', 'default:og-image-1', 'default:client-logo-1']) {
    const decision = decideMediaFit(kit, { image });
    expect(decision.fit).toBe('contain');
    expect(decision.reason).toBe('role');
  }
});

test('a photo fills a frame close to its own shape', () => {
  // lifestyle-1 is 1600x1200 (4:3); a 4:3 frame loses almost nothing to a centre crop.
  expect(decideMediaFit(kit, { image: 'default:lifestyle-1', frame: { width: 1600, height: 1200 } })).toMatchObject({
    fit: 'cover',
    reason: 'aspect',
  });
});

test('a photo is fitted whole when the frame would cut it', () => {
  // The same 4:3 photo in a tall narrow box keeps only ~40% of its width under `cover`.
  expect(decideMediaFit(kit, { image: 'default:lifestyle-1', frame: { width: 480, height: 900 } })).toMatchObject({
    fit: 'contain',
    reason: 'aspect',
  });
});

test('a hand-set fit wins over the rule, and a focal point is passed through', () => {
  expect(decideMediaFit(kit, { values: { mediaFit: 'cover' }, image: 'default:product-1' })).toMatchObject({
    fit: 'cover',
    reason: 'explicit',
  });
  const manual = decideMediaFit(kit, { values: { mediaPosition: '20% 50%' }, image: 'default:lifestyle-1' });
  expect(manual.position).toBe('20% 50%');
  // With nothing set, the anchor is centre — the old fixed "center 30%" is gone.
  expect(decideMediaFit(kit, { image: 'default:lifestyle-1', frame: { width: 1600, height: 1200 } }).position).toBe('center');
});

test('an image with no shape information falls back to its role', () => {
  // AVIF and remote URLs never reach the dimension probe.
  expect(decideMediaFit(kit, { image: 'https://example.com/photo.jpg' })).toMatchObject({ fit: 'contain', reason: 'default' });
  expect(decideMediaFit(kit, { image: 'default:avatar-1' })).toMatchObject({ fit: 'cover', reason: 'role' });
});