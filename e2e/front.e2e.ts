// The front page is the way in: type a name, and you are talking in the official community. Then carry on on a second device by code.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dir = mkdtempSync(join(tmpdir(), 'cv-front-')), dbPath = join(dir, 'c.db');
let app = await createApp({ rateLimit: false, dbPath }); await reg(`http://localhost:${app.port}`, 'boss'); await app.close();
execFileSync(process.execPath, ['src/cli.ts', 'official', 'boss'], { env: { ...process.env, DB_PATH: dbPath } });
app = await createApp({ rateLimit: false, dbPath, basePath: '/converune' }); const base = `http://localhost:${app.port}/converune`, browser = await chromium.launch();
const page = async () => { const p = await (await browser.newContext({ ...devices['iPhone 14'] })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); return p; };
try {
  const A = await page(); await A.goto(base + '/'); const rune = () => A.evaluate(() => document.querySelector('#stone')!.innerHTML);
  await A.fill('#enterName', 'Wren'); const wren = await rune(); await A.fill('#enterName', 'Otis'); assert.notEqual(await rune(), wren, 'each name has its own rune');
  await A.click('[role=tab]:has-text("staff")'); await A.waitForSelector('#room-4.open:visible'); await A.waitForFunction(() => (document.querySelector('#room-4 img') as HTMLImageElement).naturalWidth > 300); assert.equal(await A.isVisible('#room-0'), false);
  await A.click('#enter .btn'); await A.waitForSelector('#conn.on'); await A.waitForSelector('#chtitle:has-text("lobby")');
  assert.equal(await A.isVisible('dialog[open]'), false); await A.fill('#text', '/roll 3d6'); await A.click('#send'); await A.waitForSelector('#msgs li:has-text("3d6:")');
  await A.tap('#phoneChannels'); await A.waitForSelector('#clist li:first-child:has-text("Converune users: 2")'); if (process.env.SHOTS) { await A.waitForTimeout(400); await A.screenshot({ path: process.env.SHOTS + '/crowd.png' }); }
  await A.touchscreen.tap(380, 300); await A.waitForFunction(() => !document.querySelector('#channels')!.classList.contains('open'));
  const token = await A.evaluate(() => localStorage.getItem('cc_token')), { code } = (await call(base, 'POST', '/me/device-links', token)).data;
  const B = await page(); await B.goto(base + '/app#/device/' + code); await B.waitForSelector('dialog[open] h2:has-text("Sign in here as Otis?")'); await B.click('#dlgOk'); await B.waitForSelector('#conn.on'); await B.waitForSelector('#msgs li:has-text("3d6:")');
  await A.goto(base + '/'); await A.waitForSelector('#enterNote:has-text("signed in here as Otis")');
  await B.evaluate(() => (document.querySelector('#settings') as HTMLElement).click()); await B.click('dialog button:has-text("Open on my phone")'); await B.waitForSelector('dialog svg.qr path');
  if (process.env.SHOTS) { await B.waitForTimeout(400); await B.screenshot({ path: process.env.SHOTS + '/qr.png' }); }
  console.log('front page: name, rune, straight into the official rune, second device by code OK');
} finally { await browser.close(); await app.close(); rmSync(dir, { recursive: true, force: true }); }
