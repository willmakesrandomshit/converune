// A person's shelf: collections, notes, how their Home looks and, if they want, unfinished messages. One box, locked in the browser with the
// vault's key. The server sees when it changes and roughly how big it is, never what is in it.
import type { IncomingMessage } from 'node:http';
import { HttpError } from './lib.ts';
import type { Deps, Reply } from './deps.ts';
export const SHELF_SCHEMA = 'CREATE TABLE IF NOT EXISTS shelves (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, vault_id TEXT NOT NULL, version INTEGER NOT NULL, data BLOB NOT NULL) WITHOUT ROWID;';
const LIMIT = 700_000;
export function createShelf(d: Deps & { notify(uid: string, event: unknown): void; big(req: IncomingMessage): Promise<any> }) {
  return {
    /** Its key is gone, or its owner is. */
    drop(uid: string) { d.run('DELETE FROM shelves WHERE user_id = ?', uid); },
    async handle(req: IncomingMessage, method: string, path: string, user: { id: string; is_bot?: unknown }): Promise<Reply> {
      if (path !== '/me/shelf' || !['GET', 'PUT'].includes(method)) return null; if (user.is_bot) throw new HttpError(403, 'not for bots');
      const have = d.one('SELECT * FROM shelves WHERE user_id = ?', user.id); d.lim(`shelf:${user.id}`, 300, 600_000);
      if (method === 'GET') return [200, have ? { version: have.version, data: Buffer.from(have.data).toString('base64') } : { version: 0, data: null }];
      const b = await d.big(req), vault = d.one('SELECT id FROM vaults WHERE user_id = ?', user.id); if (!vault || vault.id !== b.id) throw new HttpError(409, 'another vault is in use');
      if (typeof b.data !== 'string' || b.data.length < 40 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.data)) throw new HttpError(400, 'invalid shelf'); if (b.data.length > LIMIT) throw new HttpError(413, 'too many notes and collections');
      const now = d.one('SELECT version FROM shelves WHERE user_id = ?', user.id)?.version ?? 0; if (b.version !== now) throw new HttpError(409, 'changed on another device', { version: now });
      d.run('INSERT INTO shelves (user_id, vault_id, version, data) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET vault_id = excluded.vault_id, version = excluded.version, data = excluded.data', user.id, vault.id, now + 1, Buffer.from(b.data, 'base64'));
      d.notify(user.id, { type: 'shelf.changed', version: now + 1 }); return [200, { version: now + 1 }];
    },
  };
}
