import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
// @ts-ignore plain JS module shared with the browser
import { cleanJpeg, cleanMp4 } from '../public/assets/photo.js';

const seg = (marker: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
const gps = Buffer.from('GPS 51.5007 -0.1246');
const exif = (orientation: number, le = false) => {
  const t = Buffer.alloc(26);
  const w16 = (v: number, at: number) => le ? t.writeUInt16LE(v, at) : t.writeUInt16BE(v, at), w32 = (v: number, at: number) => le ? t.writeUInt32LE(v, at) : t.writeUInt32BE(v, at);
  t.write(le ? 'II' : 'MM', 0, 'latin1'); w16(42, 2); w32(8, 4); w16(1, 8); w16(0x0112, 10); w16(3, 12); w32(1, 14); w16(orientation, 18);
  return seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t, gps]));
};
const jfif = seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')), icc = seg(0xe2, Buffer.from('ICC_PROFILE\0colour')), adobe = seg(0xee, Buffer.from('Adobe\0d'));
const tables = seg(0xdb, Buffer.alloc(65, 1)), scan = (b: number[]) => Buffer.concat([seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from(b)]);
const SOI = Buffer.from([0xff, 0xd8]), EOI = Buffer.from([0xff, 0xd9]);
const photo = (o = 1, le = false) => Buffer.concat([SOI, jfif, exif(o, le), seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0' + gps)), icc, seg(0xe2, Buffer.from('MPF\0' + gps)), seg(0xed, gps), adobe, seg(0xfe, gps), tables,
  scan([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4]), tables, scan([5, 6]), EOI, SOI, exif(1), EOI]);

test('photos lose their location, time and phone model, and keep the picture and colours', () => {
  const out = Buffer.from(cleanJpeg(photo()));
  assert.equal(out.includes('GPS'), false);
  assert.equal(out.includes('Exif'), false);
  assert.deepEqual(out, Buffer.concat([SOI, jfif, icc, adobe, tables, scan([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4]), tables, scan([5, 6]), EOI]));
  assert.deepEqual(Buffer.from(cleanJpeg(out)), out);
});

test('a sideways photo stays the right way up without its other details', () => {
  for (const le of [false, true]) {
    const out = Buffer.from(cleanJpeg(photo(6, le)));
    assert.equal(out.includes('GPS'), false);
    const at = out.indexOf('Exif\0\0');
    assert.ok(at > 0);
    assert.equal(out.readUInt16BE(at + 6 + 18), 6);
    assert.equal(out.readUInt16BE(at - 2), 34);
  }
});

test('broken or truncated files are refused, never passed through as clean', () => {
  const whole = photo();
  for (const bad of [Buffer.alloc(0), Buffer.from('nope'), whole.subarray(0, 60), whole.subarray(0, whole.length - (EOI.length + SOI.length + exif(1).length + EOI.length)), Buffer.concat([SOI, Buffer.from([0xff, 0xe1, 0xff, 0xff])])]) assert.equal(cleanJpeg(bad), null);
});

test('videos lose their location, dates, phone model and location track, and nothing moves', () => {
  const box = (type: string, ...parts: Buffer[]) => { const body = Buffer.concat(parts), h = Buffer.alloc(8); h.writeUInt32BE(body.length + 8); h.write(type, 4, 'latin1'); return Buffer.concat([h, body]); };
  const u32 = (...n: number[]) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x, i * 4)); return b; };
  const ftyp = box('ftyp', Buffer.from('qt  \0\0\0\0')), date = 0x5eadbeef;
  const at = ftyp.length + 8, mdat = box('mdat', Buffer.from('PICTURE1'), gps, Buffer.from('PICTURE2'), gps);
  const track = (kind: string, sizes: number[], chunks: number[]) => box('trak', box('tkhd', u32(0, date, date, 1)), box('udta', gps), box('mdia', box('mdhd', u32(0, date, date, 600)), box('hdlr', u32(0, 0), Buffer.from(kind)),
    box('minf', box('stbl', box('stsz', u32(0, 0, sizes.length, ...sizes)), box('stsc', u32(0, 1, 1, 1, 1)), box('stco', u32(0, chunks.length, ...chunks))))));
  const file = Buffer.concat([ftyp, mdat, box('moov', box('mvhd', u32(0, date, date, 600)), track('vide', [8, 8], [at, at + 8 + gps.length]), track('meta', [gps.length, gps.length], [at + 8, at + 16 + gps.length]), box('meta', gps)), box('uuid', gps)]);
  const before = Buffer.from(file), out = Buffer.from(cleanMp4(new Uint8Array(file).buffer)!);
  assert.equal(out.length, file.length); assert.deepEqual(file, before);
  assert.equal(out.includes('GPS'), false); assert.equal(out.includes(u32(date)), false);
  assert.equal(out.indexOf('PICTURE1'), file.indexOf('PICTURE1')); assert.equal(out.indexOf('PICTURE2'), file.indexOf('PICTURE2'));
  assert.equal(out.indexOf('vide'), file.indexOf('vide'));
  for (const bad of [Buffer.alloc(0), Buffer.from('nope nope nope'), file.subarray(0, file.length - 5), ftyp]) assert.equal(cleanMp4(new Uint8Array(bad).buffer), null);
});

test('iPhone videos and voice notes are accepted, other files with a similar header are not', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const u = await reg(base, 'maya'), c = (await call(base, 'POST', '/communities', u.token, { name: 'Open', encrypted: false, e2ee: false })).data;
    const send = async (brand: string, type: string) => {
      const body = Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftyp' + brand + '\0\0\0\0', 'latin1'), Buffer.alloc(40, 7)]);
      const r = await fetch(`${base}/api/channels/${c.channels[0].id}/attachments?name=x`, { method: 'POST', headers: { authorization: 'Bearer ' + u.token, 'content-type': type }, body });
      return [r.status, (await r.json() as { mime?: string }).mime];
    };
    assert.deepEqual(await send('qt  ', 'video/mp4'), [201, 'video/mp4']);
    assert.deepEqual(await send('iso5', 'audio/mp4'), [201, 'audio/mp4']);
    assert.deepEqual(await send('M4A ', 'video/mp4'), [201, 'audio/mp4']);
    assert.equal((await send('heic', 'image/heic'))[0], 415);
    assert.equal((await send('evil', 'video/mp4'))[0], 415);
  } finally { await app.close(); }
});
