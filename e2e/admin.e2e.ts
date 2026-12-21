// Clicks through the platform admin console in a real browser: denied state, stats, report handling, search, suspend.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'cv-admin-')), dbPath = join(dir, 't.db');
const app = await createApp({ dbPath, rateLimit: false, basePath: '/converune' });
const base = `http://localhost:${app.port}/converune`;
const browser = await chromium.launch();
try {
  const boss = await reg(base, 'console_boss'), troll = await reg(base, 'console_troll');
  const d = new DatabaseSync(dbPath); d.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(boss.id); d.close();
  const c = (await call(base, 'POST', '/communities', troll.token, { name: 'T', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, troll.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, boss.token);
  const chan = (await call(base, 'GET', '/communities', troll.token)).data.communities[0].channels[0].id;
  const msg = (await call(base, 'POST', `/channels/${chan}/messages`, troll.token, { content: '<img src=x onerror=window.pwned=1> bad' })).data;
  assert.equal((await call(base, 'POST', `/messages/${msg.id}/report`, boss.token, { reason: 'abuse' })).status, 201);

  const p = await (await browser.newContext()).newPage(); const errors: string[] = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/admin'); await p.waitForSelector('#denied:not([hidden])'); assert.equal(await p.locator('#panel').isVisible(), false);
  await p.evaluate((t) => localStorage.setItem('cc_token', t), troll.token); await p.reload(); await p.waitForSelector('#denied:not([hidden])');
  await p.evaluate((t) => localStorage.setItem('cc_token', t), boss.token); await p.reload(); await p.waitForSelector('#reports .report');
  assert.match(await p.locator('#stats').innerText(), /Users\s+2/);
  assert.match(await p.locator('.snap').innerText(), /<img src=x/); assert.equal(await p.evaluate(() => (window as any).pwned), undefined);
  await p.click('text=Delete message'); await p.waitForSelector('#noreports:not([hidden])');
  await p.fill('input[name=q]', 'troll'); await p.click('#search button'); await p.waitForFunction(() => document.querySelectorAll('#users tbody tr').length === 1);
  p.on('dialog', (x) => x.accept());
  await p.click('#users button:has-text("Suspend")'); await p.waitForSelector('#users button:has-text("Unsuspend")');
  assert.equal((await call(base, 'GET', '/me', troll.token)).status, 401);
  await p.click('#users button:has-text("Unsuspend")'); await p.waitForSelector('#users td:has-text("active")');
  assert.deepEqual(errors, []);
  console.log('ADMIN E2E OK');
} finally { await browser.close(); await app.close(); rmSync(dir, { recursive: true, force: true }); }
