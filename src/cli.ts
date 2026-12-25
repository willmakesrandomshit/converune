// Operator CLI. Usage: node src/cli.ts reset-code <username>  (a one-time code for someone locked out)  | node src/cli.ts official <owner username>  (creates the community every account starts in)  | node src/cli.ts make-admin|remove-admin <username>  |  grant-badge|revoke-badge <username> <verified|og>   (env: DB_PATH or DATA_DIR)
import { GRANTABLE, OG_PEOPLE, PHASES, withBadge } from './badges.ts';
import { defaultDbPath, resetCode } from './lib.ts';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [cmd, username, badge] = process.argv.slice(2);
if (cmd === 'bridge-secret') { // lets a bot on this machine connect Discord channels; see src/bridge.ts
  const file = join(process.env.DATA_DIR ?? 'data', 'bridge-secret');
  if (existsSync(file)) { console.log('the bridge is already on'); process.exit(0); }
  writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }); console.log('bridge secret written to ' + file); process.exit(0);
}
const path = process.env.DB_PATH ?? defaultDbPath(process.env.DATA_DIR ?? 'data');
if (cmd === 'phase' && (PHASES as readonly string[]).includes(username ?? '') && existsSync(path)) { // which badge people get for being here now; the first time, everyone already here gets it, and the first 1,000 get OG
  const db = new DatabaseSync(path); db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE'); const first = !db.prepare("SELECT 1 FROM kv WHERE k='phase'").get(); db.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('phase', ?)").run(username!); let n = 0;
  if (first) for (const u of db.prepare('SELECT id, badges FROM users WHERE is_bot=0 AND deleted_at IS NULL AND ephemeral=0 ORDER BY created_at, rowid LIMIT ?').all(OG_PEOPLE) as { id: string; badges: string }[]) { db.prepare('UPDATE users SET badges=? WHERE id=?').run(withBadge(withBadge(u.badges, username!), 'og'), u.id); n++; }
  db.exec('COMMIT'); console.log(`phase is now ${username}` + (first ? `; ${n} people got their badges` : '')); process.exit(0);
}
if (!['reset-code', 'official', 'make-admin', 'remove-admin', 'grant-badge', 'revoke-badge', 'ban'].includes(cmd ?? '') || !username) {
  console.error('usage: node src/cli.ts reset-code <username> | official <owner username> | phase <early-alpha|alpha|beta> | make-admin|remove-admin|ban <username> | grant-badge|revoke-badge <username> <verified|bughunter|contributor|og>');
  process.exit(2);
}
if (cmd === 'reset-code' && !process.stdout.isTTY) { console.error('run this yourself in a terminal: the code opens the account, so it is never written to a file, a pipe or a log'); process.exit(2); }
if (cmd === 'reset-code' && !existsSync(path)) { console.error(`no database at ${path}: set DATA_DIR`); process.exit(1); }
const db = new DatabaseSync(path);
if (cmd === 'reset-code') {
  db.exec('PRAGMA busy_timeout=5000');
  const code = resetCode(db, username);
  if (!code) { console.error(`no such user: ${username}`); process.exit(1); }
  console.log(`\n  Code for ${username}:  ${code}\n\n  On the sign-in screen choose "Forgot password? Use a recovery code".\n  It works once. Any earlier recovery code has stopped working. Do not share it.\n`); process.exit(0);
}
if (cmd === 'ban') { // shut out for good, and out of sight: the name goes too, and everyone after them in the first 1,000 moves up a place. Restart the server to close open connections.
  db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
  const u = db.prepare('SELECT id, username, is_admin, og_no, badges FROM users WHERE username=? COLLATE NOCASE AND is_bot=0 AND deleted_at IS NULL').get(username) as { id: string; username: string; is_admin: number; og_no: number | null; badges: string } | undefined;
  if (!u || u.is_admin) { db.exec('ROLLBACK'); console.error(u ? 'that is an admin: use remove-admin first' : `no such user: ${username}`); process.exit(1); }
  const t = Date.now(), name = 'banned_' + randomBytes(4).toString('hex');
  db.prepare("INSERT OR REPLACE INTO bans (community_id, user_id, banned_by, reason, created_at) SELECT m.community_id, m.user_id, o.user_id, 'Banned from Converune', ? FROM members m JOIN communities c ON c.id=m.community_id AND c.kind='community' JOIN members o ON o.community_id=c.id AND o.role='owner' WHERE m.user_id=? AND m.role<>'owner'").run(t, u.id);
  db.prepare("DELETE FROM members WHERE user_id=? AND role<>'owner' AND community_id IN (SELECT id FROM communities WHERE kind='community')").run(u.id);
  db.prepare("UPDATE users SET suspended=1, username=?, display_name=NULL, bio=NULL, status=NULL, badges='', og_no=NULL WHERE id=?").run(name, u.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  if (u.og_no !== null) db.prepare('UPDATE users SET og_no=og_no-1 WHERE og_no>?').run(u.og_no);
  db.prepare('DELETE FROM relics WHERE user_id=?').run(u.id);
  db.prepare('INSERT INTO kv (k, v) VALUES (?, ?)').run('banned:' + u.id, JSON.stringify({ username: u.username, og: u.og_no, badges: u.badges, at: t }));
  db.exec('COMMIT'); console.log(`banned ${u.username}, now shown as ${name}`); process.exit(0);
}
if (cmd === 'official') {
  const owner = db.prepare('SELECT id FROM users WHERE username=? COLLATE NOCASE AND is_bot=0 AND deleted_at IS NULL').get(username) as { id: string } | undefined;
  if (!owner) { console.error(`no such user: ${username}`); process.exit(1); }
  if (db.prepare("SELECT 1 FROM kv WHERE k='official' AND v IN (SELECT id FROM communities)").get()) { console.error('there already is an official rune'); process.exit(1); }
  const cid = randomUUID(), t = Date.now(), cats = { Start: randomUUID(), Chat: randomUUID(), Voice: randomUUID() };
  const channels: [string, string, keyof typeof cats, string, number][] = [
    ['lobby', 'text', 'Start', 'Everyone lands here. Say hi.', 3], ['news', 'announce', 'Start', 'What changed in Converune. Only the team posts here.', 0], ['help', 'text', 'Start', 'Stuck? Ask here.', 0],
    ['show-and-tell', 'text', 'Chat', 'Things you made, found or beat.', 3], ['find-a-rune', 'text', 'Chat', 'Looking for people, or have a rune to share? Invites are welcome here.', 30], ['ideas', 'forum', 'Chat', 'One post per idea. React to the ones you want.', 0],
    ['Hangout', 'voice', 'Voice', 'Drop in.', 0]];
  db.exec('BEGIN');
  const taken = db.prepare("SELECT 1 FROM communities WHERE vanity='converune'").get();
  db.prepare('INSERT INTO communities (id, name, owner_id, created_at, e2ee, public, description, vanity, automod) VALUES (?,?,?,?,0,1,?,?,?)').run(cid, 'Converune', owner.id, t, 'The official rune. Everyone starts here.', taken ? null : 'converune', JSON.stringify({ maxMentions: 5, spam: true }));
  Object.entries(cats).forEach(([name, id], i) => db.prepare('INSERT INTO categories (id, community_id, name, position) VALUES (?,?,?,?)').run(id, cid, name, i));
  channels.forEach(([name, kind, cat, topic, slow], i) => db.prepare('INSERT INTO channels (id, community_id, name, created_at, kind, category_id, position, topic, slowmode) VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(), cid, name, t, kind, cats[cat], i, topic, slow));
  db.prepare("INSERT INTO members (community_id, user_id, role, joined_at) SELECT ?, id, CASE WHEN id=? THEN 'owner' ELSE 'member' END, ? FROM users WHERE is_bot=0 AND deleted_at IS NULL AND suspended=0 AND ephemeral=0").run(cid, owner.id, t);
  db.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('official', ?)").run(cid);
  db.exec('COMMIT');
  const n = (db.prepare('SELECT COUNT(*) AS n FROM members WHERE community_id=?').get(cid) as { n: number }).n;
  console.log(`official rune created with ${n} member(s), owned by ${username}`); process.exit(0);
}
if (cmd.endsWith('badge')) {
  if (!(GRANTABLE as readonly string[]).includes(badge ?? '')) { console.error('badge must be one of: ' + GRANTABLE.join(', ')); process.exit(2); }
  const u = db.prepare('SELECT id, badges FROM users WHERE username=? COLLATE NOCASE AND is_bot=0 AND deleted_at IS NULL').get(username) as { id: string; badges: string } | undefined;
  if (!u) { console.error(`no such user: ${username}`); process.exit(1); }
  const next = withBadge(u.badges, badge!, cmd === 'grant-badge');
  db.prepare('UPDATE users SET badges=? WHERE id=?').run(next, u.id);
  console.log(`${username}: badges now [${next.split(',').filter(Boolean).join(', ')}]`); process.exit(0);
}
const r = db.prepare('UPDATE users SET is_admin=? WHERE username=? COLLATE NOCASE AND is_bot=0 AND deleted_at IS NULL').run(cmd === 'make-admin' ? 1 : 0, username);
if (!r.changes) { console.error(`no such user: ${username}`); process.exit(1); }
console.log(`${username}: platform admin ${cmd === 'make-admin' ? 'granted' : 'removed'}`);
