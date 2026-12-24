// Somebody taps the link in an app on their iPhone: from the front page to a sent message, in Safari's own engine with every safety setting on. macOS only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { reg, sleep } from '../test/helpers.ts';
import { DatabaseSync } from 'node:sqlite';
import { openWebKit } from './webkit.ts';
if (process.platform !== 'darwin') { console.log('safari visitor: skipped, this is not a Mac'); process.exit(0); }
const dir = mkdtempSync(join(tmpdir(), 'cv-visitor-')), dbPath = join(dir, 'c.db'), opts = { rateLimit: false, dbPath, dataDir: dir, safety: true }; let app = await createApp(opts); const port = app.port, base = `http://localhost:${port}`, S = process.env.SHOTS; await reg(base, 'boss'); await app.close();
for (const a of [['official', 'boss'], ['phase', 'early-alpha']]) execFileSync(process.execPath, ['src/cli.ts', ...a], { env: { ...process.env, DB_PATH: dbPath }, stdio: 'ignore' }); { const d = new DatabaseSync(dbPath); d.exec("UPDATE communities SET rules = '1. Be decent.', rules_required_at = 1, welcome = 'Hello!'"); d.close(); } app = await createApp({ ...opts, port });
const w = openWebKit(), shot = async (n: string) => { if (S) { await sleep(500); await w.shot(`${S}/${n}.png`); } }, wide = () => w.run(() => document.documentElement.scrollWidth - innerWidth);
const watch = () => w.run(() => { const x = window as any; x.problems = []; addEventListener('error', (e) => x.problems.push(e.message)); addEventListener('unhandledrejection', (e) => x.problems.push(String(e.reason?.message ?? e.reason))); });
try {
  const t0 = Date.now(); await w.goto(base + '/'); await watch(); await w.until(() => document.querySelectorAll('#stone path').length > 0 && (document.querySelector('.scene img') as HTMLImageElement).complete); await shot('1-front'); assert.ok(await wide() <= 0, 'front page fits');
  assert.ok(await w.run(() => document.querySelector('#enter .btn')!.getBoundingClientRect().bottom < innerHeight), 'the button is in sight without scrolling');
  await w.run(() => { const i = document.querySelector('#enterName') as HTMLInputElement; i.value = 'Robin'; i.dispatchEvent(new Event('input', { bubbles: true })); (document.querySelector('#enter .btn') as HTMLElement).click(); });
  await w.until(() => location.pathname.endsWith('/app') && (document.querySelector('#dlg') as HTMLDialogElement)?.open); await watch(); await shot('2-age'); console.log('  asks:', (await w.run(() => document.querySelector('#dlg')!.textContent!)).replace(/\s+/g, ' ').slice(0, 260)); assert.ok(await wide() <= 0);
  await w.run(() => { for (const s of document.querySelectorAll('#dlg select') as any) { const years = [...s.options].map((o: any) => o.value), v = years.includes('1999') ? '1999' : years.find((y: string) => y); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); } (document.querySelector('#dlgOk') as HTMLElement).click(); });
  await w.until(() => document.querySelector('#conn')?.classList.contains('on') && document.querySelector('#chtitle')?.textContent?.includes('lobby')); await w.until(() => document.querySelector('#dlg h2')?.textContent?.startsWith('Welcome to') && (document.querySelector('#dlg') as HTMLDialogElement).open); await sleep(11_000); await w.run(() => (document.querySelector('#dlgOk') as HTMLElement).click()); // a slow reader
  await w.until(() => document.querySelector('#dlg h2')?.textContent === "You're OG #2" && (document.querySelector('#dlg') as HTMLDialogElement).open); await shot('3-og'); await w.run(() => (document.querySelector('#dlgCancel') as HTMLElement).click()); await sleep(300); await shot('4-lobby'); assert.ok(await wide() <= 0, 'lobby fits'); assert.equal(await w.run(() => (document.querySelector('#dlg') as HTMLDialogElement).open), false);
  const seen = await w.run(() => ['#text', '#send', '#phoneNav'].map((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return [s, r.width > 0 && r.top >= 0 && r.bottom <= innerHeight + 1]; })); for (const [s, ok] of seen) assert.ok(ok, s + ' is on the screen');
  await w.run(() => { const t = document.querySelector('#text') as HTMLTextAreaElement; t.focus(); t.value = 'hi from tiktok'; t.dispatchEvent(new Event('input', { bubbles: true })); (document.querySelector('#send') as HTMLElement).click(); });
  await w.until(() => [...document.querySelectorAll('#msgs li[data-id]')].some((x) => x.textContent!.includes('hi from tiktok'))); await shot('5-sent'); console.log('  tap to first message:', Date.now() - t0, 'ms with the pictures');
  await w.run(() => (document.querySelector('#phoneNav button:last-child') as HTMLElement).click()); await w.until(() => (document.querySelector('#dlg') as HTMLDialogElement).open); await sleep(500); assert.ok(await w.run(() => !!document.querySelector('.pcard .pacts')), 'You shows yourself'); await shot('6-you'); assert.ok(await wide() <= 0);
  await w.goto(base + '/app'); await w.until(() => document.querySelector('#conn')?.classList.contains('on')); assert.ok(await w.run(() => document.querySelector('#msgs')!.textContent!.includes('hi from tiktok')), 'still signed in after coming back');
  const p = await w.run(() => (window as any).problems ?? []); assert.deepEqual(p, []); console.log('safari visitor: front page, age, lobby, message, coming back OK');
} finally { w.close(); await app.close(); rmSync(dir, { recursive: true, force: true }); }
