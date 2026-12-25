import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {chromium, type Page} from 'playwright';
import {observer,type types} from 'mediasoup';
import {createApp} from '../src/server.ts';
import {reg,call,PW} from '../test/helpers.ts';

// Let the worker bind available UDP and TCP ports on shared CI runners.
// Test-only, disposable loopback TURN. No operator configuration or credentials.
const credential = randomUUID();
const turn = process.env.TEST_RELAY === '1' ? spawn('turnserver',[
  '-n','--no-cli','--no-tls','--no-dtls','--no-multicast-peers','--allow-loopback-peers',
  '--listening-ip=127.0.0.1','--relay-ip=127.0.0.1','--listening-port=34871',
  '--min-port=31000','--max-port=31999','--lt-cred-mech','--realm=localhost',
  '--user=browser:'+credential,'--pidfile=/tmp/converune-turn-'+process.pid+'.pid'
],{stdio:'ignore'}) : null;
process.once('exit',() => turn?.kill());
const iceServers = turn ? [{urls:'turn:127.0.0.1:34871?transport=udp',username:'browser',credential}] : [];
// Verify the remote UDP ports observed by the SFU. Chromium may return no
// selected candidate pair from getStats() when running with relay-only ICE.
const selected = new Map<string,number>();
const workers:types.Worker[] = [];
observer.on('newworker',worker => workers.push(worker));
observer.on('newworker',worker => worker.observer.on('newrouter',router => {
  router.observer.on('newtransport',t => {
    if (t.type !== 'webrtc') return;
    (t as types.WebRtcTransport).observer.on('iceselectedtuplechange',tuple => selected.set(t.id,tuple.remotePort ?? -1));
  });
}));
const app = await createApp({rateLimit:false,iceServers,media:{stageCap:25,ip:'127.0.0.1'}});
const base = `http://localhost:${app.port}`;
const browser = await chromium.launch({args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--allow-loopback-in-peer-connection']});
const errors:string[] = [];
const loadBrowsers:(typeof browser)[] = [];
async function login(name:string) {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror',e => errors.push(e.message));
  page.on('console',m => { if (m.type() === 'error') console.log(name,m.text().slice(0,200)); });
  page.on('websocket',ws => ws.on('framereceived',({payload}) => {
    const m = JSON.parse(String(payload));
    if (m.type === 'sfu.response' && m.error) errors.push(m.error);
  }));
  if (turn) await page.addInitScript(() => {
    localStorage.setItem('cc_prefs',JSON.stringify({route:'relay'}));
  });
  await page.goto(base+'/app');
  await page.fill('input[name=username]',name);
  await page.fill('input[name=password]',PW);
  await page.click('button[value=login]');
  await page.waitForSelector('#conn.on');
  await page.click('#clist button:has-text("auditorium")');
  await page.click('#dlgOk');
  await page.waitForSelector('#stagebar:not([hidden])');
  return page;
}
async function receiving(page:Page,kind:string) {
  let stats:{kind:string;bytes:number;frames:number}[] = [];
  for (let i=0;i<100;i++) {
    stats = await page.evaluate(() => (window as any).__converune.forwardedStats());
    const matches = stats.filter(s => s.kind === kind && s.bytes > 500 && (kind === 'audio' || s.frames > 0));
    if (matches.length >= (kind === 'outbound-camera' ? 2 : 1)) return;
    await page.waitForTimeout(150);
  }
  assert.fail('Missing '+kind+' flow. Observed '+JSON.stringify(stats));
}
try {
  const host = await reg(base,'speaker'), listener = await reg(base,'listener');
  const comm = (await call(base,'POST','/communities',host.token,{name:'Theatre',encrypted:false})).data;
  const path = '/communities/'+comm.id;
  const stage = (await call(base,'POST',path+'/channels',host.token,{name:'auditorium',kind:'stage'})).data;
  const code = (await call(base,'POST',path+'/invites',host.token,{})).data.code;
  await call(base,'POST','/invites/'+code+'/join',listener.token);
  const [a,b] = await Promise.all([login(host.name),login(listener.name)]);
  await receiving(b,'audio');
  console.log('Forwarded Stage audio received');
  assert.equal(await a.locator('#audio audio').count(),0);
  await a.click('#vcam');
  await receiving(b,'video');
  await receiving(a,'outbound-camera');
  console.log('Two simulcast layers encoded and forwarded camera frames decoded');
  assert.ok(selected.size >= 2,'SFU must observe both publisher and subscriber');
  if (turn) {
    assert.equal(turn.exitCode,null);
    assert.ok([...selected.values()].every(port => port >= 31000 && port <= 31999),'SFU must see only the test TURN allocation range');
    console.log('Verified TURN allocation ports for both sides of the call');
  }
  if (process.env.STAGE_LOAD) {
    // Distribute the audience across independent browser and renderer processes.
    const audience:Page[] = [];
    for (let i=0;i<3;i++) {
      const worker = await chromium.launch({args:['--allow-loopback-in-peer-connection']});
      loadBrowsers.push(worker);
      const client = await worker.newPage();
      await client.goto(base+'/app');
      audience.push(client);
    }
    for (const size of [8,25]) {
      const viewers:string[] = [];
      for (let i=size === 8 ? 2 : 8; i<size; i++) {
        const user = await reg(base,'audience'+i);
        assert.equal((await call(base,'POST','/invites/'+code+'/join',user.token)).status,200);
        viewers.push(user.token);
      }
      const results = await Promise.all(audience.map((page,index) => page.evaluate(async ({viewers,channelId}) => {
        const url = '/assets/forward.js';
        const {forward} = await import(url);
        const clients = (window as any).viewers ??= [];
        const start = performance.now();
        await Promise.all(viewers.map(token => new Promise<void>((resolve,reject) => {
          const ws = new WebSocket('ws://'+location.host+'/ws');
          const send = (m:unknown) => ws.send(JSON.stringify(m));
          const client = forward(channelId,send,{iceServers:[]},{counter:{value:0},warn:reject,fail:reject,receive:() => () => {}});
          clients.push(client);
          ws.onopen = () => send({type:'auth',token});
          ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.type === 'ready') send({type:'voice.join',channelId});
            if (m.type === 'voice.peers') client.start().then(resolve,reject);
            if (m.type === 'error') reject(Error(m.error));
            if (m.type.startsWith('sfu.')) client.handle(m);
          };
        })));
        for (let i=0;i<60;i++) {
          await new Promise(r => setTimeout(r,250));
          const stats = await Promise.all(clients.map((c:any) => c.stats()));
          if (stats.every(s => s.some((r:any) => r.kind === 'audio' && r.bytes>500) && s.some((r:any) => r.kind === 'video' && r.frames>0)))
            return {additionalViewers:stats.length,ms:Math.round(performance.now()-start),lost:stats.flat().reduce((n,r) => n+(r.loss??0),0)};
        }
        throw Error('Some viewers did not decode media');
      },{viewers:viewers.filter((_,i) => i%audience.length === index),channelId:stage.id})));
      console.log('Stage size',size,results);
      assert.equal(results.reduce((n,r) => n+r.additionalViewers,0),size-2);
    }
  }
  // the connection to the server goes away for a moment, for the listener and then for the speaker: the call comes back by itself
  for (const [who,page] of [['listener',b],['speaker',a]] as const) {
    await page.evaluate(() => (window as any).__converune.cut());
    await page.waitForFunction(() => document.querySelector('#voicebar b')!.textContent === 'Reconnecting…');
    await page.waitForFunction(() => document.querySelector('#voicebar b')!.textContent === 'Voice connected');
    await b.waitForFunction(() => document.querySelectorAll('#audio audio').length === 1);
    await receiving(b,'audio'); await receiving(b,'video');
    console.log('Forwarded call came back after the '+who+' lost the connection');
  }
  await b.click('#vhand'); await a.click('#stagebar button:has-text("Invite to speak")');
  await receiving(a,'audio');
  await a.click('#stagebar button');
  await a.waitForSelector('#audio audio',{state:'detached'});
  await b.waitForSelector('#stagebar:has-text("audience")');
  if (!turn) {
    assert.equal(workers.length,1);
    workers[0].close();
    for (const page of [a,b]) await page.waitForSelector('#voicebar',{state:'hidden'});
    for (let i=0;i<80 && workers.length<2;i++) await a.waitForTimeout(100);
    assert.equal(workers.length,2);
    await workers[1].dump();
    for (const page of [a,b]) {
      assert.equal(await page.locator('#audio audio').count(),0);
      assert.ok(await page.isHidden('#voicebar'));
      await page.click('#clist button:has-text("auditorium")');
      await page.waitForSelector('#stagebar:not([hidden])');
    }
    await receiving(b,'audio');
    console.log('Stopped a live test worker. Both clients disconnected and explicitly rejoined with audio.');
  }
  assert.deepEqual(errors,[]);
  console.log('SFU OK: listener promoted, audio received, removed and consumer closed');
} finally { turn?.kill(); await Promise.all(loadBrowsers.map(b => b.close())); await browser.close(); await app.close(); }
