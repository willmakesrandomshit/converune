import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
// @ts-ignore browser module without types
import { EMOJI_DATA } from '../public/assets/emoji-data.js';
import { call, reg, PW } from './helpers.ts';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')), dbPath = join(dir, 't.db');
  const app = await createApp({ dbPath, rateLimit: false }), base = `http://localhost:${app.port}`;
  const owner = await reg(base, 'p_owner'), bob = await reg(base, 'p_bob');
  const cid = (await call(base, 'POST', '/communities', owner.token, { name: 'P', encrypted: false })).data.id;
  const code = (await call(base, 'POST', `/communities/${cid}/invites`, owner.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, bob.token);
  const chans = async (t = owner.token) => (await call(base, 'GET', '/communities', t)).data.communities.find((c: any) => c.id === cid).channels;
  const sql = (q: string, ...p: any[]) => { const d = new DatabaseSync(dbPath); d.prepare(q).run(...p); d.close(); };
  return { app, base, owner, bob, cid, chans, sql, chan: (await chans())[0].id as string, done: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('verification level: new accounts wait, then can post; admins and role holders are exempt; threads are gated too', async () => {
  const t = await setup();
  try {
    const say = (tok: string) => call(t.base, 'POST', `/channels/${t.chan}/messages`, tok, { content: 'hi' });
    const first = await say(t.bob.token); assert.equal(first.status, 201, 'off by default');
    assert.equal((await call(t.base, 'PUT', `/communities/${t.cid}/onboarding`, t.bob.token, { verification: 1 })).status, 403);
    assert.equal((await call(t.base, 'PUT', `/communities/${t.cid}/onboarding`, t.owner.token, { verification: 9 })).status, 400);
    assert.equal((await call(t.base, 'PUT', `/communities/${t.cid}/onboarding`, t.owner.token, { verification: 2 })).status, 200);
    const no = await say(t.bob.token); assert.equal(no.status, 403); assert.match(no.data.error, /wait before posting/);
    assert.equal((await call(t.base, 'POST', `/messages/${first.data.id}/thread`, t.bob.token, { name: 'x' })).status, 403);
    assert.equal((await say(t.owner.token)).status, 201);
    t.sql('UPDATE users SET created_at = created_at - 3600000 WHERE id = ?', t.bob.id); assert.equal((await say(t.bob.token)).status, 403, 'level 2 also needs time in the community');
    t.sql('UPDATE members SET joined_at = joined_at - 3600000 WHERE user_id = ?', t.bob.id); assert.equal((await say(t.bob.token)).status, 201);
    t.sql('UPDATE members SET joined_at = ? WHERE user_id = ?', Date.now(), t.bob.id); assert.equal((await say(t.bob.token)).status, 403);
    const self = (await call(t.base, 'POST', `/communities/${t.cid}/roles`, t.owner.token, { name: 'Self', perms: [], selfAssign: true })).data.id;
    assert.equal((await call(t.base, 'PUT', `/communities/${t.cid}/my-roles`, t.bob.token, { roles: [self] })).status, 200);
    assert.equal((await say(t.bob.token)).status, 403, 'picking your own role is not a way around the wait');
    const role = (await call(t.base, 'POST', `/communities/${t.cid}/roles`, t.owner.token, { name: 'Trusted', perms: [] })).data.id;
    await call(t.base, 'PUT', `/communities/${t.cid}/members/${t.bob.id}/roles`, t.owner.token, { roles: [role] });
    assert.equal((await say(t.bob.token)).status, 201, 'a role is an exemption');
    await call(t.base, 'PUT', `/communities/${t.cid}/onboarding`, t.owner.token, { rules: 'be kind' });
    assert.equal((await call(t.base, 'GET', `/communities/${t.cid}/onboarding`, t.owner.token)).data.verification, 2, 'saving rules keeps the level');
  } finally { await t.done(); }
});

test('onboarding questions: only pickable roles, validated, and answers vanish with their role', async () => {
  const t = await setup();
  try {
    const mk = async (b: object) => (await call(t.base, 'POST', `/communities/${t.cid}/roles`, t.owner.token, b)).data.id;
    const gamer = await mk({ name: 'Gamer', perms: [], selfAssign: true }), mod = await mk({ name: 'Mod', perms: ['kick'] });
    const put = (questions: unknown) => call(t.base, 'PUT', `/communities/${t.cid}/onboarding`, t.owner.token, { questions });
    assert.equal((await put([{ title: 'Q', options: [{ label: 'Sneaky', roleId: mod }] }])).status, 400, 'a role with permissions can never be an answer');
    assert.equal((await put([{ title: 'Q', options: [] }])).status, 400); assert.equal((await put('x')).status, 400); assert.equal((await put([null])).status, 400);
    assert.equal((await put(Array(6).fill({ title: 'Q', options: [{ label: 'a', roleId: gamer }] }))).status, 400);
    assert.equal((await put([{ title: 'What do you play?', options: [{ label: 'Games', roleId: gamer }] }])).status, 200);
    const o = (await call(t.base, 'GET', `/communities/${t.cid}/onboarding`, t.bob.token)).data; assert.equal(o.questions[0].options[0].label, 'Games');
    await call(t.base, 'DELETE', `/roles/${gamer}`, t.owner.token);
    assert.deepEqual((await call(t.base, 'GET', `/communities/${t.cid}/onboarding`, t.bob.token)).data.questions, []);
  } finally { await t.done(); }
});

test('private notes: visible to the author only, exported, and erased with either account', async () => {
  const t = await setup();
  try {
    assert.equal((await call(t.base, 'PUT', `/users/${t.bob.id}/note`, t.owner.token, { note: 'met at the lighthouse' })).status, 200);
    assert.equal((await call(t.base, 'GET', `/users/${t.bob.id}/note`, t.owner.token)).data.note, 'met at the lighthouse');
    assert.equal((await call(t.base, 'GET', `/users/${t.bob.id}/note`, t.bob.token)).data.note, '');
    assert.equal((await call(t.base, 'PUT', `/users/${t.bob.id}/note`, t.owner.token, { note: 'x'.repeat(501) })).status, 400);
    assert.equal((await call(t.base, 'GET', '/me/export', t.owner.token)).data.notes[0].note, 'met at the lighthouse');
    assert.doesNotMatch(JSON.stringify((await call(t.base, 'GET', '/me/export', t.bob.token)).data), /lighthouse/);
    assert.equal((await call(t.base, 'DELETE', '/me', t.bob.token, { password: PW })).status, 200);
    assert.equal((await call(t.base, 'GET', `/users/${t.bob.id}/note`, t.owner.token)).data.note, '');
  } finally { await t.done(); }
});

test('threads close after their quiet period, and reopening restarts the clock', async () => {
  const t = await setup();
  try {
    const m = (await call(t.base, 'POST', `/channels/${t.chan}/messages`, t.owner.token, { content: 'topic' })).data;
    const th = (await call(t.base, 'POST', `/messages/${m.id}/thread`, t.owner.token, { name: 'T' })).data.id;
    const state = async () => (await t.chans()).find((c: any) => c.id === th);
    assert.equal((await call(t.base, 'PATCH', `/threads/${th}`, t.bob.token, { autoArchiveDays: 1 })).status, 403);
    assert.equal((await call(t.base, 'PATCH', `/threads/${th}`, t.owner.token, { autoArchiveDays: 2 })).status, 400);
    const old = Date.now() - 2 * 86400_000; t.sql('UPDATE channels SET created_at = ? WHERE id = ?', old, th);
    t.app.archiveQuietThreads(); assert.equal((await state()).archived, false, 'off by default');
    await call(t.base, 'PATCH', `/threads/${th}`, t.owner.token, { autoArchiveDays: 1 });
    await call(t.base, 'POST', `/channels/${th}/messages`, t.owner.token, { content: 'recent' });
    t.app.archiveQuietThreads(); assert.equal((await state()).archived, false, 'recent activity keeps it open');
    t.sql('UPDATE messages SET created_at = ? WHERE channel_id = ?', old, th);
    t.app.archiveQuietThreads(); assert.equal((await state()).archived, true);
    await call(t.base, 'PATCH', `/threads/${th}`, t.owner.token, { archived: false });
    t.app.archiveQuietThreads(); assert.equal((await state()).archived, false);
  } finally { await t.done(); }
});

test('every built-in emoji, with every skin tone it allows, is accepted as a reaction', async () => {
  const t = await setup();
  try {
    assert.ok(EMOJI_DATA.length > 1400); assert.equal(new Set(EMOJI_DATA.map((e: any) => e[1])).size, EMOJI_DATA.length);
    const m = (await call(t.base, 'POST', `/channels/${t.chan}/messages`, t.owner.token, { content: 'react' })).data;
    const all = EMOJI_DATA.flatMap(([, g, tone]: any) => [g, ...(tone ? [g.replace('\uFE0F', '') + '\u{1F3FD}'] : [])]);
    for (const e of all) {
      const p = `/messages/${m.id}/reactions/${encodeURIComponent(e)}`;
      assert.equal((await call(t.base, 'PUT', p, t.owner.token)).status, 200, e); await call(t.base, 'DELETE', p, t.owner.token);
    }
  } finally { await t.done(); }
});
