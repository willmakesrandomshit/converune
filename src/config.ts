// Reads the settings from the environment and says in plain words what is wrong with them, before anything is opened.
// A wrong setting stops the start: carrying on with a default nobody asked for is how a server ends up less private than its owner thinks.
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { defaultDbPath } from './lib.ts';
import type { AppOptions } from './server.ts';

type Env = Record<string, string | undefined>;
export interface Config { options: AppOptions; dataDir: string; /** Reasons not to start. */ problems: string[]; /** Works, but probably not what was meant. */ advice: string[] }
/** Names only, never values: some of these are secrets. */
export const SETTINGS = ['PORT', 'HOST', 'DATA_DIR', 'DB_PATH', 'BACKUP_DIR', 'OFFSITE_DIR', 'OFFSITE_PASSPHRASE', 'PUBLIC_URL', 'BASE_PATH', 'LEGACY_BASE_PATH', 'MOVED_FROM', 'TRUST_PROXY', 'REGISTRATION', 'ICE_SERVERS', 'PASSKEY_ORIGIN', 'PUSH_SUBJECT', 'GIPHY_API_KEY', 'UPLOAD_BACKEND', 'SFU_IP', 'SFU_PORT', 'SFU_ANNOUNCED_ADDRESS', 'SFU_STAGE_CAP', 'PICTURE_CAP_GB'] as const;

export function readConfig(env: Env): Config {
  const problems: string[] = [], advice: string[] = [], dataDir = env.DATA_DIR || 'data';
  const number = (name: string, fallback: number, min: number, max: number) => { const v = env[name]; if (v === undefined || v === '') return fallback; const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) { problems.push(`${name} must be a whole number from ${min} to ${max}`); return fallback; } return n; };
  const address = (name: string, path: boolean) => { const v = env[name]; if (!v) return undefined; try { const u = new URL(v); if (!['http:', 'https:'].includes(u.protocol) || u.username || u.search || u.hash || (!path && u.pathname !== '/')) throw 0; if (u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) advice.push(`${name} starts with http://. Browsers only allow encryption, calls and notifications over https://`); } catch { problems.push(`${name} must be a full address such as https://chat.example.org${path ? '/converune' : ', without a path'}`); } return v; };
  const oneOf = (name: string, allowed: string[]) => { const v = env[name]; if (v && !allowed.includes(v)) problems.push(`${name} must be ${allowed.join(' or ')}`); return v; };

  const port = number('PORT', 8080, 0, 65535), host = env.HOST || '127.0.0.1', base = env.BASE_PATH ?? '';
  if (base && !/^(\/[A-Za-z0-9._~-]+)+\/?$/.test(base)) problems.push('BASE_PATH must look like /chat, or be left out');
  const publicUrl = address('PUBLIC_URL', true), movedFrom = address('MOVED_FROM', true), passkeyOrigin = address('PASSKEY_ORIGIN', false);
  if (movedFrom && !publicUrl) problems.push('MOVED_FROM needs PUBLIC_URL, the address people are sent on to');
  let iceServers: unknown[] | undefined; if (env.ICE_SERVERS) try { const v = JSON.parse(env.ICE_SERVERS); if (!Array.isArray(v) || v.some((x) => !x || typeof x !== 'object' || !x.urls)) throw 0; iceServers = v; } catch { problems.push('ICE_SERVERS must be a JSON list such as [{"urls":"turn:turn.example.org:3478","username":"…","credential":"…"}]'); }
  const registration = oneOf('REGISTRATION', ['open', 'closed']) === 'closed' ? 'closed' : 'open', uploads = oneOf('UPLOAD_BACKEND', ['files', 'postgres']); oneOf('TRUST_PROXY', ['0', '1']);
  if (!!env.OFFSITE_DIR !== !!env.OFFSITE_PASSPHRASE) problems.push('OFFSITE_DIR and OFFSITE_PASSPHRASE belong together: set both or neither'); else if (env.OFFSITE_PASSPHRASE && env.OFFSITE_PASSPHRASE.length < 12) problems.push('OFFSITE_PASSPHRASE must be at least 12 characters');
  const media = env.SFU_IP ? { ip: env.SFU_IP, port: number('SFU_PORT', 44444, 1, 65535), stageCap: number('SFU_STAGE_CAP', 8, 1, 1000), announcedAddress: env.SFU_ANNOUNCED_ADDRESS || undefined } : undefined;
  if (!media && (env.SFU_PORT || env.SFU_ANNOUNCED_ADDRESS)) advice.push('SFU_PORT and SFU_ANNOUNCED_ADDRESS do nothing without SFU_IP');
  if (media) advice.push('SFU_IP is set: whoever runs this server can hear and see calls. Tell your members');

  // the folder has to be writable; if it does not exist yet, the nearest one that does
  let at = resolve(dataDir); if (existsSync(at) && !statSync(at).isDirectory()) problems.push('DATA_DIR is a file, not a folder'); else { while (!existsSync(at) && dirname(at) !== at) at = dirname(at); try { accessSync(at, constants.W_OK | constants.X_OK); } catch { problems.push('DATA_DIR cannot be written to by this user'); } }
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && env.TRUST_PROXY === '1') advice.push('HOST accepts connections from other machines and TRUST_PROXY=1 believes the address they claim. Make sure only your proxy can reach this port, or limits can be dodged');
  if (publicUrl?.startsWith('https:') && env.TRUST_PROXY !== '1') advice.push('PUBLIC_URL is set without TRUST_PROXY=1. Behind a proxy everybody then shares one address, and one person can use up the limits for all');
  const known = new Set<string>(SETTINGS); for (const name of Object.keys(env)) if (/^(SFU|OFFSITE|PASSKEY|UPLOAD|ICE|GIPHY|REGISTRATION)_?/.test(name) && !known.has(name)) advice.push(`${name} is not a setting of Converune. A typing mistake?`);

  return { dataDir, problems, advice, options: { postgresUploads: uploads === 'postgres', pictureCapGb: number('PICTURE_CAP_GB', 100, 0, 100000), passkeyOrigin, media, port, host, dbPath: env.DB_PATH || defaultDbPath(dataDir), dataDir, backupDir: env.BACKUP_DIR || join(dataDir, 'backups'), offsiteDir: env.OFFSITE_DIR || undefined, offsitePassphrase: env.OFFSITE_PASSPHRASE || undefined,
    gifKey: env.GIPHY_API_KEY || undefined, publicUrl, movedFrom, legacyBasePath: env.LEGACY_BASE_PATH, basePath: base, trustProxy: env.TRUST_PROXY === '1', registration, iceServers } };
}
