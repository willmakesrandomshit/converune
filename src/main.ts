import { mkdirSync } from 'node:fs';
import { createApp } from './server.ts';

const port = Number(process.env.PORT ?? 8080);
mkdirSync('data', { recursive: true });
const app = await createApp({ port, dbPath: process.env.DB_PATH ?? 'data/hearthline.db' });
console.log(`Hearthline listening on http://localhost:${app.port}`);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => app.close().then(() => process.exit(0)));
