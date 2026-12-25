// Converune web client. No framework, no external requests. All user text is rendered with DOM text nodes (never innerHTML).
import { codeBlock } from './highlight.js';
import { EMOJI_DATA } from './emoji-data.js';
import { GROUPS, flags, groupOf } from './emoji-groups.js';
import { prepareFile, preparePicture, sizeOf } from './photo.js';
import { runeSvg } from './rune.js';
import { Vault, splitPassword } from './vault.js';
import { Shelf } from './shelf.js';
import { aurora } from './aurora.js';
import { BADGES, besideName, known, pin, COMMUNITY_BADGES, communityPin } from './badges.js';
import { RELICS, ring } from './relics.js';
import { carry, forgetOld } from './carry.js';
import { COLS, ROWS, parseStart, parseJoin, startText, joinText, play } from './game.js';
import { snowSeason, isGreeting, snowfall } from './snow.js';
import { createOutbox } from './outbox.js';
await carry(); // before anything reads what this browser has saved
const BASE = document.querySelector('meta[name=base]').content;
const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('aria-') || k.startsWith('data-') || k === 'role') e.setAttribute(k, String(v)); else e[k] = v;
  }
  for (const kid of kids) if (kid !== null && kid !== undefined && kid !== false) e.append(kid);
  return e;
}

// ---------- preferences (local only) ----------
const PREFS_KEY = 'cc_prefs';
const prefs = Object.assign({ linkPreviews: false, vol: {}, theme: 'auto', accent: '', density: 'comfortable', font: 'sans', scale: '100', sidebar: '252', motion: 'auto', snow: true, notify: 'all', quietFrom: '', quietTo: '', muted: [], members: true, ptt: false, pttKey: 'Backquote', pttRelease: 250, micId: '', speakerId: '', camId: '', echo: true, noise: true, agc: true, volume: 100 }, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'));
function applyPrefs() {
  const h = document.documentElement;
  h.style.fontSize = prefs.scale + '%'; h.style.setProperty('--rail-width', prefs.sidebar + 'px');
  if (prefs.theme === 'midnight') prefs.theme = 'dark'; // Midnight became the default dark theme
  h.dataset.theme = prefs.theme; h.dataset.density = prefs.density; h.dataset.font = prefs.font; h.dataset.motion = prefs.motion;
  if (prefs.accent && prefs.theme !== 'contrast') h.style.setProperty('--ember', prefs.accent); else h.style.removeProperty('--ember');
  letItSnow();
}
/** Christmas: the hat is for everybody who wants it, falling snow only where motion is welcome and never under High contrast text. */
let snow = null; const still = matchMedia('(prefers-reduced-motion: reduce)'), greeted = new Set(); still.addEventListener('change', () => letItSnow());
function letItSnow() {
  const on = snowSeason() && prefs.snow; document.documentElement.classList.toggle('snowy', on);
  const fall = on && !still.matches && prefs.motion !== 'reduce' && prefs.theme !== 'contrast'; if (fall) snow ??= snowfall($('#chat'));
  snow?.on(fall); if (fall) snow.look();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => letItSnow()); setInterval(letItSnow, 600_000); // it stops by itself after New Year's Day, also in a tab left open
function savePrefs() { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); applyPrefs(); tellWants(); }
applyPrefs();
// ---------- icons (inline SVG, drawn for this project; no icon font or third-party files) ----------
const ICONS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5', reply: 'M10 9V5l-7 7 7 7v-4c5 0 8.5 1.5 11 5-1-5-4-10-11-11z', thread: 'M4 5h16v10H9l-5 4z M8 9h8M8 12h5',
  forward: 'M14 9V5l7 7-7 7v-4c-5 0-8.5 1.5-11 5 1-5 4-10 11-11z', share: 'M12 3v12M7 8l5-5 5 5M5 13v6h14v-6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', bookmark: 'M6 3h12v18l-6-4-6 4z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1', edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  flag: 'M5 21V4M5 4h12l-2 4 2 4H5', smile: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01',
  up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', folder: 'M3 6h6l2 2h10v11H3z',
  poll: 'M5 20V11M12 20V4M19 20v-6', image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15 9.200h.1', heart: 'M12 20C5 15 4 11.500 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 2.500-1 6-8 11z', history: 'M4 12a8 8 0 1 0 2.600-5.900M4 4v4h4M12 8v4.500l3 2', adduser: 'M10 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM3.500 20a6.500 6.500 0 0 1 13 0M19 8v6M16 11h6', more: 'M6 12h.01M12 12h.01M18 12h.01', close: 'M6 6l12 12M18 6 6 18', bellOff: 'M6 17h12l-1.5-2V11a4.5 4.5 0 0 0-7-3.8M6.6 8.6A4.5 4.5 0 0 0 7.5 11v4L6 17M10 20a2 2 0 0 0 4 0M3 3l18 18', bell: 'M6 17h12l-1.5-2V11a4.5 4.5 0 0 0-9 0v4zM10 20a2 2 0 0 0 4 0',
  check: 'M5 12l5 5 9-10', chat: 'M4 5h16v11H9l-5 4z', door: 'M14 4h5v16h-5M10 8l4 4-4 4M14 12H3',
  pin: 'M9 3h6l-1 6 3 3v2H7v-2l3-3zM12 14v7', send: 'M4 12 20 4l-5 16-4-6zM11 14l4-5', horn: 'M3 11l13-6v14L3 13zM7 14v4a2 2 0 0 0 4 0v-2.4M20 10v4', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4', micoff: 'M4 4l16 16M9 9v3a3 3 0 0 0 5 2M15 10V6a3 3 0 0 0-5.5-1.7M6 11a6 6 0 0 0 9 5M12 17v4',
  headphones: 'M4 15v-3a8 8 0 0 1 16 0v3M4 15a2 2 0 0 1 2-2h1v6H6a2 2 0 0 1-2-2zM20 15a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2z', headphonesoff: 'M4 4l16 16M4 15v-3a8 8 0 0 1 12-6.9M20 12v3a2 2 0 0 1-2 2h-1M7 13H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h1z',
  video: 'M3 7h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3zM16 11l5-3v8l-5-3', videooff: 'M4 4l16 16M3 7h8M14 8v1M16 11l5-3v8l-3-1.8M14 15v2H3V9',
  screen: 'M3 4h18v12H3zM8 20h8M12 16v4', leave: 'M3 14c4-4 14-4 18 0l-2 3-4-1v-2a9 9 0 0 0-6 0v2l-4 1z',
  cal: 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', book: 'M12 6c-2-1.500-5-2-8-1.500V18c3-.500 6 0 8 1.500 2-1.500 5-2 8-1.500V4.500c-3-.500-6 0-8 1.500zM12 6v13.500',
  plus: 'M12 5v14M5 12h14', login: 'M5 12h14M13 6l6 6-6 6', compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z', mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  users: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a6 6 0 0 1 3 6', hash: 'M5 9h14M5 15h14M10 4L8 20M16 4l-2 16',
  speaker: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11', sliders: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M13 4v4M7 10v4M15 16v4',
};
function icon(name) { const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', ICONS[name]); svg.append(path); return svg; }
function setIcon(btn, name, label) { btn.replaceChildren(icon(name)); if (label) { btn.title = label; btn.setAttribute('aria-label', label); } }

/** The badge of a whole community, to stand after its name. */
const commBadge = (c) => (COMMUNITY_BADGES[c?.badge] ? [el('span', { className: 'badge2', title: COMMUNITY_BADGES[c.badge][0] + ': ' + COMMUNITY_BADGES[c.badge][1], role: 'img', 'aria-label': COMMUNITY_BADGES[c.badge][0] }, communityPin(c.badge))] : []);
function badgeEls(list) { return besideName(list).map((b) => el('span', { className: 'badge2', title: BADGES[b][0], role: 'img', 'aria-label': BADGES[b][0] }, pin(b))); }
// ---------- state ----------
const S = {
  token: localStorage.getItem('cc_token'), me: null, config: { iceServers: [] },
  communities: [], dms: [], requests: [], mode: 'community', cur: null, chan: null,
  msgs: new Map(), maxRev: 0, minSeq: Infinity, hasOlder: false, pending: new Map(), staged: [], replyTo: null,
  names: new Map(), presence: new Map(), ws: null, retry: 0, raw: new Map(), e2ee: null, e2eeError: null, settingUp: new Set(),
};
const isAdminRole = (r) => r === 'owner' || r === 'admin';

async function api(method, path, body, raw) {
  const isBlob = typeof Blob !== 'undefined' && body instanceof Blob;
  const r = await fetch(BASE + '/api' + path, {
    method,
    headers: { ...(body !== undefined && !isBlob ? { 'content-type': 'application/json' } : {}), ...(S.token ? { authorization: 'Bearer ' + S.token } : {}) },
    body: body === undefined ? undefined : isBlob ? body : JSON.stringify(body),
  }).catch((e) => { throw Object.assign(new Error('no connection'), { offline: true, cause: e }); });
  if (raw) return r;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && d.error === 'authentication required' && S.token) { sessionStorage.setItem('cc_out', '1'); signedOut(); }
    throw Object.assign(new Error(d.error || r.statusText), { status: r.status, data: d });
  }
  return d;
}
let toastTimer;
function toast(t, ms) { const n = $('#toast'); n.textContent = t; n.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => n.classList.remove('show'), ms ?? Math.min(7000, 2000 + String(t).length * 45)); } // longer messages stay longer
const download = (name, text) => saveFile(name, new Blob([text], { type: 'application/json' }));
function saveFile(name, blob) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href),30000);
}

// ---------- dialogs (native <dialog>: focus trap, Esc to close) ----------
async function ask(title, fields = [], { ok = 'OK', content, onOpen, cancel, needsOk, focus } = {}) {
  // A previous dialog may still be closing; let its queued 'close' event fire first so it cannot resolve this one.
  if ($('#dlg').open) $('#dlg').close();
  await sleep(0);
  return new Promise((resolve) => {
    const d = $('#dlg'), body = $('#dlgBody');
    $('#dlgTitle').textContent = title; $('#dlgOk').textContent = ok; $('#dlgOk').hidden = !fields.length && !needsOk && !content?.dataset?.needsOk;
    $('#dlgCancel').textContent = cancel ?? (fields.length ? 'Cancel' : 'Close');
    body.replaceChildren(...fields.map((f) => el('label', {}, f.label, f.type === 'select'
      ? el('select', { name: f.name }, ...f.options.map(([v, t]) => el('option', { value: v, textContent: t, selected: f.value !== undefined && String(f.value) === String(v) })))
      : el(f.name === 'content' || f.name === 'body' ? 'textarea' : 'input', { name: f.name, ...(f.name === 'content' || f.name === 'body' ? { rows: 4 } : { type: f.type ?? 'text' }), required: f.required !== false, ...(f.min ? { minLength: f.min } : {}), maxLength: f.max ?? 200, placeholder: f.placeholder ?? '', value: f.value ?? '', autocomplete: 'off' }))));
    if (content) body.append(content);
    const done = () => { if (d.open) return; d.removeEventListener('close', done); resolve(d.returnValue === 'ok' ? Object.fromEntries(new FormData($('#dlgForm'))) : null); };
    d.addEventListener('close', done); d.returnValue = '';
    d.showModal(); onOpen?.();
    (focus ?? body.querySelector('input,select,textarea') ?? $('#dlgForm button:not([hidden])')).focus({ preventScroll: true }); d.scrollTop = body.scrollTop = 0; // start reading at the top
  });
}
const closeDlg = () => $('#dlg').close();
/** Opens the dialog out of the button that was pressed, on screens wide enough for that; phones get a sheet from the bottom. `side` puts it next to a person instead of above a button. */
function popFrom(anchor, side = false) {
  const d = $('#dlg'), outside = (e) => { if (e.target === d) d.close(); }; d.classList.add('pop'); d.addEventListener('click', outside);
  d.addEventListener('close', () => { d.classList.remove('pop', 'placed'); d.removeEventListener('click', outside); }, { once: true });
  return () => {
    if (innerWidth <= 700 || !anchor?.isConnected) return; const a = anchor.getBoundingClientRect(), w = d.offsetWidth, h = d.offsetHeight, fit = (v, max) => Math.round(Math.max(8, Math.min(v, max - 8)));
    const x = side ? (a.right + 12 + w < innerWidth - 8 ? a.right + 12 : a.left - w - 12) : a.left + a.width / 2 > innerWidth / 2 ? a.right - w : a.left, y = side ? a.top - 40 : a.top - h - 10 > 8 ? a.top - h - 10 : a.bottom + 10;
    d.style.setProperty('--mx', fit(x, innerWidth - w) + 'px'); d.style.setProperty('--my', fit(y, innerHeight - h) + 'px'); d.classList.add('placed');
  };
}
const showSecret = (id, secret) => ask('App credentials', [], { content: el('div', {}, el('p', { textContent: 'The secret is shown once. Keep it on your server, never in a web page.' }), el('label', {}, 'Client ID', el('code', { className: 'blk', textContent: id })), el('label', {}, 'Client secret', el('code', { className: 'blk', textContent: secret }))) });
const section = (title) => el('h3', { textContent: title });
const item = (left, ...acts) => el('div', { className: 'item' }, left, el('span', { className: 'acts' }, ...acts));
const btn = (text, onclick, cls = 'ghost') => el('button', { type: 'button', textContent: text, className: cls, onclick });

// ---------- menus ----------
// Reshapes a box of buttons into a compact menu: each .row becomes a group, buttons get an icon picked from their label,
// destructive buttons collect in a last group. On wide screens it opens next to the pointer; on phones it is a bottom sheet.
let lastPointer = { x: 0, y: 0, t: 0 };
document.addEventListener('pointerdown', (e) => { lastPointer = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);
document.addEventListener('contextmenu', (e) => { lastPointer = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);
const MENU_ICONS = [[/^reply/i, 'reply'], [/thread/i, 'thread'], [/^forward/i, 'forward'], [/share/i, 'share'], [/link/i, 'link'], [/save|unsave/i, 'bookmark'], [/remind|^in |tomorrow|saturday/i, 'bell'], [/draw/i, 'edit'], [/poll/i, 'poll'], [/photo/i, 'image'], [/voice message/i, 'mic'], [/schedule/i, 'clock'], [/sticker/i, 'smile'], [/^gif/i, 'image'],
  [/^copy/i, 'copy'], [/^edit|rename/i, 'edit'], [/pin/i, 'pin'], [/delete|remove|ban|kick/i, 'trash'], [/report/i, 'flag'], [/emoji|react/i, 'smile'],
  [/move up/i, 'up'], [/move down/i, 'down'], [/folder/i, 'folder'], [/unmute/i, 'bell'], [/mute/i, 'bellOff'], [/read/i, 'check'], [/open/i, 'chat'],
  [/leave/i, 'door'], [/settings|manage/i, 'gear'], [/invite/i, 'users'], [/profile/i, 'users'], [/call/i, 'phone'], [/^new channel/i, 'plus'], [/your roles/i, 'sliders']];
function menu(title, box, anchor) {
  const groups = [], danger = [];
  const take = (b) => { if (b.classList.contains('danger')) danger.push(b); else return b; };
  const rows = box.matches('.row') ? [box] : [...box.querySelectorAll(':scope > .row')];
  const extras = [...box.children].filter((c) => !rows.includes(c));
  for (const r of rows) { const g = [...r.querySelectorAll(':scope > button')].map(take).filter(Boolean); if (g.length) groups.push(g); }
  const out = el('div', { className: 'menu', role: 'menu' }, ...extras);
  for (const g of [...groups, danger].filter((g) => g.length)) out.append(el('div', { className: 'mgroup', role: 'group' }, ...g.map((b) => {
    const label = b.textContent.trim(); b.classList.remove('ghost'); b.classList.add('mi'); b.setAttribute('role', 'menuitem');
    const ic = MENU_ICONS.find(([re]) => re.test(label))?.[1]; if (ic && ICONS[ic]) b.prepend(icon(ic));
    return b;
  })));
  const d = $('#dlg'); d.classList.add('asMenu');
  const place = anchor ? popFrom(anchor) : null, recent = !anchor && Date.now() - lastPointer.t < 1500 && innerWidth > 700, byPointer = Date.now() - lastPointer.t < 1500;
  d.classList.toggle('at', recent);
  // Beside the pointer, on whichever side there is room, and always whole: measured once it is open, since menus differ a lot in height.
  const at = { ...lastPointer }, beside = () => { const w = d.offsetWidth, h = d.offsetHeight; d.style.setProperty('--mx', Math.max(8, at.x + w + 8 > innerWidth ? at.x - w : at.x) + 'px'); d.style.setProperty('--my', Math.max(8, Math.min(at.y, innerHeight - h - 8)) + 'px'); };
  const outside = (e) => { if (e.target === d) d.close(); };
  if (!anchor) d.addEventListener('click', outside);
  d.addEventListener('close', () => { d.classList.remove('asMenu', 'at'); d.removeEventListener('click', outside); }, { once: true });
  out.tabIndex = -1; out.onkeydown = (e) => { // arrow keys, as in any menu
    const all = [...out.querySelectorAll('button')], i = all.indexOf(document.activeElement), step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) return;
    e.preventDefault(); all[(i < 0 ? (step > 0 ? 0 : all.length - 1) : i + step + all.length) % all.length]?.focus();
  };
  // Opened with a mouse or finger nothing is picked yet; opened with the keyboard the first entry is.
  return ask(title, [], { content: out, focus: byPointer ? out : out.querySelector('button'), onOpen: place ?? (recent ? beside : undefined) });
}

// ---------- safe Markdown (DOM only) ----------
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(~~[^~\n]+~~)|(https?:\/\/[^\s<]+)|(@[A-Za-z0-9_]{3,32})|(\|\|[^|\n]+\|\|)|(__[^_\n]+__)|(#[\w-]+)|(<t:\d{1,11}(?::[tTdDfFR])?>)|(<@&[\w-]{1,40}>)|(<s?:[A-Za-z0-9_]{2,32}:[0-9a-f-]{36}>)/g;
function inline(s, parent) {
  let last = 0;
  for (const m of s.matchAll(INLINE)) {
    if (m.index > last) withEmoji(parent, s.slice(last, m.index));
    const t = m[0];
    if (m[1]) parent.append(el('code', { textContent: t.slice(1, -1) }));
    else if (m[2]) parent.append(el('strong', { textContent: t.slice(2, -2) }));
    else if (m[3]) parent.append(el('em', { textContent: t.slice(1, -1) }));
    else if (m[4]) parent.append(el('s', { textContent: t.slice(2, -2) }));
    else if (m[5]) {
      const url = t.replace(/[.,!?);:]+$/, '');
      try { const u = new URL(url); if (u.protocol === 'http:' || u.protocol === 'https:') parent.append(el('a', { href: u.href, textContent: url, target: '_blank', rel: 'noopener noreferrer nofollow' })); else parent.append(url); } catch { parent.append(url); }
      parent.append(t.slice(url.length));
    } else if (m[7]) {
      const sp = el('span', { className: 'spoiler', tabIndex: 0, role: 'button', 'aria-label': 'Spoiler, activate to reveal', title: 'Click to reveal' });
      sp.append(el('span', { textContent: t.slice(2, -2) }));
      const reveal = () => { sp.classList.add('shown'); sp.removeAttribute('role'); sp.removeAttribute('aria-label'); };
      sp.onclick = reveal; sp.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); reveal(); } };
      parent.append(sp);
    } else if (m[9]) {
      const ch = S.cur?.channels.find(c => c.name === t.slice(1));
      parent.append(ch ? btn(t,() => { closeDlg(); navigate(ch.id); },'link mention') : t);
    } else if (m[10]) {
      const [,seconds,style] = t.slice(1,-1).split(':');
      const dt = new Date(Number(seconds)*1000), delta = (dt.getTime()-Date.now())/1000;
      const [unit,scale] = Math.abs(delta) >= 86400 ? ['day',86400] : Math.abs(delta) >= 3600 ? ['hour',3600] : Math.abs(delta) >= 60 ? ['minute',60] : ['second',1];
      const text = style === 'R' ? new Intl.RelativeTimeFormat(undefined,{numeric:'auto'}).format(Math.round(delta/scale),unit) :
        dt.toLocaleString(undefined,{dateStyle:style === 't' || style === 'T' ? undefined : style === 'd' ? 'short' : style === 'F' ? 'full' : 'long', timeStyle:style === 'd' || style === 'D' ? undefined : style === 'T' ? 'medium' : 'short'});
      parent.append(el('time',{className:'mention',dateTime:dt.toISOString(),title:dt.toLocaleString(),textContent:text}));
    } else if (m[11]) {
      const id = t.slice(3, -1), comm = S.mode === 'community' ? S.cur : null, ro = comm?.roles?.find((r) => r.id === id);
      const sp = el('span', { className: 'mention role' + (ro && comm.roleIds?.includes(id) ? ' me' : ''), textContent: '@' + (ro ? ro.name : 'deleted-role') });
      if (ro?.color) sp.style.setProperty('--role', ro.color);
      parent.append(sp);
    } else if (m[12]) { const far = FAR_ONE.exec(t); parent.append(emojiImg(far[1], far[2])); }
    else if (m[8]) parent.append(el('u', { textContent: t.slice(2, -2) }));
    else parent.append(el('span', { className: t === '@' + S.me?.username || t === '@everyone' || t === '@here' ? 'mention me' : 'mention', textContent: t }));
    last = m.index + t.length;
  }
  if (last < s.length) withEmoji(parent, s.slice(last));
}
function md(text) {
  const frag = document.createDocumentFragment();
  if (/^@forwarded\s/.test(text)) { text = text.replace(/^@forwarded\s+/, ''); frag.append(el('span', { className: 'fwdmark', textContent: '↪ Forwarded' })); }
  if (/^@silent\s/.test(text)) { text = text.replace(/^@silent\s+/, ''); frag.append(el('span', { className: 'silentmark', title: 'Sent without a notification', role: 'img', 'aria-label': 'Silent message', textContent: '🔕 ' })); }
  for (const part of text.split(/(```[\s\S]*?```)/g)) {
    if (part.length >= 6 && part.startsWith('```') && part.endsWith('```')) { { const pre = codeBlock(part.slice(3, -3), el); pre.append(el('button', { type: 'button', className: 'copyCode', textContent: 'Copy', 'aria-label': 'Copy code', onclick: async (e) => { e.stopPropagation(); const b = e.currentTarget; try { await navigator.clipboard.writeText(pre.querySelector('code').textContent); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed'; } setTimeout(() => { b.textContent = 'Copy'; }, 2000); } })); frag.append(pre); } continue; }
    const lines = part.split('\n');
    lines.forEach((line, i) => {
      const q = line.startsWith('> '), h = /^(#{1,3}) (.+)$/.exec(line), li = /^[-*] (.+)$/.exec(line), sub = /^-# (.+)$/.exec(line);
      const node = el(q ? 'blockquote' : h ? 'h' + (h[1].length + 3) : li ? 'div' : sub ? 'small' : 'span');
      if (h) node.className = 'mdh'; if (li) node.className = 'mdli';
      inline(q ? line.slice(2) : h ? h[2] : li ? li[1] : sub ? sub[1] : line, node);
      if (li) node.prepend('• ');
      frag.append(node);
      if (!q && !h && !li && !sub && i < lines.length - 1) frag.append(document.createElement('br'));
    });
  }
  return frag;
}

// ---------- auth ----------
// ---------- saved accounts (switch without signing in again) ----------
// Each entry is a session token for an account signed in on this device; encryption keys are already stored per account.
const ACCOUNTS_KEY = 'cc_accounts', MAX_ACCOUNTS = 5;
const savedAccounts = () => { try { const a = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]'); return Array.isArray(a) ? a.filter((x) => x && x.id && x.token && x.username) : []; } catch { return []; } };
const storeAccounts = (list) => { if (list.length) localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list.slice(0, MAX_ACCOUNTS))); else localStorage.removeItem(ACCOUNTS_KEY); };
function rememberAccount() { if (!S.me || !S.token) return; storeAccounts([{ id: S.me.id, username: S.me.username, token: S.token }, ...savedAccounts().filter((a) => a.id !== S.me.id && a.token !== S.token)]); }
function forgetAccount(token) { storeAccounts(savedAccounts().filter((a) => a.token !== token)); }
function switchAccount(a) { localStorage.setItem('cc_token', a.token); location.reload(); }
function addAccount() { localStorage.removeItem('cc_token'); location.reload(); } // keeps this account's session for switching back
function signedOut() { try { sessionStorage.removeItem(DRAFT_KEY()); sessionStorage.removeItem('cc_outbox_' + S.me?.id); } catch {} drafts.clear(); accepted.clear(); draftChannel = null; field.value = ''; S.pending.clear(); for (const t of readTimers.values()) clearTimeout(t); readTimers.clear(); forgetAccount(S.token); S.token = null; localStorage.removeItem('cc_token'); for (const k of Object.keys(localStorage)) if (k.startsWith('cc_cache_')) localStorage.removeItem(k); location.reload(); }
async function showRecovery(code) {
  await ask('Save your recovery code', [], { cancel: 'I have saved it', content: el('div', {}, el('p', { textContent: 'Keep this somewhere safe. It lets you choose a new password if you forget yours, and it opens your saved messages. It is shown once.' }), el('code', { className: 'blk', id: 'rc', textContent: code }),
    btn('Copy code', async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(code); b.textContent = 'Copied'; } catch { b.textContent = 'Press and hold the code to copy it'; } }, 'ghost')) });
}
const supportsKeys = !!globalThis.PublicKeyCredential?.parseCreationOptionsFromJSON && !!globalThis.PublicKeyCredential?.parseRequestOptionsFromJSON;
const optional = (c) => c?.signin ?? { email: false, providers: [] };
if (!S.token) api('GET','/config').then(c => {
  S.config = c; $('#keyLogin').hidden = !supportsKeys || !c.passkeys; const w = optional(c);
  for (const b of document.querySelectorAll('#ways .way')) { b.hidden = !w.providers.includes(b.dataset.way); b.onclick = () => useProvider(b.dataset.way); }
  $('#mailLogin').hidden = !w.email; $('#ways').hidden = !w.email && !w.providers.length; if (w.email) $('#nameLabel').textContent = 'Username or email';
}).catch(() => {});
$('#keyLogin').onclick = async () => {
  try {
    const options = await api('POST','/passkeys/options',{});
    const response = await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)});
    const d = await api('POST','/passkeys/login',{challenge:options.challenge,response:response.toJSON(),totp:$('#totpRow input').value});
    S.token = d.token; localStorage.setItem('cc_token',d.token); boot();
  } catch (e) {
    if (e.data?.totp) { $('#totpRow').hidden = false; $('#totpRow input').focus(); }
    $('#authErr').textContent = e.message;
  }
};
// Every password goes out as its derived half. An account from before that change is asked for the password itself once, and is then moved over.
async function sendPassword(method, path, body, field = 'password', username = S.me?.username) {
  const { auth, key } = await splitPassword(username, body[field]);
  try { return { d: await api(method, path, { ...body, [field]: auth }), key }; }
  catch (e) { if (!e.data?.legacy) throw e; return { d: await api(method, path, body), key }; }
}
if (!S.token && sessionStorage.getItem('cc_out')) { sessionStorage.removeItem('cc_out'); $('#authErr').textContent = 'You were signed out here, because the password changed or this device was removed. Sign in again.'; }
const tooShort = (pw) => { if (pw.length >= 10) return false; toast('Use at least 10 characters'); return true; };
async function manageKey(action,id) {
  closeDlg(); if (needsPassword()) return;
  const fields = [{name:'password',label:'Current password',type:'password'}];
  if (S.me.totpEnabled) fields.push({name:'totp',label:'Fresh two-factor code',max:6});
  const v = await ask(action,fields,{ok:'Continue',content:action === 'Replace recovery code' ? el('p',{textContent:'Your previous code will immediately stop working.'}) : null});
  if (!v) return;
  try {
    if (action === 'Replace recovery code') { const { recoveryCode } = (await sendPassword('POST','/me/recovery-code',v)).d; await S.vault?.relock({ recovery: recoveryCode }).catch(() => {}); return showRecovery(recoveryCode); }
    if (id) await sendPassword('POST','/me/passkeys/remove',{...v,id});
    else {
      const options = (await sendPassword('POST','/me/passkeys/options',v)).d;
      const response = await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)});
      await api('POST','/me/passkeys/register',{challenge:options.challenge,response:response.toJSON()});
    }
    await showPasskeys();
  } catch (e) { toast(e.message); }
}
async function showPasskeys() {
  closeDlg();
  try {
    const {keys} = await api('GET','/me/passkeys');
    await ask('Passkeys',[],{content:el('div',{},
      el('p',{textContent:'Sign in with a device or security key. After signing in with one, your password is asked once to open your older encrypted messages. Account recovery removes all registered passkeys.'}),
      ...keys.map(k => item(fmtTime(k.createdAt)+' · '+k.id.slice(-6),btn('Remove',() => manageKey('Remove passkey',k.id)))),
      supportsKeys && keys.length < 10 ? btn('Add passkey',() => manageKey('Add passkey')) : null)});
  } catch (e) { toast(e.message); }
}
$('#authForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target), mode = ev.submitter?.value || 'login';
  try {
    const password = f.get('password'); if (mode === 'register' && password.length < 10) throw new Error('Use at least 10 characters for your password');
    $('#authErr').textContent = '';
    if (mode === 'login' && f.get('username').includes('@') && optional(S.config).email) return void await mailMe('signin', f.get('username')); // the password check needs the username, so an address gets a link
    const { d, key } = await sendPassword('POST', '/' + mode, { username: f.get('username'), password, totp: f.get('totp') || undefined }, 'password', f.get('username'));
    S.vaultKeys = { password: key, recovery: d.recoveryCode }; S.token = d.token; localStorage.setItem('cc_token', d.token);
    if (d.recoveryCode) { await showRecovery(d.recoveryCode); await offerEmail(f.get('username'), password); }
    boot();
  } catch (e) {
    if (e.data?.totp) { $('#totpRow').hidden = false; $('#totpRow input').focus(); }
    $('#authErr').textContent = e.message;
  }
});
// Opened from an invite without an account: the place you are joining comes first, and a name is enough to go in.
const hashInvite = () => location.hash.match(/^#\/invite\/([\w-]+)/)?.[1];
$('#guestBtn').onclick = () => { $('#joinTag').textContent = 'Come on in'; $('#joinName').textContent = 'What is your name?'; $('#joinAbout').textContent = 'You start in the official Converune rune.'; $('#joinGo').textContent = 'Go in'; $('#joinForm').hidden = false; $('#authForm').hidden = $('#authTag').hidden = true; $('#joinForm input').focus(); };
async function showInvite() {
  const code = hashInvite(); if (!code || S.token) return;
  let card; try { card = await api('GET', '/invites/' + code); } catch (e) { $('#authErr').textContent = e.message === 'invalid invite' ? 'This invite has expired or does not exist' : e.message; return; }
  const quick = card.registration !== 'closed';
  $('#joinName').replaceChildren(card.name, ...commBadge(card));
  $('#joinAbout').textContent = [card.description, `${card.members} ${card.members === 1 ? 'member' : 'members'}`, card.encrypted ? 'End-to-end encrypted' : ''].filter(Boolean).join(' · ');
  $('#joinIntro').hidden = !card.intro && !card.topics?.length; if (!$('#joinIntro').hidden) part('front').then((x) => $('#joinIntro').replaceChildren(x.about(card))).catch(() => {});
  $('#joinForm').hidden = !quick; $('#authForm').hidden = $('#authTag').hidden = quick;
  if (!quick) $('#authTag').textContent = 'Sign in to join ' + card.name + '.';
  document.title = 'Join ' + card.name;
}
$('#joinSignIn').onclick = () => { $('#joinForm').hidden = true; $('#authForm').hidden = $('#authTag').hidden = false; $('#authTag').textContent = hashInvite() ? 'Sign in to join ' + $('#joinName').textContent + '.' : 'Welcome back.'; $('#authForm input').focus(); };
$('#joinForm').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const code = hashInvite(), go = $('#joinGo'); go.disabled = true; $('#joinErr').textContent = '';
  try {
    const d = await api('POST', '/register', { quick: true, name: new FormData(ev.target).get('name'), ...(code ? { invite: code } : {}) });
    S.token = d.token; localStorage.setItem('cc_token', d.token); S.joining = code; await boot();
  } catch (e) { $('#joinErr').textContent = e.message === 'invalid invite' ? 'This invite has expired or does not exist' : e.message; }
  finally { go.disabled = false; }
});
const THEMES = [['auto', 'Match system'], ['light', 'Snow'], ['dark', 'Pine'], ['ember', 'Ember'], ['tide', 'Tide'], ['dusk', 'Dusk'], ['blossom', 'Blossom'], ['graphite', 'Graphite'], ['contrast', 'High contrast']];
function themePicker() {
  const box = el('div', { className: 'themes', role: 'group', 'aria-label': 'Theme' });
  for (const [id, name] of THEMES) { const b = el('button', { type: 'button', 'aria-pressed': prefs.theme === id, onclick: () => { prefs.theme = id; savePrefs(); for (const o of box.children) o.setAttribute('aria-pressed', o === b); } }, el('span', { className: 'swatch', 'data-theme': id === 'auto' ? 'dark' : id }, el('i'), el('i'), el('i')), name); box.append(b); }
  return box;
}
// Links tapped in these apps open in a small browser of their own. It shares nothing with Safari or Chrome, cannot put anything on the
// home screen and cannot send notifications, so an account made there is easily lost.
const inApp = [[/musical_ly|BytedanceWebview|TikTok|\btrill\b/i, 'TikTok'], [/Instagram/i, 'Instagram'], [/FBAN|FBAV|FB_IAB/, 'Facebook'], [/Snapchat/i, 'Snapchat']].find(([re]) => re.test(navigator.userAgent))?.[1] ?? null;
const realBrowser = /iP(hone|ad|od)/.test(navigator.userAgent) ? 'Safari' : 'Chrome';
async function leaveApp() {
  if ($('#dlg').open) closeDlg();
  const link = async () => { const d = await api('POST', '/me/device-links'); return location.origin + BASE + '/app#/device/' + d.code + (S.vault?.share() ? '.' + S.vault.share() : ''); };
  const said = el('p', { role: 'status', className: 'fine', textContent: 'The link works once, for two minutes. Do not send it to anyone: whoever opens it is signed in as you.' });
  const copy = btn('Copy my link', async () => {
    copy.disabled = true; let url;
    try { url = await link(); } catch (e) { copy.disabled = false; return toast(e.message); }
    try { await navigator.clipboard.writeText(url); copy.textContent = 'Copied. Now paste it in ' + realBrowser; }
    catch { said.before(el('input', { className: 'copyme', readOnly: true, value: url, 'aria-label': 'Your link', onclick: (e) => e.target.select() })); copy.textContent = 'Hold the link below to copy it'; }
    setTimeout(() => { copy.disabled = false; copy.textContent = 'Copy my link'; $('.copyme')?.remove(); }, 115_000);
  }, 'btn');
  await ask('Continue in ' + realBrowser, [], { cancel: 'Stay here', content: el('div', {}, el('p', { textContent: `This is ${inApp}'s own little browser. It forgets things, and has no notifications. ${realBrowser} keeps you signed in as ${S.me.username}.` }),
    el('ol', { className: 'steps' }, el('li', { textContent: 'Copy your link' }), el('li', { textContent: `Open ${realBrowser} and paste it in the address bar` })), el('div', { className: 'row' }, copy, S.me.passwordSet === false ? btn('Set a password instead', keepAccount) : null), said) });
}
async function openOnPhone() {
  if ($('#dlg').open) closeDlg();
  let d; try { d = await api('POST', '/me/device-links'); } catch (e) { return toast(e.message); }
  const link = location.origin + BASE + '/app#/device/' + d.code + (S.vault?.share() ? '.' + S.vault.share() : ''), { encode } = await import('./qr.js'), { data, size } = encode(link, { ecc: 'M', border: 2 });
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Code to scan with your other device'); svg.setAttribute('class', 'qr'); path.setAttribute('d', data.flatMap((row, y) => row.map((on, x) => on ? `M${x} ${y}h1v1h-1z` : '')).join('')); svg.append(path);
  const left = el('b', { textContent: '2:00' }), end = Date.now() + d.seconds * 1000, tick = setInterval(() => { const s = Math.max(0, Math.round((end - Date.now()) / 1000)); left.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); if (!s) { clearInterval(tick); if ($('#dlg').contains(svg)) closeDlg(); } }, 500);
  await ask('Open on another device', [], { cancel: 'Done', content: el('div', {}, el('p', { textContent: 'Point your phone camera at this and open the link. It signs you in there as ' + S.me.username + '.' }), svg, el('p', {}, 'Works once, for ', left, '. Do not show it to anyone: whoever opens it is signed in as you.'), btn('Copy the link instead', () => copyText(link))) });
  clearInterval(tick);
}
async function takeDevice() {
  const [, code, share] = location.hash.match(/^#\/device\/([\w-]+)(?:\.([\w-]+\.[\w-]+))?/) ?? []; if (!code) return false;
  history.replaceState(null, '', location.pathname);
  try {
    const { username } = await api('GET', '/device-links/' + code);
    if (!await ask(`Sign in here as ${username}?`, [], { needsOk: true, ok: 'Sign in', content: el('p', { textContent: 'Your runes and direct messages open here too.' }) })) return false;
    const d = await api('POST', '/device-links/' + code); if (share) sessionStorage.setItem('cc_vault_share', share); localStorage.setItem('cc_token', d.token); location.reload(); return true;
  } catch (e) { toast(e.message); return false; }
}
async function keepAccount() {
  if ($('#dlg').open) closeDlg();
  const v = await ask('Keep your account', [{ name: 'newPassword', label: 'Choose a password (10+ characters)', min: 10, type: 'password' }], { ok: 'Save', content: el('p', {}, 'You sign in as ', el('b', { textContent: S.me.username }), '. Without a password or another way in, you lose this account if you sign out, clear your browser or change phone.', S.me.guest ? otherWays() : null) });
  if (!v || tooShort(v.newPassword)) return false;
  try { const { d, key } = await sendPassword('POST', '/me/password', v, 'newPassword'); S.me.passwordSet = true; S.me.guest = false; $('#keepbar').hidden = true; await S.vault?.relock({ password: key, recovery: d.recoveryCode }).catch(() => {}); await showRecovery(d.recoveryCode); toast('Your account is safe to keep'); return true; } catch (e) { toast(e.message); return false; }
}
/** Guests cannot write to strangers or add them until they keep their account. Say so where they are, and carry on with what they wanted afterwards. */
async function guestFirst(e, what, again) {
  if (!e.data?.guest) return toast(e.message); if ($('#dlg').open) closeDlg();
  if (await ask('One thing first', [], { needsOk: true, ok: 'Set a password', cancel: 'Not now', content: el('p', { textContent: `Set a password, then you can ${what}. It keeps this account yours, and keeps throwaway accounts from bothering people.` }) }) && await keepAccount()) await again();
}
const drawKeep = () => { $('#keepbar span').textContent = inApp && S.me?.guest !== false ? `You are in ${inApp}'s browser. Closing it can lose this account.` : S.me?.guest === false ? 'Set a password to read your encrypted messages on other devices too.' : APPLE_TOUCH && !installed() ? 'Safari forgets this account after about a week away. Set a password to keep it.' : "Set a password so you don't lose this account."; $('#keepnow').textContent = S.me?.guest === false ? 'Set a password' : 'Keep my account'; $('#keepbar').hidden = S.me?.passwordSet !== false || Date.now() < Number(localStorage.getItem('cc_keep_later') || 0); };
$('#keepnow').onclick = () => inApp && S.me?.guest !== false ? leaveApp() : keepAccount();
$('#keeplater').onclick = () => { localStorage.setItem('cc_keep_later', Date.now() + 86400_000); drawKeep(); };
const needsPassword = () => { if (S.me.passwordSet !== false) return false; keepAccount(); toast('Set a password first'); return true; };
$('#forgot').onclick = () => optional(S.config).email ? mailMe('reset') : useRecoveryCode();
async function useRecoveryCode() {
  if ($('#dlg').open) closeDlg();
  const v = await ask('Recover your account', [{ name: 'username', label: 'Username', max: 32 }, { name: 'recoveryCode', label: 'Recovery code', max: 40 }, { name: 'newPassword', label: 'New password (10+ characters)', min: 10, type: 'password', max: 200 }], { ok: 'Reset password' });
  if (!v || tooShort(v.newPassword)) return;
  try { const { d, key } = await sendPassword('POST', '/recover', v, 'newPassword', v.username); S.vaultKeys = { password: key, recovery: v.recoveryCode, newRecovery: d.recoveryCode }; S.token = d.token; localStorage.setItem('cc_token', d.token); await showRecovery(d.recoveryCode); boot(); } catch (e) { $('#authErr').textContent = e.message; }
}

// ---------- optional ways in: email, Google, Discord ----------
const WAY = { google: 'Google', discord: 'Discord' };
const say = (text) => { if (S.token) toast(text); else $('#authErr').textContent = text; };
const secret43 = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const proofFields = () => S.me.passwordSet === false ? [] : [{ name: 'password', label: 'Your Converune password', type: 'password' }, ...(S.me.totpEnabled ? [{ name: 'totp', label: 'Two-factor code', max: 6 }] : [])];
const withProof = (method, path, body) => body.password ? sendPassword(method, path, body).then((x) => x.d) : api(method, path, body);
async function mailMe(kind, typed = '') {
  const reset = kind === 'reset', v = await ask(reset ? 'Choose a new password' : 'Sign in with a link', [{ name: 'email', label: 'Your email address', type: 'email', max: 254, value: typed }], { ok: 'Email me',
    content: el('div', {}, el('p', { className: 'fine', textContent: 'Works if you added this address to your account.' }), reset ? btn('Use a recovery code instead', useRecoveryCode) : null) });
  if (!v) return;
  try { await api('POST', '/email/start', { kind, email: v.email }); await ask('Check your email', [], { content: el('p', { textContent: `If ${v.email} belongs to an account, a link is on its way. It works once, for 30 minutes. Look in your spam folder too.` }) }); } catch (e) { say(e.message); }
}
$('#mailLogin').onclick = () => mailMe('signin');
async function offerEmail(username, password) {
  if (!optional(S.config).email) return;
  const v = await ask('Add an email?', [{ name: 'email', label: 'Email address', type: 'email', max: 254 }], { ok: 'Add', cancel: 'Skip', content: el('p', { className: 'fine', textContent: 'Optional. It is only used to sign you in and to choose a new password if you forget yours. Other people never see it.' }) });
  if (v) try { await sendPassword('PUT', '/me/email', { email: v.email, password }, 'password', username); toast('Check your email to confirm it'); } catch (e) { toast(e.message); }
}
async function changeEmail() {
  if ($('#dlg').open) closeDlg();
  const v = await ask(S.me.email ? 'Change your email' : 'Add an email', [{ name: 'email', label: 'Email address', type: 'email', max: 254 }, ...proofFields()], { ok: 'Send a link', content: el('p', { className: 'fine', textContent: 'Used to sign you in and to choose a new password if you forget yours. Other people never see it.' }) });
  if (!v) return;
  try { const d = await withProof('PUT', '/me/email', v); if (!d.already) S.me.emailPending = v.email.trim().toLowerCase(); toast(d.already ? 'That is already your email' : 'Check your email and open the link to confirm it'); } catch (e) { toast(e.message); }
}
/** Google or Discord: to sign in, or with `link` to connect it to the account that is signed in. */
async function useProvider(p, link = false) {
  let proof = {};
  if (link) { if ($('#dlg').open) closeDlg(); const f = proofFields(); if (f.length) { proof = await ask('Connect ' + WAY[p], f, { ok: 'Continue' }); if (!proof) return; } }
  try {
    const secret = secret43(), hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
    const challenge = btoa(String.fromCharCode(...hash)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    const { url } = await withProof('POST', `/auth/${p}/start`, { challenge, link, ...proof });
    localStorage.setItem('cc_way', JSON.stringify({ secret, then: hashInvite() ? location.hash : '', at: Date.now() })); location.assign(url);
  } catch (e) { say(e.message); }
}
const otherWays = () => { const w = optional(S.config); return w.email || w.providers.length ? el('div', {}, el('p', { className: 'fine', textContent: 'Or keep it another way:' }), el('div', { className: 'row' }, ...w.providers.map((p) => btn('Connect ' + WAY[p], () => useProvider(p, true))), w.email ? btn('Add an email', changeEmail) : null)) : null; };
async function dropWay(title, path, warn) {
  closeDlg(); const v = await ask(title, proofFields(), { ok: 'Remove', needsOk: true, content: el('p', { textContent: warn }) }); if (!v) return;
  try { await withProof('DELETE', path, v); Object.assign(S.me, (await api('GET', '/me')).user); drawKeep(); toast('Removed'); } catch (e) { toast(e.message); }
}
const waysSection = (user) => {
  const w = optional(S.config), linked = new Map((user.linked ?? []).map((x) => [x.provider, x.name])), rows = [];
  if (w.email || user.email) rows.push(item(el('span', { textContent: 'Email: ' + (user.email ?? (user.emailPending ? user.emailPending + ' (open the link we sent to confirm)' : 'not added')) }), w.email ? btn(user.email ? 'Change' : 'Add', changeEmail) : null, user.email ? btn('Remove', () => dropWay('Remove your email?', '/me/email', 'You can no longer use it to sign in or to choose a new password.')) : null));
  for (const p of Object.keys(WAY)) if (linked.has(p)) rows.push(item(el('span', { textContent: `${WAY[p]}: ${linked.get(p)}` }), btn('Disconnect', () => dropWay(`Disconnect ${WAY[p]}?`, '/me/linked/' + p, `You can no longer sign in with ${WAY[p]}.`)))); else if (w.providers.includes(p)) rows.push(item(el('span', { textContent: WAY[p] + ': not connected' }), btn('Connect', () => useProvider(p, true))));
  return rows.length ? [section('Ways to sign in'), ...rows] : [];
};
const comeIn = (d, keys = null) => { const again = !!S.token; S.vaultKeys = keys; S.token = d.token; localStorage.setItem('cc_token', d.token); if (again) location.reload(); else return boot(); };
/** Asks again with a two-factor code when the account has one. */
async function withCode(send) {
  try { return await send(); } catch (e) { if (!e.data?.totp) throw e; }
  const v = await ask('Two-factor code', [{ name: 'totp', label: '6-digit code from your authenticator app', max: 6 }], { ok: 'Continue' }); return v ? send(v.totp) : null;
}
/** Back from Google or Discord, or opened from an email. */
async function takeArrival() {
  const [, what, rest] = location.hash.match(/^#\/(auth|mail)\/([\w.-]+)$/) ?? []; if (!what) return false;
  history.replaceState(null, '', location.pathname);
  try { await (what === 'auth' ? fromProvider(rest) : fromMail(rest)); } catch (e) { say(e.message); }
  return true;
}
async function fromProvider(rest) {
  let mine = null; try { mine = JSON.parse(localStorage.getItem('cc_way')); } catch { /* nothing started here */ } localStorage.removeItem('cc_way');
  if (!rest.startsWith('t.')) return say(rest === 'cancelled' ? 'Sign-in was cancelled' : rest === 'expired' ? 'That took too long. Try again' : 'That did not work. Try again');
  if (!mine?.secret) return say('This was started in another browser. Try again here');
  const base = { ticket: rest.slice(2), secret: mine.secret }, back = () => { if (mine.then) history.replaceState(null, '', location.pathname + mine.then); };
  let d = await withCode((totp) => api('POST', '/auth/finish', { ...base, totp })); if (!d) return;
  if (d.linked) { Object.assign(S.me, (await api('GET', '/me')).user); drawKeep(); return toast(WAY[d.linked] + ' is connected'); }
  if (d.fresh) {
    let name = d.suggest, wrong = '';
    for (let made = false; !made;) {
      const keep = el('input', { type: 'checkbox', name: 'keepEmail' });
      const v = await ask('Pick a username', [{ name: 'username', label: 'Username', max: 32, value: name }], { ok: 'Create account', content: el('div', {}, wrong ? el('p', { role: 'alert', textContent: wrong }) : null, el('p', { className: 'fine', textContent: `Letters, numbers and _. ${WAY[d.provider]} is not told, and nobody here sees your ${WAY[d.provider]} name.` }), d.email ? el('label', { className: 'check' }, keep, ` Also use ${d.email} to get back in`) : null, el('p', { className: 'fine' }, 'By creating an account you agree to the ', el('a', { href: BASE + '/legal/terms', target: '_blank', textContent: 'Terms' }), ' and ', el('a', { href: BASE + '/legal/privacy', target: '_blank', textContent: 'Privacy Policy' }), '.')) });
      if (!v) return; name = v.username.trim();
      try { d = await api('POST', '/auth/finish', { ...base, username: name, keepEmail: v.keepEmail === 'on' }); made = true; } catch (e) { if (!/username/.test(e.message)) throw e; wrong = e.message; }
    }
  }
  back(); await comeIn(d);
}
async function fromMail(token) {
  const c = await api('POST', '/email/look', { token });
  if (c.kind === 'verify') {
    if (!await ask('Confirm your email', [], { needsOk: true, ok: 'Confirm', content: el('p', {}, 'Add ', el('b', { textContent: c.email }), ' to the account ', el('b', { textContent: c.username }), '? Only do this if that account is yours.') })) return;
    await api('POST', '/email/use', { token }); if (S.me) { Object.assign(S.me, (await api('GET', '/me')).user); drawKeep(); } return S.token ? toast('Email confirmed') : void await ask('Email confirmed', [], { content: el('p', { textContent: 'You can use it to sign in or to choose a new password.' }) });
  }
  if (c.kind === 'signin') {
    if (!await ask(`Sign in as ${c.username}?`, [], { needsOk: true, ok: 'Sign in', content: el('p', { textContent: 'This signs you in on this device.' }) })) return;
    const d = await withCode((totp) => api('POST', '/email/use', { token, totp })); return d && comeIn(d);
  }
  const v = await ask('Choose a new password', [{ name: 'newPassword', label: 'New password (10+ characters)', min: 10, type: 'password' }, ...(c.totp ? [{ name: 'totp', label: 'Two-factor code', max: 6 }] : [])], { ok: 'Save and sign in', content: el('p', {}, 'For ', el('b', { textContent: c.username }), '. Every other device is signed out.') });
  if (!v) return say('Your password was not changed'); if (tooShort(v.newPassword)) return say('Use at least 10 characters, then open the link again');
  const { d, key } = await sendPassword('POST', '/email/use', { token, ...v }, 'newPassword', c.username);
  if (S.me?.id === d.user.id && S.vault?.raw) { S.token = d.token; await S.vault.relock({ password: key, recovery: d.recoveryCode }).catch(() => {}); }
  if (d.recoveryCode) await showRecovery(d.recoveryCode);
  await comeIn(d, { password: key, newRecovery: d.recoveryCode });
}

// ---------- end-to-end encrypted DMs (MLS; see docs/adr/0003-e2ee.md) ----------
function idbStore(name) {
  const open = new Promise((res, rej) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); }; r.onerror = () => rej(r.error); });
  const tx = async (mode, fn) => { const db = await open; return new Promise((res, rej) => { const t = db.transaction('kv', mode); const out = fn(t.objectStore('kv')); t.oncomplete = () => res(out.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  return {
    getMany: keys => tx('readonly',st => {
      const out = {result:new Map()};
      for (const key of keys) {
        const request = st.get(key);
        request.onsuccess = () => out.result.set(key,request.result);
      }
      return out;
    }),
    history: () => tx('readonly',st => {
      const out = {result:[]};
      const cursor = st.openCursor(IDBKeyRange.bound('pt:', 'pt:~'));
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        const clean = S.e2eeLib.sanitizePayload(row.value);
        if (clean) out.result.push([row.key,clean]);
        row.continue();
      };
      return out;
    }),
    restore: entries => tx('readwrite',st => {
      const out = {result:0};
      for (const [key,value] of entries) {
        const existing = st.get(key);
        existing.onsuccess = () => {
          if (!existing.result || existing.result.t === 'lost') { st.put(value,key); out.result++; }
        };
      }
      return out;
    }),
    clear: () => tx('readwrite',st => st.clear()), get: (k) => tx('readonly', (st) => st.get(k)), set: (k, v) => tx('readwrite', (st) => st.put(v, k)), del: (k) => tx('readwrite', (st) => st.delete(k)) };
}
async function historyBackup(restore) {
  closeDlg();
  const scope = location.origin+BASE+'/'+S.me.id, was = document.querySelector('meta[name=moved-from]')?.content;
  const file = el('input',{type:'file',accept:'.cvhistory','aria-label':'Encrypted history file'});
  const warning = 'Includes cached messages (even previously deleted text) and attachment keys. Media files, account access and live sending keys are excluded. Link this device to the conversation separately.';
  const answer = await ask(restore?'Restore history':'Back up history',
    restore?[{name:'key',type:'password',label:'Backup key',max:60}]:[],
    {needsOk:true,ok:restore?'Restore':'Create backup',content:el('div',{},el('p',{textContent:restore?'Only restore your own trusted file on the same account and server. Existing readable messages will be kept.':warning}),restore?file:null)});
  if (!answer) return;
  try {
    const {sealHistory,openHistory} = await import('./history-backup.js');
    if (restore) {
      if (!file.files.length) return toast('Choose your backup file');
      const open = (s) => openHistory(s,file.files[0],answer.key,S.e2eeLib.sanitizePayload);
      const entries = await open(scope).catch((e) => { if (!was) throw e; return open(was+'/'+S.me.id); }); // a file made at the old address
      const count = await S.e2ee.store.restore(entries);

      await rebuild();
      toast('Restored '+count+' cached entries');
    } else {
      const entries = await S.e2ee.store.history();
      if (!entries.length) return toast('No cached encrypted messages yet');
      const result = await sealHistory(scope,entries);
      const url = URL.createObjectURL(result.file);
      const box = el('div',{},el('p',{textContent:'Save this key separately from your download. It cannot be recovered. Anyone with both can read your backup.'}),
        el('code',{className:'blk',textContent:result.key}),el('a',{href:url,download:'converune.cvhistory',textContent:'Download encrypted history'}));
      try { await ask('Save your backup key',[],{content:box}); }
      finally { box.replaceChildren(); URL.revokeObjectURL(url); }
    }
  } catch (e) { toast(restore?'Cannot restore this file. Check the account, backup and key.':e.message); }
  finally { file.value=''; $('#dlgBody input[name=key]')?.remove(); }
}
async function eraseLocalData() {
  closeDlg();
  if (!await ask('Erase encrypted data', [], {needsOk:true, ok:'Erase',
    content:el('p',{textContent:'Remove the keys and decrypted messages? You will lose access to existing encrypted history on this device. Close other Converune tabs first.'})})) return;
  remember('search','enabled',null);
  try {
    await forgetOld();
    await Promise.all(['concord-e2ee-'+S.me.id,'converune-index:'+BASE+':'+S.me.id].map(name => new Promise((resolve,reject) => {
      const deletion = indexedDB.deleteDatabase(name);
      deletion.onsuccess = () => resolve();
      deletion.onerror = () => reject(deletion.error);
      deletion.onblocked = () => toast('Close other Converune tabs to finish erasing data');
    })));
    location.reload();
  } catch { toast('Could not finish erasing local data. Reload and try again.'); }
}
// Opens the messages saved to this account: with what this device remembers, a scanned code, or the password that was just typed.
async function openVault() {
  const v = S.vault, keys = S.vaultKeys; S.vaultKeys = null;
  const share = sessionStorage.getItem('cc_vault_share'); sessionStorage.removeItem('cc_vault_share');
  if (share) await v.accept(share).catch(() => {});
  let ok = !!v.key || await v.resume();
  if (!ok && keys?.password) {
    ok = await v.open(keys);
    // The password is right, but the saved messages are still locked with an older one (it was reset). Never thrown away without asking.
    S.oldVault = ok ? null : { password: keys.password, recovery: keys.newRecovery };
  }
  if (!ok && S.me.passwordSet === false) ok = await v.open({});
  if (ok && keys) await v.relock({ password: keys.password, recovery: keys.newRecovery }).catch(() => {});
  drawUnlock(); S.shelf?.load().catch((e) => console.warn('shelf', e?.message));
  if (ok) v.store.history().then((rows) => v.fill(rows)).catch(() => {});
}
const drawUnlock = () => { $('#unlockbar span').textContent = S.oldVault ? 'Your saved messages are still locked with your old password.' : 'See your messages on every device.'; $('#unlocknow').textContent = S.oldVault ? 'Unlock' : 'Turn on'; $('#unlockbar').hidden = !S.vault || !!S.vault.key || S.me?.passwordSet === false || Date.now() < Number(localStorage.getItem('cc_unlock_later') || 0); };
$('#unlocklater').onclick = () => { localStorage.setItem('cc_unlock_later', Date.now() + 3 * 86400_000); drawUnlock(); };
async function unlockOld() {
  const now = S.oldVault, again = async () => {
    closeDlg(); if (!await ask('Start again?', [], { needsOk: true, ok: 'Delete and start again', content: el('p', { textContent: 'This deletes the locked copy of your older encrypted messages. It cannot be undone. Devices that can already read them keep their own copy.' }) })) return;
    try { const { vault } = await api('GET', '/me/vault'); await S.vault._create({ password: now.password }, vault?.id); await opened(); } catch (e) { toast(e.message); }
  }, opened = async () => { await S.vault.relock({ password: now.password, recovery: now.recovery }); S.oldVault = null; drawUnlock(); S.shelf?.load().catch(() => {}); vaultTried.clear(); S.vault.store.history().then((rows) => S.vault.fill(rows)).catch(() => {}); if (S.chan?.e2ee) await rebuild(); toast('Done. Your messages follow you now'); };
  const v = await ask('Unlock your saved messages', [{ name: 'old', label: 'Your old password, or your recovery code', type: 'password' }], { ok: 'Unlock', content: el('div', {}, el('p', { className: 'fine', textContent: 'They were locked with your old password, which this server does not have, so it cannot open them for you. Signing in on a device you used before also unlocks them.' }), btn('I have neither', again)) });
  if (!v) return;
  try {
    const plain = v.old.trim().toLowerCase().replace(/-/g, ''), keys = [...(/^[0-9a-f]{20}$/.test(plain) ? [{ recovery: plain }] : []), { password: (await splitPassword(S.me.username, v.old)).key }];
    for (const k of keys) if (await S.vault.open(k)) return void await opened();
    toast('That does not open them');
  } catch (e) { toast(e.message); }
}
$('#unlocknow').onclick = async () => {
  if (S.oldVault) return unlockOld();
  const v = await ask('Your messages, on every device', [{ name: 'password', label: 'Your password', type: 'password' }], { ok: 'Unlock', content: el('p', { className: 'fine', textContent: 'Needed once on this device. Your messages are locked with your password here before they are saved, so this server cannot read them.' }) });
  if (!v) return;
  try { const { key } = await sendPassword('POST', '/me/check-password', v); S.vaultKeys = { password: key }; await openVault(); if (S.oldVault) return void await unlockOld(); vaultTried.clear(); if (S.chan?.e2ee) await rebuild(); toast('Done. Your messages follow you now'); } catch (e) { toast(e.message === 'invalid credentials' ? 'That is not your password' : e.message); }
};
const vaultTried = new Set(), arrivedLive = new Set(); // a message that just came in is read normally, not looked up
async function recall(rows) { // whatever this device cannot read yet may be saved to the account
  if (!S.vault?.key) return;
  const old = rows.filter((m) => m.ciphertext && !m.deleted && !vaultTried.has(m.id) && !arrivedLive.has(m.id)); if (!old.length) return;
  const have = await S.vault.store.getMany(old.map((m) => 'pt:' + m.id)), ids = old.map((m) => m.id).filter((id) => { const p = have.get('pt:' + id); return !p || p.t === 'lost'; });
  ids.forEach((id) => vaultTried.add(id)); if (ids.length) await S.vault.fetch(ids, S.e2eeLib.sanitizePayload).catch(() => ids.forEach((id) => vaultTried.delete(id)));
}
async function initE2ee() {
  try {
    const lib = await import('./e2ee.js'); S.e2eeLib = lib; const { E2EE } = lib;
    const store = idbStore('concord-e2ee-' + S.me.id) /* legacy name kept so existing keys survive the rename */, put = store.set;
    S.vault = new Vault({ api: (m, p, b) => api(m, p, b), store, userId: S.me.id });
    store.set = (k, v, saved) => { if (!saved && k.startsWith('pt:')) S.vault.keep(k.slice(3), v); return put(k, v); };
    S.shelf = new Shelf({ api: (m, p, b) => api(m, p, b), vault: S.vault, onChange: takeDrafts });
    S.e2ee = new E2EE({ api: (m, p, b) => api(m, p, b), store, userId: S.me.id });
    await S.e2ee.init(); await openVault().catch((e) => console.warn('saved messages', e));
    remember('search', 'enabled', null); indexedDB.deleteDatabase('converune-index:' + BASE + ':' + S.me.id); // a search index older versions kept; search reads the messages themselves now
  } catch (e) { S.e2ee = null; S.e2eeError = e.message; console.warn('end-to-end encryption unavailable', e); }
}
// Older messages for a device that joined a direct message later: it asks, your other devices and the other person's answer.
const heard = new Map(); // conversation -> newest device message seen live; a list fetched a moment earlier does not know about it
async function passHistory(d) {
  const key = 'hist:' + d.id, upTo = Math.max(d.history ?? 0, heard.get(d.channelId) ?? 0);
  if (d.kind !== 'dm' || !(upTo > ((await S.e2ee.store.get(key)) ?? 0))) return;
  await S.e2ee.syncDm(d.id); // the new device joined just before it asked
  const rows = [];
  for (let before = ''; rows.length < 4000;) {
    const { messages } = await api('GET', `/channels/${d.channelId}/messages?limit=200${before && '&before=' + before}`);
    rows.unshift(...messages); if (messages.length < 200) break; before = messages[0].seq;
  }
  await recall(rows); await S.e2ee.view(d.id, rows); // reads everything in order first
  const upload = async (blob) => (await api('POST', `/channels/${d.channelId}/attachments`, new Blob([blob]))).id;
  const download = async (id) => { const r = await api('GET', '/files/' + id, undefined, true); if (!r.ok) throw new Error('Older messages could not be fetched'); return new Uint8Array(await r.arrayBuffer()); };
  let got = false;
  for (const m of rows.filter((m) => m.quiet === 2 && !m.deleted)) {
    const p = await S.e2ee.store.get('pt:' + m.id);
    if (p?.t === 'need') await S.e2ee.giveHistory(d.id, d.channelId, { device: p.device, from: m.authorId }, rows, upload);
    else if (p?.t === 'hist') got = await S.e2ee.takeHistory(m.authorId, p, rows, download) || got;
  }
  await S.e2ee.store.set(key, upTo);
  if (got && S.chan?.dmId === d.id) rebuild();
}
async function syncE2ee() {
  if (!S.e2ee) return;
  // Somebody who has only just joined is new here, not somebody we know on a device we do not.
  S.e2ee.onDevice = (account) => { const isNew = Date.now() - (arrived.get(account) ?? 0) < 10 * 60_000; toast(account === S.me.id ? 'You are now signed in here on another device too' : `${S.names.get(account) ?? 'Someone'} ${isNew ? 'joined' : 'is using a new device'}`); };
  try { await S.e2ee.syncWelcomes(); } catch (e) { toast(e.message); }
  for (const d of S.dms) {
    if (d.e2ee && d.ready) try {
      if (!await S.e2ee.hasGroup(d.id)) { if (await S.e2ee.joinSelf(d.id) && d.kind === 'dm') await S.e2ee.askHistory(d.id, d.channelId); }
      else if (!d.hasInfo) { await S.e2ee.syncDm(d.id); d.hasInfo = await S.e2ee.publishInfo(d.id); }
      if (await S.e2ee.hasGroup(d.id)) await passHistory(d);
    } catch (e) { console.warn('conversation keys', e); }
    if (d.e2ee && d.epoch > 1 && await S.e2ee.hasGroup(d.id)) {
      try { await S.e2ee.syncDm(d.id); } catch (e) { toast(e.message); }
    }
    if (!d.e2ee || !d.owner || d.ready || S.settingUp.has(d.id)) continue;
    S.settingUp.add(d.id);
    try { await S.e2ee.setupGroup(d); d.ready = true; } catch (e) { toast(e.message); } finally { S.settingUp.delete(d.id); }
  }
  for (const c of S.communities) {
    if (!c.e2ee) continue;
    try {
      let have = await S.e2ee.hasGroup(c.id);
      if (!have && c.ready) have = await S.e2ee.joinSelf(c.id);
      else if (have && c.ready && !c.hasInfo) { await S.e2ee.syncCommunity(c.id); c.hasInfo = await S.e2ee.publishInfo(c.id); }
      if (!have && c.role === 'owner' && !c.ready && !S.settingUp.has(c.id)) { S.settingUp.add(c.id); try { await S.e2ee.createCommunityGroup(c.id); c.ready = true; } finally { S.settingUp.delete(c.id); } }
      else if (have && c.ready) { await sleep(Math.random() * 900); await S.e2ee.maintainCommunity(c.id); }
    } catch (e) { console.warn('rune encryption', c.name, e); if (S.chan?.cid === c.id) toast(e.message); }
  }
}

async function composerState(ch) {
  const enc = !!ch.e2ee;
  $('#schedbtn').hidden = enc || !!S.chan?.dmId || !['text', 'announce'].includes(ch.kind ?? 'text'); // the server cannot encrypt for you, so only plaintext communities
  const asking = !!ch.dmId && !!S.dms.find((d) => d.id === ch.dmId)?.waiting; $('#attach').hidden = $('#recordNote').hidden = asking; $('#text').placeholder = asking ? 'Say who you are (3 messages until they accept)' : enc ? 'Encrypted message' : 'Message #' + ch.name;
  let ok = true, why = '';
  if (enc) {
    if (!S.e2ee) { ok = false; why = 'Encryption is unavailable in this browser: ' + (S.e2eeError ?? 'unknown error'); }
    else if (!ch.ready) { ok = false; why = ch.owner ? 'Setting up encryption…' : 'Waiting for the other person to finish setting up encryption…'; }
    else if (!(await S.e2ee.hasGroup(gidOf(ch)))) { ok = false; why = 'Opening this chat on this device…'; }
  }
  if (S.chan?.id !== ch.id) return;
  if (ok && ch.kind === 'announce' && !hasPerm('post_announcements')) { ok = false; why = 'Only admins and authorized roles can publish announcements'; }
  if (ok && ch.archived) { ok = false; why = 'Archived thread • read only'; }
  if (ok && ch.canSend === false) { ok = false; why = 'You can read this channel but not post in it'; }
  $('#text').disabled = !ok; $('#send').disabled = !ok; if (!ok) $('#text').placeholder = why;
}
let rebuildGen = 0, rebuildQueued = false;
function scheduleRebuild() { if (rebuildQueued) return; rebuildQueued = true; queueMicrotask(() => { rebuildQueued = false; rebuild(); }); }
let rebuildRun = null;
/** Done once the newest messages are readable, even when another round of decrypting overtook this one. */
function rebuild() { return rebuildRun = rebuildNow(); }
async function rebuildNow() {
  const ch = S.chan; if (!ch?.e2ee || !S.e2ee) return;
  const gen = ++rebuildGen;
  const gid = gidOf(ch);
  if (!(await S.e2ee.hasGroup(gid))) { S.msgs.clear(); render(); return; }
  if (ch.cid) await S.e2ee.syncCommunity(gid).catch((e) => { toast(e.message); });
  if (ch.dmId && [...S.raw.values()].some(m => m.epoch > 1)) {
    await S.e2ee.ensureDmEpoch(gid,Math.max(...[...S.raw.values()].map(m => m.epoch || 1))).catch(e => toast(e.message));
    if (gen !== rebuildGen) return rebuildRun; if (S.chan !== ch) return;
  }
  await recall([...S.raw.values()]);
  const view = await S.e2ee.view(gid, [...S.raw.values()], { community: !!ch.cid });
  if (gen !== rebuildGen) return rebuildRun; if (S.chan !== ch) return;
  S.msgs = new Map(view.map((m) => [m.id, m])); render();
}
const gidOf = (ch) => ch.dmId ?? ch.cid;
function e2eeSend(ch, payload, attachmentIds = [], nonce) { return ch.cid ? S.e2ee.sendCommunity(ch.cid, ch.id, payload, attachmentIds, nonce) : S.e2ee.send(ch.dmId, ch.id, payload, attachmentIds, nonce); }
async function sendEvent(payload) { const msg = await e2eeSend(S.chan, payload); ingest(msg); return msg; }

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out')), ms))]);
// ---------- keeping people safe ----------
const SAFETY = BASE + '/safety', safetyLink = (text) => el('a', { href: SAFETY, target: '_blank', rel: 'noopener', textContent: text });
/** Month and year of birth, asked once. The question does not say which answer is needed, so nobody is nudged to a false one. */
async function askAge() {
  window.__converuneReady = true; const year = new Date().getFullYear(), months = Array.from({ length: 12 }, (_, i) => [String(i + 1).padStart(2, '0'), new Date(2020, i, 1).toLocaleDateString(undefined, { month: 'long' })]);
  for (let wrong = '', why = false, v = {};;) {
    const got = await ask('When were you born?', [{ name: 'month', label: 'Month', type: 'select', value: v.month, options: [['', 'Choose a month'], ...months] }, { name: 'year', label: 'Year', type: 'select', value: v.year, options: [['', 'Choose a year'], ...Array.from({ length: 100 }, (_, i) => [String(year - i), String(year - i)])] }],
      { ok: 'Continue', cancel: 'Why are you asking?', content: el('div', {}, wrong ? el('p', { role: 'alert', textContent: wrong }) : null, why ? el('p', { textContent: 'It decides who can contact you and which channels you see. Nobody else is told. For adults only "adult" is saved, and for others only the month they turn 18.' }) : null, el('p', { className: 'fine' }, 'Please answer truthfully. It is only asked once. ', safetyLink('How Converune keeps people safe'))) });
    if (!got) { why = true; continue; } v = got; if (!v.month || !v.year) { wrong = 'Choose a month and a year.'; continue; }
    try { S.me = (await api('PUT', '/me/birth', { birth: `${v.year}-${v.month}` })).user; return true; }
    catch (e) { if (e.data?.tooYoung) { localStorage.setItem('cc_closed', '1'); signedOut(); return false; } if (e.status === 401) return false; wrong = e.message; }
  }
}
const closedNote = () => { if (!localStorage.getItem('cc_closed')) return false; $('#auth').replaceChildren(el('h1', { textContent: 'You need to be at least 13' }), el('p', { textContent: 'Your account has been closed. You are welcome back when you are old enough.' }), el('p', {}, safetyLink('Help and advice for young people'))); return true; };
/** Reporting somebody or something. Danger to a child comes first and does not ask for details. */
async function report(what, name, send) {
  const kind = { kids: false }, v = await ask('Report ' + what, [{ name: 'why', label: 'What is wrong?', type: 'select', options: [['', 'Choose one'], ['child', 'A child is in danger or shown sexually'], ['harm', 'Threats, bullying or hate'], ['sexual', 'Unwanted sexual messages or pictures'], ['scam', 'Scam, spam or pretending to be someone'], ['other', 'Something else']] }, { name: 'reason', label: 'Anything else we should know? (optional)', max: 400, required: false }],
    { ok: 'Send report', content: el('p', { className: 'fine' }, `${name} is not told who reported them. If somebody is in danger right now, call the police first. `, safetyLink('Where to get help')) }); if (!v) return;
  if (!v.why) { toast('Choose what is wrong first'); return report(what, name, send); }
  const label = { harm: 'Threats, bullying or hate', sexual: 'Unwanted sexual content', scam: 'Scam, spam or impersonation', other: 'Something else' }[v.why]; kind.child = v.why === 'child';
  try { await send(kind.child ? { child: true, reason: v.reason.trim() || undefined } : { reason: label + (v.reason.trim() ? ': ' + v.reason.trim() : '') }); }
  catch (e) { if (e.status !== 409) return toast(e.message); if (!kind.child) return toast('You already reported this. Thank you.'); }
  if (!kind.child) return toast('Reported. Thank you.');
  await refresh().catch(() => {});
  await ask('Thank you for telling us', [], { content: el('div', { className: 'help' }, el('p', { textContent: `${name} is blocked, and the person who runs this server has been told. You did the right thing.` }),
    el('p', {}, el('b', { textContent: 'In danger right now? ' }), 'Call the police: 999 in the UK, 112 in Europe, 911 in the US.'),
    el('p', {}, 'If you are under 18, you can talk to ', el('a', { href: 'https://www.childline.org.uk', target: '_blank', rel: 'noopener noreferrer', textContent: 'Childline' }), ' for free on 0800 1111 (UK), or to an adult you trust. It is not your fault.'),
    el('p', {}, 'Do not save or send on any pictures. ', safetyLink('Who else can help'))) });
}
const reportUser = (u) => report(u.username, u.username, (b) => api('POST', `/users/${u.id}/report`, b));
async function blockUser(u) { if (!await ask(`Block ${u.username}?`, [], { needsOk: true, ok: 'Block', cancel: 'Cancel', content: el('p', { textContent: 'You will not get private messages, calls or friend requests from each other. In runes you share, what they write is folded away, they cannot ping you, and you do not hear them in calls. They are not told.' }) })) return; try { await api('POST', '/blocks/' + u.id); peeked.clear(); await loadBlocks(); toast('Blocked ' + u.username); await refresh(); } catch (e) { toast(e.message); } }

async function boot() {
  if (!S.token && closedNote()) { $('#auth').hidden = false; window.__converuneReady = true; return; }
  if (!S.token) {
    $('#auth').hidden = false; $('#night').hidden = false; if (!$('#night').classList.contains('on')) aurora($('#night')); window.__converuneReady = true; takeArrival().then((took) => { if (!took) { showInvite(); takeDevice(); } });
    if (location.hash === '#/discord') $('#authTag').textContent = 'Create an account or sign in, then paste your Discord template link.';
    const saved = savedAccounts();
    if (saved.length && !$('#savedAccounts')) $('#auth').append(el('div', { id: 'savedAccounts' }, el('p', { className: 'fine', textContent: 'Signed in on this device' }),
      ...saved.map((a) => el('button', { type: 'button', className: 'ghost', textContent: 'Continue as ' + a.username, onclick: () => switchAccount(a) }))));
    return;
  }
  try { [S.me, S.config] = await Promise.all([api('GET', '/me').then((r) => r.user), api('GET', '/config')]); }
  catch (e) { if (S.token) { window.__converuneFail?.('Could not reach the server: ' + (e.message || e)); } return; }
  if (S.me.needsAge && !await askAge()) return;
  S.names.set(S.me.id, S.me.username); rememberAccount();
  const blocks = loadBlocks(); S.early = lists(); S.early.catch(() => {}); // asked for while encryption gets ready, instead of after it
  await withTimeout(initE2ee(), 12000, 'Encryption set-up').catch((e) => { S.e2ee = null; S.e2eeError = e.message; console.warn(e); });
  await blocks; // before the first message is drawn
  $('#auth').hidden = $('#night').hidden = true; $('#app').hidden = false; drawKeep();
  newRelics(newBadges());
  try { await refresh(); outbox.resume(); window.__converuneReady = true; /* a link may ask something first, and people take their time */ if (/^#\/(chat|guide|invite|template|discord|device|auth|mail)\b/.test(location.hash)) await followLink(); connect(); checkEvents(); loadSaved(); }
  catch (e) { window.__converuneFail?.('Start-up failed: ' + (e.message || e)); throw e; }
}


// ---------- typing indicators ----------
const typers = new Map(); // channelId -> Map(userId -> expiry timer)
function onTyping(e) {
  if (e.userId === S.me.id || S.blocked.has(e.userId)) return;
  const m = typers.get(e.channelId) ?? new Map(); typers.set(e.channelId, m);
  clearTimeout(m.get(e.userId)); m.set(e.userId, setTimeout(() => { m.delete(e.userId); drawTyping(); }, 6000)); drawTyping();
}
function stopTyping(channelId, userId) { const m = typers.get(channelId); if (m?.has(userId)) { clearTimeout(m.get(userId)); m.delete(userId); drawTyping(); } }
function drawTyping() {
  const names = [...(typers.get(S.chan?.id)?.keys() ?? [])].map((id) => S.names.get(id) ?? 'someone');
  $('#typing').textContent = !names.length ? '' : names.length === 1 ? `${names[0]} is typing…` : names.length === 2 ? `${names[0]} and ${names[1]} are typing…` : 'Several people are typing…';
}
const typingSent = new Map(); // per channel, so typing somewhere else never suppresses this one
$('#text').addEventListener('input', () => { if (S.chan && Date.now() - (typingSent.get(S.chan.id) ?? 0) > 3000 && $('#text').value.trim()) { typingSent.set(S.chan.id, Date.now()); wsSend({ type: 'typing', channelId: S.chan.id }); } });

// ---------- pinned messages ----------
async function channelPermissions(ch, draft) {
  const [{ roles }, { overrides }] = await Promise.all([api('GET', `/communities/${S.cur.id}/roles`), api('GET', `/channels/${ch.id}/overrides`)]);
  const members = await fetchMembers(S.cur.id);
  const rows = [{ id: 'everyone', name: '@everyone' }, ...roles, ...members.filter(m => m.role === 'member').map(m => ({id:'user:'+m.id,name:'@'+m.username}))], cur = (id) => (draft ?? overrides).find((o) => o.roleId === id) ?? { view: 0, send: 0 };
  const opts = (name, val, says) => el('select', { name, 'aria-label': says }, ...[['0', 'Inherit'], ['1', 'Allow'], ['-1', 'Deny']].map(([v, t]) => el('option', { value: v, textContent: t, selected: String(val) === v })));
  const grid = el('div', { className: 'permgrid' }, el('b', { textContent: 'Role / member' }), el('b', { textContent: 'View' }), el('b', { textContent: 'Send' }),
    ...rows.flatMap((r) => [el('span', { textContent: r.name }), opts('v_' + r.id, cur(r.id).view, `${r.name}: view`), opts('s_' + r.id, cur(r.id).send, `${r.name}: send`)]));
  const v = await ask('Permissions: ' + ch.name, [], { ok: 'Save', needsOk: true, content: el('div', {}, el('p', { className: 'fine', textContent: 'Deny View for @everyone and allow it for a role to make a private channel. Admins and the owner always have access. Hidden channels are withheld by the server; messages in encrypted runes are still encrypted with the rune key shared by every member.' }), grid), });
  if (!v) return;
  const list = rows.map((r) => ({ roleId: r.id, view: Number(v['v_' + r.id] ?? 0), send: Number(v['s_' + r.id] ?? 0) }));
  const next = list.filter(o => o.view || o.send);
  try { if (!await access('confirmChange', ch, next)) return channelPermissions(ch, next); await api('PUT', `/channels/${ch.id}/overrides`, { overrides: next }); toast('Permissions saved'); } catch (e) { toast(e.message); }
}
const EXPIRY = [['0', 'Never'], ['1', 'After 1 hour'], ['24', 'After 1 day'], ['168', 'After 1 week'], ['720', 'After 30 days']];
const expiryText = (h) => ({ 1: '1 hour', 24: '1 day', 168: '1 week', 720: '30 days' })[h];
async function dmExpiry() {
  const d = S.dms.find((x) => x.id === S.chan?.dmId); if (!d) return;
  const v = await ask('Disappearing messages', [{ name: 'hours', label: 'Messages here disappear', type: 'select', value: d.expireHours, options: EXPIRY }], { ok: 'Save', content: el('p', { className: 'fine', textContent: 'Applies to everyone in this chat, older messages included. They are deleted from the server and from open apps. Someone can still have copied or photographed them.' }) });
  if (v) try { await api('PUT', `/dms/${d.id}/expiry`, { hours: Number(v.hours) }); } catch (e) { toast(e.message); }
}
function drawExpiry() { const h = S.chan?.expireHours, b = $('#expirybar'); b.hidden = !h; if (h) b.textContent = `Messages here disappear after ${expiryText(h)}`; }
function dropExpired(channelId, before) {
  if (S.chan?.id !== channelId) return;
  for (const map of [S.raw, S.msgs]) for (const [id, m] of map) if (m.createdAt < before) { map.delete(id); S.e2ee?.store.del('pt:' + id); }
  render();
}
async function discordBridge(ch) {
  let s; try { s = await api('GET', `/channels/${ch.id}/bridge`); } catch (e) { return toast(e.message); }
  if (s.bridge) {
    if (await ask('Connected to Discord', [], { needsOk: true, ok: 'Disconnect', cancel: 'Keep it', content: el('p', { textContent: `Messages here also appear in #${s.bridge.channel} in ${s.bridge.guild}, and the other way round.` }) })) try { await api('DELETE', `/channels/${ch.id}/bridge`); toast('Disconnected'); } catch (e) { toast(e.message); }
    return;
  }
  if (!s.available) return toast('This server has no Discord bridge');
  if (!await ask('Connect #' + ch.name + ' to Discord', [], { needsOk: true, ok: 'Get a code', content: el('p', { textContent: 'Messages, pictures, edits and deletions go both ways, so both groups can talk while people move over. Everyone in this channel should know that Discord sees what is written here. WilBot must be in your Discord server.' }) })) return;
  let c; try { c = await api('POST', `/channels/${ch.id}/bridge`); } catch (e) { return toast(e.message); }
  const command = '/utility converune_link code:' + c.code;
  await ask('Now in Discord', [], { cancel: 'Done', content: el('div', {}, el('p', { textContent: `In the Discord channel you want to connect, send this command. You need Manage Server there. The code works for ${c.minutes} minutes.` }), el('code', { className: 'blk', textContent: command }), btn('Copy the command', () => copyText(command), '')) });
}
$('#chanset').onclick = () => { if (S.chan && S.cur) channelSettings(S.chan); };
async function channelSettings(ch) {
  const e2ee = !!S.cur.e2ee, live = S.cur.channels.find((x) => x.id === ch.id) ?? ch, cats = S.cur.categories ?? [], go = (f) => () => { closeDlg(); f(); };
  const v = await ask('Channel settings', [
    { name: 'name', label: 'Name', value: live.name, max: 64 },
    { name: 'topic', label: 'Topic (shown in the header)', value: live.topic ?? '', max: 256, required: false },
    ...(cats.length ? [{ name: 'categoryId', label: 'Category', type: 'select', value: live.categoryId ?? '', options: [['', 'None'], ...cats.map((k) => [k.id, k.name])] }] : []),
    { name: 'slowmode', label: 'Slowmode, seconds between messages per member (0 = off)', value: String(live.slowmode ?? 0), max: 5 },
    { name: 'expire', label: 'Messages disappear', type: 'select', value: live.expireHours, options: EXPIRY },
    { name: 'nsfw', label: 'Age-restricted content', type: 'select', value: live.nsfw ? 'yes' : 'no', options: [['no', 'No'], ['yes', 'Yes, mark as NSFW']] }],
  { ok: 'Save', content: el('div', { className: 'row more' }, btn('Permissions', go(() => channelPermissions(live).catch((e) => toast(e.message)))), btn('Who can open it', go(() => access('whoCan', live))),
    !e2ee && live.kind === 'text' ? btn('Discord connection', go(() => discordBridge(live))) : null, btn('Delete channel', go(() => deleteChannel(live)), 'danger')) });
  if (!v) return;
  if (v.categoryId !== undefined && (v.categoryId || null) !== (live.categoryId ?? null)) await moveChannel(live.id, null, v.categoryId || null);
  try { await api('PATCH', `/channels/${live.id}`, { name: v.name, topic: v.topic || null, slowmode: Number(v.slowmode), nsfw: v.nsfw === 'yes', expireHours: Number(v.expire) }); toast('Channel updated'); }
  catch (e) { toast(e.message); }
}
async function deleteChannel(ch) {
  if (!await ask(`Delete #${ch.name}?`, [], { needsOk: true, ok: 'Delete channel', cancel: 'Keep it', content: el('p', { textContent: 'Every message and file in it is deleted for everyone. This cannot be undone.' }) })) return;
  try { await api('DELETE', `/channels/${ch.id}`); toast(`#${ch.name} was deleted`); } catch (e) { toast(e.message); }
}
// Scheduled messages: plaintext community channels only. The server posts them at the chosen time as you, re-checking your permissions then.
$('#schedbtn').onclick = async () => {
  const ch = S.chan; if (!ch || ch.e2ee) return;
  const listBox = el('div', { className: 'sched' });
  const draw = async () => {
    let rows = [];
    try { rows = (await api('GET', '/scheduled')).scheduled.filter((x) => x.channelId === ch.id); } catch (e) { toast(e.message); }
    listBox.replaceChildren(section('Waiting to send'), ...(rows.length ? rows.map((x) => item(
      el('span', {}, el('b', { textContent: new Date(x.sendAt).toLocaleString() + (x.status === 'sent' ? ' · sent' : x.status === 'failed' ? ' · not sent: ' + (x.error || 'failed') : '') }), el('br'), x.content.slice(0, 120)),
      x.status === 'pending' ? btn('Cancel', async () => { try { await api('DELETE', '/scheduled/' + x.id); draw(); } catch (e) { toast(e.message); } }) : null)) : [el('p', { className: 'fine', textContent: 'Nothing scheduled in this channel.' })]));
  };
  const soon = new Date(Date.now() + 3600_000); soon.setMinutes(0, 0, 0);
  const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const v = await ask('Schedule a message', [{ name: 'content', label: 'Message', max: 4000 }, { name: 'when', label: 'Send at (your time)', type: 'datetime-local', value: local(soon) }], { ok: 'Schedule', cancel: 'Close', content: listBox, onOpen: draw });
  if (!v) return;
  const sendAt = new Date(v.when).getTime();
  if (!Number.isFinite(sendAt)) return toast('Pick a date and time');
  try { await api('POST', `/channels/${ch.id}/scheduled`, { content: v.content, sendAt }); toast('Scheduled for ' + new Date(sendAt).toLocaleString()); } catch (e) { toast(e.message); }
};
$('#pinsbtn').onclick = async () => {
  if (!S.chan) return;
  let list;
  if (S.chan.e2ee) list = [...S.msgs.values()].filter((m) => m.pinned && !m.deleted); // decrypted on this device
  else { try { list = (await api('GET', `/channels/${S.chan.id}/pins`)).messages; } catch (e) { return toast(e.message); } }
  list.sort((a, b) => b.seq - a.seq);
  const box = el('div', {}, ...(list.length ? list.map((m) => el('div', { className: 'pinned' }, el('b', { textContent: m.author ?? 'unknown' }), el('time', { className: 'fine', textContent: ' ' + new Date(m.createdAt).toLocaleString() }), el('div', {}, md(m.content)), btn('Jump', () => { closeDlg(); jumpTo(m.id); }))) : [el('p', { className: 'fine', textContent: 'No pinned messages in this channel yet.' })]),
    S.chan.e2ee ? el('p', { className: 'fine', textContent: 'This channel is end-to-end encrypted, so only pinned messages already loaded on this device are shown. Load older messages to see more.' }) : null);
  await ask('Pinned messages', [], { content: box, cancel: 'Close' });
};

// ---------- custom emoji ----------
S.emoji = new Map(); S.borrowed = new Map(); // lower-case name -> id, for every rune you are in; borrowed: the ones from elsewhere
const emojiUrls = new Map();
function emojiUrl(id) {
  if (!emojiUrls.has(id)) emojiUrls.set(id, api('GET', `/emojis/${id}`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b)));
  return emojiUrls.get(id);
}
function emojiImg(name, id) { const img = el('img', { className: 'cemoji', alt: ':' + name + ':', title: ':' + name + ':' }); emojiUrl(id).then((u) => { img.src = u; }, () => { img.replaceWith(':' + name + ':'); }); return img; }
const FAR = /<(s?):([A-Za-z0-9_]{2,32}):([0-9a-f-]{36})>/g, FAR_ONE = /^<s?:([A-Za-z0-9_]{2,32}):([0-9a-f-]{36})>$/;
const unborrow = (text) => String(text ?? '').replace(FAR, ':$2:'); // how a borrowed emoji reads in plain words
/** An emoji or sticker from another rune travels with its number, so the people who see it can draw it. */
async function borrow(text, channelId) {
  const ids = [], out = String(text).replace(/(?<!<|<s):([A-Za-z0-9_]{2,32}):/g, (all, n) => { const k = n.toLowerCase(); if (!S.borrowed.has(k)) return all; const id = S.emoji.get(k); return `<${S.stickerNames.has(k) ? 's' : ''}:${S.borrowed.get(k)}:${id}>`; });
  for (const m of out.matchAll(FAR)) ids.push(m[3]);
  if (ids.length) await api('POST', `/channels/${channelId}/borrow`, { ids: [...new Set(ids)] });
  return out;
}
async function loadEmoji() {
  const emoji = new Map(), stickers = new Set(), borrowed = new Map(), here = S.mode === 'community' && S.cur ? S.cur.id : null;
  try {
    const { emojis } = await api('GET', '/me/emojis');
    for (const e of [...emojis.filter((x) => x.communityId === here), ...emojis.filter((x) => x.communityId !== here)]) {
      let n = e.name.toLowerCase(); for (let i = 2; emoji.has(n); i++) n = e.name.toLowerCase() + '_' + i;
      emoji.set(n, e.id); if (e.sticker) stickers.add(n); if (e.communityId !== here) borrowed.set(n, e.name);
    }
  } catch { /* not available */ }
  S.emoji = emoji; S.stickerNames = stickers; S.borrowed = borrowed;
  if (S.chan) render();
}
function withEmoji(parent, text) { // plain text with :name: swapped for custom emoji known in the open community
  if (!S.emoji.size || !text.includes(':')) return void parent.append(text);
  let last = 0;
  for (const m of text.matchAll(/:([A-Za-z0-9_]{2,32}):/g)) { const k = m[1].toLowerCase(), id = !S.borrowed.has(k) && S.emoji.get(k); if (!id) continue; if (m.index > last) parent.append(text.slice(last, m.index)); parent.append(emojiImg(m[1], id)); last = m.index + m[0].length; }
  if (last < text.length) parent.append(text.slice(last));
}

// ---------- navigation ----------
const num = (n) => (n > 99 ? '99+' : String(n));
const lists = () => Promise.all([api('GET', '/communities'), api('GET', '/dms')]);
// Threads that are no longer in the list of their rune, because many newer ones are, and were opened here all the same.
const older = new Map();
const keepOlder = (communities) => { for (const [id, x] of older) { const c = communities.find((y) => y.id === x.communityId); if (!c || c.channels.some((ch) => ch.id === id)) older.delete(id); else c.channels.push(x.thread); } };
async function fetchThread(id) {
  if (![...S.communities, ...S.dms].length) return null; const x = await api('GET', `/threads/${id}`).catch(() => null); if (!x) { older.delete(id); return null; }
  const c = S.communities.find((y) => y.id === x.communityId); if (!c) return null; older.set(id, x); const at = c.channels.findIndex((ch) => ch.id === id); if (at < 0) c.channels.push(x.thread); else c.channels[at] = x.thread; channelOwners.set(id, c.id); return x.thread;
}
async function refresh() {
  const early = S.early; S.early = null; const [c, d] = await (early ?? lists());
  if (S.chan?.kind === 'thread' && older.has(S.chan.id)) await fetchThread(S.chan.id); // may have been closed, renamed or answered
  keepOlder(c.communities);
  const accessible = new Set([...c.communities.flatMap(x => x.channels.map(ch => ch.id)), ...d.dms.map(dm => dm.channelId)]);
  for (const old of [...S.communities.flatMap(x => x.channels.map(ch => ch.id)), ...S.dms.map(dm => dm.channelId)]) {
    if (accessible.has(old)) continue;
    const was = S.communities.flatMap((x) => x.channels).find((ch) => ch.id === old); if (was?.kind === 'thread' && old !== S.chan?.id && accessible.has(was.parentChannelId)) continue; // only pushed out by newer ones; a draft in it stays
    forgetChannel(old);
    if (S.chan?.id === old) { clearChat('Conversation unavailable'); drafts.delete(old); }
    if (S.voice?.ch === old) await leaveVoice();
  }
  channelOwners.clear();
  for (const community of c.communities) for (const ch of community.channels) channelOwners.set(ch.id,community.id);
  S.communities = c.communities; S.requests = d.dms.filter(dm => dm.requestState); S.dms = d.dms.filter(dm => !dm.requestState);
  if (S.cur) S.cur = S.communities.find((x) => x.id === S.cur.id) ?? null;
  if (S.chan && S.cur) {
    const live = S.cur.channels.find(ch => ch.id === S.chan.id);
    if (live) { for (const key of ['canSend', 'archived', 'startedBy', 'answerId', 'following', 'pinned']) S.chan[key] = live[key]; threadTools(S.chan); if (live.kind === 'forum') drawForum(); else composerState(S.chan); }
  }
  drawNav(); drawSidebar(); updateTitle(); drawElsewhere();
  runE2ee();
  if (!S.chan) {
    const was = !S.cur && S.dms.find((d) => d.id === recalled('last', 'dm')); // back to where you were, also when that was a private chat
    if (was && S.mode !== 'dm') openDm(was);
    else if (S.mode === 'dm') { if (S.dms[0]) openDm(S.dms[0]); else clearChat('No conversations yet'); }
    else if (S.communities.length) pick((S.cur ?? S.communities.find((c) => c.id === recalled('last', 'community')) ?? S.communities[0]).id);
    else clearChat('Welcome');
  }
}
let e2eeRunning = false, e2eeAgain = false;
async function runE2ee() { // encryption housekeeping runs in the background, one pass at a time
  if (e2eeRunning) { e2eeAgain = true; return; }
  e2eeRunning = true;
  try {
    do {
      e2eeAgain = false;
      await syncE2ee();
      if (S.chan?.e2ee) {
        const cur = S.chan.cid ? S.communities.find((x) => x.id === S.chan.cid) : S.dms.find((x) => x.id === S.chan.dmId);
        if (cur) { Object.assign(S.chan, { ready: cur.ready, owner: S.chan.cid ? cur.role === 'owner' : cur.owner }); composerState(S.chan); rebuild(); }
      }
      if (S.cur) S.cur = S.communities.find((x) => x.id === S.cur.id) ?? null;
  if (S.chan && S.cur) {
    const live = S.cur.channels.find(ch => ch.id === S.chan.id);
    if (live) { for (const key of ['canSend', 'archived', 'startedBy', 'answerId', 'following', 'pinned']) S.chan[key] = live[key]; threadTools(S.chan); if (live.kind === 'forum') drawForum(); else composerState(S.chan); }
  }
    } while (e2eeAgain);
  } finally { e2eeRunning = false; }
}
const commCounts = (c) => c.channels.reduce((a, ch) => (isMuted(ch.id) ? a : { u: a.u + ch.unread, m: a.m + ch.mentions }), { u: 0, m: 0 });
const artUrls = new Map();
function artwork(c,kind) {
  if (!c?.art?.[kind]) return null;
  const key = c.id+'/'+kind, version = c.art[kind], previous = artUrls.get(key);
  if (previous?.version !== version) {
    previous?.url.then(u => { if (u) URL.revokeObjectURL(u); });
    const url = api('GET',`/communities/${c.id}/art?kind=${kind}`,undefined,true)
      .then(async r => r.ok ? URL.createObjectURL(await r.blob()) : null).catch(() => null);
    artUrls.set(key,{version,url});
  }
  const image = el('img',{alt:'',className:kind === 'icon' ? 'railArt' : 'communityBanner',draggable:false});
  artUrls.get(key).url.then(url => { if (url) image.src = url; else image.remove(); });
  return image;
}
async function changeArt(c,kind,remove=false) {
  const path = `/communities/${c.id}/art?kind=${kind}`;
  const update = async file => {
    try { await api(remove ? 'DELETE' : 'PUT',path,remove ? undefined : await prepareFile(file, kind === 'icon' ? 500_000 : 1_000_000, kind === 'icon' ? 640 : 1600)); closeDlg(); await refresh(); }
    catch(e) { toast(e.message); }
  };
  if (remove) return update();
  const file = el('input',{type:'file',accept:'image/png,image/jpeg,image/webp,image/gif'});
  file.onchange = () => { if (file.files[0]) update(file.files[0]); };
  file.click();
}
function railOrder() {
  const order = (recalled('order','rail') ?? '').split(',');
  const rank = c => order.includes(c.id) ? order.indexOf(c.id) : order.length;
  return [...S.communities].sort((a,b) => rank(a)-rank(b));
}
function moveCommunity(id,index) {
  const ids = railOrder().map(c => c.id).filter(x => x !== id);
  ids.splice(Math.max(0,index),0,id);
  remember('order','rail',ids.join(',')); drawNav();
}
function communityMenu(c) {
  const index = railOrder().findIndex(x => x.id === c.id);
  const muted = recalled('muted',c.id);
  const there = (f) => async () => { closeDlg(); if (S.cur?.id !== c.id || S.mode !== 'community') await goToCommunity(c.id); if (S.cur?.id === c.id) f(); };
  const run = el('div',{className:'row'}, isAdminRole(c.role) ? btn('Invite people', there(invitePeople)) : null, isAdminRole(c.role) ? btn('New channel', there(() => $('#newChannel').click())) : null,
    btn(isAdminRole(c.role) ? 'Rune settings' : 'About and leave', there(() => $('#manage').click())));
  const box = el('div',{className:'row'},
    btn('Move up',() => {closeDlg(); moveCommunity(c.id,index-1);}),
    btn('Move down',() => {closeDlg(); moveCommunity(c.id,index+1);}),
    btn('Folder…',async () => {
      closeDlg(); const v = await ask('Rune folder',[{name:'folder',label:'Name • leave blank to ungroup',value:recalled('folder',c.id) ?? '',max:24,required:false}],{ok:'Save'});
      if (v) {remember('folder',c.id,v.folder.trim());drawNav();}
    }),
    btn(muted ? 'Unmute rune' : 'Mute rune',() => {
      closeDlg();remember('muted',c.id,muted ? null : '1'); tellWants(); drawNav();drawSidebar();updateTitle();
    }),
    btn('Front page', async () => { closeDlg(); (await part('front')).show(c.id); }),
    btn('Library', there(() => library())),
    btn('Pick your roles', () => { closeDlg(); pickRoles(c.id); }),
    btn('Mark all as read',async () => {
      closeDlg();
      try { for (const ch of c.channels.filter(ch => ch.unread)) await api('POST',`/channels/${ch.id}/read`,{}); await refresh(); }
      catch(e) { toast(e.message); }
    }));
  menu(c.name,el('div',{},run,box));
}
function drawNav() {
  const nav = $('#communities'); nav.replaceChildren();
  const dmU = S.dms.reduce((a, d) => a + (isMuted(d.channelId) ? 0 : d.unread), 0);
  nav.append(el('button', { title: 'Direct messages', 'aria-label': 'Direct messages', textContent: '✉', 'aria-current': S.mode === 'dm', onclick: () => { S.mode = 'dm'; S.chan = null; S.cur = null; drawNav(); drawSidebar(); if (S.dms[0]) openDm(S.dms[0]); else clearChat('No conversations yet'); } }, dmU ? el('span', { className: 'badge', textContent: num(dmU) }) : null), el('div', { className: 'sep' }));
  const groups = new Map();
  for (const c of railOrder()) {
    const key = recalled('folder',c.id) || c;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(c);
  }
  for (const [folder,group] of groups) {
    if (typeof folder === 'string') {
      const closed = recalled('collapsed',folder);
      nav.append(el('button',{className:'folder',title:folder,textContent:(closed ? '▸ ' : '▾ ')+folder,'aria-expanded':!closed,onclick:() => {remember('collapsed',folder,closed ? null : '1');drawNav();}}));
      if (closed) continue;
    }
    for (const c of group) {
    const { u, m } = commCounts(c);
    const cb = el('button', { title: c.name + (COMMUNITY_BADGES[c.badge] ? ' · ' + COMMUNITY_BADGES[c.badge][0] : ''), 'aria-label': initials(c.name) + ' · ' + c.name + (u ? `, ${u} unread` : ''), textContent: initials(c.name), 'aria-current': S.mode === 'community' && S.cur?.id === c.id, onclick: () => { S.mode = 'community'; pick(c.id); } }, m ? el('span', { className: 'badge', textContent: num(m) }) : null); cb.classList.toggle('hasUnread', !!u); cb.style.setProperty('--vc', voiceOf(c.name)); const image = artwork(c,'icon'); if (image) cb.prepend(image);
    cb.draggable = !APPLE_TOUCH; // there, dragging would swallow the long press that opens the menu
    cb.ondragstart = e => e.dataTransfer.setData('application/x-converune',c.id);
    cb.ondragover = e => { if (e.dataTransfer.types.includes('application/x-converune')) e.preventDefault(); };
    cb.ondrop = e => {
      e.preventDefault(); const id = e.dataTransfer.getData('application/x-converune');
      if (S.communities.some(x => x.id === id)) moveCommunity(id,railOrder().findIndex(x => x.id === c.id));
    };
    cb.oncontextmenu = e => {e.preventDefault();communityMenu(c);};
    nav.append(cb);
    }
  }
  nav.append(el('button', { title: 'Create rune', 'aria-label': 'Create rune', textContent: '+', onclick: () => createCommunity() }),
    el('button', { title: 'Join with invite code', 'aria-label': 'Join with invite code', textContent: '→', onclick: joinCommunity }),
    el('button', { title: 'Discover runes', 'aria-label': 'Discover runes', textContent: '✦', onclick: discover }));
  for (const [label, name] of [['Direct messages', 'mail'], ['Create rune', 'plus'], ['Join with invite code', 'login'], ['Discover runes', 'compass']]) {
    const b = nav.querySelector(`[aria-label="${label}"]`); if (!b) continue;
    [...b.childNodes].filter((n) => n.nodeType === 3).forEach((n) => n.remove()); b.prepend(name === 'mail' ? el('img',{className:'homeMark',alt:'',src:BASE+'/assets/brand/icon-48.png'}) : icon(name));
  }
}
function drawMe() { if (!S.me) return; setWorn(S.me.username, S.me.relic); if (S.me.avatar) avatars.set(S.me.username, { id: S.me.id, ver: S.me.avatar }); else avatars.delete(S.me.username); $('#meav').replaceChildren(avatar(S.me.username)); $('#phoneMe .tabicon').replaceChildren(avatar(S.me.username)); $('#mename').textContent = S.me.username; $('#mestatus').textContent = S.voice ? 'In voice · ' + S.voice.name : (S.mic.deaf ? 'Deafened' : S.me.status || 'Online'); }
// ---------- categories and drag-to-reorder ----------
let drag = null;
function currentLayout() {
  const cats = S.cur.categories ?? [], known = new Set(cats.map((k) => k.id));
  const real = S.cur.channels.filter((c) => c.kind !== 'thread');
  const chans = [...real.filter((c) => !c.categoryId || !known.has(c.categoryId)).map((c) => ({ id: c.id, categoryId: null })), ...cats.flatMap((k) => real.filter((c) => c.categoryId === k.id).map((c) => ({ id: c.id, categoryId: k.id })))];
  return { categories: cats.map((k) => k.id), channels: chans };
}
async function saveLayout(l) { try { await api('PUT', `/communities/${S.cur.id}/layout`, l); } catch (e) { toast(e.message); } }
function moveChannel(id, beforeId, categoryId) {
  const l = currentLayout(), me = l.channels.find((c) => c.id === id); if (!me || id === beforeId) return;
  l.channels = l.channels.filter((c) => c.id !== id);
  if (beforeId) { const i = l.channels.findIndex((c) => c.id === beforeId); me.categoryId = l.channels[i].categoryId; l.channels.splice(i, 0, me); }
  else { me.categoryId = categoryId; const last = l.channels.map((c, i) => (c.categoryId === categoryId ? i : -1)).filter((i) => i >= 0).pop(); l.channels.splice(last === undefined ? l.channels.length : last + 1, 0, me); }
  return saveLayout(l);
}
function moveCategory(id, beforeId) {
  const l = currentLayout(); if (id === beforeId) return;
  l.categories = l.categories.filter((c) => c !== id); l.categories.splice(l.categories.indexOf(beforeId), 0, id);
  return saveLayout(l);
}
function decorateDrag(li, ch, admin) {
  if (!li || !admin || APPLE_TOUCH) return;
  li.draggable = true;
  li.addEventListener('dragstart', (e) => { drag = { type: 'ch', id: ch.id }; e.dataTransfer?.setData('text/plain', ch.id); });
  li.addEventListener('dragend', () => { drag = null; });
  li.addEventListener('dragover', (e) => { if (drag?.type === 'ch') e.preventDefault(); });
  li.addEventListener('drop', (e) => { if (drag?.type !== 'ch') return; e.preventDefault(); const d = drag; drag = null; moveChannel(d.id, ch.id, null); });
}
function categoryHeader(cat, admin) {
  const folded = cat && recalled('fold',cat.id);
  const li = el('li', { className: 'cathead' }, cat ? el('button', { type:'button', className:'fold', 'aria-expanded': !folded, textContent: (folded ? '▸ ' : '▾ ') + cat.name, onclick: e => { e.stopPropagation(); remember('fold',cat.id,folded ? null : '1'); drawSidebar(); }, onkeydown: e => e.stopPropagation() }) : 'Channels');
  if (admin && cat) li.append(el('span',{textContent:' ⋯'}));
  if (!admin) return li;
  if (cat) {
    li.draggable = true; li.title = 'Drag to reorder. Click to rename or delete.'; li.tabIndex = 0; li.setAttribute('role', 'button');
    const edit = async () => {
      const v = await ask('Category: ' + cat.name, [{ name: 'name', label: 'Name', value: cat.name, max: 40 }], { ok: 'Rename', content: el('div', { className: 'row' }, btn('Delete category', async () => { closeDlg(); try { await api('DELETE', `/categories/${cat.id}`); } catch (e) { toast(e.message); } }, 'danger')) });
      if (v) try { await api('PATCH', `/categories/${cat.id}`, { name: v.name }); } catch (e) { toast(e.message); }
    };
    li.onclick = edit; li.onkeydown = (e) => { if (e.key === 'Enter') edit(); };
    li.addEventListener('dragstart', (e) => { drag = { type: 'cat', id: cat.id }; e.dataTransfer?.setData('text/plain', cat.id); });
    li.addEventListener('dragend', () => { drag = null; });
  }
  li.addEventListener('dragover', (e) => { if (drag) e.preventDefault(); });
  li.addEventListener('drop', (e) => { if (!drag) return; e.preventDefault(); const d = drag; drag = null; if (d.type === 'cat' && cat) moveCategory(d.id, cat.id); else if (d.type === 'ch') moveChannel(d.id, null, cat ? cat.id : null); });
  return li;
}
// The official rune's list starts with how many people are on Converune: a total, never who.
const crowd = { n: 0, at: 0 };
async function countPeople() {
  if (!S.cur?.official || document.hidden || Date.now() - crowd.at < 30_000) return;
  crowd.at = Date.now();
  const r = await api('GET', '/people').catch(() => null); if (!Number.isInteger(r?.people) || r.people < 1) return;
  crowd.n = r.people; const b = $('#crowd b'); if (b) b.textContent = crowd.n.toLocaleString(); else if (S.mode !== 'dm' && S.cur?.official) $('#clist').prepend(crowdRow());
}
const crowdRow = () => el('li', { id: 'crowd' }, el('span', { className: 'cn' }, icon('users'), el('span', {}, 'Converune users: ', el('b', { textContent: crowd.n.toLocaleString() }))));
setInterval(countPeople, 30_000);
function drawSidebar() {
  drawMe();
  $('#channels .communityBanner')?.remove();
  const banner = artwork(S.cur,'banner'); if (banner) $('.chead').after(banner);
  const ul = $('#clist'); ul.replaceChildren();
  const dm = S.mode === 'dm';
  setIcon($('#newChannel'), 'plus', dm ? 'New message' : 'New channel');
  $('#newChannel').hidden = !dm && !hasPerm('manage_channels');
  $('#invitebtn').hidden = dm || !S.cur || !isAdminRole(S.cur.role);
  $('#manage').hidden = dm || !S.cur; $('#people').hidden = !S.cur && !(dm && S.chan);
  const nothing = !dm && !S.cur && !S.communities.length; $('#app').classList.toggle('nothing', nothing); // a computer's first screen: no search, pins or member list for a rune that is not there yet
  if (nothing) ul.append(el('li', { className: 'hollow', textContent: 'Channels show up here once you make a rune or join one.' }));
  if (dm) {
    $('#cname').textContent = 'Direct messages';
    ul.append(el('li', {}, el('button', { className: 'friendsbtn', onclick: openFriends }, el('span', { className: 'cn', textContent: 'Friends' }), S.asks ? el('span', { className: 'pill', textContent: num(S.asks), title: 'Friend requests' }) : null)));
    if (S.requests.length) ul.append(el('li',{},btn('Message requests ('+S.requests.filter(d => d.requestState === 'pending').length+')',messageRequests)));
    for (const d of S.dms) ul.append(el('li', {}, el('button', { 'aria-current': S.chan?.id === d.channelId, className: d.unread ? 'unread' : '', onclick: () => openDm(d) }, el('span', { className: 'cn dm' }, avatar(dmName(d)), dmName(d)), d.unread && !isMuted(d.channelId) ? el('span', { className: 'pill', textContent: num(d.unread) }) : null)));
  } else if (S.cur) {
    $('#cname').replaceChildren(...(S.cur.e2ee ? [el('span', { className: 'lock', role: 'img', 'aria-label': 'End-to-end encrypted' }, icon('lock'))] : []), el('button', { type: 'button', id: 'commname', className: 'cnm', 'aria-haspopup': 'dialog', title: 'Rune menu', textContent: S.cur.name, onclick: () => S.cur && communityMenu(S.cur) }), ...commBadge(S.cur)); $('#cname').title = S.cur.name + (COMMUNITY_BADGES[S.cur.badge] ? ' · ' + COMMUNITY_BADGES[S.cur.badge][0] : '') + (S.cur.e2ee ? ' · end-to-end encrypted' : '');
    if (S.cur.official) { if (crowd.n) ul.append(crowdRow()); countPeople(); }
    const cats = S.cur.categories ?? [], admin = hasPerm('manage_channels'), known = new Set(cats.map((k) => k.id));
    const groups = [{ cat: null, chans: S.cur.channels.filter((c) => !c.categoryId || !known.has(c.categoryId)) }, ...cats.map((k) => ({ cat: k, chans: S.cur.channels.filter((c) => c.categoryId === k.id) }))];
    for (const g of groups) {
      if (g.cat || (cats.length && admin)) ul.append(categoryHeader(g.cat, admin));
    for (const ch of g.chans.filter((c) => c.kind !== 'thread')) {
      if (g.cat && recalled('fold',g.cat.id) && !ch.unread && S.chan?.id !== ch.id && S.voice?.ch !== ch.id) continue;
      const voice = isVoice(ch.kind);
      ul.append(el('li', {}, el('button', { 'aria-current': S.chan?.id === ch.id || S.voice?.ch === ch.id, className: ch.unread ? 'unread' : '', onclick: () => (voice ? joinVoice(ch) : open(ch)) },
        el('span', { className: 'cn' }, icon(ch.kind === 'announce' ? 'horn' : voice ? 'speaker' : 'hash'), ch.name, ch.kind === 'announce' ? el('span', { className: 'visuallyHidden', textContent: ' announcements channel' }) : null, ch.private ? el('span', { className: 'ann', title: 'Private channel', role: 'img', 'aria-label': 'Private channel' }, icon('lock')) : null), ch.mentions && !isMuted(ch.id) ? el('span', { className: 'pill', 'aria-label': ch.mentions + ' mentions', textContent: num(ch.mentions) }) : null)));
      const row = ul.lastElementChild;
      if (isMuted(ch.id)) row.firstElementChild.classList.add('muted');
      row.oncontextmenu = e => { e.preventDefault(); channelMenu(ch); };
      if (voice) {
        row.classList.add('voiceRow');
        row.append(el('button', { className:'openText', title:'Open text chat', 'aria-label':'Text chat in '+ch.name, onclick: () => open(ch) }, icon('mail')));
      }
      decorateDrag(row, ch, admin);
      if (voice && ch.voiceUsers?.length) ul.append(el('ul', { className: 'vu' }, ...ch.voiceUsers.map((id) => el('li', { className: 'vuser' + (S.voice?.speaking.has(id) ? ' speaking' : ''), 'data-uid': id }, avatar(S.names.get(id) ?? 'someone'), el('span', { textContent: S.names.get(id) ?? 'someone' }), ...mediaBadges(ch.voiceMedia?.[id])))));
    }
    }
  } else $('#cname').textContent = nothing ? 'Your runes' : '';
}
const dmName = (d) => { if (d.name) return d.name; const o = d.members.filter((m) => m.id !== S.me.id); for (const m of d.members) S.names.set(m.id, m.username); return o.length ? o.map((m) => m.username).join(', ') : 'just you'; };
function tabBadge(id, n, loud) { const b = $('#' + id), old = b.querySelector('.tabdot'); if (!n) return void old?.remove(); const d = old ?? b.querySelector('.tabicon').appendChild(el('span', { className: 'tabdot' })); d.classList.toggle('loud', !!loud); d.textContent = loud ? num(n) : ''; }
function updateTitle() {
  const dms = S.dms.reduce((a, d) => a + (isMuted(d.channelId) ? 0 : d.unread), 0), rooms = S.communities.reduce((a, c) => a + commCounts(c).u, 0), calls = S.communities.reduce((a, c) => a + commCounts(c).m, 0), t = rooms + dms;
  tabBadge('phoneChannels', calls || rooms, calls); tabBadge('phoneDms', dms + (S.asks ?? 0), true);
  document.title = (t ? `(${num(t)}) ` : '') + 'Converune';
}
async function fetchMembers(id) {
  try { const { members } = await api('GET', `/communities/${id}/members`); for (const m of members) { S.names.set(m.id, m.username); setWorn(m.username, m.relic); if (m.avatar || m.runeAvatar) avatars.set(m.username, { id: m.id, ver: m.avatar, rune: m.runeAvatar, at: id }); else avatars.delete(m.username); if (m.roleIcon) roleIcons.set(m.username, m.roleIcon); else roleIcons.delete(m.username); if (m.color) roleColors.set(m.username, m.color); else roleColors.delete(m.username); S.presence.set(m.id, { online: m.online, status: m.status, mode: m.mode }); } return members; } catch { return id === roster.id ? roster.list : []; } // a bad moment must not empty the list
}
// ---------- member list (right-hand column) ----------
const roster = { id: null, list: [] };
async function refreshMembers(force) {
  const id = S.cur?.id ?? (S.mode === 'dm' ? S.chan?.dmId : null);
  if (!id) { roster.id = null; roster.list = []; return drawMembers(); }
  if (id !== roster.id || force) { roster.id = id; const list = await fetchMembers(id); if (roster.id !== id) return; roster.list = list; if (S.chan && S.chan.kind !== 'forum') render(); }
  drawMembers();
}
function drawMembers() {
  const box = $('#members'); if (!box) return;
  const on = (m) => m.id === S.me.id || (S.presence.get(m.id)?.online ?? m.online);
  const rank = { owner: 0, admin: 1, member: 2 };
  const sorted = [...roster.list].sort((a, b) => (rank[a.role] ?? 3) - (rank[b.role] ?? 3) || a.username.localeCompare(b.username));
  const row = (m) => {
    const pres = S.presence.get(m.id)?.status ?? m.status;
    const b = el('button', { className: 'member' + (on(m) ? ' online' : ''), 'data-uid': m.id, title: m.id === S.me.id ? 'You' : 'Message ' + m.username, onclick: (e) => showProfile(m.username, e.currentTarget) },
      el('span', { className: 'pav' }, avatar(m.username), el('i', { className: 'pdot ' + (m.id === S.me.id ? S.me.presence : S.presence.get(m.id)?.mode ?? m.mode ?? '') })),
      el('span', { className: 'mtext' }, el('b', {}, m.nickname || m.username, ...(m.nickname ? [el('span', { className: 'nick', textContent: m.username })] : []), ...badgeEls(m.badges)), pres ? el('small', { textContent: pres }) : null),
      m.bot ? el('span', { className: 'rtag', textContent: 'BOT' }) : m.role !== 'member' ? el('span', { className: 'rtag ' + m.role, textContent: m.role }) : null);
    b.append(el('span',{className:'visuallyHidden',textContent:on(m)?' online':' offline'}));
    b.style.setProperty('--vc', voiceOf(m.username)); { const nb = b.querySelector('.mtext b'), c = roleColors.get(m.username); if (nb && roleIcons.has(m.username)) nb.dataset.icon = roleIcons.get(m.username); if (nb && c) { nb.classList.add('tint'); nb.style.setProperty('--rc', c); } } return b;
  };
  const online = sorted.filter(on), offline = sorted.filter((m) => !on(m)), roles = S.mode === 'community' ? S.cur?.roles ?? [] : [];
  const groups = new Map(), put = (k, m) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); };
  if (S.mode === 'community') for (const m of online) if (isAdminRole(m.role)) put('Admins', m);
  for (const ro of roles) for (const m of online) if (!isAdminRole(m.role) && roles.find((x) => m.roleIds?.includes(x.id)) === ro) put(ro.name, m);
  for (const m of online) if (![...groups.values()].some((g) => g.includes(m))) put('Online', m);
  const head = (t, n) => el('h3', {}, t + ' ', el('span', { className: 'count', textContent: String(n) }));
  box.replaceChildren(el('h2', { textContent: S.mode === 'dm' ? 'In this conversation' : 'Members' }), ...[...groups].flatMap(([t, list]) => [head(t, list.length), ...list.map(row)]), ...(offline.length ? [head('Offline', offline.length), ...offline.map(row)] : []));
}
const arrived = new Map(); // who joined a rune while we were looking, and when
let memberTimer = 0; /** Drawn at most now and then, however much is going on: with hundreds of people somebody comes or goes all the time. */
let drawTimer = 0; const drawMembersSoon = () => { drawTimer ||= setTimeout(() => { drawTimer = 0; drawMembers(); }, roster.list.length > 150 ? 1500 : 150); };
/** One person more or less is worked out here. The whole list is only fetched again later, at a random moment, so a crowd does not ask for it all at once. */
let settleTimer = 0;
function memberChanged(e) {
  if (e.communityId && e.communityId !== roster.id) return; const known = (id) => roster.list.some((m) => m.id === id);
  if (e.type === 'member.leave') roster.list = roster.list.filter((m) => m.id !== e.userId); else if (e.user && !known(e.user.id)) roster.list = [...roster.list, { id: e.user.id, username: e.user.username, role: 'member', badges: [], roleIds: [], online: false }];
  drawMembersSoon(); settleTimer ||= setTimeout(() => { settleTimer = 0; refreshMembers(true); }, roster.list.length > 60 ? 15_000 + Math.random() * 45_000 : 400);
}
const refreshMembersSoon = (force) => { clearTimeout(memberTimer); memberTimer = setTimeout(() => refreshMembers(force), 250); };
async function pick(id, target) {
  S.cur = S.communities.find((c) => c.id === id); if (!S.cur) return;
  S.mode = 'community'; S.chan = null; drawNav(); drawSidebar(); loadEmoji(); loadCommands(); checkOnboarding(id).then(() => checkRolePicks(id));
  fetchMembers(id).then((l) => { drawSidebar(); if (S.cur?.id === id) { roster.id = id; roster.list = l; drawMembers(); } });
  const first = S.cur.channels.find(c => c.id === target) ?? S.cur.channels.find(c => c.id === recalled('last', id) && !c.nsfw && !c.parentChannelId) ?? S.cur.channels.find(c => c.kind === 'text' && !c.nsfw);
  if (first) return open(first); else clearChat('No text channels');
}
// The switcher, the actions and the shortcuts live in palette.js. The keys are needed before it is loaded.
const KEYS = { switch: 'mod+k', shortcuts: 'mod+/', search: 'mod+shift+f', prev: 'alt+arrowup', next: 'alt+arrowdown', prevUnread: 'alt+shift+arrowup', nextUnread: 'alt+shift+arrowdown', back: 'alt+b', mute: 'mod+shift+m', deafen: 'mod+shift+d' };
const keysNow = () => ({ ...KEYS, ...prefs.keys });
/** The keys that were pressed, as "mod+shift+k". With Alt, some systems turn letters into signs, so the place of the key counts then. */
function comboOf(e) {
  const plain = /^[a-z0-9]$/i.test(e.key) || !/^(Key|Digit)/.test(e.code ?? '') ? e.key.toLowerCase() : e.code.replace(/^(Key|Digit)/, '').toLowerCase();
  return [(e.ctrlKey || e.metaKey) && 'mod', e.altKey && 'alt', e.shiftKey && 'shift', plain].filter(Boolean).join('+');
}
const quickSwitch = async (opts) => (await part('palette')).open(opts);
/** The open conversation's name changed, or who is in it. */
function retitle() { const d = S.chan?.dmId && S.dms.find((x) => x.id === S.chan.dmId); if (!d) return; S.chan.name = dmName(d); headTitle = '👥 ' + dmName(d); $('#chtitle').replaceChildren(...(d.e2ee ? [el('span', { className: 'lock', role: 'img', 'aria-label': 'End-to-end encrypted' }, icon('lock'))] : []), headTitle); if (d.e2ee) headTitle = '🔒 ' + headTitle; render(); updateTitle(); }
function openDm(d) { if (!d) return messageRequests(); S.cur = null; S.mode = 'dm'; loadEmoji(); drawNav(); return open({ id: d.channelId, name: dmName(d), kind: 'text', e2ee: d.e2ee, ready: d.ready, owner: d.owner }, (d.e2ee ? '🔒 ' : '') + (d.kind === 'group' ? '👥 ' : '@ ') + dmName(d), d.id); }
function clearChat(t) {
  threadTools(null); switchDraft(null); $('#present').hidden = $('#newbar').hidden = true; $('#forum').hidden = true; $('#msgs').hidden = false;
  S.chan = null; $('#chtitle').textContent = t; S.msgs.clear(); S.raw.clear(); render(); $('#older').hidden = true; $('#composer').hidden = true;
  if (S.mode === 'community' && !S.communities.length || S.mode === 'dm' && !S.dms.length) {
    const dm = S.mode === 'dm';
    $('#msgs').append(el('li', { className: 'welcome' },
      el('img', { className: 'wmark', src: BASE + '/assets/brand/mark.svg', alt: '', width: 56, height: 56 }),
      el('h2', { textContent: dm ? 'Start a private conversation' : `Welcome, ${S.me.username}` }),
      el('p', { textContent: dm ? 'Direct messages and group chats are end-to-end encrypted. The server only ever stores ciphertext.' : 'Converune is made of runes: places of your own with channels, voice and people you choose. Start one for your friends, bring your Discord server over, or join one with an invite. New runes are end-to-end encrypted by default.' }),
      el('div', { className: 'row' },
        dm ? btn('New message', () => $('#newChannel').click(), 'btn') : btn('Create a rune', () => createCommunity(), 'btn'),
        dm ? null : btn('Copy my Discord server', () => copyDiscord(), 'ghost'),
        dm ? null : btn('Join with a code', joinCommunity, 'ghost'),
        dm ? null : btn('Browse public runes', discover, 'ghost')),
      el('p', { className: 'fine', textContent: (APPLE_TOUCH || matchMedia('(pointer:coarse)').matches ? '' : 'Tip: press ? for keyboard shortcuts. ') + (S.me.passwordSet === false ? '' : 'Keep your recovery code: it opens your account and your saved messages if you lose your password.') })));
  }
}

// ---------- messages ----------
const cacheKey = id => 'cc_cache_' + S.me.id + '_' + id;
function cacheSave() {
  if (!S.chan || S.chan.e2ee) return; // decrypted text is never written to localStorage
  try { localStorage.setItem(cacheKey(S.chan.id), JSON.stringify([...S.msgs.values()].sort((a, b) => a.seq - b.seq).slice(-50))); } catch { /* quota */ }
}
let visited = null; // the chats of this account, newest first
async function open(ch, title, dmId) {
  if (!ch) return;
  if (draftChannel !== ch.id) $('#search').value = '';
  const restricted = ch.nsfw ? ch : S.cur?.channels.find(c => c.id === ch.parentChannelId && c.nsfw);
  if (restricted && !accepted.has(restricted.id)) {
    const ok = await ask('Age-restricted channel', [], { needsOk: true, ok: 'Continue', cancel: 'Go back', content: el('p', { textContent: 'This channel may contain adult content. Continue only if you are at least 18.' }) });
    if (!ok) return;
    accepted.add(restricted.id);
  }
  $('#present').textContent = 'Jump to present ↓';
  visited ??= (recalled('recent', 'chats') ?? '').split(',').filter(Boolean); if (visited[0] !== ch.id) { visited = [ch.id, ...visited.filter((x) => x !== ch.id)].slice(0, 20); remember('recent', 'chats', visited.join()); }
  threadTools(ch); switchDraft(ch.id); timelineStart = null; historical = false; introReady = null; olderFailed = 0; $('#present').hidden = $('#newbar').hidden = true;
  if (S.cur && !ch.parentChannelId) { remember('last', S.cur.id, ch.id); remember('last', 'community', S.cur.id); remember('last', 'dm', null); }
  if (dmId) remember('last', 'dm', dmId);
  $('#msgs').replaceChildren();
  $('#forum').hidden = true; $('#msgs').hidden = false;
  if (ch.kind === 'forum' && !dmId) return showForum(ch);
  if (!dmId && S.cur?.e2ee) ch = { ...ch, e2ee: true, ready: S.cur.ready, owner: S.cur.role === 'owner', cid: S.cur.id };
  S.chan = { ...ch, dmId }; refreshMembersSoon(); drawTyping(); $('#pinsbtn').hidden = false; S.msgs.clear(); S.raw.clear(); S.maxRev = 0; S.minSeq = Infinity;
  headTitle = title ?? '# ' + ch.name; $('#chtitle').replaceChildren(...(headTitle.startsWith('🔒') ? [el('span', { className: 'lock', role: 'img', 'aria-label': 'End-to-end encrypted' }, icon('lock')), headTitle.replace(/^🔒\s*/u, '')] : [headTitle]));
  drawExpiry(); $('#chtopic').textContent = !dmId && ch.topic ? ch.topic : ''; $('#chtopic').title = $('#chtopic').textContent;
  $('#chanset').hidden = !!dmId || !hasPerm('manage_channels');
  $('#composer').hidden = false;
  $('#eventsbtn').hidden = $('#guidesbtn').hidden = !!dmId || !S.cur; $('#callbtn').hidden = !dmId;
  composerState(S.chan);
  $('#chat').classList.remove('open'); $('#channels').classList.remove('open'); $('#menu').setAttribute('aria-expanded', 'false');
  drawSidebar();
  if (!ch.e2ee) try { for (const m of JSON.parse(localStorage.getItem(cacheKey(ch.id)) || '[]')) ingest(m); render(); } catch { /* no cache */ }
  try {
    const { messages } = await api('GET', `/channels/${ch.id}/messages`);
    if (S.chan?.id !== ch.id || historical) return;
    // keep anything the live socket delivered while this request was in flight (encrypted chats merge; plaintext resets its cache)
    if (!ch.e2ee) { for (const [id,m] of S.msgs) if (m.seq <= (messages.at(-1)?.seq ?? 0)) S.msgs.delete(id); S.minSeq = Infinity; }
    messages.forEach(m => ingest(m,true)); S.hasOlder = messages.length >= 50; introReady = ch.id;
    if (ch.e2ee) await rebuild(); else render();
    markRead();
  } catch (e) { if (!e.status) toast('Offline: showing cached messages'); else toast(e.message); }
}
// Keep the most recent contiguous range. A manual scroll or an encrypted search
// may temporarily extend it. Never evict the newer edits/reactions of an older page.
function trimArchive() {
  const source = S.chan.e2ee ? S.raw : S.msgs;
  if (source.size <= 1200) return;
  const oldest = [...source.values()].sort((a,b) => a.seq-b.seq);
  for (const m of oldest.slice(1050)) { source.delete(m.id); S.msgs.delete(m.id); }
  historical = true;
  $('#present').textContent = S.chan.e2ee ? 'History snapshot · newer edits may be missing · Jump to present' : 'History snapshot · Jump to present';
}
function trimLiveHistory() {
  const source = S.chan?.e2ee ? S.raw : S.msgs;
  if (source.size <= 1200 || historical || loadingOlder) return;
  if (timelineStart !== null || !atPresent()) return trimArchive();
  const rows = [...source.values()].sort((a,b) => b.seq-a.seq);
  for (const row of rows.slice(1050)) {
    source.delete(row.id);
    S.msgs.delete(row.id);
  }
  S.minSeq = rows[1049].seq;
  S.hasOlder = true;
}
function ingest(m, defer = false) {
  if (m.channelId !== S.chan?.id) return;
  if (S.chan.e2ee) { const o = S.raw.get(m.id); if (!o || m.rev >= o.rev) S.raw.set(m.id, m); S.maxRev = Math.max(S.maxRev, m.rev); S.minSeq = Math.min(S.minSeq, m.seq); if (defer !== true) scheduleRebuild(); return; }
  if (m.nonce && m.authorId === S.me.id) S.pending.delete(m.nonce); // the live event can arrive before the send response
  const old = S.msgs.get(m.id);
  if (!old || m.rev >= old.rev) S.msgs.set(m.id, m);
  S.maxRev = Math.max(S.maxRev, m.rev); S.minSeq = Math.min(S.minSeq, m.seq);
}
const imgCache = new Map();
function pruneMedia() {
  // Release detached media as the timeline moves. Keep active downloads and players usable.
  if (imgCache.size >= 100) {
    const visible = new Set([...timeline.children].flatMap(row => row.message?.attachments?.map(a => a.id) ?? []));
    for (const [key,promise] of imgCache) {
      if (visible.has(key)) continue;
      imgCache.delete(key);
      promise.then(url => URL.revokeObjectURL(url), () => {});
      if (imgCache.size < 80) break;
    }
  }
}
function mediaBlob(id, key, type) {
  const fetched = api('GET', `/files/${id}`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing'))));
  return key ? fetched.then(async (b) => new Blob([await S.e2eeLib.decryptFile(new Uint8Array(await b.arrayBuffer()), key)], { type: S.e2eeLib.MEDIA_TYPES.includes(type) ? type : 'application/octet-stream' })) : fetched;
}
function imageUrl(id, key, type) {
  if (!imgCache.has(id)) imgCache.set(id, mediaBlob(id, key, type).then((b) => URL.createObjectURL(b)));
  return imgCache.get(id);
}
const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
// every person gets one of six "voice" colours, stable by username
function voiceOf(name) { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return `var(--v${1 + (h % 6)})`; }
const initials = (n) => String(n ?? '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';
S.commands = []; S.stickerNames = new Set();
const roleColors = new Map(); // username -> #rrggbb of their top coloured role
const roleIcons = new Map(); // username -> the emoji of their highest role that has one
const whoEl = (name) => { const w = el('span', { className: 'who', textContent: name ?? 'unknown' }); if (roleIcons.has(name)) w.dataset.icon = roleIcons.get(name); const c = roleColors.get(name); if (c) { w.classList.add('tint'); w.style.setProperty('--rc', c); } return w; };
/** What a person is called in the community on screen: their nickname there, else their own name. */
const shownName = (name) => { const m = S.cur && roster.id === S.cur.id && roster.list.find((u) => u.username === name); return (m && (m.nickname || m.displayName)) || name; };
const isVoice = (k) => k === 'voice' || k === 'stage';
const hasPerm = (p) => S.mode === 'community' && !!S.cur && (isAdminRole(S.cur.role) || !!S.cur.myPerms?.includes(p));
const avatars = new Map(), avatarUrls = new Map(); // username -> { id, ver }
const worn = new Map(); // username -> the relic round their picture
const setWorn = (name, id) => { if (RELICS[id]) worn.set(name, id); else worn.delete(name); };
function avatarUrl(id, ver, rune) {
  const k = id + ':' + ver + (rune ? ':' + rune : '');
  if (!avatarUrls.has(k)) avatarUrls.set(k, api('GET', `/users/${id}/image?kind=avatar${rune ? '&community=' + rune : ''}`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b)));
  return avatarUrls.get(k);
}
function avatar(name) {
  const a = el('span', { className: 'av', 'aria-hidden': 'true' }, runeSvg(name ?? '?')); a.style.setProperty('--vc', voiceOf(name));
  const r = worn.get(name); if (r) a.append(ring(r));
  const i = avatars.get(name), own = i?.rune && S.mode === 'community' && S.cur?.id === i.at; if (own || i?.ver) avatarUrl(i.id, own ? i.rune : i.ver, own ? i.at : null).then((u) => a.firstChild.replaceWith(el('img', { src: u, alt: '' })), () => {});
  return a;
}
/** Recordings made in a browser often do not say how long they are, so the player shows no time and cannot skip. Looking for the end once settles it. */
function knowLength(media) {
  media.addEventListener('loadedmetadata', () => {
    if (media.duration !== Infinity) return; const back = () => { if (media.duration === Infinity) return; media.removeEventListener('durationchange', back); media.currentTime = 0; };
    media.addEventListener('durationchange', back); media.currentTime = 1e7;
  }, { once: true });
}
const bytes = (n) => n >= 1048576 ? (n / 1048576).toFixed(1).replace('.0', '') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
/** A document: what it is and how big, fetched only when somebody wants it. */
function fileCard(a) {
  const b = el('button', { type: 'button', className: 'fileCard', title: 'Download' }, el('i', { 'aria-hidden': 'true', textContent: /\.([^.]{1,4})$/.exec(a.name)?.[1].toUpperCase() ?? 'FILE' }), el('span', {}, el('b', { textContent: a.name }), el('small', { textContent: bytes(a.size) })));
  b.onclick = async () => { b.disabled = true; try { const url = URL.createObjectURL(new Blob([await mediaBlob(a.id, a.key, a.mime)], { type: 'application/octet-stream' })), link = el('a', { href: url, download: a.name }); document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000); } catch { toast('This file could not be downloaded'); } b.disabled = false; };
  return b;
}
function msgEl(m, cont) {
  if (!m.deleted && m.replyTo && parseJoin(m.content)) return joinedEl(m);
  if (m.via) m = { ...m, author: m.via.name, badges: [], bot: false };
  else if (m.author !== S.me.username) setWorn(m.author, m.relic);
  const li = el('li', { 'data-id': m.id, className: cont ? 'cont' : '' });
  li.style.setProperty('--vc', voiceOf(m.author));
  if (m.lost) { li.className = 'lostnote'; li.textContent = /before you joined/.test(m.content) ? '🔒 Messages from before you joined are private.' : m.content; return li; } // nobody's words, so nobody's name
  if (m.deleted) { li.append(avatar(m.author), el('div', { className: 'col' }, el('span', { className: 'del', textContent: 'message deleted' }))); li.classList.add('cont'); return li; }
  const col = el('div', { className: 'col' });
  col.append(el('div', { className: 'head' }, whoEl(m.author), ...badgeEls(m.badges), m.via ? el('span', { className: 'bot via', textContent: m.via.app, title: 'Sent from ' + m.via.app }) : m.bot ? el('span', { className: 'bot', textContent: 'BOT' }) : null, m.pinned ? el('span', { className: 'pinmark', title: 'Pinned', role: 'img', 'aria-label': 'Pinned' }, icon('pin')) : null, el('time', { textContent: fmtTime(m.createdAt) }), m.editedAt && !parseStart(m.content) ? el('span', { className: 'ed', textContent: '(edited)' }) : null));
  if (m.forward) col.append(el('div', { className: 'xpost fwd', textContent: `↪ Forwarded from ${m.forward.author} · ${new Date(m.forward.createdAt).toLocaleDateString()}` }));
  if (m.crosspost) col.prepend(el('div', { className: 'xpost', textContent: `From ${m.crosspost.community} #${m.crosspost.channel}` }));
  if (m.replyTo) col.prepend(el('button', { type:'button', onclick: () => jumpTo(m.replyTo.id), className: 'reply', 'aria-label': `Reply to ${shownName(m.replyTo.author)}: ${m.replyTo.snippet || 'message deleted'}` }, avatar(m.replyTo.author), (() => { const w = whoEl(m.replyTo.author); w.style.setProperty('--vc', voiceOf(m.replyTo.author)); w.textContent = shownName(m.replyTo.author) ?? 'unknown'; return w; })(), el('span', { className: 'rtext', textContent: [...S.blocked.values()].includes(m.replyTo.author) ? 'somebody you blocked' : m.replyTo.snippet || 'message deleted' })));
  const body = el('div', { className: 'body', dir:'auto' });
  { const poll = parsePoll(m.content), stk = stickerOf(m.content), game = !m.via && !m.forward && parseStart(m.content);
    if (game) col.append(gameEl(m, game)); else if (poll) col.append(pollEl(m, poll)); else if (stk) col.append(stickerEl(stk)); else { body.append(md(m.content)); col.append(body); } }
  if (m.components?.length) col.append(componentsEl(m));
  if (m.thread) col.append(threadBtn(m));
  if (prefs.linkPreviews && !m.deleted) previewEl(m, col);
  if (m.attachments.length) col.append(el('div', { className: 'atts' }, ...m.attachments.map(a => {
    const kind = a.mime.split('/')[0]; if (!['image', 'audio', 'video'].includes(kind)) return fileCard(a);
    const media = kind === 'image' ? el('img',{alt:a.name,loading:'lazy'}) :
      el(kind === 'video' ? 'video' : 'audio',{controls:true,preload:'metadata',playsInline:true,'aria-label':a.name});
    if (a.w && a.h && kind !== 'audio') { const [mw, mh] = kind === 'image' ? [360, 280] : [420, 360]; media.style.width = Math.round(a.w * Math.min(1, mw / a.w, mh / a.h)) + 'px'; media.style.aspectRatio = `${a.w} / ${a.h}`; } // the room is there before the picture is
    const download = el('a',{download:a.name,textContent:'Download '+a.name,className:'mediaDownload'});
    if (kind === 'image' || /^voice-note\./.test(a.name)) download.hidden = true; // opening the picture has a Save button
    if (kind !== 'image') knowLength(media);
    imageUrl(a.id,a.key,a.mime).then(url => { media.src = url; download.href = url; }).catch(() => { download.hidden = false; download.textContent = 'Media unavailable'; });
    return el('div',{},media,download);
  })));
  const votes = parsePoll(m.content)?.opts.map((o) => o.emoji) ?? [], reacts = m.reactions.filter((r) => !votes.includes(r.emoji)); // votes are already counted in the poll
  if (reacts.length) col.append(el('div', { className: 'reacts' }, ...reacts.map((r) => el('button', { type: 'button', className: r.super ? 'super' + (burstOnce(m.id + r.emoji) ? ' burst' : '') : '', 'aria-pressed': r.users.includes(S.me.id), 'aria-label': `${unborrow(r.emoji)} ${r.users.length}${r.super ? ', super' : ''}`, title: whoReacted(r), onclick: () => react(m, r.emoji, !r.users.includes(S.me.id)) }, emojiNode(r.emoji), ' ' + r.users.length))));
  li.append(avatar(m.author), col, el('button', { className: 'more', type: 'button', 'aria-label': 'Message actions', textContent: '⋯', onclick: () => messageActions(m) }));
  const label = col.querySelector('.who');
  const member = S.cur && roster.id === S.cur.id && roster.list.find(u => u.id === m.authorId);
  if (label && m.author) {
    label.tabIndex = 0; label.setAttribute('role','button'); label.onclick = () => showProfile(m.author, label);
    label.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); label.click(); } };
  }
  if (label && (member?.nickname || member?.displayName || m.displayName)) { label.title = m.author; label.textContent = member?.nickname || member?.displayName || m.displayName; }
  if (body.querySelector('.mention.me')) li.classList.add('mentioned');
  const act = (name, ic, onclick) => { const b = btn('', onclick); b.append(typeof ic === 'string' ? icon(ic) : ic); b.title = name; b.setAttribute('aria-label', name); return b; };
  const quick = [...new Set([...oftenUsed(3), '👍', '❤️', '😂'])].slice(0, 3); // the three this person reaches for most
  const actions = el('div', { className:'fastActions' }, ...quick.map((e) => { const b = act('React with ' + e, emojiNode(e), () => { emojiUsed(e); react(m, e, !m.reactions.find((r) => r.emoji === e)?.users.includes(S.me.id)); }); b.classList.add('quick'); return b; }),
    act('React', 'smile', (e) => openEmojiPicker(v => react(m,v,true), 'React with…', { anchor: e.currentTarget })), act('Reply', 'reply', () => setReply(m)), m.authorId === S.me.id && !m.bot && !m.poll && !m.via && !parseStart(m.content) ? act('Edit', 'edit', () => editMessage(m)) : null);
  const face = li.querySelector(':scope > .av'); if (face && m.author && !m.via) { face.classList.add('tap'); face.onclick = () => showProfile(m.author, face); }
  li.append(actions);
  li.oncontextmenu = e => { if (!window.getSelection().toString() && !e.target.closest('a,img')) { e.preventDefault(); messageActions(m); } };
  for (const image of li.querySelectorAll('.atts img')) {
    image.tabIndex = 0; image.setAttribute('role','button');
    image.onclick = () => ask(image.alt || 'Image', [], { content: el('div', { className: 'viewing' }, el('img',{src:image.src, alt:image.alt,className:'viewer'}), el('a', { href: image.src, download: image.alt || 'image', className: 'savePhoto', textContent: 'Save' })) });
    image.onkeydown = e => { if (e.key === 'Enter') image.click(); };
  }
  return li;
}
const whoReacted = (r) => { const names = r.users.map((id) => id === S.me.id ? 'You' : S.names.get(id) ?? 'Someone'); return (names.length > 6 ? names.slice(0, 6).join(', ') + ` and ${names.length - 6} more` : names.join(', ').replace(/, ([^,]*)$/, ' and $1')) + ' reacted with ' + r.emoji; };
function pendingEl(p) {
  const li = el('li', { className: p.status });
  li.style.setProperty('--vc', voiceOf(S.me.username));
  const col = el('div', { className: 'col' }, el('div', { className: 'head' }, el('span', { className: 'who', textContent: shownName(S.me.username) })), el('div', { textContent: parseStart(p.content) ? '🔴 Starting Connect Four' : p.content || '(image)' }));
  if (p.status === 'failed') col.append(el('span', { className: 'ed', textContent: `Not sent: ${p.error}. ` }), btn('Retry', () => { trySend(p); render(); }), btn('Copy', () => navigator.clipboard?.writeText(p.content).then(() => toast('Copied'), () => toast('Copy failed'))), btn('Discard', () => outbox.discard(p)));
  else col.append(el('span', { className: 'ed', textContent: p.waiting ? 'Waiting for a connection…' : 'Sending…' }));
  li.append(avatar(S.me.username), col);
  return li;
}
// Only IDs and display preferences persist. Drafts and decrypted content stay in memory.
function recalled(kind, id) { return localStorage.getItem(`cv:${S.me.id}:${kind}:${id}`); }
function remember(kind, id, value) {
  const key = `cv:${S.me.id}:${kind}:${id}`;
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* storage unavailable */ }
}
const timeline = $('#msgs'), windowSize = 150;
let timelineStart = null, historical = false, loadingOlder = false;
const ordered = () => [...S.msgs.values()].sort((a,b) => a.seq - b.seq);
let pinned = true; // reading the newest messages: stay there when a picture loads or the phone keyboard opens
const atPresent = () => !historical && timelineStart === null && timeline.scrollTop + timeline.clientHeight >= timeline.scrollHeight - 45;
let headTitle = '', introFor = '', introRow = null, introReady = null; // set once a conversation's history has loaded, so the intro never flashes first
function introEl() { // the very beginning of a conversation says where you are
  const ch = S.chan, name = ch.name, key = [ch.id, name, ch.topic].join('|');
  if (introFor === key) return introRow;
  introFor = key;
  return introRow = el('li', { className: 'intro' }, ch.dmId ? avatar(name) : el('span', { className: 'imark' }, icon(ch.kind === 'announce' ? 'horn' : ch.kind === 'thread' ? 'thread' : isVoice(ch.kind) ? 'speaker' : 'hash')),
    el('h2', { textContent: ch.dmId ? name : 'Welcome to ' + (ch.kind === 'text' ? '#' : '') + name }), el('p', { textContent: ch.topic || (ch.dmId ? 'This is where your conversation begins.' : ch.kind === 'thread' ? 'This is the start of the thread.' : 'This is the start of the channel.') + (ch.e2ee ? ' Messages here are end-to-end encrypted.' : '') }));
}
// People you blocked, by id and by name. What they write in a rune you share is folded away until you ask for it.
S.blocked = new Map(); const peeked = new Set();
async function loadBlocks() { try { S.blocked = new Map((await api('GET', '/blocks')).blocks.map((b) => [b.id, b.username])); } catch { return; } applyBlocks(); if (S.chan) render(); }
function applyBlocks() { for (const p of S.voice?.peers.values() ?? []) { p.audio.volume = Math.min(1, prefs.volume / 100) * userVol(p.id); p.audio.muted = S.mic.deaf || S.blocked.has(p.id); } }
const hushed = (m) => !!m && S.blocked.has(m.authorId) && !m.via && !m.deleted && !peeked.has(m.id);
/** One line for a whole run of them; the rest of the run takes no room. */
function hushEl(m, run) {
  const li = el('li', { 'data-id': m.id, className: 'hush' + (run ? '' : ' rest') });
  if (run) li.append(el('span', { textContent: run.length === 1 ? 'Message from somebody you blocked' : `${run.length} messages from somebody you blocked` }), btn('Show', () => { for (const id of run) peeked.add(id); render(); }));
  return li;
}
function render() {
  const stick = atPresent(), all = ordered(); linkGames(all);
  const held = document.activeElement?.closest?.('.c4col'), hold = held && [held.closest('li')?.dataset.id, held.dataset.col]; // a keyboard player keeps their place
  const start = timelineStart === null ? Math.max(0, all.length - windowSize) : timelineStart;
  const rows = [], day = m => new Date(m.createdAt).toLocaleDateString(undefined, { dateStyle: 'long' });
  const old = new Map([...timeline.children].map(row => [row.dataset.id,row]));
  for (let i = start; i < Math.min(start + windowSize, all.length); i++) {
    const m = all[i], prev = all[i-1], boundary = !prev || day(prev) !== day(m), hush = hushed(m), head = hush && (i === start || boundary || !hushed(prev)); let run = null;
    if (head) { run = [m.id]; for (let k = i + 1; k < all.length && hushed(all[k]) && day(all[k]) === day(m); k++) run.push(all[k].id); }
    const unread = S.chan?.unread && m.seq > S.chan.lastRead && (!prev || prev.seq <= S.chan.lastRead);
    const cont = !hush && !hushed(prev) && !boundary && !unread && !prev.deleted && !m.deleted && !prev.lost && prev.authorId === m.authorId && prev.via?.name === m.via?.name && !m.replyTo && m.createdAt - prev.createdAt < 300000;
    let row = old.get(m.id);
    const member = roster.id === S.cur?.id && roster.list.find(u => u.id === m.authorId);
    const identity = [member?.nickname,member?.displayName,member?.avatar,member?.runeAvatar,member?.color,m.replyTo && shownName(m.replyTo.author),hush && (run?.length ?? 'rest'),m.replyTo && [...S.blocked.values()].includes(m.replyTo.author), gameKey(m), parseJoin(m.content) && gameLinks.joins.get(m.replyTo?.id)?.id, worn.get(m.author), roleIcons.get(m.author)].join(':');
    if (!row || row.identity !== identity || row.previews !== prefs.linkPreviews || row.message !== m || row.classList.contains('cont') !== !!cont) {
      if (!hush && m.content && arrivedLive.has(m.id) && !greeted.has(m.id)) { greeted.add(m.id); if (isGreeting(m.content)) snow?.burst(); }
      row = hush ? hushEl(m, run) : msgEl(m, cont); row.message = m; row.identity = identity; row.previews = prefs.linkPreviews;
    }
    if (boundary || unread) row.dataset.separator = unread ? 'New messages' : day(m);
    else delete row.dataset.separator;
    row.classList.toggle('fresh', !!unread);
    rows.push(row);
  }
  if (timelineStart === null && !historical) rows.push(...[...S.pending.values()].filter(p => p.chan === S.chan?.id).map(pendingEl));
  if (S.chan && introReady === S.chan.id && start === 0 && !S.hasOlder && !historical) rows.unshift(introEl());
  const keep = new Set(rows);
  for (const node of [...timeline.children]) if (!keep.has(node)) node.remove();
  rows.forEach((row,i) => { if (timeline.children[i] !== row) timeline.insertBefore(row, timeline.children[i] ?? null); });
  if (hold && !held.isConnected) timeline.querySelector(`li[data-id="${CSS.escape(hold[0] ?? '')}"] .c4col[data-col="${hold[1]}"]`)?.focus({ preventScroll: true });
  pruneMedia();
  if (stick) timeline.scrollTop = timeline.scrollHeight;
  pinned = atPresent();
  $('#present').hidden = !S.chan || pinned;
  $('#older').hidden = !S.hasOlder || !(olderFailed || timeline.scrollHeight <= timeline.clientHeight + 1); // scrolling up loads them; the button is for when it cannot
  drawNewbar();
  if (!historical) cacheSave();
}
function moveWindow(start, anchor) {
  const before = anchor?.getBoundingClientRect().top;
  timelineStart = start + windowSize >= S.msgs.size ? null : Math.max(0, start);
  render();
  if (anchor?.isConnected) timeline.scrollTop += anchor.getBoundingClientRect().top - before;
}
let olderRun = null, olderFailed = 0;
/** Fetches the 50 messages before the loaded ones. What is being read stays exactly where it is. */
function loadOlder() {
  const channel = S.chan;
  if (!channel || !S.hasOlder) return Promise.resolve(false);
  return olderRun ??= fetchOlder(channel).finally(() => { olderRun = null; loadingOlder = false; });
}
async function fetchOlder(channel) {
  loadingOlder = true;
  try {
    const { messages } = await api('GET', `/channels/${channel.id}/messages?before=${S.minSeq}&limit=50`);
    if (channel !== S.chan) return false;
    const stick = atPresent(), top = timeline.getBoundingClientRect().top;
    const reading = stick ? null : [...timeline.children].find(row => row.dataset.id && row.getBoundingClientRect().bottom > top), id = reading?.dataset.id, was = reading?.getBoundingClientRect().top;
    messages.forEach(m => ingest(m,true)); S.hasOlder = messages.length === 50; olderFailed = 0;
    trimArchive();
    if (channel.e2ee) await rebuild();
    if (channel !== S.chan) return false;
    if (id) {
      const at = Math.max(0, ordered().findIndex(m => m.id === id) - 50);
      timelineStart = at + windowSize >= S.msgs.size ? null : at;
    }
    render();
    const row = id && [...timeline.children].find(n => n.dataset.id === id);
    if (row) timeline.scrollTop += row.getBoundingClientRect().top - was;
    return true;
  } catch (e) { if (channel === S.chan) { olderFailed = Date.now(); toast(e.message); render(); } return false; }
}
$('#older').onclick = () => loadOlder();
/** After a break: how much is new, and one press to where you stopped. Gone once that place has been on screen. */
function drawNewbar() {
  const ch = S.chan, bar = $('#newbar');
  if (ch?.unread && ch.lastRead && !ch.caughtUp && introReady === ch.id && !historical && (S.minSeq <= ch.lastRead || !S.hasOlder)) {
    const row = timeline.querySelector('[data-separator="New messages"]');
    if (row && row.getBoundingClientRect().bottom > timeline.getBoundingClientRect().top) ch.caughtUp = true;
  }
  bar.hidden = !(ch?.unread && ch.lastRead && !ch.caughtUp && introReady === ch.id && !historical && S.msgs.size) || timeline.hidden;
  if (!bar.hidden) bar.textContent = `↑ ${ch.unread} new message${ch.unread === 1 ? '' : 's'}`;
}
$('#newbar').onclick = async () => {
  const ch = S.chan; if (!ch) return;
  for (let i = 0; i < 20 && ch === S.chan && S.hasOlder && S.minSeq > ch.lastRead; i++) if (!await loadOlder()) return;
  if (ch !== S.chan) return;
  const first = ordered().find(m => m.seq > ch.lastRead); if (!first) return;
  ch.caughtUp = true; drawNewbar(); await jumpTo(first.id);
};
const stayAtPresent = () => { if (pinned && !historical && timelineStart === null) { timeline.scrollTop = timeline.scrollHeight; $('#present').hidden = true; } };
timeline.addEventListener('load', stayAtPresent, true); timeline.addEventListener('loadedmetadata', stayAtPresent, true);
new ResizeObserver(stayAtPresent).observe(timeline);
// iPhones lay the keyboard over the page instead of making the page shorter, then push the page up so the header is lost.
// Fit the app into the part that can still be seen.
const seen = window.visualViewport, root = document.documentElement;
function fitKeyboard() {
  if (!seen || seen.scale > 1.01) return;
  const open = !$('#app').hidden && root.clientHeight - seen.height > 120;
  if (open) { root.style.setProperty('--seen', seen.height + 'px'); root.style.setProperty('--seenTop', Math.max(0, seen.offsetTop) + 'px'); } // before the class, or the list briefly has no height and loses its place
  root.classList.toggle('keyboard', open);
  if (open && (window.scrollY || seen.offsetTop)) window.scrollTo(0, 0);
}
seen?.addEventListener('resize', fitKeyboard); seen?.addEventListener('scroll', fitKeyboard);
// iPhones and iPads never send "contextmenu", so a long press is turned into one here. Other phones send it themselves.
const APPLE_TOUCH = /iP(hone|ad|od)/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
if (APPLE_TOUCH) {
  root.classList.add('appleTouch');
  let timer, from = null, opened = false;
  const cancel = () => { clearTimeout(timer); from = null; };
  document.addEventListener('touchstart', (e) => {
    cancel(); opened = false;
    if (e.touches.length !== 1 || !e.target.closest?.('#communities button,#clist li,#msgs li[data-id]') || e.target.closest('video,audio,input,textarea')) return;
    const { clientX, clientY } = e.touches[0], target = e.target;
    from = { x: clientX, y: clientY };
    timer = setTimeout(() => { if (target.isConnected) opened = !target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY })); }, 480);
  }, { passive: true });
  document.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (from && Math.hypot(t.clientX - from.x, t.clientY - from.y) > 10) cancel(); }, { passive: true });
  document.addEventListener('touchcancel', cancel);
  document.addEventListener('touchend', (e) => { cancel(); if (opened) { opened = false; e.preventDefault(); } }); // lifting the finger must not also press what is under it
}
$('#present').onclick = () => {
  const ch = S.chan;
  if (historical && ch) return open(ch, headTitle, ch.dmId);
  timelineStart = null; timeline.scrollTop = timeline.scrollHeight; trimLiveHistory(); render(); timeline.scrollTop = timeline.scrollHeight; markRead();
};
timeline.onscroll = () => {
  if (!S.chan || loadingOlder || timeline.hidden) return;
  const start = timelineStart ?? Math.max(0,S.msgs.size-windowSize);
  if (timeline.scrollTop < 700 && !start && S.hasOlder && introReady === S.chan.id && Date.now() - olderFailed > 5000) loadOlder(); // before the top is reached, so there is nothing to wait for
  if (timeline.scrollTop < 700 && start) moveWindow(start-50,timeline.firstElementChild);
  else if (timelineStart !== null && timeline.scrollHeight-timeline.scrollTop-timeline.clientHeight < 35) moveWindow(start+50,timeline.lastElementChild);
  $('#present').hidden = pinned = atPresent();
  drawNewbar();
  if (atPresent()) markRead();
};
function forgetChannel(id) {
  clearTimeout(readTimers.get(id)); readTimers.delete(id);
  drafts.delete(id); accepted.delete(id); localStorage.removeItem(cacheKey(id));
}
function markRead() {
  if (!S.chan || document.hidden || !atPresent()) return;
  const ch = S.chan, list = S.mode === 'dm' ? S.dms.find(d => d.channelId === ch.id) : S.cur?.channels.find(c => c.id === ch.id);
  let seq = 0; for (const m of (ch.e2ee ? S.raw : S.msgs).values()) seq = Math.max(seq,m.seq);
  if (!seq || !list || (!list.unread && list.lastRead >= seq)) return;
  list.unread = 0; list.mentions = 0; list.lastRead = seq; drawNav(); drawSidebar(); updateTitle();
  clearTimeout(readTimers.get(ch.id));
  readTimers.set(ch.id, setTimeout(() => {
    readTimers.delete(ch.id);
    api('POST', `/channels/${ch.id}/read`, { seq }).catch(() => { list.lastRead = 0; });
  }, 300));
}
async function jumpTo(id) {
  const ch = S.chan;
  if (!ch) return;
  try {
    if (!S.msgs.has(id) && !ch.e2ee) {
      const page = await api('GET', `/channels/${ch.id}/messages?around=${encodeURIComponent(id)}`);
      if (ch !== S.chan) return;
      historical = true; S.msgs.clear(); S.minSeq = Infinity;
      page.messages.forEach(m => ingest(m)); S.hasOlder = page.older;
    }
    for (let i=0; ch === S.chan && ch.e2ee && !S.msgs.has(id) && S.hasOlder && i<20; i++) if (!await loadOlder()) break;
    if (ch !== S.chan) return;
    const i = ordered().findIndex(m => m.id === id);
    if (i < 0) return toast('Message unavailable in loaded history');
    moveWindow(Math.max(0,i-60));
    const row = [...timeline.children].find(n => n.dataset.id === id);
    row?.scrollIntoView({ block: 'center' }); row?.classList.add('target');
    setTimeout(() => row?.classList.remove('target'), 2600);
  } catch (e) { toast(e.message); }
}
async function react(m, emoji, add, big = false) { try { if (add) emoji = await borrow(emoji, m.channelId); if (S.chan?.e2ee) await sendEvent({ t: 'react', target: m.id, emoji, on: add, ...(big ? { super: true } : {}) }); else await api(add ? 'PUT' : 'DELETE', `/messages/${m.id}/reactions/${encodeURIComponent(emoji)}${big ? '?super=1' : ''}`); } catch (e) { toast(e.message); } }
const EMOJI = ['👍', '❤️', '😂', '🎉', '🔥', '👀', '🙏', '😮'];
const EMOJI_COMMON = [['grin','😀'],['smile','😄'],['joy','😂'],['rofl','🤣'],['wink','😉'],['blush','😊'],['heart_eyes','😍'],['kiss','😘'],['thinking','🤔'],['neutral','😐'],['unamused','😒'],['roll_eyes','🙄'],['sob','😭'],['cry','😢'],['angry','😠'],['scream','😱'],['sweat','😅'],['sunglasses','😎'],['nerd','🤓'],['sleepy','😴'],['party','🥳'],['pleading','🥺'],['skull','💀'],['ghost','👻'],['clown','🤡'],['poop','💩'],['thumbsup','👍'],['thumbsdown','👎'],['clap','👏'],['pray','🙏'],['wave','👋'],['ok_hand','👌'],['victory','✌️'],['muscle','💪'],['eyes','👀'],['raised_hands','🙌'],['handshake','🤝'],['point_up','☝️'],['heart','❤️'],['orange_heart','🧡'],['yellow_heart','💛'],['green_heart','💚'],['blue_heart','💙'],['purple_heart','💜'],['broken_heart','💔'],['sparkling_heart','💖'],['fire','🔥'],['sparkles','✨'],['star','⭐'],['boom','💥'],['100','💯'],['tada','🎉'],['gift','🎁'],['trophy','🏆'],['crown','👑'],['rocket','🚀'],['zap','⚡'],['rainbow','🌈'],['sun','☀️'],['moon','🌙'],['cloud','☁️'],['snowflake','❄️'],['tree','🌲'],['flower','🌸'],['dog','🐶'],['cat','🐱'],['fox','🦊'],['panda','🐼'],['unicorn','🦄'],['bee','🐝'],['butterfly','🦋'],['pizza','🍕'],['burger','🍔'],['fries','🍟'],['taco','🌮'],['cake','🎂'],['cookie','🍪'],['coffee','☕'],['beer','🍺'],['wine','🍷'],['apple','🍎'],['banana','🍌'],['soccer','⚽'],['basketball','🏀'],['game','🎮'],['music','🎵'],['guitar','🎸'],['headphones','🎧'],['camera','📷'],['phone','📱'],['computer','💻'],['bulb','💡'],['book','📖'],['pencil','✏️'],['pushpin','📌'],['lock','🔒'],['key','🔑'],['bell','🔔'],['check','✅'],['x','❌'],['warning','⚠️'],['question','❓'],['exclamation','❗'],['hourglass','⏳'],['car','🚗'],['plane','✈️'],['house','🏠'],['earth','🌍']];
// Short everyday names first, then the rest of Unicode; [name, glyph]
const EMOJI_TONES = new Set(EMOJI_DATA.filter((e) => e[2]).map((e) => e[1])), COMMON_GLYPHS = new Set(EMOJI_COMMON.map((e) => e[1]));
const EMOJI_SET = [...EMOJI_COMMON, ...EMOJI_DATA.filter((e) => !COMMON_GLYPHS.has(e[1])).map((e) => [e[0], e[1]])], EMOJI_LONG = new Map(EMOJI_DATA.map((e) => [e[1], e[0]]));
const SKIN = ['', '\u{1F3FB}', '\u{1F3FC}', '\u{1F3FD}', '\u{1F3FE}', '\u{1F3FF}'];
const toned = (g) => (prefs.tone && SKIN.includes(prefs.tone) && EMOJI_TONES.has(g) ? g.replace('\uFE0F', '') + prefs.tone : g);
const emojiName = (e) => { const m = /^:([A-Za-z0-9_]{2,32}):$/.exec(e); return m ? m[1].toLowerCase() : null; };
function emojiNode(e) { const far = FAR_ONE.exec(e); if (far) return emojiImg(far[1], far[2]); const n = emojiName(e); if (n && S.emoji.has(n)) return emojiImg(n, S.emoji.get(n)); return document.createTextNode(e); }
function emojiMatches(q, withStickers = false) {
  q = q.toLowerCase();
  return [...[...S.emoji.keys()].filter((n) => n.includes(q) && (withStickers || !S.stickerNames.has(n))).map((n) => ({ value: ':' + n + ':', label: ':' + n + ':', node: () => emojiImg(n, S.emoji.get(n)) })), ...EMOJI_SET.filter(([n, g]) => n.includes(q) || EMOJI_LONG.get(g)?.includes(q)).map(([n, g]) => ({ value: toned(g), label: ':' + n + ':', node: () => document.createTextNode(toned(g)) }))];
}
function gifPane() {
  const channel = S.chan, search = el('input', { type: 'search', placeholder: 'Search GIFs', 'aria-label': 'Search GIFs', maxLength: 50, autocomplete: 'off' }), grid = el('div', { className: 'gifs' }), urls = []; let timer, turn = 0;
  const blob = (id, size) => api('GET', `/gifs/${id}${size ? '?size=' + size : ''}`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('That GIF could not be loaded'))));
  const load = async () => {
    const mine = ++turn;
    try {
      const { results } = await api('GET', '/gifs?q=' + encodeURIComponent(search.value.trim())); if (mine !== turn) return;
      grid.replaceChildren(...(results.length ? results.map((g) => { const img = el('img', { alt: g.title }); blob(g.id, 'small').then((b) => { const u = URL.createObjectURL(b); urls.push(u); img.src = u; }, () => {});
        return el('button', { type: 'button', title: g.title, 'aria-label': g.title, onclick: async () => { closeDlg(); try { const b = await blob(g.id); if (S.chan === channel) await stageFiles([new File([b], 'gif.gif', { type: 'image/gif' })]); } catch (e) { toast(e.message); } } }, img); }) : [el('p', { textContent: 'No GIFs found.' })]));
    } catch (e) { grid.replaceChildren(el('p', { textContent: e.message })); }
  };
  search.oninput = () => { clearTimeout(timer); timer = setTimeout(load, 350); };
  return { search, node: el('div', { className: 'gifpane' }, search, grid, el('p', { className: 'fine', textContent: 'Powered by GIPHY. Your search goes through this server; GIPHY does not see who you are.' })), start: load, end: () => { turn++; urls.forEach((u) => URL.revokeObjectURL(u)); } };
}
let ALL_EMOJI = null; // [name, glyph, group], sorted into groups the first time the picker opens
const allEmoji = () => { if (!ALL_EMOJI) { const have = new Set(EMOJI_SET.map((e) => e[1])); ALL_EMOJI = [...EMOJI_SET.map(([n, g]) => [n, g, groupOf(g)]), ...flags().filter(([, g]) => !have.has(g)).map(([n, g]) => [n, g, 'flags'])]; } return ALL_EMOJI; };
const emojiUsed = (value) => { const u = { ...prefs.emojiUse }; u[value] = (u[value] ?? 0) + 1; const top = Object.entries(u).sort((a, b) => b[1] - a[1]).slice(0, 60); prefs.emojiUse = Object.fromEntries(top[0][1] > 200 ? top.map(([k, v]) => [k, Math.ceil(v / 2)]) : top); savePrefs(); };
const emojiThere = (value) => { const n = emojiName(value); return !n || S.emoji.has(n); };
const oftenUsed = (n) => Object.entries(prefs.emojiUse ?? {}).sort((a, b) => b[1] - a[1]).map(([v]) => v).filter(emojiThere).filter((v) => !S.stickerNames.has(emojiName(v) ?? '')).slice(0, n);
/** Emoji, stickers and GIFs in one panel that opens from the button. Shift keeps it open for the next one; a right click or a long press makes a favourite. */
async function openEmojiPicker(onPick, title = 'Pick an emoji', { stickers = false, anchor = null, tab = 'emoji' } = {}) {
  const canAdd = S.mode === 'community' && isAdminRole(S.cur?.role), foot = el('div', { className: 'efoot', 'aria-hidden': 'true' }), pane = el('div', { className: 'epane' }), byGlyph = new Map(allEmoji().map(([n, g]) => [g, n]));
  const nameOf = (v) => emojiName(v) ?? byGlyph.get(v) ?? byGlyph.get(v.replace(/[\u{1F3FB}-\u{1F3FF}]/u, '')) ?? byGlyph.get(v.replace(/[\u{1F3FB}-\u{1F3FF}]/u, '') + '\uFE0F') ?? '';
  const show = (v) => { const fav = prefs.emojiFav?.includes(v); foot.replaceChildren(...(v ? [el('span', { className: 'ebig' }, emojiNode(v)), el('span', {}, el('b', { textContent: ':' + nameOf(v) + ':' }), el('small', { textContent: (fav ? '★ Favourite. ' : '') + (emojiName(v) && S.cur ? 'From ' + S.cur.name : 'Right-click to ' + (fav ? 'remove from' : 'add to') + ' favourites') }))] : [el('small', { textContent: 'Hold Shift to pick several' })])); };
  const pick = (v, e) => { emojiUsed(v); if (!e.shiftKey) closeDlg(); onPick(v); };
  const favourite = (v) => { const has = prefs.emojiFav?.includes(v); prefs.emojiFav = has ? prefs.emojiFav.filter((x) => x !== v) : [...(prefs.emojiFav ?? []), v].slice(-40); savePrefs(); toast(has ? 'Removed from favourites' : 'Added to favourites'); draw(); show(v); };
  const cell = (v, label = nameOf(v)) => { const b = el('button', { type: 'button', title: ':' + label + ':', 'aria-label': ':' + label + ':', onclick: (e) => pick(v, e) }, emojiNode(v)); b.oncontextmenu = (e) => { e.preventDefault(); favourite(v); }; b.onpointerenter = b.onfocus = () => show(v); return b; };
  const part = (id, name, values) => values.length ? el('section', { id: 'eg-' + id, className: 'epart', 'aria-label': name }, el('h3', { textContent: name }), el('div', { className: 'egrid' }, ...values.map((v) => cell(v)))) : null;
  let draw = () => {}, gifs = null;
  const emojiPane = () => {
    const search = el('input', { type: 'search', placeholder: 'Find an emoji', 'aria-label': 'Search emoji', maxLength: 32, autocomplete: 'off' }), list = el('div', { className: 'elist' }), rail = el('nav', { className: 'erail', 'aria-label': 'Emoji groups' });
    const hand = () => '👏' + (SKIN.includes(prefs.tone ?? '') ? prefs.tone ?? '' : ''), tones = el('div', { className: 'tones', role: 'group', 'aria-label': 'Skin tone', hidden: true }), toneBtn = el('button', { type: 'button', className: 'tonebtn', 'aria-label': 'Skin tone', 'aria-expanded': 'false', title: 'Skin tone', textContent: hand(), onclick: () => { tones.hidden = !tones.hidden; toneBtn.setAttribute('aria-expanded', String(!tones.hidden)); } });
    tones.append(...SKIN.map((t, i) => el('button', { type: 'button', textContent: '👏' + t, 'aria-label': ['Default', 'Light', 'Medium light', 'Medium', 'Medium dark', 'Dark'][i] + ' skin tone', 'aria-pressed': String((prefs.tone ?? '') === t), onclick: () => { prefs.tone = t; savePrefs(); for (const [k, b] of [...tones.children].entries()) b.setAttribute('aria-pressed', String(k === i)); tones.hidden = true; toneBtn.setAttribute('aria-expanded', 'false'); toneBtn.textContent = hand(); draw(); } })));
    draw = () => {
      const q = search.value.trim().toLowerCase().replace(/\s+/g, '_'), own = [...S.emoji.keys()].filter((n) => !S.stickerNames.has(n)), at = list.scrollTop; rail.hidden = !!q;
      if (q) { const hits = [...own.filter((n) => n.includes(q)).map((n) => ':' + n + ':'), ...allEmoji().filter(([n, g]) => n.includes(q) || EMOJI_LONG.get(g)?.includes(q)).map(([n, g], i) => [n === q || n === 'flag_' + q ? 0 : n.startsWith(q) || n.startsWith('flag_' + q) ? 1 : 2, i, g]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map(([, , g]) => toned(g))]; list.replaceChildren(hits.length ? el('div', { className: 'egrid' }, ...[...new Set(hits)].map((v) => cell(v))) : el('p', { className: 'enone', textContent: 'No emoji match that name.' })); return; }
      const parts = [['fav', 'Favourites', 'bookmark', (prefs.emojiFav ?? []).filter(emojiThere)], ['often', 'Frequently used', 'history', oftenUsed(27)], ['own', S.cur?.name ?? 'This rune', null, own.map((n) => ':' + n + ':')], ...GROUPS.map(([id, name, sign]) => [id, name, sign, allEmoji().filter((e) => e[2] === id).map((e) => toned(e[1]))])].filter((x) => x[3].length);
      list.replaceChildren(...parts.map(([id, name, , values]) => part(id, name, values))); list.scrollTop = at;
      rail.replaceChildren(...parts.map(([id, name, sign]) => el('button', { type: 'button', title: name, 'aria-label': name, onclick: () => { const t = list.querySelector('#eg-' + id); list.scrollTop = t.offsetTop - list.offsetTop; } }, sign === null ? el('span', { className: 'eini', textContent: initials(name) }) : ICONS[sign] ? icon(sign) : sign)));
      mark();
    };
    const mark = () => { const top = list.scrollTop + list.offsetTop + 30; let now = 0; [...list.children].forEach((c, i) => { if (c.offsetTop <= top) now = i; }); [...rail.children].forEach((b, i) => b.setAttribute('aria-current', String(i === now))); };
    list.onscroll = mark; search.oninput = () => { list.scrollTop = 0; draw(); };
    search.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('.egrid button')?.click(); } else if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('.egrid button')?.focus(); } };
    list.onkeydown = (e) => { const g = document.activeElement?.closest('.egrid'); if (!g) return; const all = [...list.querySelectorAll('.egrid button')], i = all.indexOf(document.activeElement), wide = Math.max(1, Math.round(g.clientWidth / document.activeElement.offsetWidth)), step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: wide, ArrowUp: -wide }[e.key]; if (!step) return; e.preventDefault(); if (i + step < 0) return search.focus(); all[Math.min(all.length - 1, i + step)]?.focus(); };
    pane.replaceChildren(el('div', { className: 'esearch' }, search, toneBtn, canAdd && stickers ? el('button', { type: 'button', className: 'ghost', textContent: 'Add emoji', onclick: () => { closeDlg(); $('#manage').click(); } }) : null), tones, el('div', { className: 'ebody' }, rail, list), foot); draw(); show(''); return search;
  };
  const stickerPane = () => { draw = () => {}; const all = [...S.emoji.keys()].filter((n) => S.stickerNames.has(n)); pane.replaceChildren(all.length ? el('div', { className: 'stickergrid' }, ...all.map((n) => el('button', { type: 'button', title: n, 'aria-label': 'Sticker ' + n, onclick: () => { closeDlg(); onPick(':' + n + ':'); } }, emojiImg(n, S.emoji.get(n))))) : el('div', { className: 'enone' }, el('p', { textContent: S.mode === 'community' ? 'No stickers in this rune yet.' : 'Stickers belong to runes. Open one to use its stickers.' }), canAdd ? btn('Add a sticker', () => { closeDlg(); $('#manage').click(); }) : null)); return null; };
  const gifsPane = () => { draw = () => {}; gifs = gifPane(); pane.replaceChildren(gifs.node); gifs.start(); return gifs.search; };
  const panes = { gifs: gifsPane, stickers: stickerPane, emoji: emojiPane }, tabs = el('div', { className: 'etabs', role: 'tablist' });
  const go = (id) => { gifs?.end(); gifs = null; for (const b of tabs.children) if (b.dataset.tab) b.setAttribute('aria-selected', String(b.dataset.tab === id)); const f = panes[id](); if (innerWidth > 700) f?.focus({ preventScroll: true }); return f; };
  if (stickers) tabs.append(...[['gifs', 'GIFs'], ['stickers', 'Stickers'], ['emoji', 'Emoji']].filter(([id]) => id !== 'gifs' || S.config.gifs).map(([id, name]) => el('button', { type: 'button', role: 'tab', 'data-tab': id, textContent: name, onclick: () => go(id) })));
  tabs.append(el('button', { type: 'button', className: 'exit', 'aria-label': 'Close', onclick: closeDlg }, icon('close')));
  const d = $('#dlg'), place = popFrom(anchor); d.classList.add('picker'); d.addEventListener('close', () => { d.classList.remove('picker'); gifs?.end(); }, { once: true });
  await ask(title, [], { content: el('div', { className: 'epick' }, tabs, pane), focus: pane, onOpen: () => { place(); go(tab); } });
}
// :name autocomplete in the composer
(() => {
  const box = el('div', { id: 'ac', role: 'listbox', hidden: true }), input = $('#text'); let items = [], sel = 0, range = null;
  $('#composer').append(box);
  const hide = () => { box.hidden = true; items = []; };
  const accept = (i) => { const it = items[i]; if (!it || !range) return; input.setRangeText(it.value + ' ', range[0], range[1], 'end'); hide(); input.focus(); };
  const draw = () => box.replaceChildren(...items.map((it, i) => el('button', { type: 'button', role: 'option', 'aria-selected': String(i === sel), className: i === sel ? 'sel' : '', onmousedown: (e) => e.preventDefault(), /* the box keeps the keyboard */ onclick: () => accept(i) }, it.node(), el('small', { textContent: it.label }))));
  input.addEventListener('input', () => {
    const before = input.value.slice(0, input.selectionStart);
    const tag = /(?:^|\s)([@#])([\w-]*)$/.exec(before);
    if (tag && S.cur && roster.id === S.cur.id) {
      const names = tag[1] === '#' ? S.cur.channels.filter(c => c.kind !== 'thread').map(c => c.name) : [...roster.list.map(u => u.username), 'everyone', 'here'];
      items = names.filter(n => n.toLowerCase().startsWith(tag[2].toLowerCase()) && n !== tag[2]).slice(0, 8)
        .map(n => ({ value: tag[1] + n, label: tag[1] + n, node: () => document.createTextNode(tag[1]) }));
      if (tag[1] === '@') items.push(...(S.cur.roles ?? []).filter((ro) => ro.name.toLowerCase().startsWith(tag[2].toLowerCase())).slice(0, 8 - items.length)
        .map((ro) => ({ value: `<@&${ro.id}>`, label: '@' + ro.name + ' (role)', node: () => document.createTextNode('@') })));
      if (!items.length) return hide();
      range = [before.length - tag[2].length - 1, before.length]; sel = 0; box.hidden = false; return draw();
    }
    const sl = /^\/([a-z0-9_-]*)$/.exec(input.value);
    if (sl && S.mode === 'community') {
      items = [{ name: 'poll', description: 'Question | A | B · open chats also support --multi --hours=24' }, { name: 'connect4', description: 'Play Connect Four here, or @somebody' }, ...S.commands.filter(c => !c.channelId || c.channelId === S.chan?.id)].filter((c) => c.name.startsWith(sl[1])).slice(0, 8).map((c) => ({ value: '/' + c.name + ' ', label: '/' + c.name + (c.bot ? ' · ' + c.bot : '') + (c.description ? ' · ' + c.description : ''), node: () => document.createTextNode('/') }));
      if (!items.length) return hide(); range = [0, input.value.length]; sel = 0; box.hidden = false; return draw();
    }
    const pos = input.selectionStart ?? input.value.length, m = /(?:^|\s):([A-Za-z0-9_]{2,})$/.exec(input.value.slice(0, pos));
    if (!m) return hide();
    items = emojiMatches(m[1]).slice(0, 8); if (!items.length) return hide();
    range = [pos - m[1].length - 1, pos]; sel = 0; box.hidden = false; draw();
  });
  input.addEventListener('keydown', (e) => {
    if (box.hidden || e.isComposing || e.shiftKey) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % items.length; draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + items.length - 1) % items.length; draw(); }
    else if (e.key === 'Enter' && items[sel]?.value.startsWith('/') && field.value.trim() === items[sel].value.trim()) { box.hidden = true; } // the command is already written out: send it
    else if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); accept(sel); }
    else if (e.key === 'Escape') { e.stopPropagation(); hide(); }
  }, true);
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) hide(); }, 100)); // not when somebody is already typing again
})();
/** The panel for the message box: emoji go in where the cursor is, a sticker is sent straight away. */
function composePick(tab = 'emoji') {
  const input = $('#text'); if (input.disabled) return;
  openEmojiPicker((v) => { if (S.stickerNames.has(emojiName(v) ?? '')) { const kept = input.value; input.value = v; $('#composer').requestSubmit(); if (kept) { input.value = kept; sizeField(); } return; } input.setRangeText(v + (emojiName(v) ? ' ' : ''), input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end'); input.dispatchEvent(new Event('input')); if (!$('#dlg').open) input.focus(); }, 'Emoji, stickers and GIFs', { stickers: true, anchor: $('#emobtn'), tab });
}
$('#emobtn').onclick = () => composePick();
// A press on @somebody opens their profile.
timeline.addEventListener('click', (e) => { const t = e.target.closest?.('.mention'), name = t && !t.classList.contains('role') && t.tagName === 'SPAN' ? /^@([A-Za-z0-9_]{3,32})$/.exec(t.textContent)?.[1] : null; if (name && !['everyone', 'here'].includes(name) && !getSelection().toString()) showProfile(name, t); });
$('#text').addEventListener('keydown', (e) => { // bold and italic, as everywhere else
  const mark = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey ? { b: '**', i: '*' }[e.key.toLowerCase()] : null; if (!mark) return; e.preventDefault();
  const f = e.target, [a, b] = [f.selectionStart, f.selectionEnd], inside = f.value.slice(a, b); f.setRangeText(mark + inside + mark, a, b, 'end'); if (!inside) f.selectionStart = f.selectionEnd = a + mark.length; f.dispatchEvent(new Event('input'));
});
$('#text').addEventListener('input', () => { const left = 4000 - $('#text').value.length, c = $('#count'); c.hidden = left > 300; c.textContent = left; c.classList.toggle('low', left < 50); });
/** Once somebody is really using this, offer to tell them about new messages. Asked quietly, and not again for a month after a no. */
async function offerPush() {
  const bar = $('#notifybar'); if (inApp || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'default' || Date.now() < Number(localStorage.getItem('cc_notify_later') || 0)) return void (bar.hidden = true);
  if (sentHere < 1 && !S.dms.length || !$('#keepbar').hidden || !$('#unlockbar').hidden) return; bar.hidden = false;
}
$('#notifynow').onclick = async () => { $('#notifybar').hidden = true; await pushEnable(); if (Notification.permission === 'default') localStorage.setItem('cc_notify_later', Date.now() + 7 * 86400_000); };
$('#notifylater').onclick = () => { localStorage.setItem('cc_notify_later', Date.now() + 30 * 86400_000); $('#notifybar').hidden = true; };

// ---------- slash commands, polls, stickers, link previews ----------
async function loadCommands() { S.commands = []; if (S.mode === 'community' && S.cur) { try { S.commands = (await api('GET', `/communities/${S.cur.id}/commands`)).commands; } catch { /* none */ } } }
const POLL_NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
function parsePoll(text) {
  const lines = String(text ?? '').split('\n'); if (!lines[0]?.startsWith('📊 ') || lines.length < 3) return null;
  const opts = lines.slice(1).map((l) => { const i = POLL_NUM.findIndex((n) => l.startsWith(n + ' ')); return i < 0 ? null : { emoji: POLL_NUM[i], label: l.slice(POLL_NUM[i].length + 1) }; });
  return opts.every(Boolean) ? { question: lines[0].slice(3), opts } : null;
}
/** "today at 18:00", "tomorrow at 18:00", or the day. */
function soonDay(t) {
  const day = (x) => new Date(x).toDateString(), at = fmtTime(t); return day(t) === day(Date.now()) ? 'today at ' + at : day(t) === day(Date.now() + 86400_000) ? 'tomorrow at ' + at : new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + ' at ' + at;
}
// ---------- Connect Four ----------
const laid = new Map(), gameSeen = new Map(); // my message -> what it says once the move being sent has arrived; game -> pieces already shown
const wordsOf = (m) => { const mine = laid.get(m.id); if (mine && mine.length <= m.content.length) laid.delete(m.id); return laid.get(m.id) ?? m.content; };
let gameLinks = { joins: new Map(), again: new Set() };
/** Who joined each game first, and which games already have a rematch. */
function linkGames(all) {
  gameLinks = { joins: new Map(), again: new Set() };
  for (const m of all) { if (m.deleted || !m.replyTo || m.via) continue;
    if (parseStart(m.content)) gameLinks.again.add(m.replyTo.id);
    else if (parseJoin(m.content)) { const g = S.msgs.get(m.replyTo.id), start = g && parseStart(g.content); if (start && !gameLinks.joins.has(g.id) && m.authorId !== g.authorId && (!start.versus || start.versus === m.author)) gameLinks.joins.set(g.id, m); }
  }
}
const gameKey = (m) => { if (!m.content?.startsWith('🔴 Connect Four')) return ''; const j = gameLinks.joins.get(m.id); return [wordsOf(m), j && j.id + wordsOf(j), gameLinks.again.has(m.id), gameWait.has(m.id)].join('|'); };
const gameWait = new Set(); // games being joined or started again from here
function postNow(content, reply) {
  const ch = S.chan, p = { nonce: crypto.randomUUID(), content, replyTo: reply.id, reply: { id: reply.id, author: reply.author, snippet: 'Connect Four' }, attachmentIds: [], files: [], status: 'pending', chan: ch.id, e2ee: ch.e2ee, dmId: ch.dmId, cid: ch.cid };
  if (gameWait.has(reply.id)) return; gameWait.add(reply.id); S.pending.set(p.nonce, p); timelineStart = null; render(); timeline.scrollTop = timeline.scrollHeight;
  return trySend(p).finally(() => { gameWait.delete(reply.id); render(); });
}
function joinedEl(m) {
  const first = gameLinks.joins.get(m.replyTo.id), g = S.msgs.get(m.replyTo.id), late = g && first?.id !== m.id, li = el('li', { 'data-id': m.id, className: 'gamenote' });
  li.append(el('span', { textContent: `${shownName(m.author)} ${late ? 'wanted to play too' : `joined ${shownName(m.replyTo.author)}'s game`}` })); return li;
}
function gameEl(m, start) {
  const join = gameLinks.joins.get(m.id), red = parseStart(wordsOf(m))?.moves ?? start.moves, yellow = join ? parseJoin(wordsOf(join))?.moves ?? [] : [], s = play(red, yellow);
  const me = m.authorId === S.me.id ? 'red' : join?.authorId === S.me.id ? 'yellow' : null, who = { red: m.author, yellow: join?.author ?? start.versus }, name = (c) => c === me ? 'You' : shownName(who[c]) ?? 'Somebody';
  const sending = laid.has(me === 'red' ? m.id : join?.id), canSend = !S.chan?.archived && S.chan?.canSend !== false, mine = !!join && s.turn === me && !!me && !sending && canSend;
  const before = gameSeen.get(m.id); if (s.count !== before?.count) { const next = !!before && s.count === before.count + 1; gameSeen.set(m.id, { count: s.count, at: next ? performance.now() : -1e9 }); if (next && s.winner) snow?.burst(); }
  const since = performance.now() - gameSeen.get(m.id).at, fresh = since < 380; // drawn again halfway, a falling piece carries on from where it was
  const drop = async (col) => {
    const own = me === 'red' ? m : join, text = me === 'red' ? startText(start.versus, start.score, [...red.slice(0, s.count >> 1), col]) : joinText([...yellow.slice(0, (s.count + 1) >> 1), col]);
    laid.set(own.id, text); render();
    try { if (S.chan?.e2ee) { await sendEvent({ t: 'edit', target: own.id, text }); await rebuild(); } else ingest(await api('PATCH', `/messages/${own.id}`, { content: text })); }
    catch (e) { toast(e.message); }
    laid.delete(own.id); render();
  };
  const cols = Array.from({ length: COLS }, (_, c) => {
    const full = s.board[c].length >= ROWS, b = el('button', { type: 'button', className: 'c4col', disabled: !mine || full, 'data-col': c, 'aria-label': `Column ${c + 1}: ${s.board[c].map((x) => x === me ? 'yours' : x).join(', ') || 'empty'}`, onclick: () => drop(c) });
    for (let r = ROWS - 1; r >= 0; r--) { const hole = el('i', { className: s.board[c][r] ?? '' }); if (s.line?.some(([x, y]) => x === c && y === r)) hole.classList.add('won'); if (s.last?.[0] === c && s.last[1] === r) { hole.classList.add('last'); if (fresh) { hole.classList.add('drop'); hole.style.setProperty('--from', ROWS - r); hole.style.animationDelay = `-${Math.round(since)}ms`; } } b.append(hole); }
    return b;
  });
  const waiting = gameWait.has(m.id), may = !me && (!start.versus || start.versus === S.me.username) && canSend;
  const says = !join ? (me ? (start.versus ? `Waiting for ${shownName(start.versus)}` : 'Waiting for somebody to join') : start.versus && !may ? `${shownName(m.author)} is waiting for ${shownName(start.versus)}` : `${shownName(m.author)} wants to play`)
    : s.winner ? `${name(s.winner)} won` : !s.turn ? "It's a draw" : s.turn === me ? 'Your turn' : `${name(s.turn)}${s.turn === me ? 'r' : "'s"} turn`;
  const score = [start.score[0] + (s.winner === 'red'), start.score[1] + (s.winner === 'yellow')], player = (c, n) => el('span', { className: 'c4who' + (s.turn === c && join ? ' on' : '') }, el('i', { className: c }), who[c] ? shownName(who[c]) : '…', score[0] || score[1] ? el('b', { textContent: n }) : null);
  const again = () => me === 'red' ? postNow(startText(join.author, score), m) : postNow(startText(m.author, [score[1], score[0]]), m);
  return el('div', { className: 'c4', role: 'group', 'aria-label': 'Connect Four' }, el('div', { className: 'c4top' }, player('red', score[0]), player('yellow', score[1])),
    el('div', { className: 'c4board' + (mine ? ' ' + me : '') + (s.winner ? ' over' : '') }, ...cols), el('div', { className: 'c4foot' }, el('b', { className: 'c4says' + (mine ? ' go' : ''), textContent: says }),
      !join && may ? el('button', { type: 'button', className: 'btn', textContent: waiting ? 'Joining…' : 'Join', disabled: waiting, onclick: () => postNow(joinText(), m) }) : null,
      join && !s.turn && me && !gameLinks.again.has(m.id) && canSend ? el('button', { type: 'button', className: 'btn', textContent: 'Rematch', disabled: waiting, onclick: again }) : null));
}
function pollEl(m, poll) {
  const ended = m.poll && m.poll.endsAt <= Date.now();
  const selected = o => !!m.reactions.find(r => r.emoji === o.emoji)?.users.includes(S.me.id);
  const total = poll.opts.reduce((n, o) => n + (m.reactions.find((r) => r.emoji === o.emoji)?.users.length ?? 0), 0);
  const mineNow = poll.opts.find((o) => m.reactions.find((r) => r.emoji === o.emoji)?.users.includes(S.me.id));
  return el('div', { className: 'poll', role: 'group', 'aria-label': 'Poll: ' + poll.question }, el('b', { textContent: poll.question }),
    ...poll.opts.map((o) => {
      const n = m.reactions.find((r) => r.emoji === o.emoji)?.users.length ?? 0, pct = total ? Math.round((n / total) * 100) : 0;
      const bar = el('i', { className: 'pbar' }); bar.style.setProperty('width', pct + '%');
      return el('button', { type: 'button', disabled:!!ended, className: 'popt' + (selected(o) ? ' mine' : ''), 'aria-pressed': String(selected(o)), onclick: async () => { if (!m.poll && mineNow && mineNow !== o) await react(m, mineNow.emoji, false); await react(m, o.emoji, !selected(o)); } }, bar, el('span', { className: 'ptxt', textContent: `${o.emoji} ${o.label}` }), el('span', { className: 'pn', textContent: `${n} · ${pct}%` }));
    }), el('small', { textContent: `${total} vote${total === 1 ? '' : 's'}. Votes are reactions, so everyone in the channel can see who voted.` }),
    m.poll && el('small',{textContent:(m.poll.multiple ? 'Multiple choices' : 'One choice')+' · '+(ended ? 'Final results' : 'Closes '+soonDay(m.poll.endsAt))}),
    m.poll && !ended && (m.authorId === S.me.id || hasPerm('delete_messages')) && btn('End poll', async () => {
      try { await api('POST',`/messages/${m.id}/close-poll`,{}); } catch(e) { toast(e.message); }
    }));
}
setInterval(() => {
  for (const row of timeline.children) {
    const m = row.message;
    if (m?.poll && m.poll.endsAt <= Date.now() && row.querySelector('.popt:enabled')) row.querySelector('.poll').replaceWith(pollEl(m,parsePoll(m.content)));
  }
},5000);
const stickerOf = (text) => { const t = String(text ?? '').trim(); if (/^<s:/.test(t) && FAR_ONE.test(t)) return t; const n = emojiName(t); return n && S.stickerNames.has(n) && !S.borrowed.has(n) ? n : null; };
function stickerEl(n) { const far = FAR_ONE.exec(n), i = far ? emojiImg(far[1], far[2]) : emojiImg(n, S.emoji.get(n)); i.className = 'sticker'; return i; }
const startedHere = new Set(); // interactions begun in this tab; forms for other devices are ignored here
const started = (r) => { if (r?.id) startedHere.add(r.id); return r; };
const answered = new Set(); // a quick bot answers before our own request has come back; then "Sent" must not cover its answer
const saySent = (r, text) => { if (!answered.delete(r?.id)) toast(text); };
async function botForm(e) {
  for (let i = 0; i < 20 && !startedHere.has(e.interactionId); i++) await sleep(100); // the form can overtake the reply to our own request
  if (!startedHere.delete(e.interactionId)) return;
  const v = await ask(e.title, [], { ok: 'Submit', needsOk: true, content: el('div', {}, el('p', { className: 'fine', textContent: `This form is from the bot ${e.bot}. Never enter a password.` }),
    ...e.fields.map((f) => el('label', {}, f.label + (f.required ? '' : ' (optional)'), el(f.long ? 'textarea' : 'input', { name: 'f_' + f.id, required: f.required, maxLength: f.max, value: f.value, autocomplete: 'off', ...(f.long ? { rows: 4 } : {}) })))) });
  if (!v) return;
  try { saySent(started(await api('POST', `/forms/${e.id}`, { values: Object.fromEntries(e.fields.map((f) => [f.id, v['f_' + f.id] ?? ''])) })), 'Sent to ' + e.bot); } catch (x) { toast(x.message); }
}
function suggestions(channel, cmd) { // live suggestions from the bot for options that ask for them
  cmd.options.filter((o) => o.autocomplete).forEach((o, n) => {
    const input = $('#dlgBody').querySelector(`[name="${CSS.escape(o.name)}"]`); if (!input) return;
    const list = el('datalist', { id: 'sug' + n }); input.after(list); input.setAttribute('list', list.id); let timer, turn = 0;
    const load = () => { clearTimeout(timer); timer = setTimeout(async () => { const mine = ++turn; try { const { choices } = await api('POST', `/channels/${channel.id}/autocomplete`, { name: cmd.name, bot: cmd.bot, option: o.name, value: input.value }); if (mine === turn) list.replaceChildren(...choices.map((c) => el('option', { value: c }))); } catch { /* suggestions are optional */ } }, 200); };
    input.addEventListener('input', load); load();
  });
}
function componentsEl(m) {
  return el('div',{className:'comps'},...m.components.map(c => {
    const invoke = async value => {
      try { started(await api('POST',`/messages/${m.id}/components/${encodeURIComponent(c.id)}`,{value})); }
      catch(e) { toast(e.message); }
    };
    if (c.choices) return el('select',{'aria-label':c.label,onchange:e => {invoke(e.target.value);e.target.selectedIndex=0;}},
      el('option',{textContent:c.label,disabled:true,selected:true}),...c.choices.map(x => el('option',{textContent:x,value:x})));
    return el('button',{type:'button',className:'comp '+c.style,textContent:c.label,onclick:()=>invoke()});
  }));
}
const previews = new Map();
const previewPics = new Map(); // fetched through our server, so the linked site never sees who is looking
function previewPicture(url) {
  if (!previewPics.has(url)) {
    if (previewPics.size >= 60) { const [k, v] = previewPics.entries().next().value; previewPics.delete(k); v.then((u) => setTimeout(() => URL.revokeObjectURL(u), 60_000), () => {}); }
    previewPics.set(url, api('GET', `/preview/image?url=${encodeURIComponent(url)}`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('none')))).then((b) => URL.createObjectURL(b)));
  }
  return previewPics.get(url);
}
function previewEl(m, col) {
  const url = /https?:\/\/[^\s<]+/.exec(m.content ?? '')?.[0]?.replace(/[.,!?);:]+$/, ''); if (!url) return;
  const card = el('a', { className: 'lpcard', href: url, target: '_blank', rel: 'noopener noreferrer nofollow', hidden: true });
  if (!previews.has(url)) previews.set(url, api('GET', `/preview?url=${encodeURIComponent(url)}`).catch(() => null));
  previews.get(url).then((p) => { if (!p || (!p.title && !p.description)) return; card.replaceChildren(el('b', { textContent: p.title ?? url }), ...(p.description ? [el('span', { textContent: p.description })] : []), el('small', { textContent: p.site ?? new URL(url).hostname }));
    if (p.image) previewPicture(url).then((src) => card.append(el('img', { src, alt: '', loading: 'lazy' })), () => {}); card.hidden = false; });
  col.append(card);
}
const threadBtn = (m) => el('button', { type: 'button', className: 'threadbtn', textContent: `💬 ${m.thread.count} ${m.thread.count === 1 ? 'reply' : 'replies'} in thread`, onclick: () => openThread(m.thread.id) });
function threadTools(ch) {
  const bar = $('#threadTools'); bar.replaceChildren(); bar.hidden = ch?.kind !== 'thread';
  if (bar.hidden) return;
  const parent = S.cur?.channels.find(c => c.id === ch.parentChannelId);
  if (parent) bar.append(btn('← '+parent.name, () => open(parent)));
  if (ch.archived) bar.append(el('strong',{textContent:'Archived'}));
  for (const tag of ch.tags ?? []) bar.append(el('span',{className:'tagchip',textContent:tag}));
  if (ch.answerId) bar.append(btn('✓ See the answer', () => jumpTo(ch.answerId)));
  bar.append(btn(ch.following ? 'Following ✓' : 'Follow', async () => { try { await api(ch.following ? 'DELETE' : 'PUT', `/threads/${ch.id}/follow`); toast(ch.following ? 'You will not hear about new replies' : 'New replies show up in Home'); await refresh(); threadTools(live() ?? ch); } catch (e) { toast(e.message); } }));
  if (hasPerm('manage_channels') || hasPerm('manage_threads')) bar.append(btn(ch.archived ? 'Reopen' : 'Archive',async () => {
    try { await api('PATCH',`/threads/${ch.id}`,{archived:!ch.archived}); await refresh(); }
    catch(e) { toast(e.message); }
  }));
  if (parent?.kind === 'forum' && (hasPerm('manage_channels') || hasPerm('manage_threads'))) bar.append(btn(ch.pinned ? 'Remove from the top' : 'Keep at the top', async () => { try { await api(ch.pinned ? 'DELETE' : 'PUT', `/threads/${ch.id}/pin`); await refresh(); threadTools(live() ?? ch); toast(ch.pinned ? 'No longer kept at the top' : 'Stays at the top of the forum'); } catch (e) { toast(e.message); } }));
  if (!ch.archived && (hasPerm('manage_channels') || hasPerm('manage_threads'))) {
    const auto = el('select', { 'aria-label': 'Archive automatically', onchange: async () => { try { await api('PATCH', `/threads/${ch.id}`, { autoArchiveDays: Number(auto.value) }); toast('Saved'); await refresh(); } catch (e) { toast(e.message); } } },
      ...[[0, 'Never auto-archive'], [1, 'Archive after 1 quiet day'], [3, 'After 3 quiet days'], [7, 'After 7 quiet days']].map(([v, t]) => el('option', { value: String(v), textContent: t })));
    auto.value = String(ch.autoArchiveDays ?? 0); bar.append(auto);
  }
}
async function openThread(id) {
  const ch = S.cur?.channels.find((c) => c.id === id) ?? await fetchThread(id); if (!ch || !S.cur?.channels.includes(ch)) return toast('That thread is not available');
  const parent = S.cur.channels.find((c) => c.id === ch.parentChannelId);
  return open(ch, `↳ ${ch.name}` + (parent ? ` · #${parent.name}` : ''));
}
async function newThread() { // a thread hangs on a message, so its first words are posted in the channel
  const channel = S.chan, v = await ask('Start a thread', [{ name: 'body', label: 'What is it about?', max: 2000 }], { ok: 'Start' }); if (!v?.body.trim()) return;
  try { await startThread(await api('POST', `/channels/${channel.id}/messages`, { content: v.body.trim(), nonce: crypto.randomUUID() })); } catch (e) { toast(e.message); }
}
async function startThread(m) {
  try {
    const t = await api('POST', `/messages/${m.id}/thread`, { name: (m.content || 'Thread').replace(/\s+/g, ' ').slice(0, 60) });
    await refresh(); openThread(t.id);
  } catch (e) { toast(e.message); }
}
function showForum(ch) {
  S.chan = { ...ch }; S.msgs.clear(); S.raw.clear(); refreshMembersSoon();
  $('#chtitle').textContent = '# ' + ch.name; $('#chtopic').textContent = ch.topic ?? '';
  $('#composer').hidden = true; $('#msgs').hidden = true; $('#forum').hidden = false; $('#older').hidden = true; $('#pinsbtn').hidden = true;
  $('#chanset').hidden = !hasPerm('manage_channels'); drawSidebar(); drawForum(); closeDrawer();
}
const drawForum = () => part('forum').then((f) => f.draw()).catch((e) => toast(e.message));
async function checkOnboarding(id) {
  if (location.hash.startsWith('#/invite/')) return; // on their way to a friend's rune: this one's rules can wait until they open it
  try {
    const o = await api('GET', `/communities/${id}/onboarding`); if (!o.mustAccept || S.cur?.id !== id) return;
    const v = await ask('Welcome to ' + S.cur.name, [], { ok: 'I agree', needsOk: true, cancel: 'Read only for now', content: el('div', {}, o.welcome ? el('p', { textContent: o.welcome }) : null, el('h3', { textContent: 'Rune rules' }), el('p', { className: 'rules', textContent: o.rules }), el('p', { className: 'fine', textContent: 'You need to agree before you can post.' })) });
    if (v) { await api('POST', `/communities/${id}/accept-rules`); toast('Thanks. You can post now.'); } else toast('You can read, but you cannot post until you agree to the rules.');
  } catch { /* not a member yet or no rules */ }
}
async function checkRolePicks(id) {
  if (recalled('rolesAsked', id)) return;
  try {
    const o = await api('GET', `/communities/${id}/onboarding`);
    if (S.cur?.id !== id || o.mustAccept || !o.newMember || (!o.pickRoles?.length && !o.front)) return;
    remember('rolesAsked', id, '1'); if (o.front) await (await part('front')).show(id, true); if (!o.pickRoles?.length || S.cur?.id !== id) return;
    if (o.questions?.length) return await askQuestions(id, o);
    if (!o.pickRoles.some((r) => r.mine)) await pickRoles(id, o.pickRoles, true);
  } catch { /* not a member */ }
}
async function askQuestions(id, o) {
  const mine = new Set(o.pickRoles.filter((r) => r.mine).map((r) => r.id));
  const v = await ask('A few questions', [], { ok: 'Done', needsOk: true, cancel: 'Skip', content: el('div', {}, el('p', { className: 'fine', textContent: 'Your answers give you matching roles, which other members can see. Pick as many as you like.' }),
    ...o.questions.map((q, i) => el('fieldset', { className: 'pickroles' }, el('legend', { textContent: q.title }), ...q.options.map((a, k) => el('label', { className: 'pickrole' }, el('input', { type: 'checkbox', name: `q_${i}_${k}`, checked: mine.has(a.roleId) }), el('span', { textContent: a.label })))))) });
  if (!v) return;
  const asked = new Set(o.questions.flatMap((q) => q.options.map((a) => a.roleId))), picked = o.questions.flatMap((q, i) => q.options.filter((_, k) => v[`q_${i}_${k}`] === 'on').map((a) => a.roleId));
  try { await api('PUT', `/communities/${id}/my-roles`, { roles: [...new Set([...[...mine].filter((x) => !asked.has(x)), ...picked])] }); toast('Welcome aboard'); await refresh(); } catch (e) { toast(e.message); }
}
async function pickRoles(id, list, first = false) {
  if (!list) { try { list = (await api('GET', `/communities/${id}/onboarding`)).pickRoles ?? []; } catch (e) { toast(e.message); return; } }
  if (!list.length) { toast('This rune has no roles to pick'); return; }
  const chips = list.map((r) => { const i = el('input', { type: 'checkbox', name: 'pick_' + r.id, checked: r.mine }); const l = el('label', { className: 'pickrole' }, i, el('span', { textContent: (r.icon ? r.icon + ' ' : '') + r.name })); if (r.color) l.style.setProperty('--role', r.color); return l; });
  const v = await ask(first ? 'Pick your roles' : 'Your roles', [], { ok: 'Save', needsOk: true, cancel: first ? 'Skip' : 'Cancel', content: el('div', {}, el('p', { className: 'fine', textContent: 'Roles show next to your name and can open channels made for them. Change them any time from the rune menu.' }), el('div', { className: 'pickroles' }, ...chips)) });
  if (!v) return;
  try { await api('PUT', `/communities/${id}/my-roles`, { roles: list.filter((r) => v['pick_' + r.id] === 'on').map((r) => r.id) }); toast('Roles saved'); await refresh(); } catch (e) { toast(e.message); }
}
// events
const reminded = new Set();
async function checkEvents() {
  if (!S.me || !S.token || S.me.presence === 'dnd' || prefs.notify === 'none' || inQuietHours() || !navigator.onLine) return;
  try {
    const {events} = await api('GET','/me/reminders');
    for (const event of events) {
      if (reminded.has(event.id)) continue;
      reminded.add(event.id);
      const text = event.title+' starts at '+fmtTime(event.startsAt);
      if (document.hidden && window.Notification?.permission === 'granted') new Notification('Converune',{body:'An event you joined starts soon.',tag:event.id});
      else toast(text);
    }
  } catch { /* retry on the next interval */ }
}
setInterval(checkEvents,60000);
// soundboard
const screenBits = () => ({ 720: 3e6, 1080: 6e6, 1440: 10e6 }[prefs.resolution ?? '1080'] ?? 6e6) * (prefs.fps === '60' ? 1.5 : 1);
const soundUrls = new Map();
async function playSound(id) {
  if (S.mic.deaf) return;
  if (!soundUrls.has(id)) soundUrls.set(id, api('GET', `/sounds/${id}`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b)));
  try { const a = new Audio(await soundUrls.get(id)); a.volume = 0.8; await a.play(); } catch { /* autoplay or decode failure */ }
}
$('#vsounds').onclick = async () => {
  if (!S.voice || !S.cur) return toast('Join a voice channel in a rune first');
  let sounds, me; try { ({ sounds } = await api('GET', '/me/sounds')); me = (await api('GET', '/me')).user; } catch (e) { return toast(e.message); }
  const play = (x) => el('button', { type: 'button', className: 'ghost', textContent: x.name, title: x.rune, onclick: () => wsSend({ type: 'voice.sound', soundId: x.id }) });
  const hello = el('select', { 'aria-label': 'Play this when I join voice', onchange: async () => { try { await api('PUT', '/me/join-sound', { soundId: hello.value || null }); toast('Saved'); } catch (e) { toast(e.message); } } }, el('option', { value: '', textContent: 'Nothing' }), ...sounds.map((x) => el('option', { value: x.id, textContent: `${x.name} (${x.rune})`, selected: me.joinSound === x.id })));
  await ask('Soundboard', [], { content: el('div', {}, el('div', { className: 'sbgrid' }, ...(sounds.length ? sounds.map(play) : [el('p', { textContent: 'No sounds yet. Admins can add them in Manage rune.' })])), sounds.length ? el('label', {}, 'When I join voice, play', hello) : null) });
};
// stage
function drawStageBar() {
  const v = S.voice, bar = $('#stagebar'); if (!v?.stage) { bar.hidden = true; $('#vhand').hidden = true; return; }
  const mod = hasPerm('manage_channels'), mine = v.speakers.has(S.me.id), name = (id) => S.names.get(id) ?? 'someone';
  bar.hidden = false; $('#vhand').hidden = mine; $('#vhand').textContent = v.hand ? 'Lower hand' : 'Raise hand'; $('#vhand').setAttribute('aria-pressed', String(!!v.hand));
  bar.replaceChildren(el('b', { textContent: 'On stage: ' + ([...v.speakers].map(name).join(', ') || 'nobody yet') }), el('small', { textContent: mine ? 'You can speak.' : 'You are in the audience. Raise your hand to ask to speak.' }),
    ...(mod ? [...v.hands].map((id) => el('div', { className: 'row' }, el('span', { textContent: name(id) + ' raised a hand' }), btn('Invite to speak', () => wsSend({ type: 'stage.speaker', userId: id, on: true })))) : []),
    ...(mod ? [...v.speakers].filter((id) => id !== S.me.id).map((id) => el('div', { className: 'row' }, el('span', { textContent: name(id) + ' is speaking' }), btn('Move to audience', () => wsSend({ type: 'stage.speaker', userId: id, on: false })))) : []));
}
$('#vhand').onclick = () => { if (!S.voice?.stage) return; S.voice.hand = !S.voice.hand; wsSend({ type: 'stage.hand', up: S.voice.hand }); drawStageBar(); };
// calls in DMs
$('#callbtn').onclick = async () => {
  const d = S.dms.find((x) => x.channelId === S.chan?.id); if (!d) return;
  try { const r = await api('POST', `/dms/${d.id}/call`); await joinVoice({ id: r.channelId, name: 'Call · ' + dmName(d) }); } catch (e) { toast(e.message); }
};
function b64uToBytes(b) { const p = '='.repeat((4 - (b.length % 4)) % 4), r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); }
/** What this person muted on this device. The server needs it to stay quiet when the app is closed. */
function wants() {
  const at = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  return { level: prefs.notify, channels: prefs.chanNotify ?? {}, muted: [...prefs.muted, ...(S.communities ?? []).filter((c) => recalled('muted', c.id)).map((c) => c.id)], snoozed: prefs.snoozed ?? {}, quiet: prefs.quietFrom && prefs.quietTo ? [at(prefs.quietFrom), at(prefs.quietTo), -new Date().getTimezoneOffset()] : null };
}
let wantsTimer = 0, wantsSaid = '';
function tellWants(wait = 1500) {
  clearTimeout(wantsTimer); wantsTimer = setTimeout(async () => {
    if (!S.me || !S.token || !('serviceWorker' in navigator) || window.Notification?.permission !== 'granted') return;
    try { const sub = await (await navigator.serviceWorker.getRegistration(BASE + '/'))?.pushManager?.getSubscription(); if (!sub) return; const w = wants(), said = S.me.id + sub.endpoint + JSON.stringify(w); if (said === wantsSaid) return; await api('POST', '/push/subscribe', { endpoint: sub.endpoint, wants: w }); wantsSaid = said; } catch { /* next time */ }
  }, wait);
}
async function pushEnable() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast(APPLE_TOUCH && !navigator.standalone ? 'On iPhone, first tap Share, then Add to Home Screen, and open Converune from there' : 'This browser does not support push notifications');
  try {
    if ((await Notification.requestPermission()) !== 'granted') return toast('Notifications were not allowed');
    const reg = await navigator.serviceWorker.register(BASE + '/sw.js'); await navigator.serviceWorker.ready;
    const { publicKey } = await api('GET', '/push/key');
    const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(publicKey) });
    await api('POST', '/push/subscribe', { endpoint: sub.endpoint, wants: wants() }); toast('Push notifications are on for this device');
  } catch (e) { toast('Could not turn on push: ' + (e.message || e.name)); }
}
async function pushDisable() {
  try { const reg = await navigator.serviceWorker?.getRegistration(BASE + '/'); const sub = await reg?.pushManager.getSubscription(); if (sub) { await api('DELETE', `/push/subscribe?endpoint=${encodeURIComponent(sub.endpoint)}`); await sub.unsubscribe(); } toast('Push is off for this device'); } catch (e) { toast(e.message); }
}
async function navigate(channelId, messageId) {
  if (!S.communities.some((c) => c.channels.some((ch) => ch.id === channelId)) && !S.dms.some((d) => d.channelId === channelId)) await fetchThread(channelId);
  const community = S.communities.find(c => c.channels.some(ch => ch.id === channelId));
  const dm = S.dms.find(d => d.channelId === channelId);
  if (S.chan?.id !== channelId) {
    if (community) await pick(community.id, channelId);
    else if (dm) await openDm(dm);
    else return toast('Conversation unavailable');
  }
  if (messageId && S.chan?.id === channelId) await jumpTo(messageId);
}
async function followLink() {
  const [, ,channel, message] = location.hash.split('/');
  if (location.hash.startsWith('#/chat/')) return navigate(channel,message);
  if (location.hash.startsWith('#/guide/') && S.me) { history.replaceState(null, '', location.pathname); return guides('view', channel); }
  if (location.hash.startsWith('#/device/')) { await takeDevice(); return; }
  if (await takeArrival()) return;
  if (location.hash === '#/discord' && S.me) { history.replaceState(null, '', location.pathname); await copyDiscord(); return; }
  if (location.hash.startsWith('#/template/') && S.me) {
    const code = decodeURIComponent(channel ?? ''); history.replaceState(null, '', location.pathname);
    let t; try { t = await api('GET', `/templates/${encodeURIComponent(code)}`); } catch { toast('That template link does not work any more'); return; }
    await createCommunity({ ...t, code });
    return;
  }
  if (location.hash.startsWith('#/invite/') && S.me) {
    const code = decodeURIComponent(channel ?? ''); history.replaceState(null, '', location.pathname);
    if (S.joining === code) { S.joining = null; await joinByCode(code); return; } // already chosen on the join screen
    const card = await api('GET', '/invites/' + encodeURIComponent(code)).catch(() => null);
    if (!card) return toast('This invite has expired or does not exist');
    const more = card.intro || card.topics?.length ? await part('front').then((x) => x.about(card), () => null) : null;
    if (await ask(`Join ${card.name}?`, [], { needsOk: true, ok: 'Join', content: el('div', {}, more, el('p', { textContent: `${card.members} ${card.members === 1 ? 'member' : 'members'}. You opened an invite link. Joining shows you its channels and lets its members see you in the member list.` })) })) await joinByCode(code);
  }
}
window.addEventListener('hashchange',() => S.token ? followLink() : takeArrival().then((took) => { if (!took) { showInvite(); takeDevice(); } }));
async function copyLink(channel,message='') {
  try { await navigator.clipboard.writeText(location.origin + location.pathname + '#/chat/' + channel + '/' + message); toast('Link copied'); }
  catch { toast('Clipboard unavailable'); }
}
function channelMenu(ch) {
  const toggle = () => {
    prefs.muted = prefs.muted.includes(ch.id) ? prefs.muted.filter(x => x !== ch.id) : [...prefs.muted,ch.id];
    savePrefs(); drawSidebar(); drawNav(); updateTitle(); closeDlg();
  };
  const level = el('select', { 'aria-label': 'Notifications for this channel', onchange: (e) => { prefs.chanNotify = { ...prefs.chanNotify }; if (e.target.value) prefs.chanNotify[ch.id] = e.target.value; else delete prefs.chanNotify[ch.id]; savePrefs(); toast('Saved on this device'); } },
    ...[['', 'Use my default'], ['all', 'Every message'], ['mentions', 'Mentions only']].map(([v, t]) => el('option', { value: v, textContent: t })));
  level.value = prefs.chanNotify?.[ch.id] ?? '';
  menu('# '+ch.name, el('div', {}, el('label', {}, 'Alert me for', level), el('div',{className:'row'},
    btn('Open chat', () => { closeDlg(); open(ch); }),
    btn('Copy channel link', () => { closeDlg(); copyLink(ch.id); }),
    S.shelf ? btn(S.shelf.get('pin:' + ch.id) ? 'Remove from Home' : 'Keep on Home', async () => { closeDlg(); (await part('shelf')).pin(ch.id); }) : null,
    btn(prefs.muted.includes(ch.id) ? 'Unmute' : 'Mute', toggle),
    isSnoozed(ch.id) ? btn('End snooze', () => { closeDlg(); delete prefs.snoozed[ch.id]; savePrefs(); drawSidebar(); drawNav(); updateTitle(); }) : btn('Snooze…', () => { closeDlg(); snooze(ch); }),
    btn('Mark as read', async () => { closeDlg(); try { await api('POST',`/channels/${ch.id}/read`,{}); await refresh(); } catch(e) { toast(e.message); } })),
    el('div', { className: 'row' },
      ch.kind === 'announce' && !S.cur?.e2ee ? btn('Follow in another rune', () => { closeDlg(); followAnnouncements(ch); }) : null,
      ch.kind === 'text' && hasPerm('manage_channels') && !S.cur?.e2ee ? btn('Followed announcements', () => { closeDlg(); followedList(ch); }) : null),
    hasPerm('manage_channels') && ch.kind !== 'thread' ? el('div', { className: 'row' }, btn('Channel settings', () => { closeDlg(); channelSettings(ch); }), btn('Delete channel', () => { closeDlg(); deleteChannel(ch); }, 'danger')) : null));
}
async function followAnnouncements(src) {
  // Targets: text channels in unencrypted communities where you can manage channels.
  const canManage = (c) => c.role === 'owner' || c.role === 'admin' || c.myPerms?.includes('manage_channels');
  const opts = S.communities.filter((c) => !c.e2ee && canManage(c)).flatMap((c) => c.channels.filter((x) => x.kind === 'text' && x.id !== src.id && !x.parentChannelId).map((x) => [x.id, `${c.name} #${x.name}`]));
  if (!opts.length) { toast('You need a text channel in an unencrypted rune you manage'); return; }
  const v = await ask('Follow #' + src.name, [{ name: 'target', label: 'Copy new posts into', type: 'select', options: opts }], { ok: 'Follow', content: el('p', { className: 'fine', textContent: 'New posts here are copied as text into the channel you pick. Edits, deletions and attachments are not copied. Encrypted runes cannot follow or be followed.' }) });
  if (!v) return;
  try { await api('POST', `/channels/${src.id}/follow`, { targetChannelId: v.target }); toast('Following: new posts will appear in ' + opts.find(([id]) => id === v.target)[1]); } catch (e) { toast(e.message); }
}
async function followedList(ch) {
  const box = el('div');
  const fill = async () => { const { following } = await api('GET', `/channels/${ch.id}/following`); box.replaceChildren(...(following.length ? following.map((f) => item(el('span', { textContent: `${f.community} #${f.channel}` }), btn('Unfollow', async () => { try { await api('DELETE', `/channels/${f.id}/follow/${ch.id}`); toast('Unfollowed'); fill(); } catch (e) { toast(e.message); } }))) : [el('p', { className: 'fine', textContent: 'This channel follows no announcement channels. Open an announcement channel\'s menu and choose Follow in another rune.' })])); };
  await ask('Followed in #' + ch.name, [], { content: box, onOpen: () => fill().catch((e) => toast(e.message)) });
}
setIcon($('#inbox'),'home','Home'); setIcon($('#guidesbtn'),'book','Guides');
async function importTranscript() {
  closeDlg();
  const file = el('input',{type:'file',multiple:true,accept:'.json,application/json','aria-label':'Discord or Slack message transcripts'});
  const query = el('input',{type:'search',placeholder:'Filter imported text',maxLength:100,disabled:true,'aria-label':'Filter imported text'});
  const status = el('p',{role:'status'}), results = el('div',{}), more = btn('Show more',() => draw(limit+25));
  let rows = [], limit = 25;
  more.hidden = true;
  function draw(n=25) {
    limit = n;
    const matches = rows.filter(row => row.text.toLowerCase().includes(query.value.trim().toLowerCase()));
    status.textContent = `${matches.length} matching messages of ${rows.length}.`;
    results.replaceChildren(...matches.slice(0,n).map(row => el('article',{},
      el('small',{textContent:row.date}),el('p',{textContent:row.text,dir:'auto',className:'transcriptText'}),
      btn('Copy text', async () => {
        try { await navigator.clipboard.writeText(row.text); toast('Copied'); }
        catch { toast('Clipboard unavailable'); }
      }))));
    more.hidden = matches.length <= n;
  }
  query.oninput = () => draw();
  file.onchange = async () => {
    const selected = [...file.files];
    rows = []; query.value = ''; query.disabled = true; results.replaceChildren(); more.hidden = true;
    if (!selected.length || selected.length > 100 || selected.reduce((n,f) => n+f.size,0) > 8*1024*1024) {
      status.textContent = 'Choose up to 100 JSON transcripts totaling 8 MB.'; return;
    }
    try {
      const incoming = [];
      for (const [i,f] of selected.entries()) {
        const data = JSON.parse(await f.text());
        if (!file.isConnected || selected[0] !== file.files[0]) return;
        if (!Array.isArray(data) || data.length+incoming.length > 50000) throw Error();
        for (const entry of data) {
          const slack = entry.type === 'message' && typeof entry.ts === 'string';
          const text = slack ? entry.text : entry.Contents ?? entry.contents;
          const date = slack ? new Date(Number(entry.ts)*1000).toISOString() : entry.Timestamp ?? entry.timestamp;
          if (typeof text !== 'string' || typeof date !== 'string' || date.length > 100) throw Error();
          if (text.trim()) incoming.push({text,date:(selected.length>1?'File '+(i+1)+' · ':'')+date});
        }
      }
      rows = incoming; query.disabled = false; draw();
    } catch { if (selected[0] === file.files[0]) status.textContent = 'Choose a messages.json or Slack daily JSON transcript with up to 50,000 entries total.'; }
  };
  const box = el('div',{},
    el('p',{textContent:'Choose messages.json files from your own Discord package or daily JSON files from an authorized Slack export. Text stays in this dialog until you close it. Attachments are skipped. Nothing is posted.'}),
    file,query,status,results,more);
  await ask('Import a transcript',[],{content:box});
  rows = []; file.value = ''; box.replaceChildren();
}
// ---------- parts that load when they are first opened ----------
const savedIds = new Set(), savedKey = () => `cv:${S.me.id}:saved:`;
/** Messages saved before this moved to the account. They stay on this device until somebody asks for more. */
const localSaved = () => Object.keys(localStorage).filter((x) => x.startsWith(savedKey())).map((x) => { const channelId = localStorage.getItem(x); return { id: x.slice(savedKey().length), channelId: [...S.communities.flatMap((c) => c.channels.map((ch) => ch.id)), ...S.dms.map((d) => d.channelId)].includes(channelId) ? channelId : null }; });
async function loadSaved() { try { const { ids } = await api('GET', '/me/saved'); savedIds.clear(); for (const id of ids) savedIds.add(id); } catch { /* the menu then says Save, and saving twice does no harm */ } }
async function toggleSaved(m) {
  try {
    if (recalled('saved', m.id)) remember('saved', m.id, null); else if (!savedIds.has(m.id)) { await api('POST', '/me/saved', { messageIds: [m.id] }); savedIds.add(m.id); return toast('Saved. Find it again in Home'); }
    if (savedIds.has(m.id)) { await api('DELETE', '/me/saved/' + m.id); savedIds.delete(m.id); if (S.shelf) (await part('shelf')).forget(m.id); } toast('Removed');
  } catch (e) { toast(e.message); }
}
const sure = (title, text, ok) => ask(title, [], { needsOk: true, ok, cancel: 'Keep it', content: el('p', { textContent: text }) });
/** Markdown with headings that a contents list can jump to. */
function sections(text) {
  const body = el('div', {}, md(text)), heads = [...body.querySelectorAll('.mdh')]; if (heads.length < 3) return [body];
  return [el('nav', { className: 'gtoc', 'aria-label': 'Contents' }, ...heads.map((h) => btn(h.textContent, () => { h.tabIndex = -1; h.scrollIntoView({ block: 'start' }); h.focus({ preventScroll: true }); }, 'link'))), body];
}
let libraryStamp = 0; // goes up when what may be opened, or what is still there, can have changed for a whole channel
const library = async () => { const d = S.dms.find((x) => x.id === S.chan?.dmId); if (d) return (await part('library')).show({ id: d.id, name: dmName(d), locked: true }); if (S.cur) return (await part('library')).show({ id: S.cur.id, name: S.cur.name, locked: !!S.cur.e2ee }); };
const kit = { library: () => library(), stamp: () => libraryStamp, recall: (rows) => recall(rows), sync: (id) => S.e2ee.syncCommunity(id), channelName: (id) => { for (const c of S.communities) { const ch = c.channels.find((x) => x.id === id); if (ch) return ch.name; } return null; }, item, imageUrl, fileCard,  S, api, el, btn, section, ask, menu, toast, closeDlg, navigate, isMuted: (id) => isMuted(id), recall, remember, savedIds, loadSaved, localSaved, placeName: (id) => placeName(id), get outbox() { return outbox; }, requests: () => messageRequests(), friends: () => openFriends(), pick, events: () => events(), copyText: (...a) => copyText(...a), refresh: () => refresh(), importTranscript, saveFile, hasPerm, enter: (ch) => (isVoice(ch.kind) ? joinVoice(ch) : open(ch)), sure, members: (id) => fetchMembers(id), md, sections,
  prefs, savePrefs, themes: THEMES, keys: keysNow, comboOf, visited: () => visited ?? [], openDm: (d) => openDm(d), dmName: (d) => dmName(d), newRune: () => createCommunity(), invite: () => invitePeople(), drawMembers: () => drawMembers(),
  openThread: (id) => openThread(id), say: (text) => { $('#text').value = text; $('#composer').requestSubmit(); }, known: (id) => placeName(id) !== 'a chat', keepDrafts: () => keepDrafts(), shelf: () => part('shelf'), pickRoles: (id) => pickRoles(id), guide: (id) => guides('view', id), nameOf: (id) => shownName(S.names.get(id) ?? 'someone'), drawPeople: () => drawPeople(), switchMic: () => switchMic(), applySpeaker: (lost) => applySpeaker(lost), pingTime: () => pingTime(), reconnectCall: () => reconnectCall(), deviceFields: () => deviceFields() };
const parts = new Map();
async function part(name) {
  if (!parts.has(name)) parts.set(name, { home: () => import('./catchup.js').then((x) => x.createHome(kit)), events: () => import('./events.js').then((x) => x.createEventsView(kit)), access: () => import('./access.js').then((x) => x.createAccess(kit)), guides: () => import('./guides.js').then((x) => x.createGuides(kit)), shelf: () => import('./shelf.js').then((x) => x.createShelfView(kit)), library: () => import('./library.js').then((x) => x.createLibrary(kit)), forum: () => import('./forum.js').then((x) => x.createForum(kit)), front: () => import('./front.js').then((x) => x.createFront(kit)), bulk: () => import('./bulk.js').then((x) => x.createBulk(kit)), calls: () => import('./calls.js').then((x) => x.createCalls(kit)), palette: () => import('./palette.js').then((x) => x.createPalette(kit)) }[name]());
  try { return await parts.get(name); } catch (e) { parts.delete(name); toast('Could not open that. Check your connection and try again'); throw e; }
}
const events = async (again) => { if (again && !$('#eventsbox')) return; (await part('events')).show(again); };
const guides = async (what = 'list', ...a) => (await part('guides'))[what](...a), access = async (what, ...a) => (await part('access'))[what](...a);
$('#inbox').onclick = async () => (await part('home')).show(); $('#guidesbtn').onclick = () => guides(); $('#eventsbtn').onclick = () => events();
async function editMessage(m) { closeDlg(); const v = await ask('Edit message', [{ name: 'content', label: 'Message', value: unborrow(m.content), max: 4000 }], { ok: 'Save' }); if (v) try { const text = await borrow(v.content, m.channelId); await (S.chan?.e2ee ? sendEvent({ t: 'edit', target: m.id, text }) : api('PATCH', `/messages/${m.id}`, { content: text })); } catch (e) { toast(e.message); } }
const live = () => S.cur?.channels.find((c) => c.id === S.chan?.id);
/** The person who asked, and whoever looks after threads, say which reply settled it. */
const answerable = () => { const t = live(); return t?.kind === 'thread' && S.cur.channels.find((c) => c.id === t.parentChannelId)?.kind === 'forum' && (t.startedBy === S.me.id || hasPerm('manage_threads') || hasPerm('manage_channels')); };
async function setAnswer(messageId) { try { await api('PUT', `/threads/${S.chan.id}/answer`, { messageId }); toast(messageId ? 'Marked as the answer' : 'Open again'); await refresh(); threadTools(live()); } catch (e) { toast(e.message); } }
const burst = new Set(); const burstOnce = (key) => !burst.has(key) && !!burst.add(key); // a super reaction bursts once on each screen
async function messageActions(m) {
  const big = el('button', { type: 'button', className: 'ghost superpick', textContent: '✨ Super', 'aria-pressed': 'false', onclick: () => big.setAttribute('aria-pressed', String(big.getAttribute('aria-pressed') !== 'true')) }), isBig = () => big.getAttribute('aria-pressed') === 'true';
  const mine = m.authorId === S.me.id, canMod = hasPerm('delete_messages'), canPin = S.mode === 'dm' || hasPerm('pin');
  const box = el('div', {},
    el('div', { className: 'emojis' }, ...EMOJI.map((e) => el('button', { type: 'button', 'aria-label': 'React ' + e, textContent: e, onclick: () => { const on = isBig() || !m.reactions.find((r) => r.emoji === e)?.users.includes(S.me.id); closeDlg(); react(m, e, on, isBig()); } }))),
    el('div', { className: 'row' }, big, btn('More emoji…', () => { closeDlg(); openEmojiPicker((e) => react(m, e, true, isBig()), 'React with…', { anchor: [...timeline.children].find((n) => n.dataset.id === m.id)?.querySelector('.more') }); })),
    el('div', { className: 'row' },
      btn('Reply', () => { closeDlg(); setReply(m); }),
      !m.deleted && S.mode === 'community' && S.chan?.kind !== 'thread' ? btn(m.thread ? 'Open thread' : 'Start thread', () => { closeDlg(); m.thread ? openThread(m.thread.id) : startThread(m); }) : null,
      !m.deleted ? btn('Forward', () => { closeDlg(); quickSwitch({ title: 'Forward to…', onPick: (t) => forwardTo(t, m) }); }) : null,
      navigator.share ? btn('Share link', async () => {
        closeDlg();
        try { await navigator.share({url:location.origin + location.pathname + '#/chat/' + S.chan.id + '/' + m.id}); }
        catch (e) { if (e.name !== 'AbortError') toast('Sharing unavailable'); }
      }) : null,
      !m.deleted ? btn('Remind me…', () => { closeDlg(); remindMe(m); }) : null,
      btn('Copy message link', () => { closeDlg(); copyLink(S.chan.id, m.id); }),
!m.deleted && !m.poll && S.mode === 'community' && !S.cur?.e2ee ? btn('Add to a guide', () => { closeDlg(); guides('promote', m); }) : null,
      !m.deleted && answerable() ? btn(live()?.answerId === m.id ? 'Not the answer' : 'Mark as the answer', () => { closeDlg(); setAnswer(live().answerId === m.id ? null : m.id); }) : null,
      btn(recalled('saved', m.id) || savedIds.has(m.id) ? 'Unsave' : 'Save message', () => { closeDlg(); toggleSaved(m); }),
      S.shelf && !recalled('saved', m.id) ? btn('Collection and note…', async () => { closeDlg(); (await part('shelf')).collect(m); }) : null,
      btn('Copy text', () => { navigator.clipboard?.writeText(m.content).then(() => toast('Copied'), () => toast('Copy failed')); closeDlg(); }),
      mine && !m.bot && !m.poll && !parseStart(m.content) && !parseJoin(m.content) ? btn('Edit', () => editMessage(m)) : null,
      !m.deleted && canPin ? btn(m.pinned ? 'Unpin' : 'Pin', async () => { closeDlg(); try { await api(m.pinned ? 'DELETE' : 'PUT', `/messages/${m.id}/pin`); } catch (e) { toast(e.message); } }) : null,
      mine || canMod ? btn('Delete', async () => { closeDlg(); if (!await ask('Delete this message?', [], { needsOk: true, ok: 'Delete', cancel: 'Keep it', content: el('blockquote', { textContent: unborrow(m.content).replace(/\u200b/g, '').slice(0, 200) || (m.attachments?.length ? `${m.attachments.length} file${m.attachments.length === 1 ? '' : 's'}` : 'This message') }) })) return; try { await api('DELETE', `/messages/${m.id}`); } catch (e) { toast(e.message); } }, 'danger') : null,
      !mine ? btn('Report', () => { closeDlg(); report('message', m.author, (b) => api('POST', `/messages/${m.id}/report`, S.chan?.e2ee ? { ...b, snapshot: m.content.slice(0, 4000) || '(no text)' } : b)); }) : null));
  await menu('Message', box);
}
const REMIND = [['20', 'In 20 minutes'], ['60', 'In 1 hour'], ['180', 'In 3 hours'], ['tomorrow', 'Tomorrow at 9'], ['weekend', 'Saturday at 10'], ['10080', 'In a week']];
function minutesUntil(choice) {
  if (/^\d+$/.test(choice)) return Number(choice);
  const t = new Date(); if (choice === 'tomorrow') { t.setDate(t.getDate() + 1); t.setHours(9, 0, 0, 0); } else { t.setDate(t.getDate() + ((6 - t.getDay() + 7) % 7 || 7)); t.setHours(10, 0, 0, 0); }
  return Math.max(1, Math.round((t - Date.now()) / 60000));
}
function remindMe(m) { return menu('Remind me about this', el('div', { className: 'row' }, ...REMIND.map(([v, label]) => btn(label, async () => { closeDlg(); try { const r = await api('POST', `/messages/${m.id}/reminder`, { minutes: minutesUntil(v) }); toast('I will remind you ' + new Date(r.at).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })); } catch (e) { toast(e.message); } })))); }
const placeName = (channelId) => { const d = S.dms.find((x) => x.channelId === channelId); if (d) return dmName(d); for (const c of S.communities) { const ch = c.channels.find((x) => x.id === channelId); if (ch) return '#' + ch.name + ' in ' + c.name; } return 'a chat'; };
let reminder = null;
async function checkReminders() {
  let list; try { list = (await api('GET', '/reminders')).reminders; } catch { return; }
  reminder = list.find((r) => r.due) ?? null; $('#remindbar').hidden = !reminder; if (!reminder) return;
  $('#remindbar span').textContent = 'You asked to be reminded about a message in ' + placeName(reminder.channelId) + '.';
}
const reminderDone = async (open) => { const r = reminder; if (!r) return; $('#remindbar').hidden = true; await api('DELETE', '/reminders/' + r.id).catch(() => {}); if (open) navigate(r.channelId, r.messageId); checkReminders(); };
$('#remindopen').onclick = () => reminderDone(true); $('#reminddone').onclick = () => reminderDone(false);
async function forwardTo(t, m) {
  const leaving = S.chan?.e2ee && !t.encrypted;
  const v = await ask('Forward to ' + t.label, [{ name: 'body', label: 'Add a comment (optional)', max: 1000, required: false }], { ok: 'Forward', content: el('div', {},
    el('blockquote', { textContent: unborrow(m.content).slice(0, 300) || `${m.attachments.length} attachment(s)` }),
    leaving ? el('p', { className: 'fine', textContent: 'This destination is unencrypted. Its server can read the message once you forward it.' }) : null) });
  if (!v) return;
  const from = S.chan, trusted = !from.e2ee && !t.encrypted && !m.poll; // the server can vouch for the source only when it can read both sides
  await t.go();
  const ch = S.chan; if (ch?.id !== t.id || $('#composer').hidden || $('#text').disabled) return toast('You cannot send messages there');
  try {
    const files = [];
    for (const a of m.attachments) { const b = await mediaBlob(a.id, a.key, a.mime); files.push(await uploadTo(new File([b], a.name, { type: b.type || a.mime }), ch)); }
    const make = (content, extra = {}) => ({ nonce: crypto.randomUUID(), content, attachmentIds: [], files: [], status: 'pending', chan: ch.id, e2ee: ch.e2ee, dmId: ch.dmId, ...extra });
    const text = m.content.replace(/^@(forwarded|silent)\s+/, '');
    const out = [make(trusted ? m.content : ('@forwarded ' + text).slice(0, 4000), { forwardOf: trusted ? m.id : undefined, attachmentIds: files.map((f) => f.id), files: files.filter((f) => f.key) })];
    if (v.body.trim()) out.push(make(v.body.trim()));
    for (const p of out) S.pending.set(p.nonce, p); render();
    for (const p of out) await trySend(p);
  } catch (e) { toast(e.message); }
}
function setReply(m) { S.replyTo = { id: m.id, author: m.author, snippet: unborrow(m.content).slice(0, 80) }; $('#replytext').textContent = `Replying to ${shownName(m.author)}: ${S.replyTo.snippet}`; $('#replybar').hidden = false; $('#text').focus(); }
function clearReply() { S.replyTo = null; $('#replybar').hidden = true; }
$('#replycancel').onclick = clearReply;
const thumbs = new WeakMap(); // small previews of pictures about to be sent; they never leave this page
async function thumbOf(f) {
  const b = await createImageBitmap(f), k = 144 / Math.min(b.width, b.height), c = el('canvas', { width: 144, height: 144 });
  c.getContext('2d').drawImage(b, (144 - b.width * k) / 2, (144 - b.height * k) / 2, b.width * k, b.height * k); b.close(); return c.toDataURL('image/jpeg', .8);
}
// A page can stay open for days. When the server has a newer app, reload while nobody is looking and nothing would be lost, else offer it.
let build = null, outdated = false;
function isCurrent(b) { if (!b) return; build ??= b; if (b !== build) { outdated = true; freshen(); } }
function freshen() {
  if (!outdated) return; const busy = S.voice || S.joiningCall || $('#dlg').open || field.value.trim() || S.staged.length || uploadCount || S.pending.size;
  if (document.hidden && !busy) location.reload(); else $('#updatebar').hidden = false;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) freshen(); });
$('#updatenow').onclick = () => { keepDrafts(); location.reload(); }; $('#updatelater').onclick = () => { $('#updatebar').hidden = true; };
function drawStaged() {
  $('#staged').replaceChildren(...S.staged.map((s, i) => {
    const off = btn('✕', () => { S.staged.splice(i, 1); drawStaged(); }, 'link'); off.setAttribute('aria-label', 'Remove ' + s.name);
    return el('span', { className: thumbs.has(s) ? 'thumb' : '' }, thumbs.has(s) ? el('img', { src: thumbs.get(s), alt: '' }) : null, el('span', { textContent: s.name + ' ' }), off);
  }), ...unsentFiles.filter((x) => x.chan === S.chan?.id).map((x) => { const gone = () => { unsentFiles = unsentFiles.filter((y) => y !== x); drawStaged(); }, off = btn('✕', gone, 'link'); off.setAttribute('aria-label', 'Remove ' + x.f.name); return el('span', { className: 'stuck' }, el('span', { textContent: x.f.name + ' was not sent ' }), btn('Try again', () => { if (uploadCount) return; gone(); stageFiles([x.f]); }, 'link'), off); }),
  ...(sending ? [(() => { const off = btn('✕', () => { sending?.stop(); }, 'link'); off.setAttribute('aria-label', 'Stop sending ' + sending.name); return el('span', { className: 'adding' }, el('span', { role: 'status', textContent: 'Adding ' + sending.name }), el('progress', { max: 1, value: sending.part, 'aria-label': 'Sent so far' }), off); })()] : uploadCount ? [el('span', { className: 'adding', role: 'status', textContent: 'Adding…' })] : []));
}
if (/Mac/.test(navigator.platform) && !APPLE_TOUCH) $('#search').placeholder = 'Search (⌘⇧F)';
$('#attach').onclick = () => {
  if ($('#text').disabled) return;
  const b = $('#attach'), go = (label, fn) => btn(label, () => { closeDlg(); fn(); }), plain = S.mode === 'community' && !S.chan?.e2ee;
  menu('Add', el('div', {}, el('div', { className: 'row' }, go('Photo or file', () => $('#file').click()), S.config.gifs ? go('GIF', () => composePick('gifs')) : null, go('Draw something', draw), go('Voice message', () => $('#recordNote').click())),
    el('div', { className: 'row' }, go('Start a poll', newPoll), go('Play Connect Four', async () => { if (historical) await open(S.chan, headTitle, S.chan.dmId); const had = field.value; field.value = '/connect4'; $('#composer').requestSubmit(); field.value = had; sizeField(); }), plain && !S.chan?.parentChannelId && S.chan?.kind === 'text' ? go('Start a thread', newThread) : null, plain && !$('#schedbtn').hidden ? go('Schedule a message', () => $('#schedbtn').click()) : null)), b);
};
async function newPoll() {
  const v = await ask('New poll', [{ name: 'question', label: 'Question', max: 200 }, ...[1, 2, 3, 4].map((n) => ({ name: 'o' + n, label: 'Choice ' + n, max: 80, required: n < 3 }))], { ok: 'Post poll' }); if (!v) return;
  const clean = (t) => t.replace(/\|/g, '/').trim(), before = field.value; field.value = '/poll ' + [v.question, v.o1, v.o2, v.o3, v.o4].filter((x) => x?.trim()).map(clean).join(' | '); $('#composer').requestSubmit(); if (!field.value) { field.value = before; sizeField(); }
}
// A small sketch pad. The drawing is an ordinary picture afterwards: encrypted where pictures are.
async function draw() {
  const channel = S.chan, W = 900, H = 700, INKS = ['#08211C', '#C2406A', '#FF8A4C', '#FFD166', '#12A777', '#2F8FD0', '#7257D1', '#FFFFFF'];
  const cv = el('canvas', { className: 'pad', width: W, height: H, 'aria-label': 'Drawing area' }), x = cv.getContext('2d'); let strokes = [], ink = INKS[0], size = 8, now = null;
  const paint = (s) => { x.strokeStyle = x.fillStyle = s.ink; x.lineWidth = s.size; x.lineCap = x.lineJoin = 'round'; x.beginPath(); const [a, ...rest] = s.points; if (!rest.length) { x.arc(a[0], a[1], s.size / 2, 0, 7); x.fill(); return; } x.moveTo(...a); rest.forEach((p, i) => { const n = rest[i + 1]; if (n) x.quadraticCurveTo(p[0], p[1], (p[0] + n[0]) / 2, (p[1] + n[1]) / 2); else x.lineTo(...p); }); x.stroke(); };
  const all = () => { x.fillStyle = '#FBFDF9'; x.fillRect(0, 0, W, H); strokes.forEach(paint); undo.disabled = !strokes.length; };
  const at = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.x) / r.width * W, (e.clientY - r.y) / r.height * H]; };
  cv.onpointerdown = (e) => { if (!e.isPrimary) return; e.preventDefault(); cv.setPointerCapture?.(e.pointerId); now = { ink, size, points: [at(e)] }; strokes.push(now); all(); };
  cv.onpointermove = (e) => { if (!now || !e.isPrimary) return; for (const p of e.getCoalescedEvents?.() ?? [e]) now.points.push(at(p)); all(); };
  cv.onpointerup = cv.onpointercancel = () => { now = null; };
  const press = (box, b) => { for (const o of box.children) o.setAttribute('aria-pressed', o === b); };
  const inks = el('div', { className: 'inks' }, ...INKS.map((c, i) => { const b = el('button', { type: 'button', 'aria-label': ['Black', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Violet', 'White'][i], 'aria-pressed': !i, onclick: () => { ink = c; press(inks, b); } }); b.style.setProperty('--ink-now', c); return b; }));
  const sizes = el('div', { className: 'sizes' }, ...[4, 8, 18, 40].map((s) => { const b = el('button', { type: 'button', 'aria-label': 'Brush ' + s, 'aria-pressed': s === 8, onclick: () => { size = s; press(sizes, b); } }, el('i')); b.style.setProperty('--dot', Math.max(5, s / 1.7) + 'px'); return b; }));
  const undo = btn('Undo', () => { strokes.pop(); all(); }); all();
  const ok = await ask('Draw something', [], { needsOk: true, ok: 'Add it', content: el('div', {}, cv, inks, el('div', { className: 'row' }, sizes, undo, btn('Clear', () => { strokes = []; all(); }))) });
  if (!ok || !strokes.length || S.chan !== channel) return;
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png')); await stageFiles([new File([blob], 'drawing.png', { type: 'image/png' })]);
}
setIcon($('#recordNote'),'mic','Voice note');
$('#recordNote').onclick = async () => {
  const channel = S.chan;
  if (!channel || field.disabled || uploadCount || S.staged.length >= 4) return toast('Cannot add a voice note right now');
  const type = ['audio/webm','audio/mp4','audio/ogg'].find(t => window.MediaRecorder?.isTypeSupported(t));
  if (!type) return toast('This browser cannot record voice notes');
  let mic, recorder, timer, url;
  const chunks = [];
  const release = () => { clearInterval(timer); mic?.getTracks().forEach(track => track.stop()); };
  const stop = () => { if (recorder?.state === 'recording') recorder.stop(); release(); };
  window.addEventListener('pagehide',stop,{once:true});
  try {
    mic = await getMic();
    if (channel !== S.chan) return;
    recorder = new MediaRecorder(mic,{mimeType:type,audioBitsPerSecond:64000});
    const time = el('p',{textContent:'Recording • 0:00'});
    const finish = btn('Stop and review',stop);
    const player = el('audio',{controls:true,hidden:true});
    let file, active = true;
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      release();
      if (!active) return;
      time.textContent = 'Listen before attaching. Nothing has been uploaded.';
      finish.hidden = true;
      if (!chunks.length) { time.textContent = 'No audio captured'; return; }
      file = new File(chunks,'voice-note.'+(type === 'audio/mp4' ? 'm4a' : type.split('/')[1]),{type});
      player.src = url = URL.createObjectURL(file); player.hidden = false;
      $('#dlgOk').hidden = false;
    };
    const answer = await ask('Voice note',[],{content:el('div',{},time,finish,player),ok:'Attach',cancel:'Discard',onOpen:() => {
      recorder.start(500);
      const start = Date.now();
      timer = setInterval(() => {
        const seconds = Math.floor((Date.now()-start)/1000);
        time.textContent = 'Recording • '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
        if (seconds >= 120) stop();
      },250);
    }});
    active = false; player.pause();
    if (answer && file && channel === S.chan) await stageFiles([file]);
  } catch (e) { toast('Recording unavailable: '+e.message); }
  finally { window.removeEventListener('pagehide',stop); stop(); if (url) URL.revokeObjectURL(url); }
};
const field = $('#text');
const drafts = new Map(), readTimers = new Map(), accepted = new Set();
let draftChannel, uploadCount = 0;
// Draft text (not attachments) is kept in this tab's session storage so a reload does not lose it.
// Session storage is cleared when the tab closes and on sign-out, so drafts from encrypted chats do not linger on disk.
const DRAFT_KEY = () => 'cc_drafts_' + (S.me?.id ?? '');
function loadDrafts() { try { for (const [k, v] of Object.entries(JSON.parse(sessionStorage.getItem(DRAFT_KEY()) || '{}'))) if (!drafts.has(k) && typeof v?.text === 'string') drafts.set(k, { text: v.text.slice(0, 4000), files: [], reply: v.reply ?? null, pos: v.text.length }); } catch {} }
let draftSaveTimer;
function saveDrafts() { clearTimeout(draftSaveTimer); draftSaveTimer = setTimeout(keepDrafts, 300); }
function keepDrafts() {
    clearTimeout(draftSaveTimer); if (!S.me) return;
    const all = Object.fromEntries([...drafts].filter(([, d]) => d.text).map(([k, d]) => [k, { text: d.text, reply: d.reply }]));
    if (draftChannel && field.value) all[draftChannel] = { text: field.value, reply: S.replyTo };
    else if (draftChannel) delete all[draftChannel];
    shareDrafts(all);
    try { if (Object.keys(all).length) sessionStorage.setItem(DRAFT_KEY(), JSON.stringify(all)); else sessionStorage.removeItem(DRAFT_KEY()); } catch {}
}
// Unfinished messages on your other devices, if you asked for it. `shared` is what they already know, so only real changes travel and
// text somebody is typing here is never replaced from there.
const shared = new Map();
function shareDrafts(all) {
  if (!S.shelf?.get('set:drafts') || !S.vault?.key) return;
  for (const [ch, d] of Object.entries(all)) if (shared.get(ch) !== d.text) { shared.set(ch, d.text); S.shelf.set('draft:' + ch, { text: d.text.slice(0, 4000), reply: d.reply ?? null }); }
  for (const ch of [...shared.keys()]) if (!all[ch]) { shared.delete(ch); S.shelf.set('draft:' + ch); }
}
function takeDrafts() {
  if (!S.shelf.get('set:drafts')) return void shared.clear(); const there = new Map(S.shelf.list('draft:').map(([ch, v]) => [ch, v]));
  for (const ch of new Set([...there.keys(), ...shared.keys()])) {
    const here = (ch === draftChannel ? field.value : drafts.get(ch)?.text) ?? '', next = there.get(ch), text = typeof next?.text === 'string' ? next.text : ''; if (text === here) { text ? shared.set(ch, text) : shared.delete(ch); continue; }
    if (here !== (shared.get(ch) ?? '')) continue; // changed here since
    if (text) shared.set(ch, text); else shared.delete(ch);
    if (ch === draftChannel) { field.value = text; sizeField(); if (text && next.reply) setReply({ ...next.reply, content: next.reply.snippet }); else if (!text) clearReply(); } else if (text) drafts.set(ch, { text, files: drafts.get(ch)?.files ?? [], reply: next.reply ?? null, pos: text.length }); else drafts.delete(ch);
  }
}
addEventListener('pagehide', keepDrafts); document.addEventListener('visibilitychange', () => { if (document.hidden) keepDrafts(); });
function sizeField() {
  field.style.height = 'auto';
  field.style.height = Math.min(190, field.scrollHeight) + 'px';
}
function switchDraft(id) {
  if (draftChannel) {
    if (field.value || S.staged.length || S.replyTo) drafts.set(draftChannel, { text: field.value, files: S.staged, reply: S.replyTo, pos: field.selectionStart });
    else drafts.delete(draftChannel);
  }
  draftChannel = id; if (!drafts.size) loadDrafts();
  const d = drafts.get(id);
  field.value = d?.text ?? ''; field.setSelectionRange(d?.pos ?? 0, d?.pos ?? 0);
  $('#ac').hidden = true;
  S.staged = d?.files ?? []; drawStaged(); clearReply();
  if (d?.reply) setReply({ ...d.reply, content: d.reply.snippet });
  requestAnimationFrame(sizeField);
}
field.addEventListener('input', () => { sizeField(); saveDrafts(); });
$('#composer').addEventListener('submit', () => saveDrafts()); // what was sent is not unfinished any more
field.addEventListener('keydown', e => {
  if (e.isComposing || e.defaultPrevented || e.keyCode === 229) return;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#composer').requestSubmit(); }
  if (e.key === 'ArrowUp' && !field.value && !S.replyTo) {
    const mine = [...S.msgs.values()].filter(m => m.authorId === S.me.id && !m.deleted && !m.lost && !m.bot).sort((a,b) => b.seq-a.seq)[0];
    if (mine) { e.preventDefault(); editMessage(mine); }
  }
});
async function stageFiles(files) {
  const channel = S.chan;
  if (!channel || field.disabled || uploadCount) return;
  uploadCount++; drawStaged();
  try {
    for (const file of files) {
      if (channel !== S.chan) break;
      if (S.staged.length >= 4) { toast('Up to four files per message'); break; }
      await stageFile(file, channel);
    }
  } finally {
    uploadCount--; drawStaged();
    if (!uploadCount && sendAfter) { const go = sendAfter === S.chan?.id && S.staged.length; sendAfter = null; if (go) $('#composer').requestSubmit(); }
  }
}
$('#file').onchange = ev => { const files = [...ev.target.files]; ev.target.value = ''; stageFiles(files); };
field.addEventListener('paste', e => { if (e.clipboardData.files.length) { e.preventDefault(); stageFiles([...e.clipboardData.files]); } });
// Files dragged over the chat: say where they will go.
$('#chat').ondragover = e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); if (!$('#composer').hidden) { $('#chat').dataset.drop = 'Drop to add to ' + $('#chtitle').textContent.trim(); $('#chat').classList.add('dropping'); } } };
$('#chat').addEventListener('dragleave', (e) => { if (!$('#chat').contains(e.relatedTarget)) $('#chat').classList.remove('dropping'); });
$('#chat').ondrop = e => { $('#chat').classList.remove('dropping'); if (e.dataTransfer.files.length) { e.preventDefault(); if (!$('#composer').hidden) stageFiles([...e.dataTransfer.files]); } };
/** A file on its way up. Unlike fetch this can say how far it is, and be stopped. */
function postFile(path, body, job) {
  if (!job) return api('POST', path, body);
  return new Promise((resolve, reject) => {
    if (job.stopped) return reject(Object.assign(new Error('Cancelled'), { stopped: true }));
    const x = new XMLHttpRequest(); x.open('POST', BASE + '/api' + path); x.setRequestHeader('authorization', 'Bearer ' + S.token); job.stop = () => { job.stopped = true; x.abort(); };
    x.upload.onprogress = (e) => { if (e.lengthComputable) { job.part = e.loaded / e.total; job.moved(); } };
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch { /* not ours */ } if (x.status >= 200 && x.status < 300) resolve(d); else reject(Object.assign(new Error(d.error || x.statusText || 'The file could not be sent'), { status: x.status, data: d })); };
    x.onerror = () => reject(Object.assign(new Error('no connection'), { offline: true })); x.onabort = () => reject(Object.assign(new Error('Cancelled'), { stopped: true })); x.send(body);
  });
}
/** Bad signal halfway through a file: start it again when there is a connection, for up to two minutes. */
async function sendFile(path, body, job) { const since = Date.now(); for (let i = 0; ; i++) try { return await postFile(path, body, job); } catch (e) { if (!e.offline || Date.now() - since > 120_000) throw e; toast('Waiting for a connection…'); await connection(Math.min(8000, 700 * 2 ** i)); if (job?.stopped) throw Object.assign(new Error('Cancelled'), { stopped: true }); } }
async function uploadTo(f, channel, job) { // encrypted here, before it leaves the browser, when the conversation is
  const limit = S.me.uploadLimit ?? S.config.limits?.upload ?? 5e6;
  f = await prepareFile(f, f.type.startsWith('image/') ? Math.min(limit, 10e6) : limit); // pictures stay quick to load on a phone
  if (f.size > limit) throw new Error(`File is too large (${Math.floor(limit / 1048576)} MB max)`);
  const lib = S.e2eeLib ?? await import('./e2ee.js'), media = lib.MEDIA_TYPES.includes(f.type) || /^(image|audio|video)\//.test(f.type), type = media ? f.type : lib.docType(f.name);
  if (!type || (channel.e2ee && media && !lib.MEDIA_TYPES.includes(type))) throw new Error('You can send photos, videos, audio, PDFs, text and Office documents');
  const box = await sizeOf(f), size = box ? { w: box[0], h: box[1] } : {};
  if (!channel.e2ee) return sendFile(`/channels/${channel.id}/attachments?name=${encodeURIComponent(f.name)}${box ? `&w=${box[0]}&h=${box[1]}` : ''}`, f, job);
  const { blob, key } = await S.e2eeLib.encryptFile(new Uint8Array(await f.arrayBuffer()));
  const a = await sendFile(`/channels/${channel.id}/attachments`, new Blob([blob]), job);
  return { id: a.id, name: media ? f.name.slice(0, 80) : lib.docName(f.name, type), key, type, size: f.size, ...size };
}
let sendAfter = null; // Send was pressed while a file was still on its way up in this chat; a file that fails calls that off
let sending = null, unsentFiles = []; // the file going up now, and those a bad connection stopped
async function stageFile(f, channel) {
  const job = sending = { name: f.name, part: 0, moved: () => { const b = $('#staged progress'); if (b) b.value = job.part; }, stop: () => { job.stopped = true; } }; drawStaged();
  try { const a = await uploadTo(f, channel, job); if (job.stopped) return; if (f.type.startsWith('image/')) await thumbOf(f).then((t) => thumbs.set(a, t), () => {}); if (S.chan === channel) { S.staged.push(a); drawStaged(); } }
  catch (e) { sendAfter = null; if (e.stopped) return; if (e.status === 401) return void api('GET', '/me').catch(() => {}); if (e.offline || e.status >= 500 || e.status === 429) unsentFiles.push({ f, chan: channel.id }); toast(e.message, e.data?.full ? 7000 : undefined); if (e.data?.full && !$('#dlg').open) myFiles(); }
  finally { if (sending === job) sending = null; }
}
let pollText = null;
$('#composer').addEventListener('submit', async (ev) => { S.spoke = true;
  if (historical) { // reading an old part of the chat: go to the newest messages, taking the draft along, and send it there
    ev.preventDefault(); ev.stopImmediatePropagation(); const ch = S.chan;
    await open(ch, headTitle, ch.dmId); if (S.chan?.id === ch.id && !historical) $('#composer').requestSubmit();
    return;
  }
  if (uploadCount || field.disabled || $('#composer').hidden) { ev.preventDefault(); if (uploadCount && sending) { sendAfter = S.chan.id; toast('It goes out as soon as the file is ready'); } else if (uploadCount) toast('Wait for the files to finish uploading'); return; }
  let pollOptions;
  const raw = $('#text').value.trim();
  if (raw.startsWith('/poll ')) {
    let question = raw.slice(6);
    if (!S.chan.e2ee) {
      pollOptions = {hours:24,multiple:false};
      while (/^--(?:multi|hours=\d+)\s/.test(question)) {
        const [flag] = question.split(/\s+/); question = question.slice(flag.length).trimStart();
        if (flag === '--multi') pollOptions.multiple = true;
        else pollOptions.hours = Number(flag.slice(8));
      }
    }
    const parts = question.split('|').map((x) => x.trim()).filter(Boolean);
    if (parts.length < 3 || parts.length > 11) { ev.preventDefault(); ev.stopImmediatePropagation(); return toast('Use /poll Question | option | option (2 to 10 options)'); }
    pollText = ['📊 ' + parts[0], ...parts.slice(1).map((o, i) => `${POLL_NUM[i]} ${o}`)].join('\n'); // the input strips newlines, so carry the poll text separately
  } else if (/^\/connect4\b/i.test(raw) && !S.commands.some((c) => c.name === 'connect4')) {
    const who = raw.slice(9).trim().replace(/^@/, ''); if (/\s/.test(who) || who.length > 40) { ev.preventDefault(); ev.stopImmediatePropagation(); return toast('Use /connect4, or /connect4 @name to play one person'); }
    if (who.toLowerCase() === S.me.username.toLowerCase()) { ev.preventDefault(); ev.stopImmediatePropagation(); return toast('You need somebody else to play'); }
    pollText = startText(who ? roster.list.find((u) => u.username.toLowerCase() === who.toLowerCase())?.username ?? who : null);
  } else if (/^\/(roll|flip|choose|shrug)\b/i.test(raw) && !S.commands.some((c) => c.name === raw.slice(1).split(/\s/)[0].toLowerCase())) {
    const text = quickCommand(raw); if (!text) { ev.preventDefault(); ev.stopImmediatePropagation(); return toast(/^\/roll/i.test(raw) ? 'Use /roll 2d20, or just /roll' : 'Use /choose pizza | tacos | sushi'); }
    pollText = text;
  } else if (raw.startsWith('/') && S.mode === 'community' && S.chan && !isVoice(S.chan.kind)) {
    const [name, ...rest] = raw.slice(1).split(/\s+/), cmd = S.commands.find((c) => c.name === name.toLowerCase() && (!c.channelId || c.channelId === S.chan.id));
    if (cmd) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      const channel = S.chan, options = {};
      if (cmd.channelId && !await ask('Send to '+cmd.bot+'?',[],{needsOk:true,ok:'Continue',content:el('p',{textContent:'This app receives the command, arguments, your username and account ID, and the rune and channel IDs.'})})) return;
      if (cmd.options?.length) {
        const values = await ask('/'+cmd.name+' · '+cmd.bot,cmd.options.map(o => ({
          name:o.name,label:o.name,type:o.type === 'boolean' || o.choices?.length ? 'select' : o.type === 'integer' ? 'number' : 'text',
          required:o.required,max:400,options:[['','Choose…'],...(o.type === 'boolean' ? ['true','false'] : o.choices ?? []).map(x=>[x,x])],
        })),{ok:'Run command',onOpen:() => suggestions(channel,cmd)});
        if (!values || channel !== S.chan) return;
        for (const o of cmd.options) if (values[o.name]) options[o.name] = o.type === 'integer' ? Number(values[o.name]) : o.type === 'boolean' ? values[o.name] === 'true' : values[o.name];
      }
      try {
        const sent = started(await api('POST',`/channels/${channel.id}/commands`,{name:cmd.name,args:rest.join(' '),bot:cmd.bot,options}));
        if (channel === S.chan && field.value.trim() === raw) {field.value='';sizeField();saveDrafts();}
        saySent(sent, `Sent /${cmd.name} to ${cmd.bot}`);
      } catch(e) {toast(e.message);}
      return;
    }
  }
  ev.preventDefault();
  const content = pollText ?? $('#text').value.trim(); pollText = null;
  if ((!content && !S.staged.length) || !S.chan) return;
  const p = { nonce: crypto.randomUUID(), content, poll:pollOptions, replyTo: S.replyTo?.id, reply: S.replyTo ?? undefined, attachmentIds: S.staged.map((s) => s.id), files: S.staged.filter((x) => x.key), status: 'pending', chan: S.chan.id, e2ee: S.chan.e2ee, dmId: S.chan.dmId, cid: S.chan.cid };
  S.pending.set(p.nonce, p); $('#text').value = ''; sizeField(); saveDrafts(); $('#ac').hidden = true; clearReply(); S.staged = []; drawStaged(); S.chan.caughtUp = true; timelineStart = null; render(); timeline.scrollTop = timeline.scrollHeight;
  await trySend(p); maybeInstall();
});
const fair = (n) => { const max = Math.floor(2 ** 32 / n) * n; let x; do x = crypto.getRandomValues(new Uint32Array(1))[0]; while (x >= max); return x % n; };
function quickCommand(raw) {
  const [cmd, ...rest] = raw.slice(1).split(/\s+/), arg = rest.join(' ').trim();
  switch (cmd.toLowerCase()) {
    case 'flip': return '🪙 ' + (fair(2) ? 'Heads' : 'Tails');
    case 'shrug': return (arg ? arg + ' ' : '') + '¯\\_(ツ)_/¯';
    case 'choose': { const o = arg.split('|').map((x) => x.trim()).filter(Boolean); return o.length < 2 ? null : `🎯 ${o[fair(o.length)]} (from ${o.join(', ')})`; }
    case 'roll': { const m = (arg || '1d6').match(/^(\d{1,2})?d?(\d{1,4})?$/i); if (!m) return null; const [n, sides] = /d/i.test(arg || 'd') ? [Number(m[1] ?? 1), Number(m[2] ?? 6)] : [1, Number(arg)]; if (n < 1 || n > 20 || sides < 2) return null; const r = Array.from({ length: n }, () => 1 + fair(sides)); return `🎲 ${n}d${sides}: ` + (n > 1 ? `${r.join(' + ')} = **${r.reduce((a, b) => a + b)}**` : `**${r[0]}**`); }
  }
}
// ---------- the outbox ----------
/** Where a waiting message goes, looked up each time: the channel can have closed in between. */
function findPlace(p) {
  if (S.chan?.id === p.chan) return S.chan;
  const d = S.dms.find((x) => x.channelId === p.chan) ?? S.requests?.find((x) => x.channelId === p.chan); if (d) return { id: p.chan, dmId: d.id, e2ee: d.e2ee, name: dmName(d) };
  for (const c of S.communities) { const ch = c.channels.find((x) => x.id === p.chan); if (ch) return { ...ch, e2ee: !!c.e2ee, cid: c.e2ee ? c.id : undefined }; }
}
const outbox = createOutbox({ key: () => S.me && 'cc_outbox_' + S.me.id, find: findPlace, changed: () => { if (S.chan) render(); },
  failed: (p) => { if (S.chan?.id !== p.chan) toast('A message in ' + placeName(p.chan) + ' was not sent. Open Home to try again'); },
  async send(p, ch) {
    if (p.e2ee && !ch.e2ee) throw new Error('this conversation is no longer encrypted'); // never fall back to plain text
    if (ch.e2ee && !S.e2ee) throw new Error('encryption is not available: ' + (S.e2eeError ?? 'still setting up'));
    const m = ch.e2ee ? await e2eeSend(ch, { t: 'm', text: await borrow(p.content, p.chan), reply: p.reply, files: p.files }, p.attachmentIds, p.nonce)
      : await api('POST', `/channels/${p.chan}/messages`, { content: p.forwardOf ? undefined : await borrow(p.content, p.chan), forwardOf: p.forwardOf, poll: p.poll, nonce: p.nonce, replyTo: p.replyTo, attachmentIds: p.attachmentIds });
    if (S.chan?.id === p.chan) { ingest(m, ch.e2ee); if (ch.e2ee) await rebuild(); }
  } });
S.pending = outbox.items; const trySend = (p) => outbox.send(p), connection = outbox.pause, backOnline = outbox.online;
$('#searchForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const q = $('#search').value.trim(), id = S.cur?.id ?? S.chan?.dmId; if (q.length < 2 || !id) return;
  const channel = S.chan;
  if (!channel) return;
  const box = el('div');
  const add = m => box.append(item(el('span',{},el('b',{textContent:m.author+(m.channelName ? ' in #'+m.channelName : '')+': '}),unborrow(m.content).slice(0,160)),btn('Jump', () => {closeDlg(); navigate(m.channelId ?? channel.id,m.id);})));
  async function page(before = '') {
    try {
      const data = await api('GET', `/communities/${id}/search?q=${encodeURIComponent(q)}&beforeSeq=${before}`);
      data.results.forEach(add);
      if (data.next) box.append(btn('Older results',e => {e.target.remove();page(data.next);}));
      else if (!box.children.length) box.textContent = 'Nothing found.';
    } catch(e) { toast(e.message); }
  }
  if (S.cur?.e2ee || channel.dmId) { try { box.replaceChildren(await (await part('library')).search(id, q)); } catch (e) { return toast(e.message); } } else await page();
  if (channel === S.chan) await ask(`Results for “${q}”`, [], {content:box});
});
for (const [id, name] of [['phoneChannels', 'hash'], ['phoneDms', 'chat'], ['phoneJump', 'search'], ['phoneInbox', 'home']]) { const b = $('#' + id); b.replaceChildren(el('span', { className: 'tabicon' }, icon(name)), el('span', { textContent: b.textContent })); }
$('#phoneMe').replaceChildren(el('span', { className: 'tabicon' }), el('span', { textContent: 'You' }));
const onPhone = matchMedia('(max-width:700px)');
$('#phoneChannels').onclick = () => { if (S.mode === 'dm' && S.communities.length) { S.mode = 'community'; S.cur = S.communities.find((c) => c.id === recalled('last', 'community')) ?? S.communities[0]; drawNav(); drawSidebar(); if (!$('#channels').classList.contains('open')) $('#menu').click(); } else $('#menu').click(); };
$('#phoneDms').onclick = () => { S.mode = 'dm'; S.cur = null; drawNav(); drawSidebar(); if (!$('#channels').classList.contains('open')) $('#menu').click(); };
$('#phoneMe').onclick = () => showProfile(S.me.username); // yourself first; settings are one tap further
async function nameGroup(d) {
  const v = await ask('Name this group', [{ name: 'name', label: 'Name, or leave empty to show who is in it', value: d.name ?? '', max: 40, required: false }], { ok: 'Save' }); if (!v) return;
  try { await api('PUT', `/dms/${d.id}/name`, { name: v.name.trim() || null }); } catch (e) { toast(e.message); }
}
async function leaveGroup(d) {
  if (!await ask(`Leave ${dmName(d)}?`, [], { needsOk: true, ok: 'Leave group', cancel: 'Stay', content: el('p', { textContent: 'You will no longer see this chat or get its messages, and you cannot be added back to it. What you wrote stays for the others.' + (d.owner ? ' You started this group: nobody can be added to it after you leave.' : '') }) })) return;
  try { await api('POST', `/communities/${d.id}/leave`); toast('You left the group'); await refresh(); } catch (e) { toast(e.message); }
}
/** Friends to tap, and a box for somebody who is not one yet. Returns usernames. */
async function pickPeople(title, ok, { skip = [], typing = true, most = 9 } = {}) {
  let friends = []; try { friends = (await api('GET', '/friends')).friends.filter((f) => !skip.includes(f.id)).sort((a, b) => b.online - a.online || a.username.localeCompare(b.username)); } catch { /* the box still works */ }
  const list = el('div', { className: 'pickPeople' }, ...friends.map((f) => el('label', { className: 'chk' }, el('input', { type: 'checkbox', name: 'pick_' + f.username }), avatar(f.username), el('span', { textContent: f.username }), f.online ? el('small', { textContent: 'online' }) : null)));
  if (!typing && !friends.length) { toast('Everyone you are friends with is already here'); return null; }
  const v = await ask(title, typing ? [{ name: 'names', label: friends.length ? 'Pick friends below, or type a username' : 'Username (use commas for several people)', max: 300, required: false }] : [], { ok, needsOk: true, content: list, focus: friends.length && onPhone.matches ? list.querySelector('input') : undefined }); if (!v) return null;
  const names = [...new Set([...friends.filter((f) => v['pick_' + f.username]).map((f) => f.username), ...(v.names ?? '').split(',').map((s) => s.trim().replace(/^@/, '')).filter(Boolean)])];
  if (!names.length) { toast('Pick somebody first'); return null; } if (names.length > most) { toast(`Up to ${most} other people`); return null; } return names;
}
async function growGroup(d) {
  const names = await pickPeople('Add friends', 'Add', { skip: d.members.map((m) => m.id), typing: false, most: 10 - d.members.length }); if (!names) return;
  for (const n of names) try { await S.e2ee.addToDm(d.id, n); toast(n + ' was added'); } catch (e) { toast(e.message); } await refresh();
}
// The conversation's name opens everything the small screen has no room for.
$('#chtitle').onclick = () => {
  if (!S.chan || !(onPhone.matches || S.chan.dmId)) return;
  const group = S.dms.find((d) => d.id === S.chan.dmId && d.kind === 'group');
  const via = (label, sel) => { const b = $(sel); return b.hidden ? null : btn(label, () => { closeDlg(); b.click(); }); };
  menu($('#chtitle').textContent, el('div', {}, el('div', { className: 'row' }, via('Pinned messages', '#pinsbtn'), via('Events', '#eventsbtn'), via('Guides', '#guidesbtn'), btn('Library', () => { closeDlg(); library(); }), via('Scheduled messages', '#schedbtn'), btn('People', () => { closeDlg(); $('#people').click(); }), S.chan.dmId ? btn('Disappearing messages', () => { closeDlg(); dmExpiry(); }) : null),
    group ? el('div', { className: 'row' }, btn('Name this group', () => { closeDlg(); nameGroup(group); }), group.owner ? btn('Add a friend', () => { closeDlg(); growGroup(group); }) : null, btn('Leave group', () => { closeDlg(); leaveGroup(group); }, 'danger')) : null,
    el('div', { className: 'row' }, via('Invite people', '#invitebtn'), via('Channel settings', '#chanset'))));
};
// Thumbs: drag right anywhere in a conversation to pull the servers in, left to put them away, and pull a message left to reply to it.
{
  const shell = $('#app'), side = $('#channels'); let g = null;
  const width = () => 58 + Math.min(290, innerWidth * .82);
  document.addEventListener('touchstart', (e) => {
    g = null; if (!onPhone.matches || e.touches.length !== 1 || $('#dlg').open || shell.hidden || e.target.closest('input,textarea,video,audio,pre,.emojis,#phoneNav')) return;
    g = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp, open: side.classList.contains('open'), li: e.target.closest('#msgs li[data-id]'), kind: '' };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!g) return; const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
    if (!g.kind) {
      if (Math.hypot(dx, dy) < 9) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.4) { g = null; return; }
      g.kind = g.open === dx < 0 ? 'drawer' : !g.open && g.li && !$('#text').disabled && !g.li.querySelector('.del') ? 'reply' : 'none';
      if (g.kind === 'drawer') shell.classList.add('dragging'); if (g.kind === 'reply') g.li.classList.add('pull');
    }
    g.dx = dx;
    if (g.kind === 'drawer') shell.style.setProperty('--drag', Math.max(-width(), Math.min(0, (g.open ? 0 : -width()) + dx)) + 'px');
    if (g.kind === 'reply') { const p = Math.max(-84, Math.min(0, dx * .6)), ready = p <= -44; if (ready && !g.ready) navigator.vibrate?.(8); g.ready = ready; g.li.classList.toggle('ready', ready); g.li.style.setProperty('--pull', p + 'px'); }
  }, { passive: true });
  const done = (e) => {
    const q = g; g = null; if (!q?.kind) return;
    if (q.kind === 'drawer') {
      const fast = Math.abs(q.dx) / Math.max(1, e.timeStamp - q.t) > .45, go = e.type !== 'touchcancel' && (fast || Math.abs(q.dx) > width() * .38), open = go ? !q.open : q.open;
      shell.classList.remove('dragging'); side.classList.toggle('open', open); $('#menu').setAttribute('aria-expanded', String(open)); if (open && !q.open) document.activeElement?.blur();
    }
    if (q.kind === 'reply') { q.li.classList.remove('pull', 'ready'); q.li.style.removeProperty('--pull'); const m = S.msgs.get(q.li.dataset.id); if (q.ready && m && e.type !== 'touchcancel') setReply(m); }
  };
  document.addEventListener('touchend', done); document.addEventListener('touchcancel', done);
}
// Installing: Android offers it itself, an iPhone needs to be told where the button is.
let installer = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; });
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
async function installApp() {
  if ($('#dlg').open) closeDlg();
  if (inApp) return leaveApp(); // nothing can be installed from there
  if (installer) { installer.prompt(); installer = null; return; }
  await ask('Put Converune on your phone', [], { cancel: 'Close', content: el('ol', { className: 'steps' }, ...(APPLE_TOUCH ? ['Open this page in Safari', 'Tap the Share button', 'Choose Add to Home Screen, then Add', 'Open it from there: it fills the screen and can send notifications'] : ['Open your browser menu', 'Choose Install app or Add to Home screen']).map((t) => el('li', { textContent: t }))) });
}
let sentHere = 0;
function maybeInstall() { setTimeout(offerPush, 1500); sentHere++; if (sentHere >= 3) setTimeout(offerInstall, 1800); }
/** A bar to take or leave, never a window on top of somebody who is writing. One bar at a time. */
function offerInstall() {
  if (!onPhone.matches || inApp || installed() || localStorage.getItem('cc_install_shown')) return void ($('#installbar').hidden = true);
  $('#installbar').hidden = ['#keepbar', '#unlockbar', '#notifybar', '#remindbar'].some((x) => !$(x).hidden);
}
$('#installnow').onclick = () => { localStorage.setItem('cc_install_shown', '1'); $('#installbar').hidden = true; installApp(); };
$('#installlater').onclick = () => { localStorage.setItem('cc_install_shown', '1'); $('#installbar').hidden = true; };
$('#phoneJump').onclick = () => quickSwitch();
$('#phoneInbox').onclick = () => $('#inbox').click();
const closeDrawer = () => { $('#channels').classList.remove('open'); $('#menu').setAttribute('aria-expanded', 'false'); };
$('#menu').onclick = () => { const o = $('#channels').classList.toggle('open'); $('#menu').setAttribute('aria-expanded', String(o)); };
// On a phone the chat stays visible beside the open list. Touching it closes the list and does nothing else.
$('#chat').addEventListener('click', (e) => { if ($('#channels').classList.contains('open') && matchMedia('(max-width:700px)').matches && !e.target.closest('#menu,#phoneChannels')) { e.preventDefault(); e.stopPropagation(); closeDrawer(); } }, true);
setIcon($('#searchbtn'),'search','Search');
$('#searchbtn').onclick = () => { const on = $('#chat').classList.toggle('searching'); $('#searchbtn').setAttribute('aria-expanded', String(on)); if (on) $('#search').focus(); };
if (matchMedia('(pointer:coarse)').matches) $('#search').placeholder = 'Search';
$('#channels').addEventListener('click', (e) => { if (e.target.closest('#clist button, .tools button')) { $('#channels').classList.remove('open'); $('#menu').setAttribute('aria-expanded', 'false'); } });

// ---------- community / DM actions ----------
async function createCommunity(saved = null) {
  const templates = (await api('GET', '/community-templates').catch(() => ({ templates: [] }))).templates;
  const opts = saved ? [['saved', `${saved.name}: a saved template (${saved.sections.reduce((n, x) => n + x.channels.length, 0)} channels, ${saved.roles?.length ?? 0} roles)`]] : [...templates.filter((t) => t.id === 'friends').map((t) => [t.id, 'Friends: chat, photos, plans, voice']), ['', 'Blank: one #general channel'], ['discord', 'Copy my Discord server'], ...templates.filter((t) => t.id !== 'friends').map((t) => [t.id, `${t.name}: ${t.description}`]), ['link', 'A template link someone shared']];
  const change = el('input', { type: 'checkbox' });
  const v = await ask('Create a rune', [{ name: 'name', label: 'Rune name', max: 64, value: saved ? saved.name : '' }, { name: 'template', label: 'Start from', type: 'select', options: opts }, { name: 'privacy', label: 'Privacy', type: 'select', options: [['encrypted', 'End-to-end encrypted (recommended)'], ['open', 'Not encrypted: search, bots and public listing work']] }], { ok: 'Create', content: el('label', { className: 'check' }, change, 'Let me change the channels first') });
  if (!v) return;
  if (v.template === 'discord') return copyDiscord();
  let templateCode = saved?.code;
  if (v.template === 'link') {
    const l = await ask('Template link', [{ name: 'link', label: 'Paste the template link', max: 300 }], { ok: 'Use template' }); if (!l) return;
    if (/discord/i.test(l.link)) return copyDiscord(l.link);
    templateCode = l.link.trim().match(/#\/template\/([\w-]+)/)?.[1] ?? l.link.trim().replace(/^.*\//, '');
  }
  let layout;
  if (change.checked && (templateCode || v.template)) {
    let from = saved ?? templates.find((t) => t.id === v.template); if (!from) try { from = await api('GET', `/templates/${encodeURIComponent(templateCode)}`); } catch { return toast('That template link does not work any more'); }
    layout = await (await part('front')).layout(from); if (!layout) return;
  }
  const body = { name: v.name, encrypted: v.privacy !== 'open', ...(layout ? { layout } : {}), ...(templateCode ? { templateCode } : v.template && v.template !== 'link' ? { template: v.template } : {}) };
  try { const c = await api('POST', '/communities', body); await goToCommunity(c.id); } catch (e) { toast(e.message === 'unknown template' ? 'That template link does not work any more' : e.message); }
}
// Copies the layout of a Discord server from its public template link, and shows what will be made before making it.
async function copyDiscord(link = '', problem = '') {
  const steps = el('ol', { className: 'steps' }, ...['On a computer, open your server in Discord', 'Open Server Settings, then Server Template', 'Give it any name, press Generate Template and copy the link'].map((t) => el('li', { textContent: t })));
  const v = await ask('Copy a Discord server', [{ name: 'link', label: 'Template link', max: 300, placeholder: 'https://discord.new/…', value: link }], { ok: 'Continue', content: el('div', {}, problem ? el('p', { className: 'problem', role: 'alert', textContent: problem }) : null, steps, el('p', { className: 'fine', textContent: 'Copies channels, categories, roles and who can see what. Discord does not include messages, members, emoji or pictures.' })) });
  if (!v) return;
  let t; try { t = await api('POST', '/discord-template', { link: v.link }); } catch (e) { return copyDiscord(v.link, e.message); }
  const marks = { voice: 'speaker', stage: 'speaker', announce: 'horn' }, hidden = t.sections.flatMap((x) => x.channels).filter((c) => c.private).length;
  const list = el('div', { className: 'layout' }, ...t.sections.map((x) => el('div', {}, x.category ? el('b', { textContent: x.category }) : null, ...x.channels.map((c) => el('span', {}, icon(c.private ? 'lock' : marks[c.kind] ?? 'hash'), c.name)))));
  const n = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;
  const w = await ask('Ready to copy', [{ name: 'name', label: 'Rune name', max: 64, value: t.name }, { name: 'privacy', label: 'Privacy', type: 'select', options: [['encrypted', 'End-to-end encrypted'], ['open', 'Not encrypted, like Discord']] }], { ok: 'Create it', content: el('div', {},
    el('p', { className: 'fine', textContent: 'Encrypted: new people only see messages sent after they join, and someone has to be online to let them in. Not encrypted: new people see the history straight away, and bots and full search work, but the server can read messages.' }),
    el('p', { textContent: `${n(t.channels, 'channel')} and ${n(t.roles.length, 'role')}${hidden ? `. ${n(hidden, 'private channel')} will stay private` : ''}${t.skipped ? `. ${n(t.skipped, 'channel')} over the limit will be left out` : ''}.` }), list,
    t.roles.length ? el('p', { className: 'fine', textContent: 'Check the roles afterwards: nobody is given one until you do it.' }) : null) });
  if (!w) return;
  try { const c = await api('POST', '/communities', { name: w.name, encrypted: w.privacy !== 'open', discordTemplate: t.code }); await goToCommunity(c.id); await invitePeople(); } catch (e) { toast(e.message); }
}
async function invitePeople() {
  const c = S.cur; if (!c) return;
  let code; try { code = (await api('POST', `/communities/${c.id}/invites`, {})).code; } catch (e) { return toast(e.message); }
  const link = inviteLink(code), message = `Join ${c.name} on Converune. Pick a name and you're in: ${link}`;
  if ($('#dlg').open) closeDlg();
  await ask('Invite people to ' + c.name, [], { content: el('div', {}, el('p', { textContent: 'They open the link, pick a name and they are in. It works for 7 days.' }), el('code', { className: 'blk', textContent: link }),
    el('div', { className: 'row' }, navigator.share ? btn('Share', () => navigator.share({ text: message }).catch((e) => { if (e.name !== 'AbortError') toast('Sharing did not work. Copy the link instead'); }), '') : null, btn('Copy link', () => copyText(link, 'Invite link copied'), navigator.share ? 'ghost' : ''), btn('Copy message', () => copyText(message, 'Message copied')))) });
}
$('#invitebtn').onclick = invitePeople;
const inviteLink = (code) => location.origin + BASE + '/i/' + encodeURIComponent(code);
// Accepts a bare code, a vanity name or a full invite link.
const inviteCode = (v) => { const t = String(v).trim(); const m = t.match(/#\/invite\/([\w-]+)/); return m ? decodeURIComponent(m[1]) : t.replace(/^.*\//, ''); };
// Refresh and land in one community. Setting S.cur first makes refresh() pick it, so no second pick races it.
async function goToCommunity(id) { S.mode = 'community'; S.cur = { id }; S.chan = null; await refresh(); if (S.cur?.id !== id) pick(id); }
async function joinByCode(code) { try { const c = await api('POST', `/invites/${encodeURIComponent(code)}/join`); S.e2ee?.gone.delete(c.id); await goToCommunity(c.id); toast('Joined ' + c.name); } catch (e) { if (e.message === 'banned' && e.data?.communityId) return appealDialog(e.data.communityId); if (e.data?.guest) { toast(e.message); await keepAccount(); if (S.me.passwordSet) return joinByCode(code); return; } toast(e.message === 'invalid invite' ? 'This invite has expired or does not exist' : e.message); } }
// A banned person can ask the community's admins to lift the ban. Shows an earlier answer instead of a second form while one is waiting.
async function appealDialog(communityId) {
  let mine = []; try { mine = (await api('GET', '/appeals')).appeals.filter((a) => a.communityId === communityId); } catch {}
  const last = mine[0];
  if (last?.status === 'pending') return toast('You are banned from this rune. Your appeal is waiting for review.');
  const content = last?.status === 'denied' ? el('p', { className: 'fine', textContent: 'Your last appeal was declined' + (last.note ? ': ' + last.note : '.') + ' You can appeal again after 7 days.' }) : undefined;
  const v = await ask('You are banned from this rune', [{ name: 'content', label: 'Why should the ban be lifted? Admins will read this.', max: 1000 }], { ok: 'Send appeal', cancel: 'Close', content });
  if (!v) return;
  try { await api('POST', `/communities/${communityId}/appeals`, { message: v.content }); toast('Appeal sent. Check back by trying the invite again.'); } catch (e) { toast(e.message); }
}
async function joinCommunity() { const v = await ask('Join a rune', [{ name: 'code', label: 'Invite link or code', max: 300, placeholder: 'https://… or a code' }], { ok: 'Join' }); if (v) await joinByCode(inviteCode(v.code)); }
async function copyText(text, done = 'Copied') { try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('Copy failed: select the text instead'); } }
async function discover() {
  const { facts, about, langName } = { ...(await part('front')), ...(await import('./front.js')) }, want = { q: '', topic: '', language: '' }, list = el('div', { 'aria-live': 'polite' }), rule = el('p', { className: 'fine' }); let timer, at = 0;
  const search = el('input', { type: 'search', placeholder: 'Search public runes', 'aria-label': 'Search public runes', oninput: () => { want.q = search.value; clearTimeout(timer); timer = setTimeout(fill, 250); } });
  const pickOne = (key, label, all) => el('select', { 'aria-label': label, hidden: true, onchange: (e) => { want[key] = e.target.value; fill(); } }, el('option', { value: '', textContent: all })), topic = pickOne('topic', 'Topic', 'All topics'), language = pickOne('language', 'Language', 'All languages');
  const offer = (box, values, name) => { if (box.options.length > 1 || !values.length) return; box.append(...values.map((v) => el('option', { value: v, textContent: name(v) }))); box.hidden = false; };
  async function fill() {
    const mine = ++at; let d; try { d = await api('GET', '/discover?' + new URLSearchParams(want)); } catch (e) { return toast(e.message); } if (mine !== at) return;
    rule.textContent = d.ranking; offer(topic, d.topics, (v) => v); offer(language, d.languages, langName);
    list.replaceChildren(...(d.communities.length ? d.communities.map((c) => item(el('span', {}, el('b', { textContent: c.name }), ...commBadge(c), ` · ${c.members} members · ${c.active} active this week`, c.description ? el('div', { className: 'fine', textContent: c.description }) : null, facts(c)),
      c.intro ? btn('About', async () => { closeDlg(); if (await ask(c.name, [], { needsOk: !c.joined, ok: 'Join', cancel: 'Back', content: about(c) }) && !c.joined) return join(c); discover(); }) : null, c.joined ? el('span', { textContent: 'Joined' }) : btn('Join', () => join(c), ''))) : [el('p', { textContent: want.q || want.topic || want.language ? 'Nothing found. Try another word or topic.' : 'No public runes yet. Owners can opt in from Manage.' })]));
  }
  async function join(c) { try { await api('POST', `/communities/${c.id}/join`); closeDlg(); S.chan = null; await refresh(); pick(c.id); } catch (e) { toast(e.message); } }
  await ask('Discover runes', [], { content: el('div', {}, el('div', { className: 'row finders' }, search, topic, language), list, rule), onOpen: fill });
}
$('#newChannel').onclick = async () => {
  if (S.mode === 'dm') {
    const names = await pickPeople('New message', 'Start'); if (!names) return;
    try { const d = await api('POST', '/dms', { usernames: names }); await refresh(); openDm(S.dms.find((x) => x.id === d.id)); } catch (e) { toast(e.message); }
  } else {
    const cats = S.cur.categories ?? [];
    const v = await ask('New channel', [{ name: 'name', label: 'Name', max: 64 }, { name: 'kind', label: 'Type', type: 'select', options: [['text', 'Text'], ['voice', 'Voice'], ['announce', 'Announcement (only admins post)'], ['forum', 'Forum (each post is a thread)'], ['stage', 'Stage (speakers and an audience)'], ['category', 'Category (a group of channels)']] }, ...(cats.length ? [{ name: 'categoryId', label: 'Category', type: 'select', options: [['', 'None'], ...cats.map((k) => [k.id, k.name])] }] : [])], { ok: 'Create' }); if (!v) return;
    try { if (v.kind === 'category') await api('POST', `/communities/${S.cur.id}/categories`, { name: v.name }); else await api('POST', `/communities/${S.cur.id}/channels`, { name: v.name, kind: v.kind, categoryId: v.categoryId || undefined }).then(async (made) => { await refresh(); const ch = S.cur?.channels.find((x) => x.id === made.id); if (ch && !isVoice(ch.kind)) await open(ch); }); } catch (e) { toast(e.message); }
  }
};
async function stranger(dm,act) { closeDlg(); try { await act(await api('GET','/users/'+encodeURIComponent(dmName(dm)))); } catch (e) { toast(e.message); } }
async function messageRequests() {
  async function decide(dm,action) {
    try {
      await api('PUT',`/dms/${dm.id}/request`,{action});
      await refresh(); closeDlg();
      if (action === 'accept') openDm(S.dms.find(d => d.id === dm.id));
      else messageRequests();
    } catch (e) { toast(e.message); }
  }
  const box = el('div',{},el('p',{className:'fine'},'These people are not your friends yet. They cannot send pictures or call you unless you accept. Only accept people you know. ',safetyLink('Staying safe')));
  for (const state of ['pending','hidden']) {
    const group = S.requests.filter(d => d.requestState === state);
    box.append(section((state === 'pending' ? 'New' : 'Hidden')+' ('+group.length+')'));
    for (const dm of group) box.append(item(dmName(dm),btn('Accept',() => decide(dm,'accept')),state === 'pending' ? btn('Hide',() => decide(dm,'hide')) : btn('Restore',() => decide(dm,'restore')),...(dm.kind === 'dm' ? [btn('Block',() => stranger(dm,blockUser)),btn('Report',() => stranger(dm,reportUser))] : [])));
  }
  await ask('Message requests',[],{content:box});
}
/** How many people are waiting for an answer: shown on Friends and on the Messages tab. */
async function loadAsks() { try { S.asks = (await api('GET', '/friends')).incoming.length; } catch { return; } updateTitle(); if (S.mode === 'dm') drawSidebar(); }
/** With `again` the open list is brought up to date where it is; it never comes back after it was closed. */
async function openFriends(again = false) {
  const old = again === true ? $('#friendsbox') : null, busy = $('#dlg').open; if (again === true && !(busy && old)) return;
  let d; try { d = await api('GET', '/friends'); S.asks = d.incoming.length; updateTitle(); if (S.mode === 'dm') drawSidebar(); } catch (e) { return toast(e.message); }
  if (old ? !$('#dlg').open || !old.isConnected : !busy && $('#dlg').open) return; // closed, or something else was opened meanwhile
  const act = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } openFriends(true); };
  const row = (u, ...acts) => item(el('span', { className: 'frow' }, avatar(u.username), el('span', { textContent: u.username + (u.online ? ' · online' : '') })), ...acts);
  const box = el('div', { id: 'friendsbox' },
    el('div', { className: 'row' }, btn('Add friend', async () => { closeDlg(); const v = await ask('Add friend', [{ name: 'username', label: 'Username', max: 32 }], { ok: 'Send request' }); if (!v) return openFriends(); const who = v.username.trim().replace(/^@/, ''), send = async () => { try { const r = await api('POST', '/friends', { username: who }); toast(r.status === 'accepted' ? 'You are now friends' : 'Request sent'); openFriends(); } catch (e) { if (e.data?.guest) return guestFirst(e, `add ${who} as a friend`, send); toast(e.status === 404 ? `Nobody here is called ${who}` : e.message); openFriends(); } }; await send(); }, 'btn')),
    d.incoming.length ? section(`Requests (${d.incoming.length})`) : null,
    ...d.incoming.map((u) => row(u, btn('Accept', act(() => api('POST', '/friends', { username: u.username }))), btn('Decline', act(() => api('DELETE', `/friends/${u.id}`))))),
    d.outgoing.length ? section('Sent') : null, ...d.outgoing.map((u) => row(u, btn('Cancel', act(() => api('DELETE', `/friends/${u.id}`))))),
    section(`Friends (${d.friends.length})`),
    ...(d.friends.length ? d.friends.map((u) => row(u, btn('Message', () => startDmWith(u.username)), btn('Remove', act(() => api('DELETE', `/friends/${u.id}`))))) : [el('p', { textContent: 'No friends yet. Add someone by their username, or press a name in a chat.' })]));
  const filter = el('input',{type:'search',placeholder:'Find a friend','aria-label':'Find a friend'});
  let scope = old?.view.scope() ?? 'All'; filter.value = old?.view.filter.value ?? '';
  const rows = [...box.querySelectorAll('.item')], users = [...d.incoming,...d.outgoing,...d.friends];
  const refreshList = () => rows.forEach((r,i) => {
    const pending = i < d.incoming.length+d.outgoing.length;
    r.hidden = !users[i].username.toLowerCase().includes(filter.value.toLowerCase()) ||
      (scope === 'Online' && (pending || !users[i].online)) || (scope === 'Pending' && !pending);
  });
  filter.oninput = refreshList;
  const tabs = el('div',{className:'row'}, ...['All','Online','Pending'].map(label => btn(label, () => {
    scope = label; for (const b of tabs.children) b.className = b.textContent === label ? 'btn' : 'ghost'; refreshList();
  }, label === scope ? 'btn' : 'ghost')));
  box.prepend(tabs,filter); box.view = { filter, scope: () => scope }; refreshList();
  if (old) { const typing = document.activeElement === old.view.filter, pos = filter.value.length && old.view.filter.selectionStart; old.replaceWith(box); if (typing) { filter.focus(); filter.setSelectionRange(pos, pos); } return; }
  await ask('Friends', [], { content: box, focus: onPhone.matches ? tabs.firstElementChild : undefined }); // no keyboard over the list on a phone
}
const dayOf = (t) => new Date(t).toLocaleDateString(undefined, { dateStyle: 'medium' });
// ---------- badges and getting verified ----------
/** The row of pins on a profile. Pressing one says what it is; on a computer the name also shows on hover. */
function badgeRow(list, og) {
  const ids = known(list); if (!ids.length) return null; const says = el('p', { className: 'bsays', role: 'status' });
  const row = el('div', { className: 'pins' }, ...ids.map((id) => { const b = el('button', { type: 'button', title: BADGES[id][0], 'aria-label': BADGES[id][0], 'aria-pressed': 'false', onclick: () => { const on = b.getAttribute('aria-pressed') !== 'true'; for (const x of row.children) x.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-pressed', String(on)); says.replaceChildren(...(on ? [el('b', { textContent: BADGES[id][0] }), ' ' + (id === 'og' && og ? `Number ${og} of the first 1,000 people on Converune.` : BADGES[id][1])] : [])); } }, pin(id)); return b; }));
  return el('div', {}, row, says);
}
async function allBadges() {
  let st; try { st = await api('GET', '/badges'); } catch (e) { return toast(e.message); } const mine = new Set(S.me.badges);
  const how = (id) => mine.has(id) ? 'You have this.' : id === 'og' && !st.og ? 'All 1,000 have been given.' : ['early-alpha', 'alpha', 'beta'].includes(id) && st.phase !== id ? (['early-alpha', 'alpha', 'beta'].indexOf(id) < ['early-alpha', 'alpha', 'beta'].indexOf(st.phase) ? 'This time is over.' : 'Comes later.') : BADGES[id][2];
  await ask('Badges', [], { content: el('div', {}, el('ul', { className: 'badgelist' }, ...Object.keys(BADGES).map((id) => el('li', { className: mine.has(id) ? 'got' : '' }, pin(id), el('span', {}, el('b', { textContent: BADGES[id][0] }), el('span', { textContent: BADGES[id][1] }), el('small', { textContent: how(id) }))))), mine.has('verified') ? null : btn('Get verified', () => { closeDlg(); getVerified(); }, 'btn')) });
}
const VERIFY_KINDS = [['', 'Choose one'], ['creator', 'I make videos, streams, music or art'], ['community', 'I run a rune'], ['project', 'I represent a project, team or business'], ['known', 'People often pretend to be me']];
async function getVerified(kept = {}) {
  let v; try { v = await api('GET', '/me/verification'); } catch (e) { return toast(e.message); }
  if (v.verified) return void await ask('You are verified', [], { content: el('div', { className: 'bigpin' }, pin('verified'), el('p', { textContent: 'The badge shows next to your name.' })) });
  if (v.request?.status === 'open') { if (await ask('Your application is waiting', [], { needsOk: true, ok: 'Withdraw it', cancel: 'Close', content: el('p', { textContent: `Sent on ${dayOf(v.request.at)}. Somebody reads every application, so it can take a few days. You will be told here${S.me.email ? ' and by email' : ''}.` }) })) { try { await api('DELETE', '/me/verification'); toast('Withdrawn'); } catch (e) { toast(e.message); } } return; }
  const intro = el('div', {}, el('p', { textContent: 'The badge means Converune checked that this account belongs to who it says. It does not mean somebody is safe to talk to or that Converune agrees with them.' }), v.request?.status === 'declined' && v.request.note ? el('p', { className: 'fine', textContent: 'Last time: ' + v.request.note }) : null);
  if (v.needs.length) return void await ask('Get verified', [], { content: el('div', {}, intro, el('p', {}, el('b', { textContent: 'Before you can apply:' })), el('ul', {}, ...v.needs.map((t) => el('li', { textContent: t })))) });
  const f = await ask('Get verified', [{ name: 'kind', label: 'What describes you best?', type: 'select', options: VERIFY_KINDS, value: kept.kind }, { name: 'links', label: 'Your own page (one to three links, with a space between)', placeholder: 'https://', max: 920, value: kept.links }, { name: 'body', label: 'Why should this account be verified?', max: 600, value: kept.body }], { ok: 'Apply', content: el('div', {}, el('p', {}, el('b', { textContent: 'Prove it is yours: ' }), `put your Converune name, ${S.me.username}, on one of those pages, for example in the description. You can remove it afterwards.`), el('p', { className: 'fine', textContent: 'Never send a photo of an ID, your address, your school or a password. Nobody at Converune will ask for them.' }), intro) });
  if (!f) return; if (!f.kind) { toast('Choose what describes you best'); return getVerified(f); }
  try { await api('POST', '/me/verification', { kind: f.kind, about: f.body, links: f.links.split(/\s+/).filter(Boolean) }); toast('Sent. Somebody will read it in the next few days.'); } catch (e) { toast(e.message); return getVerified(f); }
}
/** The owner asks for a badge for the whole community, sees how that is going, or gives it up. */
async function communityBadge(c, kept = {}) {
  let v; try { v = await api('GET', `/communities/${c.id}/badge`); } catch (e) { return toast(e.message); }
  if (v.request?.status === 'open') { if (await ask('Your application is waiting', [], { needsOk: true, ok: 'Withdraw it', cancel: 'Close', content: el('p', { textContent: `${c.name} applied on ${dayOf(v.request.at)} to ${v.request.kind === 'partner' ? 'become a partner' : 'be verified'}. Somebody reads every application, so it can take a few days.` }) })) { try { await api('DELETE', `/communities/${c.id}/badge`); toast('Withdrawn'); } catch (e) { toast(e.message); } } return; }
  const row = (id) => { const has = v.badge === id, needs = v.needs[id]; return el('li', { className: 'got' }, communityPin(id), el('span', {}, el('b', { textContent: COMMUNITY_BADGES[id][0] }), el('span', { textContent: COMMUNITY_BADGES[id][1] }),
    has ? el('small', { textContent: `${c.name} has this badge.` }) : needs.length ? el('small', {}, 'Before you can apply:', el('ul', {}, ...needs.map((t) => el('li', { textContent: t })))) : el('span', {}, btn(id === 'partner' ? 'Become a partner' : 'Get verified', () => { closeDlg(); apply(id); }, 'btn')))); };
  const apply = async (kind) => {
    const f = await ask(kind === 'partner' ? 'Become a partner' : 'Verify ' + c.name, [{ name: 'links', label: kind === 'partner' ? 'Links about you or the rune (optional, up to three)' : 'Your own page (one to three links, with a space between)', placeholder: 'https://', max: 920, required: kind !== 'partner', value: kept.links }, { name: 'body', label: kind === 'partner' ? 'What is your rune about, and how do you keep it friendly?' : 'Who or what is this the home of?', max: 600, value: kept.body }], { ok: 'Apply', content: el('div', {}, kind === 'partner' ? null : el('p', {}, el('b', { textContent: 'Prove it is yours: ' }), `put an invite to ${c.name} on one of those pages. You can remove it afterwards.`), el('p', { className: 'fine', textContent: 'Never send a photo of an ID, your address, your school or a password. Nobody at Converune will ask for them, or for money.' })) });
    if (!f) return; try { await api('POST', `/communities/${c.id}/badge`, { kind, about: f.body, links: (f.links ?? '').split(/\s+/).filter(Boolean) }); toast('Sent. Somebody will read it in the next few days.'); } catch (e) { toast(e.message); kept = f; return apply(kind); }
  };
  if (kept.kind) return apply(kept.kind);
  await ask('Rune badges', [], { content: el('div', {}, v.request?.status === 'declined' && v.request.note ? el('p', { className: 'fine', textContent: 'Last time: ' + v.request.note }) : null, el('ul', { className: 'badgelist' }, row('verified'), row('partner')),
    el('p', { className: 'fine', textContent: 'A rune has one badge at a time. Renaming it takes the badge off, and the badge goes when somebody else takes over.' }), v.badge && !c.official ? btn('Give up the badge', async () => { closeDlg(); if (await ask('Give up the badge?', [], { needsOk: true, ok: 'Give it up', content: el('p', { textContent: `${c.name} would have to apply again to get it back.` }) })) { try { await api('DELETE', `/communities/${c.id}/badge`); toast('The badge is gone'); await refresh(); } catch (e) { toast(e.message); } } }, 'danger') : null) });
}
/** Somebody's very first minutes here: tell them which of the first thousand they are. Once, and never on top of something else. */
async function ogWelcome() {
  if (!S.me.badges.includes('og')) return; let u; try { u = await api('GET', '/users/' + encodeURIComponent(S.me.username)); } catch { return; }
  if (!u.og || Date.now() - u.createdAt > 15 * 60_000) return;
  // Rules come first and take as long as they take. Whoever starts writing or calling meanwhile is left alone.
  const busy = () => $('#app').hidden || !S.chan || $('#dlg').open; let calm = 0; for (let i = 0; i < 1200 && calm < 4; i++) { calm = busy() ? 0 : calm + 1; await new Promise((r) => setTimeout(r, 250)); if ($('#text').value || S.voice || S.spoke) return toast(`You're OG #${u.og} of the first 1,000`, 6000); } if (calm < 4) return;
  await ask(`You're OG #${u.og}`, [], { cancel: 'Start chatting', content: el('div', { className: 'bigpin' }, pin('og'), el('p', { textContent: 'One of the first 1,000 people here. The badge is yours, and nobody can get one once they are gone.' }), btn('Share my OG card', () => { closeDlg(); ogCard(u); }, 'ghost')) });
}
/** The relics on a profile. On your own, tapping one puts it on or takes it off, and the ones you have not got say how. */
function relicRow(u, mine, again) {
  const got = new Map((u.relics ?? []).map((r) => [r.id, r.no])), ids = Object.keys(RELICS).filter((id) => got.has(id) || mine); if (!got.size && !mine) return null;
  return el('section', {}, el('h4', { textContent: 'Relics' }), el('div', { className: 'relics' }, ...ids.map((id) => {
    const [name, means, how] = RELICS[id], has = got.has(id), on = u.relic === id, swatch = el('span', { className: 'av', 'aria-hidden': 'true' }, ring(id));
    const b = el('button', { type: 'button', title: has ? means : how, disabled: !mine || !has }, swatch, el('span', {}, el('b', { textContent: has ? `${name} #${got.get(id)}` : name }), el('small', { textContent: !has ? how : mine ? (on ? 'Wearing. Tap to take off.' : 'Tap to wear.') : means })));
    b.setAttribute('aria-pressed', String(on));
    b.onclick = async () => { try { S.me.relic = (await api('PUT', '/me/relic', { relic: on ? null : id })).relic; closeDlg(); drawMe(); drawMembers(); render(); again(); } catch (e) { toast(e.message); } };
    return b;
  })));
}
/** Says so once when a relic has arrived since last time on this device. It only waits if a badge is being announced, so it never talks over anything later. */
function newRelics(badgeSaid) {
  const before = (recalled('relics', 'seen') ?? '').split(','), fresh = (S.me.relics ?? []).filter((r) => !before.includes(r.id)); if (!fresh.length) return;
  remember('relics', 'seen', S.me.relics.map((r) => r.id).join(','));
  setTimeout(() => toast(`New relic: ${fresh.map((r) => `${RELICS[r.id][0]} #${r.no}`).join(', ')}. See it on your profile.`, 7000), badgeSaid ? 5000 : 0);
}
/** Saving a rune's name and description. A badge was given to the old name, so a new one costs the badge, and only if the owner says so. */
async function renameRune(c, v) {
  try { await api('PATCH', `/communities/${c.id}`, v); } catch (e) {
    if (!e.data?.badge || c.role !== 'owner' || c.official) return toast(e.message);
    if (!await ask('Rename and lose the badge?', [], { needsOk: true, ok: 'Rename', content: el('p', { textContent: 'The badge was given to the old name. Renaming takes it off, and you can apply for it again afterwards.' }) })) return;
    try { await api('PATCH', `/communities/${c.id}`, { ...v, dropBadge: true }); } catch (x) { toast(x.message); }
  }
}
/** Says so once when a badge has arrived since last time on this device. */
function newBadges() {
  const now = known(S.me.badges), before = recalled('badges', 'seen'); remember('badges', 'seen', now.join(',') || '-'); if (before === null) return void ogWelcome();
  const fresh = now.filter((id) => !before.split(',').includes(id)); if (fresh.length) toast(`New badge${fresh.length > 1 ? 's' : ''}: ${fresh.map((id) => BADGES[id][0]).join(', ')}`);
  return !!fresh.length;
}
async function showProfile(username, anchor = null) {
  const here = S.mode === 'community' && S.cur ? '?community=' + S.cur.id : '';
  let u; try { u = await api('GET', `/users/${encodeURIComponent(username)}${here}`); } catch (e) { return toast(e.message); }
  if (u.avatar) avatars.set(u.username, { ...avatars.get(u.username), id: u.id, ver: u.avatar });
  setWorn(u.username, u.relic);
  const mine = u.id === S.me.id, name = u.displayName || u.username, again = () => showProfile(username, anchor), then = (fn) => async () => { closeDlg(); await fn(); };
  const banner = el('div', { className: 'pbanner' }); if (u.banner) api('GET', `/users/${u.id}/image?kind=banner`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('x')))).then((b) => banner.prepend(el('img', { src: URL.createObjectURL(b), alt: '' })), () => {});
  const round = (ic, label, onclick) => { const b = el('button', { type: 'button', title: label, 'aria-label': label, onclick }); b.append(icon(ic)); return b; };
  const setRoles = async () => {
    const { roles } = await api('GET', `/communities/${S.cur.id}/roles`), mem = roster.list.find((x) => x.id === u.id); if (!roles.length) return toast('Create a role first in Manage rune');
    const v = await ask('Roles: ' + u.username, [], { ok: 'Save', needsOk: true, content: el('fieldset', {}, ...roles.map((ro) => el('label', { className: 'chk' }, el('input', { type: 'checkbox', name: 'r_' + ro.id, checked: !!mem?.roleIds?.includes(ro.id) }), ' ' + ro.name))) });
    if (v) try { await api('PUT', `/communities/${S.cur.id}/members/${u.id}/roles`, { roles: roles.filter((ro) => v['r_' + ro.id] === 'on').map((ro) => ro.id) }); refreshMembersSoon(true); toast('Roles updated'); } catch (e) { toast(e.message); }
  };
  const canRole = here && isAdminRole(S.cur.role) && !u.bot, tools = el('div', { className: 'ptools' });
  if (!u.bot || mine) tools.append(round('more', 'More', (e) => { const from = anchor ?? e.currentTarget; closeDlg(); menu(name, el('div', {}, el('div', { className: 'row' }, btn('Copy username', () => { closeDlg(); copyText(u.username); }), canRole ? btn('Manage roles', then(setRoles)) : null, u.friend === 'yes' ? btn('Remove friend', then(async () => { try { await api('DELETE', '/friends/' + u.id); toast('Removed'); } catch (x) { toast(x.message); } })) : null), mine ? null : el('div', { className: 'row' }, S.blocked.has(u.id) ? btn('Unblock', then(async () => { try { await api('DELETE', '/blocks/' + u.id); await loadBlocks(); await refresh(); toast('Unblocked ' + u.username); } catch (e) { toast(e.message); } })) : btn('Block', then(() => blockUser(u)), 'danger'), btn('Report', then(() => reportUser(u)), 'danger'))), from); }));
  tools.append(round('close', 'Close', closeDlg));
  const befriend = async () => { try { const r = await api('POST', '/friends', { username: u.username }); toast(r.status === 'accepted' ? 'You are now friends' : 'Friend request sent'); again(); } catch (e) { guestFirst(e, `add ${name} as a friend`, befriend); } };
  const acts = mine ? [btn('Edit profile', then(editProfile), 'btn'), u.og ? btn('Share my OG card', then(() => ogCard(u)), 'ghost') : null, btn('Settings', then(() => $('#settings').click()), 'ghost')] : u.bot ? [] : [btn('Message', () => startDmWith(u.username), 'btn'), u.friend === 'yes' ? null : u.friend === 'asked' ? el('button', { type: 'button', className: 'ghost', disabled: true, textContent: 'Request sent' }) : btn(u.friend === 'asks' ? 'Accept friend' : 'Add friend', befriend)];
  let noteBox = null;
  if (!mine) {
    const note = el('textarea', { rows: 1, maxLength: 500, placeholder: 'Add a note only you can see', 'aria-label': 'Private note about ' + u.username, disabled: true }); let saved = ''; const grow = () => { note.rows = Math.min(5, note.value.split('\n').length + Math.floor(note.value.length / 42)); };
    api('GET', `/users/${u.id}/note`).then((r) => { note.value = saved = r.note; note.disabled = false; grow(); }, () => {}); note.oninput = grow;
    note.onchange = async () => { if (note.value.trim() === saved) return; try { saved = (await api('PUT', `/users/${u.id}/note`, { note: note.value.trim() })).note; toast('Note saved'); } catch (e) { toast(e.message); } };
    noteBox = el('label', { className: 'pnote' }, el('h4', { textContent: 'Note' }), note);
  }
  const part = (title, ...kids) => el('section', {}, el('h4', { textContent: title }), ...kids), date = (label, t, mark) => el('div', {}, mark, el('span', {}, el('dt', { textContent: label }), el('dd', { textContent: dayOf(t), title: new Date(t).toLocaleString() })));
  const head = avatar(u.username); head.append(el('i', { className: 'pdot ' + (u.online ? u.mode === 'online' ? 'on' : u.mode : ''), role: 'img', 'aria-label': u.online ? ({ idle: 'Idle', dnd: 'Do not disturb' })[u.mode] ?? 'Online' : 'Offline' }));
  const card = el('div', { className: 'pcard' }, banner, tools, el('div', { className: 'phead' }, head, u.status ? el('p', { className: 'pstatus', textContent: u.status }) : null),
    el('div', { className: 'pname' }, el('b', {}, name, ...badgeEls(u.badges), u.bot ? el('span', { className: 'rtag', textContent: 'BOT' }) : null), el('p', {}, '@' + u.username, u.pronouns ? el('span', { textContent: u.pronouns }) : null)), badgeRow(u.badges, u.og), relicRow(u, mine, again), acts.length ? el('div', { className: 'pacts' }, ...acts) : null,
    el('div', { className: 'pbody' }, u.bio ? part('About me', el('p', { className: 'pbio', textContent: u.bio })) : mine ? part('About me', el('p', { className: 'pbio fine', textContent: 'Nothing here yet. Tell people what you are into.' })) : null,
      part('Member since', el('dl', { className: 'psince' }, date('Converune', u.createdAt, el('img', { src: BASE + '/assets/brand/icon-48.png', alt: '', width: 22, height: 22 })), u.joined ? date(u.joined.name === 'Converune' ? 'This rune' : u.joined.name, u.joined.at, el('span', { className: 'cini', textContent: initials(u.joined.name) })) : null)),
      u.roles.length || canRole ? part('Roles', el('div', { className: 'proles' }, ...u.roles.map((r) => { const s = el('span', {}, el('i'), (r.icon ? r.icon + ' ' : '') + r.name); if (r.color) s.style.setProperty('--role', r.color); return s; }), canRole ? el('button', { type: 'button', textContent: '+', title: 'Manage roles', 'aria-label': 'Manage roles', onclick: then(setRoles) }) : null)) : null,
      u.both.filter((n) => n !== u.joined?.name).length ? part('You are both in', el('p', { className: 'pbio', textContent: u.both.filter((n) => n !== u.joined?.name).join(', ') })) : null, noteBox));
  card.style.setProperty('--vc', u.colors?.[0] ?? voiceOf(u.username)); if (u.colors) { card.style.setProperty('--pb', u.colors[1]); card.classList.add('themed'); }
  const place = anchor ? popFrom(anchor, true) : null;
  await ask(name, [], { content: card, focus: card.querySelector('.pacts button') && Date.now() - lastPointer.t > 1500 ? card.querySelector('.pacts button') : (card.tabIndex = -1, card), onOpen: place ?? undefined });
}
/** What your files take up, the biggest first, with a way to make room. */
async function myFiles() {
  if ($('#dlg').open) closeDlg(); const box = el('div', { className: 'myfiles' });
  async function fill() {
    const d = await api('GET', '/me/files'), part = Math.min(100, d.used / d.limit * 100), bar = el('i'); bar.style.setProperty('width', part + '%');
    box.replaceChildren(el('p', { textContent: `${bytes(d.used)} of ${bytes(d.limit)} used` }), el('div', { className: 'usage' + (part > 90 ? ' full' : ''), role: 'img', 'aria-label': Math.round(part) + '% used' }, bar),
      el('p', { className: 'fine', textContent: d.files.length ? 'Deleting one deletes the message it was sent with, for everyone.' : 'Files you send show up here.' }),
      ...d.files.map((f) => { const kind = f.name === 'encrypted' ? 'Encrypted file' : f.name; return item(el('span', {}, el('b', { textContent: bytes(f.size) }), ' ' + kind, el('div', { className: 'fine', textContent: `${placeName(f.channelId) ?? 'a chat'}, ${new Date(f.createdAt).toLocaleDateString()}` })),
        btn('Show', () => { closeDlg(); navigate(f.channelId, f.messageId); }), btn('Delete', async (e) => { const b = e.target; if (b.dataset.sure) { b.disabled = true; try { await api('DELETE', `/messages/${f.messageId}`); await fill(); } catch (x) { toast(x.message); b.disabled = false; } } else { b.dataset.sure = '1'; b.textContent = 'Really delete?'; } }, 'danger')); }));
  }
  await ask('Your files', [], { content: box, onOpen: () => fill().catch((e) => toast(e.message)) });
}
/** Everything people see about you, in one place. */
async function editProfile() {
  const mine = (await api('GET', '/users/' + encodeURIComponent(S.me.username)).catch(() => ({}))).colors, here = S.mode === 'community' && S.cur ? S.cur : null;
  const own = el('input', { type: 'checkbox', name: 'own', checked: !!mine });
  const pics = el('div', { className: 'row' }, btn('Change picture', () => pickImage('avatar')), here ? btn('Picture just for ' + here.name, () => pickImage('rune')) : null, here ? btn('Use my usual one here', async () => { try { await api('DELETE', `/communities/${here.id}/me/image`); toast('Your usual picture is back'); refreshMembersSoon(true); } catch (e) { toast(e.message); } }) : null, btn('Change banner', () => pickImage('banner')), btn('Remove both', async () => { try { await api('DELETE', '/me/image?kind=avatar'); await api('DELETE', '/me/image?kind=banner'); toast('Removed'); } catch (e) { toast(e.message); } }));
  const v = await ask('Edit profile', [{ name: 'displayName', label: 'Display name', value: S.me.displayName ?? '', required: false, max: 40 }, { name: 'pronouns', label: 'Pronouns', value: S.me.pronouns ?? '', required: false, max: 40 }, { name: 'body', label: 'About me', value: S.me.bio ?? '', max: 300, required: false }, { name: 'c1', label: 'Profile colour', type: 'color', value: mine?.[0] ?? '#5b86ff' }, { name: 'c2', label: 'Second colour', type: 'color', value: mine?.[1] ?? '#3ddc97' }], { ok: 'Save', content: el('div', {}, el('label', { className: 'chk' }, own, ' Use these two colours on my profile'), pics) }); if (!v) return;
  try { await api('PUT', '/me/colors', { colors: v.own === 'on' ? [v.c1, v.c2] : null }); Object.assign(S.me, await api('PUT', '/me/profile', { displayName: v.displayName, pronouns: v.pronouns, bio: v.body })); toast('Profile saved'); showProfile(S.me.username); } catch (e) { toast(e.message); }
}
/** A picture to post somewhere: your number among the first 1,000 and your rune. Your name is on it only if you tick the box. */
async function ogCard(u, named = false) {
  const W = 1080, H = 1350, cv = el('canvas', { width: W, height: H, className: 'ogcard', role: 'img', 'aria-label': `Card that says: I am number ${u.og} of the first 1,000 people on Converune${named ? ', with the name @' + u.username : ''}` }), x = cv.getContext('2d'), css = getComputedStyle(document.documentElement), color = getComputedStyle($('#meav .av') ?? document.body).backgroundColor;
  const picture = (node, size) => new Promise((ok, no) => { const n = node.cloneNode(true); n.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); n.setAttribute('width', size); n.setAttribute('height', size); const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(n)); });
  await document.fonts?.ready; const font = (px, w = 800) => `${w} ${px}px ${css.getPropertyValue('--display') || 'sans-serif'}`;
  const sky = x.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#061B2B'); sky.addColorStop(.55, '#0A3B33'); sky.addColorStop(1, '#04110F'); x.fillStyle = sky; x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'screen'; let seed = u.og * 97; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; // every number gets its own sky
  for (let k = 0; k < 5; k++) { const y0 = 220 + rnd() * 420, hue = ['#3DF5A5', '#38C9E8', '#8B7BFF', '#5CF2B8', '#FFB46B'][Math.floor(rnd() * 5)], a = 60 + rnd() * 110, f = .003 + rnd() * .004, ph = rnd() * 7; for (let i = 0; i <= W; i += 6) { const y = y0 + Math.sin(i * f + ph) * a, g = x.createLinearGradient(0, y - 260, 0, y + 60); g.addColorStop(0, 'transparent'); g.addColorStop(.75, hue + '2E'); g.addColorStop(1, 'transparent'); x.fillStyle = g; x.fillRect(i, y - 260, 6, 320); } }
  x.globalCompositeOperation = 'source-over'; x.fillStyle = '#fff'; for (let i = 0; i < 90; i++) { x.globalAlpha = .2 + rnd() * .6; x.fillRect(rnd() * W, rnd() * 620, 3, 3); } x.globalAlpha = 1;
  x.fillStyle = '#03110E'; x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= W; i += 36) { const t = 1120 - Math.abs(Math.sin(i * .02 + u.og)) * 70; x.lineTo(i, t + 60); x.lineTo(i + 18, t - rnd() * 60); x.lineTo(i + 36, t + 60); } x.lineTo(W, H); x.fill();
  try { x.drawImage(await picture(pin('og'), 330), W / 2 - 165, 150, 330, 330); } catch { /* the words are enough */ }
  x.textAlign = 'center'; x.fillStyle = '#EAFBF4'; x.font = font(64, 700); x.fillText("I'm OG", W / 2, 590); x.font = font(300, 900); x.fillStyle = '#FFE28A'; x.fillText('#' + u.og, W / 2, 860); x.fillStyle = '#EAFBF4'; x.font = font(54, 700); x.fillText('of the first 1,000 on Converune', W / 2, 960);
  if (named) { x.fillStyle = '#FFE28A'; x.font = font(52, 700); x.fillText('@' + u.username, W / 2, 1046, W - 80); }
  x.font = '600 40px system-ui,sans-serif'; x.fillStyle = '#9FD8C4'; x.fillText(location.host + BASE, W / 2, 1270);
  const file = await new Promise((ok) => cv.toBlob((b) => ok(new File([b], `converune-og-${u.og}.png`, { type: 'image/png' })), 'image/png')), words = `I'm OG #${u.og} of the first 1,000 people on Converune. Get your number before they run out: ${location.origin}${BASE}/`;
  const canShare = navigator.canShare?.({ files: [file] }), href = URL.createObjectURL(file);
  const tick = el('input', { type: 'checkbox', checked: named, onchange: () => { closeDlg(); ogCard(u, tick.checked); } });
  await ask('Your OG card', [], { content: el('div', { className: 'ogbox' }, cv, el('label', { className: 'chk ogname' }, tick, ' Show my username'), el('p', { className: 'fine', textContent: named ? 'Your username is on it, so people who see it can find you.' : 'Your name is not on it, so it is safe to post.' }), el('div', { className: 'row' }, canShare ? btn('Share', () => navigator.share({ files: [file], text: words }).catch(() => {}), 'btn') : null, el('a', { className: canShare ? 'ghost linkbtn' : 'btn linkbtn', href, download: file.name, textContent: 'Save picture' }), btn('Copy words', () => copyText(words)))) }); URL.revokeObjectURL(href);
}
function pickImage(kind) {
  const f = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp' });
  f.onchange = async () => {
    const file = f.files[0]; if (!file) return;
    try { const small = await preparePicture(file, kind === 'banner' ? 1_000_000 : 500_000, kind === 'banner' ? 1600 : 640); const r = await api('PUT', kind === 'rune' ? `/communities/${S.cur.id}/me/image` : `/me/image?kind=${kind}`, small); if (kind === 'rune') { toast('That is your picture in this rune'); refreshMembersSoon(true); return; } if (kind === 'avatar') { avatars.set(S.me.username, { id: S.me.id, ver: r.updatedAt }); drawMe(); drawMembers(); render(); } toast(kind === 'avatar' ? 'Avatar updated' : 'Banner updated'); } catch (e) { toast(e.message); }
  };
  f.click();
}
async function startDmWith(username) { try { const d = await api('POST', '/dms', { usernames: [username] }); closeDlg(); await refresh(); openDm(S.dms.find((x) => x.id === d.id)); } catch (e) { guestFirst(e, 'message ' + username, () => startDmWith(username)); } }

$('#people').onclick = async () => {
  const id = S.cur?.id ?? S.chan?.dmId; if (!id) return;
  const canMod = S.mode === 'community' && isAdminRole(S.cur?.role), isOwner = S.cur?.role === 'owner';
  const box = el('div'), verBox = el('div');
  const community = S.mode === 'community', dm = S.dms.find(d => d.id === id);
  if ((community ? S.cur?.e2ee : dm?.e2ee) && S.e2ee) {
    const path = '/e2ee/'+id+'/recovery';
    const run = async fn => {
      try { await fn(); await refresh(); toast('Updated. Compare the safety codes in People.'); }
      catch(e) { toast(e.message); }
    };
    const link = async friend => {
      closeDlg();
      const v = await ask(friend ? 'Add a friend to this group' : 'Link my other device',
        [{name:'target',label:friend ? 'Friend username' : 'Device ID from Settings on your other device',max:64}],
        {ok:'Add',content:el('p',{textContent:'Only add a device or friend you trust. They can read future messages and see past message metadata. Everyone should compare safety codes again.'})});
      if (v) await run(() => friend ? S.e2ee.addToDm(id,v.target.trim()) : S.e2ee.changeDevice(id,community,'link',v.target.trim(),S.me.username));
    };
    const have = await S.e2ee.hasGroup(id);
    const {requests} = await api('GET',path).catch(() => ({requests:[]}));
    if (have) {
      verBox.append(el('div',{className:'row'},
        btn('Link my other device',() => link(false)),
        !community && dm?.kind === 'group' && dm.owner ? btn('Add a friend',() => link(true)) : null));
      for (const device of await S.e2ee.linkedDevices(id)) {
        if (device === S.e2ee.deviceId) continue;
        verBox.append(item(el('code',{className:'blk',textContent:device}),btn('Remove device',async () => {
          const v = await ask('Remove device from this conversation?',[],{needsOk:true,ok:'Remove',content:el('p',{textContent:'This removes '+device+' from future encryption here. It retains old history and account access. Sign out lost sessions in Settings too.'})});
          if (v) await run(() => S.e2ee.changeDevice(id,community,'remove',device));
        },'danger')));
      }
      for (const r of requests.filter(r => r.id !== S.me.id)) {
        verBox.append(item('Recovery for '+r.username,btn('Review request',async () => {
          const v = await ask('Replace all devices for '+r.username+'?', [{name:'check',label:'Enter the full device ID they gave you independently',max:64}],
            {ok:'Approve replacement',content:el('p',{textContent:'Verify this person by another trusted channel first. All of their previous devices will lose access to future messages in this conversation.'})});
          if (!v) return;
          if (v.check.trim() !== r.device) return toast('Device ID mismatch. No changes made.');
          await run(() => S.e2ee.changeDevice(id,community,'recover',r.device,r.username,r.id));
        })));
      }
    } else {
      verBox.append(section('Lost access to this conversation?'),
        el('p',{textContent:'If you still have another trusted device, link this device from People there. Otherwise request a replacement. Give this ID privately to your chat partner, group owner or rune administrator. Requests expire in ten minutes.'}),
        el('code',{className:'blk',textContent:S.e2ee.deviceId}),
        btn('Request device replacement',async () => {
          const fields = isOwner || (dm?.owner && dm.kind === 'group') ? [{name:'reviewer',label:'Trusted member username to review this request',max:32}] : [];
          const v = await ask('Replace all your devices here?',fields,{needsOk:true,ok:'Request',content:el('p',{textContent:'After approval only this device will decrypt future messages. Old messages require a separate backup.'})});
          if (!v) return;
          try { await api('POST',path,{device:S.e2ee.deviceId,reviewer:v.reviewer?.trim()}); toast('Request sent. Ask your reviewer to open People.'); } catch(e) { toast(e.message); }
        }));
    }
    if (requests.some(r => r.id === S.me.id)) verBox.append(btn('Cancel device replacement',async () => {
      try { await api('DELETE',path); closeDlg(); toast('Request canceled'); } catch(e) { toast(e.message); }
    }));
  }
  if (S.mode === 'dm' && S.chan?.e2ee && S.e2ee) S.e2ee.fingerprint(S.chan.dmId).then((fp) => verBox.append(el('h3', { textContent: 'Verify encryption' }), el('p', { className: 'fine', textContent: 'Everyone in this conversation should see the same code. Compare it in person or over a call you trust; if it differs, someone is not who they appear to be.' }), el('code', { className: 'blk', textContent: fp }))).catch(() => verBox.append(el('p', { className: 'fine', textContent: 'No encryption code is available on this device.' })));
  if (S.mode === 'community' && S.cur?.e2ee && S.e2ee) S.e2ee.memberCodes(S.cur.id).then((codes) => { verBox.append(el('h3', { textContent: 'Verify encryption' }), el('p', { className: 'fine', textContent: 'Each person has a code for their keys. Compare yours with theirs in person or on a call you trust. If a code ever differs, they are not who they appear to be. Codes change when someone adds a new device.' }), ...[...codes].map(([u, c]) => el('div', { className: 'fine' }, `${S.names.get(u) ?? u}: `, el('code', { textContent: c }))), ); }).catch(() => {});
  const sure = async (title, says, ok, go) => { // one slip of a thumb must not throw anybody out
    if (await ask(title, [], { needsOk: true, ok, cancel: 'Keep them', content: el('p', { textContent: says }) })) try { await go(); } catch (e) { toast(e.message); }
    $('#people').click();
  };
  async function fill() {
    const members = await fetchMembers(id);
    box.replaceChildren(el('p', { className: 'fine', textContent: `${members.filter((m) => m.online).length} of ${members.length} online` }), ...members.map((m) => {
      const mine = m.id === S.me.id, lower = ({ member: 1, admin: 2, owner: 3 })[m.role] < ({ member: 1, admin: 2, owner: 3 })[S.cur?.role ?? 'member'];
      const timed = m.timeoutUntil && m.timeoutUntil > Date.now();
      return item(el('span', {}, el('span', { className: 'dot' + (m.online ? ' on' : ''), 'aria-label': m.online ? 'online' : 'offline' }), el('b', { textContent: m.username }), m.bot ? ' [bot]' : '', ` · ${m.role}`, timed ? ' · timed out' : '', m.status ? el('div', { className: 'fine', textContent: m.status }) : null, S.mode === 'community' ? el('div', { className: 'fine', textContent: `Joined ${dayOf(m.joinedAt)} · account made ${dayOf(m.createdAt)}` }) : null),
        !mine && !m.bot ? btn('Message', () => startDmWith(m.username)) : null,
        canMod && !mine && lower ? btn(timed ? 'Lift timeout' : 'Timeout 10m', async () => { await api('POST', `/communities/${id}/members/${m.id}/timeout`, { minutes: timed ? 0 : 10 }).catch((e) => toast(e.message)); fill(); }) : null,
        canMod && !mine && lower ? btn('Kick', () => sure(`Kick ${m.username}?`, 'They leave the rune now, and can come back with an invite.', 'Kick', () => api('DELETE', `/communities/${id}/members/${m.id}`))) : null,
        canMod && !mine && lower ? btn('Ban', () => sure(`Ban ${m.username}?`, 'They leave the rune now and cannot come back unless an admin accepts their appeal.', 'Ban', () => api('POST', `/communities/${id}/members/${m.id}/ban`, {})), 'danger') : null,
        isOwner && !mine && m.role !== 'owner' && !m.bot ? btn(m.role === 'admin' ? 'Make member' : 'Make admin', async () => { await api('POST', `/communities/${id}/members/${m.id}/role`, { role: m.role === 'admin' ? 'member' : 'admin' }).catch((e) => toast(e.message)); fill(); }) : null);
    }));
  }
  await ask('People', [], { content: el('div', {}, verBox, box), onOpen: fill });
};
function auditList(entries) {
  const search = el('input',{type:'search',placeholder:'Filter by action, person or date','aria-label':'Filter moderation log'});
  const rows = entries.map(e => el('p',{className:'fine',textContent:[new Date(e.created_at).toLocaleString(), e.actor ?? S.names.get(e.actor_id) ?? 'unknown',e.action,S.names.get(e.target) ?? e.target?.slice(0,8),e.detail].filter(Boolean).join(' · ')}));
  search.oninput = () => { for (const row of rows) row.hidden = !row.textContent.toLowerCase().includes(search.value.toLowerCase()); };
  return el('div',{},section('Moderation log'),search,el('div',{className:'auditList'},...rows));
}
$('#manage').onclick = async () => {
  const c = S.cur; if (!c) return;
  const admin = isAdminRole(c.role), owner = c.role === 'owner';
  const box = el('div', { className: 'manage' }), first = ['Rune', 'Rune artwork', 'Invite people', 'Roles'];
  box.append = (...parts) => Element.prototype.append.apply(box, parts.filter((x) => x !== null && x !== undefined && x !== false)); // a part that is left out must not show up as the word "null"
  /** What an owner looks for first comes first, and buttons that belong together stand in a row. */
  function tidy() {
    const groups = []; for (const x of [...box.children]) { if (x.tagName === 'H3' || !groups.length) groups.push([]); groups.at(-1).push(x); }
    const rank = (g) => { const i = first.indexOf(g[0].textContent.replace(/ \(.*/, '')); return i < 0 ? first.length : i; };
    for (const g of groups.sort((a, b) => rank(a) - rank(b))) { let row = null; for (const x of g) { if (x.tagName !== 'BUTTON') { row = null; box.append(x); } else { if (!row) box.append(row = el('div', { className: 'row' })); row.append(x); } } }
  }
  async function fill() {
    box.replaceChildren();
    { const { emojis } = await api('GET', `/communities/${c.id}/emojis`).catch(() => ({ emojis: [] }));
      box.append(section(`Custom emoji (${emojis.length}/50)`), el('p', { className: 'fine', textContent: 'Type :name: in a message to use one. Emoji are PNG, GIF or WebP up to 256 KB and are stored on the server, so everyone in the rune can see them even if messages are encrypted.' }),
        ...emojis.map((e) => item(el('span', { className: 'emorow' }, emojiImg(e.name, e.id), ' :' + e.name + ':'), admin ? btn('Remove', async () => { try { await api('DELETE', `/emojis/${e.id}`); } catch (x) { toast(x.message); } fill(); }, 'danger') : null)),
        admin ? btn('Add emoji', () => { const f = el('input', { type: 'file', accept: 'image/png,image/gif,image/webp' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const name = file.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32); const v = await ask('Emoji name', [{ name: 'name', label: 'Name (letters, numbers, underscores)', value: name, max: 32 }], { ok: 'Add' }); if (!v) return; const r = await api('POST', `/communities/${c.id}/emojis?name=${encodeURIComponent(v.name)}`, file).catch((x) => (toast(x.message), null)); if (r) { toast('Emoji added'); } $('#manage').click(); }; f.click(); }) : null); }
    if (!admin && hasPerm('manage_sounds')) {
      const { sounds } = await api('GET',`/communities/${c.id}/sounds`);
      box.append(section('Soundboard • stored on the server'),
          ...sounds.map((x) => item(el('span', { textContent: '🔊 ' + x.name }), btn('Remove', async () => { try { await api('DELETE', `/sounds/${x.id}`); fill(); } catch (e) { toast(e.message); } }, 'danger'))),
          btn('Add sound', () => { const f = el('input', { type: 'file', accept: 'audio/mpeg,audio/ogg,audio/wav,audio/webm,audio/mp4,audio/x-m4a' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const v = await ask('Sound name', [{ name: 'name', label: 'Name (letters, numbers, underscore)', max: 32 }], { ok: 'Add' }); if (!v) return; try { await api('POST', `/communities/${c.id}/sounds?name=${encodeURIComponent(v.name)}`, file); toast('Sound added'); } catch (e) { toast(e.message); } }; f.click(); })); }
    if (!admin && hasPerm('view_audit')) {
      const {entries} = await api('GET',`/communities/${c.id}/audit`);
      box.append(auditList(entries));
    }
    if (admin) {
      const { roles, perms } = await api('GET', `/communities/${c.id}/roles`).catch(() => ({ roles: [], perms: [] }));
      async function reorder(index,step) {
        const ids = roles.map(r => r.id);
        const [selected] = ids.splice(index,1); ids.splice(index+step,0,selected);
        try { await api('PUT',`/communities/${c.id}/role-order`,{ids}); await fill(); }
        catch(e) { toast(e.message); }
      }
      const roleForm = async (ro) => {
        closeDlg();
        const boxes = perms.map((p) => el('label', { className: 'chk' }, el('input', { type: 'checkbox', name: 'perm_' + p, checked: !!ro?.perms.includes(p) }), ' ' + p.replace('_', ' ')));
        const pick = el('label', { className: 'chk' }, el('input', { type: 'checkbox', name: 'selfAssign', checked: !!ro?.selfAssign }), ' Members can pick this role themselves (when they join, or later from the rune menu). A pickable role cannot grant permissions.');
        const v = await ask(ro ? 'Edit role' : 'New role', [{ name: 'name', label: 'Name', value: ro?.name ?? '', max: 32 }, { name: 'color', label: 'Colour', type: 'color', value: ro?.color || '#5b86ff' }, { name: 'icon', label: 'Icon (one emoji, shown by their name)', value: ro?.icon ?? '', max: 16, required: false }], { ok: 'Save', content: el('div', {}, pick, el('fieldset', {}, el('legend', { textContent: 'Permissions (owners and admins always have all of them)' }), ...boxes)) });
        if (!v) return;
        const body = { name: v.name, color: v.color, icon: v.icon.trim(), perms: perms.filter((p) => v['perm_' + p] === 'on'), selfAssign: v.selfAssign === 'on' };
        if (body.selfAssign && body.perms.length) { toast('A role members can pick cannot grant permissions. Untick the permissions or the pick option.'); return; }
        try { await (ro ? api('PATCH', `/roles/${ro.id}`, body) : api('POST', `/communities/${c.id}/roles`, body)); } catch (e) { toast(e.message); }
      };
      box.append(section(`Roles (${roles.length}/25)`), el('p', { className: 'fine', textContent: 'Order from highest to lowest. Moderators with custom roles can act only on lower ranks. Assign roles from a profile.' }),
        ...roles.map((ro,i) => item(el('span', {}, el('i', { className: 'swatch' }), ' ' + (ro.icon ? ro.icon + ' ' : '') + ro.name + (ro.perms.length ? ' · ' + ro.perms.join(', ') : ''), ro.selfAssign ? el('span', { className: 'rtag', textContent: 'members pick' }) : null), i>0 && btn('Move up',()=>reorder(i,-1)), i<roles.length-1 && btn('Move down',()=>reorder(i,1)), btn('Edit', () => roleForm(ro)), btn('Delete', async () => { try { await api('DELETE', `/roles/${ro.id}`); fill(); } catch (e) { toast(e.message); } }, 'danger'))),
        btn('New role', () => roleForm(null)), hasPerm('manage_channels') ? btn('View as…', () => { closeDlg(); access('viewAs').catch((e) => toast(e.message)); }) : null);
      box.append(section('Many at once'), el('p', { className: 'fine', textContent: 'Change many people or channels in one go. You see what will happen first, and most changes can be undone for a week.' }), ...[['People…', 'people'], ['Channels…', 'channels'], ['Recent changes', 'recent']].map(([t, f]) => btn(t, async () => { closeDlg(); (await part('bulk'))[f]().catch((e) => toast(e.message)); })));
      for (const sw of box.querySelectorAll('.swatch')) { const ro = roles[[...box.querySelectorAll('.swatch')].indexOf(sw)]; if (ro?.color) sw.style.setProperty('background', ro.color); }
      { const { appeals } = await api('GET', `/communities/${c.id}/appeals`).catch(() => ({ appeals: [] }));
        const decide = async (a, action) => {
          let note;
          if (action === 'deny') { closeDlg(); const v = await ask('Decline appeal', [{ name: 'note', label: 'Note to ' + a.username + ' (optional)', max: 500, required: false }], { ok: 'Decline' }); if (!v) return; note = v.note || undefined; }
          try { await api('POST', `/appeals/${a.id}/resolve`, { action, note }); toast(action === 'accept' ? a.username + ' is unbanned' : 'Appeal declined'); } catch (e) { toast(e.message); }
          if (action === 'accept') fill();
        };
        box.append(section(`Ban appeals (${appeals.length})`), ...(appeals.length ? appeals.map((a) => item(el('span', {}, el('b', { textContent: a.username }), a.banReason ? ' · banned for: ' + a.banReason : '', el('br'), a.message),
          btn('Accept', () => decide(a, 'accept')), btn('Decline', () => decide(a, 'deny'), 'danger'))) : [el('p', { className: 'fine', textContent: 'No appeals waiting.' })])); }
      { const ob = await api('GET', `/communities/${c.id}/onboarding`).catch(() => ({})), am = await api('GET', `/communities/${c.id}/automod`).catch(() => ({ words: [], encrypted: false }));
        box.append(section('Rules and welcome'), el('p', { className: 'fine', textContent: 'When rules are required, people who join afterwards must agree before they can post. Existing members are not affected.' }),
          btn('Edit rules', async () => { closeDlg(); const v = await ask('Rules and welcome', [{ name: 'welcome', label: 'Welcome message (optional)', value: ob.welcome ?? '', max: 500, required: false }, { name: 'rules', label: 'Rules', value: ob.rules ?? '', max: 2000, required: false }, { name: 'required', label: 'Require agreement before posting', type: 'select', options: ob.required ? [['yes', 'Yes'], ['no', 'No']] : [['no', 'No'], ['yes', 'Yes']] }], { ok: 'Save' }); if (!v) return; try { await api('PUT', `/communities/${c.id}/onboarding`, { welcome: v.welcome || null, rules: v.rules || null, required: v.required === 'yes' }); toast('Saved'); } catch (e) { toast(e.message); } }),
          btn('Questions for new members', async () => {
            const pick = ob.pickRoles ?? [];
            if (!pick.length) return toast('First create a role and tick "Members can pick this role"');
            closeDlg();
            const v = await ask('Questions for new members', [{ name: 'body', label: 'One question per line: Question | Answer = Role | Answer = Role', max: 4000, required: false, value: (ob.questions ?? []).map((q) => [q.title, ...q.options.map((a) => a.label + ' = ' + (pick.find((x) => x.id === a.roleId)?.name ?? ''))].join(' | ')).join('\n') }],
              { ok: 'Save', content: el('p', { className: 'fine', textContent: 'Up to 5 questions with 10 answers each. Roles members can pick: ' + pick.map((x) => x.name).join(', ') + '.' }) });
            if (!v) return;
            try {
              const questions = v.body.split('\n').map((x) => x.trim()).filter(Boolean).map((line) => { const [title, ...opts] = line.split('|').map((x) => x.trim());
                return { title, options: opts.map((o) => { const cut = o.lastIndexOf('='), name = o.slice(cut + 1).trim(), ro = pick.find((x) => x.name.toLowerCase() === name.toLowerCase()); if (cut < 1 || !ro) throw new Error(`No pickable role matches "${o}"`); return { label: o.slice(0, cut).trim(), roleId: ro.id }; }) }; });
              await api('PUT', `/communities/${c.id}/onboarding`, { welcome: ob.welcome, rules: ob.rules, required: ob.required, questions }); toast('Saved');
            } catch (e) { toast(e.message); }
          }),
          btn('Verification level', async () => { closeDlg(); const levels = [['0', 'None'], ['1', 'Account at least 5 minutes old'], ['2', 'Also a member here for 10 minutes']], cur = String(ob.verification ?? 0);
            const v = await ask('Who can post', [{ name: 'level', label: 'New people must wait. Admins, bots and anyone you gave a role are exempt.', type: 'select', options: [...levels].sort((a, b) => (b[0] === cur) - (a[0] === cur)) }], { ok: 'Save' }); if (!v) return;
            try { await api('PUT', `/communities/${c.id}/onboarding`, { welcome: ob.welcome, rules: ob.rules, required: ob.required, verification: Number(v.level) }); toast('Saved'); } catch (e) { toast(e.message); } }),
          section('Auto-moderation'), el('p', { className: 'fine', textContent: am.encrypted ? 'This rune is end-to-end encrypted, so the server cannot read messages and auto-moderation cannot run. It works in unencrypted runes only.' : 'Blocks messages from members (not admins) before they are stored. Each block is recorded in the audit log without the message text.' }),
          am.encrypted ? null : btn('Edit rules for blocking', async () => { closeDlg();
            const yes = (on) => (on ? [['yes', 'Yes'], ['no', 'No']] : [['no', 'No'], ['yes', 'Yes']]), mins = [['0', 'Only block the message'], ['5', 'Also time out for 5 minutes'], ['60', 'Also time out for 1 hour'], ['1440', 'Also time out for 1 day']], cur = String(am.timeoutMinutes ?? 0);
            const given = roles.filter((x) => !x.selfAssign);
            const v = await ask('Auto-moderation', [
              { name: 'words', label: 'Blocked words, comma separated. Use * as a wildcard: bad* or *bad*', value: (am.words ?? []).join(', '), max: 4000, required: false },
              { name: 'links', label: 'Block links', type: 'select', options: yes(am.blockLinks) }, { name: 'invites', label: 'Block invite links', type: 'select', options: yes(am.blockInvites) },
              { name: 'spam', label: 'Stop floods and repeated messages', type: 'select', options: yes(am.spam) },
              { name: 'mentions', label: 'Max mentions per message (0 = no limit)', value: String(am.maxMentions ?? 0), max: 2 }, { name: 'caps', label: 'Max share of capital letters, in % (0 = no limit)', value: String(am.maxCaps ?? 0), max: 3 },
              { name: 'timeout', label: 'When a rule is broken', type: 'select', options: [...mins].sort((a, b) => (b[0] === cur) - (a[0] === cur)) }],
              { ok: 'Save', content: given.length ? el('fieldset', {}, el('legend', { textContent: 'Roles these rules skip' }), ...given.map((x) => el('label', { className: 'chk' }, el('input', { type: 'checkbox', name: 'ex_' + x.id, checked: !!am.exemptRoles?.includes(x.id) }), ' ' + x.name))) : undefined });
            if (!v) return;
            try { await api('PUT', `/communities/${c.id}/automod`, { words: v.words.split(',').map((x) => x.trim()).filter(Boolean), blockLinks: v.links === 'yes', blockInvites: v.invites === 'yes', spam: v.spam === 'yes', maxMentions: Number(v.mentions) || 0, maxCaps: Number(v.caps) || 0, timeoutMinutes: Number(v.timeout), exemptRoles: given.filter((x) => v['ex_' + x.id] === 'on').map((x) => x.id) }); toast('Saved'); } catch (e) { toast(e.message); } }));
        const { sounds } = await api('GET', `/communities/${c.id}/sounds`).catch(() => ({ sounds: [] }));
        box.append(section(`Stickers and sounds`), el('p', { className: 'fine', textContent: 'Stickers are large emoji (PNG, GIF or WebP up to 512 KB, max 30). Sounds are short clips (MP3, OGG, WAV or WebM up to 200 KB, max 20) that play for everyone in your voice channel. Both are stored on the server, not end-to-end encrypted.' }),
          btn('Add sticker', () => { const f = el('input', { type: 'file', accept: 'image/png,image/gif,image/webp' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const v = await ask('Sticker name', [{ name: 'name', label: 'Name (letters, numbers, underscore)', max: 32 }], { ok: 'Add' }); if (!v) return; try { await api('POST', `/communities/${c.id}/emojis?name=${encodeURIComponent(v.name)}&sticker=1`, file); await loadEmoji(); toast('Sticker added'); } catch (e) { toast(e.message); } }; f.click(); }),
          ...sounds.map((x) => item(el('span', { textContent: '🔊 ' + x.name }), btn('Remove', async () => { try { await api('DELETE', `/sounds/${x.id}`); fill(); } catch (e) { toast(e.message); } }, 'danger'))),
          btn('Add sound', () => { const f = el('input', { type: 'file', accept: 'audio/mpeg,audio/ogg,audio/wav,audio/webm,audio/mp4,audio/x-m4a' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const v = await ask('Sound name', [{ name: 'name', label: 'Name (letters, numbers, underscore)', max: 32 }], { ok: 'Add' }); if (!v) return; try { await api('POST', `/communities/${c.id}/sounds?name=${encodeURIComponent(v.name)}`, file); toast('Sound added'); } catch (e) { toast(e.message); } }; f.click(); })); }
      if (!c.e2ee && S.chan?.kind === 'text' && c.channels.some(ch => ch.id === S.chan.id)) {
        const channel = S.chan, path = '/channels/'+channel.id+'/apps';
        const {apps} = await api('GET',path);
        box.append(section('Command apps in #'+channel.name),
          el('p',{className:'fine',textContent:'Grant command access and private replies only. This does not grant membership or message history. Inviting a bot as a member separately gives it broader access.'}),
          ...apps.map(app => item(app.username,btn('Revoke',async () => {
            try { await api('DELETE',path,{username:app.username}); await loadCommands(); await fill(); }
            catch(e) { toast(e.message); }
          }))),
          btn('Authorize command app',async () => {
            closeDlg();
            const v = await ask('Authorize commands in #'+channel.name,[{name:'username',label:'Bot username',max:32}],
              {ok:'Authorize',content:el('p',{textContent:'When invoked the bot gets arguments, the calling username and ID, and channel and rune IDs. It can respond privately once.'})});
            if (v) try { await api('POST',path,v); await loadCommands(); toast('App authorized'); } catch(e) { toast(e.message); }
          }));
      }
      box.append(section('Join protection'),btn('Set join limits',async () => {
        try {
          const path = `/communities/${c.id}/join-policy`, policy = await api('GET',path);
          const v = await ask('Join protection',[
            {name:'perMinute',label:'New members per minute (0 disables limit)',type:'number',value:String(policy.rate)},
            {name:'pauseMinutes',label:'Apply to invites and public joins'+(policy.until>Date.now() ? ' · paused until '+new Date(policy.until).toLocaleString() : ''),type:'select',options:[['0','Allow joins'],['15','Pause 15 minutes'],['60','Pause 1 hour'],['1440','Pause 1 day']]}
          ],{ok:'Apply'});
          if (v) { await api('PUT',path,v); toast('Join policy saved'); }
        } catch(e) {toast(e.message);}
      }));
      box.append(section('Invite people'), btn('Create invite link', invitePeople, ''),
        section('Template'), el('p', { className: 'fine', textContent: 'Share this rune\'s layout: channel names, categories and roles. Messages, members and channel permissions are never included. Anyone with the link can see the layout.' }),
        (() => { const out = el('div'); const show = (code) => out.replaceChildren(...(code ? [el('code', { className: 'vlink', textContent: location.origin + BASE + '/app#/template/' + code }), el('div', { className: 'row' }, btn('Copy link', () => copyText(location.origin + BASE + '/app#/template/' + code, 'Template link copied'), ''), btn('Update from current layout', save), btn('Delete template', async () => { try { await api('DELETE', `/communities/${c.id}/template`); show(null); toast('Template deleted'); } catch (e) { toast(e.message); } }, 'danger'))] : [btn('Save as template', save, '')]));
          async function save() { try { const d = await api('POST', `/communities/${c.id}/template`); show(d.code); toast('Template saved'); } catch (e) { toast(e.message); } }
          api('GET', `/communities/${c.id}/template`).then((d) => show(d.code)).catch(() => out.replaceChildren()); return out; })(),
        c.role === 'owner' ? el('div', { className: 'vanity' }, el('p', { className: 'fine', textContent: 'Custom invite link: a permanent, public link that never expires. Anyone who has it can join, subject to your join settings and bans.' }),
          (() => { const inp = el('input', { 'aria-label': 'Custom invite name', maxLength: 32, placeholder: 'your-name', autocomplete: 'off' }); const shown = el('code', { className: 'vlink' });
            const show = (v) => { inp.value = v ?? ''; shown.textContent = v ? inviteLink(v) : 'No custom link set'; };
            api('GET', `/communities/${c.id}/vanity`).then((d) => show(d.vanity)).catch(() => show(null));
            return el('div', {}, el('div', { className: 'row' }, inp, btn('Save link', async () => { try { const d = await api('PUT', `/communities/${c.id}/vanity`, { code: inp.value.trim() || null }); show(d.vanity); toast(d.vanity ? 'Custom link saved' : 'Custom link removed'); } catch (e) { toast(e.message); } }, ''), btn('Copy', () => inp.value && copyText(inviteLink(inp.value.trim()), 'Invite link copied'))), shown); })()) : null);
      const { reports } = await api('GET', `/communities/${c.id}/reports`);
      box.append(reportQueue(c, reports, fill));
      if (c.e2ee) { box.append(section('Encryption'), el('p', { className: 'fine', textContent: 'This rune is end-to-end encrypted. Webhooks, bots, public listing and server search are off because the server cannot read messages. Names, channels and who is a member stay visible to the server.' })); }
      const { webhooks } = c.e2ee ? { webhooks: [] } : await api('GET', `/communities/${c.id}/webhooks`);
      if (!c.e2ee) box.append(section('Webhooks'), ...webhooks.map((w) => item(el('span', { textContent: `${w.name} → #${c.channels.find((x) => x.id === w.channel_id)?.name ?? '?'}` }), btn('Delete', async () => { await api('DELETE', `/webhooks/${w.id}`); fill(); }, 'danger'))),
        btn('Create webhook', async () => {
          closeDlg(); const v = await ask('New webhook', [{ name: 'name', label: 'Name', max: 24 }, { name: 'channelId', label: 'Channel', type: 'select', options: c.channels.filter((x) => x.kind === 'text').map((x) => [x.id, '#' + x.name]) }], { ok: 'Create' }); if (!v) return;
          try { const w = await api('POST', `/communities/${c.id}/webhooks`, v); await ask('Webhook URL', [], { content: el('div', {}, el('p', { textContent: 'POST JSON {"content": "..."} to this URL. Shown once; treat it like a password.' }), el('code', { className: 'blk', textContent: location.origin + BASE + w.path }))}); } catch (e) { toast(e.message); }
        }));
      const { entries } = await api('GET', `/communities/${c.id}/audit`);
      box.append(auditList(entries));
      box.append(section('Rune artwork'),el('p',{className:'fine',textContent:'Members can see these images. Stored on this server without end-to-end encryption.'}),
        el('div',{className:'row'},...['icon','banner'].flatMap(kind => [btn('Upload '+kind,() => changeArt(c,kind)),c.art?.[kind] ? btn('Remove '+kind,() => changeArt(c,kind,true)) : null])));
      box.append(section('Rune'), el('div', { className: 'row' }, btn('Rename / description', async () => { closeDlg(); const v = await ask('Edit rune', [{ name: 'name', label: 'Name', value: c.name, max: 64 }, { name: 'description', label: 'Description (shown in Discover)', value: c.description ?? '', max: 300, required: false }], { ok: 'Save' }); if (v) { await renameRune(c, v); await refresh(); } }),
        btn('Export structure (JSON)', async () => { const r = await api('GET', `/communities/${c.id}/export`, undefined, true); download('converune-community.json', await r.text()); }),
        owner ? btn('Verified and partner badges', () => { closeDlg(); communityBadge(c); }) : null,
        owner && !c.e2ee ? btn(c.public ? 'Make private' : 'List in Discover', async () => { await api('PATCH', `/communities/${c.id}`, { public: !c.public }).catch((e) => toast(e.message)); await refresh(); closeDlg(); }) : null));
    }
    box.append(section('Leave'), el('div', { className: 'row' }, !owner ? btn('Leave rune', async () => { await api('POST', `/communities/${c.id}/leave`).catch((e) => toast(e.message)); closeDlg(); S.cur = null; S.chan = null; refresh(); }, 'danger') : null,
      owner ? btn('Transfer ownership', async () => { closeDlg(); const ms = (await fetchMembers(c.id)).filter((m) => m.id !== S.me.id && !m.bot); const v = await ask('Transfer ownership', [{ name: 'userId', label: 'New owner', type: 'select', options: ms.map((m) => [m.id, m.username]) }], { ok: 'Transfer' }); if (v) { await api('POST', `/communities/${c.id}/transfer`, v).catch((e) => toast(e.message)); refresh(); } }) : null,
      owner ? btn('Delete rune', async () => { closeDlg(); const v = await ask('Delete rune', [{ name: 'confirm', label: `Type "${c.name}" to confirm. This deletes every message and file permanently.`, max: 64 }], { ok: 'Delete forever' }); if (v?.confirm === c.name) { await api('DELETE', `/communities/${c.id}`).catch((e) => toast(e.message)); S.cur = null; S.chan = null; refresh(); } }, 'danger') : null));
    tidy();
  }
  await ask('Manage · ' + c.name, [], { content: box, onOpen: () => fill().catch((e) => toast(e.message)) });
};

/** Open reports, one entry for each message however many people reported it. Who reported it is never shown. */
function reportQueue(c, reports, again) {
  const cases = new Map(); for (const r of reports) { const x = cases.get(r.message_id) ?? cases.set(r.message_id, { ...r, ids: [], reasons: [] }).get(r.message_id); x.ids.push(r.id); if (!x.reasons.includes(r.reason)) x.reasons.push(r.reason); }
  const settle = (x, action, after) => async () => { try { await after?.(); for (const id of x.ids) await api('POST', `/reports/${id}/resolve`, { action }).catch((e) => { if (e.status !== 404) throw e; }); } catch (e) { toast(e.message); } again(); }; // 404: another moderator was quicker
  const card = (x) => { const quiet = x.timeout_until > Date.now(), who = x.author ?? 'a deleted account';
    return el('div', { className: 'case' }, el('p', {}, el('b', { textContent: who }), x.channel_id ? ' in ' + placeName(x.channel_id) : '', el('span', { className: 'fine', textContent: `, reported ${x.ids.length > 1 ? x.ids.length + ' times, first ' : ''}${new Date(x.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` })), el('blockquote', { textContent: x.snapshot.slice(0, 400) }), el('p', {}, el('b', { textContent: x.reasons.length > 1 ? 'Reasons: ' : 'Reason: ' }), x.reasons.join('; ')),
      el('p', { className: 'fine', textContent: [x.gone ? 'The message is already gone.' : '', x.before ? `${x.before} earlier message${x.before > 1 ? 's' : ''} from ${who} deleted after a report.` : '', quiet ? 'Timed out until ' + new Date(x.timeout_until).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + '.' : ''].filter(Boolean).join(' ') }),
      el('div', { className: 'row' }, x.gone ? null : btn('See it in the chat', () => { closeDlg(); navigate(x.channel_id, x.message_id); }), x.gone ? null : btn('Delete message', settle(x, 'delete'), 'danger'), x.author && !quiet ? btn(x.gone ? 'Time out for an hour' : 'Delete and time out for an hour', settle(x, x.gone ? 'dismiss' : 'delete', () => api('POST', `/communities/${c.id}/members/${x.author_id}/timeout`, { minutes: 60 })), 'danger') : null, btn('No action needed', settle(x, 'dismiss')))); };
  return el('div', {}, section(`Reports (${cases.size})`), ...(cases.size ? [...cases.values()].map(card) : [el('p', { className: 'fine', textContent: 'No open reports.' })]));
}
// ---------- settings ----------
// ---------- voice & video settings ----------
async function listDevices() { try { const d = await navigator.mediaDevices.enumerateDevices(); return { mic: d.filter((x) => x.kind === 'audioinput'), spk: d.filter((x) => x.kind === 'audiooutput'), cam: d.filter((x) => x.kind === 'videoinput') }; } catch { return { mic: [], spk: [], cam: [] }; } }
function devSel(kind, key, after) {
  const word = { mic: 'Microphone', spk: 'Speaker', cam: 'Camera' }[kind];
  const sl = el('select', { 'aria-label': word, onchange: (e) => { prefs[key] = e.target.value; savePrefs(); after?.(); } }, el('option', { value: '', textContent: 'System default' }));
  const fill = () => listDevices().then((d) => { while (sl.options.length > 1) sl.remove(1); for (const x of d[kind]) if (x.deviceId && x.deviceId !== 'default' && x.deviceId !== 'communications') sl.append(el('option', { value: x.deviceId, textContent: x.label || `${word} ${sl.options.length}`, selected: x.deviceId === prefs[key] })); });
  fill(); sl.refill = fill; return sl;
}
async function micTest(bar, button) {
  if (bar.dataset.on) return; let st; try { st = await getMic(); } catch (e) { return toast('Microphone unavailable: ' + (e.message || e.name)); }
  bar.dataset.on = '1'; button.textContent = 'Listening… speak now';
  const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC(), an = ctx.createAnalyser(), src = ctx.createMediaStreamSource(st), buf = new Uint8Array(an.fftSize); src.connect(an);
  const t0 = performance.now();
  const timer = setInterval(() => {
    an.getByteTimeDomainData(buf); let sum = 0; for (const x of buf) { const d = (x - 128) / 128; sum += d * d; }
    bar.style.setProperty('--lv', Math.min(1, Math.sqrt(sum / buf.length) * 4));
    if (performance.now() - t0 > 10000 || !bar.isConnected) { clearInterval(timer); st.getTracks().forEach((t) => t.stop()); ctx.close(); delete bar.dataset.on; bar.style.setProperty('--lv', 0); button.textContent = 'Test microphone'; }
  }, 60);
}
const devicePickers = () => ({ mic: devSel('mic', 'micId', switchMic), spk: devSel('spk', 'speakerId', () => applySpeaker()), cam: devSel('cam', 'camId', () => { if (S.voice?.local.camera) { stopLocal('camera'); toggleCamera(); } }) });
const deviceFields = () => { const d = devicePickers(); return [el('label', {}, 'Microphone', d.mic), HTMLMediaElement.prototype.setSinkId ? el('label', {}, 'Speaker', d.spk) : null, el('label', {}, 'Camera', d.cam)].filter(Boolean); };
function voiceSettings(sel, lab) {
  const { mic, spk, cam } = devicePickers();
  const bar = el('div', { className: 'meter', role: 'img', 'aria-label': 'Microphone level' }, el('i')); bar.style.setProperty('--lv', 0);
  const test = el('button', { type: 'button', className: 'ghost', textContent: 'Test microphone' }); test.onclick = async () => { await micTest(bar, test); mic.refill(); spk.refill(); cam.refill(); };
  const mode = el('select', { 'aria-label': 'Input mode', onchange: (e) => { prefs.ptt = e.target.value === 'ptt'; savePrefs(); if (S.voice) { S.voice.pttDown = false; applyMic(); } keyRow.hidden = !prefs.ptt; } }, el('option', { value: 'vad', textContent: 'Voice activity', selected: !prefs.ptt }), el('option', { value: 'ptt', textContent: 'Push to talk', selected: prefs.ptt }));
  const keyBtn = el('button', { type: 'button', className: 'ghost', textContent: keyName(prefs.pttKey) });
  keyBtn.onclick = () => { keyBtn.textContent = 'Press a key…'; const h = (e) => { e.preventDefault(); e.stopPropagation(); if (e.code !== 'Escape') { prefs.pttKey = e.code; savePrefs(); } keyBtn.textContent = keyName(prefs.pttKey); removeEventListener('keydown', h, true); }; addEventListener('keydown', h, true); };
  const keyRow = el('div', {}, lab('Push-to-talk key', keyBtn), el('p', { className: 'fine', textContent: 'Works while this tab is focused; browsers cannot listen globally. Letters are ignored while you type in a text box, so pick a key like ` or a function key. You can also hold the “Hold to talk” button in the call card.' }));
  keyRow.hidden = !prefs.ptt;
  const chk = (key, text) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: prefs[key], onchange: (e) => { prefs[key] = e.target.checked; savePrefs(); if (S.voice) switchMic(); } }), text);
  const vol = el('input', { type: 'range', min: 0, max: 100, value: prefs.volume, 'aria-label': 'Output volume', oninput: (e) => { prefs.volume = +e.target.value; savePrefs(); applySpeaker(); } });
  return [el('h3', { textContent: 'Voice & video' }), lab('Microphone', mic), lab('Camera', cam), ...(HTMLMediaElement.prototype.setSinkId ? [lab('Speaker', spk)] : []), lab('Output volume', vol),
    el('div', { className: 'testrow' }, test, bar), el('p', { className: 'fine', textContent: 'Device names appear after you allow microphone access (run the test once).' }),
    lab('Camera quality',sel('camQuality',[['720','720p'],['1080','1080p']],prefs.camQuality ?? '720')),
    lab('Screen resolution',sel('resolution',[['720','720p'],['1080','1080p'],['1440','1440p']],prefs.resolution ?? '1080')),
    lab('Screen frame rate',sel('fps',[['15','15 fps'],['30','30 fps'],['60','60 fps']],prefs.fps ?? '30')),
    lab('Screen audio',sel('shareAudio',[['yes','Include if supported'],['no','Off']],prefs.shareAudio ?? 'yes')),
    ...(S.me.teen ? [] : [lab('Your IP address in calls',sel('route',[['hidden','Hidden from everyone (recommended)'],['direct','Visible: connect directly to the others']],prefs.route === 'direct' ? 'direct' : 'hidden'))]),
    lab('Input mode', mode), keyRow, window.__converuneDesktop ? el('p', { className: 'fine', textContent: 'Desktop app: the global push-to-talk hotkey ' + window.__converuneDesktop.pttHotkey + ' works even when Converune is in the background.' }) : null, chk('echo', 'Echo cancellation'), chk('noise', 'Noise suppression'), chk('agc', 'Automatic gain control')];
}
const keyName = (c) => ({ Backquote: '` (backtick)', Space: 'Space', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', ShiftRight: 'Right Shift', AltRight: 'Right Alt', CapsLock: 'Caps Lock' })[c] ?? String(c).replace(/^Key|^Digit/, '');
const ACCENTS = ['', '#5B86FF', '#7CF2FF', '#3DDC97', '#FF6B8B', '#B58CFF', '#FFB347', '#FF8F5E'];
$('#settings').onclick = async () => {
  const box = el('div'); box.replaceChildren = (...parts) => Element.prototype.replaceChildren.apply(box, parts.filter((x) => x !== null && x !== undefined && x !== false)); // a part that is left out must not show up as the word "null"
  const sel = (name, opts, cur) => el('select', { onchange: (e) => { prefs[name] = e.target.value; savePrefs(); } }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === cur })));
  const lab = (t, input) => el('label', {}, t, input);
  async function fill() {
    const [{ sessions }, { blocks }, { bots }, { user }, { apps, connected }] = await Promise.all([api('GET', '/sessions'), api('GET', '/blocks'), api('GET', '/bots'), api('GET', '/me'), api('GET', '/oauth/apps')]);
    S.me = user;
    const quiet = (k) => el('input', { type: 'time', value: prefs[k], onchange: (e) => { prefs[k] = e.target.value; savePrefs(); } });
    const allChans = [...S.communities.flatMap((c) => c.channels.filter((x) => x.kind === 'text').map((x) => [x.id, `${c.name} › #${x.name}`])), ...S.dms.map((d) => [d.channelId, '✉ ' + dmName(d)])];
    box.replaceChildren(
      section('Appearance'),
      el('div', {}, el('span', { className: 'fine', textContent: 'Theme' }), themePicker()),
      el('div', {}, el('span', { className: 'fine', textContent: 'Accent colour' }), el('div', { className: 'swatches' }, ...ACCENTS.map((a) => el('button', { type: 'button', 'aria-label': a ? 'Accent ' + a : 'Default accent', 'aria-pressed': prefs.accent === a, style: `background:${a || '#12A777'}`, onclick: () => { prefs.accent = a; savePrefs(); fill(); } })))),
      lab('Density', sel('density', [['comfortable', 'Comfortable'], ['compact', 'Compact'], ['spacious', 'Spacious']], prefs.density)),
      lab('Text size', sel('scale', ['85','100','110','125','150'].map(n => [n,n+'%']), prefs.scale)),
      lab('Channel sidebar', sel('sidebar', ['212','252','292','332'].map(n => [n,n+' px']), prefs.sidebar)),
      lab('Font', sel('font', [['serif', 'Serif'], ['sans', 'Sans-serif'], ['mono', 'Monospace']], prefs.font)),
      lab('Motion', sel('motion', [['auto', 'Follow system'], ['reduce', 'Reduce motion']], prefs.motion)),
      ...(snowSeason() ? [el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: prefs.snow, onchange: (e) => { prefs.snow = e.target.checked; savePrefs(); } }), ' Snow and a Christmas hat, until New Year')] : []),
      ...voiceSettings(sel, lab),
      section('Privacy'),
      user.teen ? el('p',{textContent:'Only your friends can message you or call you.'}) : el('label',{},'Who can message you',el('select',{'aria-label':'Who can message you',onchange:async e => {
        try { const result = await api('PUT','/me/dm-settings',{friendsOnly:e.target.value === 'friends'}); S.me.friendsOnly = result.friendsOnly; toast('Saved'); } catch(error) { toast(error.message); }
      }},el('option',{value:'ask',textContent:'Friends, and others as a request',selected:!user.friendsOnly}),el('option',{value:'friends',textContent:'Only friends',selected:!!user.friendsOnly}))),
      el('p',{},safetyLink('Staying safe and getting help')),
      section('Notifications'),
      el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: !!prefs.linkPreviews, onchange: (e) => { prefs.linkPreviews = e.target.checked; savePrefs(); render(); } }), ' Show link previews. This sends the link to the Converune server, which fetches the page for you, even in encrypted chats. Off by default.'),
      btn('Turn on push notifications on this device', pushEnable), btn('Turn off push', pushDisable),
      el('p', { className: 'fine', textContent: 'Push notifications tell you something new happened while Converune is closed. They never include message text or names. They need a browser that supports Web Push and a push service chosen by your browser, which learns only that a notification was sent.' }),
      lab('Alert me for', sel('notify', [['all', 'Every message'], ['mentions', 'Mentions and direct messages only'], ['none', 'Nothing']], prefs.notify)),
      el('div', { className: 'row' }, lab('Quiet hours from', quiet('quietFrom')), lab('until', quiet('quietTo'))),
      btn('Open on my phone or another device', openOnPhone),
      installed() ? null : btn('Install Converune on this device', installApp),
      btn('Enable desktop notifications', async () => toast(('Notification' in window ? await Notification.requestPermission() : 'unsupported') === 'granted' ? 'Enabled' : 'Not enabled')),
      el('details', {}, el('summary', { textContent: 'Muted channels' }), ...allChans.map(([id, name]) => el('label', {}, el('input', { type: 'checkbox', checked: prefs.muted.includes(id), onchange: (e) => { prefs.muted = e.target.checked ? [...prefs.muted, id] : prefs.muted.filter((x) => x !== id); savePrefs(); drawNav(); drawSidebar(); updateTitle(); } }), ' ' + name))),
      section('Account · ' + user.username),
      el('div', { className: 'row' }, lab('Presence', (() => { const sl = el('select', { onchange: async (e) => { try { await api('PUT', '/me/presence', { mode: e.target.value }); S.me.presence = e.target.value; drawMembers(); toast('Presence updated'); } catch (x) { toast(x.message); } } }, ...[['online', 'Online'], ['idle', 'Idle'], ['dnd', 'Do not disturb'], ['invisible', 'Invisible']].map(([v, t]) => el('option', { value: v, textContent: t, selected: (user.presence ?? 'online') === v }))); return sl; })()),
        btn('Badges', () => { closeDlg(); allBadges(); }), S.me.badges.includes('verified') ? null : btn('Get verified', () => { closeDlg(); getVerified(); }),
        btn('Edit profile', () => { closeDlg(); editProfile(); }), btn('Your files', myFiles), btn('View my profile', () => { closeDlg(); showProfile(S.me.username); }),
        S.cur && S.mode === 'community' ? btn('Nickname here', async () => { closeDlg(); const cur = roster.list.find((m) => m.id === S.me.id)?.nickname ?? ''; const v = await ask('Nickname in ' + S.cur.name, [{ name: 'nickname', label: 'Nickname (blank to clear)', value: cur, max: 32, required: false }], { ok: 'Save' }); if (v) { try { await api('PUT', `/communities/${S.cur.id}/nickname`, { nickname: v.nickname || null }); toast('Nickname saved'); } catch (x) { toast(x.message); } } }) : null),
      el('div', { className: 'row' }, btn('Set status', async () => { closeDlg(); const v = await ask('Status', [{ name: 'status', label: 'What are you up to? (blank to clear)', value: user.status ?? '', max: 80, required: false }], { ok: 'Save' }); if (v) await api('PUT', '/me/status', v).catch((e) => toast(e.message)); }),
        S.e2ee ? btn('Back up history',() => historyBackup(false)) : null,
        S.e2ee ? btn('Restore history',() => historyBackup(true)) : null,
        S.e2ee ? btn('Encryption device ID',() => ask('Encryption device ID',[],{content:el('div',{},el('p',{textContent:'On a device already in your encrypted DM, open People and select Link my other device. Only use IDs from your own devices.'}),el('code',{className:'blk',textContent:S.e2ee.deviceId}))})) : null,
        S.config.passkeys ? btn('Passkeys',showPasskeys) : null,
        btn('Replace recovery code',() => manageKey('Replace recovery code')),
        user.passwordSet === false ? btn('Set a password', keepAccount, '') : btn('Change password', async () => { closeDlg(); const v = await ask('Change password', [{ name: 'password', label: 'Current password', type: 'password' }, { name: 'newPassword', label: 'New password (10+ characters)', min: 10, type: 'password' }], { ok: 'Change' }); if (!v || tooShort(v.newPassword)) return; try { const next = await splitPassword(S.me.username, v.newPassword); await sendPassword('POST', '/me/password', { ...v, newPassword: next.auth }); await S.vault?.relock({ password: next.key }).catch(() => {}); toast('Password changed. Other devices were signed out.'); } catch (e) { toast(e.message); } }),
        user.totpEnabled ? btn('Turn off 2FA', async () => { closeDlg(); const v = await ask('Turn off two-factor', [{ name: 'password', label: 'Password', type: 'password' }, { name: 'code', label: 'Current 6-digit code', max: 6 }], { ok: 'Turn off' }); if (v) sendPassword('POST', '/me/totp/disable', v).then(() => toast('2FA is off'), (e) => toast(e.message)); })
          : btn('Turn on 2FA', async () => { closeDlg(); try { const s = await api('POST', '/me/totp/setup'); const v = await ask('Turn on two-factor', [{ name: 'code', label: 'Enter the 6-digit code from your authenticator app', max: 6 }], { ok: 'Confirm', content: el('div', {}, el('p', { textContent: 'In an authenticator app, add a time-based account with this key:' }), el('code', { className: 'blk', textContent: s.secret }), el('p', { className: 'fine', textContent: 'Or paste this URI where your app accepts one: ' + s.uri })) }); if (v) api('POST', '/me/totp/enable', v).then(() => toast('2FA is on'), (e) => toast(e.message)); } catch (e) { toast(e.message); } })),
      el('div', { className: 'row' }, btn('Erase encrypted data on this device', eraseLocalData, 'danger'), btn('Download my data', async () => { const r = await api('GET', '/me/export', undefined, true); if (!r.ok) return toast('Export failed'); const data = await r.json(); data.collectionsAndNotes = S.shelf?.vault.key || !data.lockedShelf ? Object.fromEntries(Object.entries(S.shelf?.doc ?? {}).filter(([, x]) => x.v !== null).map(([key, x]) => [key, x.v])) : 'locked: turn on your messages on every device, then download again'; delete data.lockedShelf; download('converune-export.json', JSON.stringify(data, null, 2)); /* only this browser can read them */ }),
        btn('Delete account', async () => { closeDlg(); if (needsPassword()) return; const fields = [{ name: 'password', label: 'Password', type: 'password' }]; if (user.totpEnabled) fields.push({ name: 'totp', label: '2FA code', max: 6 }); const v = await ask('Delete account permanently', fields, { ok: 'Delete my account', content: el('p', { textContent: 'This signs you out everywhere, wipes your messages and uploads, and cannot be undone.' }) }); if (v) sendPassword('DELETE', '/me', v).then(() => signedOut(), (e) => toast(e.message)); }, 'danger')),
      ...waysSection(user),
      section('Signed-in devices'),
      ...sessions.map((s) => item(el('span', { textContent: `${s.current ? 'This device · ' : ''}${(s.user_agent ?? 'unknown').slice(0, 60)} · ${new Date(s.created_at).toLocaleDateString()}` }), s.current ? null : btn('Sign out', async () => { await api('DELETE', '/sessions/' + s.id); fill(); }))),
      section('Blocked users'),
      ...(blocks.length ? blocks.map((b) => item(el('span', { textContent: b.username }), btn('Unblock', async () => { await api('DELETE', '/blocks/' + b.id); await loadBlocks(); fill(); }))) : [el('p', { className: 'fine', textContent: 'No one blocked.' })]),
      btn('Block a user…', async () => { closeDlg(); const v = await ask('Block a user', [{ name: 'u', label: 'Username', max: 32 }], { ok: 'Block' }); if (v) { try { const u = await api('GET', '/users/' + encodeURIComponent(v.u)); await api('POST', '/blocks/' + u.id); await loadBlocks(); toast('Blocked ' + u.username); } catch (er) { toast(er.message); } } }),
      section('Connected apps'),
      ...(connected.length ? connected.map((a) => item(el('span', { textContent: `${a.name} · since ${new Date(a.createdAt).toLocaleDateString()}` }), btn('Disconnect', async () => { try { await api('DELETE', `/oauth/apps/${a.id}/connection`); toast('Disconnected'); } catch (e) { toast(e.message); } fill(); }, 'danger'))) : [el('p', { className: 'fine', textContent: 'Apps you log in to with Converune appear here.' })]),
      section('Developers'),
      el('p', { className: 'fine', textContent: 'Bot accounts use the same REST API and WebSocket as people. See docs/API.md in the repository.' }),
      ...bots.map((b) => item(el('span', { textContent: b.username }), btn('Commands',async () => {
        closeDlg();
        const path = '/bots/'+b.id+'/commands';
        try {
          const {commands} = await api('GET',path);
          const content = el('div',{},...commands.map(c => item('/'+c.name+' · '+c.description,btn('Remove',async () => {
            try {await api('DELETE',path+'/'+c.name);closeDlg();await loadCommands();toast('Command removed');}catch(e){toast(e.message);}
          }))),btn('Register command',async () => {
            const v = await ask('New command',[{name:'name',label:'Name',max:32},{name:'description',label:'Description',max:100}],{ok:'Register'});
            if (v) try { await api('POST',path,v); await loadCommands();toast('Registered /'+v.name); } catch(e){toast(e.message);}
          }));
          await ask('Commands · '+b.username,[],{content});
        } catch(e) {toast(e.message);}
      }),btn('New token', async () => { const t = await api('POST', `/bots/${b.id}/token`); closeDlg(); await ask('Bot token', [], { content: el('div', {}, el('p', { textContent: 'Shown once. The old token stopped working.' }), el('code', { className: 'blk', textContent: t.token })) }); }), btn('Delete', async () => { await api('DELETE', '/bots/' + b.id); fill(); }, 'danger'))),
      btn('Create bot account', async () => { closeDlg(); const v = await ask('New bot', [{ name: 'name', label: 'Bot username', max: 32 }], { ok: 'Create' }); if (!v) return; try { const b = await api('POST', '/bots', v); await ask('Bot token', [], { content: el('div', {}, el('p', { textContent: `Token for ${b.username}. Shown once. Keep it secret.` }), el('code', { className: 'blk', textContent: b.token })) }); } catch (e) { toast(e.message); } }),
      el('p', { className: 'fine', textContent: 'App logins let people sign in to your website with Converune (OAuth 2 with PKCE).' }),
      ...apps.map((a) => item(el('span', {}, el('b', { textContent: a.name }), el('br'), el('small', { textContent: 'Client ID ' + a.id })), btn('New secret', async () => { try { const r = await api('POST', `/oauth/apps/${a.id}/secret`); closeDlg(); await showSecret(a.id, r.secret); } catch (e) { toast(e.message); } }), btn('Delete', async () => { try { await api('DELETE', '/oauth/apps/' + a.id); } catch (e) { toast(e.message); } fill(); }, 'danger'))),
      btn('Create app login', async () => { closeDlg(); const v = await ask('New app login', [{ name: 'name', label: 'App name', max: 40 }, { name: 'body', label: 'Redirect addresses, one per line (https, or http on localhost)', max: 1600 }], { ok: 'Create' }); if (!v) return;
        try { const a = await api('POST', '/oauth/apps', { name: v.name, redirectUris: v.body.split('\n').map((x) => x.trim()).filter(Boolean) }); await showSecret(a.id, a.secret); } catch (e) { toast(e.message); } }),
      ...(user.isAdmin ? [section('Platform admin'), el('div', { className: 'row' },
        btn('Instance stats', async () => { closeDlg(); try { const t = await api('GET', '/admin/stats'); await ask('Instance stats', [], { content: el('div', {}, ...Object.entries(t).map(([k, v]) => el('p', { textContent: `${k}: ${v}` }))) }); } catch (e) { toast(e.message); } }),
        btn('Platform reports', async () => {
          closeDlg(); const box = el('div');
          const fillR = async () => { const { reports } = await api('GET', '/admin/reports'); box.replaceChildren(...(reports.length ? reports.map((r) => item(el('span', {}, el('b', { textContent: 'Reason: ' }), r.reason, el('div', { className: 'fine', textContent: 'Message: ' + r.snapshot.slice(0, 200) })), btn('Delete message', async () => { await api('POST', `/reports/${r.id}/resolve`, { action: 'delete' }).catch((e) => toast(e.message)); fillR(); }, 'danger'), btn('Dismiss', async () => { await api('POST', `/reports/${r.id}/resolve`, { action: 'dismiss' }).catch((e) => toast(e.message)); fillR(); }))) : [el('p', { textContent: 'No open reports.' })])); };
          await ask('Platform reports', [], { content: box, onOpen: () => fillR().catch((e) => toast(e.message)) });
        }),
        btn('Suspend / unsuspend user', async () => { closeDlg(); const v = await ask('Suspend or unsuspend', [{ name: 'u', label: 'Username', max: 32 }, { name: 'act', label: 'Action', type: 'select', options: [['suspend', 'Suspend (signs them out everywhere)'], ['unsuspend', 'Unsuspend']] }], { ok: 'Apply' }); if (v) api('POST', `/admin/users/${encodeURIComponent(v.u)}/suspend`, { suspended: v.act === 'suspend' }).then(() => toast('Done'), (e) => toast(e.message)); }))] : []),
      section('About'),
      el('p', { className: 'fine' }, el('a', { href: BASE + '/legal/terms', textContent: 'Terms', target: '_blank' }), ' · ', el('a', { href: BASE + '/legal/privacy', textContent: 'Privacy', target: '_blank' }), ' · ', el('a', { href: BASE + '/legal/guidelines', textContent: 'Guidelines', target: '_blank' }), ' · Public alpha. Direct messages and encrypted runes use end-to-end encryption (unaudited library). Open runes are server-readable.'),
      section('Switch accounts'),
      ...savedAccounts().filter((a) => a.id !== S.me.id).map((a) => item(el('span', { textContent: a.username }), btn('Switch', () => switchAccount(a)))),
      el('p', { className: 'fine', textContent: savedAccounts().length >= MAX_ACCOUNTS ? `Up to ${MAX_ACCOUNTS} accounts can stay signed in on this device.` : 'Accounts you add stay signed in on this device so you can switch without your password. Signing out removes only the current one.' }),
      el('div', { className: 'row' }, savedAccounts().length < MAX_ACCOUNTS ? btn('Add another account', addAccount) : null, btn('Sign out', async () => { if (S.me.guest) { closeDlg(); if (!await ask('Sign out and lose this account?', [], { needsOk: true, ok: 'Sign out anyway', content: el('p', { textContent: 'You have not set a password, so you could never sign in to it again.' }) })) return; } api('POST', '/logout').finally(signedOut); }, '')));
    settingsLayout(box);
  }
  const d = $('#dlg'); d.classList.add('settingsDlg');
  d.addEventListener('close', () => d.classList.remove('settingsDlg'), { once: true });
  box.append(el('p', { className: 'fine', textContent: 'Loading settings…' }));
  await ask('Settings', [], { content: box, onOpen: () => fill().catch((e) => toast(e.message)) });
};
// Two-pane settings: a section list that jumps to and tracks the section in view; every control stays in one scrolling pane.
function settingsLayout(box) {
  const pane = el('div', { className: 'setpane' }), panels = []; let panel = null;
  for (const node of [...box.childNodes]) {
    if (node.nodeType === 1 && node.tagName === 'H3') { panel = el('section', { className: 'setpanel' }); panels.push([node.textContent.replace(/ · .*/, ''), panel]); pane.append(panel); }
    (panel ?? pane).append(node);
  }
  let chosen = -1; // the last sections are too short to reach the top, so the one that was pressed counts there
  const links = panels.map(([t, p], i) => el('button', { type: 'button', className: 'navitem', textContent: t, onclick: () => { chosen = i; mark(); pane.scrollTo({ top: p.offsetTop - pane.offsetTop - 4, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } }));
  const mark = () => { const top = pane.scrollTop + 40; let cur = 0; panels.forEach(([, p], i) => { if (p.offsetTop - pane.offsetTop <= top) cur = i; }); if (pane.scrollHeight > pane.clientHeight + 4 && pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 4) cur = chosen > cur ? chosen : chosen < 0 ? panels.length - 1 : cur; links.forEach((l, i) => { const was = l.getAttribute('aria-current') === 'true'; l.setAttribute('aria-current', String(i === cur)); if (i === cur && !was && innerWidth <= 700) l.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }); };
  pane.addEventListener('scroll', mark, { passive: true }); for (const e of ['pointerdown', 'wheel']) pane.addEventListener(e, () => { chosen = -1; }, { passive: true });
  box.replaceChildren(el('nav', { className: 'setnav', 'aria-label': 'Settings sections' }, ...links), pane);
  box.classList.add('settings'); mark();
}

// ---------- notifications ----------
const channelOwners = new Map();
const isSnoozed = (chId) => (prefs.snoozed?.[chId] ?? 0) > Date.now();
function snooze(ch) {
  const until = (v) => btn(v[1], () => { closeDlg(); prefs.snoozed = { ...prefs.snoozed, [ch.id]: Date.now() + minutesUntil(v[0]) * 60000 }; savePrefs(); drawSidebar(); drawNav(); updateTitle(); toast(`Quiet until ${new Date(prefs.snoozed[ch.id]).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}, on this device`); });
  return menu('Snooze ' + ch.name, el('div', { className: 'row' }, ...[['60', 'For 1 hour'], ['480', 'For 8 hours'], ['tomorrow', 'Until tomorrow at 9'], ['10080', 'For a week']].map(until)));
}
setInterval(() => { const over = Object.keys(prefs.snoozed ?? {}).filter((id) => !isSnoozed(id)); if (!over.length) return; for (const id of over) delete prefs.snoozed[id]; savePrefs(); if (S.me) { drawSidebar(); drawNav(); updateTitle(); } }, 30_000);
const isMuted = chId => isSnoozed(chId) || prefs.muted.includes(chId) || (channelOwners.has(chId) && !!recalled('muted',channelOwners.get(chId)));
function inQuietHours() {
  if (!prefs.quietFrom || !prefs.quietTo) return false;
  const d = new Date(), cur = d.getHours() * 60 + d.getMinutes(), p = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; }, a = p(prefs.quietFrom), b = p(prefs.quietTo);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}
function onIncoming(m) {
  if (m.authorId === S.me.id || S.blocked.has(m.authorId)) return;
  const here = S.chan?.id === m.channelId && !document.hidden && atPresent();
  if (here) { markRead(); return; }
  let list = S.dms.find((d) => d.channelId === m.channelId), isDm = !!list, ch = null;
  if (!list) for (const c of S.communities) { ch = c.channels.find((x) => x.id === m.channelId); if (ch) { list = ch; break; } }
  if (!list) return void fetchThread(m.channelId).then((t) => { if (t) { drawNav(); drawSidebar(); updateTitle(); } }); // an old thread woke up; its count comes with it
  const roleIds = S.communities?.find((c) => c.channels?.some((ch) => ch.id === m.channelId))?.roleIds ?? [];
  const mention = new RegExp(`@(${S.me.username}|everyone|here)\\b`, 'i').test(m.content) || m.replyTo?.author === S.me.username || roleIds.some((id) => String(m.content).includes(`<@&${id}>`));
  list.unread += 1; if (mention) list.mentions += 1;
  drawNav(); drawSidebar(); updateTitle();
  const level = prefs.notify === 'none' ? 'none' : (prefs.chanNotify?.[m.channelId] ?? prefs.notify); // a channel can override the default, but "Nothing" silences everything
  if (S.me.presence === 'dnd' || isMuted(m.channelId) || level === 'none' || inQuietHours() || /^@silent\s/.test(m.content ?? '') || (level === 'mentions' && !mention && !isDm)) return;
  if (document.hidden && !onPhone.matches && 'Notification' in window && Notification.permission === 'granted') new Notification(isDm ? m.author : `${m.author} in #${ch?.name ?? ''}`, { body: m.ciphertext ? 'New encrypted message' : unborrow(m.content).slice(0, 140), tag: m.channelId, silent: true });
}

// ---------- realtime ----------
/** A phone that shows another app can stay connected for minutes. Say so, or nobody would send it a notification. */
function tellAway() {
  if (onPhone.matches) wsSend({ type: 'away', on: document.hidden });
  if (!document.hidden) navigator.serviceWorker?.getRegistration(BASE + '/').then((r) => r?.getNotifications?.()).then((l) => l?.forEach((x) => x.close()), () => {}); // seen now
}
document.addEventListener('visibilitychange', tellAway);
function connect() {
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  const ws = new WebSocket(proto + location.host + BASE + '/ws'); S.ws = ws; ws.binaryType = 'arraybuffer';
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: S.token }));
  ws.onmessage = async (ev) => {
    S.heard = Date.now();
    if (typeof ev.data !== 'string') return void S.voice?.relay?.receive?.(ev.data);
    const e = JSON.parse(ev.data);
    switch (e.type) {
      case 'ready': isCurrent(e.build); backOnline(); loadAsks(); tellAway(); tellWants(4000);
        S.retry = 0; $('#conn').textContent = 'live'; $('#conn').className = 'on';
        if (S.voice?.away) wsSend({ type: 'voice.join', channelId: S.voice.ch, resume: true });
        // During first open the latest-page request already covers history.
        // A zero cursor would otherwise download the entire channel on sign-in.
        if (S.chan && !historical && S.chan.kind !== 'forum') {
          const current = S.chan;
          let cursor = S.maxRev;
          while (current === S.chan && !historical) {
            const page = await api('GET', `/channels/${current.id}/messages` + (cursor ? '?since='+cursor : '')).catch(() => null);
            if (!page || current !== S.chan || historical) break;
            if (!cursor && page.messages.length >= 50) S.hasOlder = true;
            page.messages.forEach(m => ingest(m)); trimLiveHistory(); render();
            const next = page.messages.at(-1)?.rev;
            if (page.messages.length < 500 || !(next > cursor)) break;
            cursor = next;
          }
        }
        await refresh().catch(() => {}); checkReminders();
        break;
      case 'message.create': case 'message.update': case 'message.delete':
        if (e.type === 'message.create') arrivedLive.add(e.message.id);
        if (e.type === 'message.create') stopTyping(e.message.channelId, e.message.authorId);
        if (e.message.channelId === S.chan?.id && (!historical || S.msgs.has(e.message.id))) {
          ingest(e.message); trimLiveHistory(); render();
        }
        if (e.type === 'message.create' && !e.message.quiet) onIncoming(e.message);
        if (e.type === 'message.create' && e.message.quiet === 2) { heard.set(e.message.channelId, e.message.seq); runE2ee(); }
        break;
      case 'channel.update': {
        const dm = S.dms.find((x) => x.id === e.communityId);
        if (dm) { dm.expireHours = e.channel.expireHours; if (S.chan?.dmId === dm.id) { S.chan.expireHours = dm.expireHours; drawExpiry(); } toast(`${e.by === S.me.id ? 'You' : S.names.get(e.by) ?? 'Someone'} set messages with ${dmName(dm)} to ${dm.expireHours ? 'disappear after ' + expiryText(dm.expireHours) : 'stay'}`); break; }
        const c = S.communities.find((x) => x.id === e.communityId), ch = c?.channels.find((x) => x.id === e.channel.id);
        if (ch) { Object.assign(ch, e.channel); if (S.chan?.id === ch.id) { Object.assign(S.chan, e.channel); $('#chtitle').textContent = '# ' + ch.name; $('#chtopic').textContent = ch.topic ?? ''; drawExpiry(); } drawSidebar(); }
        break;
      }
      case 'channel.expire': dropExpired(e.channelId, e.before); libraryStamp++; break;
      case 'reminder': checkReminders(); break;
      case 'device.signin': toast('You signed in on another device'); break;
      case 'avatar': refreshMembersSoon(true); break;
      case 'friends': if ($('#dlg').open && $('#friendsbox')) openFriends(true); else if (e.what) toast(e.what === 'request' ? `${e.from} wants to be your friend` : `${e.from} is your friend now`); loadAsks(); break;
      case 'member.update': { const m = roster.list.find((x) => x.id === e.userId); if (m) { m.nickname = e.nickname; drawMembers(); if (S.chan) render(); } break; }
      case 'layout': libraryStamp++; refreshMembersSoon(true); await refresh(); break;
      case 'commands.changed': await loadCommands(); break;
      case 'device.request':
        if (gidOf(S.chan ?? {}) === e.communityId) toast('Device requests updated. Open People to review.');
        break;
      case 'device.changed':
        await refresh(); break;
      case 'dm.left': toast(`${e.username} left the group`); await refresh(); retitle(); break;
      case 'dm.named': await refresh(); retitle(); break;
      case 'dm.changed':
        toast('Encrypted chat membership changed. Compare safety codes in People.');
        await refresh();
        break;
      case 'room.changed': { const c = S.communities.find((x) => x.id === e.communityId); if (c && S.e2ee) { await S.e2ee.syncCommunity(c.id).catch(() => {}); if (S.chan?.cid === c.id) scheduleRebuild(); } break; } // new keys for a hidden channel
      case 'channel.create': case 'channel.delete': case 'dm.request': case 'dm.create': case 'mls.pending': case 'mls.welcome': await refresh(); if (e.type === 'dm.request' && S.chan?.dmId) composerState(S.chan); break;
      case 'community.removed': for (const ch of S.communities.find(c => c.id === e.communityId)?.channels ?? []) forgetChannel(ch.id); S.e2ee?.gone.add(e.communityId); if (S.cur?.id === e.communityId) { S.cur = null; S.chan = null; } if (S.voice && !S.communities.some((c) => c.channels.some((x) => x.id === S.voice.ch))) leaveVoice(); await refresh(); break;
      case 'blocks': await loadBlocks(); await refresh(); break;
      case 'typing': onTyping(e); break;
      case 'emoji': if (S.cur?.id === e.communityId) loadEmoji(); break;
      case 'presence': S.presence.set(e.userId, { online: e.online, status: e.status, mode: e.mode }); drawMembersSoon(); break;
      case 'member.join': if (e.user) { arrived.set(e.user.id, Date.now()); S.names.set(e.user.id, e.user.username); } case 'member.leave': memberChanged(e); break;
      case 'stage.state': if (S.voice?.ch === e.channelId) { S.voice.speakers = new Set(e.speakers); S.voice.hands = new Set(e.hands); S.voice.hand = S.voice.hands.has(S.me.id); applyMic(); drawStageBar(); } break;
      case 'interaction.form': botForm(e); break;
      case 'interaction.reply': answered.add(e.id); if (answered.size > 50) answered.delete(answered.values().next().value); toast('Only you · '+e.bot+' · '+e.content, Math.min(20_000, 4000 + e.content.length * 60)); break;
      case 'voice.sound': if (S.voice?.ch === e.channelId) playSound(e.soundId); break;
      case 'call.ring': if (S.me.presence !== 'dnd' && !inQuietHours() && !$('#dlg').open && !S.voice) { const d = S.dms.find((x) => x.id === e.dmId); const v = await ask('Incoming call', [], { ok: 'Join call', needsOk: true, cancel: 'Not now', content: el('p', { textContent: `${e.from.username} is calling you.` }) }); if (v && d) { S.mode = 'dm'; S.cur = null; openDm(d); joinVoice({ id: e.channelId, name: 'Call · ' + e.from.username }); } } else toast(`${e.from.username} is calling you`); break;
      case 'events': events(true); break;
      case 'event.changed': case 'event.cancelled': toast(`${e.title} ${e.type === 'event.changed' ? 'was changed' : 'was called off'}. See Events in ${S.communities.find((c) => c.id === e.communityId)?.name ?? 'its rune'}`, 7000); break;
      case 'voice.left': if (S.voice?.ch === e.channelId && S.voice.joined) { leaveVoice(true); if (e.moved) toast('The call moved to your other device'); } break;
      case 'voice.state': {
        for (const c of S.communities) for (const ch of c.channels) if (ch.id === e.channelId) { ch.voiceUsers = e.users; ch.voiceMedia = e.media ?? {}; }
        if (S.voice?.ch === e.channelId && !S.voice.away) for (const id of [...S.voice.peers.keys()]) if (!e.users.includes(id) && Date.now() > S.voice.settle) dropPeer(id);
        drawSidebar(); drawPeople(); drawElsewhere(); break;
      }
      case 'sfu.response': case 'sfu.event':
        if (S.voice?.ch === e.channelId) S.voice.forwarder?.handle(e);
        break;
      case 'voice.peers':
        if (S.voice?.ch === e.channelId) {
          S.voice.joined = true;
          if (e.sfu) { if (S.voice.away) { S.voice.away = false; clearTimeout(S.voice.awayTimer); } stopForwarding(S.voice); startForwarding(S.voice); announceMedia(); }
          else if (S.voice.away) backInCall(e.peers);
          else for (const id of e.peers) makePeer(id);
          drawPeople();
        }
        break;
      case 'voice.signal': handleSignal(e.from, e.data); break;
      case 'error': toast(e.error); if (S.voice && !S.voice.joined) leaveVoice(true); break;
      case 'pong': break;
      case 'shelf.changed': S.shelf?.changed(e.version).catch(() => {}); break;
      case 'community.badge': toast(e.approved ? `${e.name} is ${e.kind === 'partner' ? 'a Converune partner' : 'verified'} now!` : `The application for ${e.name} was not approved this time. Look under Manage.`, 9000); await refresh(); break;
      case 'verification': case 'badges': try { S.me = (await api('GET', '/me')).user; newRelics(newBadges()); if (e.type === 'verification' && !e.approved) toast('Your verification application was not approved this time. Look under Badges in Settings.', 9000); for (const [id, m] of S.msgs) if (m.authorId === S.me.id) S.msgs.set(id, { ...m, badges: S.me.badges }); render(); await refresh(); } catch { /* next time */ } break;
    }
  };
  ws.onclose = (ev) => {
    if (S.voice) { if (ev.code === 4401) { leaveVoice(true); toast('The call ended because you were signed out.'); } else holdCall(); }
    $('#conn').className = '';
    if (ev.code === 4401) { // signed out, it says. A guest has nothing but this sign-in, so make sure before it is thrown away: a refusal from the server itself does that, nothing else.
      api('GET', '/me').then(() => setTimeout(connect, 1000), (e) => { if (S.token && e.status !== 401) setTimeout(connect, 3000); }); return;
    }
    $('#conn').textContent = 'reconnecting…'; setTimeout(connect, Math.min(S.voice ? 3000 : 15000, 500 * 2 ** S.retry++));
  };
}
const wsSend = (o) => S.ws?.readyState === 1 && S.ws.send(JSON.stringify(o));

// ---------- voice, video and screen sharing (WebRTC mesh; media is peer-to-peer, the server only relays signalling) ----------
// Every peer connection uses "perfect negotiation" so either side can add or remove a camera or screen at any moment.
// Each outgoing video stream is announced with a small {meta:{id,kind}} signal sent *before* its tracks, so the receiver
// knows whether a stream is a camera or a screen. A stream with no announcement is the microphone.
S.mic = { muted: false, deaf: false };
const voiceChan = () => (S.voice ? S.communities.flatMap((c) => c.channels).find((c) => c.id === S.voice.ch) : null);
const mediaBadges = (m) => [m?.screen ? el('span', { className: 'rtag live', textContent: 'LIVE' }) : null, m?.camera ? el('span', { className: 'ib' }, icon('video')) : null, m?.deaf ? el('span', { className: 'ib off' }, icon('headphonesoff')) : m?.muted ? el('span', { className: 'ib off' }, icon('micoff')) : null].filter(Boolean);
async function getMic() {
  const base = { echoCancellation: prefs.echo, noiseSuppression: prefs.noise, autoGainControl: prefs.agc };
  if (prefs.micId) try { return await navigator.mediaDevices.getUserMedia({ audio: { ...base, deviceId: { exact: prefs.micId } } }); } catch { /* that device is gone: use the default */ }
  return navigator.mediaDevices.getUserMedia({ audio: base });
}
function setSink(a, plain) { if (a.setSinkId && (prefs.speakerId || plain)) a.setSinkId(plain ? '' : prefs.speakerId).catch(() => {}); a.volume = Math.max(0, Math.min(1, prefs.volume / 100)); }
const mediaCounter = {value:0};
function updateForwarding(v) {
  if (!v.forwarder) return;
  const allowed = !v.stage || v.speakers.has(S.me.id);
  v.forwarder.set('mic',allowed && v.stream.getAudioTracks()[0]);
  v.forwarder.set('camera',allowed && v.local.camera?.getVideoTracks()[0]);
  v.forwarder.set('screen',allowed && v.local.screen?.getVideoTracks()[0]);
  v.forwarder.set('screenAudio',allowed && v.local.screen?.getAudioTracks()[0]);
}
function adjustForwardAudio(v, lost) {
  for (const [audio,id] of v?.receivers ?? []) {
    setSink(audio, lost); audio.volume *= userVol(id); audio.muted = S.mic.deaf || S.blocked.has(id);
  }
}
async function startForwarding(v) {
  // A lost connection to the media server is made again, three times at most; then the reason is told.
  let mine = null;
  const fail = e => { if (S.voice !== v || v.away || (mine && v.forwarder !== mine)) return; if ((v.redo = (v.redo ?? 0) + 1) <= 3) { stopForwarding(v); v.joined = false; drawPeople(); return void setTimeout(() => { if (S.voice === v && !v.away) wsSend({ type: 'voice.join', channelId: v.ch }); }, 700 * v.redo); } toast(e.message); leaveVoice(); };
  try {
    const {forward} = await import('./forward.js');
    if (S.voice !== v) return;
    v.receivers = new Map();
    mine = v.forwarder = forward(v.ch,wsSend,{iceServers:S.config.iceServers,iceTransportPolicy:prefs.route !== 'direct' && hasTurn(S.config) ? 'relay' : 'all'},{ // people only ever meet the server here, never each other
      counter:mediaCounter,fail,warn:e => toast(e.message),
      receive(id,source,stream) {
        if (source === 'mic' || source === 'screenAudio') {
          const audio = el('audio',{autoplay:true,srcObject:stream});
          v.receivers.set(audio,id); adjustForwardAudio(v); $('#audio').append(audio);
          if (source === 'mic') watch(id,stream);
          return () => { audio.remove(); audio.srcObject = null; v.receivers.delete(audio); if (source === 'mic' && S.voice === v) unwatch(id); };
        }
        addTile(id,S.names.get(id) ?? 'Member',source,stream,false);
        return () => { if (S.voice === v) removeTile(stream.id); };
      },
    });
    updateForwarding(v);
    await mine.start(); if (v.forwarder === mine) setTimeout(() => { if (v.forwarder === mine) v.redo = 0; }, 20_000);
  } catch(e) { fail(e); }
}
function stopForwarding(v) { v.forwarder?.close(); v.forwarder = null; for (const [id, t] of [...v.tiles]) if (!t.local) removeTile(id); }
/** Why there is no microphone, and what helps. */
const micTrouble = (e) => e.name === 'NotAllowedError' ? 'Your microphone is blocked for this site. To talk, allow it in the browser\'s settings for this site.'
  : e.name === 'NotFoundError' ? 'No microphone was found. To talk, plug one in.' : e.name === 'NotReadableError' ? 'Your microphone is being used by something else. To talk, close that first.' : 'Your microphone could not be started.';
/** Somebody who cannot talk can still be there and hear everyone. They send silence until a microphone is turned on. */
async function justListen(ch, e) {
  $('#toast').classList.remove('show'); const AC = window.AudioContext || window.webkitAudioContext;
  if (!await ask(`Join ${ch.name} and just listen?`, [], { needsOk: true, ok: 'Just listen', cancel: 'Not now', content: el('p', { textContent: (inApp ? `${inApp}'s browser may not allow microphones. To talk, open Converune in ${realBrowser}.` : micTrouble(e)) + ' You can hear everyone without it, and turn it on later with the microphone button.' }) }) || !AC) return null;
  const ac = new AC(); ac.resume?.().catch(() => {}); return { ac, stream: ac.createMediaStreamDestination().stream };
}
async function joinVoice(ch) {
  if (S.voice?.ch === ch.id) return;
  if (S.config.sfu && !recalled('media','consent')) {
    const accepted = await ask('Server-forwarded call',[],{needsOk:true,ok:'Join',cancel:'Cancel',content:el('p',{textContent:'This server forwards audio and video. The operator can access call media. Text chat encryption is unchanged. Remember this choice on this browser?'})});
    if (!accepted) return;
    remember('media','consent','yes');
  }
  await leaveVoice();
  if (S.joiningCall) return; S.joiningCall = true; // the phone may be asking about the microphone: a second tap must not start a second call
  let stream; toast(`Joining ${ch.name}…`, 60_000);
  const ways = api('GET', '/voice/ice').then((r) => r.iceServers, () => S.config.iceServers); let iceServers;
  let quiet = null;
  try {
    try { stream = await getMic(); } catch (e) { quiet = await justListen(ch, e); if (!quiet) return; stream = quiet.stream; }
    iceServers = await ways;
  } finally { S.joiningCall = false; $('#toast').classList.remove('show'); }
  if (S.ws?.readyState !== WebSocket.OPEN) { stream.getTracks().forEach(t => t.stop()); quiet?.ac.close(); return toast('Reconnect before joining a call'); }
  // An IP address says roughly where somebody lives, so nobody in a call learns it unless they choose to connect directly.
  // Hidden, everything goes through a relay; without one (solo) voice goes through this server and no direct connection is ever opened.
  const hide = prefs.route !== 'direct' || S.me.teen || S.me.needsAge, solo = hide && !S.config.sfu && !hasTurn({ iceServers });
  S.voice = { hide, solo, iceServers, settle: 0, hard: new Set(), // people who could not be reached directly
     stage: ch.kind === 'stage', speakers: new Set(), hands: new Set(), hand: false, ch: ch.id, name: ch.name, stream, peers: new Map(), joined: false, local: {}, tiles: new Map(), meters: new Map(), speaking: new Set(), pttDown: false, pttTimer: 0, ac: quiet?.ac ?? null, listening: !!quiet, wasMuted: S.mic.muted, meterTimer: setInterval(tickMeters, 90) };
  $('#voicebar').hidden = false; $('#callname').textContent = ch.name; $('#voicelabel').textContent = ch.name + (S.config.sfu ? ' · server forwarded' : hide ? ' · IP address hidden' : ' · direct');
  $('#vscreen').hidden = !navigator.mediaDevices.getDisplayMedia; syncMediaButtons();
  watch(S.me.id, stream); applyMic(); minding(stream); keepAwake();
  wsSend({ type: 'voice.join', channelId: ch.id }); announceMedia(); part('calls').then((x) => S.voice && x.start()).catch(() => {});
  drawSidebar(); drawStage(); drawPeople(); drawStageBar();
}
async function leaveVoice(silent) {
  const v = S.voice; if (!v) return; if (v.listening) S.mic.muted = v.wasMuted;
  v.forwarder?.close(); v.relay?.close?.(); v.lock?.release().catch(() => {}); S.voice = null; clearInterval(v.meterTimer); clearInterval(v.pulse); clearTimeout(v.awayTimer); clearTimeout(v.pttTimer);
  if (!silent) wsSend({ type: 'voice.leave' });
  for (const p of v.peers.values()) { clearTimeout(p.timer); p.pc.close(); p.audio.remove(); }
  v.stream.getTracks().forEach((t) => t.stop());
  for (const st of Object.values(v.local)) st.getTracks().forEach((t) => t.stop());
  for (const t of v.tiles.values()) t.el.remove();
  v.ac?.close().catch(() => {});
  drawStage(); drawPeople(); updateMicUI(); $('#voicebar').hidden = true; drawSidebar();
}
// --- speaking detection: a level meter on every microphone stream (yours and each remote one), measured locally ---
function watch(uid, stream) {
  const v = S.voice; if (!v || !stream.getAudioTracks().length) return; unwatch(uid);
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  v.ac ??= new AC(); v.ac.resume?.().catch(() => {});
  const src = v.ac.createMediaStreamSource(stream), an = v.ac.createAnalyser(); an.fftSize = 512; src.connect(an); // not connected to the output: no double audio
  v.meters.set(uid, { src, an, buf: new Uint8Array(an.fftSize), until: 0 });
}
function unwatch(uid) { const v = S.voice, m = v?.meters.get(uid); if (!m) return; try { m.src.disconnect(); } catch { /* closed */ } v.meters.delete(uid); setSpeaking(uid, false); }
function setSpeaking(uid, on) {
  const v = S.voice; if (!v || v.speaking.has(uid) === on) return;
  on ? v.speaking.add(uid) : v.speaking.delete(uid);
  for (const n of document.querySelectorAll(`[data-uid="${uid}"]`)) n.classList.toggle('speaking', on);
}
function tickMeters() {
  const v = S.voice; if (!v) return; const now = performance.now();
  for (const [uid, m] of v.meters) {
    m.an.getByteTimeDomainData(m.buf); let sum = 0; for (const x of m.buf) { const d = (x - 128) / 128; sum += d * d; }
    if (Math.sqrt(sum / m.buf.length) > 0.025) m.until = now + 350; // hold briefly so words do not flicker
    setSpeaking(uid, now < m.until);
  }
}
// --- mute, deafen, push-to-talk ---
function applyMic() {
  const v = S.voice; if (v?.listening) S.mic.muted = true; // there is nothing to unmute yet
  if (v) {
    const open = !S.mic.muted && !S.mic.deaf && (!prefs.ptt || v.pttDown) && (!v.stage || v.speakers.has(S.me.id));
    v.stream.getAudioTracks().forEach((t) => { t.enabled = open; });
    updateForwarding(v); adjustForwardAudio(v);
    for (const p of v.peers.values()) p.audio.muted = S.mic.deaf || S.blocked.has(p.id); // iPhones do not let a page change the volume, but muting works
    for (const t of v.tiles.values()) if (!t.local) { const vid = t.el.querySelector('video'); if (vid) vid.muted = S.mic.deaf; }
  }
  updateMicUI();
}
function updateMicUI() {
  const v = S.voice, off = S.mic.muted || S.mic.deaf;
  const um = $('#umute'), ud = $('#udeaf');
  setIcon(um, off ? 'micoff' : 'mic', off ? 'Unmute microphone' : 'Mute microphone'); um.setAttribute('aria-pressed', String(off)); um.classList.toggle('on', off);
  setIcon(ud, S.mic.deaf ? 'headphonesoff' : 'headphones', S.mic.deaf ? 'Undeafen' : 'Deafen'); ud.setAttribute('aria-pressed', String(S.mic.deaf)); ud.classList.toggle('on', S.mic.deaf);
  const cm = $('#cmute'); setIcon(cm, off ? 'micoff' : 'mic', off ? 'Unmute' : 'Mute'); cm.setAttribute('aria-pressed', String(off)); cm.classList.toggle('on', off);
  $('#vptt').hidden = !(v && prefs.ptt); $('#vptt').classList.toggle('active', !!v?.pttDown);
  drawMe();
}
function pttSet(down) {
  const v = S.voice; if (!v || !prefs.ptt) return; clearTimeout(v.pttTimer);
  if (down) { v.pttDown = true; applyMic(); } else v.pttTimer = setTimeout(() => { v.pttDown = false; applyMic(); }, prefs.pttRelease);
}
const typing = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
// the desktop app (Rust) pushes a global hotkey into the page as a one-way event; it works while the window is unfocused
addEventListener('converune-ptt', (e) => pttSet(e.detail === true));
addEventListener('keydown', (e) => { if (!prefs.ptt || !S.voice || e.code !== prefs.pttKey || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; if (typing(e.target) && e.key.length === 1) return; e.preventDefault(); pttSet(true); });
addEventListener('keyup', (e) => { if (e.code === prefs.pttKey) pttSet(false); });
addEventListener('blur', () => pttSet(false)); // browsers only deliver keys to the focused page, so letting go elsewhere must also release
$('#vptt').onpointerdown = (e) => { e.preventDefault(); pttSet(true); }; $('#vptt').onpointerup = $('#vptt').onpointerleave = () => pttSet(false);
$('#umute').onclick = async () => { if (S.voice?.listening) { const v = S.voice; await switchMic(); if (v.listening || S.voice !== v) return; S.mic.muted = true; } S.mic.muted = !(S.mic.muted || S.mic.deaf); if (!S.mic.muted) S.mic.deaf = false; applyMic(); announceMedia(); };
$('#udeaf').onclick = () => { S.mic.deaf = !S.mic.deaf; applyMic(); announceMedia(); };
async function switchMic() {
  const v = S.voice; if (!v) return;
  let st; try { st = await getMic(); } catch (e) { return toast(micTrouble(e), 6000); }
  if (S.voice !== v) return st.getTracks().forEach((x) => x.stop()); v.listening = false; const t = st.getAudioTracks()[0];
  for (const p of v.peers.values()) for (const snd of p.micSenders) snd.replaceTrack(t).catch(() => {});
  v.stream.getTracks().forEach((x) => { x.onended = null; x.stop(); }); v.stream = st; v.relay?.setMic?.(st); unwatch(S.me.id); watch(S.me.id, st); applyMic(); minding(st);
}
function applySpeaker(lost = !prefs.speakerId) { adjustForwardAudio(S.voice, lost); for (const p of S.voice?.peers.values() ?? []) { setSink(p.audio, lost); p.audio.volume *= userVol(p.id); } for (const t of S.voice?.tiles.values() ?? []) { const vid = t.el.querySelector('video'); if (vid && !t.local) setSink(vid, lost); } }
// --- peer connections ---
const userVol = (id) => { if (S.blocked.has(id)) return 0; const v = prefs.vol?.[id]; return typeof v === 'number' && v >= 0 && v <= 1 ? v : 1; };
async function volumeDialog(id) {
  const name = S.names.get(id) ?? 'someone';
  const slider = el('input', { type: 'range', min: '0', max: '100', value: String(Math.round(userVol(id) * 100)), 'aria-label': 'Volume for ' + name });
  const out = el('output', { textContent: slider.value + '%' });
  slider.oninput = () => { const v = Number(slider.value) / 100; prefs.vol = { ...prefs.vol, [id]: v }; savePrefs(); const p = S.voice?.peers.get(id); if (p) p.audio.volume = v; adjustForwardAudio(S.voice); out.textContent = slider.value + '%'; };
  await ask('Volume: ' + name, [], { content: el('div', { className: 'vol' }, slider, out, el('p', { className: 'hint', textContent: 'Only changes what you hear, on this device. Maximum is 100%.' })) });
}
/** Stands in for a connection that must not be made. */
const noPath = () => { const sender = { replaceTrack: async () => {}, getParameters: () => ({}), setParameters: async () => {} }; return { connectionState: 'new', signalingState: 'stable', addTrack: () => sender, removeTrack() {}, restartIce() {}, close() {}, getStats: async () => new Map() }; };
/** What a hidden person's browser found out about reaching them, with everything but the relay's own address taken out. */
const cloak = (line) => (/ typ relay\b/.test(line) ? line.replace(/ raddr \S+ rport \d+/, ' raddr 0.0.0.0 rport 0') : null);
const cloakCandidate = (c) => { const candidate = c.candidate && cloak(c.candidate); return candidate ? { candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex, usernameFragment: c.usernameFragment } : null; };
const cloakSdp = (d) => ({ type: d.type, sdp: d.sdp.split('\r\n').map((l) => (l.startsWith('a=candidate:') ? cloak(l) : /^(c=IN|a=rtcp:)/.test(l) ? l.replace(/IP[46] \S+$/, 'IP4 0.0.0.0') : l)).filter((l) => l !== null).join('\r\n') });
function makePeer(id) {
  const v = S.voice; if (!v) return null;
  if (v.peers.has(id)) return v.peers.get(id);
  const pc = v.solo ? noPath() : new RTCPeerConnection({ iceServers: v.iceServers, iceTransportPolicy: v.hide ? 'relay' : 'all' });
  const audio = el('audio', { autoplay: true }); audio.muted = S.mic.deaf || S.blocked.has(id); setSink(audio); audio.volume *= userVol(id); $('#audio').append(audio);
  const peer = { id, pc, audio, own: crypto.randomUUID(), tries: 0, direct: null, queue: [], meta: new Map(), senders: new Map(), micSenders: [], making: false, ignore: false, polite: S.me.id < id };
  v.peers.set(id, peer);
  peer.micSenders = v.stream.getTracks().map((t) => pc.addTrack(t, v.stream));
  for (const [kind, st] of Object.entries(v.local)) sendStream(id, peer, kind, st);
  const says = () => (v.hide ? cloakSdp(pc.localDescription) : pc.localDescription); peer.says = says;
  pc.onicecandidate = (e) => { const candidate = e.candidate && (v.hide ? cloakCandidate(e.candidate) : e.candidate); if (candidate) wsSend({ type: 'voice.signal', to: id, data: { candidate, pc: peer.own } }); };
  pc.onconnectionstatechange = () => pathChanged(peer);
  peer.timer = setTimeout(() => useRelay(peer), v.solo ? 0 : v.hard.has(id) ? 700 : 3000); // speech should not wait for a way through that may not exist
  pc.onnegotiationneeded = async () => {
    try { peer.making = true; await pc.setLocalDescription(); wsSend({ type: 'voice.signal', to: id, data: { sdp: says(), pc: peer.own } }); }
    catch (err) { console.warn('voice negotiation error', err?.name); } finally { peer.making = false; }
  };
  pc.ontrack = (e) => {
    const stream = e.streams[0]; if (!stream) return;
    const kind = peer.meta.get(stream.id);
    if (!kind) { peer.direct = stream; if (!v.relay?.has?.(id) || pc.connectionState === 'connected') hear(peer, stream); return; } // the microphone
    addTile(id, S.names.get(id) ?? 'someone', kind, stream, false);
    stream.onremovetrack = () => { if (!stream.getTracks().length) removeTile(stream.id); };
  };
  return peer;
}
// --- finding a way through: directly, or by voice through the server, and back when things get better ---
const hasTurn = (v) => v.iceServers.some((s) => [s.urls].flat().some((u) => /^turns?:/i.test(u)));
function hear(peer, stream) {
  if (peer.audio.srcObject !== stream) { peer.audio.srcObject = stream; watch(peer.id, stream); }
  peer.audio.play().catch((e) => { if (e.name !== 'NotAllowedError' || S.voice?.blocked) return; S.voice.blocked = true; toast('Tap anywhere to hear the call', 20_000); addEventListener('pointerdown', () => { if (S.voice) { S.voice.blocked = false; for (const p of S.voice.peers.values()) p.audio.play().catch(() => {}); } }, { once: true }); });
}
async function useRelay(peer, key) {
  const v = S.voice; if (!v || v.peers.get(peer.id) !== peer || v.forwarder || !v.ac || (!key && peer.pc.connectionState === 'connected')) return;
  v.hard.add(peer.id);
  try {
    if (!v.relay) { v.relay = import('./relay.js').then(({ Relay }) => new Relay({ me: S.me.id, ac: v.ac, stream: v.stream, post: (b) => { if (S.ws?.readyState === 1 && S.ws.bufferedAmount < 32_000) S.ws.send(b); }, signal: (to, data) => wsSend({ type: 'voice.signal', to, data }) })); v.relay = await v.relay; if (S.voice !== v) return v.relay.close(); }
    const relay = await v.relay; if (S.voice !== v || v.peers.get(peer.id) !== peer) return;
    const had = relay.has(peer.id), stream = relay.start(peer.id); if (key && await relay.agree(peer.id, key) && had) relay.again(peer.id); // they may have started over and not know this side's key
    if (peer.pc.connectionState !== 'connected') hear(peer, stream);
  } catch (e) { console.warn('voice relay unavailable', e?.message); }
  drawPeople();
}
function pathChanged(peer) {
  const v = S.voice; if (!v || v.peers.get(peer.id) !== peer) return; const now = peer.pc.connectionState; clearTimeout(peer.timer);
  if (now === 'connected') {
    peer.tries = 0; peer.timer = setTimeout(() => { if (v.relay?.has?.(peer.id)) { if (peer.direct) hear(peer, peer.direct); wsSend({ type: 'voice.signal', to: peer.id, data: { relay: { direct: true } } }); if (peer.theyHear) v.relay.stop(peer.id); } drawPeople(); }, 1500);
  } else if (now === 'disconnected' || now === 'failed') peer.theyHear = false;
  if (now === 'disconnected') { useRelay(peer); peer.timer = setTimeout(() => findPath(peer), 2500); } // the relay first, so the silence is short
  else if (now === 'failed') findPath(peer);
  drawPeople();
}
function findPath(peer) { // keep trying, less and less often, while the relay carries the voices
  const v = S.voice; if (!v || v.peers.get(peer.id) !== peer || peer.pc.connectionState === 'connected') return;
  useRelay(peer); if (S.ws?.readyState === 1 && !v.away) peer.pc.restartIce();
  peer.timer = setTimeout(() => findPath(peer), Math.min(60_000, 8000 * 2 ** peer.tries++));
}
/** The connection to the server is gone, but the people in the call may still hear each other. Hold on for a while. */
function holdCall() {
  const v = S.voice; if (v.away) return; v.away = true; v.joined = false; if (v.forwarder) stopForwarding(v); drawPeople();
  v.awayTimer = setTimeout(() => { leaveVoice(true); toast('The call ended: Converune could not be reached for 45 seconds.'); }, 45_000);
}
function backInCall(ids) {
  const v = S.voice; v.away = false; clearTimeout(v.awayTimer); v.settle = Date.now() + 8000; // after a restart of the server everybody comes back one by one
  setTimeout(() => { if (S.voice !== v || v.away) return; const here = voiceChan()?.voiceUsers; if (here) for (const id of [...v.peers.keys()]) if (!here.includes(id)) dropPeer(id); }, 8500);
  for (const id of ids) {
    const p = v.peers.get(id); if (p && p.pc.connectionState === 'connected' && p.pc.signalingState === 'stable') continue;
    if (p) dropPeer(id); makePeer(id); // what was said while away is lost, so start this one again
  }
  announceMedia();
}
/** A phone that changed network often does not notice that its old connection is dead, so ask, and start a new one if nobody answers. */
function rewire() { const ws = S.ws; if (!ws) return; ws.onmessage = ws.onclose = null; try { ws.close(4000); } catch { /* already gone */ } if (S.voice) holdCall(); $('#conn').className = ''; $('#conn').textContent = 'reconnecting…'; S.retry = 0; connect(); }
/** Seconds to the server and back, or null when it does not answer in time. */
const pingTime = () => new Promise((done) => { const t = performance.now(), ws = S.ws; if (ws?.readyState !== 1) return done(null); const end = (x) => { clearTimeout(late); ws.removeEventListener('message', got); done(x); }, got = (ev) => { if (ev.data === '{"type":"pong"}') end((performance.now() - t) / 1000); }, late = setTimeout(() => end(null), 3000); ws.addEventListener('message', got); wsSend({ type: 'ping' }); });
/** Starts every connection of this call again, without leaving it. */
function reconnectCall() { const v = S.voice; if (!v || v.away) return; if (v.forwarder) { stopForwarding(v); v.joined = false; wsSend({ type: 'voice.join', channelId: v.ch }); return drawPeople(); } for (const id of [...v.peers.keys()]) { dropPeer(id); makePeer(id); } drawPeople(); }
function stillThere(wait = 5000) { const ws = S.ws; if (ws?.readyState !== 1) return; const asked = Date.now(); wsSend({ type: 'ping' }); setTimeout(() => { if (S.ws === ws && ws.readyState === 1 && !(S.heard >= asked)) rewire(); }, wait); }
addEventListener('online', () => stillThere(2500)); navigator.connection?.addEventListener?.('change', () => stillThere(2500));
document.addEventListener('visibilitychange', () => { if (document.hidden) return; stillThere(); if (S.voice) { keepAwake(); S.voice.ac?.resume?.().catch(() => {}); for (const p of S.voice.peers.values()) p.audio.play().catch(() => {}); } });
/** A phone call or unplugged headphones can take the microphone away. */
function minding(stream) { const t = stream.getAudioTracks()[0]; if (t) t.onended = () => { if (S.voice?.stream === stream) switchMic(); }; const v = S.voice; v.pulse ??= setInterval(() => stillThere(), 10_000); }
async function keepAwake() { const v = S.voice; if (!v || document.hidden || (v.lock && !v.lock.released)) return; try { v.lock = await navigator.wakeLock?.request('screen'); if (S.voice !== v) v.lock?.release(); } catch { /* not allowed here */ } }
/** What to say about somebody whose voice is not simply there. */
function pathNote(id) {
  const v = S.voice; if (v.away) return 'reconnecting…'; const p = v.peers.get(id); if (v.weak?.has(id)) return 'weak connection'; if (!p || p.pc.connectionState === 'connected') return '';
  return v.relay?.people?.get(id)?.open ? (v.solo ? '' : 'voice only') : 'connecting…';
}
function dropPeer(id) { const v = S.voice, p = v?.peers.get(id); if (!p) return; clearTimeout(p.timer); v.relay?.stop?.(id); p.pc.close(); p.audio.remove(); v.peers.delete(id); unwatch(id); for (const [sid, t] of [...v.tiles]) if (t.userId === id) removeTile(sid); }
// One at a time for each person. Handled side by side, an offer that arrives while the answer before it is still being taken in
// looks like two people talking at once and is thrown away: whoever joined then never saw a camera that was already on.
const signalLine = new Map();
function handleSignal(from, data) { const next = (signalLine.get(from) ?? Promise.resolve()).then(() => takeSignal(from, data)).catch((e) => console.warn('voice signal error', e?.name)); signalLine.set(from, next); }
async function takeSignal(from, data) {
  if (!S.voice) return;
  let peer = makePeer(from); if (!peer) return;
  if (data.relay) { // they need the voice relay, or no longer do
    if (typeof data.relay.key === 'string' && data.relay.key.length < 200) { useRelay(peer, data.relay.key); return; } // not waited for: it may have to load first
    peer.theyHear = data.relay.direct === true; if (peer.theyHear && peer.pc.connectionState === 'connected') { if (peer.direct) hear(peer, peer.direct); S.voice.relay?.stop?.(from); drawPeople(); } return;
  }
  if (S.voice.solo) return; // they may be willing to connect directly; this side is not
  if (typeof data.pc === 'string') {
    if (data.sdp && peer.remote && peer.remote !== data.pc) { dropPeer(from); peer = makePeer(from); } // they started over, so this side does too
    if (data.sdp) peer.remote = data.pc; else if (peer.remote && peer.remote !== data.pc) return;
  }
  const pc = peer.pc;
  try {
    if (data.meta) { if (typeof data.meta.id === 'string' && ['camera', 'screen'].includes(data.meta.kind)) peer.meta.set(data.meta.id, data.meta.kind); return; }
    if (data.gone) { peer.meta.delete(data.gone); removeTile(data.gone); return; }
    if (data.sdp) {
      const collision = data.sdp.type === 'offer' && (peer.making || pc.signalingState !== 'stable');
      peer.ignore = !peer.polite && collision; if (peer.ignore) return;
      await pc.setRemoteDescription(data.sdp);
      for (const c of peer.queue.splice(0)) await pc.addIceCandidate(c);
      if (data.sdp.type === 'offer') { await pc.setLocalDescription(); wsSend({ type: 'voice.signal', to: from, data: { sdp: peer.says(), pc: peer.own } }); }
    } else if (data.candidate) {
      if (!pc.remoteDescription) peer.queue.push(data.candidate);
      else try { await pc.addIceCandidate(data.candidate); } catch (err) { if (!peer.ignore) throw err; }
    }
  } catch (err) { console.warn('voice signal error', err?.name, err?.message); }
}
function sendStream(id, peer, kind, stream) {
  wsSend({ type: 'voice.signal', to: id, data: { meta: { id: stream.id, kind } } });
  peer.senders.set(stream.id, stream.getTracks().map((t) => {
    const sender = peer.pc.addTrack(t, stream);
    if (t.kind === 'video') { // a mesh uploads one copy per person, so cap the rate; text stays crisp, motion may soften
      try { const p = sender.getParameters(); if (!p.encodings?.length) p.encodings = [{}]; p.encodings[0].maxBitrate = kind === 'screen' ? screenBits() : prefs.camQuality === '1080' ? 4_000_000 : 1_500_000; p.degradationPreference = kind === 'screen' ? 'maintain-resolution' : 'balanced'; sender.setParameters(p).catch(() => {}); } catch { /* not supported */ }
    }
    return sender;
  }));
}
function startLocal(kind, stream) {
  const v = S.voice; if (!v) { stream.getTracks().forEach((t) => t.stop()); return; }
  v.local[kind] = stream; updateForwarding(v);
  stream.getVideoTracks()[0]?.addEventListener('ended', () => stopLocal(kind, stream)); // the browser's own "Stop sharing" button
  addTile(S.me.id, S.me.username, kind, stream, true);
  for (const [id, peer] of v.peers) sendStream(id, peer, kind, stream);
  const blind = [...v.peers].filter(([id]) => v.peers.get(id)?.pc.connectionState !== 'connected' && v.relay?.people?.get(id)?.open && !v.solo).map(([id]) => S.names.get(id) ?? 'someone'); if (blind.length) toast(`${blind.join(', ')} can hear you but not see this: only voice gets through between you.`);
  announceMedia();
}
function stopLocal(kind, only) {
  const v = S.voice; const stream = v?.local[kind]; if (!stream || (only && only !== stream)) return;
  delete v.local[kind]; updateForwarding(v);
  stream.getTracks().forEach((t) => t.stop());
  for (const [id, peer] of v.peers) {
    for (const sender of peer.senders.get(stream.id) ?? []) try { peer.pc.removeTrack(sender); } catch { /* already gone */ }
    peer.senders.delete(stream.id);
    wsSend({ type: 'voice.signal', to: id, data: { gone: stream.id } });
  }
  removeTile(stream.id); announceMedia();
}
function announceMedia() { const v = S.voice; if (!v) return; wsSend({ type: 'voice.media', camera: !!v.local.camera, screen: !!v.local.screen, muted: S.mic.muted, deaf: S.mic.deaf }); syncMediaButtons(); }
function syncMediaButtons() {
  const v = S.voice;
  for (const [id, kind, on, off, ic] of [['#vcam', 'camera', 'Stop camera', 'Turn on camera', 'video'], ['#ccam', 'camera', 'Stop camera', 'Turn on camera', 'video'], ['#vscreen', 'screen', 'Stop sharing', 'Share your screen', 'screen']]) { const b = $(id), live = !!v?.local[kind]; setIcon(b, ic, live ? on : off); b.setAttribute('aria-pressed', String(live)); b.classList.toggle('on', live); }
}
/** Pictures are too much for this server to pass on, and sending them directly would show everybody's address. */
function noPictures() { ask('Camera and screen sharing are not on yet', [], { ok: 'Close', content: el('div', {}, el('p', { textContent: 'Your IP address is hidden from the others in this call. Voice works like that already. Camera and screen sharing need a call relay, and this server does not have one yet.' }), S.me.isAdmin ? el('p', {}, 'You can add one: ', el('a', { href: BASE + '/admin#h-turn', textContent: 'admin page, Call relay' }), '. It then works for everyone in new calls.') : null) }); }
async function toggleCamera() {
  const v = S.voice; if (!v) return;
  if (v.local.camera) return stopLocal('camera');
  if (v.solo) return noPictures();
  const hd = prefs.camQuality === '1080', base = { width: { ideal: hd ? 1920 : 1280 }, height: { ideal: hd ? 1080 : 720 }, frameRate: { ideal: 30 } }; let stream;
  try {
    if (prefs.camId) try { stream = await navigator.mediaDevices.getUserMedia({ video: { ...base, deviceId: { exact: prefs.camId } } }); } catch { /* that camera is gone */ }
    stream ??= await navigator.mediaDevices.getUserMedia({ video: base });
  } catch (e) { return toast(e.name === 'NotAllowedError' ? 'Camera blocked. Allow camera access for this site and try again.' : 'Camera unavailable: ' + (e.message || e.name)); }
  startLocal('camera', stream);
}
async function toggleScreen() {
  const v = S.voice; if (!v) return;
  if (v.local.screen) return stopLocal('screen');
  if (v.solo) return noPictures();
  let stream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: Number(prefs.fps ?? 30) }, width: { ideal: Math.round(Number(prefs.resolution ?? 1080)*16/9) }, height: { ideal: Number(prefs.resolution ?? 1080) } }, audio: prefs.shareAudio !== 'no' }); }
  catch (e) { if (e.name === 'NotAllowedError' || e.name === 'AbortError') return; return toast('Screen sharing unavailable: ' + (e.message || e.name)); }
  if (stream.getVideoTracks()[0]) stream.getVideoTracks()[0].contentHint = 'detail';
  startLocal('screen', stream);
}
// --- stage: who is in the call, and a tile per camera or screen. Click a tile to enlarge it. ---
function drawPeople() {
  const box = $('#voicepeople'), v = S.voice;
  if (!v) return box.replaceChildren();
  $('#callbar b').textContent = v.away ? 'Reconnecting…' : v.joined ? 'In a call' : 'Joining…'; $('#voicebar .vtxt b').textContent = v.away ? 'Reconnecting…' : 'Voice connected';
  const ch = voiceChan(), ids = ch?.voiceUsers?.length ? ch.voiceUsers : [S.me.id];
  box.replaceChildren(...ids.map((id) => el('span', { className: 'chip' + (v.speaking.has(id) ? ' speaking' : ''), 'data-uid': id, ...(id !== S.me.id ? { tabIndex: 0, role: 'button', title: 'Adjust volume', onclick: () => volumeDialog(id), onkeydown: (e) => { if (e.key === 'Enter') volumeDialog(id); } } : {}) }, avatar(S.names.get(id) ?? S.me.username), el('span', { textContent: id === S.me.id ? 'You' : (S.names.get(id) ?? 'someone') }), id !== S.me.id && pathNote(id) ? el('small', { className: 'pathnote', textContent: pathNote(id) }) : null, ...mediaBadges(ch?.voiceMedia?.[id]))));
}
function addTile(userId, name, kind, stream, local) {
  const v = S.voice; if (!v || v.tiles.has(stream.id)) return;
  const video = el('video', { autoplay: true, playsInline: true, muted: local || S.mic.deaf }); video.srcObject = stream; video.play().catch(() => {}); if (!local) setSink(video);
  const label = (local ? 'You' : name) + (kind === 'screen' ? ' · screen' : '');
  const full = el('button', { className: 'ghost tfull', type: 'button', textContent: 'Full screen', 'aria-label': 'Full screen: ' + label, onclick: (ev) => { ev.stopPropagation(); fig.requestFullscreen?.().catch(() => {}); } });
  const fig = el('figure', { className: 'tile ' + kind + (v.speaking.has(userId) ? ' speaking' : ''), 'data-uid': userId, tabIndex: 0, 'aria-label': label + '. Press Enter to enlarge.' }, video, el('figcaption', { textContent: label }), full);
  const focus = () => { const on = !fig.classList.contains('focus'); for (const t of v.tiles.values()) t.el.classList.remove('focus'); fig.classList.toggle('focus', on); $('#stage .grid').classList.toggle('has-focus', on); };
  if (document.pictureInPictureEnabled) fig.append(el('button',{className:'ghost tfull popvideo', type:'button',textContent:'Pop out',onclick: async e => {
    e.stopPropagation();
    try { if (document.pictureInPictureElement === video) await document.exitPictureInPicture(); else await video.requestPictureInPicture(); } catch { toast('Picture-in-picture is unavailable'); }
  }}));
  fig.onclick = focus; fig.onkeydown = (ev) => { if (ev.key === 'Enter' && ev.target === fig) focus(); };
  v.tiles.set(stream.id, { el: fig, userId, local });
  $('#stage .grid').append(fig); drawStage();
}
function removeTile(streamId) { const t = S.voice?.tiles.get(streamId); if (!t) return; t.el.remove(); S.voice.tiles.delete(streamId); $('#stage .grid').classList.toggle('has-focus', !!$('#stage .tile.focus')); drawStage(); }
/** In a call on another phone or computer: say so, and offer to carry on here. */
function drawElsewhere() {
  const ch = !S.voice && !S.joiningCall && S.me && S.communities.flatMap((c) => c.channels).find((x) => x.voiceUsers?.includes(S.me.id)), box = $('#elsewhere'); box.hidden = !ch; if (ch && box.dataset.ch !== ch.id) box.replaceChildren(el('span', { textContent: `You are in ${ch.name} on another device` }), btn('Move here', () => { closeDrawer(); joinVoice(ch); }, '')); box.dataset.ch = ch?.id ?? '';
}
function drawStage() { drawElsewhere(); $('#stage').hidden = !S.voice; $('#stage .grid').hidden = !S.voice || S.voice.tiles.size === 0; }
$('#vcam').onclick = toggleCamera; $('#vscreen').onclick = toggleScreen;
$('#vleave').onclick = $('#cleave').onclick = () => leaveVoice(); for (const b of [$('#cinfo'), $('#vinfo')]) { setIcon(b, 'gear', 'Call quality and devices'); b.onclick = async () => (await part('calls')).show(); }
$('#ccam').onclick = toggleCamera; $('#cmute').onclick = () => $('#umute').click(); // the same controls, where a thumb can find them on a phone
// Diagnostic hook used by the automated end-to-end test to prove real audio and video flow between browsers.
window.__converune = { cut() { S.ws.close(4000); }, closed(code) { const ws = S.ws, f = ws.onclose; ws.onclose = null; ws.close(4000); f({ code }); }, historySize:() => Math.max(S.raw.size,S.msgs.size), async forwardedStats() { return S.voice?.forwarder?.stats() ?? []; }, relayed() { return [...(S.voice?.relay?.people ?? [])].map(([id, p]) => ({ id, sent: p.sent, pieces: p.pieces, open: !!p.open })); }, async voiceStats() { const out = []; for (const [id, p] of S.voice?.peers ?? []) { let bytes = 0, videoBytes = 0, frames = 0; for (const r of (await p.pc.getStats()).values()) if (r.type === 'inbound-rtp') { if (r.kind === 'audio') bytes += r.bytesReceived; else if (r.kind === 'video') { videoBytes += r.bytesReceived; frames += r.framesDecoded ?? 0; } } out.push({ id, state: p.pc.connectionState, signaling: p.pc.signalingState, ice: p.pc.iceConnectionState, gathering: p.pc.iceGatheringState, remote: !!p.pc.remoteDescription, bytes, videoBytes, frames }); } return out; }, tiles() { return [...(S.voice?.tiles.values() ?? [])].map((t) => ({ kind: [...t.el.classList].find((c) => c === 'camera' || c === 'screen'), user: t.userId })); }, speaking() { return [...(S.voice?.speaking ?? [])]; }, micEnabled() { return S.voice?.stream.getAudioTracks()[0]?.enabled; } };

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  const combo = e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key) ? comboOf(e) : '', what = combo && S.me && !$('#app').hidden && Object.entries(keysNow()).find(([, c]) => c === combo)?.[0];
  if (what) {
    e.preventDefault(); if (!$('#dlg').open && (!e.repeat || /^(prev|next)$/.test(what))) part('palette').then((x) => x.run(what)).catch(() => {});
  } else if (e.key === '/' && !typing && !$('#dlg').open) { e.preventDefault(); $('#text').focus(); }
  // Just start typing: the letter lands in the message box, wherever the last click was.
  else if (e.key.length === 1 && e.key !== ' ' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !$('#dlg').open && !$('#app').hidden && !$('#text').disabled && !document.activeElement?.isContentEditable && !(S.voice && prefs.ptt && e.code === prefs.pttKey)) $('#text').focus();
  else if (e.key === 'Escape') {
    if ($('#channels').classList.contains('open')) {
      $('#channels').classList.remove('open'); $('#menu').setAttribute('aria-expanded','false'); $('#menu').focus();
    } else if (S.replyTo) clearReply(); else if (!$('#dlg').open && !$('#present').hidden) $('#present').click();
  }
});
window.addEventListener('pagehide', () => { if (S.voice) leaveVoice(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.chan) markRead();
  if (document.hidden && S.voice && prefs.ptt) { S.voice.pttDown = false; applyMic(); }
});

// ---------- chrome set-up ----------
for (const [id, name, label] of [['#eventsbtn', 'cal', 'Events'], ['#callbtn', 'phone', 'Start a call'], ['#chanset', 'gear', 'Channel settings'], ['#pinsbtn', 'pin', 'Pinned messages'], ['#schedbtn', 'clock', 'Scheduled messages'], ['#send', 'send', 'Send'], ['#emobtn', 'smile', 'Emoji'], ['#attach', 'plus', 'Attach media'], ['#people', 'users', 'People and encryption codes'], ['#manage', 'sliders', 'Manage rune'], ['#settings', 'gear', 'Settings'], ['#vleave', 'leave', 'Leave voice'], ['#togglemembers', 'users', 'Show or hide member list']]) setIcon($(id), name, label);
setIcon($('#newChannel'), 'plus', 'New channel'); updateMicUI(); syncMediaButtons();
const syncMembersToggle = () => { $('#app').classList.toggle('withmembers', prefs.members); $('#togglemembers').setAttribute('aria-pressed', String(prefs.members)); };
$('#togglemembers').onclick = () => { prefs.members = !prefs.members; savePrefs(); syncMembersToggle(); };
syncMembersToggle();
boot();
