import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createApp } from '../src/server.ts';
import { reg, call, PW } from '../test/helpers.ts';

const app = await createApp({rateLimit:false, basePath:'/converune', iceServers:[]});
const base = `http://localhost:${app.port}/converune`;
const browser = await chromium.launch();
const page = await browser.newPage({viewport:{width:1360,height:820},colorScheme:'dark'});
page.setDefaultTimeout(8000);
const errors:string[] = [];
page.on('pageerror',e => errors.push(e.message));
try {
  const owner = await reg(base,'maya'), friend = await reg(base,'jonas');
  const post = async (path:string,body:unknown,token = owner.token) => {
    const r = await call(base,'POST',path,token,body);
    assert.ok(r.status < 300,JSON.stringify(r.data));
    return r.data;
  };
  const c = await post('/communities',{name:'Lantern Club',encrypted:false});
  const prefix = '/communities/'+c.id;
  const invite = await post(prefix+'/invites',{});
  await post('/invites/'+invite.code+'/join',{},friend.token);
  const channel = c.channels[0].id;
  await post(prefix+'/channels',{name:'projects',kind:'text'});
  await post(prefix+'/channels',{name:'lounge',kind:'voice'});
  const path = '/channels/'+channel+'/messages';
  const target = await post(path,{content:'The original sketch'});
  for (let i=0;i<1320;i++) await post(path,{content:'Archive note '+i});
  await page.goto(base+'/app');
  await page.fill('input[name=username]',owner.name);
  await page.fill('input[name=password]',PW);
  await page.click('button[value=login]');
  await page.waitForSelector('#conn.on');
  await page.waitForSelector('#msgs li:has-text("Archive note 1319")');
  for (let i=0;i<26;i++) {
    const first = await page.locator('#msgs li').first().getAttribute('data-id');
    await page.click('#older');
    await page.waitForFunction(id => document.querySelector('#msgs li')?.getAttribute('data-id') !== id,first);
  }
  assert.ok(await page.locator('#msgs li').count() <= 150);
  assert.ok(await page.evaluate(() => (window as any).__converune.historySize() <= 1200));
  await page.waitForSelector('#msgs li:has-text("The original sketch")');
  await page.click('#present');
  await page.fill('#text','Unsent idea');
  await page.click('#clist button:has-text("projects")');
  assert.equal(await page.inputValue('#text'),'');
  await page.click('#clist button:has-text("general")');
  assert.equal(await page.inputValue('#text'),'Unsent idea');
  await page.fill('#search','from:maya sketch');
  await page.press('#search','Enter');
  await page.click('dialog button:has-text("Jump")');
  await page.waitForSelector('#msgs li.target');
  assert.equal(await page.locator('#msgs li.target').getAttribute('data-id'),target.id);
  await page.click('#present');
  await page.click('#clist button.openText');
  await page.waitForSelector('#chtitle:has-text("lounge")');
  assert.ok(await page.isHidden('#voicebar'));
  await page.fill('#text','No mic needed'); await page.press('#text','Enter');
  await page.waitForSelector('#msgs li[data-id]:has-text("No mic needed")');
  await page.click('#clist button:has-text("projects")');
  await page.fill('#text','**Launch night**'); await page.press('#text','Shift+Enter');
  await page.keyboard.type('Can we meet at 7?'); await page.press('#text','Enter');
  await page.waitForSelector('#msgs li[data-id]:has-text("Can we meet")');
  await page.click('#msgs .more');
  await page.click('dialog button:has-text("Save message")');
  await page.click('#inbox'); await page.waitForSelector('dialog button:has-text("Jump")'); await page.keyboard.press('Escape');
  const projects = (await call(base,'GET','/communities',owner.token)).data.communities[0].channels.find((x:any) => x.name === 'projects');
  const talk = '/channels/'+projects.id+'/messages';
  await post(talk,{content:'Absolutely. I’ll share the new color studies here before the call.'},friend.token);
  await post(talk,{content:'I like the blue one for the new icon.'},friend.token);
  await post(talk,{content:'Perfect! Let’s use **Midnight** for the banner, too.'});
  await page.waitForSelector('#msgs li:has-text("Midnight")');
  if (process.env.SHOTS_DIR) {
    await page.locator('#text').focus();
    await page.waitForSelector('#toast.show',{state:'hidden'});
    await page.waitForTimeout(250);
    await page.screenshot({path:process.env.SHOTS_DIR+'/workspace.png'});
  }
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#send')!.getBoundingClientRect().right <= innerWidth));
  if (process.env.SHOTS_DIR) await page.screenshot({path:process.env.SHOTS_DIR+'/phone.png'});
  await page.click('#phoneJump');
  await page.waitForSelector('dialog .qsi');
  await page.keyboard.press('Escape');
  const lastBody = page.locator('#msgs li[data-id] .body').last();
  for (const [type,clientX] of [['pointerdown',90],['pointerup',175]] as const) {
    await lastBody.dispatchEvent(type,{pointerId:3,pointerType:'touch',isPrimary:true,clientX,clientY:140});
  }
  await page.waitForSelector('#replybar:has-text("Midnight")');
  await page.click('#replycancel');
  await page.click('#phoneInbox');
  await page.click('dialog button:has-text("Import a transcript")');
  const upload = page.locator('dialog input[type=file]');
  const transcript = (data:unknown) => ({name:'messages.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  await upload.setInputFiles(transcript({account:'wrong file'}));
  await page.waitForSelector('dialog [role=status]:has-text("Choose a messages.json")');
  await upload.setInputFiles(transcript([{Timestamp:'2025',Contents:'<img src=/bad>'},{Timestamp:'2026',Contents:'Orchid'}]));
  await page.waitForSelector('dialog article:has-text("Orchid")');
  assert.equal(await page.locator('dialog article img').count(),0);
  await page.fill('dialog input[type=search]','orch');
  assert.equal(await page.locator('dialog article').count(),1);
  await upload.setInputFiles([transcript([{Timestamp:'2026',Contents:'Orchid'}]),transcript([{type:'message',ts:'1712567201.234',text:'Tulip'}])]);
  await page.waitForSelector('dialog article:has-text("Tulip")');
  assert.equal(await page.locator('dialog article').count(),2);
  await page.click('#dlgCancel');
  await page.waitForSelector('dialog article',{state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('Workspace OK: 1,321 messages, paging, drafts, filtered jumps, voice text, multiline, saved IDs, mobile composer');
} finally {
  await browser.close(); await app.close();
}
