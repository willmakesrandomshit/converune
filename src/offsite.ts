// Daily encrypted off-site backup, run as its own process so a slow network can never stall the chat server.
//   DATA_DIR=… BACKUP_REPO=owner/private-repo node src/offsite.ts
// Database and uploads go into one archive, encrypted here with the password from the admin page, then attached to a release
// in a private GitHub repository through the `gh` command. Releases, not commits, so old copies are really deleted.
import { execFile } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { decryptFile, encryptFile, verifyBackup } from './backup-tools.ts';
import { defaultDbPath } from './lib.ts';

const exec = promisify(execFile);
const sha256 = async (file: string) => { const h = createHash('sha256'); for await (const c of createReadStream(file)) h.update(c as Buffer); return h.digest('hex'); };
export interface OffsiteStatus { ok: boolean; at: number; lastGood: number | null; message: string; bytes?: number }
export interface OffsiteOptions { dataDir: string; repo: string; gh?: string; keep?: number }
export const passwordFile = (dataDir: string) => join(dataDir, 'backup.pass');
export const statusFile = (dataDir: string) => join(dataDir, 'offsite-status.json');
export function readStatus(dataDir: string): OffsiteStatus | null { try { return JSON.parse(readFileSync(statusFile(dataDir), 'utf8')); } catch { return null; } }

async function make(o: OffsiteOptions): Promise<{ message: string; bytes: number }> {
  const gh = async (...args: string[]) => (await exec(o.gh ?? 'gh', args, { timeout: 600_000, maxBuffer: 4_000_000, env: { ...process.env, GH_PROMPT_DISABLED: '1' } })).stdout;
  const password = readFileSync(passwordFile(o.dataDir), 'utf8');
  // never send anything to a repository that other people could open
  if (JSON.parse(await gh('repo', 'view', o.repo, '--json', 'visibility')).visibility !== 'PRIVATE') throw new Error('the backup repository is not private');
  const tmp = mkdtempSync(join(o.dataDir, '.offsite-')); chmodSync(tmp, 0o700);
  try {
    const set = join(tmp, 'set'); mkdirSync(join(set, 'uploads'), { recursive: true });
    // database first: an upload added later is a harmless extra file, a missing one would be a broken picture
    const db = new DatabaseSync(defaultDbPath(o.dataDir), { readOnly: true });
    try { db.exec(`VACUUM INTO '${join(set, 'converune.db').replace(/'/g, "''")}'`); } finally { db.close(); }
    const v = verifyBackup(join(set, 'converune.db')); if (!v.ok) throw new Error('database check failed: ' + v.problems.join('; '));
    if (existsSync(join(o.dataDir, 'uploads'))) cpSync(join(o.dataDir, 'uploads'), join(set, 'uploads'), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-'), tar = join(tmp, 'set.tar.gz'), name = `converune-${stamp}.tar.gz.enc`, enc = join(tmp, name);
    writeFileSync(join(set, 'manifest.json'), JSON.stringify({ format: 1, createdAt: new Date().toISOString(), users: v.users, communities: v.communities, messages: v.messages, uploads: readdirSync(join(set, 'uploads')).length }));
    await exec('tar', ['-czf', tar, '-C', set, '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
    await encryptFile(tar, enc, password);
    await decryptFile(enc, join(tmp, 'check'), password); // prove this exact file opens before it leaves
    const digest = await sha256(enc); if (await sha256(join(tmp, 'check')) !== await sha256(tar)) throw new Error('the encrypted copy did not read back correctly');
    const tag = 'backup-' + stamp;
    await gh('release', 'create', tag, enc, '--repo', o.repo, '--title', tag, '--notes', 'Encrypted backup');
    const asset = JSON.parse(await gh('api', `repos/${o.repo}/releases/tags/${tag}`)).assets?.[0];
    if (asset?.size !== statSync(enc).size || (asset.digest && asset.digest !== 'sha256:' + digest)) throw new Error('GitHub did not store the whole file');
    const all = (JSON.parse(await gh('release', 'list', '--repo', o.repo, '--limit', '200', '--json', 'tagName')) as { tagName: string }[]).map((r) => r.tagName).filter((t) => t.startsWith('backup-')).sort();
    for (const old of all.slice(0, Math.max(0, all.length - (o.keep ?? 14)))) await gh('release', 'delete', old, '--repo', o.repo, '--yes', '--cleanup-tag');
    return { bytes: asset.size, message: `${v.users} accounts, ${v.messages} messages, ${readdirSync(join(set, 'uploads')).length} files` };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Copies made by hand before an update (`backups-manual/pre-*.db`, next to the data) go after 14 days too: the privacy policy says no backup is kept longer. Nothing else in there is touched. */
export function pruneManual(dataDir: string, days = 14): string[] {
  const dir = join(dataDir, '..', 'backups-manual'); if (!existsSync(dir)) return [];
  const old = readdirSync(dir).filter((f) => /^pre-[\w.-]+\.db$/.test(f) && statSync(join(dir, f)).isFile() && Date.now() - statSync(join(dir, f)).mtimeMs > days * 86400_000);
  for (const f of old) rmSync(join(dir, f)); return old;
}
export async function runOffsite(o: OffsiteOptions): Promise<OffsiteStatus> {
  pruneManual(o.dataDir);
  for (const x of readdirSync(o.dataDir)) if (x.startsWith('.offsite-') && Date.now() - statSync(join(o.dataDir, x)).mtimeMs > 3 * 3600_000) rmSync(join(o.dataDir, x), { recursive: true, force: true }); // left by a crash
  const before = readStatus(o.dataDir); let s: OffsiteStatus;
  if (!existsSync(passwordFile(o.dataDir))) s = { ok: false, at: Date.now(), lastGood: before?.lastGood ?? null, message: 'no backup password set yet' };
  else try { s = { ok: true, at: Date.now(), lastGood: Date.now(), ...await make(o) }; }
  catch (e) { s = { ok: false, at: Date.now(), lastGood: before?.lastGood ?? null, message: String((e as any).stderr || (e as Error).message).trim().split('\n').pop()!.slice(0, 200) }; }
  writeFileSync(statusFile(o.dataDir) + '.new', JSON.stringify(s), { mode: 0o600 }); renameSync(statusFile(o.dataDir) + '.new', statusFile(o.dataDir));
  return s;
}

if (import.meta.main) {
  const dataDir = process.env.DATA_DIR ?? 'data', repo = process.env.BACKUP_REPO ?? '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { console.error('set BACKUP_REPO to owner/name'); process.exit(2); }
  const s = await runOffsite({ dataDir, repo, gh: process.env.GH_PATH });
  console.log(new Date().toISOString(), s.ok ? 'ok' : 'FAILED', s.message); process.exit(s.ok ? 0 : 1);
}
