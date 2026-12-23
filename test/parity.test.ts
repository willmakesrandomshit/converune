import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg, listen, PNG } from './helpers.ts';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  const owner = await reg(base, 'olivia'), member = await reg(base, 'mike'), outsider = await reg(base, 'oscar');
  const comm = (await call(base, 'POST', '/communities', owner.token, { name: 'Pin Hall', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${comm.id}/invites`, owner.token, {})).data.code;
  assert.equal((await call(base, 'POST', `/invites/${code}/join`, member.token)).status, 200);
  return { app, base, dir, owner, member, outsider, comm, ch: comm.channels[0].id as string };
}
const upload = (base: string, path: string, token: string, body: Buffer) => fetch(base + '/api' + path, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: new Uint8Array(body) });

test('pins: only admins pin in a community, members can read them, unpinning and deletion remove them', async () => {
  const t = await setup();
  try {
    const m = (await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.member.token, { content: 'remember this' })).data;
    assert.equal(m.pinned, false);
    assert.equal((await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.member.token)).status, 403, 'members cannot pin');
    assert.equal((await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.outsider.token)).status, 404, 'outsiders learn nothing');
    const pinned = await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.owner.token); assert.equal(pinned.status, 200); assert.equal(pinned.data.pinned, true);
    assert.deepEqual((await call(t.base, 'GET', `/channels/${t.ch}/pins`, t.member.token)).data.messages.map((x: any) => x.id), [m.id]);
    assert.equal((await call(t.base, 'GET', `/channels/${t.ch}/pins`, t.outsider.token)).status, 404);
    assert.equal((await call(t.base, 'DELETE', `/messages/${m.id}/pin`, t.owner.token)).data.pinned, false);
    await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.owner.token);
    await call(t.base, 'DELETE', `/messages/${m.id}`, t.member.token);
    assert.deepEqual((await call(t.base, 'GET', `/channels/${t.ch}/pins`, t.owner.token)).data.messages, [], 'deleted messages drop out of pins');
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('custom emoji: admins upload valid images, members fetch them, outsiders and bad uploads are refused', async () => {
  const t = await setup();
  try {
    const e = `/communities/${t.comm.id}/emojis`;
    assert.equal((await upload(t.base, `${e}?name=party`, t.member.token, PNG)).status, 403, 'members cannot add');
    assert.equal((await upload(t.base, `${e}?name=a`, t.owner.token, PNG)).status, 400, 'short name');
    assert.equal((await upload(t.base, `${e}?name=bad%20name`, t.owner.token, PNG)).status, 400, 'invalid characters');
    assert.equal((await upload(t.base, `${e}?name=notimg`, t.owner.token, Buffer.from('<script>alert(1)</script>'))).status, 415, 'content is sniffed, not trusted');
    assert.equal((await upload(t.base, `${e}?name=big`, t.owner.token, Buffer.concat([PNG, Buffer.alloc(300 * 1024)]))).status, 413, 'size capped');
    const ok = await upload(t.base, `${e}?name=party`, t.owner.token, PNG); assert.equal(ok.status, 201);
    const { id } = await ok.json() as { id: string };
    assert.equal((await upload(t.base, `${e}?name=PARTY`, t.owner.token, PNG)).status, 409, 'names are unique, case-insensitively');
    assert.deepEqual((await call(t.base, 'GET', e, t.member.token)).data.emojis.map((x: any) => x.name), ['party']);
    const img = await fetch(`${t.base}/api/emojis/${id}`, { headers: { authorization: `Bearer ${t.member.token}` } });
    assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png'); assert.match(img.headers.get('content-security-policy') ?? '', /sandbox/); assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
    assert.equal((await fetch(`${t.base}/api/emojis/${id}`, { headers: { authorization: `Bearer ${t.outsider.token}` } })).status, 404, 'outsiders cannot fetch');
    assert.equal((await call(t.base, 'GET', e, t.outsider.token)).status, 404);
    assert.equal((await call(t.base, 'DELETE', `/emojis/${id}`, t.member.token)).status, 403);
    assert.equal((await call(t.base, 'DELETE', `/emojis/${id}`, t.owner.token)).status, 200);
    assert.deepEqual((await call(t.base, 'GET', e, t.member.token)).data.emojis, []);
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('typing events reach channel members only, and not the typist', async () => {
  const t = await setup(); const a = listen(t.app.port, t.owner.token), b = listen(t.app.port, t.member.token), o = listen(t.app.port, t.outsider.token);
  try {
    await a.waitFor((e) => e.type === 'ready'); await b.waitFor((e) => e.type === 'ready'); await o.waitFor((e) => e.type === 'ready');
    b.send({ type: 'typing', channelId: t.ch });
    const ev = await a.waitFor((e) => e.type === 'typing');
    assert.deepEqual([ev.channelId, ev.userId], [t.ch, t.member.id]);
    o.send({ type: 'typing', channelId: t.ch }); // outsider: not a member, must not broadcast
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(a.events.filter((e) => e.type === 'typing' && e.userId === t.outsider.id).length, 0);
  } finally { a.ws.close(); b.ws.close(); o.ws.close(); await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('channel settings: admins edit name/topic/slowmode, members cannot, slowmode throttles members but not admins', async () => {
  const t = await setup();
  try {
    const p = `/channels/${t.ch}`;
    assert.equal((await call(t.base, 'PATCH', p, t.member.token, { topic: 'x' })).status, 403);
    assert.equal((await call(t.base, 'PATCH', p, t.outsider.token, { topic: 'x' })).status, 404);
    assert.equal((await call(t.base, 'PATCH', p, t.owner.token, { slowmode: -1 })).status, 400);
    assert.equal((await call(t.base, 'PATCH', p, t.owner.token, { slowmode: 99999 })).status, 400);
    const r = await call(t.base, 'PATCH', p, t.owner.token, { name: 'Town Square', topic: 'Be kind', slowmode: 30, nsfw: true });
    assert.equal(r.status, 200); assert.equal(r.data.name, 'town-square'); assert.equal(r.data.topic, 'Be kind'); assert.equal(r.data.nsfw, true);
    const listed = (await call(t.base, 'GET', '/communities', t.member.token)).data.communities.find((c: any) => c.id === t.comm.id).channels[0];
    assert.equal(listed.topic, 'Be kind'); assert.equal(listed.slowmode, 30);
    assert.equal((await call(t.base, 'POST', `${p}/messages`, t.member.token, { content: 'one' })).status, 201);
    const second = await call(t.base, 'POST', `${p}/messages`, t.member.token, { content: 'two' });
    assert.equal(second.status, 429, 'second message inside the window is throttled');
    assert.equal((await call(t.base, 'POST', `${p}/messages`, t.owner.token, { content: 'a' })).status, 201);
    assert.equal((await call(t.base, 'POST', `${p}/messages`, t.owner.token, { content: 'b' })).status, 201, 'admins are exempt');
    await call(t.base, 'PATCH', p, t.owner.token, { slowmode: 0 });
    assert.equal((await call(t.base, 'POST', `${p}/messages`, t.member.token, { content: 'three' })).status, 201, 'slowmode off');
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('join dates: account date for everyone, community date only between its members', async () => {
  const t = await setup(), before = Date.now();
  try {
    const seen = (await call(t.base, 'GET', `/users/mike?community=${t.comm.id}`, t.owner.token)).data;
    assert.ok(Math.abs(seen.createdAt - before) < 60_000); assert.ok(Math.abs(seen.joined.at - before) < 60_000); assert.ok(seen.joined.name);
    const out = (await call(t.base, 'GET', `/users/mike?community=${t.comm.id}`, t.outsider.token)).data;
    assert.equal(out.joined, null, 'not told to people outside'); assert.equal(out.createdAt, seen.createdAt);
    assert.equal((await call(t.base, 'GET', '/users/mike', t.owner.token)).data.joined, null);
    const row = (await call(t.base, 'GET', `/communities/${t.comm.id}/members`, t.owner.token)).data.members.find((m: any) => m.username === 'mike');
    assert.equal(row.joinedAt, seen.joined.at); assert.equal(row.createdAt, seen.createdAt);
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('profile: bio, nickname and presence mode; invisible users appear offline to others', async () => {
  const t = await setup();
  try {
    assert.equal((await call(t.base, 'PUT', '/me/profile', t.member.token, { bio: 'x'.repeat(301) })).status, 400);
    assert.equal((await call(t.base, 'PUT', '/me/profile', t.member.token, { bio: 'hello there' })).status, 200);
    assert.equal((await call(t.base, 'GET', '/users/mike', t.owner.token)).data.bio, 'hello there');
    assert.equal((await call(t.base, 'PUT', `/communities/${t.comm.id}/nickname`, t.outsider.token, { nickname: 'sneaky' })).status, 404, 'non-members cannot set one');
    assert.equal((await call(t.base, 'PUT', `/communities/${t.comm.id}/nickname`, t.member.token, { nickname: 'Mikey' })).status, 200);
    const mem = (await call(t.base, 'GET', `/communities/${t.comm.id}/members`, t.owner.token)).data.members.find((x: any) => x.username === 'mike');
    assert.equal(mem.nickname, 'Mikey'); assert.equal(mem.mode, 'online');
    assert.equal((await call(t.base, 'PUT', '/me/presence', t.member.token, { mode: 'busy' })).status, 400);
    assert.equal((await call(t.base, 'PUT', '/me/presence', t.member.token, { mode: 'dnd' })).status, 200);
    assert.equal((await call(t.base, 'GET', `/communities/${t.comm.id}/members`, t.owner.token)).data.members.find((x: any) => x.username === 'mike').mode, 'dnd');
    await call(t.base, 'PUT', '/me/presence', t.member.token, { mode: 'invisible' });
    const hidden = (await call(t.base, 'GET', `/communities/${t.comm.id}/members`, t.owner.token)).data.members.find((x: any) => x.username === 'mike');
    assert.equal(hidden.online, false); assert.equal(hidden.mode, 'online', 'the invisible choice itself is not revealed');
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('categories, layout reorder and announcement channels', async () => {
  const t = await setup();
  try {
    const cat = `/communities/${t.comm.id}/categories`;
    assert.equal((await call(t.base, 'POST', cat, t.member.token, { name: 'Nope' })).status, 403);
    assert.equal((await call(t.base, 'POST', cat, t.outsider.token, { name: 'Nope' })).status, 404);
    const c1 = (await call(t.base, 'POST', cat, t.owner.token, { name: 'Info' })).data, c2 = (await call(t.base, 'POST', cat, t.owner.token, { name: 'Chat' })).data;
    const news = (await call(t.base, 'POST', `/communities/${t.comm.id}/channels`, t.owner.token, { name: 'news', kind: 'announce', categoryId: c1.id })).data;
    assert.equal(news.kind, 'announce');
    assert.equal((await call(t.base, 'POST', `/communities/${t.comm.id}/channels`, t.owner.token, { name: 'x', categoryId: 'bogus' })).status, 400);
    assert.equal((await call(t.base, 'POST', `/channels/${news.id}/messages`, t.member.token, { content: 'hi' })).status, 403, 'members cannot post announcements');
    assert.equal((await call(t.base, 'POST', `/channels/${news.id}/messages`, t.owner.token, { content: 'Welcome' })).status, 201);
    assert.equal((await call(t.base, 'GET', `/channels/${news.id}/messages`, t.member.token)).data.messages.length, 1, 'members can read');
    const layout = `/communities/${t.comm.id}/layout`;
    const body = { categories: [c2.id, c1.id], channels: [{ id: news.id, categoryId: c1.id }, { id: t.ch, categoryId: c2.id }] };
    assert.equal((await call(t.base, 'PUT', layout, t.member.token, body)).status, 403);
    assert.equal((await call(t.base, 'PUT', layout, t.owner.token, { ...body, categories: [c2.id] })).status, 400, 'must list every category');
    assert.equal((await call(t.base, 'PUT', layout, t.owner.token, { ...body, channels: [...body.channels, { id: 'bogus', categoryId: null }] })).status, 400, 'unknown channels are refused');
    assert.equal((await call(t.base, 'PUT', layout, t.owner.token, { ...body, channels: [body.channels[0], body.channels[0]] })).status, 400, 'duplicates are refused');
    assert.equal((await call(t.base, 'PUT', layout, t.owner.token, body)).status, 200);
    const mine = (await call(t.base, 'GET', '/communities', t.member.token)).data.communities.find((c: any) => c.id === t.comm.id);
    assert.deepEqual(mine.categories.map((c: any) => c.name), ['Chat', 'Info']);
    assert.deepEqual(mine.channels.map((c: any) => [c.name, c.categoryId]), [['news', c1.id], [mine.channels[1].name, c2.id]]);
    assert.equal((await call(t.base, 'DELETE', `/categories/${c1.id}`, t.owner.token)).status, 200);
    assert.equal((await call(t.base, 'GET', '/communities', t.member.token)).data.communities.find((c: any) => c.id === t.comm.id).channels.find((c: any) => c.id === news.id).categoryId, null);
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('friends: request, accept, decline, remove; blocked and unknown users look the same', async () => {
  const t = await setup();
  try {
    const list = async (tok: string) => (await call(t.base, 'GET', '/friends', tok)).data;
    assert.equal((await call(t.base, 'POST', '/friends', t.owner.token, { username: 'olivia' })).status, 404, 'cannot friend yourself');
    assert.equal((await call(t.base, 'POST', '/friends', t.owner.token, { username: 'nobody1' })).status, 404);
    assert.equal((await call(t.base, 'POST', '/friends', t.owner.token, { username: 'mike' })).status, 201);
    assert.equal((await call(t.base, 'POST', '/friends', t.owner.token, { username: 'mike' })).status, 200, 'repeat is idempotent');
    assert.deepEqual((await list(t.member.token)).incoming.map((x: any) => x.username), ['olivia']);
    assert.deepEqual((await list(t.owner.token)).outgoing.map((x: any) => x.username), ['mike']);
    assert.equal((await call(t.base, 'POST', '/friends', t.member.token, { username: 'olivia' })).data.status, 'accepted', 'a mutual request accepts');
    assert.deepEqual((await list(t.owner.token)).friends.map((x: any) => x.username), ['mike']);
    assert.equal((await call(t.base, 'DELETE', `/friends/${t.member.id}`, t.owner.token)).status, 200);
    assert.deepEqual((await list(t.member.token)).friends, []);
    await call(t.base, 'POST', `/blocks/${t.outsider.id}`, t.owner.token);
    assert.equal((await call(t.base, 'POST', '/friends', t.outsider.token, { username: 'olivia' })).status, 404, 'blocked looks like no such user');
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('avatars and banners: validated, visible to people you share a community with only', async () => {
  const t = await setup();
  try {
    const put = (tok: string, q: string, body: Buffer) => fetch(t.base + '/api/me/image?' + q, { method: 'PUT', headers: { authorization: `Bearer ${tok}` }, body: new Uint8Array(body) });
    assert.equal((await put(t.member.token, 'kind=hat', PNG)).status, 400);
    assert.equal((await put(t.member.token, 'kind=avatar', Buffer.from('<svg onload=alert(1)>'))).status, 415, 'svg/html rejected by content sniffing');
    assert.equal((await put(t.member.token, 'kind=avatar', Buffer.concat([PNG, Buffer.alloc(600 * 1024)]))).status, 413);
    assert.equal((await put(t.member.token, 'kind=avatar', PNG)).status, 200);
    const get = (tok: string, uid: string) => fetch(`${t.base}/api/users/${uid}/image?kind=avatar`, { headers: { authorization: `Bearer ${tok}` } });
    const ok = await get(t.owner.token, t.member.id); assert.equal(ok.status, 200); assert.equal(ok.headers.get('content-type'), 'image/png');
    assert.equal((await get(t.outsider.token, t.member.id)).status, 404, 'strangers cannot fetch it');
    assert.ok((await call(t.base, 'GET', '/me', t.member.token)).data.user.avatar, 'me() reports the version for cache-busting');
    assert.equal((await fetch(`${t.base}/api/me/image?kind=avatar`, { method: 'DELETE', headers: { authorization: `Bearer ${t.member.token}` } })).status, 200);
    assert.equal((await get(t.owner.token, t.member.id)).status, 404);
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('reactions accept custom emoji of that community only', async () => {
  const t = await setup();
  try {
    await upload(t.base, `/communities/${t.comm.id}/emojis?name=party`, t.owner.token, PNG);
    const m = (await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.member.token, { content: 'hi' })).data;
    const react = (e: string) => call(t.base, 'PUT', `/messages/${m.id}/reactions/${encodeURIComponent(e)}`, t.owner.token);
    assert.equal((await react(':party:')).status, 200);
    assert.equal((await react(':nope:')).status, 400);
    assert.equal((await react('abc')).status, 400);
    assert.deepEqual((await call(t.base, 'GET', `/channels/${t.ch}/messages`, t.member.token)).data.messages.at(-1).reactions.map((r: any) => r.emoji), [':party:']);
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('voice text, history links, search filters, member overrides and read cursors', async () => {
  const t = await setup();
  try {
    const c = `/communities/${t.comm.id}`;
    const room = (await call(t.base, 'POST', c+'/channels', t.owner.token, {name:'lounge', kind:'voice'})).data;
    const route = `/channels/${room.id}`;
    const post = await call(t.base, 'POST', route+'/messages', t.member.token, {content:'hi @olivia https://example.com'});
    assert.equal(post.status,201);
    const id = post.data.id;
    assert.equal((await call(t.base,'PUT',`/messages/${id}/pin`,t.owner.token)).status,200);
    const query = encodeURIComponent('hi from:mike in:lounge has:link pinned:true mentions:olivia after:2020-01-01');
    const search = () => call(t.base,'GET',c+'/search?q='+query,t.member.token);
    assert.equal((await search()).data.results[0].id,id);
    const around = route+'/messages?around='+id;
    assert.equal((await call(t.base,'GET',around,t.member.token)).data.messages[0].id,id);
    assert.equal((await call(t.base,'GET',around,t.outsider.token)).status,404);
    assert.equal((await call(t.base,'POST',route+'/read',t.member.token,{seq:post.data.seq+1})).status,400);
    const set = (view:number,send:number) => call(t.base,'PUT',route+'/overrides',t.owner.token,{overrides:[
      {roleId:'everyone', view:-1}, {roleId:'user:'+t.member.id, view, send}
    ]});
    assert.equal((await set(1,-1)).status,200);
    assert.equal((await call(t.base,'GET',around,t.member.token)).status,200);
    assert.equal((await call(t.base,'POST',route+'/messages',t.member.token,{content:'no'})).status,403);
    await set(-1,1);
    assert.equal((await call(t.base,'GET',around,t.member.token)).status,404);
    assert.deepEqual((await search()).data.results,[]);
  } finally { await t.app.close(); rmSync(t.dir, {recursive:true,force:true}); }
});

test('profile fields survive partial updates and event, audit and announcement permissions are independent', async () => {
  const t = await setup();
  try {
    const c = `/communities/${t.comm.id}`;
    await call(t.base,'PUT','/me/profile',t.member.token,{displayName:'Mika',pronouns:'they/them'});
    await call(t.base,'PUT','/me/profile',t.member.token,{bio:'hello'});
    const profile = (await call(t.base,'GET','/users/mike',t.owner.token)).data;
    assert.equal(profile.displayName,'Mika'); assert.equal(profile.pronouns,'they/them');
    assert.equal((await call(t.base,'GET',c+'/audit',t.member.token)).status,403);
    const role = (await call(t.base,'POST',c+'/roles',t.owner.token,{name:'Publisher',perms:['view_audit','post_announcements']})).data;
    await call(t.base,'PUT',c+'/members/'+t.member.id+'/roles',t.owner.token,{roles:[role.id]});
    assert.equal((await call(t.base,'GET',c+'/audit',t.member.token)).status,200);
    assert.equal((await call(t.base,'POST',c+'/events',t.member.token,{})).status,403);
    const ch = (await call(t.base,'POST',c+'/channels',t.owner.token,{name:'news',kind:'announce'})).data;
    assert.equal((await call(t.base,'POST','/channels/'+ch.id+'/messages',t.member.token,{content:'Update'})).status,201);
  } finally { await t.app.close(); rmSync(t.dir, {recursive:true,force:true}); }
});

test('member-only artwork, request screening, hiding and accepting a conversation', async () => {
  const t = await setup();
  try {
    const art = '/communities/'+t.comm.id+'/art?kind=icon';
    const setArt = (token:string) => fetch(t.base+'/api'+art,{method:'PUT',headers:{authorization:'Bearer '+token},body:new Uint8Array(PNG)});
    assert.equal((await setArt(t.member.token)).status,403);
    assert.equal((await setArt(t.owner.token)).status,200);
    assert.equal((await call(t.base,'GET',art,t.member.token)).status,200);
    assert.equal((await call(t.base,'GET',art,t.outsider.token)).status,404);
    assert.equal((await call(t.base,'PUT','/me/dm-settings',t.member.token,{screenDms:true})).status,200);
    const dm = (await call(t.base,'POST','/dms',t.owner.token,{usernames:['mike']})).data;
    const state = async () => (await call(t.base,'GET','/dms',t.member.token)).data.dms[0].requestState;
    assert.equal(await state(),'pending');
    const path = '/dms/'+dm.id+'/request';
    assert.equal((await call(t.base,'PUT',path,t.owner.token,{action:'accept'})).status,404);
    await call(t.base,'PUT',path,t.member.token,{action:'hide'});
    assert.equal(await state(),'hidden');
    await call(t.base,'PUT',path,t.member.token,{action:'accept'});
    assert.equal(await state(),null);
    assert.equal((await call(t.base,'GET','/dms',t.member.token)).data.dms[0].e2ee,true);
  } finally { await t.app.close(); rmSync(t.dir, {recursive:true,force:true}); }
});

test('pages stamp local stylesheets and scripts with a content hash so stale browser caches cannot mix versions', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false, basePath: '/cv' });
  try {
    for (const page of ['/cv/', '/cv/app', '/cv/compare']) {
      const html = await (await fetch(`http://localhost:${app.port}${page}`)).text();
      const refs = [...html.matchAll(/(?:href|src)="(\/cv\/assets\/[^"]+\.(?:css|js)[^"]*)"/g)].map((m) => m[1]);
      assert.ok(refs.length > 0, page);
      for (const r of refs) { assert.match(r, /\?v=[0-9a-f]{10}$/, r); assert.equal((await fetch(`http://localhost:${app.port}${r}`)).status, 200, r); }
    }
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('module imports between scripts are stamped with the imported file hash', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false, basePath: '/cv' });
  try {
    const js = await (await fetch(`http://localhost:${app.port}/cv/assets/app.js`)).text();
    for (const m of ['./search-index.js', './history-backup.js', './e2ee.js', './forward.js']) assert.match(js, new RegExp(`['"]${m.replace('.', '\\.')}\\?v=[0-9a-f]{10}['"]`), m);
    const demo = await (await fetch(`http://localhost:${app.port}/cv/assets/demo.js`)).text();
    assert.match(demo, /\.\/e2ee\.js\?v=[0-9a-f]{10}/);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
