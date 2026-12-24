// A PDF and a text file from one phone to another, in open and encrypted runes: shown as a card, saved under the right name, unchanged; other files are refused in plain words.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const { sanitizePayload } = await import('../client/e2ee.js' as string);
const id = 'a'.repeat(36), file = (name: string, type: string) => (sanitizePayload({ t: 'm', text: 'x', files: [{ id, key: 'k', type, name, size: 3 }] }) as any).files;
assert.equal(file('invoice.exe', 'application/pdf')[0].name, 'invoice.exe.pdf'); assert.equal(file('fdp\u202e.exe', 'text/plain')[0].name, 'fdp_.exe.txt'); assert.equal(file('../../a.pdf', 'application/pdf')[0].name, '.._.._a.pdf'); assert.equal(file('a.html', 'text/html').length, 0); assert.equal(file('a', 'constructor').length, 0);
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch(), pdf = Buffer.from('%PDF-1.4\n' + 'homework '.repeat(20000));
try { for (const enc of [false, true]) {
  const a = await reg(base, 'mia_' + enc), z = await reg(base, 'leo_' + enc), c = (await call(base, 'POST', '/communities', a.token, { name: 'Gang', encrypted: enc })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
  const page = async (t: string) => { const p = await (await b.newContext({ ...devices['iPhone 14'], colorScheme: 'dark' })).newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => { localStorage.setItem('cc_token', t); localStorage.setItem('cc_install_shown', '1'); }, t); await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); return p; };
  const A = await page(a.token); await A.waitForTimeout(1000); await call(base, 'POST', `/invites/${code}/join`, z.token); const B = await page(z.token); await A.waitForTimeout(1500);
  await A.setInputFiles('#file', [{ name: 'maths homework.pdf', mimeType: 'application/pdf', buffer: pdf }, { name: 'notes.md', mimeType: '', buffer: Buffer.from('# héllo') }]); await A.waitForFunction(() => document.querySelectorAll('#staged > *:not(.adding)').length === 2); await A.fill('#text', 'here you go'); await A.tap('#send');
  await B.waitForFunction(() => document.querySelectorAll('#msgs .fileCard').length === 2); assert.match(await B.locator('.fileCard').first().innerText(), /PDF\s+maths homework\.pdf\s+176 KB/); assert.ok(await B.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (process.env.SHOTS) await B.screenshot({ path: `${process.env.SHOTS}/card-${enc}.png` });
  for (const [n, want, name] of [[0, pdf, 'maths homework.pdf'], [1, Buffer.from('# héllo'), 'notes.md']] as const) { const [d] = await Promise.all([B.waitForEvent('download'), B.locator('.fileCard').nth(n).tap()]); assert.equal(d.suggestedFilename(), name); assert.deepEqual(readFileSync(await d.path()), want); }
  await A.setInputFiles('#file', [{ name: 'game.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') }]); await A.waitForSelector('#toast.show:has-text("You can send photos, videos, audio, PDFs, text and Office documents")'); assert.equal(await A.locator('#staged > *').count(), 0);
  await A.context().close(); await B.context().close(); }
  console.log('documents: sent, shown as a card, saved unchanged, others refused OK');
} finally { await b.close(); await app.close(); }
