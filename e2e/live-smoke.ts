// Smoke test against a deployed instance (default: the hosted alpha). Creates two throwaway accounts and deletes them afterwards.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const origin = process.env.ORIGIN ?? 'https://converune.wilbot.link';
const base = origin + (process.env.BASE ?? '');
const PW = 'smoke-' + crypto.randomUUID();
const tag = Math.random().toString(36).slice(2, 8);
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const out: string[] = [];
async function userPage(name: string) {
  const p = await (await browser.newContext()).newPage();
  await p.goto(base + '/app');
  await p.fill('input[name=username]', name); await p.fill('input[name=password]', PW);
  await p.click('button[value=register]');
  await p.waitForSelector('dialog[open] #rc'); await p.click('dialog[open] button:has-text("I have saved it")');
  if ((await (await fetch(base + '/api/config')).json()).signin.email) { await p.waitForSelector('dialog[open] input[name=email]'); await p.click('#dlgCancel'); } // the optional email step
  await p.waitForSelector('#conn.on', { timeout: 15000 }); // WebSocket authenticated through the public edge
  return p;
}
/** Asked once, at the first thing that others would see. */
async function age(p: import('playwright').Page) { await p.waitForSelector('dialog[open] select[name=year]'); await p.selectOption('select[name=month]', '01'); await p.selectOption('select[name=year]', '1990'); await p.click('#dlgOk'); }
async function del(p: import('playwright').Page) {
  const tok = await p.evaluate(() => localStorage.getItem('cc_token'));
  const r = await fetch(base + '/api/me', { method: 'DELETE', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
  return r.status;
}
let failed = false; let A, B, openRune: undefined | (() => Promise<void>);
try {
  const land = await (await fetch(base + '/')).text(); assert.match(land, /Converune/); out.push('landing OK');
  for (const l of ['terms', 'privacy', 'guidelines']) assert.equal((await fetch(`${base}/legal/${l}`)).status, 200); out.push('legal pages OK');
  A = await userPage('sa_' + tag); B = await userPage('sb_' + tag); out.push('signup + live websocket via Cloudflare OK');
  await A.click('button[title="Create rune"]'); await A.fill('dialog[open] input[name=name]', 'Smoke ' + tag); await A.click('dialog[open] button:has-text("Create")'); await age(A);
  await A.waitForSelector('#cname:has-text("Smoke")');
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Create invite")'); await A.waitForSelector('dialog[open] code.blk');
  const code = (await A.textContent('dialog[open] code.blk'))!.trim().replace(/^.*\//, ''); await A.keyboard.press('Escape');
  await B.click('button[title="Join with invite code"]'); await B.fill('dialog[open] input[name=code]', code); await B.click('dialog[open] button:has-text("Join")');
  await B.waitForSelector('#cname:has-text("Smoke")');
  await B.waitForSelector('#text:not([disabled])', { timeout: 25000 }); // the encrypted group adds B once A's browser is online
  await A.fill('#text', 'live smoke ' + tag); await A.press('#text', 'Enter');
  await B.locator('#msgs li', { hasText: 'live smoke ' + tag }).waitFor({ timeout: 15000 }); out.push('encrypted rune: join + realtime message delivery A→B OK');
  await B.fill('#text', 'live reply ' + tag); await B.press('#text', 'Enter'); await age(B); await A.locator('#msgs li', { hasText: 'live reply ' + tag }).waitFor({ timeout: 15000 }); out.push('age asked at the first message, which then goes out OK');
  const rawC = await B.evaluate(async () => {
    const h = { authorization: 'Bearer ' + localStorage.getItem('cc_token') };
    const cs = (await (await fetch('api/communities', { headers: h })).json()).communities;
    return await (await fetch('api/channels/' + cs.find((c: any) => c.name.startsWith('Smoke ')).channels[0].id + '/messages', { headers: h })).text();
  });
  assert.ok(rawC.includes('ciphertext') && !rawC.includes('live smoke ' + tag), 'rune messages are ciphertext on the server');
  out.push('server returned ciphertext only for the rune channel');
  // community cleanup
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Delete rune")');
  await A.fill('dialog[open] input[name=confirm]', 'Smoke ' + tag); await A.click('dialog[open] button:has-text("Delete forever")');
  await A.waitForTimeout(800);
  // encrypted DM through the public edge: A -> B, then check the server only holds ciphertext
  await A.click('button[title="Direct messages"]'); await A.click('#newChannel');
  await A.fill('dialog[open] input[name=names]', 'sb_' + tag); await A.click('dialog[open] button:has-text("Start")');
  await A.waitForSelector('#chtitle:has-text("@ sb_")'); await A.waitForSelector('#text:not([disabled])', { timeout: 15000 });
  await A.fill('#text', 'live dm ' + tag); await A.press('#text', 'Enter');
  await B.click('button[title="Direct messages"]'); await B.click('button:has-text("Message requests (1)")'); await B.click('dialog[open] button:has-text("Accept")'); // a stranger has to ask first
  await B.locator('#msgs li', { hasText: 'live dm ' + tag }).waitFor({ timeout: 15000 });
  const rawDm = await B.evaluate(async () => {
    const h = { authorization: 'Bearer ' + localStorage.getItem('cc_token') };
    const dms = (await (await fetch('api/dms', { headers: h })).json()).dms;
    return await (await fetch('api/channels/' + dms[0].channelId + '/messages', { headers: h })).text();
  });
  assert.ok(rawDm.includes('ciphertext') && !rawDm.includes('live dm ' + tag), 'server returned only ciphertext');
  out.push('encrypted DM A→B through Cloudflare OK (server returned ciphertext only)');
  // an open rune, through the API with both accounts: files, repeated sends, hidden channels, guides, events, Home, reports
  const token = (p: import('playwright').Page) => p.evaluate(() => localStorage.getItem('cc_token')!), ta = await token(A), tb = await token(B);
  const go = async (t: string, method: string, path: string, body?: unknown) => { const r = await fetch(base + '/api' + path, { method, headers: { authorization: 'Bearer ' + t, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) as any }; };
  const ok = async (t: string, method: string, path: string, body?: unknown) => { const r = await go(t, method, path, body); assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const c = await ok(ta, 'POST', '/communities', { name: 'Smoke open ' + tag, encrypted: false }); openRune = async () => { await ok(ta, 'DELETE', '/communities/' + c.id, { confirm: 'Smoke open ' + tag }); };
  const ch = c.channels[0].id, idB = (await ok(tb, 'GET', '/me')).user.id; await ok(tb, 'POST', `/invites/${(await ok(ta, 'POST', `/communities/${c.id}/invites`, {})).code}/join`);
  const nonce = crypto.randomUUID(), m1 = await ok(ta, 'POST', `/channels/${ch}/messages`, { content: 'smoke tomatoes', nonce }), m2 = await ok(ta, 'POST', `/channels/${ch}/messages`, { content: 'smoke tomatoes', nonce }); assert.equal(m1.id, m2.id); await ok(tb, 'POST', `/channels/${ch}/messages`, { content: 'two litres', replyTo: m1.id }); out.push('a repeated send is one message OK');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), up = await fetch(`${base}/api/channels/${ch}/attachments?name=dot.png`, { method: 'POST', headers: { authorization: 'Bearer ' + ta }, body: png }), file = (await up.json() as any).id; await ok(ta, 'POST', `/channels/${ch}/messages`, { content: 'a file', attachmentIds: [file] }); assert.equal((await fetch(`${base}/api/files/${file}`, { headers: { authorization: 'Bearer ' + tb } })).status, 200); assert.ok((await fetch(`${base}/api/files/${file}`)).status >= 400); out.push('file upload and download OK, and closed to strangers');
  const staff = (await ok(ta, 'POST', `/communities/${c.id}/channels`, { name: 'staff' })).id, hide = { overrides: [{ roleId: 'everyone', view: -1, send: 0 }] }; assert.ok(JSON.stringify(await ok(ta, 'POST', `/channels/${staff}/access/preview`, hide)).includes('sb_' + tag)); await ok(ta, 'PUT', `/channels/${staff}/overrides`, hide); assert.equal((await go(tb, 'GET', `/channels/${staff}/messages`)).status, 404); assert.equal((await ok(ta, 'GET', `/communities/${c.id}/access?member=${idB}`)).channels.find((x: any) => x.id === staff).view.ok, false); assert.equal((await go(tb, 'GET', `/communities/${c.id}/access`)).status, 403); out.push('hidden channel, preview and inspector OK');
  const g = await ok(ta, 'POST', `/channels/${ch}/guides`, { title: 'Smoke watering', body: 'two litres', tags: ['water'], quotes: [{ messageId: m1.id }] }); await ok(ta, 'PATCH', `/guides/${g.id}`, { published: true }); assert.equal((await ok(tb, 'GET', `/communities/${c.id}/guides?q=litres`)).guides.length, 1); out.push('guide: written, published, found OK');
  await ok(ta, 'POST', `/communities/${c.id}/events`, { title: 'Smoke swap', startsAt: Date.now() + 9e7 }); const ev = (await ok(tb, 'GET', `/communities/${c.id}/events`)).events[0]; await ok(tb, 'PUT', `/events/${ev.id}/rsvp`, { state: 'maybe' }); await ok(ta, 'POST', `/events/${ev.id}/cancel`, { note: 'rain' }); assert.match(await (await fetch(`${base}/api/events/${ev.id}.ics`, { headers: { authorization: 'Bearer ' + tb } })).text(), /STATUS:CANCELLED/); out.push('event: answered, called off, calendar file OK');
  await A.reload(); await A.waitForSelector('#conn.on', { timeout: 15000 }); await A.click('#inbox'); await A.waitForSelector(`dialog[open] .hrow:has-text("sb_${tag} replied to you")`, { timeout: 15000 }); await A.keyboard.press('Escape'); out.push('signed in after a reload, and Home shows the reply OK');
  await openRune(); openRune = undefined;
} catch (e) { for (const x of [A, B]) if (x) console.log('open window:', await x.evaluate(() => (document.querySelector('#dlg') as HTMLDialogElement).open && document.querySelector('#dlgTitle')!.textContent).catch(() => '?')); failed = true; console.error('LIVE SMOKE FAILED:', e); }
if (openRune) await openRune().catch((e) => out.push('cleanup of the open rune failed: ' + e.message));
for (const p of [A, B]) if (p) out.push('cleanup account delete → HTTP ' + (await del(p)));
await browser.close();
console.log(out.join('\n')); console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS'); process.exit(failed ? 1 : 0);
