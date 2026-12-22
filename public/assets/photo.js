// Prepares files on this device before they are uploaded (and before they are encrypted).
// Phone photos carry the place they were taken, the time and the phone model. None of that is sent.

const orientationOf = (b, start, end) => { // the EXIF orientation tag, so a photo is not turned on its side
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), t = start + 6;
  if (end - t < 14) return 1;
  const le = v.getUint16(t) === 0x4949;
  if (!le && v.getUint16(t) !== 0x4d4d) return 1;
  const dir = t + v.getUint32(t + 4, le);
  if (dir + 2 > end) return 1;
  for (let i = 0, n = v.getUint16(dir, le); i < n; i++) {
    const at = dir + 2 + i * 12;
    if (at + 12 > end) break;
    if (v.getUint16(at, le) === 0x0112) { const o = v.getUint16(at + 8, le); return o >= 1 && o <= 8 ? o : 1; }
  }
  return 1;
};
const orientationSegment = (o) => Uint8Array.of(0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0);

/** Remove everything but the picture from a JPEG, without recompressing it. Returns null if the file is not a readable JPEG. */
export function cleanJpeg(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const keep = [];
  let orientation = 1, i = 2;
  const ascii = (at, text) => [...text].every((c, n) => b[at + n] === c.charCodeAt(0));
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    while (b[i + 1] === 0xff) i++;
    const marker = b[i + 1];
    if (marker === 0xd9) { // end of the picture: phones append previews and depth maps with their own location data
      const parts = [Uint8Array.of(0xff, 0xd8), ...(orientation > 1 ? [orientationSegment(orientation)] : []), ...keep, Uint8Array.of(0xff, 0xd9)];
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { out.set(p, at); at += p.length; }
      return out;
    }
    if (i + 4 > b.length) return null;
    const end = i + 2 + (b[i + 2] << 8 | b[i + 3]);
    if (end > b.length || end < i + 4) return null;
    const exif = marker === 0xe1 && ascii(i + 4, 'Exif');
    if (exif && orientation === 1) orientation = orientationOf(b, i + 4, end);
    // Kept: JFIF, the colour profile and Adobe's colour transform. Dropped: every other APP block and comments.
    const app = marker >= 0xe0 && marker <= 0xef;
    const needed = marker === 0xe0 && ascii(i + 4, 'JFIF') || marker === 0xe2 && ascii(i + 4, 'ICC_PROFILE') || marker === 0xee && ascii(i + 4, 'Adobe');
    let stop = end;
    if (marker === 0xda) { // picture data runs until the next real marker
      while (stop + 1 < b.length && !(b[stop] === 0xff && b[stop + 1] !== 0 && b[stop + 1] !== 0xff && !(b[stop + 1] >= 0xd0 && b[stop + 1] <= 0xd7))) stop++;
      if (stop + 1 >= b.length) return null;
    }
    if (marker !== 0xfe && (!app || needed)) keep.push(b.subarray(i, stop));
    i = stop;
  }
  return null;
}

const VIDEO = { 'video/quicktime': 'video/mp4', 'video/x-m4v': 'video/mp4' }, AUDIO = { 'audio/x-m4a': 'audio/mp4', 'audio/m4a': 'audio/mp4', 'audio/aac': 'audio/mp4' };
const rename = (name, ext) => (name.replace(/\.[^.]*$/, '') || 'file') + '.' + ext;

async function redraw(file, longest, quality) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality));
  } finally { bitmap.close?.(); }
}

/** The file to send: no location data, and a photo over the limit made smaller instead of refused. */
export async function prepareFile(file, limit, longest = 4096) {
  const type = VIDEO[file.type] ?? AUDIO[file.type];
  if (type) return new File([file], rename(file.name, type === 'video/mp4' ? 'mp4' : 'm4a'), { type });
  const heic = /^image\/hei[cf]$/.test(file.type);
  if (file.type === 'image/jpeg') {
    const clean = cleanJpeg(new Uint8Array(await file.arrayBuffer()));
    if (clean && clean.length <= limit) return new File([clean], file.name, { type: file.type });
  } else if (!heic && (!['image/png', 'image/webp'].includes(file.type) || file.size <= limit)) return file;
  for (const [scale, quality] of [[1, .86], [.625, .84], [.4, .8]]) {
    const smaller = await redraw(file, longest * scale, quality).catch(() => null);
    if (!smaller) throw new Error(heic ? 'This browser cannot read HEIC photos. Send it as a JPEG' : 'This picture could not be read');
    if (smaller.size <= limit) return new File([smaller], rename(file.name, 'jpg'), { type: 'image/jpeg' });
  }
  throw new Error('This picture is too large to send');
}
