// Backup verification, restore and encrypted off-site copies. Pure Node, no extra dependencies.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, constants, copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, openSync, readSync, closeSync, writeSync, renameSync, writeFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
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

// ---------- a whole server in one folder: the database, every uploaded file, and a list of both ----------
const SET = 'converune-set-1', FILE = /^[0-9a-f-]{36}$/;
/** Private files that stay behind on purpose. They hold keys for other services; the owner enters those again. */
export const LEFT_OUT = ['signin.json', 'giphy.key', 'turn.json', 'bridge-secret', 'backup.pass'];
interface Manifest { format: string; createdAt: string; database: string; files: Record<string, string>; alreadyMissing: string[] }
export interface SetResult { ok: boolean; problems: string[]; users: number; communities: number; messages: number; files: number; alreadyMissing: number; createdAt: string | null }

async function hashOf(file: string): Promise<string> { const h = createHash('sha256'); await pipeline(createReadStream(file), h); return h.digest('hex'); }
/** Files the database expects on disk. Older databases have no `backend` column. */
function expected(dbFile: string): { files: string[]; elsewhere: number } {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const cols = (db.prepare('PRAGMA table_info(attachments)').all() as { name: string }[]).map((c) => c.name), rows = db.prepare(`SELECT id, ${cols.includes('backend') ? 'backend' : 'NULL AS backend'} FROM attachments`).all() as { id: string; backend: string | null }[];
    return { files: rows.filter((r) => r.backend !== 'postgres').map((r) => r.id), elsewhere: rows.filter((r) => r.backend === 'postgres').length };
  } finally { db.close(); }
}

/** Copies a running or stopped server into `dest`, a new folder. Database first: a file added a moment later is a harmless extra, a missing one would be a broken picture. */
export async function backupSet(dbPath: string, dataDir: string, dest: string): Promise<SetResult> {
  if (existsSync(dest)) throw new Error('that folder already exists; choose a new one'); if (!existsSync(dbPath)) throw new Error('there is no database at ' + dbPath);
  const tmp = dest.replace(/\/+$/, '') + '.partial'; rmSync(tmp, { recursive: true, force: true }); mkdirSync(join(tmp, 'uploads'), { recursive: true, mode: 0o700 }); chmodSync(tmp, 0o700);
  try {
    const db = new DatabaseSync(dbPath, { readOnly: true }), copy = join(tmp, 'converune.db'); try { db.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`); } finally { db.close(); }
    const want = expected(copy); if (want.elsewhere) throw new Error(`${want.elsewhere} uploads are kept in PostgreSQL. This tool only copies files on disk; back up that database together with this one, see docs/DEPLOY.md`);
    const m: Manifest = { format: SET, createdAt: new Date().toISOString(), database: await hashOf(copy), files: {}, alreadyMissing: [] };
    for (const id of want.files) { const from = join(dataDir, 'uploads', id), to = join(tmp, 'uploads', id); if (!FILE.test(id) || !existsSync(from)) { m.alreadyMissing.push(id); continue; } try { copyFileSync(from, to, constants.COPYFILE_FICLONE); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; m.alreadyMissing.push(id); continue; } /* deleted this very moment */ m.files[id] = await hashOf(to); }
    writeFileSync(join(tmp, 'manifest.json'), JSON.stringify(m, null, 1)); const r = await verifySet(tmp); if (!r.ok) throw new Error('the copy did not pass its own check: ' + r.problems.join('; '));
    renameSync(tmp, dest); return r;
  } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e; }
}
/** Every byte against the list, and the list against the database. */
export async function verifySet(dir: string): Promise<SetResult> {
  const v = verifyBackup(join(dir, 'converune.db')), problems = [...v.problems], out: SetResult = { ok: false, problems, users: v.users, communities: v.communities, messages: v.messages, files: 0, alreadyMissing: 0, createdAt: null };
  let m: Manifest; try { m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')); if (m.format !== SET || typeof m.files !== 'object' || !Array.isArray(m.alreadyMissing)) throw 0; } catch { problems.push('manifest.json is missing or not from this tool'); return out; }
  out.createdAt = m.createdAt; out.alreadyMissing = m.alreadyMissing.length; if (!v.ok) return out;
  if (await hashOf(join(dir, 'converune.db')) !== m.database) problems.push('the database is not the one that was backed up');
  for (const [id, hash] of Object.entries(m.files)) { const f = join(dir, 'uploads', id); if (!FILE.test(id)) problems.push('a file has a name that cannot be right'); else if (!existsSync(f)) problems.push(`file ${id} is missing`); else if (await hashOf(f) !== hash) problems.push(`file ${id} is damaged`); else out.files++; }
  const listed = new Set([...Object.keys(m.files), ...m.alreadyMissing]); for (const id of expected(join(dir, 'converune.db')).files) if (!listed.has(id)) problems.push(`the database expects file ${id}, which is not in this backup`);
  if (problems.length > 10) problems.splice(10, problems.length, `and ${problems.length - 10} more`); out.ok = !problems.length; return out;
}
/** Puts a set in place. What was there is moved aside, never deleted. The server must be stopped. */
export async function restoreSet(dir: string, dbPath: string, dataDir: string): Promise<{ verified: SetResult; movedAside: string[] }> {
  const verified = await verifySet(dir); if (!verified.ok) throw new Error('backup failed verification: ' + verified.problems.join('; ')); if (databaseInUse(dbPath)) throw new Error('database is in use; stop the server before restoring');
  const uploads = join(dataDir, 'uploads'), fresh = uploads + '.restoring', movedAside: string[] = []; rmSync(fresh, { recursive: true, force: true }); mkdirSync(fresh, { recursive: true, mode: 0o700 });
  try { for (const id of readdirSync(join(dir, 'uploads'))) if (FILE.test(id)) copyFileSync(join(dir, 'uploads', id), join(fresh, id), constants.COPYFILE_FICLONE); } catch (e) { rmSync(fresh, { recursive: true, force: true }); throw e; } // nothing has changed yet
  const r = restoreBackup(join(dir, 'converune.db'), dbPath); if (r.movedAside) movedAside.push(r.movedAside);
  if (existsSync(uploads)) { const old = `${uploads}.pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`; renameSync(uploads, old); movedAside.push(old); } renameSync(fresh, uploads);
  return { verified, movedAside };
}
