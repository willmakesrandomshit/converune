import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

test('ban appeals: only the banned can appeal, admins review, accepting lifts the ban, denial has a cooldown, everything is audited', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const dbPath = join(dir, 't.db');
  const app = await createApp({ dbPath, rateLimit: false }); const base = `http://localhost:${app.port}`;
  try {
    const owner = await reg(base, 'appeal_owner'), bob = await reg(base, 'appeal_bob'), eve = await reg(base, 'appeal_eve');
    const cid = (await call(base, 'POST', '/communities', owner.token, { name: 'Appeals', encrypted: false })).data.id;
    const code = (await call(base, 'POST', `/communities/${cid}/invites`, owner.token, {})).data.code;
    assert.equal((await call(base, 'POST', `/invites/${code}/join`, bob.token)).status, 200);
    assert.equal((await call(base, 'POST', `/invites/${code}/join`, eve.token)).status, 200);

    // not banned: cannot appeal
    assert.equal((await call(base, 'POST', `/communities/${cid}/appeals`, bob.token, { message: 'I should not be able to do this' })).status, 400);
    assert.equal((await call(base, 'POST', `/communities/${cid}/members/${bob.id}/ban`, owner.token, { reason: 'spam' })).status, 200);

    // the join refusal tells the banned person which community, so the client can offer an appeal
    const refused = await call(base, 'POST', `/invites/${code}/join`, bob.token);
    assert.equal(refused.status, 403); assert.equal(refused.data.communityId, cid);

    assert.equal((await call(base, 'POST', `/communities/${cid}/appeals`, bob.token, { message: 'short' })).status, 400, 'too short');
    assert.equal((await call(base, 'POST', `/communities/${cid}/appeals`, eve.token, { message: 'I was not banned at all' })).status, 400, 'a non-banned member cannot appeal');
    const ap = await call(base, 'POST', `/communities/${cid}/appeals`, bob.token, { message: 'Sorry about the spam, it was a script gone wrong.' });
    assert.equal(ap.status, 201, JSON.stringify(ap.data));
    assert.equal((await call(base, 'POST', `/communities/${cid}/appeals`, bob.token, { message: 'Second appeal while the first waits' })).status, 409);

    // only admins can see or resolve
    assert.equal((await call(base, 'GET', `/communities/${cid}/appeals`, eve.token)).status, 403);
    assert.equal((await call(base, 'POST', `/appeals/${ap.data.id}/resolve`, eve.token, { action: 'accept' })).status, 403);
    assert.equal((await call(base, 'POST', `/appeals/${ap.data.id}/resolve`, bob.token, { action: 'accept' })).status, 404, 'a banned person cannot approve their own appeal (non-members get the usual 404)');
    const queue = (await call(base, 'GET', `/communities/${cid}/appeals`, owner.token)).data.appeals;
    assert.equal(queue.length, 1); assert.equal(queue[0].username, 'appeal_bob'); assert.equal(queue[0].banReason, 'spam');
    assert.equal((await call(base, 'POST', `/appeals/${ap.data.id}/resolve`, owner.token, { action: 'maybe' })).status, 400);

    // deny: still banned, shows the note to the appellant, cooldown applies
    assert.equal((await call(base, 'POST', `/appeals/${ap.data.id}/resolve`, owner.token, { action: 'deny', note: 'Please wait a while.' })).status, 200);
    assert.equal((await call(base, 'POST', `/invites/${code}/join`, bob.token)).status, 403);
    const mine = (await call(base, 'GET', '/appeals', bob.token)).data.appeals;
    assert.equal(mine[0].status, 'denied'); assert.equal(mine[0].note, 'Please wait a while.');
    assert.equal((await call(base, 'POST', `/communities/${cid}/appeals`, bob.token, { message: 'Trying again right away please' })).status, 429);
    assert.equal((await call(base, 'POST', `/appeals/${ap.data.id}/resolve`, owner.token, { action: 'accept' })).status, 404, 'already resolved');

    // after the cooldown a new appeal can be accepted, which lifts the ban
    const d = new DatabaseSync(dbPath); d.prepare('UPDATE appeals SET resolved_at = ?').run(Date.now() - 8 * 86400_000); d.close();
    const ap2 = await call(base, 'POST', `/communities/${cid}/appeals`, bob.token, { message: 'A week has passed and I have learned.' });
    assert.equal(ap2.status, 201);
    assert.equal((await call(base, 'POST', `/appeals/${ap2.data.id}/resolve`, owner.token, { action: 'accept' })).status, 200);
    assert.equal((await call(base, 'POST', `/invites/${code}/join`, bob.token)).status, 200, 'ban lifted, can rejoin');

    const entries = (await call(base, 'GET', `/communities/${cid}/audit`, owner.token)).data.entries;
    assert.equal(entries.find((e: any) => e.action === 'appeal.submit').actor, 'appeal_bob', 'the log names a banned person who is no longer a member');
    const audit = entries.map((e: any) => e.action);
    for (const a of ['appeal.submit', 'appeal.deny', 'appeal.accept']) assert.ok(audit.includes(a), a);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
