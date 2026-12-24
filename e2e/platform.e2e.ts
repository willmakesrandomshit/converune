// Drives the third parity batch in a real browser: forwarding, preview pictures, bot forms and suggestions, GIFs, moderation settings, app logins, encrypted sends.
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createApp } from '../src/server.ts';
// @ts-ignore SDK ships without types
import { ConveruneBot } from '../sdk/javascript/converune.mjs';
import { call, listen, PNG } from '../test/helpers.ts';

let landed = ''; const GIF = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');
const site = createServer((q, r) => {
  const o = `http://127.0.0.1:${sp}`;
  if (q.url === '/pic.png') { r.writeHead(200, { 'content-type': 'image/png' }); return void r.end(PNG); }
  if (q.url === '/a.gif') { r.writeHead(200, { 'content-type': 'image/gif' }); return void r.end(GIF); }
  if (/^\/(search|trending)/.test(q.url!)) { r.writeHead(200, { 'content-type': 'application/json' }); return void r.end(JSON.stringify({ data: [{ id: 'cat1', title: 'Dancing cat', images: { fixed_width_downsampled: { url: o + '/a.gif' }, downsized: { url: o + '/a.gif' } } }] })); }
  if (q.url!.startsWith('/cb')) landed = q.url!;
  r.writeHead(200, { 'content-type': 'text/html' }); r.end('<title>Lighthouse news</title><meta property="og:image" content="/pic.png">');
});
await new Promise<void>((r) => site.listen(0, '127.0.0.1', r)); const sp = (site.address() as any).port as number;
const app = await createApp({ rateLimit: false, basePath: '/converune', allowPrivateFetch: true, gifKey: 'k', gifBase: `http://127.0.0.1:${sp}` });
const base = `http://localhost:${app.port}/converune`, browser = await chromium.launch(), errors: string[] = [];
const say = async (p: Page, t: string) => { await p.fill('#text', t); await p.press('#text', 'Escape'); await p.click('#send'); };
const row = (p: Page, t: string) => p.locator('#msgs li[data-id]', { hasText: t });
const act = async (p: Page, t: string, what: string) => { await row(p, t).last().hover(); await row(p, t).last().locator('.more').click(); await p.click(`dialog[open] button:has-text("${what}"), .menu button:has-text("${what}")`); };
const make = async (p: Page, name: string, privacy: string) => { await p.click('button[title="Create rune"]'); await p.fill('dialog[open] input[name=name]', name); await p.selectOption('dialog[open] select[name=privacy]', privacy); await p.click('#dlgOk'); await p.waitForSelector(`#cname:has-text("${name}")`); await p.waitForFunction(() => !(document.querySelector('#text') as HTMLTextAreaElement).disabled); };
const pick = async (p: Page, name: string) => { await p.click(`#communities button[aria-label*="${name}"], #communities button[title*="${name}"]`); await p.waitForSelector(`#cname:has-text("${name}")`); await p.waitForFunction(() => !(document.querySelector('#text') as HTMLTextAreaElement).disabled); };
try {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/app'); await p.fill('input[name=username]', 'plat_owner'); await p.fill('input[name=password]', 'correct-horse-battery'); await p.click('button[value=register]');
  await p.click('dialog[open] button:has-text("I have saved it")'); await p.waitForSelector('#conn.on');
  const token = await p.evaluate(() => localStorage.getItem('cc_token')!);
  await make(p, 'Harbour', 'open');

  // forward text and a picture inside plain communities: attributed by the server
  await p.click('#attach'); const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('dialog[open] button:has-text("Photo or file")')]); await fc.setFiles({ name: 'boat.png', mimeType: 'image/png', buffer: PNG }); await p.waitForSelector('#staged span');
  await say(p, 'look at **this** boat'); await row(p, 'boat').waitFor();
  await act(p, 'boat', 'Forward'); await p.click('dialog[open] .qsi:has-text("general")'); await p.fill('dialog[open] textarea[name=body]', 'nice one'); await p.click('#dlgOk');
  await p.waitForSelector('#msgs .fwd:has-text("Forwarded from plat_owner")'); await row(p, 'nice one').waitFor(); assert.equal(await p.locator('#msgs li[data-id] img[alt="boat.png"]').count(), 2);
  console.log('forward with picture and comment OK');

  // preview pictures: opt in, then a picture served by our own server
  await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => /pref/i.test(x)) ?? 'cc_prefs'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), linkPreviews: true })); }); await p.reload(); await p.waitForSelector('#conn.on');
  const outside: string[] = []; p.on('request', (r) => { if (r.url().includes(':' + sp)) outside.push(r.url()); });
  await say(p, `http://127.0.0.1:${sp}/news`); await p.waitForFunction(() => { const i = document.querySelector('.lpcard img') as HTMLImageElement; return i?.naturalWidth > 0; }); assert.deepEqual(outside, [], 'the browser never contacts the linked site');
  console.log('preview picture OK');

  // GIFs become ordinary attachments
  await p.click('#emobtn'); await p.click('dialog[open] button:has-text("GIFs")'); await p.click('.gifs button[aria-label="Dancing cat"]'); await p.waitForSelector('#staged span'); await p.click('#send'); await p.waitForSelector('#msgs li[data-id] img[alt="gif.gif"]'); assert.deepEqual(outside, []);
  console.log('GIF picker OK');

  // bot built on the SDK: suggestion, then a form, then a private answer
  const cid = (await call(base, 'GET', '/communities', token)).data.communities[0].id, code = (await call(base, 'POST', `/communities/${cid}/invites`, token, {})).data.code;
  const b = (await call(base, 'POST', '/bots', token, { name: 'helpbot' })).data; await call(base, 'POST', `/invites/${code}/join`, b.token);
  const bot = new ConveruneBot(async (m: string, path: string, body: unknown) => { const r = await call(base, m, path, path.startsWith('/bots/') ? token : b.token, body); if (r.status > 299) throw new Error(JSON.stringify(r.data)); return r.data; });
  await bot.register(b.id, { name: 'ticket', description: 'Open a ticket', options: [{ name: 'topic', type: 'string', required: true, autocomplete: true }] });
  let values: any; const botErr: unknown[] = [];
  bot.on('autocomplete', 'ticket', ({ event, suggest }: any) => suggest(['billing', 'bugs'].filter((x) => x.startsWith(event.value))));
  bot.on('command', 'ticket', ({ event, form }: any) => form({ id: 'details', title: 'Ticket about ' + event.options.topic, fields: [{ id: 'what', label: 'What happened?', long: true }] }));
  bot.on('form', 'details', ({ event, reply }: any) => { values = event.values; return reply('Ticket 7 opened'); });
  const ws = listen(app.port, b.token, '/converune/ws'); ws.ws.on('message', (d) => { bot.dispatch(JSON.parse(d.toString())).catch((e: unknown) => botErr.push(e)); });
  await p.reload(); await p.waitForSelector('#conn.on'); await p.waitForTimeout(400);
  await say(p, '/ticket'); await p.waitForSelector('dialog[open] input[name=topic]'); await p.fill('dialog[open] input[name=topic]', 'bi'); await p.waitForFunction(() => [...document.querySelectorAll('dialog[open] datalist option')].map((o) => (o as HTMLOptionElement).value).join() === 'billing');
  await p.fill('dialog[open] input[name=topic]', 'billing'); await p.click('#dlgOk'); await p.waitForSelector('dialog[open] h2:has-text("Ticket about billing")'); assert.match(await p.locator('#dlgBody').innerText(), /from the bot helpbot/);
  await p.fill('dialog[open] textarea[name=f_what]', 'charged twice'); await p.route('**/forms/*', async (r) => { const x = await r.fetch(); await new Promise((d) => setTimeout(d, 700)); await r.fulfill({ response: x }); }); /* the bot answers before the page hears that its form arrived */ await p.click('#dlgOk'); await p.waitForSelector('#toast.show:has-text("Ticket 7 opened")'); await p.waitForTimeout(1200); assert.match((await p.textContent('#toast'))!, /Ticket 7 opened/); await p.unroute('**/forms/*'); assert.equal(values.what, 'charged twice'); assert.deepEqual(botErr, []); ws.ws.close();
  console.log('bot suggestion, form and reply OK');

  // moderation settings survive a round trip through the dialog
  const rules = async () => { await p.click('#manage'); await p.click('dialog[open] button:has-text("Edit rules for blocking")'); await p.waitForSelector('dialog[open] select[name=spam]'); };
  await rules(); await p.fill('dialog[open] input[name=words]', 'bad*, worse'); await p.selectOption('dialog[open] select[name=spam]', 'yes'); await p.selectOption('dialog[open] select[name=timeout]', '60'); await p.click('#dlgOk'); await p.waitForSelector('#toast.show:has-text("Saved")');
  await rules(); assert.deepEqual(await p.evaluate(() => ['words', 'spam', 'timeout', 'links'].map((n) => (document.querySelector(`dialog[open] [name=${n}]`) as HTMLInputElement).value)), ['bad*, worse', 'yes', '60', 'no']); await p.click('#dlgCancel');
  console.log('moderation settings OK');

  // app login: create in Settings, approve on the consent page, land on the app with a code
  await p.click('#settings'); await p.click('dialog[open] button:has-text("Create app login")'); await p.fill('dialog[open] input[name=name]', 'Lighthouse'); await p.fill('dialog[open] textarea[name=body]', `http://127.0.0.1:${sp}/cb`); await p.click('#dlgOk');
  await p.waitForSelector('dialog[open] h2:has-text("App credentials")'); const [id, secret] = await p.locator('dialog[open] code').allInnerTexts(); assert.match(secret, /^cvs_/);
  const verifier = randomBytes(32).toString('base64url'), q = new URLSearchParams({ client_id: id, redirect_uri: `http://127.0.0.1:${sp}/cb`, response_type: 'code', scope: 'identify communities', state: 'xyz', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  const c = await p.context().newPage(); c.on('pageerror', (e) => errors.push(e.message)); await c.goto(`${base}/authorize?${q}`); await c.waitForSelector('#consent:not([hidden])'); const text = await c.locator('#consent').innerText(); assert.match(text, /Lighthouse/); assert.match(text, /plat_owner/); assert.match(text, new RegExp('127.0.0.1:' + sp));
  await c.click('#allow'); await c.waitForURL(/\/cb\?/); const got = new URLSearchParams(landed.split('?')[1]); assert.equal(got.get('state'), 'xyz');
  const tok = await (await fetch(base + '/api/oauth/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: got.get('code')!, client_id: id, client_secret: secret, redirect_uri: `http://127.0.0.1:${sp}/cb`, code_verifier: verifier }) })).json() as any;
  assert.equal((await call(base, 'GET', '/oauth/me', tok.access_token)).data.username, 'plat_owner');
  q.set('redirect_uri', 'https://evil.example/'); await c.goto(`${base}/authorize?${q}`); await c.waitForSelector('#bad:not([hidden])'); assert.equal(await c.locator('#consent').isVisible(), false);
  const anon = await (await browser.newContext()).newPage(); await anon.goto(`${base}/authorize?${q}`); await anon.waitForSelector('#signin:not([hidden])');
  await p.click('#dlgCancel'); await p.click('#settings'); await p.click('dialog[open] button:has-text("Disconnect")'); await p.waitForSelector('#toast.show:has-text("Disconnected")'); assert.equal((await call(base, 'GET', '/oauth/me', tok.access_token)).status, 401); await p.keyboard.press('Escape');
  console.log('app login OK');

  // encrypted community: slow send responses never show the message twice, and forwards carry pictures without telling the server
  await make(p, 'Vault', 'encrypted');
  // Count copies on every painted frame. A second message arrives while the first is
  // still syncing after its send: neither may ever be drawn twice.
  await p.evaluate(() => { const w = window as any; w.worst = 0; const f = () => { w.worst = Math.max(w.worst, [...document.querySelectorAll('#msgs li')].filter((x) => x.textContent!.includes('sealed once')).length); requestAnimationFrame(f); }; f(); });
  let posted = false, held = false; const mls = /\/api\/communities\/[^/]+\/mls/;
  p.on('response', (r) => { if (r.request().method() === 'POST' && /\/messages$/.test(r.url())) posted = true; });
  await p.route(mls, async (r) => { if (posted && !held) { held = true; await new Promise((d) => setTimeout(d, 1500)); } await r.continue(); });
  await say(p, 'sealed once'); while (!held) await p.waitForTimeout(20);
  await say(p, 'second'); await row(p, 'second').waitFor(); await row(p, 'sealed once').waitFor(); await p.waitForTimeout(2000);
  assert.equal(await p.evaluate(() => (window as any).worst), 1); assert.equal(await p.locator('#msgs li', { hasText: 'sealed once' }).count(), 1); await p.unroute(mls);
  await pick(p, 'Harbour'); await act(p, 'look at this boat', 'Forward'); await p.fill('dialog[open] input[type=search]', 'vault'); await p.click('dialog[open] .qsi:has-text("general")'); await p.click('#dlgOk');
  await p.waitForSelector('#cname:has-text("Vault")'); await p.waitForSelector('#msgs li[data-id] .fwdmark'); await p.waitForFunction(() => { const i = document.querySelector('#msgs li[data-id] img[alt="boat.png"]') as HTMLImageElement; return i?.naturalWidth > 0; });
  const vault = (await call(base, 'GET', '/communities', token)).data.communities.find((x: any) => x.name === 'Vault'); assert.doesNotMatch(JSON.stringify((await call(base, 'GET', `/channels/${vault.channels[0].id}/messages`, token)).data), /boat|orwarded/);
  console.log('encrypted: no duplicate, forward with picture OK');
  assert.deepEqual(errors, []); console.log('PLATFORM E2E OK');
} finally { await browser.close(); await app.close(); site.close(); }
