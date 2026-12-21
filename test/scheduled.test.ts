import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg, listen, PW } from './helpers.ts';

test('scheduled messages: validated, owner-only, delivered through normal posting, re-checked at send time, refused in encrypted communities', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const dbPath = join(dir, 't.db');
  const app = await createApp({ dbPath, rateLimit: false }); const base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'sched_a'), b = await reg(base, 'sched_b');
    const comm = (await call(base, 'POST', '/communities', a.token, { name: 'Sched', encrypted: false })).data;
    const cid = comm.id ?? comm.community?.id;
    const list = (await call(base, 'GET', '/communities', a.token)).data.communities.find((c: any) => c.id === cid);
    const chan = list.channels[0].id;
    const inv = await call(base, 'POST', `/communities/${cid}/invites`, a.token, {});
    assert.equal((await call(base, 'POST', `/invites/${inv.data.code}/join`, b.token)).status, 200);

    const soon = Date.now() + 60_000;
    assert.equal((await call(base, 'POST', `/channels/${chan}/scheduled`, a.token, { content: 'x', sendAt: Date.now() + 1000 })).status, 400, 'too soon');
    assert.equal((await call(base, 'POST', `/channels/${chan}/scheduled`, a.token, { content: 'x', sendAt: Date.now() + 40 * 86400_000 })).status, 400, 'too far');
    assert.equal((await call(base, 'POST', `/channels/${chan}/scheduled`, a.token, { content: '  ', sendAt: soon })).status, 400, 'empty');
    assert.equal((await call(base, 'POST', `/channels/${chan}/scheduled`, a.token, { content: 'x', sendAt: 'soon' })).status, 400, 'not a time');
    assert.equal((await call(base, 'POST', `/channels/${chan}/scheduled`, null, { content: 'x', sendAt: soon })).status, 401);

    const ok = await call(base, 'POST', `/channels/${chan}/scheduled`, a.token, { content: 'hello from the past', sendAt: soon });
    assert.equal(ok.status, 201, JSON.stringify(ok.data));
    const dropped = await call(base, 'POST', `/channels/${chan}/scheduled`, a.token, { content: 'cancel me', sendAt: soon });
    assert.equal((await call(base, 'GET', '/scheduled', a.token)).data.scheduled.length, 2);
    assert.equal((await call(base, 'GET', '/scheduled', b.token)).data.scheduled.length, 0, 'private to the author');
    assert.equal((await call(base, 'DELETE', `/scheduled/${dropped.data.id}`, b.token)).status, 404, 'only the author can cancel');
    assert.equal((await call(base, 'DELETE', `/scheduled/${dropped.data.id}`, a.token)).status, 200);

    const before = (await call(base, 'GET', `/channels/${chan}/messages`, b.token)).data.messages.length;
    app.deliverScheduled();
    assert.equal((await call(base, 'GET', `/channels/${chan}/messages`, b.token)).data.messages.length, before, 'not delivered before its time');

    const live = listen(app.port, b.token); await new Promise((r) => setTimeout(r, 150)); // let the socket authenticate
    const d = new DatabaseSync(dbPath); d.prepare("UPDATE scheduled_messages SET send_at = ? WHERE status = 'pending'").run(Date.now() - 1000); d.close();
    app.deliverScheduled();
    const msgs = (await call(base, 'GET', `/channels/${chan}/messages`, b.token)).data.messages;
    assert.equal(msgs.length, before + 1);
    assert.equal(msgs.at(-1).content, 'hello from the past'); assert.equal(msgs.at(-1).author, 'sched_a');
    await live.waitFor((e) => e.type === 'message.create' && e.message.content === 'hello from the past');
    live.ws.close();
    assert.equal((await call(base, 'GET', '/scheduled', a.token)).data.scheduled[0].status, 'sent');

    // re-checked at send time: a member who was removed since scheduling cannot post
    const later = await call(base, 'POST', `/channels/${chan}/scheduled`, b.token, { content: 'ghost post', sendAt: soon });
    assert.equal(later.status, 201);
    const d2 = new DatabaseSync(dbPath);
    d2.prepare('DELETE FROM members WHERE user_id = ? AND community_id = ?').run(b.id, cid);
    d2.prepare("UPDATE scheduled_messages SET send_at = ? WHERE status = 'pending'").run(Date.now() - 1000); d2.close();
    app.deliverScheduled();
    const after = (await call(base, 'GET', `/channels/${chan}/messages`, a.token)).data.messages;
    assert.equal(after.some((m: any) => m.content === 'ghost post'), false, 'a removed member\'s scheduled message is not posted');
    const st = (await call(base, 'GET', '/scheduled', b.token)).data.scheduled.find((x: any) => x.content === 'ghost post');
    assert.equal(st.status, 'failed'); assert.match(st.error, /member|cannot/);

    // encrypted communities refuse scheduling outright
    const enc = (await call(base, 'POST', '/communities', a.token, { name: 'Secret' })).data;
    const eid = enc.id ?? enc.community?.id;
    const echan = (await call(base, 'GET', '/communities', a.token)).data.communities.find((c: any) => c.id === eid).channels[0].id;
    const r = await call(base, 'POST', `/channels/${echan}/scheduled`, a.token, { content: 'nope', sendAt: soon });
    assert.equal(r.status, 400); assert.match(r.data.error, /not end-to-end encrypted/);

    // included in the personal export, and erased with the account
    const c = await reg(base, 'sched_c'); const own = (await call(base, 'POST', '/communities', c.token, { name: 'Mine', encrypted: false })).data.id;
    const cch = (await call(base, 'GET', '/communities', c.token)).data.communities.find((x: any) => x.id === own).channels[0].id;
    await call(base, 'POST', `/channels/${cch}/scheduled`, c.token, { content: 'erase me', sendAt: soon });
    assert.equal((await call(base, 'GET', '/me/export', c.token)).data.scheduledMessages[0].content, 'erase me');
    await call(base, 'DELETE', `/communities/${own}`, c.token);
    await call(base, 'POST', `/channels/${chan}/scheduled`, a.token, { content: 'stays', sendAt: soon });
    const inv3 = (await call(base, 'POST', `/communities/${cid}/invites`, a.token, {})).data.code;
    await call(base, 'POST', `/invites/${inv3}/join`, c.token);
    assert.equal((await call(base, 'POST', `/channels/${chan}/scheduled`, c.token, { content: 'erase me too', sendAt: soon })).status, 201);
    assert.equal((await call(base, 'DELETE', '/me', c.token, { password: PW })).status, 200);
    const d3 = new DatabaseSync(dbPath, { readOnly: true });
    assert.equal((d3.prepare('SELECT COUNT(*) AS n FROM scheduled_messages WHERE author_id = ?').get(c.id) as any).n, 0); d3.close();
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
