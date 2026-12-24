// An owner cleans up after a raid: choose who joined and never wrote, look at what happens, do it, and undo it. Then a role for many, on a phone too.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch();
try {
  const a = await reg(base, 'mia_bulk'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Busy Hall', encrypted: false })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code, people: any[] = [];
  for (let i = 0; i < 6; i++) { const u = await reg(base, 'raider_' + i); await call(base, 'POST', `/invites/${code}/join`, u.token); people.push(u); } await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, people[0].token, { content: 'I am real', nonce: 'n' }); await call(base, 'POST', `/communities/${c.id}/roles`, a.token, { name: 'Regulars', color: '#5b86ff', perms: [] });
  const members = async () => (await call(base, 'GET', `/communities/${c.id}/members`, a.token)).data.members;
  for (const phone of [false, true]) {
    const p = await (await b.newContext(phone ? { ...devices['iPhone 14'] } : { viewport: { width: 1200, height: 860 } })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript({ path: 'node_modules/axe-core/axe.min.js' }); await p.addInitScript((t) => { localStorage.setItem('cc_token', t); localStorage.setItem('cc_welcomed', '1'); }, a.token); await p.goto(base + '/app'); await p.waitForSelector('#msgs li[data-id]');
    const shot = async (n: string) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/bulk-${n}${phone ? '-phone' : ''}.png` }); }, dlg = p.locator('dialog[open]'), press = (t: string) => dlg.locator('button', { hasText: t }).first().click();
    const axe = async () => { const bad = await p.evaluate(async () => (await (window as any).axe.run('dialog[open]', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map((v: any) => v.id + ' ' + v.nodes[0].target)); assert.deepEqual(bad, []); };
    const manage = async (what: string) => { await p.evaluate(() => (document.querySelector('#manage') as HTMLElement).click()); await press(what); };
    await manage('People…'); await dlg.locator('select[aria-label=Show]').selectOption('quiet'); assert.equal(await dlg.locator('.bulklist input').count(), 6, 'the owner and five who never wrote'); await press('Choose all');
    await dlg.locator('select[aria-label=Change]').selectOption(phone ? 'role.add' : 'timeout'); await shot('choose'); await axe(); await press('See what happens'); await dlg.locator(phone ? 'text=Give the role Regulars?' : 'text=Time out for').first().waitFor(); await shot('preview'); await axe();
    if (!phone) assert.ok(await dlg.locator('text=cannot act on equal or higher role').count()); await dlg.locator('#dlgOk').click(); await dlg.locator('.hrow').first().waitFor(); const now = await members(); assert.equal(now.filter((m: any) => (phone ? m.roleIds.length : m.timeoutUntil > Date.now())).length, phone ? 6 : 5);
    await shot('recent'); await axe(); await press('Undo'); await dlg.locator('text=undone').first().waitFor(); assert.equal((await members()).filter((m: any) => m.roleIds.length || m.timeoutUntil > Date.now()).length, 0); await p.close();
  }
  console.log('bulk: choose, preview, change, undo, on a computer and a phone OK');
} finally { await b.close(); await app.close(); }
