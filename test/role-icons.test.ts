import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cv-ri-')), dbPath = join(dir, 'c.db'), app = await createApp({ rateLimit: false, dbPath, dataDir: dir }), base = `http://localhost:${app.port}`;
  const sql = (q: string, ...p: any[]) => { const d = new DatabaseSync(dbPath); try { return d.prepare(q).all(...p) as any[]; } finally { d.close(); } };
  const owner = await reg(base, 'owner_o'), c = (await call(base, 'POST', '/communities', owner.token, { name: 'Den', encrypted: false })).data;
  return { base, sql, owner, c, close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('a role can carry one emoji, and the highest role that has one is shown with the name', async () => {
  const t = await setup(); const { base, owner, c } = t;
  try {
    const make = (body: object) => call(base, 'POST', `/communities/${c.id}/roles`, owner.token, body);
    for (const icon of ['ab', '🔥🔥', 'x', '<b>']) assert.equal((await make({ name: 'no', icon })).status, 400, icon);
    const plain = (await make({ name: 'Plain' })).data, fire = (await make({ name: 'Fire', icon: '🔥' })).data, star = (await make({ name: 'Star', icon: '⭐' })).data;
    assert.equal(fire.icon, '🔥'); assert.equal(plain.icon, '');
    await call(base, 'PUT', `/communities/${c.id}/members/${owner.id}/roles`, owner.token, { roles: [plain.id, fire.id, star.id] });
    const member = async () => (await call(base, 'GET', `/communities/${c.id}/members`, owner.token)).data.members[0];
    assert.equal((await member()).roleIcon, '🔥');
    assert.equal((await call(base, 'PATCH', `/roles/${fire.id}`, owner.token, { name: 'Flame' })).status, 200); assert.equal((await member()).roleIcon, '🔥', 'left alone');
    await call(base, 'PATCH', `/roles/${fire.id}`, owner.token, { icon: '' }); assert.equal((await member()).roleIcon, '⭐');
    const seen = (await call(base, 'GET', `/users/owner_o?community=${c.id}`, owner.token)).data;
    assert.deepEqual(seen.roles.map((r: any) => r.icon).sort(), ['', '', '⭐']);
  } finally { await t.close(); }
});

test('the owner can rename a badged rune by giving the badge up; an admin cannot', async () => {
  const t = await setup(); const { base, owner, c } = t;
  try {
    const admin = await reg(base, 'admin_a'); t.sql("INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?, ?, 'admin', 1)", c.id, admin.id);
    t.sql("UPDATE communities SET badge = 'verified' WHERE id = ?", c.id);
    const rename = (who: any, body: object) => call(base, 'PATCH', '/communities/' + c.id, who.token, body), now = () => t.sql('SELECT name, badge FROM communities WHERE id = ?', c.id)[0];
    const no = await rename(owner, { name: 'New Den' }); assert.equal(no.status, 409); assert.equal(no.data.badge, true);
    assert.equal((await rename(admin, { name: 'New Den', dropBadge: true })).status, 403);
    assert.equal(now().badge, 'verified');
    assert.equal((await rename(owner, { name: 'Den', dropBadge: true })).status, 200); assert.equal(now().badge, 'verified', 'same name keeps the badge');
    assert.equal((await rename(owner, { name: 'New Den', dropBadge: true })).status, 200); assert.deepEqual({ ...now() }, { name: 'New Den', badge: null });
  } finally { await t.close(); }
});
