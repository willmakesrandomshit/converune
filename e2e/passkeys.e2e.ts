import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {chromium} from 'playwright';
import {createApp} from '../src/server.ts';
import {call,reg,PW} from '../test/helpers.ts';

const probe = createServer();
await new Promise<void>(r => probe.listen(0,'127.0.0.1',r));
const port = (probe.address() as {port:number}).port;
await new Promise<void>(r => probe.close(() => r()));
const base = 'http://localhost:'+port;
const app = await createApp({port,passkeyOrigin:base,rateLimit:false});
const browser = await chromium.launch();
try {
  const user = await reg(base,'orchid');
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  const session = await page.context().newCDPSession(page);
  await session.send('WebAuthn.enable');
  await session.send('WebAuthn.addVirtualAuthenticator',{options:{
    protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true
  }});
  await page.goto(base+'/app');
  await page.fill('#authForm [name=username]',user.name);
  await page.fill('#authForm [name=password]',PW);
  await page.click('button[value=login]');
  await page.click('#settings');
  await page.getByRole('button',{name:'Passkeys',exact:true}).click();
  await page.click('dialog button:has-text("Add passkey")');
  await page.fill('dialog [name=password]',PW);
  await page.click('#dlgOk');
  await page.waitForSelector('dialog button:has-text("Remove")');
  await page.evaluate(() => localStorage.removeItem('cc_token'));
  await page.reload();
  await page.click('#keyLogin');
  await page.waitForSelector('#conn.on');
  const first = await call(base,'POST','/me/recovery-code',user.token,{password:PW});
  const second = await call(base,'POST','/me/recovery-code',user.token,{password:PW});
  const recover = (code:string) => call(base,'POST','/recover',undefined,{username:user.name,newPassword:PW,recoveryCode:code});
  assert.equal((await recover(first.data.recoveryCode)).status,401);
  const attempts = await Promise.all([recover(second.data.recoveryCode),recover(second.data.recoveryCode)]);
  assert.deepEqual(attempts.map(a => a.status).sort(),[200,401]);
  const result = attempts.find(a => a.status === 200)!;
  assert.deepEqual((await call(base,'GET','/me/passkeys',result.data.token)).data.keys,[]);
  console.log('Passkey enrollment, discoverable login, recovery rotation, concurrent replay and revocation OK');
} finally { await browser.close(); await app.close(); }
