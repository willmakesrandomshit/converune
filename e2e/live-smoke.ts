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
  await p.waitForSelector('dialog[open] select[name=year]'); await p.selectOption('select[name=month]', '01'); await p.selectOption('select[name=year]', '1990'); await p.click('#dlgOk');
  await p.waitForSelector('#conn.on', { timeout: 15000 }); // WebSocket authenticated through the public edge
  if (await p.waitForSelector('dialog[open] h2:has-text("Welcome to")', { timeout: 4000 }).then(() => true, () => false)) await p.click('#dlgOk'); // the official rune's rules
  if (await p.waitForSelector('dialog[open] h2:has-text("OG #")', { timeout: 8000 }).then(() => true, () => false)) await p.click('#dlgCancel'); // the greeting for the first 1,000
  return p;
}
async function del(p: import('playwright').Page) {
  const tok = await p.evaluate(() => localStorage.getItem('cc_token'));
  const r = await fetch(base + '/api/me', { method: 'DELETE', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
  return r.status;
}
let failed = false; let A, B;
try {
  const land = await (await fetch(base + '/')).text(); assert.match(land, /Converune/); out.push('landing OK');
  for (const l of ['terms', 'privacy', 'guidelines']) assert.equal((await fetch(`${base}/legal/${l}`)).status, 200); out.push('legal pages OK');
  A = await userPage('sa_' + tag); B = await userPage('sb_' + tag); out.push('signup + live websocket via Cloudflare OK');
  await A.click('button[title="Create rune"]'); await A.fill('dialog[open] input[name=name]', 'Smoke ' + tag); await A.click('dialog[open] button:has-text("Create")');
  await A.waitForSelector('#cname:has-text("Smoke")');
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Create invite code")'); await A.waitForSelector('dialog[open] code.blk');
  const code = (await A.textContent('dialog[open] code.blk'))!.trim().replace(/^.*\//, ''); await A.keyboard.press('Escape');
  await B.click('button[title="Join with invite code"]'); await B.fill('dialog[open] input[name=code]', code); await B.click('dialog[open] button:has-text("Join")');
  await B.waitForSelector('#cname:has-text("Smoke")');
  await B.waitForSelector('#text:not([disabled])', { timeout: 25000 }); // the encrypted group adds B once A's browser is online
  await A.fill('#text', 'live smoke ' + tag); await A.press('#text', 'Enter');
  await B.locator('#msgs li', { hasText: 'live smoke ' + tag }).waitFor({ timeout: 15000 }); out.push('encrypted rune: join + realtime message delivery A→B OK');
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
} catch (e) { for (const x of [A, B]) if (x) console.log('open window:', await x.evaluate(() => (document.querySelector('#dlg') as HTMLDialogElement).open && document.querySelector('#dlgTitle')!.textContent).catch(() => '?')); failed = true; console.error('LIVE SMOKE FAILED:', e); }
for (const p of [A, B]) if (p) out.push('cleanup account delete → HTTP ' + (await del(p)));
await browser.close();
console.log(out.join('\n')); console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS'); process.exit(failed ? 1 : 0);
