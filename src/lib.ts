import { pbkdf2, randomBytes, scrypt, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { IncomingMessage } from 'node:http';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export class HttpError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(status: number, message: string, extra?: Record<string, unknown>) { super(message); this.status = status; this.extra = extra; }
}

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const now = () => Date.now();

const DUMMY = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');
/** Default database file: keep using the pre-rename `concord.db` if that is what an existing install has. */
export function defaultDbPath(dir: string): string {
  const next = join(dir, 'converune.db'), legacy = join(dir, 'concord.db');
  return !existsSync(next) && existsSync(legacy) ? legacy : next;
}

// The app turns a password into two halves with PBKDF2 (public/assets/vault.js). One proves who you are and is all the server gets;
// the other locks your saved messages and never leaves the browser. API clients may still send the password itself: it is derived here.
const DERIVED = /^d1:[A-Za-z0-9_-]{43}$/;
export const isDerived = (given: unknown) => typeof given === 'string' && DERIVED.test(given);
const derive = (username: string, pw: string): Promise<string> => new Promise((res, rej) => pbkdf2(pw.normalize('NFKC'), 'converune-password-v1:' + username.toLowerCase(), 600_000, 64, 'sha256', (e, k) => e ? rej(e) : res('d1:' + k.subarray(0, 32).toString('base64url'))));
const slow = (text: string, salt: Buffer): Promise<Buffer> => new Promise((res, rej) => scrypt(text, salt, 64, (e, k) => e ? rej(e) : res(k)));
export async function hashPassword(username: string, given: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt2$${salt.toString('base64')}$${(await slow(isDerived(given) ? given : await derive(username, given), salt)).toString('base64')}`;
}
/** 'legacy' means: this account's hash was made from the plain password, so a derived one cannot be checked against it. */
export async function verifyPassword(username: string, given: string, stored: string | null | undefined): Promise<boolean | 'legacy'> {
  const known = !!stored && /^scrypt2?\$/.test(stored), old = !known || stored!.startsWith('scrypt$'), [, s, h] = (known ? stored! : DUMMY).split('$');
  const k = await slow(old || isDerived(given) ? given : await derive(username, given), Buffer.from(s, 'base64'));
  if (timingSafeEqual(k, Buffer.from(h, 'base64')) && known) return true;
  return old && isDerived(given) ? 'legacy' : false;
}

/** Sliding-window limiter; keys are pruned opportunistically so memory stays bounded. */
export class Limiter {
  hits = new Map<string, number[]>();
  calls = 0;
  check(key: string, max: number, windowMs: number) {
    const t = now();
    if (++this.calls % 2000 === 0) for (const [k, v] of this.hits) if (!v.length || t - v[v.length - 1] > 3600_000) this.hits.delete(k);
    const arr = (this.hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (arr.length >= max) { this.hits.set(key, arr); throw new HttpError(429, 'rate limited'); }
    arr.push(t); this.hits.set(key, arr);
  }
  count(key: string, windowMs: number) { const t = now(); return (this.hits.get(key) ?? []).filter((x) => t - x < windowMs).length; }
  add(key: string) { const a = this.hits.get(key) ?? []; a.push(now()); this.hits.set(key, a); }
}

/** Client IP. Forwarding headers are honoured ONLY when the TCP peer is loopback (our reverse proxy / tunnel). */
/** Who shares a connection. With IPv6 one home has billions of addresses, so the first half of the address is what counts. */
export function network(ip: string): string {
  if (!ip.includes(':') || ip.startsWith('::ffff:')) return ip.replace('::ffff:', '');
  const [a = '', b = ''] = ip.split('::'), left = a.split(':').filter(Boolean), right = b.split(':').filter(Boolean), full = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return full.slice(0, 4).map((x) => x.toLowerCase().replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  const peer = req.socket.remoteAddress ?? 'unknown';
  if (trustProxy && (peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1')) {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf) return cf.trim();
    const xf = req.headers['x-forwarded-for'];
    if (typeof xf === 'string' && xf) return xf.split(',')[0].trim();
  }
  return peer;
}

export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []; let size = 0, over = false;
  // On overflow keep reading (and discarding, up to a hard cap) so the client receives a clean 413 instead of a reset connection.
  for await (const c of req) { size += c.length; if (size > limit) { over = true; chunks.length = 0; if (size > limit + 16 * 1024 * 1024) break; continue; } if (!over) chunks.push(c); }
  if (over) throw new HttpError(413, 'body too large');
  return Buffer.concat(chunks);
}

/** Identify an image by magic bytes. The client-declared content type is never trusted. SVG is deliberately unsupported. */
export function sniffImage(b: Buffer): string | null {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 6 && (b.subarray(0, 6).toString('latin1') === 'GIF87a' || b.subarray(0, 6).toString('latin1') === 'GIF89a')) return 'image/gif';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

const MP4_BRANDS = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4A ', 'M4B ', 'qt  ', 'dash']);
/** MP4 family, including iPhone videos (QuickTime) and Safari voice recordings. */
export const isMp4 = (b: Buffer) => b.length > 12 && b.toString('latin1', 4, 8) === 'ftyp' && MP4_BRANDS.has(b.toString('latin1', 8, 12));
export const isM4a = (b: Buffer) => isMp4(b) && b.toString('latin1', 8, 11) === 'M4A';

const DOCS: Record<string, [string, 'pdf' | 'zip' | 'text']> = {
  pdf: ['application/pdf', 'pdf'], txt: ['text/plain', 'text'], md: ['text/markdown', 'text'], csv: ['text/csv', 'text'], json: ['application/json', 'text'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'zip'], xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'zip'], pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'zip'],
  odt: ['application/vnd.oasis.opendocument.text', 'zip'], ods: ['application/vnd.oasis.opendocument.spreadsheet', 'zip'], odp: ['application/vnd.oasis.opendocument.presentation', 'zip'] };
/** Documents people may send: the ending has to be on the list and what is inside has to fit it. Office files with macros have other endings and are refused. */
export function sniffDoc(b: Buffer, name: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase(), d = ext && Object.hasOwn(DOCS, ext) ? DOCS[ext]! : null; if (!d || !b.length) return null;
  if (d[1] === 'pdf') return b.subarray(0, 1024).includes('%PDF-') ? d[0] : null;
  if (d[1] === 'zip') return b.toString('latin1', 0, 4) === 'PK\x03\x04' && !b.includes('vbaProject.bin') ? d[0] : null;
  if (b.includes(0)) return null; try { new TextDecoder('utf-8', { fatal: true }).decode(b); return d[0]; } catch { return null; }
}
export const isMedia = (mime: string) => /^(image|audio|video)\//.test(mime);

export function sniffAudio(b: Buffer): string | null {
  if (isM4a(b)) return 'audio/mp4';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WAVE') return 'audio/wav';
  if (b.length > 4 && b.subarray(0, 4).toString('latin1') === 'OggS') return 'audio/ogg';
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (b.length > 3 && (b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0))) return 'audio/mpeg';
  return null;
}

// ---- TOTP (RFC 6238, HMAC-SHA1, 30s, 6 digits) using only node:crypto ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function b32encode(buf: Buffer): string {
  let bits = 0, val = 0, out = '';
  for (const byte of buf) { val = (val << 8) | byte; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function b32decode(s: string): Buffer {
  let bits = 0, val = 0; const out: number[] = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(ch); if (i < 0) throw new Error('bad base32');
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export function totpAt(secret: string, step: number): string {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', b32decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
/** Returns the matching time step (for replay protection) or null. Accepts +-1 step of clock drift. */
export function totpVerify(secret: string, code: string, at = now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const cur = Math.floor(at / 30000);
  for (const s of [cur, cur - 1, cur + 1]) if (totpAt(secret, s) === code) return s;
  return null;
}
export const newTotpSecret = () => b32encode(randomBytes(20));
export const newRecoveryCode = () => { const r = randomBytes(10).toString('hex'); return `${r.slice(0, 5)}-${r.slice(5, 10)}-${r.slice(10, 15)}-${r.slice(15)}`; };
/** For the operator, when someone has lost both their password and their recovery code. Replaces the old code; nothing else changes until the new one is used. */
export const resetCode = (db: DatabaseSync, username: string): string | null => {
  const code = newRecoveryCode();
  return db.prepare('UPDATE users SET recovery_hash=? WHERE username=? COLLATE NOCASE AND is_bot=0 AND deleted_at IS NULL AND suspended=0').run(sha(code.replace(/-/g, '')), username).changes ? code : null;
};
