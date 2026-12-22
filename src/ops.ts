// Operator backup CLI.
//   node src/ops.ts verify <backup.db>
//   node src/ops.ts restore <backup.db>          (stop the server first; env DB_PATH or DATA_DIR)
//   node src/ops.ts unpack <file.tar.gz.enc> <new-folder>   (asks for the backup password, or env OFFSITE_PASSPHRASE)
//   node src/ops.ts decrypt <file.db.enc> <out.db>   (env OFFSITE_PASSPHRASE)
import { defaultDbPath } from './lib.ts';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { verifyBackup, restoreBackup, decryptFile } from './backup-tools.ts';

const [cmd, a, b] = process.argv.slice(2);
const usage = () => { console.error('usage: node src/ops.ts verify <backup.db> | restore <backup.db> | unpack <file.tar.gz.enc> <folder> | decrypt <file.db.enc> <out.db>'); process.exit(2); };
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
  } else if (cmd === 'unpack') {
    if (!b) usage();
    if (existsSync(b)) throw new Error('that folder already exists; choose a new one');
    let pass = process.env.OFFSITE_PASSPHRASE ?? '';
    if (!pass) { // typed without echo, so it never reaches the screen or the shell history
      process.stdout.write('Backup password: '); process.stdin.setRawMode?.(true);
      for await (const chunk of process.stdin) { const t = String(chunk); if (t.includes('\u0003')) process.exit(130); if (/[\r\n]/.test(t)) { pass += t.split(/[\r\n]/)[0]; break; } if (t === '\u007f') pass = pass.slice(0, -1); else pass += t; }
      process.stdin.setRawMode?.(false); console.log('');
    }
    mkdirSync(b, { recursive: true, mode: 0o700 }); const tar = join(b, 'set.tar.gz');
    try { await decryptFile(a, tar, pass); execFileSync('tar', ['-xzf', tar, '-C', b]); } catch (e) { rmSync(b, { recursive: true, force: true }); throw e; }
    rmSync(tar, { force: true });
    const r = verifyBackup(join(b, 'converune.db')); if (!r.ok) throw new Error('database check failed: ' + r.problems.join('; '));
    console.log(`ok: ${r.users} users, ${r.communities} communities, ${r.messages} messages in ${b}`); process.exit(0);
  } else if (cmd === 'decrypt') {
    if (!b) usage();
    const pass = process.env.OFFSITE_PASSPHRASE;
    if (!pass) { console.error('set OFFSITE_PASSPHRASE'); process.exit(2); }
    await decryptFile(a, b, pass);
    console.log('decrypted to ' + b);
  } else usage();
} catch (e) { console.error('error: ' + (e as Error).message); process.exit(1); }
