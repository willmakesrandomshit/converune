import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { createApp } from '../src/server.ts';
import { glob, normalise, readAutomod, violation } from '../src/automod.ts';
import { call, reg, listen, PNG, PW } from './helpers.ts';

async function setup(opts = {}) {
  const app = await createApp({ rateLimit: false, ...opts }), base = `http://localhost:${app.port}`;
  const owner = await reg(base, 'q_owner'), bob = await reg(base, 'q_bob');
  const cid = (await call(base, 'POST', '/communities', owner.token, { name: 'Q', encrypted: false })).data.id;
  const code = (await call(base, 'POST', `/communities/${cid}/invites`, owner.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, bob.token);
  const chan = (await call(base, 'GET', '/communities', owner.token)).data.communities[0].channels[0].id as string;
  return { app, base, owner, bob, cid, code, chan, say: (t: string, content: unknown, extra = {}) => call(base, 'POST', `/channels/${chan}/messages`, t, { content, ...extra }) };
}

test('auto-moderation rules: wildcards, look-alike letters, invites, capitals; hostile patterns stay fast', () => {
  const a = (o: object) => readAutomod(JSON.stringify(o));
  assert.equal(violation(a({ words: ['bad*'] }), 'so badly done'), 'blocked word'); assert.equal(violation(a({ words: ['bad*'] }), 'notbad'), '');
  assert.equal(violation(a({ words: ['*bad'] }), '(notbad!)'), 'blocked word'); assert.equal(violation(a({ words: ['b*d'] }), 'bed bird bad'), 'blocked word');
  assert.equal(violation(a({ words: ['bad'] }), 'ｂａｄ'), 'blocked word'); assert.equal(violation(a({ words: ['bad'] }), 'b\u200ba\u200dd'), 'blocked word');
  assert.match(violation(a({ blockInvites: true }), 'x https://a.b/converune/app#/invite/abc'), /invite/); assert.equal(violation(a({ blockInvites: true }), 'https://example.com'), '');
  assert.match(violation(a({ maxCaps: 70 }), 'STOP SHOUTING NOW'), /capital/); assert.equal(violation(a({ maxCaps: 70 }), 'OK LOL'), '');
  assert.equal(violation(readAutomod('nonsense'), 'x'), ''); assert.equal(normalise('ÀB'), 'àb');
  assert.equal(glob('*a*b*', 'xxaxxbxx'), true); assert.equal(glob('', ''), true); assert.equal(glob('*', ''), true); assert.equal(glob('a', 'ab'), false);
  const t = Date.now(); assert.equal(glob('*a'.repeat(16) + 'b', 'a'.repeat(4000)), false); assert.ok(Date.now() - t < 200);
});

test('auto-moderation actions: floods, repeats, timeouts and exempt roles, but never a self-picked role', async () => {
  const t = await setup();
  try {
    const A = `/communities/${t.cid}/automod`;
    await call(t.base, 'PUT', A, t.owner.token, { spam: true });
    for (let i = 0; i < 3; i++) assert.equal((await t.say(t.bob.token, 'same')).status, 201);
    const r = await t.say(t.bob.token, 'SAME '); assert.equal(r.status, 422); assert.match(r.data.error, /repeating/);
    for (let i = 0; i < 3; i++) assert.equal((await t.say(t.bob.token, 'n' + i)).status, 201);
    assert.match((await t.say(t.bob.token, 'n9')).data.error, /too fast/); for (let i = 0; i < 9; i++) assert.equal((await t.say(t.owner.token, 'admin')).status, 201);
    const mk = async (b: object) => (await call(t.base, 'POST', `/communities/${t.cid}/roles`, t.owner.token, b)).data.id;
    const given = await mk({ name: 'Given', perms: [] }), self = await mk({ name: 'Self', perms: [], selfAssign: true });
    await call(t.base, 'PUT', A, t.owner.token, { spam: false, words: ['zap'], exemptRoles: [given, self, 'nope'] });
    assert.deepEqual((await call(t.base, 'GET', A, t.owner.token)).data.exemptRoles, [given]);
    await call(t.base, 'PUT', `/communities/${t.cid}/my-roles`, t.bob.token, { roles: [self] }); assert.equal((await t.say(t.bob.token, 'zap')).status, 422);
    await call(t.base, 'PUT', `/communities/${t.cid}/members/${t.bob.id}/roles`, t.owner.token, { roles: [given] }); assert.equal((await t.say(t.bob.token, 'zap')).status, 201);
    await call(t.base, 'PUT', A, t.owner.token, { exemptRoles: [], timeoutMinutes: 5 });
    assert.equal((await call(t.base, 'GET', A, t.owner.token)).data.words[0], 'zap', 'settings left out are kept');
    assert.equal((await t.say(t.bob.token, 'zap')).status, 422); assert.match((await t.say(t.bob.token, 'innocent')).data.error, /timed out/);
  } finally { await t.app.close(); }
});

test('forwarding: the server vouches for the source, checks access, moderates it, and forwards cannot be rewritten', async () => {
  const t = await setup();
  try {
    const src = (await t.say(t.owner.token, 'original words')).data;
    const f = (await t.say(t.bob.token, 'forged', { forwardOf: src.id })).data;
    assert.equal(f.content, 'original words'); assert.equal(f.forward.author, 'q_owner'); assert.equal(f.author, 'q_bob');
    assert.equal((await t.say(t.owner.token, undefined, { forwardOf: f.id })).data.forward.author, 'q_owner', 'a forward of a forward keeps the first author');
    assert.equal((await call(t.base, 'PATCH', `/messages/${f.id}`, t.bob.token, { content: 'words they never said' })).status, 409);
    const priv = (await call(t.base, 'POST', '/communities', t.owner.token, { name: 'Private', encrypted: false })).data.id;
    const pch = (await call(t.base, 'GET', '/communities', t.owner.token)).data.communities.find((c: any) => c.id === priv).channels[0].id;
    const secret = (await call(t.base, 'POST', `/channels/${pch}/messages`, t.owner.token, { content: 'secret' })).data;
    const no = await t.say(t.bob.token, undefined, { forwardOf: secret.id }); assert.equal(no.status, 404); assert.doesNotMatch(JSON.stringify(no.data), /secret/);
    await call(t.base, 'PUT', `/communities/${t.cid}/automod`, t.owner.token, { words: ['original'] }); assert.equal((await t.say(t.bob.token, undefined, { forwardOf: src.id })).status, 422);
    await call(t.base, 'DELETE', `/messages/${src.id}`, t.owner.token); assert.equal((await t.say(t.owner.token, undefined, { forwardOf: src.id })).status, 400);
  } finally { await t.app.close(); }
});

test('preview pictures are proxied, sniffed and size limited; GIF search needs a key and hides it', async () => {
  let seen = '';
  const site = createServer((q, r) => {
    if (q.url!.startsWith('/page')) { r.writeHead(200, { 'content-type': 'text/html' }); return void r.end(`<title>P</title><meta property="og:image" content="${q.url!.slice(5)}">`); }
    if (q.url === '/ok.png') { r.writeHead(200, { 'content-type': 'image/png' }); return void r.end(PNG); }
    if (q.url === '/fake.png') { r.writeHead(200, { 'content-type': 'image/png' }); return void r.end('<script>alert(1)</script>'); }
    if (q.url === '/huge.png') { r.writeHead(200, { 'content-type': 'image/png' }); return void r.end(Buffer.concat([PNG, Buffer.alloc(2_100_000)])); }
    if (q.url!.startsWith('/search')) { seen = q.url!; r.writeHead(200, { 'content-type': 'application/json' }); const o = `http://127.0.0.1:${port}`; return void r.end(JSON.stringify({ data: [{ id: 'abc', title: 'Cat', images: { fixed_width_downsampled: { url: o + '/ok.png' }, downsized: { url: o + '/ok.png' } } }, { id: '../x', images: {} }] })); }
    r.writeHead(404); r.end();
  });
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r)); const port = (site.address() as any).port;
  const t = await setup({ allowPrivateFetch: true, gifKey: 'sekret', gifBase: `http://127.0.0.1:${port}` }), off = await setup({ allowPrivateFetch: true });
  try {
    const page = (x: string) => encodeURIComponent(`http://127.0.0.1:${port}/page${x}`);
    const p = (await call(t.base, 'GET', '/preview?url=' + page('/ok.png'), t.bob.token)).data; assert.equal(p.image, true);
    const pic = await fetch(`${t.base}/api/preview/image?url=${page('/ok.png')}`, { headers: { authorization: 'Bearer ' + t.bob.token } });
    assert.equal(pic.headers.get('content-type'), 'image/png'); assert.ok(Buffer.from(await pic.arrayBuffer()).equals(PNG));
    for (const x of ['/fake.png', '/huge.png']) assert.equal((await call(t.base, 'GET', '/preview/image?url=' + page(x), t.bob.token)).status, 422, x);
    for (const x of ['', 'javascript:alert(1)', 'data:image/png;base64,AAAA']) assert.equal((await call(t.base, 'GET', '/preview?url=' + page(x), t.bob.token)).data.image, false, x);
    assert.equal((await call(t.base, 'GET', '/preview/image?url=' + page('/ok.png'), null)).status, 401);
    const g = await call(t.base, 'GET', '/gifs?q=cat', t.bob.token); assert.deepEqual(g.data.results, [{ id: 'abc', title: 'Cat' }]); assert.match(seen, /api_key=sekret/); assert.doesNotMatch(JSON.stringify(g.data), /sekret|127\.0/);
    assert.equal((await fetch(`${t.base}/api/gifs/abc`, { headers: { authorization: 'Bearer ' + t.bob.token } })).status, 200); assert.equal((await call(t.base, 'GET', '/gifs/other', t.bob.token)).status, 404);
    assert.equal((await call(t.base, 'GET', '/config')).data.gifs, true); assert.doesNotMatch(JSON.stringify((await call(t.base, 'GET', '/config')).data), /sekret/);
    assert.equal((await call(off.base, 'GET', '/config')).data.gifs, false); assert.equal((await call(off.base, 'GET', '/gifs?q=cat', off.bob.token)).status, 404);
  } finally { await t.app.close(); await off.app.close(); site.close(); }
});

test('bot forms and suggestions: private to the person and the bot, validated, single use', async () => {
  const t = await setup();
  try {
    const bot = (await call(t.base, 'POST', '/bots', t.owner.token, { name: 'formbot' })).data; await call(t.base, 'POST', `/invites/${t.code}/join`, bot.token);
    const reg1 = await call(t.base, 'POST', `/bots/${bot.id}/commands`, t.owner.token, { name: 'ticket', options: [{ name: 'topic', type: 'string', autocomplete: true }] }); assert.equal(reg1.status, 201, JSON.stringify(reg1.data));
    assert.equal((await call(t.base, 'POST', `/bots/${bot.id}/commands`, t.owner.token, { name: 'x', options: [{ name: 'n', type: 'integer', autocomplete: true }] })).status, 400);
    const B = listen(t.app.port, bot.token), U = listen(t.app.port, t.bob.token), O = listen(t.app.port, t.owner.token); await new Promise((r) => setTimeout(r, 200));

    const sug = call(t.base, 'POST', `/channels/${t.chan}/autocomplete`, t.bob.token, { name: 'ticket', option: 'topic', value: 'bi' });
    const q = await B.waitFor((e) => e.kind === 'autocomplete'); assert.equal(q.value, 'bi');
    assert.equal((await call(t.base, 'POST', `/interactions/${q.id}/suggest`, t.owner.token, { choices: ['evil'] })).status, 404);
    await call(t.base, 'POST', `/interactions/${q.id}/suggest`, bot.token, { choices: ['billing'] }); assert.deepEqual((await sug).data.choices, ['billing']);
    const t0 = Date.now(); assert.deepEqual((await call(t.base, 'POST', `/channels/${t.chan}/autocomplete`, t.bob.token, { name: 'ticket', option: 'topic', value: '' })).data.choices, []); assert.ok(Date.now() - t0 < 4000, 'a silent bot cannot hang the person');

    const id = (await call(t.base, 'POST', `/channels/${t.chan}/commands`, t.bob.token, { name: 'ticket' })).data.id;
    const spec = { id: 'open', title: 'Open a ticket', fields: [{ id: 'what', label: 'What happened?', long: true, max: 20 }, { id: 'extra', label: 'Extra', required: false }] };
    assert.equal((await call(t.base, 'POST', `/interactions/${id}/form`, t.owner.token, spec)).status, 404, 'only the bot that was asked');
    assert.equal((await call(t.base, 'POST', `/interactions/${id}/form`, bot.token, { ...spec, fields: [] })).status, 400);
    assert.equal((await call(t.base, 'POST', `/interactions/${id}/form`, bot.token, spec)).status, 200);
    assert.equal((await call(t.base, 'POST', `/interactions/${id}/form`, bot.token, spec)).status, 404, 'one answer per interaction');
    const f = await U.waitFor((e) => e.type === 'interaction.form'); assert.equal(f.bot, 'formbot'); assert.equal(O.events.some((e) => e.type === 'interaction.form'), false);
    const send = (tok: string, values: unknown) => call(t.base, 'POST', `/forms/${f.id}`, tok, { values });
    assert.equal((await send(t.owner.token, { what: 'x' })).status, 404); assert.equal((await send(t.bob.token, {})).status, 400); assert.equal((await send(t.bob.token, { what: 'x'.repeat(21) })).status, 400);
    assert.equal((await send(t.bob.token, { what: 'it broke', sneaky: 'y' })).status, 202); assert.equal((await send(t.bob.token, { what: 'again' })).status, 404);
    const got = await B.waitFor((e) => e.kind === 'form'); assert.deepEqual(got.values, { what: 'it broke', extra: '' }); assert.equal(got.customId, 'open');
    assert.equal((await call(t.base, 'POST', `/interactions/${got.id}/reply`, bot.token, { content: 'thanks' })).status, 200); await U.waitFor((e) => e.type === 'interaction.reply' && e.content === 'thanks');
    for (const x of [B, U, O]) x.ws.close();
  } finally { await t.app.close(); }
});

test('app logins: full flow works, and every shortcut around it fails', async () => {
  const t = await setup();
  try {
    const mk = (b: object) => call(t.base, 'POST', '/oauth/apps', t.owner.token, b), R = 'https://app.example/cb?x=1';
    for (const u of ['http://app.example/cb', 'javascript:alert(1)', 'https://a.example/#f', 'https://u:p@a.example/', 'nope']) assert.equal((await mk({ name: 'Bad', redirectUris: [u] })).status, 400, u);
    assert.equal((await mk({ name: 'Converune Support', redirectUris: [R] })).status, 400, 'cannot pose as Converune');
    const app = (await mk({ name: 'Lighthouse', redirectUris: [R] })).data, other = (await mk({ name: 'Other', redirectUris: ['http://localhost:9/cb'] })).data;
    const verifier = randomBytes(32).toString('base64url'), challenge = createHash('sha256').update(verifier).digest('base64url');
    const base = { client_id: app.id, redirect_uri: R, response_type: 'code', scope: 'identify', state: 's&t', code_challenge: challenge, code_challenge_method: 'S256' };
    const ask = (o = {}) => call(t.base, 'POST', '/oauth/authorize', t.bob.token, { ...base, allow: true, ...o });
    for (const o of [{ redirect_uri: 'https://evil.example/cb' }, { redirect_uri: R + '&y' }, { client_id: 'x' }, { scope: 'messages' }, { scope: '' }, { scope: 'constructor' }, { code_challenge: undefined }, { code_challenge_method: 'plain' }, { response_type: 'token' }]) {
      const r = await ask(o); assert.equal(r.status, 400, JSON.stringify(o)); assert.equal(r.data.redirect, undefined);
    }
    assert.equal((await call(t.base, 'POST', '/oauth/authorize', null, { ...base, allow: true })).status, 401);
    const info = (await call(t.base, 'GET', '/oauth/authorize?' + new URLSearchParams(base), t.bob.token)).data; assert.equal(info.app, 'Lighthouse'); assert.equal(info.owner, 'q_owner'); assert.equal(info.host, 'app.example');
    const denied = new URL((await ask({ allow: 'yes' })).data.redirect); assert.equal(denied.searchParams.get('error'), 'access_denied'); assert.equal(denied.searchParams.get('code'), null);
    const newCode = async (o = {}) => { const u = new URL((await ask(o)).data.redirect); assert.equal(u.searchParams.get('state'), 's&t'); assert.equal(u.searchParams.get('x'), '1'); return u.searchParams.get('code')!; };
    const token = async (o: object) => { const r = await fetch(t.base + '/api/oauth/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: app.id, client_secret: app.secret, redirect_uri: R, code_verifier: verifier, ...o } as any) }); return { status: r.status, data: await r.json() as any }; };
    assert.equal((await token({ code: await newCode(), client_secret: 'wrong' })).status, 401);
    assert.equal((await token({ code: await newCode(), code_verifier: 'a'.repeat(43) })).data.error, 'invalid_grant');
    assert.equal((await token({ code: await newCode(), client_id: other.id, client_secret: other.secret })).data.error, 'invalid_grant', 'another app cannot redeem a stolen code');
    const code = await newCode(), ok = await token({ code }); assert.equal(ok.status, 200); assert.equal(ok.data.token_type, 'Bearer');
    assert.equal((await token({ code })).status, 400, 'codes work once');
    const at = ok.data.access_token; assert.equal((await call(t.base, 'GET', '/oauth/me', at)).data.username, 'q_bob');
    assert.equal((await call(t.base, 'GET', '/oauth/communities', at)).status, 403, 'scope not granted');
    for (const [m, p] of [['GET', '/me'], ['GET', '/communities'], ['GET', `/channels/${t.chan}/messages`], ['GET', '/oauth/apps'], ['POST', '/oauth/authorize']]) assert.equal((await call(t.base, m, p, at, m === 'POST' ? {} : undefined)).status, 401, `app token must not work on ${p}`);
    const ws = listen(t.app.port, at); await new Promise((r) => setTimeout(r, 200)); assert.equal(ws.events.some((e) => e.type === 'ready'), false); ws.ws.close();
    assert.equal((await call(t.base, 'GET', '/oauth/me', t.bob.token)).status, 401, 'a session is not an app token');
    const both = (await token({ code: await newCode({ scope: 'identify communities' }) })).data.access_token; assert.equal((await call(t.base, 'GET', '/oauth/communities', both)).data.communities[0].name, 'Q');
    assert.equal((await call(t.base, 'GET', '/oauth/apps', t.bob.token)).data.connected.length, 1); assert.doesNotMatch(JSON.stringify((await call(t.base, 'GET', '/oauth/apps', t.owner.token)).data), /cvs_|secret/);
    const late = await newCode(); await call(t.base, 'DELETE', `/oauth/apps/${app.id}/connection`, t.bob.token);
    for (const x of [at, both]) assert.equal((await call(t.base, 'GET', '/oauth/me', x)).status, 401, 'disconnect ends access'); assert.equal((await token({ code: late })).status, 400, 'and cancels unused codes');
    assert.equal((await call(t.base, 'DELETE', `/oauth/apps/${app.id}`, t.bob.token)).status, 404); assert.equal((await call(t.base, 'POST', `/oauth/apps/${app.id}/secret`, t.bob.token)).status, 404);
    const last = (await token({ code: await newCode() })).data.access_token; assert.equal((await call(t.base, 'DELETE', '/me', t.bob.token, { password: PW })).status, 200); assert.equal((await call(t.base, 'GET', '/oauth/me', last)).status, 401);
  } finally { await t.app.close(); }
});
