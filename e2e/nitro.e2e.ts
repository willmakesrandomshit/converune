// On a phone: an emoji from another rune, a super reaction, and your two colours on your profile.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg, PNG } from '../test/helpers.ts';
const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-nitro-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`, b = await chromium.launch(), SHOTS = process.env.SHOTS;
const shot = async (p: any, n: string) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/n-${n}.png` }); } };
try {
  const a = await reg(base, 'maya'), home = (await call(base, 'POST', '/communities', a.token, { name: 'Home', encrypted: false })).data;
  await fetch(`${base}/api/communities/${home.id}/emojis?name=wave`, { method: 'POST', headers: { authorization: 'Bearer ' + a.token }, body: PNG as any });
  const away = (await call(base, 'POST', '/communities', a.token, { name: 'Away', encrypted: false })).data; await call(base, 'POST', `/channels/${away.channels[0].id}/messages`, a.token, { content: 'hello' });
  const p = await (await b.newContext({ ...devices['iPhone 14'], colorScheme: 'dark' })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token); await p.goto(base + '/app#/chat/' + away.channels[0].id); await p.waitForSelector('#conn.on'); await p.waitForSelector('#msgs li:has-text("hello")');
  await p.fill('#text', 'look :wave:'); await p.tap('#send'); await p.waitForSelector('#msgs li:has-text("look") img.cemoji[alt=":wave:"]');
  const d = new DatabaseSync(dbPath), said = d.prepare("SELECT content FROM messages WHERE content LIKE 'look%'").get() as any; assert.match(said.content, /^look <:wave:[0-9a-f-]{36}>$/); assert.equal((d.prepare('SELECT COUNT(*) AS n FROM borrowed').get() as any).n, 1); d.close();
  await p.locator('#msgs li:has-text("hello") .more').tap(); await p.tap('dialog[open] .superpick'); await p.tap('dialog[open] .emojis button >> nth=0'); await p.waitForSelector('#msgs .reacts button.super'); await shot(p, 'super');
  await p.tap('#phoneMe'); await p.tap('.pacts button:text-is("Edit profile")'); await p.locator('dialog[open] [name=own]').check(); await p.fill('dialog[open] [name=c1]', '#ff3366'); await p.fill('dialog[open] [name=c2]', '#3366ff'); await shot(p, 'edit'); await p.tap('#dlgOk');
  await p.waitForSelector('.pcard.themed'); await shot(p, 'profile');
  console.log('perks: borrowed emoji, super reaction and profile colours OK');
} finally { await b.close(); await app.close(); }
