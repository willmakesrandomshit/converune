import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { defaultDbPath } from '../src/lib.ts';
import { call, PW } from './helpers.ts';

test('defaultDbPath uses converune.db, but keeps an existing concord.db so upgrades never lose data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-'));
  try {
    assert.equal(defaultDbPath(dir), join(dir, 'converune.db'));
    writeFileSync(join(dir, 'concord.db'), '');
    assert.equal(defaultDbPath(dir), join(dir, 'concord.db'));
    writeFileSync(join(dir, 'converune.db'), '');
    assert.equal(defaultDbPath(dir), join(dir, 'converune.db'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('legacy /concord prefix redirects to /converune, preserving path and query, without following', async () => {
  const app = await createApp({ basePath: '/converune', legacyBasePath: '/concord', rateLimit: false });
  try {
    const o = `http://localhost:${app.port}`;
    const page = await fetch(`${o}/concord/app?x=1`, { headers: { accept: 'text/html' }, redirect: 'manual' });
    const html = await page.text();
    assert.equal(page.status, 200); assert.match(html, /Concord is now Converune/); assert.ok(html.includes('href="/converune/app?x=1"') && !html.includes('%'), 'links to the new address');
    assert.equal((await fetch(`${o}/concord/assets/app.css`, { redirect: 'manual' })).status, 301);
    const get = await fetch(`${o}/concord/app?x=1`, { redirect: 'manual' });
    assert.equal(get.status, 301); assert.equal(get.headers.get('location'), '/converune/app?x=1');
    const post = await fetch(`${o}/concord/api/login`, { method: 'POST', redirect: 'manual' });
    assert.equal(post.status, 308); assert.equal(post.headers.get('location'), '/converune/api/login');
    assert.equal((await fetch(`${o}/converune/`)).status, 200);
  } finally { await app.close(); }
});

test('website pages are served under the base path with nav, footer and no leftover placeholders or old name', async () => {
  const app = await createApp({ basePath: '/converune', rateLimit: false });
  try {
    const o = `http://localhost:${app.port}/converune`;
    for (const p of ['', '/compare', '/docs', '/security', '/roadmap', '/changelog', '/contribute', '/download', '/brand']) {
      const r = await fetch(o + p); assert.equal(r.status, 200, p);
      const t = await r.text();
      assert.ok(!t.includes('%BASE%') && !t.includes('%NAV%') && !t.includes('%FOOT%'), 'unreplaced placeholder on ' + p);
      assert.ok(t.includes('/converune/'), p); assert.ok(!/concord/i.test(t.replace(/\/concord\b/g, '').replace(/LEGACY_BASE_PATH[^<]*/g, '')) || p === '/docs' || p === '/changelog', 'old name on ' + p);
      assert.ok(!/ style="/.test(t), 'inline style blocked by CSP on ' + p);
    }
    assert.equal((await fetch(o + '/nope')).status, 404);
    assert.equal((await fetch(o + '/_nav')).status, 404, 'partials are not pages');
    const m = await (await fetch(o + '/manifest.webmanifest')).json() as any; assert.equal(m.start_url, '/converune/app');
    assert.match(await (await fetch(o + '/robots.txt')).text(), /Sitemap: https:\/\/localhost:\d+\/converune\/sitemap\.xml/);
    assert.equal((await fetch(o + '/assets/brand/mark.svg')).status, 200);
  } finally { await app.close(); }
});

test('a shared link shows the picture: every page names it with a full address, and it is served as a JPEG that chat apps accept', async () => {
  const app = await createApp({ rateLimit: false }), o = `http://localhost:${app.port}`;
  try {
    for (const p of ['/', '/app', '/i/any-invite', '/badges', '/docs', '/changelog', '/safety']) { const t = await (await fetch(o + p)).text(); assert.match(t, /property="og:image" content="https?:\/\/[^"]+\/assets\/brand\/share\.jpg"/, p); }
    const home = await (await fetch(o + '/')).text(); assert.match(home, /<img src="[^"]*\/assets\/img\/scene\.webp(?:\?v=\w+)?"/, 'the painting is on the front page'); const art = await fetch(o + '/assets/img/scene.webp'); assert.equal(art.status, 200); assert.equal(art.headers.get('content-type'), 'image/webp');
    const r = await fetch(o + '/assets/brand/share.jpg'), b = Buffer.from(await r.arrayBuffer()); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(b.readUInt16BE(0), 0xffd8); assert.ok(b.length < 600_000, 'small enough for WhatsApp');
  } finally { await app.close(); }
});

test('files: a new address whenever anything inside changes, kept for good at that address, and never at any other', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-files-')), pub = join(dir, 'public'); cpSync('public', pub, { recursive: true }); writeFileSync(join(pub, 'assets/zz-a.js'), "import { b } from './zz-b.js'; export const a = b;"); writeFileSync(join(pub, 'assets/zz-b.js'), "import { c } from './zz-c.js'; export const b = c;"); writeFileSync(join(pub, 'assets/zz-c.js'), "import { a } from './zz-a.js'; export const c = 1;"); writeFileSync(join(pub, 'site/zz.html'), '<script type="module" src="%BASE%/assets/zz-a.js"></script><img src="%BASE%/assets/img/scene.webp">');
  const app = await createApp({ rateLimit: false, publicDir: pub }), o = `http://localhost:${app.port}`, address = async () => (await (await fetch(o + '/zz')).text()).match(/zz-a\.js\?v=(\w+)/)![1]!;
  try {
    const v = await address(), r = await fetch(`${o}/assets/zz-a.js?v=${v}`); assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable'); assert.match(await r.text(), /zz-b\.js\?v=\w+/); assert.match(await (await fetch(o + '/zz')).text(), /scene\.webp\?v=\w+/);
    for (const q of ['', '?v=older']) assert.equal((await fetch(`${o}/assets/zz-a.js${q}`)).headers.get('cache-control'), 'no-cache', q); assert.equal((await fetch(o + '/')).headers.get('cache-control'), 'no-cache', 'pages are always asked for again');
    await new Promise((d) => setTimeout(d, 20)); writeFileSync(join(pub, 'assets/zz-c.js'), "import { a } from './zz-a.js'; export const c = 2;"); const next = await address(); assert.notEqual(next, v, 'a change three files deep gives the first one a new address'); assert.equal((await fetch(`${o}/assets/zz-a.js?v=${v}`)).headers.get('cache-control'), 'no-cache'); assert.equal(await address(), next);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a wrong address: a page for people, a short answer for programs, and never the address echoed back by the server', async () => {
  for (const basePath of ['', '/converune']) {
    const app = await createApp({ basePath, rateLimit: false }), o = `http://localhost:${app.port}${basePath}`, html = { accept: 'text/html,*/*' };
    try {
      for (const p of ['/nope', '/legal/nope', '/a/b/c', '/%3Cscript%3Ealert(1)%3C/script%3E', '/assets/none.js']) {
        const r = await fetch(o + p, { headers: html }), t = await r.text(); assert.equal(r.status, 404, p); assert.match(r.headers.get('content-type')!, /text\/html/); assert.match(t, /No trail leads here/); assert.ok(!/nope|alert\(1\)|%BASE%|%NAV%/.test(t), p); assert.ok(t.includes(`href="${basePath}/app"`)); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.match(r.headers.get('x-robots-tag')!, /noindex/);
      }
      const api = await fetch(o + '/api/nope', { headers: html }); assert.match(api.headers.get('content-type')!, /json/); const js = await fetch(o + '/nope'); assert.equal(js.status, 404); assert.deepEqual(await js.json(), { error: 'not found' });
      for (const p of ['/lost', '/lost.html', '/%20lost']) assert.equal((await fetch(o + p)).status, 404, p); assert.equal((await fetch(o + '/nope', { method: 'POST', headers: html })).headers.get('content-type')?.includes('json'), true);
    } finally { await app.close(); }
  }
});

test('demo accounts: only demo_ names may be ephemeral, and stale ones are deleted on the next start', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const dbPath = join(dir, 't.db');
  try {
    let app = await createApp({ dbPath, rateLimit: false }); let base = `http://localhost:${app.port}`;
    assert.equal((await call(base, 'POST', '/register', null, { username: 'demo_x1', password: PW })).status, 400, 'demo_ names require ephemeral');
    assert.equal((await call(base, 'POST', '/register', null, { username: 'regular', password: PW, ephemeral: true })).status, 400, 'ephemeral requires a demo_ name');
    assert.equal((await call(base, 'POST', '/register', null, { username: 'regular', password: PW })).status, 201);
    assert.equal((await call(base, 'POST', '/register', null, { username: 'demo_x1', password: PW, ephemeral: true })).status, 201);
    await app.close();
    const db = new DatabaseSync(dbPath); db.prepare('UPDATE users SET created_at = 1 WHERE ephemeral = 1').run(); db.close();
    app = await createApp({ dbPath, rateLimit: false }); base = `http://localhost:${app.port}`;
    assert.equal((await call(base, 'POST', '/login', null, { username: 'demo_x1', password: PW })).status, 401, 'stale demo account swept');
    assert.equal((await call(base, 'POST', '/login', null, { username: 'regular', password: PW })).status, 200, 'real account untouched');
    await app.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('badges: only the operator CLI grants them, users cannot give themselves one, and they show on /me and in member lists', async () => {
  const { execFileSync } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const dbPath = join(dir, 't.db');
  try {
    const app = await createApp({ dbPath, rateLimit: false }); const base = `http://localhost:${app.port}`;
    try {
    const a = (await call(base, 'POST', '/register', null, { username: 'badgey', password: PW })).data.token as string;
    assert.deepEqual((await call(base, 'GET', '/me', a)).data.user.badges, []);
    await call(base, 'PATCH', '/me', a, { badges: ['verified'] });
    assert.deepEqual((await call(base, 'GET', '/me', a)).data.user.badges, [], 'self-granting is ignored');
    const cli = (...args: string[]) => execFileSync(process.execPath, ['src/cli.ts', ...args], { env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf8' });
    assert.match(cli('grant-badge', 'BADGEY', 'verified'), /verified/); cli('grant-badge', 'badgey', 'og');
    assert.throws(() => cli('grant-badge', 'badgey', 'staff'), /Command failed/); assert.throws(() => cli('grant-badge', 'nobody', 'og'), /Command failed/);
    assert.deepEqual((await call(base, 'GET', '/me', a)).data.user.badges.sort(), ['og', 'verified']);
    const comm = (await call(base, 'POST', '/communities', a, { name: 'Badge Club', encrypted: false })).data; const c = comm.id;
    const members = (await call(base, 'GET', `/communities/${c}/members`, a)).data.members;
    assert.deepEqual(members[0].badges.sort(), ['og', 'verified']);
    const ch = comm.channels[0].id;
    const sent = await call(base, 'POST', `/channels/${ch}/messages`, a, { content: 'hi', nonce: 'n1' });
    assert.deepEqual(sent.data.badges.sort(), ['og', 'verified']);
    cli('revoke-badge', 'badgey', 'verified');
    assert.deepEqual((await call(base, 'GET', '/me', a)).data.user.badges, ['og']);
    } finally { await app.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the home page people count is public and leaves out bots, demo accounts and deleted accounts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-people-')), dbPath = join(dir, 't.db'), app = await createApp({ dbPath, rateLimit: false });
  try {
    const o = `http://localhost:${app.port}`, people = async () => (await fetch(o + '/api/people')).json();
    assert.deepEqual(await people(), { people: 0 });
    for (const username of ['annaperson', 'benperson', 'cleoperson', 'dinaperson']) await call(o, 'POST', '/register', null, { username, password: PW });
    assert.deepEqual(await people(), { people: 4 }, 'a total and nothing else');
    const db = new DatabaseSync(dbPath);
    db.exec("UPDATE users SET is_bot = 1 WHERE username = 'benperson'; UPDATE users SET ephemeral = 1 WHERE username = 'cleoperson'; UPDATE users SET deleted_at = 1 WHERE username = 'dinaperson'"); db.close();
    assert.deepEqual(await people(), { people: 1 });
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
