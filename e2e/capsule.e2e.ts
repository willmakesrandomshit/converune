// Midnight capsules: wrapped until 2027 by the clock on each device, only the writer may peek, and open tabs unwrap them at midnight.
import assert from 'node:assert/strict';
import { chromium } from 'playwright'; import { createApp } from '../src/server.ts'; import { call, reg } from '../test/helpers.ts';
const S = process.env.SHOTS, app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, [a, z] = [await reg(base, 'mia_m'), await reg(base, 'leo_l')], b = await chromium.launch(), errors: string[] = [];
for (const secret of [false, true]) {
  const c = (await call(base, 'POST', '/communities', a.token, { name: secret ? 'Secret Club' : 'The Gang', encrypted: secret })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; await call(base, 'POST', `/invites/${code}/join`, z.token);
  const open = async (token: string) => { const x = await b.newContext({ viewport: { width: 1100, height: 750 } }), p = await x.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => errors.push(e.message)); await p.clock.install({ time: new Date('2026-12-31T23:58:00') }); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), token); await p.goto(base + '/app#/chat/' + c.channels[0].id); await p.waitForSelector(secret ? '#text:enabled[placeholder="Encrypted message"]' : '#text:enabled', { timeout: 20000 }); return p; };
  const A = await open(a.token), Z = await open(z.token);
  await A.fill('#text', '/capsule I still have your charger'); await A.press('#text', 'Enter');
  for (const p of [A, Z]) await p.locator('.capsule', { hasText: 'Sealed until midnight' }).waitFor();
  assert.ok(!(await Z.locator('#msgs').innerText()).includes('charger'), 'wrapped for everybody else'); assert.equal(await Z.locator('.capsule button').count(), 0);
  if (S && !secret) await Z.screenshot({ path: `${S}/capsule-sealed.png` });
  await A.locator('.capsule button', { hasText: 'Peek' }).click(); await A.locator('.capsule', { hasText: 'I still have your charger' }).waitFor();
  await A.click('#attach'); await A.locator('.mi', { hasText: 'Midnight capsule' }).click(); await A.fill('dialog [name=content]', 'second one'); await A.click('#dlgOk'); await Z.locator('.capsule').nth(1).waitFor();
  for (const p of [A, Z]) await p.clock.fastForward('02:30');
  await Z.locator('.capsule.open', { hasText: 'I still have your charger' }).waitFor(); await Z.locator('.capsule.open', { hasText: 'second one' }).waitFor(); if (S && !secret) await Z.screenshot({ path: `${S}/capsule-open.png` });
  await A.fill('#text', '/capsule too late'); await A.press('#text', 'Enter'); await A.waitForTimeout(300); assert.equal(await A.locator('.capsule').count(), 2, 'no more capsules after midnight');
  for (const p of [A, Z]) await p.context().close();
}
assert.deepEqual(errors, []); await b.close(); await app.close(); console.log('midnight capsules: wrapped, peek, plus menu, opening at midnight, plain and encrypted OK');
