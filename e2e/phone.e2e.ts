// The things a phone gets wrong first: width, the drawer, big photos with location data, and staying at the newest message.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
const browser = await chromium.launch();
try {
  const a = await reg(base, 'maya'), b = await reg(base, 'phone');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Lantern Club', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, b.token);
  const chan = c.channels[0].id;
  for (let i = 0; i < 12; i++) await call(base, 'POST', `/channels/${chan}/messages`, a.token, { content: `Message ${i} with enough words to wrap on a phone screen` });
  const p = await (await browser.newContext({ ...devices['iPhone 14'] })).newPage();
  p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), b.token);
  await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); await p.waitForSelector('#msgs li');
  const width = () => p.evaluate(() => document.querySelector('#chat')!.getBoundingClientRect().width / innerWidth);
  assert.equal(await width(), 1, 'the conversation uses the whole width');
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('input,textarea,select')].filter((e) => !['file', 'checkbox', 'radio', 'range'].includes((e as HTMLInputElement).type) && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || (e as HTMLInputElement).name)), [], 'an iPhone zooms the page when a smaller field is tapped');
  await p.tap('#phoneChannels'); await p.waitForSelector('#communities button:visible');
  await p.touchscreen.tap(380, 300); await p.waitForFunction(() => !document.querySelector('#channels')!.classList.contains('open'));
  await p.tap('#searchbtn'); await p.waitForSelector('#search:focus'); await p.tap('#searchbtn');
  // A sideways photo over the 10 MB limit for pictures, with a place and a phone model inside.
  const raw = Buffer.from(await p.evaluate(async () => {
    const cv = document.createElement('canvas'); cv.width = 4800; cv.height = 3600; const x = cv.getContext('2d')!, d = x.createImageData(4800, 3600);
    for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : Math.random() * 255;
    x.putImageData(d, 0, 0);
    const blob = await new Promise<Blob>((r) => cv.toBlob((v) => r(v!), 'image/jpeg', .95)); let s = ''; for (const n of new Uint8Array(await blob.arrayBuffer())) s += String.fromCharCode(n); return btoa(s);
  }), 'base64');
  const tiff = Buffer.alloc(26); tiff.write('MM'); tiff.writeUInt16BE(42, 2); tiff.writeUInt32BE(8, 4); tiff.writeUInt16BE(1, 8); tiff.writeUInt16BE(0x112, 10); tiff.writeUInt16BE(3, 12); tiff.writeUInt32BE(1, 14); tiff.writeUInt16BE(6, 18);
  const body = Buffer.concat([Buffer.from('Exif\0\0'), tiff, Buffer.from('SECRET PLACE')]), head = Buffer.from([0xff, 0xe1, 0, body.length + 2]);
  const photo = Buffer.concat([raw.subarray(0, 2), head, body, raw.subarray(2)]);
  assert.ok(photo.length > 10e6);
  await p.setInputFiles('#file', { name: 'IMG_1.jpg', mimeType: 'image/jpeg', buffer: photo });
  await p.waitForSelector('#staged:has-text("IMG_1")'); await p.tap('#send');
  await p.waitForFunction(() => { const i = document.querySelector('#msgs .atts img') as HTMLImageElement | null; return !!i && i.naturalHeight > i.naturalWidth; });
  const fromEnd = () => p.evaluate(() => { const t = document.querySelector('#msgs')!; return t.scrollHeight - t.scrollTop - t.clientHeight; });
  await p.waitForTimeout(300); assert.ok(await fromEnd() < 3, 'the new picture is in view');
  await p.setViewportSize({ width: 390, height: 400 }); await p.waitForTimeout(300); assert.ok(await fromEnd() < 3, 'the keyboard does not hide the newest message');
  const list = (await call(base, 'GET', `/channels/${chan}/messages`, b.token)).data.messages.flatMap((m: any) => m.attachments ?? []);
  assert.equal(list.length, 1);
  const stored = Buffer.from(await (await fetch(`${base}/api/files/${list[0].id}`, { headers: { authorization: 'Bearer ' + b.token } })).arrayBuffer());
  assert.equal(stored.includes('SECRET PLACE'), false); assert.ok(stored.length <= 10e6);
  console.log('phone: full width, drawer, search, big sideways photo without its location, newest message stays in view OK');
} finally { await browser.close(); await app.close(); }
