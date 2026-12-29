// Going from a direct message to a forum: the header must not keep the call button, or lose the rune's own buttons.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
const browser = await chromium.launch();
try {
  const a = await reg(base, 'maya'); await reg(base, 'sam');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data;
  await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'help', kind: 'forum' });
  await call(base, 'POST', '/dms', a.token, { usernames: ['sam'] });
  const p = await (await browser.newContext()).newPage();
  p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token);
  await p.goto(base + '/app'); await p.waitForSelector('#conn.on');
  const hidden = () => p.evaluate(() => Object.fromEntries(['callbtn', 'eventsbtn', 'guidesbtn', 'schedbtn'].map((id) => [id, (document.getElementById(id) as HTMLElement).hidden])));
  const forum = async () => { await p.click('#communities button[title="Den"]'); await p.locator('#clist button:has-text("help")').click(); await p.waitForSelector('#forum:not([hidden])'); };
  await forum(); const fresh = await hidden();
  await p.click('[aria-label^="Direct messages"]'); await p.locator('#clist li:has(.dm) button').first().click(); await p.waitForSelector('#callbtn:not([hidden])');
  await forum();
  assert.deepEqual(await hidden(), { callbtn: true, eventsbtn: false, guidesbtn: false, schedbtn: true });
  assert.deepEqual(await hidden(), fresh);
  console.log('forum header after a direct message OK');
} finally { await browser.close(); await app.close(); }
