// The things people touch all day: the emoji panel, the plus menu, profiles, and small comforts. On a computer and on a phone.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-comforts-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`, b = await chromium.launch(), SHOTS = process.env.SHOTS;
const open = async (token: string, o: any) => { const c = await b.newContext({ colorScheme: 'dark', ...o }), p = await c.newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); await c.grantPermissions(['clipboard-read', 'clipboard-write']); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); return p; };
const shot = async (p: any, n: string) => { if (SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: `${SHOTS}/s-${n}.png` }); } };
const inside = (p: any, sel: string) => p.evaluate((s: string) => { const r = document.querySelector(s)!.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }, sel);
try {
  const boss = await reg(base, 'boss'), a = await reg(base, 'maya'), o = await reg(base, 'otis'), d = new DatabaseSync(dbPath); d.exec("UPDATE users SET is_admin = 1 WHERE username = 'boss'"); d.close(); await call(base, 'PUT', '/admin/phase', boss.token, { phase: 'early-alpha' });
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Film Club', encrypted: false })).data, ch = c.channels[0].id; await call(base, 'POST', `/invites/${(await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code}/join`, o.token);
  await call(base, 'PUT', '/me/profile', o.token, { bio: 'Trains.', displayName: 'Otis B', pronouns: 'they/them' }); await call(base, 'POST', `/channels/${ch}/messages`, o.token, { content: 'hello @maya, friday?' });
  const A = await open(a.token, { viewport: { width: 1180, height: 760 } });

  // emoji: opens above its button, not in the middle of the screen
  await A.click('#emobtn'); await A.waitForSelector('#dlg.picker.placed .egrid button'); await A.waitForTimeout(250); const [box, btn] = [(await A.locator('#dlg').boundingBox())!, (await A.locator('#emobtn').boundingBox())!]; assert.ok(box.y + box.height <= btn.y && btn.y - box.y - box.height < 24 && Math.abs(box.x + box.width - btn.x - btn.width) < 24, 'it hangs from the button ' + JSON.stringify([box, btn])); assert.ok(await inside(A, '#dlg'));
  assert.ok(await A.locator('.epart').count() >= 8); await A.click('.erail button[aria-label="Flags"]'); await A.waitForSelector('.erail button[aria-label="Flags"][aria-current=true]'); assert.ok(await A.locator('#eg-flags button').count() > 240); await A.click('.erail button[aria-label="Smileys and people"]');
  await A.click('#eg-people button[title=":skull:"]', { modifiers: ['Shift'] }); await A.click('#eg-people button[title=":clown:"]'); await A.waitForSelector('#dlg', { state: 'hidden' }); assert.equal(await A.inputValue('#text'), '💀🤡'); await A.fill('#text', '');
  await A.click('#emobtn'); await A.waitForSelector('#eg-often button[title=":skull:"]'); await A.click('#eg-people button[title=":skull:"]', { button: 'right' }); await A.waitForSelector('#eg-fav button[title=":skull:"]'); await shot(A, 'emoji'); await A.fill('dialog input[type=search]', 'japan'); await A.keyboard.press('Enter'); assert.match(await A.inputValue('#text'), /🇯🇵|🗾|🏯/u); await A.fill('#text', '');
  await A.click('#emobtn'); await A.click('.etabs [data-tab=stickers]'); await A.waitForSelector('.enone:has-text("No stickers")'); await A.mouse.click(500, 200); await A.waitForSelector('#dlg', { state: 'hidden' }); // a press outside closes it

  // the plus menu: nothing picked until you choose, arrow keys work
  await A.click('#attach'); await A.waitForSelector('#dlg.asMenu.placed'); assert.deepEqual(await A.locator('.menu .mi').allTextContents(), ['Photo or file', 'Draw something', 'Voice message', 'Start a poll', 'Play Connect Four', 'Draw and guess', 'Midnight capsule', 'Start a thread', 'Schedule a message']); assert.equal(await A.evaluate(() => document.activeElement?.classList.contains('mi')), false); await A.keyboard.press('ArrowDown'); await A.keyboard.press('ArrowDown'); assert.equal(await A.evaluate(() => document.activeElement?.textContent), 'Draw something'); await shot(A, 'plus'); await A.keyboard.press('Escape');
  await A.click('#attach'); await A.click('.mi:has-text("Start a thread")'); await A.fill('dialog [name=body]', 'popcorn or not'); await A.click('#dlgOk'); await A.waitForSelector('#chtitle:has-text("popcorn or not")'); await A.click('#clist button:has-text("general")');

  // small comforts
  await A.locator('#msgs li:has-text("friday?")').hover(); await A.click('#msgs li:has-text("friday?") .quick >> nth=0'); await A.waitForSelector('#msgs li:has-text("friday?") .reacts button[title^="You reacted with"]');
  await A.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await A.keyboard.type('hey'); assert.equal(await A.inputValue('#text'), 'hey', 'typing anywhere writes'); await A.keyboard.press('ControlOrMeta+a'); await A.keyboard.press('ControlOrMeta+b'); assert.equal(await A.inputValue('#text'), '**hey**');
  await A.fill('#text', 'x'.repeat(3990)); assert.equal(await A.textContent('#count.low'), '10'); await A.fill('#text', '');
  await A.evaluate(() => { const t = new DataTransfer(); t.items.add(new File(['x'], 'a.png', { type: 'image/png' })); document.querySelector('#msgs')!.dispatchEvent(new DragEvent('dragover', { dataTransfer: t, bubbles: true, cancelable: true })); }); assert.match((await A.getAttribute('#chat', 'data-drop'))!, /general/); await A.evaluate(() => document.querySelector('#chat')!.dispatchEvent(new DragEvent('dragleave', { bubbles: true })));

  // profiles: next to the person, with what you can do
  await A.click('#msgs li:has-text("friday?") > .av'); await A.waitForSelector('#dlg.placed .pcard'); await A.waitForTimeout(250); assert.ok(await inside(A, '#dlg')); assert.match((await A.textContent('.pname'))!, /Otis B.*@otis.*they\/them/s); await A.click('.pins button[aria-label=OG]'); await A.waitForSelector('.bsays:has-text("Number 3 of the first 1,000")'); await shot(A, 'profile');
  await A.click('.pacts button:has-text("Add friend")'); await A.waitForSelector('.pacts button:disabled:has-text("Request sent")'); await A.click('.ptools button[aria-label=More]'); await A.waitForSelector('.mi:has-text("Report")'); await A.click('.mi:has-text("Copy username")'); await A.waitForSelector('#toast.show:has-text("Copied")'); assert.equal(await A.evaluate(() => navigator.clipboard.readText()), 'otis');
  await A.click('#msgs .mention:has-text("@maya")'); await A.waitForSelector('.pacts button:has-text("Edit profile")'); await shot(A, 'mine'); await A.click('.pacts button:has-text("Share my OG card")'); await A.waitForSelector('.ogcard'); assert.equal(await A.getAttribute('.ogbox a', 'download'), 'converune-og-2.png'); await shot(A, 'og'); assert.ok(!(await A.textContent('.ogbox'))!.includes('maya'), 'no name on it');
  if (SHOTS) { const [dl] = await Promise.all([A.waitForEvent('download'), A.click('.ogbox a')]); await dl.saveAs(SHOTS + '/og-card.png'); } await A.keyboard.press('Escape');
  await A.click('#settings'); await A.click('dialog button:text-is("Edit profile")'); await A.fill('dialog [name=body]', 'I run the film club.'); await A.click('#dlgOk'); await A.waitForSelector('.pcard:has-text("I run the film club.")'); await A.keyboard.press('Escape');

  // the same on a phone: sheets from the bottom, nothing off the screen
  const P = await open(o.token, devices['iPhone 14']); await P.waitForSelector('#text:not([disabled])'); await P.tap('#emobtn'); await P.waitForSelector('#dlg.picker .egrid button'); await P.waitForTimeout(400); const s = await P.evaluate(() => { const r = document.querySelector('#dlg')!.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width) === innerWidth, Math.abs(r.bottom - innerHeight) < 2]; }); assert.deepEqual(s, [0, true, true]); await P.tap('.etabs .exit'); await P.waitForSelector('#dlg', { state: 'hidden' });
  await P.tap('#msgs li:has-text("friday?") .who'); await P.waitForSelector('.pacts button:has-text("Edit profile")'); await shot(P, 'phone-mine'); await P.tap('.ptools button[aria-label=Close]'); await P.waitForSelector('#dlg', { state: 'hidden' });
  await P.fill('#text', 'yes friday'); await P.tap('#send'); await A.waitForSelector('#msgs li:has-text("yes friday")');
  console.log('comforts: emoji panel, plus menu, profiles, OG card and typing OK');
} finally { await b.close(); await app.close(); }
