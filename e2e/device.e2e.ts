import {chromium} from 'playwright';
import {createApp} from '../src/server.ts';
import {reg,call,PW} from '../test/helpers.ts';
import {e2eeClient} from '../test/e2ee-helpers.ts';
const app=await createApp({rateLimit:false});
const base='http://localhost:'+app.port;
const browser=await chromium.launch();
try {
  const a=await reg(base,'alpha'),b=await reg(base,'bravo');
  const A=await e2eeClient(base,a);
  async function login(){
    const p=await browser.newPage();
    p.setDefaultTimeout(12000);
    p.on('pageerror',e=>console.log(e.message));
    await p.goto(base+'/app');
    await p.fill('[name=username]',b.name);
    await p.fill('[name=password]',PW);
    await p.click('button[value=login]');
    await p.waitForSelector('#conn.on');
    return p;
  }
  const old=await login();
  const dm=(await call(base,'POST','/dms',a.token,{usernames:[b.name]})).data;
  await A.c.setupGroup(dm);
  await A.c.send(dm.id,dm.channelId,{t:'m',text:'first test'});
  await old.waitForSelector('#conn.on');await old.click('button[title="Direct messages"]');
  await old.waitForSelector('#msgs li:has-text("first test")');
  const linked=await login();
  await linked.click('#settings');
  await linked.click('dialog button:has-text("Encryption device ID")');
  const id=await linked.locator('dialog code.blk').innerText();
  await linked.click('#dlgCancel');
  await linked.click('button[title="Direct messages"]');
  await old.click('#people');await old.click('dialog button:has-text("Link my other device")');
  await old.fill('dialog [name=target]',id);await old.click('#dlgOk');
  await linked.waitForSelector('#text:not([disabled])');
  await linked.fill('#text','linked hello');await linked.press('#text','Enter');
  await old.waitForSelector('#msgs li:has-text("linked hello")');
  console.log('DM linking settings and same-user delivery OK');
}finally {await browser.close();await app.close();}
