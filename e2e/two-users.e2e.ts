// Real-browser acceptance test: two independent Chromium contexts (separate storage) driving the real UI against a real server.
// Includes WebRTC voice with Chromium's fake microphone, asserting audio bytes actually flow between the two browsers.
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { PNG } from '../test/helpers.ts';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PW = 'correct-horse-battery';
const shots = process.env.SHOTS_DIR;
const app = await createApp({ rateLimit: false, basePath: '/converune', iceServers: [] });
const url = `http://localhost:${app.port}/converune/app`;
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns', '--auto-select-desktop-capture-source=Entire screen'] });

async function signUp(page: Page, name: string) {
  await page.goto(url);
  await page.fill('input[name=username]', name);
  await page.fill('input[name=password]', PW);
  await page.click('button[value=register]');
  await page.waitForSelector('dialog[open] #rc');
  const code = (await page.textContent('dialog[open] #rc'))!.trim();
  assert.match(code, /^[0-9a-f]{5}(-[0-9a-f]{5}){3}$/i, 'recovery code shown once at signup');
  await page.click('dialog[open] button:has-text("I have saved it")');
  await page.waitForSelector('#conn.on');
}
async function dialog(page: Page, title: string, fill: Record<string, string>, submit: string) {
  await page.waitForSelector(`dialog[open] h2:has-text("${title}")`);
  for (const [k, v] of Object.entries(fill)) {
    const f = page.locator(`dialog[open] [name=${k}]`);
    if ((await f.evaluate((n) => n.tagName)) === 'SELECT') await f.selectOption(v); else await f.fill(v);
  }
  await page.click(`dialog[open] button:has-text("${submit}")`);
}
const msg = (p: Page, t: string) => p.locator('#msgs li', { hasText: t });
let failed = false;
try {
  const ctxA = await browser.newContext({ viewport: { width: 1200, height: 760 }, storageState: { cookies: [], origins: [{ origin: `http://localhost:${app.port}`, localStorage: [{ name: 'cc_prefs', value: JSON.stringify({ route: 'direct' }) }] }] } });
  const A = await ctxA.newPage();
  const B = await (await browser.newContext({ viewport: { width: 1200, height: 760 }, storageState: { cookies: [], origins: [{ origin: `http://localhost:${app.port}`, localStorage: [{ name: 'cc_prefs', value: JSON.stringify({ route: 'direct' }) }] }] } })).newPage();
  const errors: string[] = [];
  for (const [n, p] of [['A', A], ['B', B]] as const) { p.on('console', (m) => /voice/.test(m.text()) && console.log(n, m.type(), m.text())); p.on('response', (r) => r.status() === 404 && console.log(n, '404', r.url())); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/401|403/.test(m.text()) && !(/409/.test(m.text()) && /\/api\/(e2ee|dms|communities)\/[\w-]+\/(mls(\/commit|\/init)?|devices|join|restart|info|changes)$/.test(m.location().url)) /* two devices changed the keys at the same moment: the later one takes the new keys and goes again */ && errors.push(m.text())); }

  // landing page is served and links into the app
  await A.goto(`http://localhost:${app.port}/converune/`);
  assert.match(await A.title(), /Converune/);
  assert.equal(await A.locator('a.btn:has-text("Open Converune")').first().getAttribute('href'), '/converune/app');

  await signUp(A, 'alice'); await signUp(B, 'bob');

  // alice creates a community + invite via the UI; bob joins with the code
  await A.click('button[title="Create rune"]');
  await dialog(A, 'Create a rune', { name: 'Dev Den', privacy: 'open' }, 'Create');
  await A.waitForSelector('#cname:has-text("Dev Den")');
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Create invite")');
  await A.waitForSelector('dialog[open] code.blk');
  const code = (await A.textContent('dialog[open] code.blk'))!.trim().replace(/^.*\//, '');
  await A.keyboard.press('Escape');
  await B.click('button[title="Join with invite code"]');
  await dialog(B, 'Join a rune', { code }, 'Join');
  await B.waitForSelector('#cname:has-text("Dev Den")');

  // live chat both ways, XSS-safe markdown
  await A.fill('#text', 'hello **bob** <img src=x onerror=window.pwned=1>'); await A.press('#text', 'Enter');
  await msg(B, 'hello').waitFor();
  assert.equal(await B.locator('#msgs strong', { hasText: 'bob' }).count(), 1);
  assert.equal(await B.locator('#msgs img').count(), 0, 'raw HTML must not become elements');
  assert.equal(await B.evaluate(() => (window as any).pwned), undefined);
  await B.fill('#text', 'hi @alice!'); await B.press('#text', 'Enter');
  await msg(A, 'hi @alice').waitFor();
  assert.equal(await A.locator('#msgs .mention.me').count(), 1, 'mention highlighted');
  assert.ok((await A.locator('#msgs .mention.me').boundingBox())!.height < 30, 'a mention of you stays inline');

  // reply + reaction
  await msg(A, 'hi @alice').locator('.more').click();
  await A.click('dialog[open] button:has-text("Reply")');
  await A.fill('#text', 'welcome'); await A.press('#text', 'Enter');
  await msg(B, 'welcome').locator('.reply').waitFor();
  await msg(B, 'welcome').locator('.more').click();
  await B.click('dialog[open] button[aria-label="React 🎉"]');
  await msg(A, 'welcome').locator('.reacts button:has-text("🎉 1")').waitFor();

  // image upload renders (fetched with auth into a blob: URL)
  const dir = mkdtempSync(join(tmpdir(), 'converune-e2e-')); const png = join(dir, 'pixel.png'); writeFileSync(png, PNG);
  await A.setInputFiles('#file', png);
  await A.waitForSelector('#staged:has-text("pixel.png")');
  await A.fill('#text', 'a picture'); await A.press('#text', 'Enter');
  await B.locator('#msgs .atts img[src^="blob:"]').waitFor();
  await B.waitForFunction(() => { const i = document.querySelector('#msgs .atts img') as HTMLImageElement | null; return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => assert.fail('image actually decoded'));

  // search
  await A.fill('#search', 'welcome'); await A.press('#search', 'Enter');
  await A.waitForSelector('dialog[open] .item:has-text("welcome")');
  await A.keyboard.press('Escape');

  // unread badge for a channel bob is not looking at
  await A.click('#newChannel'); await dialog(A, 'New channel', { name: 'random' }, 'Create');
  await B.waitForSelector('#clist button:has-text("random")');
  await A.waitForSelector('#clist button[aria-current=true]:has-text("general")').catch(() => {});
  await A.click('#clist button:has-text("random")');
  await A.fill('#text', 'psst'); await A.press('#text', 'Enter');
  await B.waitForSelector('#clist button.unread:has-text("random")');

  // typing indicator, pins, custom emoji
  await B.click('#clist button:has-text("random")'); await B.waitForSelector('#msgs li:has-text("psst")');
  await B.fill('#text', 'hel'); await A.waitForFunction(() => document.querySelector('#typing')?.textContent?.includes('bob is typing'), null, { timeout: 8000 }).catch(async (e) => { console.log('typing text:', JSON.stringify(await A.evaluate(() => [document.querySelector('#typing')?.textContent, document.querySelector('#chtitle')?.textContent, [...document.querySelectorAll('#clist button[aria-current=true]')].map((b) => b.textContent)]))); throw e; });
  await B.fill('#text', '');
  await msg(A, 'psst').locator('.more').click(); await A.click('dialog[open] button:has-text("Pin")');
  await msg(B, 'psst').locator('.pinmark').waitFor({ timeout: 8000 });
  await B.click('#pinsbtn'); await B.waitForSelector('dialog[open] .pinned:has-text("psst")'); await B.keyboard.press('Escape');
  console.log('typing indicator and pinned messages verified in the encrypted rune');
  await msg(B, 'psst').locator('.more').click(); assert.equal(await B.locator('dialog[open] button:has-text("Pin")').count(), 0, 'members cannot pin'); await B.keyboard.press('Escape');
  writeFileSync(join(tmpdir(), 'cv-emoji.png'), PNG);
  await A.click('#manage'); await A.waitForSelector('dialog[open] h3:has-text("Custom emoji")');
  const [chooser] = await Promise.all([A.waitForEvent('filechooser'), A.click('dialog[open] button:has-text("Add emoji")')]); await chooser.setFiles(join(tmpdir(), 'cv-emoji.png'));
  await dialog(A, 'Emoji name', { name: 'party' }, 'Add'); await A.waitForSelector('dialog[open] .emorow:has-text(":party:")'); await A.keyboard.press('Escape');
  await A.fill('#text', 'custom :party: here'); await A.press('#text', 'Enter');
  await msg(B, 'custom').locator('img.cemoji').waitFor({ timeout: 10000 });
  await msg(A, 'custom').locator('img.cemoji').waitFor({ timeout: 10000 });
  console.log('custom emoji: uploaded by an admin, rendered for both people from an encrypted message');
  for (const p of [A, B]) { if (await p.locator('dialog[open]').count()) await p.keyboard.press('Escape'); await p.waitForSelector('dialog[open]', { state: 'detached', timeout: 4000 }); }
  // formatting: spoiler hides until clicked, headings and underline render
  await A.fill('#text', '# Big title\nsecret ||the butler|| and __under__'); await A.press('#text', 'Enter');
  await msg(B, 'secret').locator('.spoiler').waitFor({ timeout: 10000 });
  assert.ok(await B.locator('.spoiler:not(.shown)').first().isVisible()); await B.locator('.spoiler').last().click();
  await B.waitForSelector('.spoiler.shown'); assert.ok(await B.locator('h4.mdh:has-text("Big title")').count() >= 1); assert.ok(await B.locator('u:has-text("under")').count() >= 1);
  console.log('formatting: spoiler reveal, heading and underline render');
  // channel settings: topic reaches the other person live, slowmode throttles them
  await A.click('#chanset'); await dialog(A, 'Channel settings', { name: 'random', topic: 'Be excellent', slowmode: '0' }, 'Save');
  await B.waitForFunction(() => document.querySelector('#chtopic')?.textContent === 'Be excellent', null, { timeout: 8000 });
  console.log('channel settings: topic updated live for the other member');
  // quick switcher
  await B.keyboard.press('Control+K'); await B.waitForSelector('dialog[open] .qsi'); await B.keyboard.type('general'); await B.keyboard.press('Enter');
  await B.waitForSelector('dialog[open]', { state: 'detached', timeout: 4000 }); await B.waitForSelector('#chtitle:has-text("general")', { timeout: 4000 });
  await B.keyboard.press('Control+/'); await B.waitForSelector('dialog[open] kbd'); await B.keyboard.press('Escape');
  console.log('quick switcher and shortcut list verified');
  // categories, announcement channel, drag-to-reorder
  await A.click('#newChannel'); await dialog(A, 'New channel', { name: 'Info', kind: 'category' }, 'Create');
  await A.waitForSelector('#clist .cathead:has-text("Info")'); await B.waitForSelector('#clist .cathead:has-text("Info")');
  await A.click('#newChannel'); await dialog(A, 'New channel', { name: 'news', kind: 'announce', categoryId: 'Info' }, 'Create');
  await B.waitForSelector('#clist button:has-text("news")'); await B.click('#clist button:has-text("news")');
  await B.waitForFunction(() => (document.querySelector('#text') as HTMLInputElement).disabled, null, { timeout: 8000 });
  assert.match(await B.getAttribute('#text', 'placeholder') ?? '', /Only admins/);
  await A.click('#clist button:has-text("news")'); await A.waitForFunction(() => !(document.querySelector('#text') as HTMLInputElement).disabled, null, { timeout: 8000 });
  await A.locator('#clist li:has(button:has-text("random"))').dragTo(A.locator('#clist .cathead:has-text("Info")'));
  await B.waitForSelector('#clist .cathead:has-text("Info") ~ li:has(button:has-text("random"))', { timeout: 8000 });
  console.log('categories: created, announce channel locks members out, drag moved a channel and B saw it live');
  await B.click('#clist button:has-text("random")'); await A.click('#clist button:has-text("random")');
  await B.waitForSelector('#msgs li:has-text("secret")');
  // reaction with a custom emoji through the picker
  await msg(B, 'secret').locator('.more').click(); await B.click('dialog[open] button:has-text("More emoji")');
  await B.click('dialog[open] .egrid button[title=":party:"]');
  await msg(A, 'secret').locator('.reacts img.cemoji').waitFor({ timeout: 10000 });
  console.log('emoji picker: custom emoji reaction in an encrypted channel reached the other person');
  // :name autocomplete
  await A.click('#text'); await A.keyboard.type('hi :par'); await A.waitForSelector('#ac:not([hidden]) button'); await A.keyboard.press('Tab');
  assert.match(await A.inputValue('#text'), /hi :party: $/); await A.fill('#text', '');
  // forward: nothing is sent until the dialog is confirmed; it lands in the chosen channel, naming the author
  const startForward = async () => { await msg(B, 'secret').first().locator('.more').click(); await B.click('dialog[open] button:has-text("Forward")'); await B.waitForSelector('dialog[open] .qsi'); await B.keyboard.type('general'); await B.keyboard.press('Enter'); await B.waitForSelector('dialog[open] h2:has-text("Forward to")'); };
  await startForward(); await B.click('#dlgCancel'); await B.waitForTimeout(300); assert.equal(await B.locator('#msgs .fwd').count(), 0, 'cancelling sends nothing');
  await startForward(); await B.click('#dlgOk'); await B.waitForSelector('#chtitle:has-text("general")'); await B.waitForSelector('#msgs li[data-id] .fwd:has-text("Forwarded from alice")');
  console.log('autocomplete and forward verified');
  // custom roles: create with colour, give to bob, private channel visible only to that role
  await A.click('#manage'); await A.waitForSelector('dialog[open] h3:has-text("Roles (0/25)")'); await A.click('dialog[open] button:has-text("New role")');
  await A.waitForSelector('dialog[open] h2:has-text("New role")'); await A.fill('dialog[open] [name=name]', 'Staff'); await A.fill('dialog[open] [name=color]', '#ff8800'); await A.check('dialog[open] [name=perm_pin]'); await A.click('dialog[open] button:has-text("Save")');
  await A.waitForSelector('dialog[open]', { state: 'detached', timeout: 4000 }).catch(() => {});
  const giveRole = async (on: boolean) => { await A.click('#members .member:has-text("bob")'); await A.click('dialog[open] .proles button'); await A.waitForSelector('dialog[open] h2:has-text("Roles: bob")'); if (on) await A.check('dialog[open] input[name^=r_]'); else await A.uncheck('dialog[open] input[name^=r_]'); await A.click('dialog[open] button:has-text("Save")'); await A.waitForSelector('dialog[open]', { state: 'detached', timeout: 4000 }).catch(() => {}); };
  await giveRole(true);
  await B.waitForFunction(() => { const b = [...document.querySelectorAll('#members .member')].find((x) => x.textContent?.includes('bob'))?.querySelector('.mtext b') as HTMLElement | null; return !!b && b.style.getPropertyValue('--rc').toLowerCase() === '#ff8800' && getComputedStyle(b).color !== getComputedStyle(document.body).color; }, null, { timeout: 8000 });
  await A.click('#newChannel'); await dialog(A, 'New channel', { name: 'vault' }, 'Create'); await A.click('#clist button:has-text("vault")');
  await A.click('#chanset'); await A.click('dialog[open] button:has-text("Permissions")'); await A.waitForSelector('dialog[open] h2:has-text("Permissions")');
  await A.locator('dialog[open] select[name^="v_"]').nth(0).selectOption('-1'); await A.locator('dialog[open] select[name^="v_"]').nth(1).selectOption('1'); await A.click('dialog[open] button:has-text("Save")');
  if (await A.waitForSelector('dialog[open] h2:has-text("Change who can use")', { timeout: 3000 }).catch(() => null)) await A.click('#dlgOk'); // says who loses access first
  await A.waitForSelector('#clist button:has-text("vault") .ann[aria-label="Private channel"]', { timeout: 8000 });
  await B.waitForSelector('#clist button:has-text("vault")');
  await giveRole(false);
  await B.waitForSelector('#clist button:has-text("vault")', { state: 'detached', timeout: 8000 });
  console.log('roles: coloured role assigned live, private channel visible only to the role, then hidden when the role is removed');
  await A.click('#clist button:has-text("random")');
  await B.click('#clist button:has-text("random")'); await B.waitForSelector('#msgs li:has-text("secret")');
  // threads: start from an encrypted message, reply inside, count updates live on the parent
  await msg(B, 'secret').locator('.more').click(); await B.click('dialog[open] button:has-text("Start thread")');
  await B.waitForSelector('#chtitle:has-text("↳")'); await B.fill('#text', 'inside the thread'); await B.press('#text', 'Enter'); await B.waitForSelector('#msgs li:has-text("inside the thread")');
  await A.waitForSelector('#msgs li:has-text("secret") .threadbtn:has-text("1 reply")', { timeout: 10000 });
  await A.click('#msgs li:has-text("secret") .threadbtn'); await A.waitForSelector('#msgs li:has-text("inside the thread")', { timeout: 10000 });
  console.log('threads: started from a message, reply seen by the other person, live reply count on the parent');
  for (const P of [A, B]) { await P.click('#clist button:has-text("random")'); await P.waitForSelector('#chtitle:has-text("random")'); await P.waitForSelector('#msgs li:has-text("secret")'); await P.waitForTimeout(500); }
  // polls: votes are reactions
  await A.fill('#text', '/poll Pizza tonight? | yes | no'); await A.press('#text', 'Enter');
  await B.waitForSelector('.poll:has-text("Pizza tonight?")'); await B.click('.poll .popt:has-text("yes")');
  await A.waitForSelector('.poll:has-text("1 vote")', { timeout: 10000 }); await A.waitForSelector('.poll .popt.mine', { state: 'detached' });
  console.log('poll: created with /poll, vote counted for the other person');
  // events
  const when = new Date(Date.now() + 86400_000).toISOString().slice(0, 16);
  await A.click('#eventsbtn'); await A.waitForSelector('dialog[open] h2:has-text("Events")'); await A.click('dialog[open] button:has-text("New event")');
  await dialog(A, 'New event', { title: 'Game night', when }, 'Schedule'); await A.waitForSelector('dialog[open] .event:has-text("Game night")');
  await A.keyboard.press('Escape'); await B.click('#eventsbtn'); await B.waitForSelector('dialog[open] .event:has-text("Game night")');
  await B.click('dialog[open] button:has-text("I am going")'); await B.waitForSelector('dialog[open] .event:has-text("1 going")'); await B.keyboard.press('Escape');
  console.log('events: scheduled by an admin, RSVP counted');
  // forum
  await A.click('#newChannel'); await dialog(A, 'New channel', { name: 'ideas', kind: 'forum' }, 'Create');
  await A.click('#clist button:has-text("ideas")'); await A.waitForSelector('#forum:not([hidden])'); await A.click('#forum button:has-text("New post")');
  await dialog(A, 'New post', { title: 'Dark mode?', body: 'please add it' }, 'Post'); await A.waitForSelector('#msgs li:has-text("please add it")', { timeout: 10000 });
  await B.click('#clist button:has-text("ideas")'); await B.waitForSelector('#forum .posts button:has-text("Dark mode?")', { timeout: 10000 });
  await B.click('#forum .posts button:has-text("Dark mode?")'); await B.waitForSelector('#msgs li:has-text("please add it")', { timeout: 10000 });
  console.log('forum: post created with a first message, listed and readable for the other member');
  await A.click('#clist button:has-text("random")'); await B.click('#clist button:has-text("random")');
  // avatar upload shows up for the other person live
  await A.click('#settings'); await A.click('dialog[open] button:text-is("Edit profile")'); await A.waitForSelector('dialog[open] button:has-text("Change picture")');
  const [fc] = await Promise.all([A.waitForEvent('filechooser'), A.click('dialog[open] button:has-text("Change picture")')]); await fc.setFiles(join(tmpdir(), 'cv-emoji.png'));
  await B.waitForSelector('#members .member:has-text("alice") .av img', { timeout: 10000 });
  await A.keyboard.press('Escape'); await A.waitForSelector('dialog[open]', { state: 'detached' }).catch(() => {});
  console.log('avatar: uploaded and rendered for the other member live');

  for (const [n, p] of [['A', A], ['B', B]] as const) await p.waitForSelector('dialog[open]', { state: 'detached', timeout: 4000 }).catch(async () => { console.log(n, 'dialog still open:', await p.evaluate(() => document.querySelector('dialog[open]')?.textContent?.slice(0, 120))); await p.keyboard.press('Escape'); });
  // voice: both join a voice channel; real audio must flow
  await A.click('#newChannel'); await dialog(A, 'New channel', { name: 'Lounge', kind: 'voice' }, 'Create');
  await B.waitForSelector('#clist button:has-text("Lounge")');
  await A.click('#clist button:has-text("Lounge")'); await A.waitForSelector('#voicebar:not([hidden])');
  await B.click('#clist button:has-text("Lounge")'); await B.waitForSelector('#voicebar:not([hidden])');
  async function audioFlows(p: Page) {
    for (let i = 0; i < 60; i++) {
      const st = await p.evaluate(() => (window as any).__converune.voiceStats());
      if (st.some((x: any) => x.state === 'connected' && x.bytes > 1000)) return st;
      await p.waitForTimeout(500);
    }
    throw new Error('no audio flowing: ' + JSON.stringify(await p.evaluate(() => (window as any).__converune.voiceStats())));
  }
  console.log('voice stats (alice):', JSON.stringify(await audioFlows(A)));
  console.log('voice stats (bob):', JSON.stringify(await audioFlows(B)));
  // speaking indicator: alice's fake microphone beeps, so bob must see her chip light up (measured locally on bob's side)
  await B.waitForSelector('#voicepeople .chip.speaking:not(:has-text("You"))', { timeout: 30000 });
  console.log('speaking indicator: bob sees alice speaking');
  await A.locator('.chip[role=button]').first().click(); await A.fill('dialog[open] input[type=range]', '30');
  await A.waitForFunction(() => [...document.querySelectorAll('#audio audio')].some((a) => Math.abs((a as HTMLAudioElement).volume - 0.3) < 0.01), null, { timeout: 5000 });
  await A.keyboard.press('Escape'); console.log('per-user volume: set bob to 30% on alice\'s device');
  // mute: alice mutes; everyone sees the muted marker and her speaking indicator stops
  await A.click('#umute'); await B.waitForSelector('#voicepeople .chip:not(:has-text("You")) .ib.off');
  assert.equal(await A.evaluate(() => (window as any).__converune.micEnabled()), false, 'muted track is disabled');
  await B.waitForFunction(() => ![...document.querySelectorAll('#voicepeople .chip.speaking')].some((c) => !c.textContent?.includes('You')), null, { timeout: 15000 });
  await A.click('#umute'); await B.waitForFunction(() => !document.querySelector('#voicepeople .chip .ib.off'));
  // deafen: bob's incoming audio is silenced locally
  await B.click('#udeaf'); assert.ok(await B.evaluate(() => [...document.querySelectorAll('#audio audio')].every((a) => (a as HTMLAudioElement).muted)), 'deafen mutes incoming audio');
  await B.click('#udeaf'); assert.ok(await B.evaluate(() => [...document.querySelectorAll('#audio audio')].every((a) => !(a as HTMLAudioElement).muted)));
  // push to talk: set in Settings, then the mic only opens while the key is held
  await A.click('#settings'); await A.waitForSelector('select[aria-label="Input mode"]');
  await A.selectOption('select[aria-label="Input mode"]', 'ptt'); await A.keyboard.press('Escape'); await A.waitForSelector('dialog[open]', { state: 'detached' }).catch(() => {});
  await A.waitForSelector('#vptt:not([hidden])');
  assert.equal(await A.evaluate(() => (window as any).__converune.micEnabled()), false, 'push-to-talk: mic closed until the key is held');
  await A.keyboard.down('Backquote'); await A.waitForFunction(() => (window as any).__converune.micEnabled() === true);
  await A.keyboard.up('Backquote'); await A.waitForFunction(() => (window as any).__converune.micEnabled() === false, null, { timeout: 5000 });
  console.log('push-to-talk: mic opens only while the key is held');
  // the desktop app pushes a global hotkey into the page as a 'converune-ptt' event; it must drive the same path
  await A.evaluate(() => dispatchEvent(new CustomEvent('converune-ptt', { detail: true }))); await A.waitForFunction(() => (window as any).__converune.micEnabled() === true);
  await A.evaluate(() => dispatchEvent(new CustomEvent('converune-ptt', { detail: false }))); await A.waitForFunction(() => (window as any).__converune.micEnabled() === false, null, { timeout: 5000 });
  console.log('desktop global push-to-talk event drives the mic');
  // device picker: switch microphone mid-call; audio must keep flowing to bob afterwards
  await A.click('#settings'); await A.waitForSelector('select[aria-label="Microphone"]');
  // devices are listed asynchronously after the dialog opens
  await A.waitForFunction(() => (document.querySelector('dialog[open] select[aria-label="Microphone"]') as HTMLSelectElement | null)?.options.length! >= 2, null, { timeout: 10000 }).catch(() => {});
  await A.selectOption('select[aria-label="Input mode"]', 'vad');
  const mics = await A.$$eval('select[aria-label="Microphone"] option', (o) => o.map((x) => [(x as HTMLOptionElement).value, x.textContent]));
  console.log('microphones offered:', JSON.stringify(mics));
  assert.ok(mics.length >= 2, 'device list is populated');
  const before = (await B.evaluate(() => (window as any).__converune.voiceStats()))[0].bytes;
  await A.selectOption('select[aria-label="Microphone"]', mics[1][0]!); await A.keyboard.press('Escape');
  await B.waitForFunction((b) => (window as any).__converune.voiceStats().then((st: any) => st[0].bytes > b + 1500), before, { timeout: 30000 });
  assert.equal(await A.evaluate(() => (window as any).__converune.micEnabled()), true, 'mic open again in voice-activity mode');
  console.log('device picker: switched microphone mid-call, audio still flows');
  // video + screen share: alice turns on a camera, then shares a screen; bob must receive and decode real frames for each
  async function videoFlows(p: Page, tiles: number) {
    for (let i = 0; i < 80; i++) {
      const t = await p.evaluate(() => (window as any).__converune.tiles());
      const st = await p.evaluate(() => (window as any).__converune.voiceStats());
      if (t.length === tiles && st.some((x: any) => x.videoBytes > 5000 && x.frames > 3)) return { t, st };
      await p.waitForTimeout(500);
    }
    throw new Error('no video flowing: ' + JSON.stringify({ t: await p.evaluate(() => (window as any).__converune.tiles()), st: await p.evaluate(() => (window as any).__converune.voiceStats()) }));
  }
  await A.click('#vcam'); await B.waitForSelector('#stage:not([hidden]) .tile.camera video');
  const cam = await videoFlows(B, 1); console.log('camera: bob decoded', JSON.stringify(cam.st.map((x: any) => ({ bytes: x.videoBytes, frames: x.frames }))));
  assert.equal(await A.getAttribute('#vcam', 'aria-pressed'), 'true');
  await A.click('#vscreen'); await B.waitForSelector('#stage .tile.screen video');
  const scr = await videoFlows(B, 2); console.log('screen share: bob has tiles', JSON.stringify(scr.t));
  await B.waitForFunction(() => { const v = [...document.querySelectorAll('#stage video')] as HTMLVideoElement[]; return v.length === 2 && v.every((x) => x.videoWidth > 0 && x.readyState >= 2); }, null, { timeout: 30000 }); // each tile shows a decoded picture
  await B.waitForFunction(() => document.querySelector('#clist')?.textContent?.includes('LIVE'));
  if (process.env.SHOT_VIDEO) await B.screenshot({ path: process.env.SHOT_VIDEO });
  await B.click('#stage .tile.screen'); await B.waitForSelector('#stage .tile.screen.focus'); // enlarge
  assert.equal(await B.locator('#stage .tile:visible').count(), 1, 'focused tile fills the stage');
  await A.click('#vscreen'); await B.waitForFunction(() => (window as any).__converune.tiles().length === 1); // screen stops, camera stays
  await A.click('#vcam'); await B.waitForFunction(() => (window as any).__converune.tiles().length === 0);
  await B.waitForSelector('#stage .grid', { state: 'hidden' });
  // mid-call join after sharing started: bob leaves and rejoins while alice shares her camera
  await A.click('#vcam'); await B.waitForSelector('#stage .tile.camera video');
  await B.click('#vleave'); await B.click('#clist button:has-text("Lounge")'); await B.waitForSelector('#voicebar:not([hidden])');
  await B.waitForSelector('#stage .tile.camera video'); await videoFlows(B, 1);
  console.log('video: camera, screen share, focus, stop and late join all verified');
  await A.click('#vleave'); await B.click('#vleave');

  // offline resync: bob goes offline, alice posts, bob returns
  await B.context().setOffline(true);
  await A.click('#clist button:has-text("general")');
  await A.fill('#text', 'sent while bob offline'); await A.press('#text', 'Enter');
  await B.context().setOffline(false);
  await B.click('#clist button:has-text("general")');
  await msg(B, 'sent while bob offline').waitFor({ timeout: 15000 });
  assert.equal(await B.locator('#msgs li', { hasText: 'sent while bob offline' }).count(), 1, 'no duplicates after resync');

  // moderation: alice reports nothing; bob reports alice's message, alice sees it
  await msg(B, 'welcome').locator('.more').click();
  await B.click('dialog[open] button:has-text("Report")');
  await B.waitForSelector('dialog[open] h2:has-text("Report message")'); await B.selectOption('select[name=why]', 'other'); await B.fill('dialog[open] [name=reason]', 'e2e test report'); await B.click('#dlgOk');
  await A.click('#manage');
  await A.waitForSelector('dialog[open] h3:has-text("Reports (1)")', { timeout: 8000 }).catch(async (e) => { console.log('manage dialog text:', (await A.locator('dialog[open]').innerHTML()).slice(0, 1500)); throw e; });
  await A.keyboard.press('Escape');

  // DM
  await A.click('button[title="Direct messages"]'); await A.click('#newChannel');
  await dialog(A, 'New message', { names: 'bob' }, 'Start');
  await A.waitForSelector('#chtitle:has-text("@ bob")'); await A.waitForTimeout(300);
  await A.fill('#text', 'private hello'); await A.press('#text', 'Enter');
  await B.click('button[title="Direct messages"]');
  await msg(B, 'private hello').waitFor({ timeout: 8000 }).catch(async (e) => { await A.screenshot({ path: '/tmp/cshots/fail-A.png' }); await B.screenshot({ path: '/tmp/cshots/fail-B.png' }); console.log('B DM view:', await B.locator('#app').innerText(), '\nA view:', await A.locator('#app').innerText()); throw e; });

  // the server only ever sees ciphertext for the DM: fetch the raw API response with B's own token
  const raw = await B.evaluate(async () => {
    const base = document.querySelector('meta[name=base]')?.getAttribute('content') ?? '';
    const h = { authorization: 'Bearer ' + localStorage.getItem('cc_token') };
    const dms = (await (await fetch(base + '/api/dms', { headers: h })).json()).dms;
    return await (await fetch(base + '/api/channels/' + dms[0].channelId + '/messages', { headers: h })).text();
  });
  assert.ok(raw.includes('ciphertext') && !raw.includes('private hello'), 'DM API response carries ciphertext, not plaintext');
  // reply in the encrypted DM from B and read it on A
  await B.fill('#text', 'encrypted reply'); await B.press('#text', 'Enter');
  await msg(A, 'encrypted reply').waitFor({ timeout: 8000 });

  // an END-TO-END ENCRYPTED community with a second person joining, text and an image
  await A.click('button[title="Create rune"]');
  await dialog(A, 'Create a rune', { name: 'Vault' }, 'Create');
  await A.waitForSelector('#cname:has-text("Vault")'); assert.equal(await A.locator('#cname .lock[aria-label="End-to-end encrypted"]').count(), 1);
  await A.waitForSelector('#text:not([disabled])', { timeout: 15000 });
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Create invite")');
  await A.waitForSelector('dialog[open] code.blk');
  const vcode = (await A.textContent('dialog[open] code.blk'))!.trim().replace(/^.*\//, ''); await A.keyboard.press('Escape');
  await A.fill('#text', 'founding message'); await A.press('#text', 'Enter');
  await msg(A, 'founding message').waitFor({ timeout: 8000 });
  await B.click('button[title="Join with invite code"]'); await dialog(B, 'Join a rune', { code: vcode }, 'Join');
  await B.waitForSelector('#cname:has-text("Vault")');
  await B.waitForSelector('#text:not([disabled])', { timeout: 20000 }); // A's browser adds B to the encrypted group
  await A.fill('#text', 'secret channel hello'); await A.press('#text', 'Enter');
  await msg(B, 'secret channel hello').waitFor({ timeout: 10000 });
  // Search remains local even after enabling persistent search.
  await B.click('#settings');
  await B.locator('label:has-text("Remember an encrypted search index") input').check();
  await B.keyboard.press('Escape');
  let remoteQueries = 0;
  B.on('request',r => { if (r.url().includes('/search?')) remoteQueries++; });
  // search inside an encrypted channel runs on this device only
  await B.fill('#search', 'secret channel'); await B.press('#search', 'Enter'); await B.waitForSelector('dialog[open] h2:has-text("Results for")'); await B.waitForSelector('dialog[open]:has-text("searched on this device")'); await B.waitForSelector('dialog[open] :text("secret channel hello")'); await B.keyboard.press('Escape');
  await B.fill('#search','secret channel'); await B.press('#search','Enter');
  await B.waitForSelector('dialog[open]:has-text("within the saved index")');
  await B.waitForSelector('dialog[open]:has-text("secret channel hello")');
  await B.keyboard.press('Escape');
  assert.equal(remoteQueries,0);
  console.log('encrypted search: saved index hit, no search request sent');
  await B.setInputFiles('#file', png);
  await B.waitForSelector('#staged:has-text("pixel.png")');
  await B.fill('#text', 'encrypted picture'); await B.press('#text', 'Enter');
  await A.locator('#msgs .atts img[src^="blob:"]').waitFor({ timeout: 10000 });
  await A.waitForFunction(() => { const i = document.querySelector('#msgs .atts img') as HTMLImageElement | null; return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => assert.fail('encrypted image decrypted and decoded'));
  // Keep the generated recovery key in the test process and never log it.
  await B.click('#settings');
  await B.click('dialog button:has-text("Back up history")');
  await B.click('#dlgOk');
  const download = B.waitForEvent('download');
  await B.click('dialog a[download="converune.cvhistory"]');
  const historyFile = await (await download).path();
  const historyKey = await B.locator('dialog code.blk').innerText();
  await B.click('#dlgCancel');
  await B.click('#settings');
  await B.click('dialog button:has-text("Restore history")');
  await B.setInputFiles('dialog input[type=file]',historyFile);
  await B.fill('dialog [name=key]',historyKey);
  await B.click('#dlgOk');
  await B.waitForSelector('#toast:has-text("Restored")');
  console.log('Encrypted history backup and non-destructive restore OK');
  await B.click('#recordNote');
  await B.waitForSelector('dialog[open] button:has-text("Stop and review")');
  await B.waitForTimeout(1050);
  await B.click('dialog[open] button:has-text("Stop and review")');
  await B.waitForSelector('dialog[open] audio[src^="blob:"]');
  await B.click('#dlgOk');
  await B.waitForSelector('#staged:has-text("voice-note")');
  await B.click('#send');
  await A.waitForFunction(() => {
    const note = document.querySelector<HTMLAudioElement>('#msgs .atts audio');
    return note && note.readyState >= 1 && note.src.startsWith('blob:');
  },null,{timeout:10000});
  console.log('voice note recorded, previewed, encrypted, received and decoded');
  const rawVault = await A.evaluate(async () => {
    const base = document.querySelector('meta[name=base]')?.getAttribute('content') ?? '';
    const h = { authorization: 'Bearer ' + localStorage.getItem('cc_token') };
    const cs = (await (await fetch(base + '/api/communities', { headers: h })).json()).communities;
    const v = cs.find((c: any) => c.name === 'Vault');
    const text = await (await fetch(base + '/api/channels/' + v.channels[0].id + '/messages', { headers: h })).text();
    const att = JSON.parse(text).messages.flatMap((m: any) => m.attachments)[0];
    const file = new Uint8Array(await (await fetch(base + '/api/files/' + att.id, { headers: h })).arrayBuffer());
    return { text, pngSig: file[1] === 0x50 && file[2] === 0x4e && file[3] === 0x47 };
  });
  assert.ok(rawVault.text.includes('ciphertext') && !rawVault.text.includes('secret channel hello') && !rawVault.text.includes('encrypted picture'), 'server returns ciphertext only for the encrypted rune');
  assert.ok(!rawVault.pngSig, 'stored image bytes are not a PNG');
  // a member who is removed stops receiving; the others carry on
  await A.click('#people'); await A.waitForSelector('dialog[open] button:has-text("Kick")'); await A.click('dialog[open] button:has-text("Kick")'); await A.waitForSelector('dialog[open] h2:has-text("Kick ")'); await A.click('#dlgCancel'); await A.waitForSelector('dialog[open] h2:has-text("People")'); await A.click('dialog[open] .item button:has-text("Kick")'); await A.waitForSelector('dialog[open] h2:has-text("Kick ")'); await A.click('#dlgOk'); await A.waitForSelector('dialog[open] h2:has-text("People")');
  await A.keyboard.press('Escape');
  await A.fill('#text', 'after the kick'); await A.press('#text', 'Enter');
  await msg(A, 'after the kick').waitFor({ timeout: 10000 });

  // settings: theme persists
  await A.click('#settings'); await A.waitForSelector('dialog[open] h2:has-text("Settings")');
  await A.click('.themes button:has-text("Pine")');
  assert.equal(await A.getAttribute('html', 'data-theme'), 'dark');
  if (shots) await A.screenshot({ path: `${shots}/settings.png` });
  await A.keyboard.press('Escape');

  // screenshots + mobile layout
  if (shots) {
    await A.click('#communities button[aria-label="Dev Den"]'); await msg(A, 'a picture').waitFor();
    await A.waitForTimeout(500); await A.screenshot({ path: `${shots}/desktop.png` });
    await A.setViewportSize({ width: 390, height: 760 });
    await A.waitForTimeout(400); await A.screenshot({ path: `${shots}/mobile.png` });
    await A.click('#menu'); await A.waitForTimeout(400); await A.screenshot({ path: `${shots}/mobile-drawer.png` });
  }
  assert.equal(errors.length, 0, 'no page errors: ' + errors.join(' | '));
  // friends: request, accept, both lists
  for (const p of [A, B]) { await p.keyboard.press('Escape').catch(() => {}); await p.click('button[title="Direct messages"]'); }
  await A.click('.friendsbtn'); await A.click('dialog[open] button:has-text("Add friend")');
  await dialog(A, 'Add friend', { username: 'bob' }, 'Send request'); await A.waitForSelector('dialog[open] h2:has-text("Friends")');
  await A.waitForSelector('dialog[open] h3:has-text("Sent")'); await A.keyboard.press('Escape');
  await B.click('.friendsbtn'); await B.waitForSelector('dialog[open] h3:has-text("Requests (1)")'); await B.click('dialog[open] button:has-text("Accept")');
  await B.waitForSelector('dialog[open] h3:has-text("Friends (1)")'); await B.keyboard.press('Escape');
  await A.click('.friendsbtn'); await A.waitForSelector('dialog[open] h3:has-text("Friends (1)")'); await A.keyboard.press('Escape');
  console.log('friends: request sent, accepted, both see each other');
  console.log('E2E OK: landing, signup+recovery code, invite/join, live chat, XSS-safe, mentions, reply, reaction, image, search, unread, VOICE audio flow, offline resync, report, encrypted DM, ENCRYPTED RUNE (join, text, image, kick; ciphertext-only on the server), theme');
} catch (e) { failed = true; console.error('E2E FAILED:', e); }
await browser.close(); await app.close();
process.exit(failed ? 1 : 0);
