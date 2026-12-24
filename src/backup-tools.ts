// Backup verification, restore and encrypted off-site copies. Pure Node, no extra dependencies.
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, openSync, readSync, closeSync, writeSync, renameSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('CVBK1');
const HEADER = MAGIC.length + 16 + 12; // magic + salt + iv
const TAG = 16;

export interface VerifyResult { ok: boolean; problems: string[]; users: number; communities: number; messages: number }

/** Open a backup read-only, run SQLite's integrity check and confirm the core tables exist. */
export function verifyBackup(file: string): VerifyResult {
  const problems: string[] = [];
  const out: VerifyResult = { ok: false, problems, users: 0, communities: 0, messages: 0 };
  if (!existsSync(file)) { problems.push('file does not exist'); return out; }
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const ic = db.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
    if (ic.length !== 1 || ic[0].integrity_check !== 'ok') problems.push('integrity_check: ' + ic.map((r) => r.integrity_check).slice(0, 3).join('; '));
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name));
    for (const t of ['users', 'communities', 'messages']) if (!tables.has(t)) problems.push(`missing table: ${t}`);
    const count = (t: string) => tables.has(t) ? Number((db!.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n) : 0;
    out.users = count('users'); out.communities = count('communities'); out.messages = count('messages');
  } catch (e) { problems.push('cannot open: ' + (e as Error).message); }
  finally { try { db?.close(); } catch { /* ignore */ } }
  out.ok = problems.length === 0;
  return out;
}

/**
 * True when any other connection has the database open, even an idle one. In WAL mode an idle server holds no
 * write lock, so BEGIN EXCLUSIVE would succeed; leaving WAL mode needs every other connection gone, so it is the
 * reliable probe. On success it also folds the write-ahead log into the main file (the server re-enables WAL on start).
 */
export function databaseInUse(dbPath: string): boolean {
  if (!existsSync(dbPath)) return false;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA busy_timeout=0');
    const mode = (db.prepare('PRAGMA journal_mode=DELETE').get() as { journal_mode: string }).journal_mode;
    return mode !== 'delete';
  } catch (e) {
    // Only a corrupt or non-database file is safe to replace; anything else (busy, permissions) counts as in use.
    const code = (e as { errcode?: number }).errcode ?? 0;
    return ![11, 26].includes(code & 0xff);
  } finally { try { db?.close(); } catch { /* ignore */ } }
}

/**
 * Replace `dbPath` with a verified backup. The current database is first moved aside to
 * `<dbPath>.pre-restore-<time>` so a restore is itself reversible. Refuses if the server is running.
 */
export function restoreBackup(backup: string, dbPath: string): { movedAside: string | null; verified: VerifyResult } {
  const verified = verifyBackup(backup);
  if (!verified.ok) throw new Error('backup failed verification: ' + verified.problems.join('; '));
  if (databaseInUse(dbPath)) throw new Error('database is in use; stop the server before restoring');
  let movedAside: string | null = null;
  if (existsSync(dbPath)) {
    movedAside = `${dbPath}.pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    renameSync(dbPath, movedAside);
    // keep any leftover log with the database it belongs to; it may hold the newest writes
    for (const ext of ['-wal', '-shm']) if (existsSync(dbPath + ext)) renameSync(dbPath + ext, movedAside + ext);
  }
  mkdirSync(dirname(dbPath), { recursive: true });
  const tmp = dbPath + '.restoring';
  copyFileSync(backup, tmp);
  renameSync(tmp, dbPath);
  const after = verifyBackup(dbPath);
  if (!after.ok) throw new Error('restored database failed verification: ' + after.problems.join('; '));
  return { movedAside, verified };
}

/** Encrypt a file with AES-256-GCM, key derived from a passphrase with scrypt. Streams, so large databases are fine. */
export async function encryptFile(src: string, dest: string, passphrase: string): Promise<void> {
  if (passphrase.length < 12) throw new Error('off-site passphrase must be at least 12 characters');
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const tmp = dest + '.partial';
  const fd = openSync(tmp, 'w');
  try {
    writeSync(fd, Buffer.concat([MAGIC, salt, iv]));
  } finally { closeSync(fd); }
  const out = createWriteStream(tmp, { flags: 'a' });
  await pipeline(createReadStream(src), cipher, out);
  const fd2 = openSync(tmp, 'a');
  try { writeSync(fd2, cipher.getAuthTag()); } finally { closeSync(fd2); }
  renameSync(tmp, dest);
}

export async function decryptFile(src: string, dest: string, passphrase: string): Promise<void> {
  const size = statSync(src).size;
  if (size < HEADER + TAG) throw new Error('not a Converune off-site backup');
  const head = Buffer.alloc(HEADER), tag = Buffer.alloc(TAG);
  const fd = openSync(src, 'r');
  try { readSync(fd, head, 0, HEADER, 0); readSync(fd, tag, 0, TAG, size - TAG); } finally { closeSync(fd); }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('not a Converune off-site backup');
  const key = scryptSync(passphrase, head.subarray(MAGIC.length, MAGIC.length + 16), 32);
  const decipher = createDecipheriv('aes-256-gcm', key, head.subarray(MAGIC.length + 16));
  decipher.setAuthTag(tag);
  const tmp = dest + '.partial';
  try {
    await pipeline(createReadStream(src, { start: HEADER, end: size - TAG - 1 }), decipher, createWriteStream(tmp));
  } catch (e) { rmSync(tmp, { force: true }); throw new Error('decryption failed (wrong passphrase or corrupted file)'); }
  renameSync(tmp, dest);
}

const isBackup = (x: string) => (x.startsWith('converune-') || x.startsWith('concord-')) && x.endsWith('.db');

/** Which local backups may go. Every restart makes one, so counting alone would let a busy day push out all the days before it: the newest few stay, and the last one of each day for two weeks. */
export function outdated(files: string[], now = Date.now(), newest = 8, days = 14): string[] {
  const all = files.filter(isBackup).sort((a, b) => (when(a) < when(b) ? 1 : -1)), seen = new Set<string>();
  return all.filter((f, i) => { const day = when(f).slice(0, 10), last = !seen.has(day); seen.add(day); const old = now - Date.parse(day + 'T23:59:59Z') > days * 86400_000; return i >= newest && (old || !last); });
}
const when = (f: string) => /\d{4}-\d\d-\d\dT[\d-]+Z?/.exec(f)?.[0] ?? '';

/** Copy the newest local backup to `offsiteDir` encrypted, then keep only the newest `keep` copies there. */
export async function offsiteCopy(backupDir: string, offsiteDir: string, passphrase: string, keep = 30): Promise<string | null> {
  const newest = readdirSync(backupDir).filter(isBackup).sort().pop();
  if (!newest) return null;
  mkdirSync(offsiteDir, { recursive: true });
  const dest = join(offsiteDir, basename(newest) + '.enc');
  if (!existsSync(dest)) await encryptFile(join(backupDir, newest), dest, passphrase);
  const files = readdirSync(offsiteDir).filter((x) => isBackup(x.replace(/\.enc$/, '')) && x.endsWith('.enc')).sort();
  for (const old of files.slice(0, Math.max(0, files.length - keep))) rmSync(join(offsiteDir, old), { force: true });
  return dest;
}
