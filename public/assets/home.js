import { runeSvg } from './rune.js';
import { carry } from './carry.js';
import { snowSeason } from './snow.js';
carry().then((signedIn) => { if (signedIn) location.reload(); });
const $ = (s) => document.querySelector(s), BASE = $('meta[name=base]').content;
document.documentElement.classList.add('js');
let wants = {}; try { wants = JSON.parse(localStorage.getItem('cc_prefs') || '{}'); } catch { /* nothing saved here */ } document.documentElement.classList.toggle('snowy', snowSeason() && wants.snow !== false);

// ---------- your name, your rune, and in ----------
const name = $('#enterName'), stone = $('#stone'), note = $('#enterNote'), usual = note.textContent;
const NAMES = ['juno', 'maya', 'otis', 'noor', 'kai', 'wren', 'theo', 'ines']; let shown = '', turn = 0;
const carve = (n) => { if (n !== shown) { shown = n; stone.replaceChildren(runeSvg(n)); } };
carve(NAMES[0]);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => { if (!name.value && document.activeElement !== name && !document.hidden) carve(NAMES[++turn % NAMES.length]); }, 3200);
let another = ''; // the taken name they were told about: pressing again means it is not theirs
name.addEventListener('input', () => { $('#enter .btn').textContent = 'Go in'; another = ''; note.className = 'fine'; note.textContent = usual; if (name.value.trim()) carve(name.value.trim()); });
let me = null; try { me = JSON.parse(localStorage.getItem('cc_accounts') || '[]').find((a) => a.token === localStorage.getItem('cc_token')); } catch { /* nothing saved here */ }
if (me) { // already signed in on this browser: no second account by accident
  carve(me.username); name.value = me.username; name.readOnly = true; $('#enter label').textContent = 'Welcome back.'; note.textContent = 'You are signed in here as ' + me.username + '.'; $('#enter .btn').textContent = 'Carry on';
}
// Somebody who starts typing a name is about to go in: fetch the app meanwhile, so it opens at once.
name.addEventListener('focus', async () => {
  try {
    const page = new DOMParser().parseFromString(await (await fetch(BASE + '/app')).text(), 'text/html');
    for (const x of page.querySelectorAll('link[rel=modulepreload],link[rel=stylesheet]')) { const css = x.rel === 'stylesheet', l = document.createElement('link'); l.rel = css ? 'preload' : 'modulepreload'; if (css) l.as = 'style'; l.href = x.getAttribute('href'); document.head.append(l); }
  } catch { /* it loads when they get there */ }
}, { once: true });
$('#enter').addEventListener('submit', async (e) => {
  e.preventDefault(); if (me) return void location.assign(BASE + '/app');
  const go = $('#enter .btn'); go.disabled = true; note.className = 'fine'; note.textContent = 'Opening the door…';
  try {
    const r = await fetch(BASE + '/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quick: true, name: name.value.trim(), another: another === name.value.trim() }) }), d = await r.json();
    if (d.taken) {
      another = name.value.trim(); const a = document.createElement('a'); a.href = BASE + '/app'; a.textContent = 'sign in'; note.className = 'fine problem'; go.textContent = 'I am new'; go.disabled = false;
      note.replaceChildren(`Somebody here is already called ${another}. If that is you, `, a, '. If not, press I am new and you get a number after your name.'); note.scrollIntoView({ block: 'nearest' }); return;
    }
    if (!r.ok) throw new Error(r.status === 429 ? 'Lots of people came in from your network just now. Try again in a while, or make an account in the app.' : r.status === 403 ? 'This server is not taking new people right now.' : d.error);
    localStorage.setItem('cc_token', d.token); location.assign(BASE + '/app');
  } catch (x) { note.className = 'fine problem'; note.textContent = x.message || 'The server did not answer. Try again.'; go.disabled = false; }
});
$('#again').addEventListener('click', (e) => { e.preventDefault(); scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); name.focus({ preventScroll: true }); });

// ---------- the tour ----------
const ICON = { flag: 'M5 21V4M5 5h13l-3 4 3 4H5', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', hash: 'M9 4 7 20M17 4l-2 16M4 9h16M3 15h16', forum: 'M4 5h16v10H9l-5 4zM8 9h8M8 12h5', poll: 'M5 20V11M12 20V4M19 20v-6', speaker: 'M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11', bot: 'M5 9h14v10H5zM12 9V5M9 13.5v1M15 13.5v1M10 4h4', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6z' };
const tabs = [...document.querySelectorAll('[role=tab]')];
for (const t of tabs) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICON[t.dataset.icon]); s.append(p); t.prepend(s); }
const open = (i, focus) => tabs.forEach((t, n) => { const on = n === i; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; document.getElementById(t.getAttribute('aria-controls')).classList.toggle('open', on); if (on && focus) { t.focus(); t.scrollIntoView({ block: 'nearest', inline: 'center' }); } });
tabs.forEach((t, i) => { t.onclick = () => open(i); t.onkeydown = (e) => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); open((i + d + tabs.length) % tabs.length, true); } }; });
open(0);
const face = (n) => { const f = document.createElement('span'); let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0; f.className = 'face c' + h % 6; f.append(runeSvg(n)); return f; };
$('#circle').append(...['maya', 'kai', 'noor', 'theo', 'ines', 'rook', 'juno', 'milo', 'otis', 'ivy', 'finn', 'wren', 'zara', 'luna', 'max', 'ada', 'sol', 'remy', 'pia', 'hugo', 'nell', 'arlo', 'cleo', 'bram'].map(face));
