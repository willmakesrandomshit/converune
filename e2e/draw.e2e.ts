// Draw and guess: plain rune, encrypted rune and direct message. The artist draws, others watch it appear, one of them on a phone that reloads halfway,
// a right guess ends the round with the picture and the scores, and the winner draws next.
import assert from 'node:assert/strict';
import { chromium } from 'playwright'; import { createApp } from '../src/server.ts'; import { call, reg } from '../test/helpers.ts';
let secretNow = false; const S = process.env.SHOTS, app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, [a, z, o] = [await reg(base, 'mia_m'), await reg(base, 'leo_l'), await reg(base, 'eve_e')], b = await chromium.launch(), errors: string[] = [];
const open = async (token: string, phone = false, chat = '') => { const x = await b.newContext(phone ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } : { viewport: { width: 1200, height: 800 } }), p = await x.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => errors.push(e.message)); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), token); await p.goto(base + '/app' + (chat && '#/chat/' + chat)); await p.waitForSelector(chat && secretNow ? '#text:enabled[placeholder="Encrypted message"]' : '#text:enabled', { timeout: 20000 }); return p; };
/** How many pixels of the board are not paper. */
const inked = (p: any) => p.locator('#drawdock canvas').evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i]! < 200) n++; return n; });
const until = async (check: () => Promise<boolean>, what: string) => { for (let i = 0; i < 150; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail(what); };
const stroke = async (p: any, y: number) => { const r = (await p.locator('#drawdock canvas').boundingBox())!; await p.mouse.move(r.x + r.width * 0.15, r.y + r.height * y); await p.mouse.down(); await p.mouse.move(r.x + r.width * 0.8, r.y + r.height * y, { steps: 20 }); await p.mouse.up(); };
const say = async (p: any, text: string) => { await p.fill('#text', text); await p.press('#text', 'Enter'); };
const startRound = async (p: any, how: () => Promise<unknown>) => { await how(); const first = p.locator('.drawpick .btn').first(); await first.waitFor(); const word = (await first.textContent())!; await first.click(); await p.locator('#drawdock .drawword', { hasText: 'Draw: ' + word }).waitFor(); return word; };

for (const secret of [false, true]) { secretNow = secret;
  const c = (await call(base, 'POST', '/communities', a.token, { name: secret ? 'Secret Club' : 'The Gang', encrypted: secret })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
  const A = await open(a.token, false, c.channels[0].id); for (const u of [z, o]) await call(base, 'POST', `/invites/${code}/join`, u.token); const O = await open(o.token, false, c.channels[0].id), Z = await open(z.token, true, c.channels[0].id);
  // (a device that first appears after a round has begun cannot read it, so the late arrival has been here before and reloads)
  const word = await startRound(A, () => say(A, '/draw'));
  await O.locator('#drawdock .drawword.blank').waitFor(); assert.equal(await O.locator('#drawdock .drawtools').count(), 0, 'only the artist draws'); assert.ok(!(await O.content()).includes(`>${word}<`), 'the word is not on a guesser\'s page');
  await stroke(A, 0.3); await until(async () => await inked(O) > 50, 'the stroke reaches a watcher');
  await Z.reload(); await Z.waitForSelector('#drawdock canvas', { timeout: 30000 }); await until(async () => await inked(Z) > 50, 'somebody arriving late is caught up'); if (S) await Z.screenshot({ path: `${S}/draw-phone${secret ? '-secret' : ''}.png` }); if (S) await A.screenshot({ path: `${S}/draw-artist${secret ? '-secret' : ''}.png` });
  const before = await inked(O); await stroke(A, 0.6); await until(async () => await inked(O) > before * 1.5, 'the second stroke too');
  await A.locator('#drawdock button', { hasText: 'Undo' }).click(); await until(async () => await inked(O) <= before * 1.1, 'undo reaches watchers');
  await say(O, 'definitely not it'); await say(Z, word.toUpperCase() + '!');
  for (const p of [A, Z, O]) { await p.locator('.drawn', { hasText: `It was “${word}”` }).waitFor(); await until(async () => await p.locator('#drawdock').isHidden(), 'the board goes away'); }
  await O.locator('.drawn', { hasText: 'leo_l got it' }).waitFor(); await Z.locator('.drawn', { hasText: 'You got it' }).waitFor();
  assert.deepEqual((await O.locator('.drawscores li span').allTextContents()).sort(), ['leo_l', 'mia_m']); assert.equal(await O.locator('.drawn .btn').count(), 0, 'the winner draws next'); assert.equal(await A.locator('.drawn .btn').count(), 0);
  if (S) await O.screenshot({ path: `${S}/draw-done${secret ? '-secret' : ''}.png` });
  const second = await startRound(Z, () => Z.locator('.drawn .btn', { hasText: 'Your turn to draw' }).tap()); await A.locator('#drawdock .drawword.blank').waitFor();
  await say(A, second); await A.locator('.drawn', { hasText: `It was “${second}”` }).waitFor(); await A.locator('.drawn', { hasText: 'You got it' }).waitFor(); assert.equal(await Z.locator('.drawn .btn').count(), 0, 'the next round has started, so the offer is gone');
  await A.reload(); await A.locator('.drawn').nth(1).waitFor(); assert.equal(await A.locator('.drawn').count(), 2, 'finished rounds are still there after a reload');
  for (const p of [A, Z, O]) await p.context().close();
}
{ // a direct message, started from the plus menu
  await call(base, 'POST', '/friends', a.token, { username: 'leo_l' }); await call(base, 'POST', '/friends', z.token, { username: 'mia_m' }); const A = await open(a.token), Z = await open(z.token); const d = await call(base, 'POST', '/dms', a.token, { usernames: ['leo_l'] }); assert.equal(d.status, 201, JSON.stringify(d.data));
  for (const p of [A, Z]) { await p.reload(); await p.waitForSelector('#text:enabled'); await p.getByRole('button', { name: 'Direct messages' }).click(); await p.waitForSelector('#text:enabled[placeholder="Encrypted message"]', { timeout: 20000 }); }
  const word = await startRound(A, async () => { await A.click('#attach'); await A.locator('.mi', { hasText: 'Draw and guess' }).click(); });
  await stroke(A, 0.5); await until(async () => await inked(Z) > 50, 'strokes in a direct message'); await say(Z, word); await A.locator('.drawn', { hasText: 'leo_l got it' }).waitFor();
}
assert.deepEqual(errors, []); await b.close(); await app.close(); console.log('draw and guess: plain, encrypted and direct; live strokes, late arrival, undo, guess, scores, next round, reload OK');
