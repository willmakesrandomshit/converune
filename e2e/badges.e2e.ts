// Badges on a phone: the pins on a profile, the list, applying for verification, and the admin's answer arriving.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-badges-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`, b = await chromium.launch(), SHOTS = process.env.SHOTS;
const open = async (token: string, path = '/app') => { const p = await (await b.newContext({ ...devices['iPhone 14'], colorScheme: 'dark' })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), token); await p.goto(base + path); if (path === '/app') await p.waitForSelector('#conn.on'); return p; };
const shot = async (p: any, n: string) => { if (SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: `${SHOTS}/s-${n}.png` }); } };
try {
  const boss = await reg(base, 'boss'), a = await reg(base, 'maya'), d = new DatabaseSync(dbPath); d.exec("UPDATE users SET is_admin = 1 WHERE username = 'boss'; UPDATE users SET email = 'maya@example.com', created_at = created_at - 400000000 WHERE username = 'maya'"); d.close();
  const A = await open(a.token), B = await open(boss.token, '/admin'); B.on('dialog', (x) => x.accept()); await B.waitForSelector('#phasestate:has-text("Off")'); await B.tap('#phaseform button'); await B.waitForSelector('#phasestate:has-text("early alpha")');
  await A.reload(); await A.waitForSelector('#toast.show:has-text("New badges: OG, Early alpha")');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data; await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, a.token, { content: 'hello' }); await A.reload(); await A.waitForSelector('#msgs li:has-text("hello")'); assert.equal(await A.locator('#msgs .badge2').count(), 0, 'OG and early alpha stay off the names');
  await A.locator('#msgs li:has-text("hello") .who').tap(); await A.waitForSelector('.pins button'); assert.equal(await A.locator('.pins button').count(), 2); await A.tap('.pins button[aria-label=OG]'); await A.waitForSelector('.bsays:has-text("first 1,000 people")'); await shot(A, 'profile'); await A.tap('.pins button[aria-label=OG]'); assert.equal(await A.textContent('.bsays'), ''); await A.tap('.ptools button[aria-label=Close]');
  await A.tap('#phoneMe'); await A.tap('.pacts button:text-is("Settings")'); await A.tap('dialog[open] button:text-is("Badges")'); await A.waitForSelector('.badgelist li.got:has-text("OG")'); assert.equal(await A.locator('.badgelist li').count(), 8); await A.waitForSelector('.badgelist li:has-text("Beta"):has-text("Comes later")'); await shot(A, 'list');
  await A.tap('dialog[open] button:text-is("Get verified")'); await A.waitForSelector('dialog[open] select[name=kind]'); await shot(A, 'apply'); await A.selectOption('select[name=kind]', 'creator'); await A.fill('[name=links]', 'http://insecure.example'); await A.fill('[name=body]', 'I make videos about trains and people copy my name.'); await A.tap('#dlgOk'); await A.waitForSelector('#toast.show:has-text("https://")'); assert.match(await A.inputValue('[name=body]'), /trains/, 'what was typed is kept');
  await A.fill('[name=links]', 'https://example.com/maya'); await A.tap('#dlgOk'); await A.waitForSelector('#toast.show:has-text("Sent")');
  await B.reload(); await B.waitForSelector('#verify li:has-text("maya")'); await B.locator('#h-verify').scrollIntoViewIfNeeded(); await shot(B, 'review'); assert.equal(await B.getAttribute('#verify a', 'rel'), 'noopener noreferrer nofollow'); await B.tap('#verify button:text-is("Verify")'); await B.waitForSelector('#noverify:visible');
  await A.waitForSelector('#toast.show:has-text("New badge: Verified")'); await A.waitForSelector('#msgs .badge2[aria-label=Verified]'); await shot(A, 'verified');
  await A.goto(base + '/badges'); await A.waitForSelector('.badgewall .pin'); assert.equal(await A.locator('#badges li').count(), 8); await A.locator('#badges').scrollIntoViewIfNeeded(); await shot(A, 'page');
  console.log('badges: pins, list, applying, deciding and arriving OK');
} finally { await b.close(); await app.close(); }
