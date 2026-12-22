// The same app in Safari's own engine: long press, the keyboard, recordings. Runs on macOS only.
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg, sleep } from '../test/helpers.ts';
import { openWebKit } from './webkit.ts';
if (process.platform !== 'darwin') { console.log('safari: skipped, this is not a Mac'); process.exit(0); }
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, w = openWebKit();
try {
  const a = await reg(base, 'maya'), b = await reg(base, 'phone');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Lantern Club', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code, chan = c.channels[0].id;
  await call(base, 'POST', `/invites/${code}/join`, b.token);
  for (let i = 0; i < 14; i++) await call(base, 'POST', `/channels/${chan}/messages`, a.token, { content: `Message ${i} with enough words to wrap on a phone screen` });
  await w.goto(base + '/app'); await w.run((t) => localStorage.setItem('cc_token', t), b.token); await w.goto(base + '/app');
  await w.until(() => document.querySelector('#conn')?.classList.contains('on') && document.querySelectorAll('#msgs li').length > 5);
  await w.run(() => {
    const x = window as any; x.problems = [];
    addEventListener('error', (e) => x.problems.push(e.message)); addEventListener('unhandledrejection', (e) => x.problems.push(String(e.reason?.message ?? e.reason)));
    // macOS has no touch screen, so the finger is simulated.
    x.finger = (type: string, s: string, dx = 0) => { const el = document.querySelector(s)!, r = el.getBoundingClientRect(), e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { touches: type === 'touchend' ? [] : [{ clientX: r.x + 9 + dx, clientY: r.y + 9 }] }); return el.dispatchEvent(e); };
  });

  const press = async (selector: string, expected: string) => {
    await w.run((s) => (window as any).finger('touchstart', s) && undefined, selector);
    await w.until((t) => (document.querySelector('#dlg') as HTMLDialogElement).open && document.querySelector('#dlg')!.textContent!.includes(t), expected);
    assert.equal(await w.run((s) => (window as any).finger('touchend', s), selector), false, 'lifting the finger does not press the button too');
    await w.run(() => (document.querySelector('#dlg') as HTMLDialogElement).close()); await sleep(50);
  };
  await press('#msgs li[data-id] .body', 'Reply');
  await press('#clist li button', 'Mark as read');
  await press('#communities button[aria-current=true]', 'Mute community');
  await w.run(() => { const f = (window as any).finger; f('touchstart', '#msgs li[data-id] .body'); f('touchmove', '#msgs li[data-id] .body', 40); });
  await sleep(700); assert.equal(await w.run(() => (document.querySelector('#dlg') as HTMLDialogElement).open), false, 'scrolling is not a long press');

  // An iPhone keyboard leaves the page its full height and covers the lower part.
  const keyboard = (height: number | null) => w.run((h) => { const v = visualViewport as any; if (h) Object.defineProperty(v, 'height', { value: h, configurable: true }); else delete v.height; v.dispatchEvent(new Event('resize')); }, height);
  const box = (s: string) => w.run((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }, s);
  await keyboard(330); await sleep(300);
  assert.equal((await box('#chat>header')).top, 0); assert.ok((await box('#composer')).bottom <= 330, 'the message box is above the keyboard');
  assert.ok(await w.run(() => { const t = document.querySelector('#msgs')!; return t.scrollHeight - t.scrollTop - t.clientHeight < 3; }), 'the newest message is above the keyboard');
  await w.run(() => (document.querySelector('#settings') as HTMLElement).click()); await w.until(() => (document.querySelector('#dlg') as HTMLDialogElement).open); await sleep(300);
  assert.ok((await box('#dlg')).bottom <= 331, 'a dialog fits above the keyboard');
  await w.run(() => (document.querySelector('#dlg') as HTMLDialogElement).close());
  await keyboard(null); await sleep(300); assert.ok((await box('#phoneNav')).bottom >= 660, 'everything goes back when the keyboard closes');

  // A recording made by Safari itself is still playable after its details are removed, here and after the server.
  const sent = await w.run(async () => {
    const ctx = new AudioContext(), osc = ctx.createOscillator(), out = ctx.createMediaStreamDestination(); osc.connect(out); osc.start(); ctx.resume().catch(() => {});
    const rec = new MediaRecorder(out.stream, { mimeType: 'audio/mp4' }), parts: Blob[] = []; rec.ondataavailable = (e) => parts.push(e.data);
    rec.start(); await new Promise((r) => setTimeout(r, 1200)); const end = new Promise((r) => { rec.onstop = r; }); rec.stop(); await end;
    const file = new File(parts, 'voice-note.m4a', { type: 'audio/mp4' }), dt = new DataTransfer(); dt.items.add(file);
    const f = document.querySelector('#file') as HTMLInputElement; f.files = dt.files; f.dispatchEvent(new Event('change')); return file.size;
  });
  assert.ok(sent > 500, 'Safari recorded something');
  await w.until(() => document.querySelector('#staged')!.textContent!.includes('voice-note') || document.querySelector('#toast')!.textContent);
  await w.run(() => (document.querySelector('#send') as HTMLElement).click());
  await w.until(() => { const m = document.querySelector('#msgs .atts audio') as HTMLAudioElement | null; return m?.error || (m?.readyState ?? 0) >= 1; });
  assert.equal(await w.run(() => (document.querySelector('#msgs .atts audio') as HTMLAudioElement).error?.message ?? null), null);
  assert.deepEqual(await w.run(() => (window as any).problems), []);
  console.log('safari engine: long press menus, keyboard, dialogs and a recording OK');
} finally { w.close(); await app.close(); }
