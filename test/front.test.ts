import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
async function setup(encrypted = false) {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const own = await reg(base, 'mara'), ann = await reg(base, 'annika'), bo = await reg(base, 'bosse'), c = (await call(base, 'POST', '/communities', own.token, { name: 'Garden', encrypted })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, own.token, {})).data.code;
    for (const x of [ann, bo]) await call(base, 'POST', `/invites/${code}/join`, x.token);
    const secret = (await call(base, 'POST', `/communities/${c.id}/channels`, own.token, { name: 'secret' })).data; await call(base, 'PUT', `/channels/${secret.id}/overrides`, own.token, { overrides: [{ roleId: 'everyone', view: -1, send: 0 }] });
    return { app, base, own, ann, bo, c, code, secret, front: `/communities/${c.id}/front`, open: c.channels[0].id };
  } catch (e) { await app.close(); throw e; }
}
test('front page: the introduction is public with an invite, steps are for members who can open them', async () => {
  const s = await setup(true); try {
    const saved = await call(s.base, 'PUT', s.front, s.own.token, { version: 0, intro: 'We grow **beans**', topics: ['Garden', 'garden', 'food'], language: 'sv', steps: [{ kind: 'do', text: 'Say hello' }, { kind: 'channel', target: s.open, text: 'Look around' }, { kind: 'channel', target: s.secret.id, text: 'Hidden plan' }] });
    assert.equal(saved.status, 200, JSON.stringify(saved.data)); assert.deepEqual(saved.data.topics, ['garden', 'food']); assert.equal(saved.data.steps.length, 3);
    const card = (await call(s.base, 'GET', `/invites/${s.code}`)).data; assert.equal(card.intro, 'We grow **beans**'); assert.ok(!/Say hello|Hidden plan|steps/.test(JSON.stringify(card)));
    const seen = (await call(s.base, 'GET', s.front, s.ann.token)).data; assert.deepEqual(seen.steps.map((x: any) => x.text), ['Say hello', 'Look around']); assert.ok(!/Hidden plan|secret|progress|hidden/.test(JSON.stringify(seen)));
    const hid = saved.data.steps[2].id; assert.equal((await call(s.base, 'PUT', s.front + '/done', s.ann.token, { step: hid })).status, 404);
    const done = await call(s.base, 'PUT', s.front + '/done', s.ann.token, { step: seen.steps[0].id }); assert.deepEqual(done.data.steps.map((x: any) => x.done), [true, false]); assert.equal((await call(s.base, 'GET', s.front, s.bo.token)).data.steps[0].done, false);
    assert.equal((await call(s.base, 'PUT', s.front, s.ann.token, { intro: 'mine' })).status, 403); const out = await reg(s.base, 'olga'); assert.equal((await call(s.base, 'GET', s.front, out.token)).status, 404);
    // a new wording keeps what people did, another target does not; two editors do not overwrite each other by accident
    const [a, b] = saved.data.steps; const again = await call(s.base, 'PUT', s.front, s.own.token, { version: 1, steps: [{ ...a, text: 'Say hi' }, { ...b, kind: 'do', target: null }] }); assert.equal(again.data.steps[0].id, a.id); assert.notEqual(again.data.steps[1].id, b.id); assert.equal(again.data.intro, 'We grow **beans**');
    assert.equal((await call(s.base, 'GET', s.front, s.ann.token)).data.steps[0].done, true); assert.equal((await call(s.base, 'PUT', s.front, s.own.token, { version: 1, intro: 'x' })).status, 409);
    assert.equal((await call(s.base, 'PUT', s.front, s.own.token, { steps: [{ kind: 'channel', target: '00000000-0000-0000-0000-000000000000', text: 'x' }] })).status, 400);
    // whoever leaves and comes back starts again
    await call(s.base, 'POST', `/communities/${s.c.id}/leave`, s.ann.token); await call(s.base, 'POST', `/invites/${s.code}/join`, s.ann.token); assert.equal((await call(s.base, 'GET', s.front, s.ann.token)).data.steps[0].done, false);
  } finally { await s.app.close(); }
});
test('front page: numbers for admins are totals, and only when enough people joined', async () => {
  const s = await setup(); try {
    const f = (await call(s.base, 'PUT', s.front, s.own.token, { steps: [{ kind: 'do', text: 'Say hello' }] })).data; await call(s.base, 'PUT', s.front + '/done', s.ann.token, { step: f.steps[0].id }); assert.equal((await call(s.base, 'GET', s.front, s.own.token)).data.progress, null);
    for (const n of ['carin', 'david', 'elsa']) await call(s.base, 'POST', `/invites/${s.code}/join`, (await reg(s.base, n)).token);
    assert.deepEqual((await call(s.base, 'GET', s.front, s.own.token)).data.progress, { joined: 5, steps: { [f.steps[0].id]: 1 } }); assert.equal((await call(s.base, 'GET', s.front, s.ann.token)).data.progress, undefined);
  } finally { await s.app.close(); }
});
test('discover: words, topics and languages, only for listed runes', async () => {
  const s = await setup(); try {
    await call(s.base, 'PUT', s.front, s.own.token, { intro: 'Beans 100% organic', topics: ['garden'], language: 'sv' }); const find = async (q: string) => (await call(s.base, 'GET', '/discover?' + q, s.bo.token)).data;
    let d = await find('q=beans'); assert.deepEqual([d.communities.length, d.topics, d.languages], [0, [], []], 'a rune that is not public leaves no trace'); await call(s.base, 'PATCH', `/communities/${s.c.id}`, s.own.token, { public: true });
    d = await find('q=BEANS'); assert.equal(d.communities[0].name, 'Garden'); assert.deepEqual([d.topics, d.languages], [['garden'], ['sv']]);
    for (const [q, n] of [['', 1], ['topic=garden', 1], ['topic=gard', 0], ['language=sv', 1], ['language=en', 0], ['q=100%25', 1], ['q=1%25c', 0], ['q=%25', 1], ['q=_', 0]] as const) assert.equal((await find(q)).communities.length, n, q);
  } finally { await s.app.close(); }
});
test('a template can be changed before the rune is made, and keeps its rules', async () => {
  const s = await setup(); try {
    const tpl = (await call(s.base, 'GET', '/community-templates', s.own.token)).data.templates.find((t: any) => t.id === 'gaming'), make = (layout: any) => call(s.base, 'POST', '/communities', s.own.token, { name: 'Play', encrypted: false, template: 'gaming', layout });
    const r = await make({ sections: [{ category: 'Info', channels: [{ name: 'News!', kind: 'voice', from: '0.0' }] }, { category: 'Mine', channels: [{ name: 'Speed runs', kind: 'forum' }] }] }); assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(tpl.sections[0].channels[0][1], 'announce');
    assert.deepEqual(r.data.channels.map((c: any) => [c.name, c.kind]), [['news', 'announce'], ['speed-runs', 'forum']]);
    for (const bad of [{ sections: [] }, { sections: [{ channels: [] }] }, { sections: [{ channels: [{ name: 'a', from: '9.9' }] }] }, { sections: [{ channels: [{ name: 'a', from: '0.0' }, { name: 'b', from: '0.0' }] }] }, { sections: [{ channels: [{ name: 'a', kind: 'thread' }] }] }, { sections: [{ channels: [{ name: '!!', kind: 'text' }] }] }]) assert.equal((await make(bad)).status, 400, JSON.stringify(bad));
  } finally { await s.app.close(); }
});
