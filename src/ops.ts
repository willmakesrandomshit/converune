// Operator backup CLI.
//   node src/ops.ts check                        (are the settings in the environment right?)
//   node src/ops.ts backup <new-folder>          (database and uploaded files; the server may keep running)
//   node src/ops.ts verify <folder or backup.db>
//   node src/ops.ts restore <folder>             (stop the server first; env DB_PATH or DATA_DIR)
//   node src/ops.ts restore <backup.db>          (stop the server first; env DB_PATH or DATA_DIR)
//   node src/ops.ts unpack <file.tar.gz.enc> <new-folder>   (asks for the backup password, or env OFFSITE_PASSPHRASE)
//   node src/ops.ts decrypt <file.db.enc> <out.db>   (env OFFSITE_PASSPHRASE)
import { defaultDbPath } from './lib.ts';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { verifyBackup, restoreBackup, decryptFile, backupSet, verifySet, restoreSet, LEFT_OUT, type SetResult } from './backup-tools.ts';
import { readConfig } from './config.ts';

const [cmd, a, b] = process.argv.slice(2);
const usage = () => { console.error('usage: node src/ops.ts check | backup <new-folder> | verify <folder or backup.db> | restore <folder> | restore <backup.db> | unpack <file.tar.gz.enc> <folder> | decrypt <file.db.enc> <out.db>'); process.exit(2); };
if (!cmd || (!a && cmd !== 'check')) usage();
const dataDir = process.env.DATA_DIR || 'data', live = process.env.DB_PATH || defaultDbPath(dataDir), isSet = (x: string) => existsSync(x) && statSync(x).isDirectory();
const tell = (r: SetResult) => `${r.users} users, ${r.communities} communities, ${r.messages} messages, ${r.files} files` + (r.alreadyMissing ? ` (${r.alreadyMissing} files were already gone when it was made)` : '');
try {
  if (cmd === 'check') {
    const c = readConfig(process.env); for (const x of c.problems) console.log('wrong: ' + x); for (const x of c.advice) console.log('note: ' + x);
    console.log(c.problems.length ? 'The server would not start with these settings.' : 'The settings are fine.'); process.exit(c.problems.length ? 1 : 0);
  } else if (cmd === 'backup') {
    console.log(`ok: ${tell(await backupSet(live, dataDir, a))} in ${a}`);
    console.log(`Not included, because they hold keys for other services: ${LEFT_OUT.join(', ')}. The folder is not encrypted; keep it somewhere private.`);
  } else if (cmd === 'verify' && isSet(a)) {
    const r = await verifySet(a); console.log(r.ok ? `ok: ${tell(r)}, made ${r.createdAt}` : 'FAILED: ' + r.problems.join('; ')); process.exit(r.ok ? 0 : 1);
  } else if (cmd === 'restore' && isSet(a)) {
    const r = await restoreSet(a, live, dataDir); console.log(`restored ${tell(r.verified)}`); for (const x of r.movedAside) console.log('kept what was there: ' + x);
  } else if (cmd === 'verify') {
    const r = verifyBackup(a);
    console.log(r.ok ? `ok: ${r.users} users, ${r.communities} communities, ${r.messages} messages` : 'FAILED: ' + r.problems.join('; '));
    process.exit(r.ok ? 0 : 1);
  } else if (cmd === 'restore') {
    const dbPath = live, r = restoreBackup(a, dbPath);
    console.log(`restored ${dbPath} (${r.verified.users} users, ${r.verified.messages} messages)`);
    if (r.movedAside) console.log(`previous database kept at ${r.movedAside}`);
    console.log('This was the database only: uploaded files come from a folder made with `ops.ts backup`.');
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
