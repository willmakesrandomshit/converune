import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server.ts';
import { layoutFrom, templateCode } from '../src/discord.ts';
import { call, reg } from './helpers.ts';

const P = { kick: 1 << 1, admin: 1 << 3, view: 1 << 10, send: 1 << 11, messages: 1 << 13, connect: 1 << 20 };
const open = String(P.view | P.send | P.connect);
const ow = (id: number, allow: number, deny: number, type = 0) => ({ id, type, allow: String(allow), deny: String(deny) });
const guild = { name: 'Night Owls', roles: [{ id: 0, name: '@everyone', permissions: open, color: 0 }, { id: 1, name: 'Member', permissions: open, color: 0 }, { id: 2, name: 'Mod', permissions: String(P.kick | P.messages), color: 0x3ddc97 }, { id: 3, name: 'Boss', permissions: String(P.admin), color: 0xff0000 }],
  channels: [
    { id: 10, type: 4, name: 'Staff', position: 2, permission_overwrites: [ow(0, 0, P.view)] }, { id: 11, type: 4, name: 'Chat', position: 1, permission_overwrites: [] },
    { id: 20, type: 0, name: 'mod-talk', position: 1, parent_id: 10, topic: 'Shh', permission_overwrites: [ow(0, 0, P.view), ow(2, P.view, 0), ow(77, P.view, 0, 1)] },
    { id: 21, type: 0, name: 'rules', position: 0, parent_id: null, permission_overwrites: [ow(0, 0, P.send)] },
    { id: 22, type: 0, name: 'general', position: 5, parent_id: 11, rate_limit_per_user: 10, permission_overwrites: [] },
    { id: 23, type: 2, name: 'Lounge', position: 0, parent_id: 11, permission_overwrites: [] },
    { id: 24, type: 2, name: 'Staff voice', position: 1, parent_id: 10, permission_overwrites: [ow(0, 0, P.connect), ow(2, P.connect, 0)] },
    { id: 25, type: 15, name: 'ideas', position: 6, parent_id: 11, nsfw: true, permission_overwrites: [] }, { id: 26, type: 99, name: 'unknown', position: 7, parent_id: 11 }] };

test('Discord links: template links are understood, invite links get advice', () => {
  for (const l of ['https://discord.new/hgM48av5Q69A', 'discord.com/template/hgM48av5Q69A', ' hgM48av5Q69A ']) assert.deepEqual(templateCode(l), { code: 'hgM48av5Q69A' });
  assert.match((templateCode('https://discord.gg/abc123') as any).error, /Server Template/);
  for (const l of ['https://evil.example/hgM48av5Q69A', 'https://discord.new/../../users', 'x']) assert.ok('error' in templateCode(l), l);
});

test('a layout made of nonsense never throws and never opens anything', () => {
  for (const g of [null, {}, { roles: 'x', channels: [null, 3, { type: 0 }] }, { channels: [{ type: 0, name: '\n\0', permission_overwrites: [{ id: 0, type: 0, deny: 'zz' }] }] }]) assert.ok(layoutFrom(g, ['kick']).sections.some((s) => s.channels.length));
  // everyone cannot see anything unless a role says so
  const l = layoutFrom({ roles: [{ id: 0, permissions: '0' }, { id: 1, name: 'In', permissions: open }], channels: [{ id: 5, type: 0, name: 'a', permission_overwrites: [] }] }, []);
  assert.deepEqual(l.sections[0].channels[0][2]!.overrides, [['everyone', -1, -1], [0, 1, 1]]);
});

test('copying a Discord server keeps categories, roles and private channels', async () => {
  const seen: string[] = [];
  const discord = createServer((q, s) => { seen.push(q.url!); if (q.url!.endsWith('/goneGone1')) { s.writeHead(404); return void s.end('{}'); } s.end(JSON.stringify({ serialized_source_guild: guild })); }); await new Promise<void>((r) => discord.listen(0, r));
  const app = await createApp({ rateLimit: false, discordBase: `http://localhost:${(discord.address() as AddressInfo).port}` }), base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'maya'), b = await reg(base, 'newbie'), m = await reg(base, 'helper');
    assert.equal((await call(base, 'POST', '/discord-template', null, { link: 'hgM48av5Q69A' })).status, 401);
    assert.equal((await call(base, 'POST', '/discord-template', a.token, { link: 'https://discord.new/goneGone1' })).status, 404);
    const t = (await call(base, 'POST', '/discord-template', a.token, { link: 'https://discord.new/hgM48av5Q69A' })).data;
    assert.equal(t.name, 'Night Owls'); assert.equal(t.channels, 6);
    assert.deepEqual(t.sections.flatMap((s: any) => s.channels).filter((c: any) => c.private).map((c: any) => c.name).sort(), ['Staff voice', 'mod-talk']);
    const c = (await call(base, 'POST', '/communities', a.token, { name: 'Owls', encrypted: false, discordTemplate: t.code })).data;
    assert.equal(seen.filter((u) => u === '/api/v10/guilds/templates/hgM48av5Q69A').length, 1, 'the layout is fetched once');
    const mine = (await call(base, 'GET', '/communities', a.token)).data.communities.find((x: any) => x.id === c.id);
    assert.deepEqual(mine.categories.map((x: any) => x.name), ['Chat', 'Staff']); assert.deepEqual(mine.roles.map((x: any) => x.name), ['Boss', 'Mod', 'Member']);
    assert.equal(mine.roles[1].color, '#3ddc97'); assert.equal(mine.channels.find((x: any) => x.name === 'general').slowmode, 10); assert.equal(mine.channels.find((x: any) => x.name === 'mod-talk').topic, 'Shh');
    const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
    for (const u of [b, m]) await call(base, 'POST', `/invites/${code}/join`, u.token);
    const names = async (u: any) => (await call(base, 'GET', '/communities', u.token)).data.communities.find((x: any) => x.id === c.id).channels.map((x: any) => x.name).sort();
    assert.deepEqual(await names(b), ['Lounge', 'general', 'ideas', 'rules']);
    const id = (n: string) => mine.channels.find((x: any) => x.name === n).id;
    assert.equal((await call(base, 'GET', `/channels/${id('mod-talk')}/messages`, b.token)).status, 404);
    assert.equal((await call(base, 'POST', `/channels/${id('rules')}/messages`, b.token, { content: 'hi' })).status, 403);
    assert.equal((await call(base, 'POST', `/channels/${id('general')}/messages`, b.token, { content: 'hi' })).status, 201);
    await call(base, 'PUT', `/communities/${c.id}/members/${m.id}/roles`, a.token, { roles: [mine.roles[1].id] });
    assert.deepEqual(await names(m), ['Lounge', 'Staff voice', 'general', 'ideas', 'mod-talk', 'rules']);
  } finally { await app.close(); discord.close(); }
});

test('joining from an invite needs only a name, and the account can be kept', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'maya'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Owls & "co" <b>', encrypted: false })).data;
    const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
    const card = (await call(base, 'GET', '/invites/' + code)).data;
    assert.deepEqual(card, { badge: null, name: 'Owls & "co" <b>', description: null, encrypted: false, members: 1, registration: 'open', intro: '', topics: [], language: null });
    assert.equal((await call(base, 'GET', '/invites/nope')).status, 404);
    const page = await (await fetch(`${base}/i/${code}`)).text();
    assert.ok(page.includes(`url=/app#/invite/${code}`)); assert.ok(page.includes('Join Owls')); assert.equal(page.includes('<b>'), false); assert.equal(page.includes('"co"'), false);
    assert.ok((await (await fetch(`${base}/i/nope`)).text()).includes('expired'));

    const quick = (name: string, invite = code) => call(base, 'POST', '/register', null, { quick: true, another: true, name, invite });
    assert.equal((await quick('Sam', 'nope')).status, 404); assert.equal((await quick('')).status, 400);
    const sam = (await quick('Sam')).data; assert.equal(sam.user.username, 'Sam'); assert.equal(sam.recoveryCode, undefined);
    const other = (await quick('Sam')).data; assert.match(other.user.username, /^Sam\d+$/);
    for (const n of ['admin', 'deleted_x', '🦉', 'José Ñ']) assert.match((await quick(n)).data.user.username, /^[A-Za-z0-9_]{3,32}$/);
    assert.notEqual((await quick('admin')).data.user.username.toLowerCase(), 'admin');
    assert.equal((await call(base, 'POST', `/invites/${code}/join`, sam.token)).status, 200);
    assert.equal((await call(base, 'GET', '/me', sam.token)).data.user.passwordSet, false);
    for (const p of ['unset', '', 'x']) assert.equal((await call(base, 'POST', '/login', null, { username: 'Sam', password: p })).status, 401);
    assert.equal((await call(base, 'POST', '/me/password', sam.token, { newPassword: 'short' })).status, 400);
    const kept = await call(base, 'POST', '/me/password', sam.token, { newPassword: 'a-long-password' }); assert.equal(kept.status, 200); assert.ok(kept.data.recoveryCode);
    assert.equal((await call(base, 'POST', '/me/password', sam.token, { newPassword: 'another-password' })).status, 401, 'only the first password needs no current one');
    assert.equal((await call(base, 'POST', '/login', null, { username: 'Sam', password: 'a-long-password' })).status, 200);
    assert.equal((await call(base, 'GET', '/me', sam.token)).data.user.passwordSet, true);
  } finally { await app.close(); }
});

test('guests: a name is enough, two communities at a time, and everyone starts in the official one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-official-')), dbPath = join(dir, 'c.db');
  let app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`;
  try {
    const boss = await reg(base, 'boss'), early = await reg(base, 'early'); await app.close();
    const cli = () => execFileSync(process.execPath, [join(import.meta.dirname, '../src/cli.ts'), 'official', 'boss'], { env: { ...process.env, DB_PATH: dbPath }, stdio: 'pipe' }).toString();
    assert.match(cli(), /with 2 member/); assert.throws(cli);
    app = await createApp({ rateLimit: false, dbPath }); base = `http://localhost:${app.port}`;
    const list = async (t: string) => (await call(base, 'GET', '/communities', t)).data.communities;
    assert.deepEqual((await list(early.token)).map((c: any) => [c.name, c.official]), [['Converune', true]]);
    const guest = (await call(base, 'POST', '/register', null, { quick: true, name: 'Wren' })).data, home = (await list(guest.token))[0];
    assert.equal(home.name, 'Converune'); const lobby = home.channels.find((c: any) => c.name === 'lobby'), news = home.channels.find((c: any) => c.name === 'news');
    assert.equal((await call(base, 'POST', `/channels/${lobby.id}/messages`, guest.token, { content: 'hello' })).status, 201);
    assert.equal((await call(base, 'POST', `/channels/${news.id}/messages`, guest.token, { content: 'hello' })).status, 403);
    const codes: string[][] = []; for (const name of ['A', 'B', 'C']) { const c = (await call(base, 'POST', '/communities', boss.token, { name, encrypted: false })).data; codes.push([c.id, (await call(base, 'POST', `/communities/${c.id}/invites`, boss.token, {})).data.code]); }
    const go = (i: number) => call(base, 'POST', `/invites/${codes[i][1]}/join`, guest.token);
    assert.equal((await go(0)).status, 200); assert.equal((await go(1)).status, 200); assert.equal((await go(0)).status, 200, 'already in it');
    const full = await go(2); assert.equal(full.status, 403); assert.equal(full.data.guest, true);
    assert.equal((await call(base, 'POST', '/communities', guest.token, { name: 'Mine' })).status, 403);
    await call(base, 'POST', `/communities/${codes[0][0]}/leave`, guest.token, {}); assert.equal((await go(2)).status, 200);
    await call(base, 'POST', '/me/password', guest.token, { newPassword: 'a-long-password' }); assert.equal((await go(0)).status, 200, 'no limit with a password');
    await call(base, 'POST', `/communities/${home.id}/leave`, early.token, {}); assert.equal((await list(early.token)).length, 0, 'anyone can leave');
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
