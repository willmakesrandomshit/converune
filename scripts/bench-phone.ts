// Mobile viewport and real IndexedDB, still desktop Chromium. Uses only disposable data.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createApp} from '../src/server.ts';
import {reg,PW,call} from '../test/helpers.ts';
import {e2eeClient} from '../test/e2ee-helpers.ts';

const app = await createApp({rateLimit:false});
const browser = await chromium.launch();
try {
  const base = 'http://localhost:'+app.port;
  const owner = await e2eeClient(base,await reg(base,'wren'));
  const guest = await reg(base,'robin');
  const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(base+'/app');
  await page.fill('[name=username]',guest.name);
  await page.fill('[name=password]',PW);
  await page.click('button[value=login]');
  await page.waitForSelector('#conn.on');
  await page.goto('about:blank');
  const room = await owner.api('POST','/communities',{name:'Archive'});
  await owner.c.createCommunityGroup(room.id);
  const invite = await owner.api('POST','/communities/'+room.id+'/invites',{});
  assert.equal((await call(base,'POST','/invites/'+invite.code+'/join',guest.token)).status,200);
  await owner.c.maintainCommunity(room.id);
  const ch = room.channels[0].id;
  // Disconnect the live socket with an empty timeline. The first message must
  // arrive on reconnect without changing channels or reloading the page.
  await page.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(url:string|URL,protocols?:string|string[]) {
        super(url,protocols);
        (window as any).testSocket = this;
      }
    };
  });
  await page.goto(base+'/app');
  await page.waitForSelector('#conn.on');
  await page.waitForSelector('#cname:has-text("Archive")',{state:'attached'});
  await context.setOffline(true);
  await page.evaluate(() => (window as any).testSocket.close());
  await page.waitForSelector('#conn:not(.on)');
  await owner.c.sendCommunity(room.id,ch,{t:'m',text:'Archived 0'});
  await context.setOffline(false);
  await page.waitForSelector('#msgs li:has-text("Archived 0")');
  await page.goto('about:blank');
  for (let i=1;i<1321;i++) await owner.c.sendCommunity(room.id,ch,{t:'m',text:'Archived '+i});
  const start = performance.now();
  await page.goto(base+'/app');
  await page.waitForSelector('#msgs li:has-text("Archived 1320")');
  console.log('First encrypted render (ms)',Math.round(performance.now()-start));
  assert.equal(await page.evaluate(() => (window as any).__converune.historySize()),50);
  const cdp = await context.newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  const baseline = await cdp.send('Runtime.getHeapUsage');
  for (let i=0;i<70;i++) {
    if (await page.locator('#msgs li:has-text("Archived 0")').count()) break;
    const first = await page.locator('#msgs li').first().getAttribute('data-id');
    if (i%5===0) console.log('Paging',i,'loaded rows',await page.evaluate(() => (window as any).__converune.historySize()));
    await page.evaluate(() => { document.querySelector('#msgs')!.scrollTop = 0; });
    await page.waitForFunction(id => document.querySelector('#msgs li')?.getAttribute('data-id') !== id,first);
    assert.ok(await page.evaluate(() => (window as any).__converune.historySize()<=1200));
  }
  await page.waitForSelector('#msgs li:has-text("Archived 0")');
  await page.click('#present');
  await page.waitForSelector('#msgs li:has-text("Archived 1320")');
  await cdp.send('HeapProfiler.collectGarbage');
  const after = await cdp.send('Runtime.getHeapUsage');
  console.log('Elapsed ms',Math.round(performance.now()-start),'JS heap KiB before and after',Math.round(baseline.usedSize/1024),Math.round(after.usedSize/1024));
} finally { await browser.close(); await app.close(); }
