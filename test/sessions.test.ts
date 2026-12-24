import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const DAY = 86400_000;
test('being here keeps people signed in, and guests, who have no other way back, for a year', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-ses-')), 'c.db'); let app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`;
  const a = await reg(base, 'mia_m'), g = (await call(base, 'POST', '/register', null, { quick: true, name: 'Robin' })).data; assert.ok(g.token); const bot = (await call(base, 'POST', '/bots', a.token, { name: 'helpbot' })).data;
  const days = () => { const d = new DatabaseSync(dbPath, { readOnly: true }), r = d.prepare('SELECT u.username AS n, s.expires_at AS e FROM sessions s JOIN users u ON u.id = s.user_id').all() as any[]; d.close(); return Object.fromEntries(r.map((x) => [x.n.toLowerCase().replace(/\d+$/, ''), x.e === null ? null : Math.round((x.e - Date.now()) / DAY)])); };
  const age = async (n: number) => { await app.close(); const d = new DatabaseSync(dbPath); d.exec(`UPDATE sessions SET created_at = created_at - ${n * DAY}, expires_at = expires_at - ${n * DAY}`); d.close(); app = await createApp({ rateLimit: false, dbPath }); base = `http://localhost:${app.port}`; };
  try {
    await age(25); assert.equal(days().mia_m, 5); for (const t of [a.token, g.token, bot.token]) assert.equal((await call(base, 'GET', '/me', t)).status, 200); assert.equal(days().mia_m, 30, 'counted from the last visit'); assert.equal(days().robin, 365);
    await age(29); assert.equal((await call(base, 'GET', '/me', a.token)).status, 200, 'day 54 of using it'); await age(300); assert.equal((await call(base, 'GET', '/me', g.token)).status, 200, 'a guest back after ten months'); assert.equal((await call(base, 'GET', '/me', a.token)).status, 401, 'somebody with a password signs in again after a month away');
    // guests from before get the longer time as soon as the server starts, without having to come back first
    await app.close(); const d = new DatabaseSync(dbPath); d.exec(`UPDATE sessions SET created_at = ${Date.now() - 20 * DAY}, expires_at = ${Date.now() + 10 * DAY} WHERE expires_at IS NOT NULL`); d.close(); app = await createApp({ rateLimit: false, dbPath }); base = `http://localhost:${app.port}`; assert.equal(days().robin, 345); assert.equal(days().mia_m, 10); assert.ok(Object.values(days()).includes(null), 'bot keys still have no end');
  } finally { await app.close(); }
});
