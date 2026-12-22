import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { runOffsite, readStatus } from '../src/offsite.ts';
import { call, reg, PNG } from './helpers.ts';

// A stand-in for the `gh` command that stores releases in a folder.
const FAKE = `#!/usr/bin/env node
const fs=require('fs'),path=require('path'),crypto=require('crypto'),root=process.env.FAKE_GH,a=process.argv.slice(2);
fs.appendFileSync(path.join(root,'calls'),a.join(' ')+'\\n');const rel=path.join(root,'rel');fs.mkdirSync(rel,{recursive:true});
if(fs.existsSync(path.join(root,'offline'))){console.error('error connecting to api.github.com');process.exit(1);}
if(a[0]==='repo')console.log(JSON.stringify({visibility:fs.existsSync(path.join(root,'public'))?'PUBLIC':'PRIVATE'}));
else if(a[1]==='create'){fs.mkdirSync(path.join(rel,a[2]));fs.copyFileSync(a[3],path.join(rel,a[2],path.basename(a[3])));}
else if(a[0]==='api'){const d=path.join(rel,a[1].split('/').pop()),f=path.join(d,fs.readdirSync(d)[0]),b=fs.readFileSync(f);console.log(JSON.stringify({assets:[{size:b.length-(fs.existsSync(path.join(root,'short'))?1:0),digest:'sha256:'+crypto.createHash('sha256').update(b).digest('hex')}]}));}
else if(a[1]==='list')console.log(JSON.stringify(fs.readdirSync(rel).map(tagName=>({tagName}))));
else if(a[1]==='delete')fs.rmSync(path.join(rel,a[2]),{recursive:true});
`;

test('off-site backups: a restored server signs people in and serves their pictures; nothing readable leaves, and failures are reported', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-off-')), dataDir = join(dir, 'data'), root = join(dir, 'gh'), gh = join(dir, 'fake-gh.cjs'); mkdirSync(dataDir); mkdirSync(root);
  writeFileSync(gh, FAKE); chmodSync(gh, 0o755); process.env.FAKE_GH = root;
  const PASS = 'correct horse battery staple', rel = () => readdirSync(join(root, 'rel')).sort(), go = (keep = 14) => runOffsite({ dataDir, repo: 'me/private', gh, keep });
  const app = await createApp({ dataDir, dbPath: join(dataDir, 'converune.db'), rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'backed_up'), cid = (await call(base, 'POST', '/communities', a.token, { name: 'Keep', encrypted: false })).data.id;
    const ch = (await call(base, 'GET', '/communities', a.token)).data.communities.find((c: any) => c.id === cid).channels[0].id;
    const up = await (await fetch(`${base}/api/channels/${ch}/attachments?name=p.png`, { method: 'POST', headers: { authorization: 'Bearer ' + a.token }, body: PNG })).json() as any;
    await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content: 'FINDME-plaintext', attachmentIds: [up.id] });
    writeFileSync(join(dataDir, 'giphy.key'), 'GIPHYSECRETKEY');

    assert.equal((await go()).ok, false); assert.equal(existsSync(join(root, 'calls')), false, 'without a password nothing is contacted');
    assert.equal((await call(base, 'PUT', '/admin/backup-password', a.token, { password: PASS })).status, 404, 'admins only');
    writeFileSync(join(dataDir, 'backup.pass'), PASS, { mode: 0o600 });
    const s = await go(); assert.equal(s.ok, true, s.message); assert.equal(readdirSync(dataDir).some((x) => x.startsWith('.offsite-')), false, 'temporary plaintext is removed');
    assert.doesNotMatch(readFileSync(join(root, 'calls'), 'utf8'), /correct horse/, 'the password is never a command argument');
    const enc = join(root, 'rel', rel()[0], readdirSync(join(root, 'rel', rel()[0]))[0]), raw = readFileSync(enc); for (const t of ['FINDME', 'backed_up', 'SQLite', 'GIPHYSECRET']) assert.equal(raw.includes(t), false, t);

    // restore with the operator command, start a server on it, use it
    const out = join(dir, 'restored'), unpack = (pass: string, to: string, file = enc) => spawnSync(process.execPath, ['src/ops.ts', 'unpack', file, to], { input: pass + '\n', encoding: 'utf8', env: { ...process.env, OFFSITE_PASSPHRASE: '' } });
    const bad = unpack('wrong password here!', join(dir, 'no')); assert.notEqual(bad.status, 0); assert.equal(existsSync(join(dir, 'no')), false);
    const flip = Buffer.from(raw); flip[flip.length >> 1] ^= 1; writeFileSync(join(dir, 'flip.enc'), flip); assert.notEqual(unpack(PASS, join(dir, 'no'), join(dir, 'flip.enc')).status, 0);
    const ok = unpack(PASS, out); assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /1 users/); assert.doesNotMatch(ok.stdout, /correct horse/);
    for (const x of ['giphy.key', 'backup.pass']) assert.equal(existsSync(join(out, x)), false, x + ' is not in the backup');
    const fresh = join(dir, 'fresh'); mkdirSync(fresh); execFileSync(process.execPath, ['src/ops.ts', 'restore', join(out, 'converune.db')], { env: { ...process.env, DATA_DIR: fresh } }); cpSync(join(out, 'uploads'), join(fresh, 'uploads'), { recursive: true });
    const app2 = await createApp({ dataDir: fresh, dbPath: join(fresh, 'converune.db'), rateLimit: false }), b2 = `http://localhost:${app2.port}`;
    try {
      assert.equal((await call(b2, 'GET', `/channels/${ch}/messages`, a.token)).data.messages.at(-1).content, 'FINDME-plaintext');
      assert.ok(Buffer.from(await (await fetch(`${b2}/api/files/${up.id}`, { headers: { authorization: 'Bearer ' + a.token } })).arrayBuffer()).equals(PNG));
    } finally { await app2.close(); }

    // keeps the newest few; refuses a public repository; reports an outage and a short upload without losing the last good time
    for (let i = 0; i < 3; i++) assert.equal((await go(2)).ok, true); assert.equal(rel().length, 2);
    const good = readStatus(dataDir)!.lastGood;
    writeFileSync(join(root, 'public'), ''); let n = rel().length; assert.match((await go()).message, /not private/); assert.equal(rel().length, n); rmSync(join(root, 'public'));
    writeFileSync(join(root, 'offline'), ''); assert.match((await go()).message, /error connecting/); rmSync(join(root, 'offline'));
    writeFileSync(join(root, 'short'), ''); assert.match((await go(2)).message, /whole file/); assert.equal(rel().length, 3, 'nothing old is deleted unless the new copy is good');
    assert.equal(readStatus(dataDir)!.lastGood, good); assert.equal(readdirSync(dataDir).some((x) => x.startsWith('.offsite-')), false); assert.equal(statSync(join(dataDir, 'offsite-status.json')).mode & 0o777, 0o600);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
