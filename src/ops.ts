// Operator backup CLI.
//   node src/ops.ts verify <backup.db>
//   node src/ops.ts restore <backup.db>          (stop the server first; env DB_PATH or DATA_DIR)
//   node src/ops.ts decrypt <file.db.enc> <out.db>   (env OFFSITE_PASSPHRASE)
import { defaultDbPath } from './lib.ts';
import { verifyBackup, restoreBackup, decryptFile } from './backup-tools.ts';

const [cmd, a, b] = process.argv.slice(2);
const usage = () => { console.error('usage: node src/ops.ts verify <backup.db> | restore <backup.db> | decrypt <file.db.enc> <out.db>'); process.exit(2); };
if (!cmd || !a) usage();
try {
  if (cmd === 'verify') {
    const r = verifyBackup(a);
    console.log(r.ok ? `ok: ${r.users} users, ${r.communities} communities, ${r.messages} messages` : 'FAILED: ' + r.problems.join('; '));
    process.exit(r.ok ? 0 : 1);
  } else if (cmd === 'restore') {
    const dbPath = process.env.DB_PATH ?? defaultDbPath(process.env.DATA_DIR ?? 'data');
    const r = restoreBackup(a, dbPath);
    console.log(`restored ${dbPath} (${r.verified.users} users, ${r.verified.messages} messages)`);
    if (r.movedAside) console.log(`previous database kept at ${r.movedAside}`);
  } else if (cmd === 'decrypt') {
    if (!b) usage();
    const pass = process.env.OFFSITE_PASSPHRASE;
    if (!pass) { console.error('set OFFSITE_PASSPHRASE'); process.exit(2); }
    await decryptFile(a, b, pass);
    console.log('decrypted to ' + b);
  } else usage();
} catch (e) { console.error('error: ' + (e as Error).message); process.exit(1); }
