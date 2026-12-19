// Local encrypted DM round trip. No accounts, files or messages survive the process.
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { reg } from '../test/helpers.ts';
import { e2eeClient } from '../test/e2ee-helpers.ts';

const app = await createApp({rateLimit:false});
try {
  const base = `http://localhost:${app.port}`;
  const a = await e2eeClient(base,await reg(base,'alice'));
  const b = await e2eeClient(base,await reg(base,'bob'));
  const dm = await a.api('POST','/dms',{usernames:['bob']});
  await a.c.setupGroup(dm);
  await b.c.syncWelcomes();
  const rows = [];
  for (let i=0;i<1500;i++) {
    rows.push(await a.c.send(dm.id,dm.channelId,{t:'m',text:'History message '+i}));
  }
  for (const [mode,input] of [['first',rows],['cached',rows],['trimmed',rows.slice(-1050)]] as const) {
    const start = performance.now();
    const view = await b.c.view(dm.id,input);
    assert.equal(view.length,input.length);
    assert.equal(view[0].content,'History message '+(1500-input.length));
    assert.equal(view.at(-1).content,'History message 1499');
    console.log(mode,input.length,Math.round(performance.now()-start),'ms');
  }
} finally { await app.close(); }
