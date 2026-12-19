// Browser acceptance test for the second feature tranche: drives the real UI in real Chromium contexts.
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, listen, PNG } from '../test/helpers.ts';

const PW = 'correct-horse-battery';
const dir = mkdtempSync(join(tmpdir(), 'cvf-'));
const pngFile = join(dir, 'wow.png'); writeFileSync(pngFile, PNG);
const wavFile = join(dir, 'boop.wav'); writeFileSync(wavFile, Buffer.concat([Buffer.from('RIFF'), Buffer.from([36, 0, 0, 0]), Buffer.from('WAVEfmt '), Buffer.alloc(40)]));
const pageSrv = createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<html><head><meta property="og:title" content="Example Preview Title"><meta name="description" content="Fetched by the server"></head></html>'); });
await new Promise<void>((r) => pageSrv.listen(0, '127.0.0.1', r));
const previewUrl = `http://127.0.0.1:${(pageSrv.address() as any).port}/x`;
const app = await createApp({ rateLimit: false, basePath: '/converune', iceServers: [], allowPrivateFetch: true });
const origin = `http://localhost:${app.port}`, url = `${origin}/converune/app`, api = `${origin}/converune`;
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'] });

async function signUp(page: Page, name: string) {
  await page.goto(url); await page.fill('input[name=username]', name); await page.fill('input[name=password]', PW); await page.click('button[value=register]');
  await page.waitForSelector('dialog[open] #rc'); await page.click('dialog[open] button:has-text("I have saved it")'); await page.waitForSelector('#conn.on');
}
async function dialog(page: Page, title: string, fill: Record<string, string>, submit: string) {
  await page.waitForSelector(`dialog[open] h2:has-text("${title}")`);
  for (const [k, v] of Object.entries(fill)) { const f = page.locator(`dialog[open] [name=${k}]`); if ((await f.evaluate((n) => n.tagName)) === 'SELECT') await f.selectOption(v); else await f.fill(v); }
  await page.click(`dialog[open] button:has-text("${submit}")`);
}
const msg = (p: Page, t: string) => p.locator('#msgs li', { hasText: t });
const say = async (p: Page, t: string) => { await p.fill('#text', t); await p.press('#text', 'Enter'); };
async function upload(page: Page, trigger: string, file: string) { const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click(trigger)]); await fc.setFiles(file); }
let failed = false;
try {
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 1200, height: 800 } }); await c.grantPermissions(['notifications', 'microphone']); return c.newPage(); };
  const A = await mk(), B = await mk(), C = await mk();
  const errors: string[] = [];
  for (const p of [A, B, C]) { p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/401|403|404|409|422|429|503|Failed to load resource|Push API in incognito/.test(m.text()) && errors.push(m.text())); }
  await signUp(A, 'alice'); await signUp(B, 'bobby');
  await A.click('button[title="Create community"]'); await dialog(A, 'Create a community', { name: 'Hall', privacy: 'open' }, 'Create'); await A.waitForSelector('#cname:has-text("Hall")');
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Create invite code")'); await A.waitForSelector('dialog[open] code.blk');
  const code = (await A.textContent('dialog[open] code.blk'))!.trim().replace(/^.*#\/invite\//, ''); await A.keyboard.press('Escape');
  await B.click('button[title="Join with invite code"]'); await dialog(B, 'Join a community', { code }, 'Join'); await B.waitForSelector('#cname:has-text("Hall")');
  await A.waitForTimeout(500);

  // ---- rules gate: required rules, a later joiner must agree before posting; existing members are exempt
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Edit rules")');
  await Promise.all([A.waitForResponse((r) => r.url().includes('/onboarding') && r.request().method() === 'PUT'), dialog(A, 'Rules and welcome', { welcome: 'Glad you are here', rules: 'Be kind to each other.', required: 'yes' }, 'Save')]); await A.keyboard.press('Escape').catch(() => {});
  await say(B, 'bobby can still post'); await msg(A, 'bobby can still post').waitFor();
  // ---- code blocks: language label, highlighted tokens, copy button, and markup inside code stays text
  await say(B, '```js\nconst answer = 42 // <b>not bold</b>\n```'); const block = A.locator('#msgs pre[data-lang="js"]').last(); await block.waitFor();
  assert.equal(await block.locator('.tk-k').first().textContent(), 'const'); assert.equal(await block.locator('.tk-n').first().textContent(), '42');
  assert.equal(await block.locator('b').count(), 0, 'markup in code is shown as text'); assert.match((await block.locator('code').textContent())!, /<b>not bold<\/b>/);
  await A.context().grantPermissions(['clipboard-read', 'clipboard-write']); await block.hover(); await block.locator('.copyCode').click();
  await A.waitForSelector('#msgs pre .copyCode:has-text("Copied")'); assert.match(await A.evaluate(() => navigator.clipboard.readText()), /^const answer = 42/);
  // ---- role mentions: autocomplete inserts the role, holders see it highlighted as a mention of them
  await A.evaluate(async (base) => {
    const h = { authorization: 'Bearer ' + localStorage.cc_token, 'content-type': 'application/json' };
    const get = async (p: string) => (await fetch(base + '/api' + p, { headers: h })).json();
    const hall = (await get('/communities')).communities.find((c: any) => c.name === 'Hall');
    const bob = (await get(`/communities/${hall.id}/members`)).members.find((m: any) => m.username === 'bobby');
    const role = await (await fetch(base + `/api/communities/${hall.id}/roles`, { method: 'POST', headers: h, body: JSON.stringify({ name: 'Crew', color: '#3DDC97' }) })).json();
    await fetch(base + `/api/communities/${hall.id}/members/${bob.id}/roles`, { method: 'PUT', headers: h, body: JSON.stringify({ roles: [role.id] }) });
  }, api);
  await A.waitForTimeout(800); await A.click('#text'); await A.keyboard.type('shift change @Cr');
  await A.waitForSelector('#ac:not([hidden]) button:has-text("@Crew (role)")'); await A.keyboard.press('Tab'); await A.keyboard.type('please'); await A.press('#text', 'Enter');
  const pill = B.locator('#msgs li', { hasText: 'shift change' }).last().locator('.mention.role');
  await pill.waitFor(); assert.equal(await pill.textContent(), '@Crew'); assert.ok(await pill.evaluate((n) => n.classList.contains('me')), 'B holds the role');
  assert.ok(await B.locator('#msgs li.mentioned', { hasText: 'shift change' }).count() > 0, 'the message is marked as mentioning B');
  assert.equal(await A.locator('#msgs li', { hasText: 'shift change' }).last().locator('.mention.role.me').count(), 0, 'A does not hold the role');
  console.log('role mention: autocomplete, pill and highlight OK');
  await signUp(C, 'carol'); await C.click('button[title="Join with invite code"]'); await dialog(C, 'Join a community', { code }, 'Join');
  await C.waitForSelector('dialog[open] h2:has-text("Welcome to Hall")'); await C.waitForSelector('dialog[open] .rules:has-text("Be kind")');
  await C.click('dialog[open] button:has-text("Read only for now")'); await C.waitForSelector('dialog[open]', { state: 'detached' });
  await say(C, 'let me in'); await C.waitForSelector('#msgs li.failed, #msgs li:has-text("accept the community rules")', { timeout: 8000 });
  assert.equal(await msg(A, 'let me in').count(), 0, 'a message from someone who has not agreed is not posted');
  await C.click('#cname'); // reopen onboarding by re-picking the community
  await C.reload(); await C.waitForSelector('#conn.on'); await C.waitForSelector('dialog[open] h2:has-text("Welcome to Hall")', { timeout: 8000 });
  await C.click('dialog[open] button:has-text("I agree")'); await C.waitForSelector('#toast.show:has-text("post now")');
  await say(C, 'carol agrees and posts'); await msg(A, 'carol agrees and posts').waitFor({ timeout: 8000 });
  console.log('rules: gate blocks posting until accepted, then allows it');

  // ---- auto-moderation: blocked word refused for members, allowed for admins
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Edit rules for blocking")');
  await Promise.all([A.waitForResponse((r) => r.url().includes('/automod') && r.request().method() === 'PUT'), dialog(A, 'Auto-moderation', { words: 'frobnicate', links: 'no', mentions: '0' }, 'Save')]); await A.keyboard.press('Escape').catch(() => {});
  await say(B, 'please frobnicate the widget'); await B.waitForTimeout(1500);   await B.waitForSelector('#msgs li.failed', { timeout: 8000 });
  assert.equal(await msg(A, 'frobnicate').count(), 0, 'blocked message never reaches others');
  await B.click('#msgs li.failed button:has-text("Discard")');
  await say(A, 'admins may frobnicate'); await msg(B, 'admins may frobnicate').waitFor({ timeout: 8000 });
  console.log('automod: member message blocked and not stored, admin exempt');

  // ---- stickers: admin uploads, member sends via the picker, others see it
  await A.click('#manage'); await upload(A, 'dialog[open] button:has-text("Add sticker")', pngFile);
  await dialog(A, 'Sticker name', { name: 'wow' }, 'Add'); await A.waitForSelector('#toast.show:has-text("Sticker added")'); await A.keyboard.press('Escape').catch(() => {});
  await B.reload(); await B.waitForSelector('#conn.on'); await B.click('#emobtn'); await B.fill('dialog[open] input[type=search]', 'wow'); await B.click('dialog[open] .egrid button');
  await msg(A, '').last().locator('img.sticker').waitFor({ timeout: 8000 }); await B.waitForSelector('#msgs img.sticker');
  console.log('stickers: uploaded, picked from the emoji picker, rendered large for the other member');

  // ---- link previews: opt-in, server fetches, card rendered
  await say(A, `look ${previewUrl}`); await msg(B, 'look').waitFor({ timeout: 8000 });
  assert.equal(await B.locator('.lpcard').count(), 0, 'off by default: nothing is fetched');
  await B.click('#settings'); await B.click('dialog[open] label.chk input'); await B.keyboard.press('Escape');
  await B.waitForSelector('.lpcard:has-text("Example Preview Title")', { timeout: 10000 });
  console.log('link previews: off by default, card appears after opting in');

  // ---- push: the UI reports honestly when the browser cannot subscribe (headless has no push service)
  await B.click('#settings'); await B.click('dialog[open] button:has-text("Turn on push notifications")');
  await B.waitForSelector('#toast.show', { timeout: 15000 }); const pushToast = await B.textContent('#toast');
  assert.ok(/push/i.test(pushToast ?? ''), 'push button gives feedback: ' + pushToast); console.log('push button feedback in headless Chromium:', pushToast); await B.keyboard.press('Escape');

  // ---- soundboard + stage + voice
  await A.click('#newChannel'); await dialog(A, 'New channel', { name: 'lounge', kind: 'voice' }, 'Create');
  await A.click('#newChannel'); await dialog(A, 'New channel', { name: 'town-hall', kind: 'stage' }, 'Create');
  await A.click('#manage'); await upload(A, 'dialog[open] button:has-text("Add sound")', wavFile);
  await dialog(A, 'Sound name', { name: 'boop' }, 'Add'); await A.waitForSelector('#toast.show:has-text("Sound added")'); await A.keyboard.press('Escape').catch(() => {});
  await B.waitForSelector('#clist button:has-text("lounge")');
  await B.evaluate(() => { (window as any).__plays = 0; const o = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { (window as any).__plays++; return o.call(this); }; });
  await A.click('#clist button:has-text("lounge")'); await B.click('#clist button:has-text("lounge")'); await A.waitForSelector('#voicebar:not([hidden])'); await B.waitForSelector('#voicebar:not([hidden])');
  await A.waitForTimeout(1500); const before = await B.evaluate(() => (window as any).__plays);
  await A.click('#vsounds'); await A.click('dialog[open] .sbgrid button:has-text("boop")'); await A.keyboard.press('Escape');
  await B.waitForFunction((n) => (window as any).__plays > n, before, { timeout: 8000 });
  console.log('soundboard: clip played in the other person\'s browser');
  await A.click('#vleave'); await B.click('#vleave');
  await A.click('#clist button:has-text("town-hall")'); await B.click('#clist button:has-text("town-hall")');
  await A.waitForSelector('#stagebar:has-text("On stage: alice")'); await B.waitForSelector('#stagebar:has-text("audience")');
  await B.click('#vhand'); await A.waitForSelector('#stagebar button:has-text("Invite to speak")', { timeout: 8000 });
  await A.click('#stagebar button:has-text("Invite to speak")'); await B.waitForSelector('#stagebar:has-text("You can speak")', { timeout: 8000 });
  console.log('stage: audience raises hand, moderator invites, speaker status updates live');
  await A.click('#vleave'); await B.click('#vleave');

  // ---- slash commands + buttons with a real bot over the API and websocket
  const aTok = await A.evaluate(() => localStorage.getItem('cc_token') ?? '');
  const tokenKey = await A.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).join(','));
  if (!aTok) throw new Error('could not read alice session token; storage keys: ' + tokenKey);
  const b = (await call(api, 'POST', '/bots', aTok, { name: 'dicey' })).data;
  assert.ok(b.token, JSON.stringify(b));
  await call(api, 'POST', `/invites/${code}/join`, b.token); await call(api, 'POST', `/bots/${b.id}/commands`, aTok, { name: 'roll', description: 'Roll dice' });
  const wb = listen(app.port, b.token, '/converune/ws'); await new Promise((r) => setTimeout(r, 400));
  await B.reload(); await B.waitForSelector('#conn.on'); await B.click('#text'); await B.keyboard.type('/ro'); await B.waitForSelector('#ac:not([hidden]) button:has-text("/roll")'); await B.keyboard.press('Tab');
  await B.keyboard.type('2d6'); await B.press('#text', 'Enter');
  const ev = await wb.waitFor((e) => e.type === 'interaction' && e.command === 'roll', 5000); assert.equal(ev.args, '2d6'); assert.equal(ev.user.username, 'bobby');
  const posted = await call(api, 'POST', `/channels/${ev.channelId}/messages`, b.token, { content: 'You rolled 7', components: [{ id: 'again', label: 'Roll again', style: 'primary' }] }); assert.equal(posted.status, 201);
  await B.waitForSelector('.comps button:has-text("Roll again")', { timeout: 8000 }); await B.click('.comps button:has-text("Roll again")');
  const click = await wb.waitFor((e) => e.type === 'interaction' && e.customId === 'again', 5000); assert.equal(click.user.username, 'bobby');
  wb.ws.close(); console.log('slash command: autocompleted in the composer, delivered to the bot; bot button clicked and delivered back');

  // ---- DM call: A opens a DM with bobby, calls, B gets the ring dialog and joins
  await A.click('#members .member:has-text("bobby")'); await A.click('dialog[open] button:has-text("Message")');
  await A.waitForSelector('#callbtn:not([hidden])'); await A.click('#callbtn');
  await B.waitForSelector('dialog[open] h2:has-text("Incoming call")', { timeout: 8000 }); await B.click('dialog[open] button:has-text("Join call")');
  await A.waitForSelector('#voicebar:not([hidden])'); await B.waitForSelector('#voicebar:not([hidden])');
  console.log('DM call: ring dialog shown to the other person, both joined the call channel');
  await A.click('#vleave'); await B.click('#vleave');

  // ---- phone-sized layout: no horizontal overflow on the main screens (emulation, not a real phone)
  const M = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await M.goto(url); const over = async (label: string) => assert.ok(await M.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `no horizontal overflow: ${label}`);
  await over('sign in'); await M.fill('input[name=username]', 'alice'); await M.fill('input[name=password]', PW); await M.click('button[value=login]'); await M.waitForSelector('#conn.on'); await over('app');
  await M.click('#menu'); await over('channel list'); console.log('mobile layout: no horizontal overflow at 390px (emulated)');

  // ---- community templates: start from Gaming and get its categories and channels
  await B.click('button[title="Create community"]');
  await dialog(B, 'Create a community', { name: 'Squad', template: 'gaming', privacy: 'open' }, 'Create'); await B.waitForSelector('#cname:has-text("Squad")');
  for (const ch of ['announcements', 'looking-for-group', 'lobby', 'squad-2']) await B.waitForSelector(`#clist :text("${ch}")`);
  for (const cat of ['Info', 'Chat', 'Voice']) await B.waitForSelector(`#clist .fold:has-text("${cat}")`);
  console.log('community template: Gaming layout created');

  // ---- custom invite link: the owner sets one; opening it asks to join and lands in the community
  const vanity = await B.evaluate(async (base) => {
    const h = { authorization: 'Bearer ' + localStorage.cc_token, 'content-type': 'application/json' };
    const squad = (await (await fetch(base + '/api/communities', { headers: h })).json()).communities.find((c: any) => c.name === 'Squad');
    return (await (await fetch(base + `/api/communities/${squad.id}/vanity`, { method: 'PUT', headers: h, body: JSON.stringify({ code: 'Squad-HQ' }) })).json()).vanity;
  }, api);
  assert.equal(vanity, 'squad-hq');
  await B.evaluate(async (base) => {
    const h = { authorization: 'Bearer ' + localStorage.cc_token, 'content-type': 'application/json' };
    const squad = (await (await fetch(base + '/api/communities', { headers: h })).json()).communities.find((c: any) => c.name === 'Squad');
    for (const [name, color] of [['Raider', '#ff6b8a'], ['Builder', '#3ddc97']]) await fetch(base + `/api/communities/${squad.id}/roles`, { method: 'POST', headers: h, body: JSON.stringify({ name, color, selfAssign: true }) });
  }, api);
  await C.goto(url + '#/invite/squad-hq'); await C.waitForSelector('dialog[open] h2:has-text("Join this community?")');
  await C.click('dialog[open] button:has-text("Join")'); await C.waitForSelector('#cname:has-text("Squad")');
  assert.ok(!(await C.evaluate(() => location.hash)).includes('invite'), 'invite hash cleared after use');
  console.log('custom invite link: open, confirm, joined');
  // ---- onboarding role picks: offered once after joining, saved, and shown on the member
  await C.waitForSelector('dialog[open] h2:has-text("Pick your roles")');
  await C.click('dialog[open] label.pickrole:has-text("Builder")'); await C.click('dialog[open] button:has-text("Save")');
  await C.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Roles saved'));
  const cRoles = await C.evaluate(async (base) => { const h = { authorization: 'Bearer ' + localStorage.cc_token }; const squad = (await (await fetch(base + '/api/communities', { headers: h })).json()).communities.find((c: any) => c.name === 'Squad'); return squad.roles.filter((r: any) => squad.roleIds.includes(r.id)).map((r: any) => r.name); }, api);
  assert.deepEqual(cRoles, ['Builder']);
  console.log('onboarding role picks: offered, picked, saved');

  // ---- following announcements: Hall's owner follows Squad #announcements into Hall #general
  await A.evaluate(async (base) => { await fetch(base + '/api/invites/squad-hq/join', { method: 'POST', headers: { authorization: 'Bearer ' + localStorage.cc_token } }); }, api);
  await A.reload(); await A.waitForSelector('#conn.on');
  await A.click('#communities button[aria-label^="Squad"], #communities button[title^="Squad"]');
  await A.waitForSelector('dialog[open] h2:has-text("Pick your roles")'); await A.click('dialog[open] button:has-text("Skip")');
  await A.click('#clist :text("announcements")', { button: 'right' }); await A.click('dialog[open] button:has-text("Follow in another community")');
  await A.waitForSelector('dialog[open] h2:has-text("Follow #announcements")');
  await A.selectOption('dialog[open] select[name=target]', { label: 'Hall #general' }); await A.click('dialog[open] button:has-text("Follow")');
  await A.waitForFunction(() => document.querySelector('#toast')?.textContent?.startsWith('Following'));
  await B.click('#clist :text("announcements")'); await say(B, 'Patch notes are up'); await msg(B, 'Patch notes are up').waitFor();
  await A.click('#communities button[aria-label^="Hall"], #communities button[title^="Hall"]'); await A.click('#clist :text("general")');
  const copy = msg(A, 'Patch notes are up'); await copy.waitFor();
  assert.equal((await copy.locator('.xpost').textContent())?.trim(), 'From Squad #announcements');
  console.log('announcement following: post copied with its source');

  // ---- saved template: Squad's owner saves it; a template link opens Create community with that layout
  await B.click('#manage'); await B.click('dialog[open] button:has-text("Save as template")');
  const tlink = (await (await B.waitForSelector('dialog[open] code.vlink:has-text("#/template/")')).textContent())!.trim(); await B.keyboard.press('Escape');
  await C.goto(tlink.replace(/^https?:\/\/[^/]+/, origin)); await C.waitForSelector('dialog[open] h2:has-text("Create a community")');
  assert.equal(await C.inputValue('dialog[open] input[name=name]'), 'Squad');
  await C.fill('dialog[open] input[name=name]', 'Squad Two'); await C.selectOption('dialog[open] select[name=privacy]', 'open'); await C.click('dialog[open] button:has-text("Create")');
  await C.waitForSelector('#cname:has-text("Squad Two")'); await C.waitForSelector('#clist :text("looking-for-group")'); await C.waitForSelector('#clist .fold:has-text("Voice")');
  console.log('saved template: link opens Create community with the saved layout');

  // ---- drafts survive a reload in the same tab
  await C.fill('#text', 'half-written thought'); await C.waitForTimeout(500); await C.reload(); await C.waitForSelector('#conn.on');
  await C.waitForFunction(() => (document.querySelector('#text') as HTMLTextAreaElement).value === 'half-written thought', null, { timeout: 5000 });
  await C.fill('#text', ''); await C.waitForTimeout(400);
  console.log('draft kept across reload');

  // ---- account switching: add a second account, switch back without a password, sign out only the current one
  await B.click('#settings'); await B.click('dialog[open] button:has-text("Add another account")');
  await B.waitForSelector('#savedAccounts button:has-text("Continue as bobby")');
  await B.fill('input[name=username]', 'dora'); await B.fill('input[name=password]', PW); await B.click('button[value=register]');
  await B.waitForSelector('dialog[open] #rc'); await B.click('dialog[open] button:has-text("I have saved it")'); await B.waitForSelector('#conn.on');
  assert.equal((await B.textContent('#mename'))?.trim(), 'dora');
  await B.click('#settings'); await B.click('dialog[open] .item:has-text("bobby") button:has-text("Switch")'); await B.waitForSelector('#conn.on');
  assert.equal((await B.textContent('#mename'))?.trim(), 'bobby', 'switched back without a password');
  await B.click('#settings'); await B.click('dialog[open] button:has-text("Sign out")'); await B.waitForSelector('#auth:not([hidden])');
  assert.equal(await B.locator('#savedAccounts button').count(), 1); await B.waitForSelector('#savedAccounts button:has-text("Continue as dora")');
  await B.click('#savedAccounts button'); await B.waitForSelector('#conn.on'); assert.equal((await B.textContent('#mename'))?.trim(), 'dora');
  console.log('account switching: add, switch, sign out one OK');

  assert.deepEqual(errors, [], 'no unexpected page errors: ' + errors.join(' | '));
  console.log('FEATURES E2E OK');
} catch (e) { failed = true; console.error('FEATURES E2E FAILED:', e); }
finally { await browser.close(); await app.close(); pageSrv.close(); process.exit(failed ? 1 : 0); }
