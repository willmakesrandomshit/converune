// Prepares files on this device before they are uploaded (and before they are encrypted).
// Phone photos (JPEG) and recordings (MP4, MOV, M4A) carry the place, the time and the phone model. None of that is sent.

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

const name4 = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
function* boxes(b, v, from, end) { // the parts of an MP4 or MOV file; throws when a part does not fit
  let at = from;
  while (at < end) {
    if (end - at < 8) { b.fill(0, at, end); return; }
    let size = v.getUint32(at), head = 8;
    if (size === 1) { if (end - at < 16) throw new Error('broken'); size = Number(v.getBigUint64(at + 8)); head = 16; } else if (size === 0) size = end - at;
    if (size < head || at + size > end) throw new Error('broken');
    yield { type: name4(b, at + 4), at, body: at + head, end: at + size };
    at += size;
  }
}
const blank = (b, x) => { b.set([0x66, 0x72, 0x65, 0x65], x.at + 4); b.fill(0, x.body, x.end); }; // becomes an empty "free" part, so nothing after it moves

function blankSamples(b, v, table) { // a track can also log the place while filming: wipe what it points to
  const t = Object.fromEntries([...boxes(b, v, table.body, table.end)].map((x) => [x.type, x.body]));
  const chunks = t.stco ?? t.co64, runs = t.stsc, sizes = t.stsz;
  if (chunks === undefined || runs === undefined || sizes === undefined) throw new Error('broken');
  const same = v.getUint32(sizes + 4), total = v.getUint32(sizes + 8), nRuns = v.getUint32(runs + 4);
  let sample = 0, run = 0;
  for (let c = 0, n = v.getUint32(chunks + 4); c < n && sample < total; c++) {
    let at = t.stco === undefined ? Number(v.getBigUint64(chunks + 8 + c * 8)) : v.getUint32(chunks + 8 + c * 4);
    while (run + 1 < nRuns && v.getUint32(runs + 8 + (run + 1) * 12) <= c + 1) run++;
    for (let k = v.getUint32(runs + 12 + run * 12); k > 0 && sample < total; k--, sample++) { const size = same || v.getUint32(sizes + 12 + sample * 4); b.fill(0, at, at + size); at += size; }
  }
}

/** Remove the place, date and phone model from an MP4, MOV or M4A without touching the picture or sound. Returns null if it cannot be read. */
export function cleanMp4(input) {
  const b = new Uint8Array(input), v = new DataView(b.buffer);
  let movie = false;
  const child = (x, ...path) => path.reduce((p, type) => p && [...boxes(b, v, p.body, p.end)].find((y) => y.type === type), x);
  const noDates = (x) => { if (x) b.fill(0, x.body + 4, x.body + (b[x.body] === 1 ? 20 : 12)); };
  try {
    if (b.length < 8 || name4(b, 4) !== 'ftyp') return null;
    for (const top of [...boxes(b, v, 0, b.length)]) {
      if (['meta', 'udta', 'uuid', 'free', 'skip'].includes(top.type)) blank(b, top);
      if (top.type !== 'moov') continue;
      movie = true;
      for (const x of [...boxes(b, v, top.body, top.end)]) {
        if (['meta', 'udta', 'uuid', 'free', 'skip'].includes(x.type)) blank(b, x);
        else if (x.type === 'mvhd') noDates(x);
        else if (x.type === 'trak') {
          const kind = child(x, 'mdia', 'hdlr');
          if (kind && name4(b, kind.body + 8) === 'meta') { const table = child(x, 'mdia', 'minf', 'stbl'); if (table) blankSamples(b, v, table); blank(b, x); continue; }
          noDates(child(x, 'tkhd')); noDates(child(x, 'mdia', 'mdhd'));
          for (const y of [...boxes(b, v, x.body, x.end)]) if (['meta', 'udta', 'uuid', 'free', 'skip'].includes(y.type)) blank(b, y);
        }
      }
    }
  } catch { return null; }
  return movie ? b : null;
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
  if (type || file.type === 'video/mp4' || file.type === 'audio/mp4') {
    const kind = type ?? file.type;
    if (file.size > limit) return file; // refused by size; nothing is sent
    const clean = cleanMp4(await file.arrayBuffer());
    if (!clean) throw new Error('This recording could not be read, so its location could not be removed');
    return new File([clean], type ? rename(file.name, kind === 'video/mp4' ? 'mp4' : 'm4a') : file.name, { type: kind });
  }
  const heic = /^image\/hei[cf]$/.test(file.type);
  if (file.type === 'image/jpeg') {
    const clean = cleanJpeg(new Uint8Array(await file.arrayBuffer()));
    // A phone's full 12 megapixels take ages on mobile data and look the same in a chat: large photos go at 2560 pixels, still sharp when opened.
    if (clean && clean.length > 1_200_000) { const small = await redraw(new Blob([clean], { type: 'image/jpeg' }), 2560, .86).catch(() => null); if (small && small.size < clean.length * .8 && small.size <= limit) return new File([small], file.name, { type: 'image/jpeg' }); }
    if (clean && clean.length <= limit) return new File([clean], file.name, { type: file.type });
  } else if (!heic && (!['image/png', 'image/webp'].includes(file.type) || file.size <= limit)) return file;
  for (const [scale, quality] of [[1, .86], [.625, .84], [.4, .8]]) {
    const smaller = await redraw(file, longest * scale, quality).catch(() => null);
    if (!smaller) throw new Error(heic ? 'This browser cannot read HEIC photos. Send it as a JPEG' : 'This picture could not be read');
    if (smaller.size <= limit) return new File([smaller], rename(file.name, 'jpg'), { type: 'image/jpeg' });
  }
  throw new Error('This picture is too large to send');
}

/** Width and height as shown, so a message can keep the room free before its picture has arrived. Null when it cannot be told quickly. */
export async function sizeOf(file) {
  try {
    if (file.type.startsWith('image/')) { const b = await createImageBitmap(file, { imageOrientation: 'from-image' }), r = [b.width, b.height]; b.close(); return r; }
    if (!file.type.startsWith('video/')) return null; const v = document.createElement('video'), url = URL.createObjectURL(file); v.preload = 'metadata'; v.muted = true;
    try { return await new Promise((ok) => { v.onloadedmetadata = () => ok(v.videoWidth ? [v.videoWidth, v.videoHeight] : null); v.onerror = () => ok(null); setTimeout(() => ok(null), 2500); v.src = url; }); } finally { v.removeAttribute('src'); URL.revokeObjectURL(url); }
  } catch { return null; }
}

/** A profile picture. A moving one (GIF or WebP) goes as it is, because redrawing keeps only its first frame; the server limits its size. */
export async function preparePicture(file, limit, longest) {
  if (file.type === 'image/webp') { const head = new Uint8Array(await file.slice(0, 21).arrayBuffer()); if (String.fromCharCode(...head.subarray(12, 16)) === 'VP8X' && head[20] & 2) return file; }
  return prepareFile(file, limit, longest);
}
