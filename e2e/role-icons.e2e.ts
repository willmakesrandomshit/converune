// On a phone: make a role with an emoji, see it beside a name, and rename a rune that has a badge after saying yes to losing it.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-ri-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`, b = await chromium.launch(), SHOTS = process.env.SHOTS;
const shot = async (p: any, n: string) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/i-${n}.png` }); } };
try {
  const a = await reg(base, 'maya'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data;
  await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, a.token, { content: 'hello' });
  const p = await (await b.newContext({ ...devices['iPhone 14'], colorScheme: 'dark' })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on');
  const manage = async () => { if (!await p.locator('#manage').isVisible()) await p.tap('#phoneChannels'); await p.tap('#manage'); };
  await manage(); await p.tap('dialog[open] button:text-is("New role")'); await p.fill('dialog[open] [name=name]', 'Firestarter'); await p.fill('dialog[open] [name=icon]', '🔥'); await shot(p, 'form'); await p.tap('#dlgOk');
  let role: any; for (let i = 0; i < 50 && !role; i++) { role = (await call(base, 'GET', `/communities/${c.id}/roles`, a.token)).data.roles[0]; if (!role) await p.waitForTimeout(100); }
  assert.equal(role.icon, '🔥');
  await call(base, 'PUT', `/communities/${c.id}/members/${a.id}/roles`, a.token, { roles: [role.id] });
  await p.reload(); await p.waitForSelector('#msgs li:has-text("hello") .who[data-icon="🔥"]'); await shot(p, 'chat');
  const d = new DatabaseSync(dbPath); d.exec("UPDATE communities SET badge = 'verified' WHERE name = 'Den'"); d.close(); await p.reload(); await p.waitForSelector('#conn.on'); await p.waitForSelector('#msgs li:has-text("hello")');
  await manage(); await p.tap('dialog[open] button:text-is("Rename / description")'); await p.fill('dialog[open] [name=name]', 'The New Den'); await p.tap('#dlgOk');
  await p.waitForSelector('dialog[open] h2:text-is("Rename and lose the badge?")'); await shot(p, 'confirm'); await p.tap('#dlgOk');
  await p.waitForSelector('#cname:has-text("The New Den")', { state: 'attached' }); assert.equal(await p.locator('#cname .badge2').count(), 0);
  console.log('role icons and renaming a badged rune OK');
} finally { await b.close(); await app.close(); }
