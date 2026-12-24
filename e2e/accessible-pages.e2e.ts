// Home, guides, events, View as, who can open a channel, reports and the admin page: checked with axe in every theme, and on a phone for anything wider than the screen.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg, PW } from '../test/helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'cv-axe-')), db = join(dir, 'converune.db'), app = await createApp({ dbPath: db, dataDir: dir, rateLimit: false }), base = `http://localhost:${app.port}`, browser = await chromium.launch(), page = await browser.newPage({ reducedMotion: 'reduce' }), problems = new Set<string>();
page.setDefaultTimeout(8000); await page.addInitScript({ path: 'node_modules/axe-core/axe.min.js' });
const THEMES = ['dark', 'light', 'midnight', 'graphite', 'dusk', 'ember', 'tide', 'blossom', 'contrast'];
async function axe(scene: string, scope: string) {
  const found: string[] = await page.evaluate(async (scope) => { const r = await (window as any).axe.run(document.querySelector(scope), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }); return r.violations.flatMap((v: any) => v.nodes.map((n: any) => `${v.id} ${n.target.join(' ')} ${n.failureSummary.replace(/\s+/g, ' ').slice(0, 220)}`)); }, scope);
  for (const f of found) problems.add(`${scene}: ${f}`);
}
async function look(scene: string) {
  for (const theme of THEMES) { await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme); await axe(`${scene}, ${theme}`, 'dialog[open]'); }
  await page.setViewportSize({ width: 360, height: 740 }); const wide = await page.evaluate(() => { const d = document.querySelector('dialog[open]')!; return d.scrollWidth - d.clientWidth; }); if (wide > 1) problems.add(`${scene}, phone: ${wide}px too wide`); await axe(`${scene}, phone`, 'dialog[open]'); await page.setViewportSize({ width: 1280, height: 850 });
}
const shut = async () => { for (let i = 0; i < 4 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); } assert.equal(await page.locator('dialog[open]').count(), 0); }; // a form goes back to the page it came from first
try {
  const a = await reg(base, 'river'), b = await reg(base, 'stone'), ok = async (m: string, p: string, who: any, body?: unknown) => { const r = await call(base, m, p, who.token, body); assert.ok(r.status < 300, `${m} ${p} ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const c = await ok('POST', '/communities', a, { name: 'Garden', encrypted: false }), ch = c.channels[0].id; await ok('POST', `/invites/${(await ok('POST', `/communities/${c.id}/invites`, a, {})).code}/join`, b);
  const first = await ok('POST', `/channels/${ch}/messages`, a, { content: 'Welcome aboard' }), rude = await ok('POST', `/channels/${ch}/messages`, b, { content: 'weeds, all of you', replyTo: first.id }); await ok('POST', `/messages/${rude.id}/report`, a, { reason: 'insults' }); await ok('POST', '/me/saved', a, { messageIds: [rude.id] });
  const g = await ok('POST', `/channels/${ch}/guides`, a, { title: 'Watering', body: '# Often\n\nTwo litres, see [the shop](https://example.org).', tags: ['water'], quotes: [{ messageId: rude.id }] }); await ok('PATCH', `/guides/${g.id}`, a, { published: true });
  await ok('POST', `/communities/${c.id}/events`, a, { title: 'Seed swap', startsAt: Date.now() + 86400_000 }); const off = (await ok('GET', `/communities/${c.id}/events`, a)).events[0]; await ok('POST', `/events/${off.id}/cancel`, a, { note: 'rain' }); await ok('POST', `/communities/${c.id}/events`, a, { title: 'Harvest', startsAt: Date.now() + 9e8 });
  await page.goto(base + '/app'); await page.fill('[name=username]', a.name); await page.fill('[name=password]', PW); await page.press('[name=password]', 'Enter'); await page.waitForSelector('#msgs li[data-id]');
  await page.click('#inbox'); await page.waitForSelector('.hrow'); await look('home'); await shut();
  await page.click('#guidesbtn'); await page.waitForSelector('.gcard'); await look('guides'); await page.click('.gcard'); await page.waitForSelector('.gquote'); await look('one guide'); await shut();
  await page.click('#eventsbtn'); await page.waitForSelector('.event'); await look('events'); await page.click('dialog[open] button:has-text("New event")'); await page.waitForSelector('dialog[open] input[name=when]'); await look('new event'); await shut();
  await page.click('#manage'); await page.waitForSelector('.case'); await look('rune settings with reports'); await page.click('dialog[open] button:has-text("View as")'); await page.waitForSelector('.access li'); await look('view as'); await shut();
  { const d = new DatabaseSync(db); d.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(a.id); d.close(); }
  await page.goto(base + '/admin'); await page.waitForSelector('li.can'); for (const scheme of ['light', 'dark'] as const) { await page.emulateMedia({ colorScheme: scheme }); await axe('admin, ' + scheme, 'body'); }
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'admin.png') });
  console.log([...problems].join('\n')); assert.equal(problems.size, 0); console.log(`accessible: 7 dialogs in ${THEMES.length} themes and on a phone, and the admin page`);
} finally { await browser.close(); await app.close(); rmSync(dir, { recursive: true, force: true }); }
