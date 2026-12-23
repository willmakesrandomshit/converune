// The message menu, the bar over a message, online dots, badges and names in replies: whole, joined up and the right size.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-menus-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`, SHOTS = process.env.SHOTS;
const api = async (m: string, p: string, t: string, b?: unknown) => { const r = await call(base, m, p, t, b); assert.ok(r.status < 300, `${m} ${p}: ${r.status}`); return r.data; };
const wil = await reg(base, 'wil'), arial = await reg(base, 'arial_x'), c = await api('POST', '/communities', wil.token, { name: 'Lobby', visibility: 'public', encrypted: false }), t = c.channels[0];
{ const d = new DatabaseSync(dbPath); d.exec("PRAGMA busy_timeout=5000; UPDATE users SET badges = 'verified,bughunter' WHERE username = 'wil'"); d.close(); }
await api('POST', `/invites/${(await api('POST', `/communities/${c.id}/invites`, wil.token, {})).code}/join`, arial.token, {}); await api('PUT', `/communities/${c.id}/nickname`, arial.token, { nickname: 'Weed Empress' });
const say = (who: any, content: string, replyTo?: string) => api('POST', `/channels/${t.id}/messages`, who.token, { content, replyTo }); const first = await say(arial, 'First (trust)'); await say(wil, '100%', first.id); for (const x of ['one', 'two', 'three']) await say(arial, x); await say(wil, 'last');
const b = await chromium.launch();
try {
  const open = async (o: any) => { const p = await (await b.newContext({ colorScheme: 'dark', ...o })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((x) => localStorage.setItem('cc_token', x), wil.token); await p.goto(`${base}/app#/c/${c.id}/${t.id}`); await p.waitForSelector('#conn.on'); await p.waitForSelector('#msgs li:has-text("last")'); await p.waitForTimeout(500); return p; };
  const box = (p: any, sel: string) => p.evaluate((s: string) => { const r = [...document.querySelectorAll(s)].at(-1)!.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, sel);
  const whole = async (p: any, n: string) => { const r = await box(p, '#dlg'), v = await p.evaluate(() => [innerWidth, innerHeight]); assert.ok(r.l >= 0 && r.t >= 0 && r.r <= v[0] + 1 && r.b <= v[1] + 1, `${n}: the menu is cut off ${JSON.stringify([r, v])}`); if (SHOTS) await p.screenshot({ path: `${SHOTS}/m-${n}.png` }); };
  const tops = (p: any) => p.evaluate(() => new Set([...document.querySelectorAll('#dlg .emojis button')].map((x) => Math.round(x.getBoundingClientRect().top))).size);
  for (const [n, viewport] of [['wide', { width: 1280, height: 760 }], ['short', { width: 1150, height: 420 }]] as const) {
    const p = await open({ viewport, deviceScaleFactor: 2 }); const li = p.locator('#msgs li', { hasText: 'last' }).last(); await li.hover(); await p.waitForTimeout(250);
    const bar = await box(p, '#msgs li:hover .fastActions'), more = await box(p, '#msgs li:hover .more'); assert.ok(Math.abs(bar.r - more.l) <= 1 && Math.abs(bar.t - more.t) <= 1 && Math.abs(bar.h - more.h) <= 1, 'the three dots are the end of the bar ' + JSON.stringify([bar, more]));
    await li.locator('.more').click(); await p.waitForSelector('#dlg.asMenu[open]'); await p.waitForTimeout(200); await whole(p, n + '-button'); assert.equal(await tops(p), 1, 'reactions in one row');
    assert.equal(await p.evaluate(() => { const m = document.querySelector('#dlg .menu')!; return document.activeElement === m ? getComputedStyle(m).outlineStyle : 'none'; }), 'none', 'no ring around the whole list');
    const last = p.locator('#dlg .mi').last(); await last.scrollIntoViewIfNeeded(); assert.ok((await last.boundingBox())!.y < viewport.height, 'the last entry can be reached'); await p.keyboard.press('Escape');
    await p.locator('#msgs li', { hasText: 'last' }).last().click({ button: 'right', position: { x: 90, y: 20 } }); await p.waitForSelector('#dlg.asMenu[open]'); await p.waitForTimeout(200); await whole(p, n + '-right-click'); await p.keyboard.press('Escape');
    if (n === 'wide') {
      assert.equal(await p.locator('#msgs .reply .who').first().textContent(), 'Weed Empress', 'a reply uses the same name as the message');
      const [name, badge] = [await box(p, '#msgs li:has(.badge2) .head .who'), await p.evaluate(() => [...document.querySelectorAll('#msgs li:has(.badge2) .head')].at(-1)!.querySelector('.badge2')!.getBoundingClientRect().left)]; assert.ok(badge - name.r >= 2 && badge - name.r <= 7, 'badge beside the name: ' + (badge - name.r));
      if (!(await p.locator('.member .pdot').first().isVisible().catch(() => false))) await p.locator('#chat > header button[aria-label*="ember"]').first().click(); await p.waitForSelector('.member .pdot'); await p.mouse.move(5, 5); await p.waitForTimeout(300);
      const dot = await box(p, '.member .pdot'), face = await box(p, '.member .av'); assert.ok(dot.w <= face.w * .45, `the dot leaves the face visible ${dot.w} of ${face.w}`); if (SHOTS) await p.screenshot({ path: `${SHOTS}/m-members.png` });
      await p.locator('#msgs li .who', { hasText: 'Weed Empress' }).first().click(); await p.waitForSelector('.pcard .pdot'); await p.waitForTimeout(300); assert.ok((await box(p, '.pcard .pdot')).w > 20, 'the profile keeps its large one'); if (SHOTS) await p.screenshot({ path: `${SHOTS}/m-profile.png` });
    }
    await p.context().close();
  }
  const p = await open(devices['iPhone 14']); await p.locator('#msgs li', { hasText: 'last' }).last().locator('.more').tap({ force: true }); await p.waitForSelector('#dlg.asMenu[open]'); await p.waitForTimeout(400); await whole(p, 'phone'); assert.equal(await tops(p), 1);
  console.log('menus: whole at every size, one bar, one row of reactions, right-sized dots, badges and names OK');
} finally { await b.close(); await app.close(); }
