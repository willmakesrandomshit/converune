// Operator CLI. Usage: node src/cli.ts make-admin|remove-admin <username>  |  grant-badge|revoke-badge <username> <verified|og>   (env: DB_PATH or DATA_DIR)
import { defaultDbPath } from './lib.ts';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

const [cmd, username, badge] = process.argv.slice(2);
const path = process.env.DB_PATH ?? defaultDbPath(process.env.DATA_DIR ?? 'data');
if (!['make-admin', 'remove-admin', 'grant-badge', 'revoke-badge'].includes(cmd ?? '') || !username) {
  console.error('usage: node src/cli.ts make-admin|remove-admin <username> | grant-badge|revoke-badge <username> <verified|og>');
  process.exit(2);
}
const db = new DatabaseSync(path);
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
