// Drawing, polls from the plus button, reminders and themes, on a phone.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-extras-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`, browser = await chromium.launch(), SHOTS = process.env.SHOTS;
try {
  const a = await reg(base, 'maya'); await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false });
  const p = await (await browser.newContext({ ...devices['iPhone 14'] })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; });
  const shot = async (n: string) => { if (SHOTS) { await p.waitForTimeout(350); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
  await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); await p.waitForSelector('#text:not([disabled])');
  await p.tap('#attach'); await p.tap('dialog button:has-text("Draw something")'); await p.waitForSelector('canvas.pad'); await p.waitForTimeout(400); const box = (await p.locator('canvas.pad').boundingBox())!;
  const line = async (pts: number[][]) => { await p.mouse.move(box.x + pts[0][0] * box.width, box.y + pts[0][1] * box.height); await p.mouse.down(); for (const [x, y] of pts) await p.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 6 }); await p.mouse.up(); };
  await line([[.3, .8], [.3, .3], [.5, .5], [.7, .3], [.7, .8]]); await p.tap('.inks button[aria-label=Red]'); await p.tap('.sizes button[aria-label="Brush 40"]'); await line([[.5, .15], [.52, .15]]); await shot('x1');
  await line([[.1, .1], [.9, .9]]); await p.tap('dialog button:has-text("Undo")');
  const ink = await p.evaluate(() => { const c = document.querySelector('canvas.pad') as HTMLCanvasElement, x = c.getContext('2d')!; return [[.3, .5], [.7, .6], [.51, .15], [.1, .1]].map(([a, b]) => { const [r, g, bl] = x.getImageData(a * 900, b * 700, 1, 1).data; return r > 240 && g > 240 && bl > 240 ? 'paper' : r > 150 ? 'red' : 'black'; }); });
  assert.deepEqual(ink, ['black', 'black', 'red', 'paper'], 'lines land under the finger, and undo removes the last one');
  await p.tap('#dlgOk'); await p.waitForSelector('#staged:has-text("drawing")'); await p.tap('#send');
  await p.waitForFunction(() => (document.querySelector('#msgs .atts img') as HTMLImageElement | null)?.naturalWidth === 900);
  await p.tap('#attach'); await p.tap('dialog button:has-text("Start a poll")'); await p.fill('dialog [name=question]', 'Film night?'); await p.fill('dialog [name=o1]', 'Friday'); await p.fill('dialog [name=o2]', 'Saturday | late'); await p.tap('#dlgOk');
  await p.waitForSelector('#msgs .poll:has-text("Saturday / late")'); await shot('x2');
  await p.locator('#msgs li:has(.poll) .more').tap({ force: true }); await p.tap('dialog button:has-text("Remind me")'); await p.tap('dialog button:has-text("In 20 minutes")'); await p.waitForSelector('#toast:has-text("I will remind you")');
  const db = new DatabaseSync(dbPath); db.exec('UPDATE reminders SET at = 1'); db.close(); await p.waitForSelector('#remindbar:not([hidden]):has-text("#general in Den")', { timeout: 15000 });
  await p.tap('#remindopen'); await p.waitForSelector('#remindbar', { state: 'hidden' });
  await p.tap('#phoneMe'); await p.tap('.pacts button:text-is("Settings")'); for (const [name, id] of [['Tide', 'tide'], ['Ember', 'ember'], ['Blossom', 'blossom'], ['Dusk', 'dusk']]) {
    await p.tap(`.themes button:has-text("${name}")`); assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), id);
    // Text people have to read keeps its contrast in every theme.
    const low = await p.evaluate(() => { const h = getComputedStyle(document.documentElement), v = (n: string) => { const d = document.createElement('i'); d.style.color = h.getPropertyValue(n); document.body.append(d); const c = getComputedStyle(d).color.match(/[\d.]+/g)!.map(Number); d.remove(); return c; }, lum = (c: number[]) => { const [r, g, b] = c.map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; }, ratio = (x: string, y: string) => { const [m, n] = [lum(v(x)), lum(v(y))].sort((p, q) => q - p); return (m + .05) / (n + .05); }; return ([['--ink', '--bg'], ['--mute', '--bg'], ['--mute', '--panel'], ['--mute', '--field'], ['--onink', '--ember'], ['--ember', '--bg']] as const).filter(([x, y]) => ratio(x, y) < 4.5).map((x) => x.join(' on ')); });
    assert.deepEqual(low, [], id);
    if (SHOTS) { if (id === 'tide') await shot('x3'); await p.tap('#dlgCancel'); await shot('t-' + id); await p.tap('#phoneMe'); await p.tap('.pacts button:text-is("Settings")'); }
  }
  // join dates, on the profile card and in People
  await p.reload(); await p.waitForSelector('#conn.on'); const today = await p.evaluate(() => new Date().toLocaleDateString(undefined, { dateStyle: 'medium' }));
  await p.locator('#msgs li b[role=button], #msgs li [role=button]').filter({ hasText: 'maya' }).first().tap(); await p.waitForSelector('.psince');
  assert.deepEqual(await p.locator('.psince > div').evaluateAll((x) => x.map((d) => [...d.querySelectorAll('dt,dd')].map((c) => c.textContent))), [['Converune', today], ['Den', today]]); await shot('j-phone'); await p.tap('.ptools button[aria-label=Close]');
  const w = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); w.setDefaultTimeout(12000); await w.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token); await w.goto(base + '/app'); await w.waitForSelector('#conn.on');
  await w.click('#people'); await w.waitForSelector(`dialog .fine:has-text("Joined ${today} · account made ${today}")`); if (SHOTS) await w.screenshot({ path: `${SHOTS}/j-people.png` });
  console.log('drawing, poll, reminder, themes and join dates OK');
} finally { await browser.close(); await app.close(); }
