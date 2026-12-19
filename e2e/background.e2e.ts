import assert from 'node:assert/strict';
import {createApp} from '../src/server.ts';
import {chromium} from 'playwright';

const app = await createApp({basePath:'/chat',rateLimit:false});
const browser = await chromium.launch();
try {
  const origin = 'http://localhost:'+app.port;
  const context = await browser.newContext({permissions:['notifications']});
  const page = await context.newPage();
  const control = await context.newPage();
  await control.goto(origin+'/chat/healthz');
  const cdp = await context.newCDPSession(control);
  let id:string|undefined;
  cdp.on('ServiceWorker.workerRegistrationUpdated',e => {
    for (const r of e.registrations) if (r.scopeURL === origin+'/chat/' && !r.isDeleted) id = r.registrationId;
  });
  await cdp.send('ServiceWorker.enable');
  await page.goto(origin+'/chat/app');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/chat/sw.js');
    await navigator.serviceWorker.ready;
  });
  const worker = context.serviceWorkers()[0];
  await worker.evaluate(() => {
    const scope = self as any;
    // Capture the OS notification boundary. Headless Chromium cannot display a system banner.
    scope.calls = [];
    scope.registration.showNotification = async (title:string,options:any) => {
      scope.calls.push([title,options.body]);
    };
  });
  await page.close();
  assert.ok(id);
  await cdp.send('ServiceWorker.deliverPushMessage',{origin,registrationId:id,data:'private test content'});
  const content = await worker.evaluate(async () => {
    for (let i=0;i<50 && !(self as any).calls.length;i++) await new Promise(r => setTimeout(r,100));
    return (self as any).calls;
  });
  assert.deepEqual(content,[['Converune','You have new activity.']]);
  console.log('Chromium synthetic push with the chat page closed requested generic text only');
} finally { await browser.close(); await app.close(); }
