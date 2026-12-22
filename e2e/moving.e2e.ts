// Moving over from Discord: copy the server, invite someone, and they are talking within one form, on a phone-sized screen.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { reg } from '../test/helpers.ts';
const SHOTS = process.env.SHOTS, open = String(1 << 10 | 1 << 11 | 1 << 20), hide = [{ id: 0, type: 0, allow: '0', deny: String(1 << 10) }];
const guild = { name: 'Night Owls', roles: [{ id: 0, name: '@everyone', permissions: open }, { id: 1, name: 'Mod', permissions: '8194', color: 0x3ddc97 }], channels: [{ id: 1, type: 4, name: 'Chat', position: 0 }, { id: 2, type: 0, name: 'general', position: 0, parent_id: 1 }, { id: 3, type: 0, name: 'clips', position: 1, parent_id: 1 }, { id: 4, type: 2, name: 'Lounge', position: 0, parent_id: 1 }, { id: 5, type: 0, name: 'mod-talk', position: 2, parent_id: 1, permission_overwrites: hide }] };
const discord = createServer((_q, s) => s.end(JSON.stringify({ serialized_source_guild: guild }))); await new Promise<void>((r) => discord.listen(0, r));
const app = await createApp({ rateLimit: false, discordBase: `http://localhost:${(discord.address() as AddressInfo).port}` }), base = `http://localhost:${app.port}`;
const browser = await chromium.launch();
const phone = async () => { const p = await (await browser.newContext({ ...devices['iPhone 14'] })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); return p; };
const shot = async (p: any, n: string) => { if (SHOTS) { await p.waitForTimeout(350); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
try {
  const a = await reg(base, 'maya'), A = await phone();
  await A.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token);
  await A.goto(base + '/app#/discord'); await A.waitForSelector('dialog[open] h2:has-text("Copy a Discord server")'); await shot(A, 'm1-copy');
  await A.fill('dialog input[name=link]', 'https://discord.gg/abcdef'); await A.click('#dlgOk'); await A.waitForSelector('dialog[open] .problem:has-text("invite link")');
  await A.waitForSelector('dialog[open] input[name=link]'); await A.fill('dialog input[name=link]', 'https://discord.new/hgM48av5Q69A'); await A.click('#dlgOk');
  await A.waitForSelector('dialog[open] h2:has-text("Ready to copy")'); await A.waitForSelector('.layout span:has-text("clips")'); await shot(A, 'm2-ready');
  assert.match(await A.textContent('#dlgBody') ?? '', /4 channels and 1 role\. 1 private channel will stay private/);
  await A.selectOption('dialog select[name=privacy]', 'open'); await A.click('#dlgOk');
  await A.waitForSelector('dialog[open] h2:has-text("Invite people to Night Owls")'); await shot(A, 'm3-invite');
  const link = (await A.textContent('dialog[open] code.blk'))!.trim(); assert.match(link, /\/i\/[\w-]+$/);
  await A.click('#dlgCancel'); await A.click('#phoneChannels'); await A.waitForSelector('#invitebtn:visible'); await shot(A, 'm4-sidebar');

  const B = await phone(); await B.goto(link); await B.waitForSelector('#joinName:has-text("Night Owls")'); assert.equal(await B.isVisible('#authForm'), false); await shot(B, 'm5-join');
  await B.click('#joinSignIn'); await B.waitForSelector('#authForm:visible'); await B.reload(); await B.waitForSelector('#joinForm:visible');
  await B.fill('#joinForm input', 'Sam Owl'); await B.click('#joinGo');
  await B.waitForSelector('#text:not([disabled])'); assert.equal(await B.isVisible('dialog[open]'), false, 'nothing stands between the name and the chat');
  await B.fill('#text', 'made it!'); await B.click('#send'); await B.waitForSelector('#msgs li:has-text("made it!")'); await shot(B, 'm6-in');
  assert.equal(await B.locator('#clist :text("mod-talk")').count(), 0);
  await B.click('#keepnow'); await B.fill('dialog input[name=newPassword]', 'a-long-password'); await B.click('#dlgOk'); await B.waitForSelector('dialog[open] #rc'); await B.click('#dlgCancel');
  assert.equal(await B.isVisible('#keepbar'), false); await B.reload(); await B.waitForSelector('#conn.on'); assert.equal(await B.isVisible('#keepbar'), false);
  console.log('moving: copy a Discord server, invite, join with a name, keep the account OK');
} finally { await browser.close(); await app.close(); discord.close(); }
