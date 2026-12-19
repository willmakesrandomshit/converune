import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createApp} from '../src/server.ts';
import {reg,call,PW} from '../test/helpers.ts';

const app = await createApp({rateLimit:false});
const browser = await chromium.launch();
const base = 'http://localhost:'+app.port;
const page = await browser.newPage({reducedMotion:'reduce',colorScheme:'dark'});
page.setDefaultTimeout(7000);
await page.addInitScript({path:'node_modules/axe-core/axe.min.js'});
const problems = new Set<string>();
async function scan(scene:string) {
  const failures:string[] = await page.evaluate(async () => {
    const results = await (window as any).axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}});
    return results.violations.flatMap((v:any) => v.nodes.map((n:any) => v.id+' '+n.target.join(' ')+' '+n.failureSummary));
  });
  for (const failure of failures) problems.add(scene+' '+failure);
}
try {
  const user = await reg(base,'river');
  const c = (await call(base,'POST','/communities',user.token,{name:'Garden',encrypted:false})).data;
  await call(base,'POST','/channels/'+c.channels[0].id+'/messages',user.token,{content:'Welcome aboard'});
  await page.goto(base+'/app');
  await page.waitForSelector('#authForm');
  await scan('login');
  await page.fill('[name=username]',user.name);
  await page.fill('[name=password]',PW);
  await page.press('[name=password]','Enter');
  await page.waitForSelector('#msgs li[data-id]');
  await scan('chat');
  await page.keyboard.press('Control+k');
  await page.waitForSelector('dialog .qsi');
  await scan('switcher');
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:844});
  await page.waitForSelector('#phoneNav');
  await scan('mobile');
  console.log([...problems].join('\n'));
  assert.equal(problems.size,0);
} finally { await browser.close(); await app.close(); }
