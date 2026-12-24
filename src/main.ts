import { defaultDbPath } from './lib.ts';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from './server.ts';

// All configuration comes from environment variables; nothing secret is read or logged.
const dataDir = process.env.DATA_DIR ?? 'data';
mkdirSync(dataDir, { recursive: true });
let iceServers: unknown[] | undefined;
if (process.env.ICE_SERVERS) {
  try { iceServers = JSON.parse(process.env.ICE_SERVERS); } catch { console.error('ICE_SERVERS is not valid JSON; using defaults'); }
}
const app = await createApp({
  safety: true,
  postgresUploads: process.env.UPLOAD_BACKEND === 'postgres',
  passkeyOrigin: process.env.PASSKEY_ORIGIN,
  media: process.env.SFU_IP ? {
    stageCap:Number(process.env.SFU_STAGE_CAP ?? 8), ip:process.env.SFU_IP, port:Number(process.env.SFU_PORT ?? 44444),
    announcedAddress:process.env.SFU_ANNOUNCED_ADDRESS || undefined,
  } : undefined,
  port: Number(process.env.PORT ?? 8080),
  host: process.env.HOST ?? '127.0.0.1',
  dbPath: process.env.DB_PATH ?? defaultDbPath(dataDir),
  dataDir,
  backupDir: process.env.BACKUP_DIR ?? join(dataDir, 'backups'),
  offsiteDir: process.env.OFFSITE_DIR, offsitePassphrase: process.env.OFFSITE_PASSPHRASE,
  gifKey: process.env.GIPHY_API_KEY || undefined,
  publicUrl: process.env.PUBLIC_URL || undefined, movedFrom: process.env.MOVED_FROM || undefined,
  legacyBasePath: process.env.LEGACY_BASE_PATH, basePath: process.env.BASE_PATH ?? '',
  trustProxy: process.env.TRUST_PROXY === '1',
  registration: process.env.REGISTRATION === 'closed' ? 'closed' : 'open',
  iceServers,
});
console.log(`Converune listening on http://${process.env.HOST ?? '127.0.0.1'}:${app.port}${process.env.BASE_PATH ?? ''}`);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => app.close().then(() => process.exit(0)));

// Node's own fetch can throw this outside of any promise when the other side hangs up at the wrong moment (seen with Node 24.15 on macOS). The request
// has failed and its caller is told; nothing else is wrong, so it is no reason to throw everybody out. Anything else still ends the process, and launchd starts it again.
process.on('uncaughtException', (e: NodeJS.ErrnoException) => {
  if (e.syscall === 'setTypeOfService') return console.error('a connection closed while a request was being sent'); console.error(e); process.exit(1);
});
