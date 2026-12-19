import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {createApp} from '../src/server.ts';
import {call,reg,PNG} from '../test/helpers.ts';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const dir = mkdtempSync(join(tmpdir(),'cv-store-'));
const opts = {postgresUploads:true,dbPath:join(dir,'db'),dataDir:dir,rateLimit:false};
const pool = new Pool();
let app = await createApp(opts);
const base = () => 'http://localhost:'+app.port;
try {
  const user = await reg(base(),'sora'), guest = await reg(base(),'guest');
  const {channels} = (await call(base(),'POST','/communities',user.token,{name:'Images',encrypted:false})).data;
  const path = '/channels/'+channels[0].id;
  const uploaded = await fetch(base()+'/api'+path+'/attachments',{method:'POST',headers:{authorization:'Bearer '+user.token},body:new Uint8Array(PNG)});
  assert.equal(uploaded.status,201);
  const {id} = await uploaded.json() as {id:string};
  const msg = await call(base(),'POST',path+'/messages',user.token,{content:'image',attachmentIds:[id]});
  assert.equal(msg.status,201);
  await app.close(); app = await createApp(opts);
  const file = (token:string) => fetch(base()+'/api/files/'+id,{headers:{authorization:'Bearer '+token}});
  assert.equal((await file(guest.token)).status,404);
  assert.deepEqual(Buffer.from(await (await file(user.token)).arrayBuffer()),PNG);
  assert.equal((await pool.query('SELECT 1 FROM converune_uploads WHERE id=$1',[id])).rowCount,1);
  assert.equal((await call(base(),'DELETE','/messages/'+msg.data.id,user.token)).status,200);
  assert.equal((await file(user.token)).status,404);
  await app.close(); app = await createApp(opts);
  assert.equal((await pool.query('SELECT 1 FROM converune_uploads WHERE id=$1',[id])).rowCount,0);
  console.log('PostgreSQL upload round trip, restart, authorization and durable delete OK');
} finally { await app.close(); await pool.end(); rmSync(dir,{recursive:true,force:true}); }
