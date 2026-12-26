// Relics on a phone: one arrives, shows round your picture, can be taken off and put back, and the OG card takes your name only if you ask.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-relics-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`, b = await chromium.launch(), SHOTS = process.env.SHOTS;
const shot = async (p: any, n: string) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/r-${n}.png` }); } };
try {
  const d = new DatabaseSync(dbPath); d.exec("INSERT OR REPLACE INTO kv (k, v) VALUES ('phase', 'alpha'); INSERT OR REPLACE INTO kv (k, v) VALUES ('relic_until:frostfall', '99999999999999')"); d.close(); const a = await reg(base, 'maya');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data; await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, a.token, { content: 'hello' });
  const p = await (await b.newContext({ ...devices['iPhone 14'], colorScheme: 'dark' })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on');
  await p.waitForSelector('#toast.show:has-text("New relic: Frostfall #1")');
  await p.waitForSelector('#toast.show:has-text("OG #")'); assert.equal(await p.locator('dialog[open]').count(), 0, 'a note, not a box');
  await p.waitForSelector('#msgs li:has-text("hello") > .av > .relic[data-relic=frostfall]'); await shot(p, 'chat');
  await p.locator('#msgs li:has-text("hello") .who').tap(); await p.waitForSelector('.pcard .phead .relic'); await shot(p, 'profile');
  const frost = p.locator('.relics button:has-text("Frostfall #1")'); assert.equal(await frost.getAttribute('aria-pressed'), 'true'); await p.waitForSelector('.relics button:has-text("Own a rune with 5 other people")'); await frost.scrollIntoViewIfNeeded(); await shot(p, 'list');
  await frost.tap(); await p.waitForSelector('.relics button:has-text("Tap to wear")'); assert.equal(await p.locator('.pcard .phead .relic').count(), 0); assert.equal(await p.locator('#msgs .relic').count(), 0);
  await frost.tap(); await p.waitForSelector('.pcard .phead .relic');
  await p.locator('.pacts button:text-is("Share my OG card")').tap(); await p.waitForSelector('dialog[open] canvas.ogcard'); await p.waitForSelector('dialog[open]:has-text("Your name is not on it")'); assert.ok(!(await p.locator('.ogname input').isChecked()));
  await p.locator('.ogname input').tap(); await p.waitForSelector('canvas.ogcard[aria-label*="with the name @maya"]'); await shot(p, 'ogcard');
  console.log('relics: arriving, wearing, taking off and the named OG card OK');
} finally { await b.close(); await app.close(); }
