// The pictures in "Look around" on the front page: the real app with made-up people. Usage: node scripts/shots-tour.ts [outdir]. Needs cwebp.
import { chromium, devices } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const out = process.argv[2] ?? 'public/assets/img', tmp = mkdtempSync(join(tmpdir(), 'cv-tour-')), app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
try {
  const [ivy, noor, theo, juno, milo] = await Promise.all(['ivy', 'noor', 'theo', 'juno', 'milo'].map((n) => reg(base, n))) as any[];
  const go = async (u: any, m: string, p: string, body?: unknown) => { const r = await call(base, m, p, u.token, body); if (r.status >= 300) throw new Error(`${m} ${p} ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const c = await go(ivy, 'POST', '/communities', { name: 'Allotment 12', encrypted: false }), at = '/communities/' + c.id, code = (await go(ivy, 'POST', at + '/invites', {})).code, general = c.channels[0].id;
  const swap = await go(ivy, 'POST', at + '/channels', { name: 'seed-swap' }), ask = await go(ivy, 'POST', at + '/channels', { name: 'ask-anything', kind: 'forum' }); await go(ivy, 'POST', at + '/channels', { name: 'greenhouse', kind: 'voice' });
  for (const u of [noor, theo, juno, milo]) await go(u, 'POST', `/invites/${code}/join`);
  await go(ivy, 'PUT', at + '/front', { intro: '# Grow with us\nWe share a field, a shed and **far too many** courgettes.\n\n- Seed swap every spring\n- Beginners are welcome', topics: ['gardening', 'food'], language: 'en', steps: [{ kind: 'channel', target: swap.id, text: 'See who has seeds' }, { kind: 'do', text: 'Tell us what you grow' }] });
  const say = (u: any, ch: string, content: string, x: any = {}) => go(u, 'POST', `/channels/${ch}/messages`, { content, nonce: crypto.randomUUID(), ...x });
  await say(theo, general, 'The frost got the beans. All of them.'); const tip = await say(noor, general, 'Cover the next lot with fleece until mid May, then harden them off for a week.'); await say(juno, general, 'I have spare bean plants if you want six'); const water = await say(milo, general, 'Water butt is full again, help yourselves'); await say(theo, general, '@ivy can you open the shed on Saturday?'); await say(noor, swap.id, 'Two packets of rainbow chard, free to a good bed');
  for (const [u, title, text, reply, tags] of [[theo, 'What is eating my kale?', 'Neat round holes, no slime. It started on the outer leaves.', 'Flea beetle. Fine mesh, right now.', ['pests']], [juno, 'Best tomato for a north wall', 'It gets sun until eleven and then nothing.', 'Try a cherry one and lower your hopes', ['tomatoes', 'advice']], [milo, 'Sharing a wheelbarrow', 'Three of us could split one. Who is in?', 'Me', ['tools']]] as any[]) { const p = await go(u, 'POST', `/channels/${ask.id}/posts`, { title, tags }); await say(u, p.id, text); const a = await say(noor, p.id, reply); if (u === theo) { await go(theo, 'PUT', `/threads/${p.id}/answer`, { messageId: a.id }); await go(ivy, 'PUT', `/threads/${p.id}/pin`); } }
  const open = async (u: any, phone: boolean) => { const cx = await b.newContext({ ...(phone ? { ...devices['iPhone 14'], viewport: { width: 390, height: 640 } } : { viewport: { width: 1000, height: 640 } }), deviceScaleFactor: 2, colorScheme: 'dark', permissions: ['microphone'] }), p = await cx.newPage(); p.setDefaultTimeout(15000); await p.addInitScript((t) => { localStorage.setItem('cc_token', t); localStorage.setItem('cc_welcomed', '1'); localStorage.setItem('cc_unlock_later', String(Date.now() + 9e8)); }, u.token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on', { state: 'attached' }); await p.waitForTimeout(800); if (await p.locator('dialog[open]').count()) await p.keyboard.press('Escape'); return p; };
  const pick = async (p: any, name: string) => { const x = p.locator(`#clist button:has-text("${name}")`).first(); if (!(await x.isVisible())) await p.locator('#phoneChannels').click(); await x.click(); await p.waitForTimeout(500); };
  const shot = async (p: any, name: string, phone: boolean) => { await p.waitForTimeout(700); const f = join(tmp, name + '.png'), to = `${out}/tour-${name}${phone ? '-phone' : ''}.webp`; await p.screenshot({ path: f }); execFileSync('cwebp', ['-quiet', '-q', '80', ...(phone ? [] : ['-resize', '1500', '0']), f, '-o', to]); };
  const noorPage = await open(noor, false); await pick(noorPage, 'greenhouse'); const theoPage = await open(theo, false); await pick(theoPage, 'greenhouse');
  for (const phone of [false, true]) {
    const p = await open(ivy, phone);
    const front = async () => { if (phone && !(await p.locator('#commname').isVisible())) await p.locator('#phoneChannels').click(); await p.locator('#commname').click(); await p.locator('dialog[open] button', { hasText: 'Front page' }).first().click(); await p.waitForSelector('.frontsteps li'); };
    await front(); await shot(p, 'welcome', phone); await p.keyboard.press('Escape');
    await pick(p, 'ask-anything'); await shot(p, 'forum', phone);
    if (!phone) for (const m of [tip, water]) await go(ivy, 'POST', '/me/saved', { messageIds: [m.id] });
    await p.locator(phone ? '#phoneInbox' : '#inbox').click(); await p.waitForSelector('.home b'); await shot(p, 'home', phone); await p.keyboard.press('Escape');
    await p.evaluate(() => (document.querySelector('#manage') as HTMLElement).click()); await p.locator('dialog[open] button', { hasText: 'People…' }).first().click(); await p.locator('dialog[open] select[aria-label=Show]').waitFor(); await p.locator('dialog[open] button', { hasText: 'Choose all' }).first().click(); await shot(p, 'staff', phone); await p.keyboard.press('Escape');
    await pick(p, 'greenhouse'); await p.waitForFunction(() => document.querySelectorAll('#voicepeople .chip').length >= 3); await pick(p, 'general'); await shot(p, 'hangout', phone); await p.context().close();
  }
  console.log('tour pictures written to', out);
} finally { await b.close(); await app.close(); rmSync(tmp, { recursive: true, force: true }); }
