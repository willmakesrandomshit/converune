// Produces the marketing screenshots: the real app, real server, a sample conversation seeded through the public API.
import { chromium } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const out = process.argv[2] ?? 'public/assets/img';
const app = await createApp({ rateLimit: false, basePath: '/converune', iceServers: [] });
const base = `http://localhost:${app.port}`;
const maya = await reg(base + '/converune', 'maya'), jonas = await reg(base + '/converune', 'jonas'), priya = await reg(base + '/converune', 'priya');
const api = (m: string, p: string, t: string, b?: unknown) => call(base + '/converune', m, p, t, b);
// Everything below is real: Maya and Jonas run the same MLS client the browser uses; Priya is a real browser whose
// own keys decrypt the conversation. The server only ever stores ciphertext.
// @ts-ignore plain JS module shared with the browser
import { E2EE, memoryStore } from '../client/e2ee.js';
const clientFor = async (u: { token: string; id: string }) => { const e = new E2EE({ api: async (m: string, pth: string, b?: unknown) => { const r = await api(m, pth, u.token, b); if (r.status >= 400) throw new Error(r.data.error); return r.data; }, store: memoryStore(), userId: u.id }); await e.init(); return e; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 760 }, colorScheme: 'dark', deviceScaleFactor: 2 });
const p = await ctx.newPage();
await p.addInitScript((t) => localStorage.setItem('cc_token', t), priya.token);
await p.goto(`${base}/converune/app`); await p.waitForSelector('#conn.on'); // Priya's browser publishes her key packages
const M = await clientFor(maya), J = await clientFor(jonas);
const c = (await api('POST', '/communities', maya.token, { name: 'Lantern Club' })).data;
await M.createCommunityGroup(c.id);
const code = (await api('POST', `/communities/${c.id}/invites`, maya.token, {})).data.code;
for (const u of [jonas, priya]) { await api('POST', `/invites/${code}/join`, u.token); await M.maintainCommunity(c.id); }
await J.syncWelcomes(); await J.syncCommunity(c.id);
await api('POST', `/communities/${c.id}/channels`, maya.token, { name: 'projects' });
await api('POST', `/communities/${c.id}/channels`, maya.token, { name: 'lounge', kind: 'voice' });
const gen = c.channels[0].id;
const say = async (cl: any, name: string, text: string, reply?: any) => cl.sendCommunity(c.id, gen, { t: 'm', text, ...(reply ? { reply: { id: reply.id, author: reply.who, snippet: reply.text.slice(0, 80) } } : {}) });
await say(M, 'maya', 'Morning all. Print night is Thursday, I booked the back room again.');
await say(M, 'maya', 'Bring whatever you are working on, even half finished.');
const qText = 'Can I bring the risograph test sheets? Still fighting with the registration.';
const q = await say(J, 'jonas', qText);
const r0 = await say(M, 'maya', 'Perfect. Doors at 7, we start around 7:30.');
await J.sendCommunity(c.id, gen, { t: 'react', target: r0.id, emoji: '🎉', on: true });
await M.sendCommunity(c.id, gen, { t: 'react', target: r0.id, emoji: '👀', on: true });
await say(J, 'jonas', 'Count me in. Also, **new posters** are up in #projects if anyone wants to take a look.', { id: r0.id, who: 'maya', text: 'Perfect. Doors at 7, we start around 7:30.' });
await p.reload(); await p.waitForSelector('#conn.on');
await p.waitForFunction(() => document.querySelectorAll('#msgs li').length >= 5 && !document.body.innerText.includes('Unreadable'), null, { timeout: 30000 });
async function shot(name: string, scheme: 'dark' | 'light', w: number, h: number, extra?: (pg: import('playwright').Page) => Promise<void>) {
  await p.emulateMedia({ colorScheme: scheme }); await p.setViewportSize({ width: w, height: h });
  await p.waitForTimeout(600); await extra?.(p); await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/${name}.png` });
}
await shot('desktop', 'dark', 1200, 760);
await shot('desktop-light', 'light', 1200, 760);
await shot('settings', 'dark', 1200, 760, async (pg) => { await pg.click('#settings'); await pg.waitForSelector('dialog[open] h2'); });
await p.keyboard.press('Escape');
await shot('menu', 'dark', 1200, 760, async (pg) => { const li = pg.locator('#msgs li', { hasText: 'Doors at 7' }).first(); const b = await li.boundingBox(); await pg.mouse.click(b!.x + 300, b!.y + 20, { button: 'right' }); await pg.waitForSelector('dialog[open].asMenu'); });
await p.keyboard.press('Escape');
await shot('mobile', 'dark', 390, 760, async (pg) => { await pg.reload(); await pg.waitForSelector('#conn.on'); await pg.waitForSelector('#msgs li'); });
if (process.env.EXTRA) {
  await shot('mobile-menu', 'dark', 390, 760, async (pg) => { await pg.locator('#msgs li', { hasText: 'Doors at 7' }).first().locator('.more').click({ force: true }); await pg.waitForSelector('dialog[open].asMenu'); });
  await p.keyboard.press('Escape');
  await shot('mobile-settings', 'dark', 390, 760, async (pg) => { await pg.evaluate(() => (document.querySelector('#settings') as HTMLElement).click()); await pg.waitForSelector('dialog[open] .setnav'); });
}
{ const o = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'dark' }); await o.goto(`${base}/converune/`); await o.fill('#enterName', 'Otis'); await o.waitForTimeout(1500); await o.screenshot({ path: 'public/assets/brand/og.png' }); }
await browser.close(); await app.close(); console.log('screenshots written to', out);
