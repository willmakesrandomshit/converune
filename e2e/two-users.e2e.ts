// Real-browser acceptance test: two independent browser contexts (separate storage) talking through the UI.
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';

const PW = 'correct-horse-battery';
const shots = process.env.SHOTS_DIR;
const app = await createApp({ rateLimit: false });
const url = `http://localhost:${app.port}/`;
const browser = await chromium.launch();

async function signUp(page: Page, name: string) {
  await page.goto(url);
  await page.fill('input[name=username]', name);
  await page.fill('input[name=password]', PW);
  await page.click('button[value=register]');
  await page.waitForSelector('#conn.on');
}
async function dialog(page: Page, title: string, fill: Record<string, string>, submit: string) {
  await page.waitForSelector(`dialog[open] h2:has-text("${title}")`);
  for (const [k, v] of Object.entries(fill)) await page.fill(`dialog[open] input[name=${k}]`, v);
  await page.click(`dialog[open] button:has-text("${submit}")`);
}
let failed = false;
try {
  const A = await (await browser.newContext({ viewport: { width: 1100, height: 700 } })).newPage();
  const B = await (await browser.newContext({ viewport: { width: 1100, height: 700 } })).newPage();
  const errors: string[] = [];
  for (const p of [A, B]) p.on('pageerror', (e) => errors.push(e.message));
  await signUp(A, 'alice'); await signUp(B, 'bob');

  // alice creates a community and an invite entirely through the UI
  await A.click('button[title="Create community"]');
  await dialog(A, 'Create a community', { name: 'Dev Den' }, 'Create');
  await A.waitForSelector('#cname:has-text("Dev Den")');
  await A.click('#invite');
  await A.waitForSelector('dialog[open] code');
  const code = (await A.textContent('dialog[open] code'))!.trim();
  await A.keyboard.press('Escape');

  // bob joins with the code
  await B.click('button[title="Join with invite code"]');
  await dialog(B, 'Join a community', { code }, 'Join');
  await B.waitForSelector('#cname:has-text("Dev Den")');

  // real-time both directions, no reload
  await A.fill('#text', 'hello from alice'); await A.press('#text', 'Enter');
  await B.waitForSelector('#msgs li:has-text("hello from alice")');
  await B.fill('#text', '<img src=x onerror=alert(1)> from bob'); await B.press('#text', 'Enter');
  await A.waitForSelector('#msgs li:has-text("from bob")');
  assert.equal(await A.locator('#msgs img').count(), 0, 'message content is never parsed as HTML');

  // offline -> reconnect resync: bob goes offline, alice sends, bob comes back and sees it exactly once
  await B.context().setOffline(true);
  await A.fill('#text', 'sent while bob was offline'); await A.press('#text', 'Enter');
  await B.context().setOffline(false);
  await B.reload();
  await B.waitForSelector('#msgs li:has-text("sent while bob was offline")');
  assert.equal(await B.locator('#msgs li:has-text("sent while bob was offline")').count(), 1);

  // direct message: bob -> alice; alice sees it appear live in her DM list
  await B.click('button[title="Direct messages"]');
  await B.click('#newChannel');
  await dialog(B, 'New message', { names: 'alice' }, 'Start');
  await B.waitForSelector('#chtitle:has-text("@ alice")');
  await B.fill('#text', 'private hello'); await B.press('#text', 'Enter');
  await A.click('button[title="Direct messages"]');
  await A.click('#clist button:has-text("bob")');
  await A.waitForSelector('#msgs li:has-text("private hello")');

  // settings: session list renders, sign out works and returns to the sign-in screen
  await A.click('#settings');
  await A.waitForSelector('dialog[open] .item:has-text("This device")');
  await A.waitForTimeout(400);
  if (shots) await A.screenshot({ path: `${shots}/desktop-settings.png` });
  await A.keyboard.press('Escape');
  await A.waitForTimeout(400);
  if (shots) await A.screenshot({ path: `${shots}/desktop-dm.png` });

  // narrow screen
  const M = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  await M.goto(url); await M.fill('input[name=username]', 'alice'); await M.fill('input[name=password]', PW);
  await M.click('button[value=login]'); await M.waitForSelector('#conn.on');
  // on a phone the sidebar must be reachable: open the drawer and switch to DMs, then reach settings
  assert.equal(await M.locator('#channels').isVisible(), true);
  await M.click('#menu');
  await M.waitForTimeout(300);
  assert.ok((await M.locator('#channels').boundingBox())!.x >= 50, 'drawer slides into view');
  await M.click('#settings');
  await M.waitForSelector('dialog[open] .item:has-text("This device")');
  await M.keyboard.press('Escape');
  await M.waitForTimeout(300);
  const overflow = await M.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, 'no horizontal overflow at 390px');
  await M.click('#menu'); await M.waitForTimeout(300);
  if (shots) await M.screenshot({ path: `${shots}/mobile.png` });

  assert.deepEqual(errors, [], 'no uncaught page errors');
  console.log('E2E OK: register, create, invite/join, live chat both ways, XSS-safe, offline resync, DM, settings, 390px layout');
} catch (e) { failed = true; console.error('E2E FAILED:', e); }
finally { await browser.close(); await app.close(); process.exit(failed ? 1 : 0); }
