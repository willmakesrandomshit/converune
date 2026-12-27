// Converune's own stickers: in the sticker tab of every chat, encrypted ones too, sent and seen on a phone as a picture.
import assert from 'node:assert/strict';
import { chromium } from 'playwright'; import { createApp } from '../src/server.ts'; import { call, reg } from '../test/helpers.ts';
const S = process.env.SHOTS, app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, [a, z] = [await reg(base, 'mia_m'), await reg(base, 'leo_l')], b = await chromium.launch(), errors: string[] = [];
for (const secret of [false, true]) {
  const c = (await call(base, 'POST', '/communities', a.token, { name: secret ? 'Secret Club' : 'The Gang', encrypted: secret })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; await call(base, 'POST', `/invites/${code}/join`, z.token);
  const open = async (token: string) => { const x = await b.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }), p = await x.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => errors.push(e.message)); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), token); await p.goto(base + '/app#/chat/' + c.channels[0].id); await p.waitForSelector(secret ? '#text:enabled[placeholder="Encrypted message"]' : '#text:enabled', { timeout: 20000 }); return p; };
  const A = await open(a.token), Z = await open(z.token);
  await A.tap('#emobtn'); await A.tap('.etabs [data-tab=stickers]'); assert.equal(await A.locator('[aria-label="Converune stickers"] button').count(), 12);
  assert.ok(await A.locator('.stickerpane img').evaluateAll(async (imgs) => { await Promise.all(imgs.map((i) => (i as HTMLImageElement).decode())); return imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0); }), 'every one draws');
  if (S && !secret) await A.screenshot({ path: `${S}/stickers-panel.png` });
  await A.tap('[aria-label="Sticker party"]'); if ((await A.inputValue('#text')).trim()) await A.tap('#send');
  await Z.waitForSelector('#msgs img.sticker[alt="party sticker"]'); assert.ok(!(await Z.locator('#msgs').innerText()).includes(':cv.'));
  if (S && !secret) { await Z.waitForTimeout(600); await Z.screenshot({ path: `${S}/stickers-sent.png` }); }
  for (const p of [A, Z]) await p.context().close();
}
assert.deepEqual(errors, []); await b.close(); await app.close(); console.log('stickers: twelve in the panel, sent and seen, plain and encrypted OK');
