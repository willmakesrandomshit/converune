// Operator CLI. Usage: node src/cli.ts reset-code <username>  (a one-time code for someone locked out)  | node src/cli.ts official <owner username>  (creates the community every account starts in)  | node src/cli.ts make-admin|remove-admin <username>  |  grant-badge|revoke-badge <username> <verified|og>   (env: DB_PATH or DATA_DIR)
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
if (!['reset-code', 'official', 'make-admin', 'remove-admin', 'grant-badge', 'revoke-badge'].includes(cmd ?? '') || !username) {
  console.error('usage: node src/cli.ts reset-code <username> | official <owner username> | make-admin|remove-admin <username> | grant-badge|revoke-badge <username> <verified|og>');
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
if (cmd === 'official') {
  const owner = db.prepare('SELECT id FROM users WHERE username=? COLLATE NOCASE AND is_bot=0 AND deleted_at IS NULL').get(username) as { id: string } | undefined;
  if (!owner) { console.error(`no such user: ${username}`); process.exit(1); }
  if (db.prepare("SELECT 1 FROM kv WHERE k='official' AND v IN (SELECT id FROM communities)").get()) { console.error('there already is an official community'); process.exit(1); }
  const cid = randomUUID(), t = Date.now(), cats = { Start: randomUUID(), Chat: randomUUID(), Voice: randomUUID() };
  const channels: [string, string, keyof typeof cats, string, number][] = [
    ['lobby', 'text', 'Start', 'Everyone lands here. Say hi.', 3], ['news', 'announce', 'Start', 'What changed in Converune. Only the team posts here.', 0], ['help', 'text', 'Start', 'Stuck? Ask here.', 0],
    ['show-and-tell', 'text', 'Chat', 'Things you made, found or beat.', 3], ['find-a-server', 'text', 'Chat', 'Looking for people, or have a community to share? Invites are welcome here.', 30], ['ideas', 'forum', 'Chat', 'One post per idea. React to the ones you want.', 0],
    ['Hangout', 'voice', 'Voice', 'Drop in.', 0]];
  db.exec('BEGIN');
  const taken = db.prepare("SELECT 1 FROM communities WHERE vanity='converune'").get();
  db.prepare('INSERT INTO communities (id, name, owner_id, created_at, e2ee, public, description, vanity, automod) VALUES (?,?,?,?,0,1,?,?,?)').run(cid, 'Converune', owner.id, t, 'The official community. Everyone starts here.', taken ? null : 'converune', JSON.stringify({ maxMentions: 5, spam: true }));
  Object.entries(cats).forEach(([name, id], i) => db.prepare('INSERT INTO categories (id, community_id, name, position) VALUES (?,?,?,?)').run(id, cid, name, i));
  channels.forEach(([name, kind, cat, topic, slow], i) => db.prepare('INSERT INTO channels (id, community_id, name, created_at, kind, category_id, position, topic, slowmode) VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(), cid, name, t, kind, cats[cat], i, topic, slow));
  db.prepare("INSERT INTO members (community_id, user_id, role, joined_at) SELECT ?, id, CASE WHEN id=? THEN 'owner' ELSE 'member' END, ? FROM users WHERE is_bot=0 AND deleted_at IS NULL AND suspended=0 AND ephemeral=0").run(cid, owner.id, t);
  db.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('official', ?)").run(cid);
  db.exec('COMMIT');
  const n = (db.prepare('SELECT COUNT(*) AS n FROM members WHERE community_id=?').get(cid) as { n: number }).n;
  console.log(`official community created with ${n} member(s), owned by ${username}`); process.exit(0);
}
if (cmd.endsWith('badge')) {
  if (!['verified', 'og'].includes(badge ?? '')) { console.error('badge must be verified or og'); process.exit(2); }
  const u = db.prepare('SELECT id, badges FROM users WHERE username=? COLLATE NOCASE AND is_bot=0 AND deleted_at IS NULL').get(username) as { id: string; badges: string } | undefined;
  if (!u) { console.error(`no such user: ${username}`); process.exit(1); }
  const set = new Set(u.badges.split(',').filter(Boolean)); if (cmd === 'grant-badge') set.add(badge!); else set.delete(badge!);
  db.prepare('UPDATE users SET badges=? WHERE id=?').run([...set].join(','), u.id);
  console.log(`${username}: badges now [${[...set].join(', ')}]`); process.exit(0);
}
const r = db.prepare('UPDATE users SET is_admin=? WHERE username=? COLLATE NOCASE AND is_bot=0 AND deleted_at IS NULL').run(cmd === 'make-admin' ? 1 : 0, username);
if (!r.changes) { console.error(`no such user: ${username}`); process.exit(1); }
console.log(`${username}: platform admin ${cmd === 'make-admin' ? 'granted' : 'removed'}`);
