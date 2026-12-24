import { mkdirSync } from 'node:fs';
import { readConfig } from './config.ts';
import { createApp } from './server.ts';

// All configuration comes from environment variables; no secret is ever logged.
const { options, dataDir, problems, advice } = readConfig(process.env);
for (const x of advice) console.warn('Settings: ' + x);
if (problems.length) { for (const x of problems) console.error('Settings: ' + x); console.error('Converune did not start. Fix the settings above and try again.'); process.exit(78); }
mkdirSync(dataDir, { recursive: true });
const app = await createApp({ safety: true, ...options });
console.log(`Converune listening on http://${process.env.HOST ?? '127.0.0.1'}:${app.port}${process.env.BASE_PATH ?? ''}`);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => app.close().then(() => process.exit(0)));

// Node's own fetch can throw this outside of any promise when the other side hangs up at the wrong moment (seen with Node 24.15 on macOS). The request
// has failed and its caller is told; nothing else is wrong, so it is no reason to throw everybody out. Anything else still ends the process, and launchd starts it again.
process.on('uncaughtException', (e: NodeJS.ErrnoException) => {
  if (e.syscall === 'setTypeOfService') return console.error('a connection closed while a request was being sent'); console.error(e); process.exit(1);
});
