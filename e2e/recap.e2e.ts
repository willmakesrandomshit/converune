// Your 2026: reached with /recap and from your own card, counts an open rune and an encrypted one, and saves a picture.
import assert from 'node:assert/strict';
import { chromium } from 'playwright'; import { createApp } from '../src/server.ts'; import { call, reg } from '../test/helpers.ts';
const S = process.env.SHOTS, app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, a = await reg(base, 'mia_m'), b = await chromium.launch(), errors: string[] = [];
const open = (await call(base, 'POST', '/communities', a.token, { name: 'The Gang', encrypted: false })).data, secret = (await call(base, 'POST', '/communities', a.token, { name: 'Secret Club', encrypted: true })).data;
for (let i = 0; i < 105; i++) await call(base, 'POST', `/channels/${open.channels[0].id}/messages`, a.token, { content: 'hello 🔥 ' + i });
const x = await b.newContext({ viewport: { width: 1200, height: 800 }, acceptDownloads: true }), p = await x.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => errors.push(e.message)); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token);
await p.goto(base + '/app#/chat/' + secret.channels[0].id); await p.waitForSelector('#text:enabled[placeholder="Encrypted message"]');
for (const t of ['a secret one', 'another secret 🔥']) { await p.fill('#text', t); await p.press('#text', 'Enter'); await p.locator('#msgs .body', { hasText: t }).waitFor(); }
await p.fill('#text', '/recap'); await p.press('#text', 'Enter'); await p.locator('.recap canvas[aria-label="Your 2026: 107 messages"]').waitFor();
assert.match(await p.locator('.recap').innerText(), /You talked most in #general/);
const [download] = await Promise.all([p.waitForEvent('download'), p.locator('.recap .btn', { hasText: 'Save the picture' }).click()]); assert.equal(download.suggestedFilename(), 'my-2026-on-converune.png'); if (S) { await download.saveAs(`${S}/recap-card.png`); await p.screenshot({ path: `${S}/recap.png` }); }
assert.deepEqual(errors, []); await b.close(); await app.close(); console.log('your 2026: open and encrypted messages counted on the device, picture saved OK');
