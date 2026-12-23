// Renders the brand PNGs (app icons, social images) from brand/*.svg with real Chromium. Run: npm run brand
import { chromium } from 'playwright';
import { readFileSync, mkdirSync, copyFileSync } from 'node:fs';
const out = 'public/assets/brand'; mkdirSync(out, { recursive: true });
const svg = (f: string) => readFileSync(`brand/${f}`, 'utf8');
const b = await chromium.launch(); const ctx = await b.newContext();
async function png(html: string, w: number, h: number, file: string) {
  const p = await ctx.newPage(); await p.setViewportSize({ width: w, height: h });
  await p.setContent(`<style>*{margin:0;box-sizing:border-box}body{width:${w}px;height:${h}px;overflow:hidden;font-family:'Avenir Next','SF Pro Display','Segoe UI','Helvetica Neue',Arial,sans-serif}</style>${html}`);
  await p.screenshot({ path: `${out}/${file}`, omitBackground: file.startsWith('icon-') === false && false }); await p.close();
}
for (const s of [16, 32, 48, 180, 192, 512]) await png(`<div style="width:${s}px;height:${s}px">${svg('icon.svg').replace('<svg ', `<svg width="${s}" height="${s}" `)}</div>`, s, s, `icon-${s}.png`);
copyFileSync(`${out}/icon-180.png`, `${out}/apple-touch-icon.png`);
const bg = 'radial-gradient(900px 500px at 78% 40%,#15785C 0%,#08211C 55%,#03110E 100%)';
const lines = (w: number, h: number) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;inset:0" fill="none" stroke-linecap="round">${[['#FFB347',0.5,0.0],['#3DDC97',0.52,1.0],['#FF6B8B',0.66,1.0],['#6FA0FF',0.7,0.0],['#B58CFF',0.86,1.0],['#FF8F5E',1,0.1],['#FFD166',1,0.86]].map(([c,x,y]) => `<path d="M${(x as number)*w} ${(y as number)*h} Q ${w*0.62} ${h*(0.5+((y as number)-0.5)*0.4)} ${w*0.78} ${h*0.5}" stroke="${c}" stroke-width="${Math.round(w/190)}" opacity=".85"/>`).join('')}<circle cx="${w*0.78}" cy="${h*0.5}" r="${w/46}" fill="#FFD166"/></svg>`;
const social = (w: number, h: number, big: number) => `<div style="position:relative;width:${w}px;height:${h}px;background:${bg};color:#EAF6EF">${lines(w, h)}<div style="position:absolute;left:${w*0.06}px;top:${h*0.2}px;width:${w*0.6}px"><div style="display:flex;align-items:center;gap:${big*0.3}px">${svg('mark-light.svg').replace('<svg ', `<svg width="${big*1.1}" height="${big*1.1}" `)}<span style="font-size:${big}px;font-weight:800;letter-spacing:-.04em">converune</span></div><div style="font-size:${big*0.62}px;font-weight:700;letter-spacing:-.025em;line-height:1.05;margin-top:${big*0.5}px">Connection without compromise.</div><div style="font-size:${big*0.3}px;color:#9DC2B3;margin-top:${big*0.4}px">Open-source community chat. End-to-end encrypted by default.</div></div></div>`;
// og.png is a picture of the front page: see scripts/shots.ts
await png(social(1500, 500, 70), 1500, 500, 'banner.png');
await png(`<div style="width:800px;height:800px;background:${bg};display:grid;place-items:center">${svg('mark-light.svg').replace('<svg ', '<svg width="420" height="420" ')}</div>`, 800, 800, 'avatar.png');
await b.close(); console.log('brand assets written to', out);
