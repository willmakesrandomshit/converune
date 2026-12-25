import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain browser module, no types
import { preparePicture } from '../public/assets/photo.js';

/** The first bytes of a WebP file: VP8X, whose 0x02 flag says it moves. Padded so it is over the still-picture limit. */
function webp(flags: number) {
  const b = new Uint8Array(600_000);
  b.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0); b.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8); b[20] = flags;
  return new File([b], 'me.webp', { type: 'image/webp' });
}

test('a moving WebP keeps moving: it is sent as it is, not redrawn as one still frame', async () => {
  const file = webp(0x02);
  assert.equal(await preparePicture(file, 500_000, 640), file);
});

test('a large still WebP is still made smaller', async () => {
  // Node has no canvas, so reaching the redraw is what shows it was not passed through.
  await assert.rejects(preparePicture(webp(0), 500_000, 640), /could not be read/);
});
