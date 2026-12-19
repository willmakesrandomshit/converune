// Screenshots of the landing page at desktop and phone widths, for design review. Usage: node scripts/shot-home.ts <outdir>
import { chromium } from 'playwright';
import { createApp } from '../src/server.ts';
const out = process.argv[2] ?? '.';
const app = await createApp({ rateLimit: false, basePath: '/converune' });
const b = await chromium.launch();
try {
  for (const [name, vp, mobile] of [['desktop', { width: 1440, height: 900 }, false], ['phone', { width: 390, height: 844 }, true]] as const) {
    const p = await (await b.newContext({ viewport: vp, deviceScaleFactor: 1, isMobile: mobile, colorScheme: 'dark' })).newPage();
    const errs: string[] = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto(`http://localhost:${app.port}/converune/`); await p.waitForTimeout(600);
    await p.screenshot({ path: `${out}/${name}-fold.png` }); await p.screenshot({ path: `${out}/${name}-full.png`, fullPage: true });
    if (process.env.DEMO) { await p.click('#demoForm button'); await p.waitForSelector('#demo[data-state=done]', { timeout: 20000 }); await p.waitForTimeout(1500); await p.locator('#demo').screenshot({ path: `${out}/${name}-demo.png` }); }
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    console.log(name, 'overflow', overflow, 'errors', errs);
  }
} finally { await b.close(); await app.close(); }
