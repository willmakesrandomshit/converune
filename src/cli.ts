// Operator CLI. Usage: node src/cli.ts make-admin <username> | remove-admin <username>   (env: DB_PATH or DATA_DIR)
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

const [cmd, username] = process.argv.slice(2);
const path = process.env.DB_PATH ?? join(process.env.DATA_DIR ?? 'data', 'concord.db');
if (!['make-admin', 'remove-admin'].includes(cmd ?? '') || !username) {
  console.error('usage: node src/cli.ts make-admin|remove-admin <username>');
  process.exit(2);
}
const db = new DatabaseSync(path);
const r = db.prepare('UPDATE users SET is_admin=? WHERE username=? COLLATE NOCASE AND is_bot=0 AND deleted_at IS NULL').run(cmd === 'make-admin' ? 1 : 0, username);
if (!r.changes) { console.error(`no such user: ${username}`); process.exit(1); }
console.log(`${username}: platform admin ${cmd === 'make-admin' ? 'granted' : 'removed'}`);
