import type {DatabaseSync} from 'node:sqlite';
import {Pool} from 'pg';

// One authoritative metadata database per upload store. Record intent to
// delete BEFORE a remote write. Clear it only with the local metadata commit.
export async function postgresUploads(db:DatabaseSync) {
  const pool = new Pool({max:6,connectionTimeoutMillis:5000,statement_timeout:15000});
  pool.on('error',() => console.error('Upload database connection failed'));
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS converune_uploads(id UUID PRIMARY KEY, body BYTEA NOT NULL)');
  } catch {
    await pool.end();
    throw Error('Cannot initialize PostgreSQL upload storage');
  }
  const writing = new Set<string>();
  let draining:Promise<void>|undefined;
  async function flush() {
    const ids = db.prepare('SELECT id FROM attachment_cleanup LIMIT 500').all().map(r => String(r.id)).filter(id => !writing.has(id));
    if (!ids.length) return;
    await pool.query('DELETE FROM converune_uploads WHERE id=ANY($1::uuid[])',[ids]);
    const ack = db.prepare('DELETE FROM attachment_cleanup WHERE id=?');
    for (const id of ids) ack.run(id);
  }
  function cleanup() {
    return draining ??= flush().catch(() => console.error('Upload cleanup deferred')).finally(() => {draining=undefined;});
  }
  await cleanup();
  const timer = setInterval(cleanup,30000);
  return {
    async put(id:string,body:Buffer,commit:()=>void) {
      db.prepare('INSERT INTO attachment_cleanup VALUES(?)').run(id);
      writing.add(id);
      try {
        await pool.query('INSERT INTO converune_uploads VALUES($1,$2)',[id,body]).catch(() => {throw Error('Upload database write failed');});
        commit();
      } finally { writing.delete(id); }
    },
    async get(id:string):Promise<Buffer|undefined> {
      return (await pool.query('SELECT body FROM converune_uploads WHERE id=$1',[id]).catch(() => {throw Error('Upload database read failed');})).rows[0]?.body;
    },
    async close() {
      clearInterval(timer);
      await cleanup();
      await pool.end();
    }
  };
}
