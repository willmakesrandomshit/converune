// Screenshots every public page of a running site in light and dark mode at several widths, and reports overflow and
// page errors. Usage: node scripts/shot-site.ts <outdir> [origin+base | local] (default https://converune.wilbot.link)
import { chromium } from 'playwright';
import { createApp } from '../src/server.ts';
const out = process.argv[2] ?? '.';
const local = process.argv[3] === 'local' ? await createApp({ rateLimit: false, basePath: '/converune' }) : null;
const root = local ? `http://localhost:${local.port}/converune` : process.argv[3] ?? 'https://converune.wilbot.link';
const widths = (process.env.WIDTHS ?? '1440,820,390').split(',').map(Number);
const only = process.env.PAGES?.split(',');
const pages = (only ?? ['', '/compare', '/security', '/docs', '/roadmap', '/changelog', '/download', '/contribute', '/brand']).map((x) => (x === 'home' || x === '' ? '' : x.startsWith('/') ? x : '/' + x));
const b = await chromium.launch();
try {
  for (const scheme of ['dark', 'light'] as const) for (const w of widths) { const h = w < 500 ? 844 : w < 1000 ? 1180 : 900;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, isMobile: w < 500 });
    for (const pg of pages) {
      const p = await ctx.newPage(); const errs: string[] = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/cloudflareinsights/.test(m.text()) && errs.push(m.text()));
      const r = await p.goto(root + pg); await p.waitForTimeout(2000);
      const name = `${scheme}-${w}-${pg.slice(1) || 'home'}`;
      await p.screenshot({ path: `${out}/${name}.png`, fullPage: true });
      const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 0 || errs.length || r?.status() !== 200) console.log(name, 'status', r?.status(), 'overflow', over, errs);
      await p.close();
    }
    await ctx.close();
  }
} finally { await b.close(); await local?.close(); }
console.log('done');
