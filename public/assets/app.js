// Converune web client. No framework, no external requests. All user text is rendered with DOM text nodes (never innerHTML).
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
const prefs = Object.assign({ linkPreviews: false, vol: {}, theme: 'auto', accent: '', density: 'comfortable', font: 'serif', motion: 'auto', notify: 'all', quietFrom: '', quietTo: '', muted: [], members: true, ptt: false, pttKey: 'Backquote', pttRelease: 250, micId: '', speakerId: '', camId: '', echo: true, noise: true, agc: true, volume: 100 }, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'));
function applyPrefs() {
  const h = document.documentElement;
  h.dataset.theme = prefs.theme; h.dataset.density = prefs.density; h.dataset.font = prefs.font; h.dataset.motion = prefs.motion;
  if (prefs.accent && prefs.theme !== 'contrast') h.style.setProperty('--ember', prefs.accent); else h.style.removeProperty('--ember');
}
function savePrefs() { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); applyPrefs(); }
applyPrefs();
// ---------- icons (inline SVG, drawn for this project; no icon font or third-party files) ----------
const ICONS = {
  verified: 'M12 2l2.4 2 3.1-.3 1 3 2.7 1.7-1 3 1 3-2.7 1.7-1 3-3.1-.3L12 22l-2.4-2-3.1.3-1-3L2.8 15.6l1-3-1-3 2.7-1.7 1-3 3.1.3z M8.5 12.2l2.4 2.4 4.6-5',
  og: 'M4 4h8l8 8-8 8-8-8z M8.5 8.5h.01',
  pin: 'M9 3h6l-1 6 3 3v2H7v-2l3-3zM12 14v7',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4', micoff: 'M4 4l16 16M9 9v3a3 3 0 0 0 5 2M15 10V6a3 3 0 0 0-5.5-1.7M6 11a6 6 0 0 0 9 5M12 17v4',
  headphones: 'M4 15v-3a8 8 0 0 1 16 0v3M4 15a2 2 0 0 1 2-2h1v6H6a2 2 0 0 1-2-2zM20 15a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2z', headphonesoff: 'M4 4l16 16M4 15v-3a8 8 0 0 1 12-6.9M20 12v3a2 2 0 0 1-2 2h-1M7 13H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h1z',
  video: 'M3 7h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3zM16 11l5-3v8l-5-3', videooff: 'M4 4l16 16M3 7h8M14 8v1M16 11l5-3v8l-3-1.8M14 15v2H3V9',
  screen: 'M3 4h18v12H3zM8 20h8M12 16v4', leave: 'M3 14c4-4 14-4 18 0l-2 3-4-1v-2a9 9 0 0 0-6 0v2l-4 1z',
  cal: 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  plus: 'M12 5v14M5 12h14', login: 'M5 12h14M13 6l6 6-6 6', compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z', mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  users: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a6 6 0 0 1 3 6', hash: 'M5 9h14M5 15h14M10 4L8 20M16 4l-2 16',
  speaker: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11', sliders: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M13 4v4M7 10v4M15 16v4',
};
function icon(name) { const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', ICONS[name]); svg.append(path); return svg; }
function setIcon(btn, name, label) { btn.replaceChildren(icon(name)); if (label) { btn.title = label; btn.setAttribute('aria-label', label); } }

const BADGES = { verified: 'Verified: confirmed by the Converune team', og: 'OG: one of the first people on Converune' };
function badgeEls(list) { return (list ?? []).filter((b) => BADGES[b]).map((b) => { const s = el('span', { className: 'badge2 ' + b, title: BADGES[b], role: 'img' }, icon(b)); s.setAttribute('aria-label', BADGES[b]); return s; }); }
// ---------- state ----------
const S = {
  token: localStorage.getItem('cc_token'), me: null, config: { iceServers: [] },
  communities: [], dms: [], mode: 'community', cur: null, chan: null,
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
  });
  if (raw) return r;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && d.error === 'authentication required' && S.token) signedOut();
    throw Object.assign(new Error(d.error || r.statusText), { status: r.status, data: d });
  }
  return d;
}
let toastTimer;
function toast(t) { const n = $('#toast'); n.textContent = t; n.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => n.classList.remove('show'), 4000); }
function download(name, text) {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove();
}

// ---------- dialogs (native <dialog>: focus trap, Esc to close) ----------
async function ask(title, fields = [], { ok = 'OK', content, onOpen, cancel, needsOk } = {}) {
  // A previous dialog may still be closing; let its queued 'close' event fire first so it cannot resolve this one.
  if ($('#dlg').open) $('#dlg').close();
  await sleep(0);
  return new Promise((resolve) => {
    const d = $('#dlg'), body = $('#dlgBody');
    $('#dlgTitle').textContent = title; $('#dlgOk').textContent = ok; $('#dlgOk').hidden = !fields.length && !needsOk && !content?.dataset?.needsOk;
    $('#dlgCancel').textContent = cancel ?? (fields.length ? 'Cancel' : 'Close');
    body.replaceChildren(...fields.map((f) => el('label', {}, f.label, f.type === 'select'
      ? el('select', { name: f.name }, ...f.options.map(([v, t]) => el('option', { value: v, textContent: t })))
      : el('input', { name: f.name, type: f.type ?? 'text', required: f.required !== false, maxlength: f.max ?? 200, placeholder: f.placeholder ?? '', value: f.value ?? '', autocomplete: 'off' }))));
    if (content) body.append(content);
    const done = () => { d.removeEventListener('close', done); resolve(d.returnValue === 'ok' ? Object.fromEntries(new FormData($('#dlgForm'))) : null); };
    d.addEventListener('close', done); d.returnValue = '';
    d.showModal(); onOpen?.();
    (body.querySelector('input,select') ?? $('#dlgForm button:not([hidden])')).focus();
  });
}
const closeDlg = () => $('#dlg').close();
const section = (title) => el('h3', { textContent: title });
const item = (left, ...acts) => el('div', { className: 'item' }, left, el('span', { className: 'acts' }, ...acts));
const btn = (text, onclick, cls = 'ghost') => el('button', { type: 'button', textContent: text, className: cls, onclick });

// ---------- safe Markdown (DOM only) ----------
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(~~[^~\n]+~~)|(https?:\/\/[^\s<]+)|(@[A-Za-z0-9_]{3,32}|@everyone)|(\|\|[^|\n]+\|\|)|(__[^_\n]+__)/g;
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
    } else if (m[8]) parent.append(el('u', { textContent: t.slice(2, -2) }));
    else parent.append(el('span', { className: t === '@' + S.me?.username || t === '@everyone' ? 'mention me' : 'mention', textContent: t }));
    last = m.index + t.length;
  }
  if (last < s.length) withEmoji(parent, s.slice(last));
}
function md(text) {
  const frag = document.createDocumentFragment();
  for (const part of text.split(/(```[\s\S]*?```)/g)) {
    if (part.length >= 6 && part.startsWith('```') && part.endsWith('```')) { frag.append(el('pre', {}, el('code', { textContent: part.slice(3, -3).replace(/^\n/, '') }))); continue; }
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
function signedOut() { S.token = null; localStorage.removeItem('cc_token'); for (const k of Object.keys(localStorage)) if (k.startsWith('cc_cache_')) localStorage.removeItem(k); location.reload(); }
async function showRecovery(code) {
  await ask('Save your recovery code', [], { cancel: 'I have saved it', content: el('div', {}, el('p', { textContent: 'This is the only way to get back in if you forget your password. There is no email recovery. It is shown once.' }), el('code', { className: 'blk', id: 'rc', textContent: code })) });
}
$('#authForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target), mode = ev.submitter?.value || 'login';
  try {
    const d = await api('POST', '/' + mode, { username: f.get('username'), password: f.get('password'), totp: f.get('totp') || undefined });
    S.token = d.token; localStorage.setItem('cc_token', d.token);
    if (d.recoveryCode) await showRecovery(d.recoveryCode);
    boot();
  } catch (e) {
    if (e.data?.totp) { $('#totpRow').hidden = false; $('#totpRow input').focus(); }
    $('#authErr').textContent = e.message;
  }
});
$('#forgot').onclick = async () => {
  const v = await ask('Recover your account', [{ name: 'username', label: 'Username', max: 32 }, { name: 'recoveryCode', label: 'Recovery code', max: 40 }, { name: 'newPassword', label: 'New password (10+ characters)', type: 'password', max: 200 }], { ok: 'Reset password' });
  if (!v) return;
  try { const d = await api('POST', '/recover', v); S.token = d.token; localStorage.setItem('cc_token', d.token); await showRecovery(d.recoveryCode); boot(); } catch (e) { $('#authErr').textContent = e.message; }
};

// ---------- end-to-end encrypted DMs (MLS; see docs/adr/0003-e2ee.md) ----------
function idbStore(name) {
  const open = new Promise((res, rej) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = async (mode, fn) => { const db = await open; return new Promise((res, rej) => { const t = db.transaction('kv', mode); const out = fn(t.objectStore('kv')); t.oncomplete = () => res(out.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  return { get: (k) => tx('readonly', (st) => st.get(k)), set: (k, v) => tx('readwrite', (st) => st.put(v, k)), del: (k) => tx('readwrite', (st) => st.delete(k)) };
}
async function initE2ee() {
  try {
    const lib = await import(BASE + '/assets/e2ee.js'); S.e2eeLib = lib; const { E2EE } = lib;
    S.e2ee = new E2EE({ api: (m, p, b) => api(m, p, b), store: idbStore('concord-e2ee-' + S.me.id) /* legacy name kept so existing keys survive the rename */, userId: S.me.id });
    await S.e2ee.init();
  } catch (e) { S.e2ee = null; S.e2eeError = e.message; console.warn('end-to-end encryption unavailable', e); }
}
async function syncE2ee() {
  if (!S.e2ee) return;
  try { await S.e2ee.syncWelcomes(); } catch (e) { toast(e.message); }
  for (const d of S.dms) {
    if (!d.e2ee || !d.owner || d.ready || S.settingUp.has(d.id)) continue;
    S.settingUp.add(d.id);
    try { await S.e2ee.setupGroup(d); d.ready = true; } catch (e) { toast(e.message); } finally { S.settingUp.delete(d.id); }
  }
  for (const c of S.communities) {
    if (!c.e2ee) continue;
    try {
      const have = await S.e2ee.hasGroup(c.id);
      if (!have && c.role === 'owner' && !c.ready && !S.settingUp.has(c.id)) { S.settingUp.add(c.id); try { await S.e2ee.createCommunityGroup(c.id); c.ready = true; } finally { S.settingUp.delete(c.id); } }
      else if (have && c.ready) { await sleep(Math.random() * 900); await S.e2ee.maintainCommunity(c.id); }
    } catch (e) { console.warn('community encryption', c.name, e); if (S.chan?.cid === c.id) toast(e.message); }
  }
}

async function composerState(ch) {
  const enc = !!ch.e2ee;
  $('#attach').hidden = false; $('#text').placeholder = enc ? 'Message (end-to-end encrypted)' : 'Message (Markdown supported)';
  let ok = true, why = '';
  if (enc) {
    if (!S.e2ee) { ok = false; why = 'Encryption is unavailable in this browser: ' + (S.e2eeError ?? 'unknown error'); }
    else if (!ch.ready) { ok = false; why = ch.owner ? 'Setting up encryption…' : 'Waiting for the other person to finish setting up encryption…'; }
    else if (!(await S.e2ee.hasGroup(gidOf(ch)))) { ok = false; why = ch.cid ? 'Waiting for a member who is online to let you in…' : "This conversation can't be read on this device."; }
  }
  if (ok && ch.kind === 'announce' && !isAdminRole(S.cur?.role)) { ok = false; why = 'Only admins can post in announcement channels'; }
  if (ok && ch.canSend === false) { ok = false; why = 'You can read this channel but not post in it'; }
  $('#text').disabled = !ok; $('#send').disabled = !ok; if (!ok) $('#text').placeholder = why;
}
let rebuildGen = 0, rebuildQueued = false;
function scheduleRebuild() { if (rebuildQueued) return; rebuildQueued = true; queueMicrotask(() => { rebuildQueued = false; rebuild(); }); }
async function rebuild() {
  const ch = S.chan; if (!ch?.e2ee || !S.e2ee) return;
  const gen = ++rebuildGen;
  const gid = gidOf(ch);
  if (!(await S.e2ee.hasGroup(gid))) { S.msgs.clear(); render(); return; }
  if (ch.cid) await S.e2ee.syncCommunity(gid).catch((e) => { toast(e.message); });
  const view = await S.e2ee.view(gid, [...S.raw.values()], { community: !!ch.cid });
  if (gen !== rebuildGen || S.chan?.id !== ch.id) return;
  S.msgs = new Map(view.map((m) => [m.id, m])); render();
}
const gidOf = (ch) => ch.dmId ?? ch.cid;
function e2eeSend(ch, payload, attachmentIds = []) { return ch.cid ? S.e2ee.sendCommunity(ch.cid, ch.id, payload, attachmentIds) : S.e2ee.send(ch.dmId, ch.id, payload, attachmentIds); }
async function sendEvent(payload) { const msg = await e2eeSend(S.chan, payload); ingest(msg); return msg; }

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out')), ms))]);
async function boot() {
  if (!S.token) { $('#auth').hidden = false; window.__converuneReady = true; return; }
  try { [S.me, S.config] = await Promise.all([api('GET', '/me').then((r) => r.user), api('GET', '/config')]); }
  catch (e) { if (S.token) { window.__converuneFail?.('Could not reach the server: ' + (e.message || e)); } return; }
  S.names.set(S.me.id, S.me.username);
  await withTimeout(initE2ee(), 12000, 'Encryption set-up').catch((e) => { S.e2ee = null; S.e2eeError = e.message; console.warn(e); });
  $('#auth').hidden = true; $('#app').hidden = false;
  try { await refresh(); connect(); window.__converuneReady = true; }
  catch (e) { window.__converuneFail?.('Start-up failed: ' + (e.message || e)); throw e; }
}


// ---------- typing indicators ----------
const typers = new Map(); // channelId -> Map(userId -> expiry timer)
function onTyping(e) {
  if (e.userId === S.me.id) return;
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
async function channelPermissions(ch) {
  const [{ roles }, { overrides }] = await Promise.all([api('GET', `/communities/${S.cur.id}/roles`), api('GET', `/channels/${ch.id}/overrides`)]);
  const rows = [{ id: 'everyone', name: '@everyone' }, ...roles], cur = (id) => overrides.find((o) => o.roleId === id) ?? { view: 0, send: 0 };
  const opts = (name, val) => el('select', { name }, ...[['0', 'Inherit'], ['1', 'Allow'], ['-1', 'Deny']].map(([v, t]) => el('option', { value: v, textContent: t, selected: String(val) === v })));
  const grid = el('div', { className: 'permgrid' }, el('b', { textContent: 'Role' }), el('b', { textContent: 'View' }), el('b', { textContent: 'Send' }),
    ...rows.flatMap((r) => [el('span', { textContent: r.name }), opts('v_' + r.id, cur(r.id).view), opts('s_' + r.id, cur(r.id).send)]));
  const v = await ask('Permissions: ' + ch.name, [], { ok: 'Save', needsOk: true, content: el('div', {}, el('p', { className: 'fine', textContent: 'Deny View for @everyone and allow it for a role to make a private channel. Admins and the owner always have access. Hidden channels are withheld by the server; messages in encrypted communities are still encrypted with the community key shared by every member.' }), grid), });
  if (!v) return;
  const list = rows.map((r) => ({ roleId: r.id, view: Number(v['v_' + r.id] ?? 0), send: Number(v['s_' + r.id] ?? 0) }));
  try { await api('PUT', `/channels/${ch.id}/overrides`, { overrides: list }); toast('Permissions saved'); } catch (e) { toast(e.message); }
}
$('#chanset').onclick = async () => {
  const ch = S.chan; if (!ch || !S.cur) return;
  const v = await ask('Channel settings', [
    { name: 'name', label: 'Name', value: ch.name, max: 64 },
    { name: 'topic', label: 'Topic (shown in the header)', value: ch.topic ?? '', max: 256, required: false },
    { name: 'slowmode', label: 'Slowmode, seconds between messages per member (0 = off)', value: String(ch.slowmode ?? 0), max: 5 },
    { name: 'nsfw', label: 'Age-restricted content', type: 'select', options: [['no', 'No'], ['yes', 'Yes, mark as NSFW']] },
    { name: 'perms', label: 'Open the permissions editor after saving?', type: 'select', options: [['no', 'No'], ['yes', 'Yes']] },
    ...((S.cur.categories ?? []).length ? [{ name: 'categoryId', label: 'Category', type: 'select', options: [['', 'None'], ...S.cur.categories.map((k) => [k.id, k.name])] }] : [])], { ok: 'Save' });
  if (!v) return;
  if (v.categoryId !== undefined && (v.categoryId || null) !== (ch.categoryId ?? null)) await moveChannel(ch.id, null, v.categoryId || null);
  try { await api('PATCH', `/channels/${ch.id}`, { name: v.name, topic: v.topic || null, slowmode: Number(v.slowmode), nsfw: v.nsfw === 'yes' }); toast('Channel updated'); }
  catch (e) { toast(e.message); }
  if (v.perms === 'yes') channelPermissions(ch).catch((e) => toast(e.message));
};
$('#pinsbtn').onclick = async () => {
  if (!S.chan || isVoice(S.chan.kind)) return;
  let list;
  if (S.chan.e2ee) list = [...S.msgs.values()].filter((m) => m.pinned && !m.deleted); // decrypted on this device
  else { try { list = (await api('GET', `/channels/${S.chan.id}/pins`)).messages; } catch (e) { return toast(e.message); } }
  list.sort((a, b) => b.seq - a.seq);
  const box = el('div', {}, ...(list.length ? list.map((m) => el('div', { className: 'pinned' }, el('b', { textContent: m.author ?? 'unknown' }), el('time', { className: 'fine', textContent: ' ' + new Date(m.createdAt).toLocaleString() }), el('div', {}, md(m.content)))) : [el('p', { className: 'fine', textContent: 'No pinned messages in this channel yet.' })]),
    S.chan.e2ee ? el('p', { className: 'fine', textContent: 'This channel is end-to-end encrypted, so only pinned messages already loaded on this device are shown. Load older messages to see more.' }) : null);
  await ask('Pinned messages', [], { content: box, cancel: 'Close' });
};

// ---------- custom emoji ----------
S.emoji = new Map(); // lower-case name -> id, for the open community
const emojiUrls = new Map();
function emojiUrl(id) {
  if (!emojiUrls.has(id)) emojiUrls.set(id, api('GET', `/emojis/${id}`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b)));
  return emojiUrls.get(id);
}
function emojiImg(name, id) { const img = el('img', { className: 'cemoji', alt: ':' + name + ':', title: ':' + name + ':' }); emojiUrl(id).then((u) => { img.src = u; }, () => { img.replaceWith(':' + name + ':'); }); return img; }
async function loadEmoji() {
  S.emoji = new Map();
  if (S.mode === 'community' && S.cur) { try { S.stickerNames = new Set(); for (const e of (await api('GET', `/communities/${S.cur.id}/emojis`)).emojis) { S.emoji.set(e.name.toLowerCase(), e.id); if (e.sticker) S.stickerNames.add(e.name.toLowerCase()); } } catch { /* not available */ } }
  if (S.chan) render();
}
function withEmoji(parent, text) { // plain text with :name: swapped for custom emoji known in the open community
  if (!S.emoji.size || !text.includes(':')) return void parent.append(text);
  let last = 0;
  for (const m of text.matchAll(/:([A-Za-z0-9_]{2,32}):/g)) { const id = S.emoji.get(m[1].toLowerCase()); if (!id) continue; if (m.index > last) parent.append(text.slice(last, m.index)); parent.append(emojiImg(m[1], id)); last = m.index + m[0].length; }
  if (last < text.length) parent.append(text.slice(last));
}

// ---------- navigation ----------
const num = (n) => (n > 99 ? '99+' : String(n));
async function refresh() {
  const [c, d] = await Promise.all([api('GET', '/communities'), api('GET', '/dms')]);
  S.communities = c.communities; S.dms = d.dms;
  if (S.cur) S.cur = S.communities.find((x) => x.id === S.cur.id) ?? null;
  drawNav(); drawSidebar(); updateTitle();
  runE2ee();
  if (!S.chan) {
    if (S.mode === 'dm') { if (S.dms[0]) openDm(S.dms[0]); else clearChat('No conversations yet'); }
    else if (S.communities.length) pick((S.cur ?? S.communities[0]).id);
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
    } while (e2eeAgain);
  } finally { e2eeRunning = false; }
}
const commCounts = (c) => c.channels.reduce((a, ch) => (isMuted(ch.id) ? a : { u: a.u + ch.unread, m: a.m + ch.mentions }), { u: 0, m: 0 });
function drawNav() {
  const nav = $('#communities'); nav.replaceChildren();
  const dmU = S.dms.reduce((a, d) => a + (isMuted(d.channelId) ? 0 : d.unread), 0);
  nav.append(el('button', { title: 'Direct messages', 'aria-label': 'Direct messages', textContent: '✉', 'aria-current': S.mode === 'dm', onclick: () => { S.mode = 'dm'; S.chan = null; S.cur = null; drawNav(); drawSidebar(); if (S.dms[0]) openDm(S.dms[0]); else clearChat('No conversations yet'); } }, dmU ? el('span', { className: 'badge', textContent: num(dmU) }) : null), el('div', { className: 'sep' }));
  for (const c of S.communities) {
    const { u, m } = commCounts(c);
    const cb = el('button', { title: c.name, 'aria-label': c.name + (u ? `, ${u} unread` : ''), textContent: initials(c.name), 'aria-current': S.mode === 'community' && S.cur?.id === c.id, onclick: () => { S.mode = 'community'; pick(c.id); } }, u ? el('span', { className: 'badge', textContent: num(m || u) }) : null); cb.style.setProperty('--vc', voiceOf(c.name)); nav.append(cb);
  }
  nav.append(el('button', { title: 'Create community', 'aria-label': 'Create community', textContent: '+', onclick: createCommunity }),
    el('button', { title: 'Join with invite code', 'aria-label': 'Join with invite code', textContent: '→', onclick: joinCommunity }),
    el('button', { title: 'Discover communities', 'aria-label': 'Discover communities', textContent: '✦', onclick: discover }));
  for (const [label, name] of [['Direct messages', 'mail'], ['Create community', 'plus'], ['Join with invite code', 'login'], ['Discover communities', 'compass']]) {
    const b = nav.querySelector(`[aria-label="${label}"]`); if (!b) continue;
    [...b.childNodes].filter((n) => n.nodeType === 3).forEach((n) => n.remove()); b.prepend(icon(name));
  }
}
function drawMe() { if (!S.me) return; if (S.me.avatar) avatars.set(S.me.username, { id: S.me.id, ver: S.me.avatar }); else avatars.delete(S.me.username); $('#meav').replaceChildren(avatar(S.me.username)); $('#mename').textContent = S.me.username; $('#mestatus').textContent = S.voice ? 'In voice · ' + S.voice.name : (S.mic.deaf ? 'Deafened' : S.me.status || 'Online'); }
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
  if (!li || !admin) return;
  li.draggable = true;
  li.addEventListener('dragstart', (e) => { drag = { type: 'ch', id: ch.id }; e.dataTransfer?.setData('text/plain', ch.id); });
  li.addEventListener('dragend', () => { drag = null; });
  li.addEventListener('dragover', (e) => { if (drag?.type === 'ch') e.preventDefault(); });
  li.addEventListener('drop', (e) => { if (drag?.type !== 'ch') return; e.preventDefault(); const d = drag; drag = null; moveChannel(d.id, ch.id, null); });
}
function categoryHeader(cat, admin) {
  const li = el('li', { className: 'cathead' }, el('span', { textContent: cat ? cat.name : 'Channels' }));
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
function drawSidebar() {
  drawMe();
  const ul = $('#clist'); ul.replaceChildren();
  const dm = S.mode === 'dm';
  setIcon($('#newChannel'), 'plus', dm ? 'New message' : 'New channel');
  $('#newChannel').hidden = !dm && !hasPerm('manage_channels');
  $('#manage').hidden = dm || !S.cur; $('#people').hidden = !S.cur && !(dm && S.chan);
  if (dm) {
    $('#cname').textContent = 'Direct messages';
    ul.append(el('li', {}, el('button', { className: 'friendsbtn', onclick: openFriends }, el('span', { className: 'cn', textContent: 'Friends' }))));
    for (const d of S.dms) ul.append(el('li', {}, el('button', { 'aria-current': S.chan?.id === d.channelId, className: d.unread ? 'unread' : '', onclick: () => openDm(d) }, (d.e2ee ? '🔒 ' : '') + (d.kind === 'group' ? '👥 ' : '@ ') + dmName(d), d.unread && !isMuted(d.channelId) ? el('span', { className: 'pill', textContent: num(d.unread) }) : null)));
  } else if (S.cur) {
    $('#cname').textContent = (S.cur.e2ee ? '🔒 ' : '') + S.cur.name;
    const cats = S.cur.categories ?? [], admin = hasPerm('manage_channels'), known = new Set(cats.map((k) => k.id));
    const groups = [{ cat: null, chans: S.cur.channels.filter((c) => !c.categoryId || !known.has(c.categoryId)) }, ...cats.map((k) => ({ cat: k, chans: S.cur.channels.filter((c) => c.categoryId === k.id) }))];
    for (const g of groups) {
      if (g.cat || (cats.length && admin)) ul.append(categoryHeader(g.cat, admin));
    for (const ch of g.chans.filter((c) => c.kind !== 'thread')) {
      const voice = isVoice(ch.kind);
      ul.append(el('li', {}, el('button', { 'aria-current': S.chan?.id === ch.id || S.voice?.ch === ch.id, className: ch.unread ? 'unread' : '', onclick: () => (voice ? joinVoice(ch) : open(ch)) },
        el('span', { className: 'cn' }, ch.kind === 'announce' ? el('span', { className: 'ann', title: 'Announcement channel', textContent: '📣' }) : icon(voice ? 'speaker' : 'hash'), ch.name, ch.private ? el('span', { className: 'ann', title: 'Private channel', textContent: ' 🔒' }) : null), ch.unread && !isMuted(ch.id) ? el('span', { className: 'pill', textContent: num(ch.mentions || ch.unread) }) : null)));
      decorateDrag(ul.lastElementChild, ch, admin);
      if (voice && ch.voiceUsers?.length) ul.append(el('ul', { className: 'vu' }, ...ch.voiceUsers.map((id) => el('li', { className: 'vuser' + (S.voice?.speaking.has(id) ? ' speaking' : ''), 'data-uid': id }, avatar(S.names.get(id) ?? 'someone'), el('span', { textContent: S.names.get(id) ?? 'someone' }), ...mediaBadges(ch.voiceMedia?.[id])))));
    }
    }
  } else $('#cname').textContent = '';
}
const dmName = (d) => { const o = d.members.filter((m) => m.id !== S.me.id); for (const m of d.members) S.names.set(m.id, m.username); return o.length ? o.map((m) => m.username).join(', ') : 'just you'; };
function updateTitle() {
  const t = S.communities.reduce((a, c) => a + commCounts(c).u, 0) + S.dms.reduce((a, d) => a + (isMuted(d.channelId) ? 0 : d.unread), 0);
  document.title = (t ? `(${num(t)}) ` : '') + 'Converune';
}
async function fetchMembers(id) {
  try { const { members } = await api('GET', `/communities/${id}/members`); for (const m of members) { S.names.set(m.id, m.username); if (m.avatar) avatars.set(m.username, { id: m.id, ver: m.avatar }); else avatars.delete(m.username); if (m.color) roleColors.set(m.username, m.color); else roleColors.delete(m.username); S.presence.set(m.id, { online: m.online, status: m.status, mode: m.mode }); } return members; } catch { return []; }
}
// ---------- member list (right-hand column) ----------
const roster = { id: null, list: [] };
async function refreshMembers(force) {
  const id = S.cur?.id ?? (S.mode === 'dm' ? S.chan?.dmId : null);
  if (!id) { roster.id = null; roster.list = []; return drawMembers(); }
  if (id !== roster.id || force) { roster.id = id; const list = await fetchMembers(id); if (roster.id !== id) return; roster.list = list; }
  drawMembers();
}
function drawMembers() {
  const box = $('#members'); if (!box) return;
  const on = (m) => m.id === S.me.id || (S.presence.get(m.id)?.online ?? m.online);
  const rank = { owner: 0, admin: 1, member: 2 };
  const sorted = [...roster.list].sort((a, b) => (rank[a.role] ?? 3) - (rank[b.role] ?? 3) || a.username.localeCompare(b.username));
  const row = (m) => {
    const pres = S.presence.get(m.id)?.status ?? m.status;
    const b = el('button', { className: 'member' + (on(m) ? ' online' : ''), 'data-uid': m.id, title: m.id === S.me.id ? 'You' : 'Message ' + m.username, 'aria-label': m.username + (on(m) ? ', online' : ', offline') + (m.role !== 'member' ? ', ' + m.role : ''), onclick: () => showProfile(m.username) },
      el('span', { className: 'pav' }, avatar(m.username), el('i', { className: 'pdot ' + (m.id === S.me.id ? S.me.presence : S.presence.get(m.id)?.mode ?? m.mode ?? '') })),
      el('span', { className: 'mtext' }, el('b', {}, m.nickname || m.username, ...(m.nickname ? [el('span', { className: 'nick', textContent: m.username })] : []), ...badgeEls(m.badges)), pres ? el('small', { textContent: pres }) : null),
      m.bot ? el('span', { className: 'rtag', textContent: 'BOT' }) : m.role !== 'member' ? el('span', { className: 'rtag ' + m.role, textContent: m.role }) : null);
    b.style.setProperty('--vc', voiceOf(m.username)); { const nb = b.querySelector('.mtext b'), c = roleColors.get(m.username); if (nb && c) nb.style.setProperty('color', c); } return b;
  };
  const online = sorted.filter(on), offline = sorted.filter((m) => !on(m));
  box.replaceChildren(...[el('h2', { textContent: S.mode === 'dm' ? 'In this conversation' : 'Members' }),
    online.length ? el('h3', { textContent: 'Online · ' + online.length }) : null, ...online.map(row),
    offline.length ? el('h3', { textContent: 'Offline · ' + offline.length }) : null, ...offline.map(row)].filter(Boolean));
}
let memberTimer = 0; const refreshMembersSoon = (force) => { clearTimeout(memberTimer); memberTimer = setTimeout(() => refreshMembers(force), 250); };
async function pick(id) {
  S.cur = S.communities.find((c) => c.id === id); if (!S.cur) return;
  S.mode = 'community'; S.chan = null; drawNav(); drawSidebar(); loadEmoji(); loadCommands(); checkOnboarding(id);
  fetchMembers(id).then((l) => { drawSidebar(); if (S.cur?.id === id) { roster.id = id; roster.list = l; drawMembers(); } });
  const first = S.cur.channels.find((c) => c.kind === 'text');
  if (first) open(first); else clearChat('No text channels');
}
async function quickSwitch(opts = {}) {
  if ($('#dlg').open || !S.me) return;
  const targets = [
    ...S.communities.flatMap((c) => c.channels.filter((ch) => ch.kind !== 'voice').map((ch) => ({ label: `# ${ch.name}`, sub: c.name, go: () => { if (S.cur?.id !== c.id || S.mode !== 'community') { pick(c.id).then(() => open(ch)); } else open(ch); } }))),
    ...S.communities.map((c) => ({ label: c.name, sub: 'Community', go: () => pick(c.id) })),
    ...S.dms.map((d) => ({ label: (d.kind === 'group' ? '👥 ' : '@ ') + dmName(d), sub: 'Direct message', go: () => openDm(d) }))];
  const list = el('div', { className: 'qs' }); let sel = 0, shown = [];
  const input = el('input', { type: 'search', placeholder: 'Jump to a channel, community or person', 'aria-label': 'Jump to', maxlength: 60, autocomplete: 'off' });
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    shown = targets.filter((t) => !q || (t.label + ' ' + t.sub).toLowerCase().includes(q)).slice(0, 12); sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.replaceChildren(...(shown.length ? shown.map((t, i) => el('button', { type: 'button', className: 'qsi' + (i === sel ? ' sel' : ''), onclick: () => { closeDlg(); opts.onPick ? opts.onPick(t) : t.go(); } }, el('b', { textContent: t.label }), el('small', { textContent: t.sub }))) : [el('p', { textContent: 'Nothing matches. Try part of a channel or person name.' })]));
  };
  input.oninput = () => { sel = 0; draw(); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, shown.length - 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); draw(); }
    else if (e.key === 'Enter' && shown[sel]) { e.preventDefault(); const t = shown[sel]; closeDlg(); opts.onPick ? opts.onPick(t) : t.go(); }
  };
  draw();
  ask(opts.title ?? 'Quick switcher', [], { content: el('div', {}, input, list), onOpen: () => input.focus() });
}
function showShortcuts() {
  if ($('#dlg').open) return;
  const rows = [['Ctrl/Cmd + K', 'Quick switcher'], ['Ctrl/Cmd + Shift + F', 'Search messages'], ['Ctrl/Cmd + /', 'This list'], ['Alt + Up / Down', 'Previous / next channel'], ['Esc', 'Close dialog, cancel reply or edit']];
  ask('Keyboard shortcuts', [], { content: el('dl', { className: 'keys' }, ...rows.flatMap(([k, d]) => [el('dt', {}, el('kbd', { textContent: k })), el('dd', { textContent: d })])) });
}
function openDm(d) { S.cur = null; S.mode = 'dm'; S.emoji = new Map(); open({ id: d.channelId, name: dmName(d), kind: 'text', e2ee: d.e2ee, ready: d.ready, owner: d.owner }, (d.e2ee ? '🔒 ' : '') + (d.kind === 'group' ? '👥 ' : '@ ') + dmName(d), d.id); }
function clearChat(t) {
  S.chan = null; $('#chtitle').textContent = t; S.msgs.clear(); render(); $('#older').hidden = true; $('#composer').hidden = true;
  if (S.mode === 'community' && !S.communities.length || S.mode === 'dm' && !S.dms.length) {
    const dm = S.mode === 'dm';
    $('#msgs').append(el('li', { className: 'welcome' },
      el('img', { className: 'wmark', src: BASE + '/assets/brand/mark.svg', alt: '', width: 56, height: 56 }),
      el('h2', { textContent: dm ? 'Start a private conversation' : `Welcome, ${S.me.username}` }),
      el('p', { textContent: dm ? 'Direct messages and group chats are end-to-end encrypted. The server only ever stores ciphertext.' : 'Converune is made of communities. Start one for your friends, or join one with an invite code. New communities are end-to-end encrypted by default.' }),
      el('div', { className: 'row' },
        dm ? btn('New message', () => $('#newChannel').click(), 'btn') : btn('Create a community', createCommunity, 'btn'),
        dm ? null : btn('Join with a code', joinCommunity, 'ghost'),
        dm ? null : btn('Browse public communities', discover, 'ghost')),
      el('p', { className: 'fine', textContent: 'Tip: press ? for keyboard shortcuts. Your recovery code is the only way back in if you lose your password.' })));
  }
}

// ---------- messages ----------
const cacheKey = (id) => 'cc_cache_' + id;
function cacheSave() {
  if (!S.chan || S.chan.e2ee) return; // decrypted text is never written to localStorage
  try { localStorage.setItem(cacheKey(S.chan.id), JSON.stringify([...S.msgs.values()].sort((a, b) => a.seq - b.seq).slice(-50))); } catch { /* quota */ }
}
async function open(ch, title, dmId) {
  $('#forum').hidden = true; $('#msgs').hidden = false;
  if (ch.kind === 'forum' && !dmId) return showForum(ch);
  if (!dmId && S.cur?.e2ee) ch = { ...ch, e2ee: true, ready: S.cur.ready, owner: S.cur.role === 'owner', cid: S.cur.id };
  S.chan = { ...ch, dmId }; refreshMembersSoon(); drawTyping(); $('#pinsbtn').hidden = isVoice(ch.kind); S.msgs.clear(); S.raw.clear(); S.maxRev = 0; S.minSeq = Infinity; S.staged = []; drawStaged(); clearReply();
  $('#chtitle').textContent = title ?? '# ' + ch.name;
  $('#chtopic').textContent = !dmId && ch.topic ? ch.topic : ''; $('#chtopic').title = $('#chtopic').textContent;
  $('#chanset').hidden = !!dmId || !hasPerm('manage_channels');
  $('#composer').hidden = isVoice(ch.kind);
  $('#eventsbtn').hidden = !!dmId || !S.cur; $('#callbtn').hidden = !dmId;
  composerState(S.chan);
  $('#chat').classList.remove('open'); $('#channels').classList.remove('open'); $('#menu').setAttribute('aria-expanded', 'false');
  drawSidebar();
  if (!ch.e2ee) try { for (const m of JSON.parse(localStorage.getItem(cacheKey(ch.id)) || '[]')) ingest(m); render(); } catch { /* no cache */ }
  try {
    const { messages } = await api('GET', `/channels/${ch.id}/messages`);
    if (S.chan?.id !== ch.id) return;
    // keep anything the live socket delivered while this request was in flight (encrypted chats merge; plaintext resets its cache)
    if (!ch.e2ee) { S.msgs.clear(); S.maxRev = 0; S.minSeq = Infinity; }
    messages.forEach(ingest); S.hasOlder = messages.length >= 50;
    if (ch.e2ee) await rebuild(); else render();
    markRead();
  } catch (e) { if (!e.status) toast('Offline: showing cached messages'); else toast(e.message); }
  $('#older').hidden = !S.hasOlder;
}
function ingest(m) {
  if (m.channelId !== S.chan?.id) return;
  if (S.chan.e2ee) { const o = S.raw.get(m.id); if (!o || m.rev >= o.rev) S.raw.set(m.id, m); S.maxRev = Math.max(S.maxRev, m.rev); S.minSeq = Math.min(S.minSeq, m.seq); scheduleRebuild(); return; }
  const old = S.msgs.get(m.id);
  if (!old || m.rev >= old.rev) S.msgs.set(m.id, m);
  S.maxRev = Math.max(S.maxRev, m.rev); S.minSeq = Math.min(S.minSeq, m.seq);
}
const imgCache = new Map();
function imageUrl(id, key, type) {
  if (!imgCache.has(id)) {
    const fetched = api('GET', `/files/${id}`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing'))));
    imgCache.set(id, (key
      ? fetched.then(async (b) => new Blob([await S.e2eeLib.decryptFile(new Uint8Array(await b.arrayBuffer()), key)], { type: S.e2eeLib.IMAGE_TYPES.includes(type) ? type : 'application/octet-stream' }))
      : fetched).then((b) => URL.createObjectURL(b)));
  }
  return imgCache.get(id);
}
const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
// every person gets one of six "voice" colours, stable by username
function voiceOf(name) { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return `var(--v${1 + (h % 6)})`; }
const initials = (n) => String(n ?? '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';
S.commands = []; S.stickerNames = new Set();
const roleColors = new Map(); // username -> #rrggbb of their top coloured role
const whoEl = (name) => { const w = el('span', { className: 'who', textContent: name ?? 'unknown' }); const c = roleColors.get(name); if (c) w.style.setProperty('color', c); return w; };
const isVoice = (k) => k === 'voice' || k === 'stage';
const hasPerm = (p) => S.mode === 'community' && !!S.cur && (isAdminRole(S.cur.role) || !!S.cur.myPerms?.includes(p));
const avatars = new Map(), avatarUrls = new Map(); // username -> { id, ver }
function avatarUrl(id, ver) {
  const k = id + ':' + ver;
  if (!avatarUrls.has(k)) avatarUrls.set(k, api('GET', `/users/${id}/image?kind=avatar`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b)));
  return avatarUrls.get(k);
}
function avatar(name) {
  const a = el('span', { className: 'av', textContent: initials(name), 'aria-hidden': 'true' }); a.style.setProperty('--vc', voiceOf(name));
  const i = avatars.get(name); if (i) avatarUrl(i.id, i.ver).then((u) => a.replaceChildren(el('img', { src: u, alt: '' })), () => {});
  return a;
}
function msgEl(m, cont) {
  const li = el('li', { 'data-id': m.id, className: cont ? 'cont' : '' });
  li.style.setProperty('--vc', voiceOf(m.author));
  if (m.deleted) { li.append(avatar(m.author), el('div', { className: 'col' }, el('span', { className: 'del', textContent: 'message deleted' }))); li.classList.add('cont'); return li; }
  const col = el('div', { className: 'col' });
  col.append(el('div', { className: 'head' }, whoEl(m.author), ...badgeEls(m.badges), m.bot ? el('span', { className: 'bot', textContent: 'BOT' }) : null, m.pinned ? el('span', { className: 'pinmark', title: 'Pinned', role: 'img', 'aria-label': 'Pinned' }, icon('pin')) : null, el('time', { textContent: fmtTime(m.createdAt) }), m.editedAt ? el('span', { className: 'ed', textContent: '(edited)' }) : null));
  if (m.replyTo) col.append(el('div', { className: 'reply', textContent: `↳ ${m.replyTo.author}: ${m.replyTo.snippet || 'message deleted'}` }));
  const body = el('div', { className: 'body' });
  { const poll = parsePoll(m.content), stk = stickerOf(m.content);
    if (poll) col.append(pollEl(m, poll)); else if (stk) col.append(stickerEl(stk)); else { body.append(md(m.content)); col.append(body); } }
  if (m.components?.length) col.append(componentsEl(m));
  if (m.thread) col.append(threadBtn(m));
  if (prefs.linkPreviews && !m.deleted) previewEl(m, col);
  if (m.attachments.length) col.append(el('div', { className: 'atts' }, ...m.attachments.map((a) => { const img = el('img', { alt: a.name, loading: 'lazy' }); imageUrl(a.id, a.key, a.mime).then((u) => { img.src = u; }).catch(() => { img.alt = 'image unavailable'; }); return img; })));
  if (m.reactions.length) col.append(el('div', { className: 'reacts' }, ...m.reactions.map((r) => el('button', { type: 'button', 'aria-pressed': r.users.includes(S.me.id), 'aria-label': `${r.emoji} ${r.users.length}`, onclick: () => react(m, r.emoji, !r.users.includes(S.me.id)) }, emojiNode(r.emoji), ' ' + r.users.length))));
  li.append(avatar(m.author), col, el('button', { className: 'more', type: 'button', 'aria-label': 'Message actions', textContent: '⋯', onclick: () => messageActions(m) }));
  return li;
}
function pendingEl(p) {
  const li = el('li', { className: p.status });
  li.style.setProperty('--vc', voiceOf(S.me.username));
  const col = el('div', { className: 'col' }, el('div', { className: 'head' }, el('span', { className: 'who', textContent: S.me.username })), el('div', { textContent: p.content || '(image)' }));
  if (p.status === 'failed') col.append(el('span', { className: 'ed', textContent: `Not sent: ${p.error}. ` }), btn('Retry', () => { p.status = 'pending'; render(); trySend(p); }), btn('Discard', () => { S.pending.delete(p.nonce); render(); }));
  else col.append(el('span', { className: 'ed', textContent: 'Sending…' }));
  li.append(avatar(S.me.username), col);
  return li;
}
function render() {
  const ol = $('#msgs'), stick = ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 60;
  const list = [...S.msgs.values()].sort((a, b) => a.seq - b.seq).slice(-400);
  const grouped = (prev, m) => prev && !prev.deleted && !m.deleted && prev.authorId === m.authorId && !m.replyTo && m.createdAt - prev.createdAt < 5 * 60_000;
  ol.replaceChildren(...list.map((m, i) => msgEl(m, grouped(list[i - 1], m))), ...[...S.pending.values()].filter((p) => p.chan === S.chan?.id).map(pendingEl));
  if (stick) ol.scrollTop = ol.scrollHeight;
  cacheSave();
}
$('#older').onclick = async () => {
  const ol = $('#msgs'), before = ol.scrollHeight;
  try { const { messages } = await api('GET', `/channels/${S.chan.id}/messages?before=${S.minSeq}&limit=50`); messages.forEach(ingest); S.hasOlder = messages.length >= 50; $('#older').hidden = !S.hasOlder; render(); ol.scrollTop = ol.scrollHeight - before; } catch (e) { toast(e.message); }
};
let readTimer;
function markRead() {
  if (!S.chan) return;
  const ch = S.chan, list = S.mode === 'dm' ? S.dms.find((d) => d.channelId === ch.id) : S.cur?.channels.find((c) => c.id === ch.id);
  if (list) { list.unread = 0; list.mentions = 0; drawNav(); drawSidebar(); updateTitle(); }
  clearTimeout(readTimer); readTimer = setTimeout(() => api('POST', `/channels/${ch.id}/read`, {}).catch(() => {}), 400);
}
async function react(m, emoji, add) { try { if (S.chan?.e2ee) await sendEvent({ t: 'react', target: m.id, emoji, on: add }); else await api(add ? 'PUT' : 'DELETE', `/messages/${m.id}/reactions/${encodeURIComponent(emoji)}`); } catch (e) { toast(e.message); } }
const EMOJI = ['👍', '❤️', '😂', '🎉', '🔥', '👀', '🙏', '😮'];
const EMOJI_SET = [['grin','😀'],['smile','😄'],['joy','😂'],['rofl','🤣'],['wink','😉'],['blush','😊'],['heart_eyes','😍'],['kiss','😘'],['thinking','🤔'],['neutral','😐'],['unamused','😒'],['roll_eyes','🙄'],['sob','😭'],['cry','😢'],['angry','😠'],['scream','😱'],['sweat','😅'],['sunglasses','😎'],['nerd','🤓'],['sleepy','😴'],['party','🥳'],['pleading','🥺'],['skull','💀'],['ghost','👻'],['clown','🤡'],['poop','💩'],['thumbsup','👍'],['thumbsdown','👎'],['clap','👏'],['pray','🙏'],['wave','👋'],['ok_hand','👌'],['victory','✌️'],['muscle','💪'],['eyes','👀'],['raised_hands','🙌'],['handshake','🤝'],['point_up','☝️'],['heart','❤️'],['orange_heart','🧡'],['yellow_heart','💛'],['green_heart','💚'],['blue_heart','💙'],['purple_heart','💜'],['broken_heart','💔'],['sparkling_heart','💖'],['fire','🔥'],['sparkles','✨'],['star','⭐'],['boom','💥'],['100','💯'],['tada','🎉'],['gift','🎁'],['trophy','🏆'],['crown','👑'],['rocket','🚀'],['zap','⚡'],['rainbow','🌈'],['sun','☀️'],['moon','🌙'],['cloud','☁️'],['snowflake','❄️'],['tree','🌲'],['flower','🌸'],['dog','🐶'],['cat','🐱'],['fox','🦊'],['panda','🐼'],['unicorn','🦄'],['bee','🐝'],['butterfly','🦋'],['pizza','🍕'],['burger','🍔'],['fries','🍟'],['taco','🌮'],['cake','🎂'],['cookie','🍪'],['coffee','☕'],['beer','🍺'],['wine','🍷'],['apple','🍎'],['banana','🍌'],['soccer','⚽'],['basketball','🏀'],['game','🎮'],['music','🎵'],['guitar','🎸'],['headphones','🎧'],['camera','📷'],['phone','📱'],['computer','💻'],['bulb','💡'],['book','📖'],['pencil','✏️'],['pushpin','📌'],['lock','🔒'],['key','🔑'],['bell','🔔'],['check','✅'],['x','❌'],['warning','⚠️'],['question','❓'],['exclamation','❗'],['hourglass','⏳'],['car','🚗'],['plane','✈️'],['house','🏠'],['earth','🌍']];
const emojiName = (e) => { const m = /^:([A-Za-z0-9_]{2,32}):$/.exec(e); return m ? m[1].toLowerCase() : null; };
function emojiNode(e) { const n = emojiName(e); if (n && S.emoji.has(n)) return emojiImg(n, S.emoji.get(n)); return document.createTextNode(e); }
function emojiMatches(q, withStickers = false) {
  q = q.toLowerCase();
  return [...[...S.emoji.keys()].filter((n) => n.includes(q) && (withStickers || !S.stickerNames.has(n))).map((n) => ({ value: ':' + n + ':', label: ':' + n + ':', node: () => emojiImg(n, S.emoji.get(n)) })), ...EMOJI_SET.filter(([n]) => n.includes(q)).map(([n, g]) => ({ value: g, label: ':' + n + ':', node: () => document.createTextNode(g) }))];
}
async function openEmojiPicker(onPick, title = 'Pick an emoji', { stickers = false } = {}) {
  const search = el('input', { type: 'search', placeholder: 'Search emoji', 'aria-label': 'Search emoji', maxlength: 32, autocomplete: 'off' });
  const grid = el('div', { className: 'egrid' });
  const draw = () => { const q = search.value.trim(); const items = q ? emojiMatches(q, stickers) : [...[...S.emoji.keys()].filter((n) => stickers || !S.stickerNames.has(n)).map((n) => ({ value: ':' + n + ':', label: ':' + n + ':', node: () => emojiImg(n, S.emoji.get(n)) })), ...EMOJI_SET.map(([n, g]) => ({ value: g, label: ':' + n + ':', node: () => document.createTextNode(g) }))];
    grid.replaceChildren(...(items.length ? items.slice(0, 200).map((it) => el('button', { type: 'button', title: it.label, 'aria-label': it.label, onclick: () => { closeDlg(); onPick(it.value); } }, it.node())) : [el('p', { textContent: 'No emoji match that name.' })])); };
  search.oninput = draw; draw();
  await ask(title, [], { content: el('div', {}, search, grid), onOpen: () => search.focus() });
}
// :name autocomplete in the composer
(() => {
  const box = el('div', { id: 'ac', role: 'listbox', hidden: true }), input = $('#text'); let items = [], sel = 0, range = null;
  $('#composer').append(box);
  const hide = () => { box.hidden = true; items = []; };
  const accept = (i) => { const it = items[i]; if (!it || !range) return; input.setRangeText(it.value + ' ', range[0], range[1], 'end'); hide(); input.focus(); };
  const draw = () => box.replaceChildren(...items.map((it, i) => el('button', { type: 'button', role: 'option', 'aria-selected': String(i === sel), className: i === sel ? 'sel' : '', onmousedown: (e) => { e.preventDefault(); accept(i); } }, it.node(), el('small', { textContent: it.label }))));
  input.addEventListener('input', () => {
    const sl = /^\/([a-z0-9_-]*)$/.exec(input.value);
    if (sl && S.mode === 'community') {
      items = [{ name: 'poll', description: 'Ask the channel a question' }, ...S.commands].filter((c) => c.name.startsWith(sl[1])).slice(0, 8).map((c) => ({ value: '/' + c.name + ' ', label: '/' + c.name + (c.bot ? ' · ' + c.bot : '') + (c.description ? ' · ' + c.description : ''), node: () => document.createTextNode('/') }));
      if (!items.length) return hide(); range = [0, input.value.length]; sel = 0; box.hidden = false; return draw();
    }
    const pos = input.selectionStart ?? input.value.length, m = /(?:^|\s):([A-Za-z0-9_]{2,})$/.exec(input.value.slice(0, pos));
    if (!m) return hide();
    items = emojiMatches(m[1]).slice(0, 8); if (!items.length) return hide();
    range = [pos - m[1].length - 1, pos]; sel = 0; box.hidden = false; draw();
  });
  input.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % items.length; draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + items.length - 1) % items.length; draw(); }
    else if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); accept(sel); }
    else if (e.key === 'Escape') { e.stopPropagation(); hide(); }
  }, true);
  input.addEventListener('blur', () => setTimeout(hide, 100));
  $('#emobtn').onclick = () => openEmojiPicker((v) => { if (S.stickerNames.has(emojiName(v) ?? '')) { input.value = v; $('#composer').requestSubmit(); return; } input.setRangeText(v + ' ', input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end'); input.focus(); }, 'Pick an emoji or sticker', { stickers: true });
})();

// ---------- slash commands, polls, stickers, link previews ----------
async function loadCommands() { S.commands = []; if (S.mode === 'community' && S.cur) { try { S.commands = (await api('GET', `/communities/${S.cur.id}/commands`)).commands; } catch { /* none */ } } }
const POLL_NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
function parsePoll(text) {
  const lines = String(text ?? '').split('\n'); if (!lines[0]?.startsWith('📊 ') || lines.length < 3) return null;
  const opts = lines.slice(1).map((l) => { const i = POLL_NUM.findIndex((n) => l.startsWith(n + ' ')); return i < 0 ? null : { emoji: POLL_NUM[i], label: l.slice(POLL_NUM[i].length + 1) }; });
  return opts.every(Boolean) ? { question: lines[0].slice(3), opts } : null;
}
function pollEl(m, poll) {
  const total = poll.opts.reduce((n, o) => n + (m.reactions.find((r) => r.emoji === o.emoji)?.users.length ?? 0), 0);
  const mineNow = poll.opts.find((o) => m.reactions.find((r) => r.emoji === o.emoji)?.users.includes(S.me.id));
  return el('div', { className: 'poll', role: 'group', 'aria-label': 'Poll: ' + poll.question }, el('b', { textContent: poll.question }),
    ...poll.opts.map((o) => {
      const n = m.reactions.find((r) => r.emoji === o.emoji)?.users.length ?? 0, pct = total ? Math.round((n / total) * 100) : 0;
      const bar = el('i', { className: 'pbar' }); bar.style.setProperty('width', pct + '%');
      return el('button', { type: 'button', className: 'popt' + (mineNow === o ? ' mine' : ''), 'aria-pressed': String(mineNow === o), onclick: async () => { if (mineNow && mineNow !== o) await react(m, mineNow.emoji, false); await react(m, o.emoji, mineNow !== o); } }, bar, el('span', { className: 'ptxt', textContent: `${o.emoji} ${o.label}` }), el('span', { className: 'pn', textContent: `${n} · ${pct}%` }));
    }), el('small', { textContent: `${total} vote${total === 1 ? '' : 's'}. Votes are reactions, so everyone in the channel can see who voted.` }));
}
const stickerOf = (text) => { const n = emojiName(String(text ?? '').trim()); return n && S.stickerNames.has(n) ? n : null; };
function stickerEl(n) { const i = emojiImg(n, S.emoji.get(n)); i.className = 'sticker'; return i; }
function componentsEl(m) {
  return el('div', { className: 'comps' }, ...m.components.map((c) => el('button', { type: 'button', className: 'comp ' + c.style, textContent: c.label, onclick: async () => { try { await api('POST', `/messages/${m.id}/components/${encodeURIComponent(c.id)}`); } catch (e) { toast(e.message); } } })));
}
const previews = new Map();
function previewEl(m, col) {
  const url = /https?:\/\/[^\s<]+/.exec(m.content ?? '')?.[0]?.replace(/[.,!?);:]+$/, ''); if (!url) return;
  const card = el('a', { className: 'lpcard', href: url, target: '_blank', rel: 'noopener noreferrer nofollow', hidden: true });
  if (!previews.has(url)) previews.set(url, api('GET', `/preview?url=${encodeURIComponent(url)}`).catch(() => null));
  previews.get(url).then((p) => { if (!p || (!p.title && !p.description)) return; card.replaceChildren(el('b', { textContent: p.title ?? url }), p.description ? el('span', { textContent: p.description }) : null, el('small', { textContent: p.site ?? new URL(url).hostname })); card.hidden = false; });
  col.append(card);
}
const threadBtn = (m) => el('button', { type: 'button', className: 'threadbtn', textContent: `💬 ${m.thread.count} ${m.thread.count === 1 ? 'reply' : 'replies'} in thread`, onclick: () => openThread(m.thread.id) });
function openThread(id) {
  const ch = S.cur?.channels.find((c) => c.id === id); if (!ch) return toast('That thread is not available');
  const parent = S.cur.channels.find((c) => c.id === ch.parentChannelId);
  open(ch, `↳ ${ch.name}` + (parent ? ` · #${parent.name}` : ''));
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
  $('#chanset').hidden = !hasPerm('manage_channels'); drawSidebar(); drawForum();
}
function drawForum() {
  const ch = S.chan; if (!ch || ch.kind !== 'forum') return;
  const posts = S.cur.channels.filter((c) => c.parentChannelId === ch.id).reverse();
  $('#forum').replaceChildren(el('div', { className: 'fhead' }, el('h2', { textContent: ch.name }), btn('New post', async () => {
    const v = await ask('New post', [{ name: 'title', label: 'Title', max: 100 }, { name: 'body', label: 'What do you want to discuss?', max: 2000 }], { ok: 'Post' }); if (!v) return;
    try { const t = await api('POST', `/channels/${ch.id}/posts`, { title: v.title }); await refresh(); openThread(t.id); await sleep(400); $('#text').value = v.body; $('#composer').requestSubmit(); } catch (e) { toast(e.message); }
  }, 'btn')), el('ul', { className: 'posts' }, ...(posts.length ? posts.map((c) => el('li', {}, el('button', { type: 'button', onclick: () => openThread(c.id) }, el('b', { textContent: c.title ?? c.name }), c.unread ? el('span', { className: 'pill', textContent: num(c.unread) }) : null))) : [el('li', { className: 'fine', textContent: 'No posts yet. Start the first one.' })])));
}
async function checkOnboarding(id) {
  try {
    const o = await api('GET', `/communities/${id}/onboarding`); if (!o.mustAccept || S.cur?.id !== id) return;
    const v = await ask('Welcome to ' + S.cur.name, [], { ok: 'I agree', needsOk: true, cancel: 'Read only for now', content: el('div', {}, o.welcome ? el('p', { textContent: o.welcome }) : null, el('h3', { textContent: 'Community rules' }), el('p', { className: 'rules', textContent: o.rules }), el('p', { className: 'fine', textContent: 'You need to agree before you can post.' })) });
    if (v) { await api('POST', `/communities/${id}/accept-rules`); toast('Thanks. You can post now.'); } else toast('You can read, but you cannot post until you agree to the rules.');
  } catch { /* not a member yet or no rules */ }
}
// events
async function eventsDialog() {
  if (!S.cur) return; const c = S.cur;
  let events; try { ({ events } = await api('GET', `/communities/${c.id}/events`)); } catch (e) { return toast(e.message); }
  const admin = isAdminRole(c.role);
  const box = el('div', {}, ...(events.length ? events.map((e) => el('div', { className: 'event' }, el('b', { textContent: e.title }), el('time', { textContent: new Date(e.startsAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) }), e.description ? el('p', { textContent: e.description }) : null,
    el('div', { className: 'row' }, btn(e.going ? 'Going ✓' : 'I am going', async () => { try { await api(e.going ? 'DELETE' : 'PUT', `/events/${e.id}/rsvp`); eventsDialog(); } catch (x) { toast(x.message); } }, e.going ? 'btn' : 'ghost'), el('span', { className: 'fine', textContent: `${e.count} going` }),
      e.channelId && c.channels.some((x) => x.id === e.channelId) ? btn('Open channel', () => { closeDlg(); const ch = c.channels.find((x) => x.id === e.channelId); (isVoice(ch.kind) ? joinVoice(ch) : open(ch)); }) : null,
      admin ? btn('Delete', async () => { try { await api('DELETE', `/events/${e.id}`); eventsDialog(); } catch (x) { toast(x.message); } }, 'danger') : null))) : [el('p', { textContent: 'No upcoming events.' })]),
    admin ? btn('New event', async () => {
      closeDlg(); const v = await ask('New event', [{ name: 'title', label: 'Title', max: 100 }, { name: 'description', label: 'Details (optional)', max: 500, required: false }, { name: 'when', label: 'Starts', type: 'datetime-local' }, { name: 'channelId', label: 'Where', type: 'select', options: [['', 'Anywhere'], ...c.channels.filter((x) => x.kind !== 'thread').map((x) => [x.id, x.name])] }], { ok: 'Schedule' }); if (!v) return;
      try { await api('POST', `/communities/${c.id}/events`, { title: v.title, description: v.description || null, startsAt: new Date(v.when).getTime(), channelId: v.channelId || null }); } catch (x) { toast(x.message); }
      eventsDialog();
    }, 'btn') : null);
  await ask('Events', [], { content: box });
}
$('#eventsbtn').onclick = eventsDialog;
// soundboard
const soundUrls = new Map();
async function playSound(id) {
  if (S.mic.deaf) return;
  if (!soundUrls.has(id)) soundUrls.set(id, api('GET', `/sounds/${id}`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b)));
  try { const a = new Audio(await soundUrls.get(id)); a.volume = 0.8; await a.play(); } catch { /* autoplay or decode failure */ }
}
$('#vsounds').onclick = async () => {
  const cid = S.cur?.id; if (!S.voice || !cid) return toast('Join a voice channel in a community first');
  let sounds; try { ({ sounds } = await api('GET', `/communities/${cid}/sounds`)); } catch (e) { return toast(e.message); }
  await ask('Soundboard', [], { content: el('div', { className: 'sbgrid' }, ...(sounds.length ? sounds.map((x) => el('button', { type: 'button', className: 'ghost', textContent: x.name, onclick: () => wsSend({ type: 'voice.sound', soundId: x.id }) })) : [el('p', { textContent: 'No sounds yet. Admins can add them in Manage community.' })])) });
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
async function pushEnable() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast('This browser does not support push notifications');
  try {
    if ((await Notification.requestPermission()) !== 'granted') return toast('Notifications were not allowed');
    const reg = await navigator.serviceWorker.register(BASE + '/sw.js'); await navigator.serviceWorker.ready;
    const { publicKey } = await api('GET', '/push/key');
    const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(publicKey) });
    await api('POST', '/push/subscribe', { endpoint: sub.endpoint }); toast('Push notifications are on for this device');
  } catch (e) { toast('Could not turn on push: ' + (e.message || e.name)); }
}
async function pushDisable() {
  try { const reg = await navigator.serviceWorker?.getRegistration(BASE + '/'); const sub = await reg?.pushManager.getSubscription(); if (sub) { await api('DELETE', `/push/subscribe?endpoint=${encodeURIComponent(sub.endpoint)}`); await sub.unsubscribe(); } toast('Push is off for this device'); } catch (e) { toast(e.message); }
}
async function messageActions(m) {
  const mine = m.authorId === S.me.id, canMod = hasPerm('delete_messages'), canPin = S.mode === 'dm' || hasPerm('pin');
  const box = el('div', {},
    el('div', { className: 'emojis' }, ...EMOJI.map((e) => el('button', { type: 'button', 'aria-label': 'React ' + e, textContent: e, onclick: () => { closeDlg(); react(m, e, !m.reactions.find((r) => r.emoji === e)?.users.includes(S.me.id)); } }))),
    el('div', { className: 'row' }, btn('More emoji…', () => { closeDlg(); openEmojiPicker((e) => react(m, e, true), 'React with…'); })),
    el('div', { className: 'row' },
      btn('Reply', () => { closeDlg(); setReply(m); }),
      !m.deleted && S.mode === 'community' && S.chan?.kind !== 'thread' ? btn(m.thread ? 'Open thread' : 'Start thread', () => { closeDlg(); m.thread ? openThread(m.thread.id) : startThread(m); }) : null,
      !m.deleted ? btn('Forward', () => { closeDlg(); quickSwitch({ title: 'Forward to…', onPick: (t) => forwardTo(t, m) }); }) : null,
      btn('Copy text', () => { navigator.clipboard?.writeText(m.content).then(() => toast('Copied'), () => toast('Copy failed')); closeDlg(); }),
      mine && !m.bot ? btn('Edit', async () => { closeDlg(); const v = await ask('Edit message', [{ name: 'content', label: 'Message', value: m.content, max: 4000 }], { ok: 'Save' }); if (v) (S.chan?.e2ee ? sendEvent({ t: 'edit', target: m.id, text: v.content }) : api('PATCH', `/messages/${m.id}`, v)).catch((e) => toast(e.message)); }) : null,
      !m.deleted && canPin ? btn(m.pinned ? 'Unpin' : 'Pin', async () => { closeDlg(); try { await api(m.pinned ? 'DELETE' : 'PUT', `/messages/${m.id}/pin`); } catch (e) { toast(e.message); } }) : null,
      mine || canMod ? btn('Delete', async () => { closeDlg(); try { await api('DELETE', `/messages/${m.id}`); } catch (e) { toast(e.message); } }, 'danger') : null,
      !mine ? btn('Report', async () => { closeDlg(); const v = await ask('Report message', [{ name: 'reason', label: 'What is wrong with it?', max: 500 }], { ok: 'Send report' }); if (v) api('POST', `/messages/${m.id}/report`, S.chan?.e2ee ? { ...v, snapshot: m.content } : v).then(() => toast('Reported. Thank you.'), (e) => toast(e.message)); }) : null));
  await ask('Message', [], { content: box });
}
async function forwardTo(t, m) {
  const before = S.chan?.id; t.go();
  for (let i = 0; i < 40; i++) { await sleep(100); if (S.chan && S.chan.id !== before) break; if (t.label.startsWith('#') && S.chan?.name === t.label.slice(2)) break; }
  await sleep(150);
  const text = ('> ' + m.content.split('\n').join('\n> ') + `\n↪ forwarded from ${m.author}`).slice(0, 4000);
  $('#text').value = text; $('#text').focus(); toast('Forward ready: review it, then send');
}
function setReply(m) { S.replyTo = { id: m.id, author: m.author, snippet: m.content.slice(0, 80) }; $('#replytext').textContent = `Replying to ${m.author}: ${S.replyTo.snippet}`; $('#replybar').hidden = false; $('#text').focus(); }
function clearReply() { S.replyTo = null; $('#replybar').hidden = true; }
$('#replycancel').onclick = clearReply;
function drawStaged() { $('#staged').replaceChildren(...S.staged.map((s, i) => el('span', {}, s.name + ' ', btn('✕', () => { S.staged.splice(i, 1); drawStaged(); }, 'link')))); }
$('#attach').onclick = () => $('#file').click();
$('#file').onchange = async (ev) => {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f || !S.chan) return;
  if (f.size > (S.config.limits?.upload ?? 5e6)) return toast('Image is too large (5 MB max)');
  try {
    if (S.chan.e2ee) {
      if (!S.e2eeLib.IMAGE_TYPES.includes(f.type)) return toast('Only PNG, JPEG, GIF and WebP images can be sent');
      const { blob, key } = await S.e2eeLib.encryptFile(new Uint8Array(await f.arrayBuffer())); // encrypted here, before it leaves the browser
      const a = await api('POST', `/channels/${S.chan.id}/attachments`, new Blob([blob]));
      S.staged.push({ id: a.id, name: f.name.slice(0, 80), key, type: f.type, size: f.size });
    } else { const a = await api('POST', `/channels/${S.chan.id}/attachments?name=${encodeURIComponent(f.name)}`, f); S.staged.push(a); }
    drawStaged();
  } catch (e) { toast(e.message); }
};
let pollText = null;
$('#composer').addEventListener('submit', async (ev) => {
  const raw = $('#text').value.trim();
  if (raw.startsWith('/poll ')) {
    const parts = raw.slice(6).split('|').map((x) => x.trim()).filter(Boolean);
    if (parts.length < 3 || parts.length > 11) { ev.preventDefault(); ev.stopImmediatePropagation(); return toast('Use /poll Question | option | option (2 to 10 options)'); }
    pollText = ['📊 ' + parts[0], ...parts.slice(1).map((o, i) => `${POLL_NUM[i]} ${o}`)].join('\n'); // the input strips newlines, so carry the poll text separately
  } else if (raw.startsWith('/') && S.mode === 'community' && S.chan && !isVoice(S.chan.kind)) {
    const [name, ...rest] = raw.slice(1).split(/\s+/), cmd = S.commands.find((c) => c.name === name.toLowerCase());
    if (cmd) { ev.preventDefault(); ev.stopImmediatePropagation(); $('#text').value = ''; try { await api('POST', `/channels/${S.chan.id}/commands`, { name: cmd.name, args: rest.join(' '), bot: S.commands.filter((c) => c.name === cmd.name).length > 1 ? cmd.bot : undefined }); toast(`Sent /${cmd.name} to ${cmd.bot}`); } catch (e) { toast(e.message); } return; }
  }
  ev.preventDefault();
  const content = pollText ?? $('#text').value.trim(); pollText = null;
  if ((!content && !S.staged.length) || !S.chan) return;
  const p = { nonce: crypto.randomUUID(), content, replyTo: S.replyTo?.id, reply: S.replyTo ?? undefined, attachmentIds: S.staged.map((s) => s.id), files: S.staged.filter((x) => x.key), status: 'pending', chan: S.chan.id, e2ee: S.chan.e2ee, dmId: S.chan.dmId, cid: S.chan.cid, chObj: S.chan };
  S.pending.set(p.nonce, p); $('#text').value = ''; clearReply(); S.staged = []; drawStaged(); render();
  await trySend(p);
});
async function trySend(p) {
  if (p.e2ee) {
    try { const m = await e2eeSend(p.chObj, { t: 'm', text: p.content, reply: p.reply, files: p.files }, p.attachmentIds); if (S.chan?.id === p.chan) { ingest(m); await rebuild(); } S.pending.delete(p.nonce); render(); }
    catch (e) { p.status = 'failed'; p.error = e.message; render(); }
    return;
  }
  for (let i = 0; i < 5; i++) {
    try { // safe to retry: the server dedupes by nonce
      const m = await api('POST', `/channels/${p.chan}/messages`, { content: p.content, nonce: p.nonce, replyTo: p.replyTo, attachmentIds: p.attachmentIds });
      S.pending.delete(p.nonce); if (S.chan?.id === p.chan) ingest(m); render(); return;
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 429) { p.status = 'failed'; p.error = e.message; render(); return; }
      await sleep(500 * 2 ** i);
    }
  }
  p.status = 'failed'; p.error = 'no connection'; render();
}
$('#searchForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const q = $('#search').value.trim(), id = S.cur?.id ?? S.chan?.dmId; if (q.length < 2 || !id) return;
  if (S.chan?.e2ee) { // the server cannot read encrypted chats, so search runs on this device only
    if (S.hasOlder) { toast('Loading older messages to search them…'); for (let i = 0; i < 20 && S.hasOlder; i++) await $('#older').onclick(); }
    const hits = [...S.msgs.values()].filter((m) => !m.deleted && !m.lost && m.content.toLowerCase().includes(q.toLowerCase()));
    await ask(`Results for “${q}”`, [], { content: el('div', {}, el('p', { className: 'fine', textContent: 'Encrypted chats are searched on this device only, across the messages it has loaded.' }), hits.length ? null : el('p', { textContent: 'Nothing found.' }), ...hits.map((r) => item(el('span', {}, el('b', { textContent: r.author + ': ' }), r.content.slice(0, 160)))))});
    return;
  }
  try {
    const { results } = await api('GET', `/communities/${id}/search?q=${encodeURIComponent(q)}`);
    const box = el('div', {}, results.length ? null : el('p', { textContent: 'Nothing found.' }), ...results.map((r) => item(el('span', {}, el('b', { textContent: `${r.author} in #${r.channelName ?? 'chat'}: ` }), r.content.slice(0, 160)), btn('Open', () => { closeDlg(); const ch = S.cur?.channels.find((c) => c.id === r.channelId); if (ch) open(ch); }))));
    await ask(`Results for “${q}”`, [], { content: box });
  } catch (e) { toast(e.message); }
});
$('#menu').onclick = () => { const o = $('#channels').classList.toggle('open'); $('#menu').setAttribute('aria-expanded', String(o)); };
$('#channels').addEventListener('click', (e) => { if (e.target.closest('#clist button, .tools button')) { $('#channels').classList.remove('open'); $('#menu').setAttribute('aria-expanded', 'false'); } });

// ---------- community / DM actions ----------
async function createCommunity() { const v = await ask('Create a community', [{ name: 'name', label: 'Community name', max: 64 }, { name: 'privacy', label: 'Privacy', type: 'select', options: [['encrypted', 'End-to-end encrypted (recommended)'], ['open', 'Not encrypted: search, bots and public listing work']] }], { ok: 'Create' }); if (!v) return; try { const c = await api('POST', '/communities', { name: v.name, encrypted: v.privacy !== 'open' }); S.cur = null; S.chan = null; await refresh(); pick(c.id); } catch (e) { toast(e.message); } }
async function joinCommunity() { const v = await ask('Join a community', [{ name: 'code', label: 'Invite code', max: 64 }], { ok: 'Join' }); if (!v) return; try { const c = await api('POST', `/invites/${encodeURIComponent(v.code.trim())}/join`); S.e2ee?.gone.delete(c.id); S.chan = null; await refresh(); pick(c.id); } catch (e) { toast(e.message); } }
async function discover() {
  try {
    const d = await api('GET', '/discover');
    const box = el('div', {}, el('p', { className: 'fine', textContent: d.ranking }), d.communities.length ? null : el('p', { textContent: 'No public communities yet. Owners can opt in from Manage.' }),
      ...d.communities.map((c) => item(el('span', {}, el('b', { textContent: c.name }), ` · ${c.members} members · ${c.active} active this week`, c.description ? el('div', { className: 'fine', textContent: c.description }) : null),
        c.joined ? el('span', { textContent: 'Joined' }) : btn('Join', async () => { try { await api('POST', `/communities/${c.id}/join`); closeDlg(); S.chan = null; await refresh(); pick(c.id); } catch (e) { toast(e.message); } }, ''))));
    await ask('Discover communities', [], { content: box });
  } catch (e) { toast(e.message); }
}
$('#newChannel').onclick = async () => {
  if (S.mode === 'dm') {
    const v = await ask('New message', [{ name: 'names', label: 'Username (comma-separate several for a group chat)', max: 300 }], { ok: 'Start' }); if (!v) return;
    try { const d = await api('POST', '/dms', { usernames: v.names.split(',').map((s) => s.trim()).filter(Boolean) }); await refresh(); openDm(S.dms.find((x) => x.id === d.id)); } catch (e) { toast(e.message); }
  } else {
    const cats = S.cur.categories ?? [];
    const v = await ask('New channel', [{ name: 'name', label: 'Name', max: 64 }, { name: 'kind', label: 'Type', type: 'select', options: [['text', 'Text'], ['voice', 'Voice'], ['announce', 'Announcement (only admins post)'], ['forum', 'Forum (each post is a thread)'], ['stage', 'Stage (speakers and an audience)'], ['category', 'Category (a group of channels)']] }, ...(cats.length ? [{ name: 'categoryId', label: 'Category', type: 'select', options: [['', 'None'], ...cats.map((k) => [k.id, k.name])] }] : [])], { ok: 'Create' }); if (!v) return;
    try { if (v.kind === 'category') await api('POST', `/communities/${S.cur.id}/categories`, { name: v.name }); else await api('POST', `/communities/${S.cur.id}/channels`, { name: v.name, kind: v.kind, categoryId: v.categoryId || undefined }); } catch (e) { toast(e.message); }
  }
};
async function openFriends() {
  let d; try { d = await api('GET', '/friends'); } catch (e) { return toast(e.message); }
  const act = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } openFriends(); };
  const row = (u, ...acts) => item(el('span', { className: 'frow' }, avatar(u.username), el('span', { textContent: u.username + (u.online ? ' · online' : '') })), ...acts);
  const box = el('div', { id: 'friendsbox' },
    el('div', { className: 'row' }, btn('Add friend', async () => { closeDlg(); const v = await ask('Add friend', [{ name: 'username', label: 'Username', max: 32 }], { ok: 'Send request' }); if (v) { try { const r = await api('POST', '/friends', { username: v.username.trim() }); toast(r.status === 'accepted' ? 'You are now friends' : 'Request sent'); } catch (e) { toast(e.message); } } openFriends(); }, 'btn')),
    d.incoming.length ? section(`Requests (${d.incoming.length})`) : null,
    ...d.incoming.map((u) => row(u, btn('Accept', act(() => api('POST', '/friends', { username: u.username }))), btn('Decline', act(() => api('DELETE', `/friends/${u.id}`))))),
    d.outgoing.length ? section('Sent') : null, ...d.outgoing.map((u) => row(u, btn('Cancel', act(() => api('DELETE', `/friends/${u.id}`))))),
    section(`Friends (${d.friends.length})`),
    ...(d.friends.length ? d.friends.map((u) => row(u, btn('Message', () => startDmWith(u.username)), btn('Remove', act(() => api('DELETE', `/friends/${u.id}`))))) : [el('p', { textContent: 'No friends yet. Add someone by username.' })]));
  await ask('Friends', [], { content: box });
}
async function showProfile(username) {
  let u; try { u = await api('GET', `/users/${encodeURIComponent(username)}`); } catch (e) { return toast(e.message); }
  if (u.avatar) avatars.set(u.username, { id: u.id, ver: u.avatar });
  const banner = el('div', { className: 'pbanner' });
  if (u.banner) api('GET', `/users/${u.id}/image?kind=banner`, undefined, true).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('x')))).then((b) => banner.append(el('img', { src: URL.createObjectURL(b), alt: '' })), () => {});
  const mine = u.id === S.me.id, acts = [];
  if (!mine && !u.bot) {
    acts.push(btn('Message', () => startDmWith(u.username)));
    acts.push(btn('Add friend', async () => { try { const r = await api('POST', '/friends', { username: u.username }); toast(r.status === 'accepted' ? 'You are now friends' : 'Friend request sent'); } catch (e) { toast(e.message); } }));
  }
  if (S.mode === 'community' && S.cur && isAdminRole(S.cur.role) && !u.bot) {
    acts.push(btn('Roles', async () => {
      closeDlg();
      const [{ roles }] = await Promise.all([api('GET', `/communities/${S.cur.id}/roles`)]); const mem = roster.list.find((x) => x.id === u.id);
      if (!roles.length) return toast('Create a role first in Manage community');
      const v = await ask('Roles: ' + u.username, [], { ok: 'Save', needsOk: true, content: el('fieldset', {}, ...roles.map((ro) => el('label', { className: 'chk' }, el('input', { type: 'checkbox', name: 'r_' + ro.id, checked: !!mem?.roleIds?.includes(ro.id) }), ' ' + ro.name))) });
      if (v) try { await api('PUT', `/communities/${S.cur.id}/members/${u.id}/roles`, { roles: roles.filter((ro) => v['r_' + ro.id] === 'on').map((ro) => ro.id) }); refreshMembersSoon(true); toast('Roles updated'); } catch (e) { toast(e.message); }
    }));
  }
  await ask(u.username, [], { content: el('div', { className: 'pcard' }, banner, el('div', { className: 'phead' }, avatar(u.username), el('b', {}, u.username, ...badgeEls(u.badges)), u.bot ? el('span', { className: 'rtag', textContent: 'BOT' }) : null), el('p', { className: 'pbio', textContent: u.bio ?? (mine ? 'You have not written a bio yet.' : 'No bio.') }), el('div', { className: 'row' }, ...acts)) });
}
function pickImage(kind) {
  const f = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp' });
  f.onchange = async () => {
    const file = f.files[0]; if (!file) return;
    try { const r = await api('PUT', `/me/image?kind=${kind}`, file); if (kind === 'avatar') { avatars.set(S.me.username, { id: S.me.id, ver: r.updatedAt }); drawMe(); drawMembers(); render(); } toast(kind === 'avatar' ? 'Avatar updated' : 'Banner updated'); } catch (e) { toast(e.message); }
  };
  f.click();
}
async function startDmWith(username) { try { const d = await api('POST', '/dms', { usernames: [username] }); closeDlg(); await refresh(); openDm(S.dms.find((x) => x.id === d.id)); } catch (e) { toast(e.message); } }

$('#people').onclick = async () => {
  const id = S.cur?.id ?? S.chan?.dmId; if (!id) return;
  const canMod = S.mode === 'community' && isAdminRole(S.cur?.role), isOwner = S.cur?.role === 'owner';
  const box = el('div'), verBox = el('div');
  if (S.mode === 'dm' && S.chan?.e2ee && S.e2ee) S.e2ee.fingerprint(S.chan.dmId).then((fp) => verBox.append(el('h3', { textContent: 'Verify encryption' }), el('p', { className: 'fine', textContent: 'Everyone in this conversation should see the same code. Compare it in person or over a call you trust; if it differs, someone is not who they appear to be.' }), el('code', { className: 'blk', textContent: fp }))).catch(() => verBox.append(el('p', { className: 'fine', textContent: 'No encryption code is available on this device.' })));
  if (S.mode === 'community' && S.cur?.e2ee && S.e2ee) S.e2ee.memberCodes(S.cur.id).then((codes) => { verBox.append(el('h3', { textContent: 'Verify encryption' }), el('p', { className: 'fine', textContent: 'Each person has a code for their keys. Compare yours with theirs in person or on a call you trust. If a code ever differs, they are not who they appear to be. Codes change when someone adds a new device.' }), ...[...codes].map(([u, c]) => el('div', { className: 'fine' }, `${S.names.get(u) ?? u}: `, el('code', { textContent: c }))), ); }).catch(() => {});
  async function fill() {
    const members = await fetchMembers(id);
    box.replaceChildren(el('p', { className: 'fine', textContent: `${members.filter((m) => m.online).length} of ${members.length} online` }), ...members.map((m) => {
      const mine = m.id === S.me.id, lower = ({ member: 1, admin: 2, owner: 3 })[m.role] < ({ member: 1, admin: 2, owner: 3 })[S.cur?.role ?? 'member'];
      const timed = m.timeoutUntil && m.timeoutUntil > Date.now();
      return item(el('span', {}, el('span', { className: 'dot' + (m.online ? ' on' : ''), 'aria-label': m.online ? 'online' : 'offline' }), el('b', { textContent: m.username }), m.bot ? ' [bot]' : '', ` · ${m.role}`, timed ? ' · timed out' : '', m.status ? el('div', { className: 'fine', textContent: m.status }) : null),
        !mine && !m.bot ? btn('Message', () => startDmWith(m.username)) : null,
        canMod && !mine && lower ? btn(timed ? 'Lift timeout' : 'Timeout 10m', async () => { await api('POST', `/communities/${id}/members/${m.id}/timeout`, { minutes: timed ? 0 : 10 }).catch((e) => toast(e.message)); fill(); }) : null,
        canMod && !mine && lower ? btn('Kick', async () => { await api('DELETE', `/communities/${id}/members/${m.id}`).catch((e) => toast(e.message)); fill(); }) : null,
        canMod && !mine && lower ? btn('Ban', async () => { await api('POST', `/communities/${id}/members/${m.id}/ban`, {}).catch((e) => toast(e.message)); fill(); }, 'danger') : null,
        isOwner && !mine && m.role !== 'owner' && !m.bot ? btn(m.role === 'admin' ? 'Make member' : 'Make admin', async () => { await api('POST', `/communities/${id}/members/${m.id}/role`, { role: m.role === 'admin' ? 'member' : 'admin' }).catch((e) => toast(e.message)); fill(); }) : null);
    }));
  }
  await ask('People', [], { content: el('div', {}, verBox, box), onOpen: fill });
};
$('#manage').onclick = async () => {
  const c = S.cur; if (!c) return;
  const admin = isAdminRole(c.role), owner = c.role === 'owner';
  const box = el('div');
  async function fill() {
    box.replaceChildren();
    { const { emojis } = await api('GET', `/communities/${c.id}/emojis`).catch(() => ({ emojis: [] }));
      box.append(section(`Custom emoji (${emojis.length}/50)`), el('p', { className: 'fine', textContent: 'Type :name: in a message to use one. Emoji are PNG, GIF or WebP up to 256 KB and are stored on the server, so everyone in the community can see them even if messages are encrypted.' }),
        ...emojis.map((e) => item(el('span', { className: 'emorow' }, emojiImg(e.name, e.id), ' :' + e.name + ':'), admin ? btn('Remove', async () => { try { await api('DELETE', `/emojis/${e.id}`); } catch (x) { toast(x.message); } fill(); }, 'danger') : null)),
        admin ? btn('Add emoji', () => { const f = el('input', { type: 'file', accept: 'image/png,image/gif,image/webp' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const name = file.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32); const v = await ask('Emoji name', [{ name: 'name', label: 'Name (letters, numbers, underscores)', value: name, max: 32 }], { ok: 'Add' }); if (!v) return; const r = await api('POST', `/communities/${c.id}/emojis?name=${encodeURIComponent(v.name)}`, file).catch((x) => (toast(x.message), null)); if (r) { toast('Emoji added'); } $('#manage').click(); }; f.click(); }) : null); }
    if (admin) {
      const { roles, perms } = await api('GET', `/communities/${c.id}/roles`).catch(() => ({ roles: [], perms: [] }));
      const roleForm = async (ro) => {
        closeDlg();
        const boxes = perms.map((p) => el('label', { className: 'chk' }, el('input', { type: 'checkbox', name: 'perm_' + p, checked: !!ro?.perms.includes(p) }), ' ' + p.replace('_', ' ')));
        const v = await ask(ro ? 'Edit role' : 'New role', [{ name: 'name', label: 'Name', value: ro?.name ?? '', max: 32 }, { name: 'color', label: 'Colour', type: 'color', value: ro?.color || '#5b86ff' }], { ok: 'Save', content: el('fieldset', {}, el('legend', { textContent: 'Permissions (owners and admins always have all of them)' }), ...boxes) });
        if (!v) return;
        const body = { name: v.name, color: v.color, perms: perms.filter((p) => v['perm_' + p] === 'on') };
        try { await (ro ? api('PATCH', `/roles/${ro.id}`, body) : api('POST', `/communities/${c.id}/roles`, body)); } catch (e) { toast(e.message); }
      };
      box.append(section(`Roles (${roles.length}/25)`), el('p', { className: 'fine', textContent: 'Roles add a colour and optional permissions. Give them to people from their profile card.' }),
        ...roles.map((ro) => item(el('span', {}, el('i', { className: 'swatch' }), ' ' + ro.name + (ro.perms.length ? ' · ' + ro.perms.join(', ') : '')), btn('Edit', () => roleForm(ro)), btn('Delete', async () => { try { await api('DELETE', `/roles/${ro.id}`); fill(); } catch (e) { toast(e.message); } }, 'danger'))),
        btn('New role', () => roleForm(null)));
      for (const sw of box.querySelectorAll('.swatch')) { const ro = roles[[...box.querySelectorAll('.swatch')].indexOf(sw)]; if (ro?.color) sw.style.setProperty('background', ro.color); }
      { const ob = await api('GET', `/communities/${c.id}/onboarding`).catch(() => ({})), am = await api('GET', `/communities/${c.id}/automod`).catch(() => ({ words: [], encrypted: false }));
        box.append(section('Rules and welcome'), el('p', { className: 'fine', textContent: 'When rules are required, people who join afterwards must agree before they can post. Existing members are not affected.' }),
          btn('Edit rules', async () => { closeDlg(); const v = await ask('Rules and welcome', [{ name: 'welcome', label: 'Welcome message (optional)', value: ob.welcome ?? '', max: 500, required: false }, { name: 'rules', label: 'Rules', value: ob.rules ?? '', max: 2000, required: false }, { name: 'required', label: 'Require agreement before posting', type: 'select', options: [['no', 'No'], ['yes', 'Yes']] }], { ok: 'Save' }); if (!v) return; try { await api('PUT', `/communities/${c.id}/onboarding`, { welcome: v.welcome || null, rules: v.rules || null, required: v.required === 'yes' }); toast('Saved'); } catch (e) { toast(e.message); } }),
          section('Auto-moderation'), el('p', { className: 'fine', textContent: am.encrypted ? 'This community is end-to-end encrypted, so the server cannot read messages and auto-moderation cannot run. It works in unencrypted communities only.' : 'Blocks messages from members (not admins) before they are stored. Each block is recorded in the audit log without the message text.' }),
          btn('Edit rules for blocking', async () => { closeDlg(); const v = await ask('Auto-moderation', [{ name: 'words', label: 'Blocked words, comma separated', value: (am.words ?? []).join(', '), max: 1000, required: false }, { name: 'links', label: 'Block links', type: 'select', options: [['no', 'No'], ['yes', 'Yes']] }, { name: 'mentions', label: 'Max mentions per message (0 = no limit)', value: String(am.maxMentions ?? 0), max: 2 }], { ok: 'Save' }); if (!v) return; try { await api('PUT', `/communities/${c.id}/automod`, { words: v.words.split(',').map((x) => x.trim()).filter(Boolean), blockLinks: v.links === 'yes', maxMentions: Number(v.mentions) || 0 }); toast('Saved'); } catch (e) { toast(e.message); } }));
        const { sounds } = await api('GET', `/communities/${c.id}/sounds`).catch(() => ({ sounds: [] }));
        box.append(section(`Stickers and sounds`), el('p', { className: 'fine', textContent: 'Stickers are large emoji (PNG, GIF or WebP up to 512 KB, max 30). Sounds are short clips (MP3, OGG, WAV or WebM up to 200 KB, max 20) that play for everyone in your voice channel. Both are stored on the server, not end-to-end encrypted.' }),
          btn('Add sticker', () => { const f = el('input', { type: 'file', accept: 'image/png,image/gif,image/webp' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const v = await ask('Sticker name', [{ name: 'name', label: 'Name (letters, numbers, underscore)', max: 32 }], { ok: 'Add' }); if (!v) return; try { await api('POST', `/communities/${c.id}/emojis?name=${encodeURIComponent(v.name)}&sticker=1`, file); await loadEmoji(); toast('Sticker added'); } catch (e) { toast(e.message); } }; f.click(); }),
          ...sounds.map((x) => item(el('span', { textContent: '🔊 ' + x.name }), btn('Remove', async () => { try { await api('DELETE', `/sounds/${x.id}`); fill(); } catch (e) { toast(e.message); } }, 'danger'))),
          btn('Add sound', () => { const f = el('input', { type: 'file', accept: 'audio/mpeg,audio/ogg,audio/wav,audio/webm' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const v = await ask('Sound name', [{ name: 'name', label: 'Name (letters, numbers, underscore)', max: 32 }], { ok: 'Add' }); if (!v) return; try { await api('POST', `/communities/${c.id}/sounds?name=${encodeURIComponent(v.name)}`, file); toast('Sound added'); } catch (e) { toast(e.message); } }; f.click(); })); }
      box.append(section('Invite people'), btn('Create invite code', async () => { const { code } = await api('POST', `/communities/${c.id}/invites`, {}).catch((e) => (toast(e.message), {})); if (code) { closeDlg(); await ask('Invite code', [], { content: el('div', {}, el('p', { textContent: 'Shown once. Expires in 7 days.' }), el('code', { className: 'blk', textContent: code })) }); } }, ''));
      const { reports } = await api('GET', `/communities/${c.id}/reports`);
      box.append(section(`Reports (${reports.length})`), ...(reports.length ? reports.map((r) => item(el('span', {}, el('b', { textContent: 'Reason: ' }), r.reason, el('div', { className: 'fine', textContent: 'Message: ' + r.snapshot.slice(0, 200) })),
        btn('Delete message', async () => { await api('POST', `/reports/${r.id}/resolve`, { action: 'delete' }); fill(); }, 'danger'), btn('Dismiss', async () => { await api('POST', `/reports/${r.id}/resolve`, { action: 'dismiss' }); fill(); }))) : [el('p', { className: 'fine', textContent: 'No open reports.' })]));
      if (c.e2ee) { box.append(section('Encryption'), el('p', { className: 'fine', textContent: 'This community is end-to-end encrypted. Webhooks, bots, public listing and server search are off because the server cannot read messages. Names, channels and who is a member stay visible to the server.' })); }
      const { webhooks } = c.e2ee ? { webhooks: [] } : await api('GET', `/communities/${c.id}/webhooks`);
      if (!c.e2ee) box.append(section('Webhooks'), ...webhooks.map((w) => item(el('span', { textContent: `${w.name} → #${c.channels.find((x) => x.id === w.channel_id)?.name ?? '?'}` }), btn('Delete', async () => { await api('DELETE', `/webhooks/${w.id}`); fill(); }, 'danger'))),
        btn('Create webhook', async () => {
          closeDlg(); const v = await ask('New webhook', [{ name: 'name', label: 'Name', max: 24 }, { name: 'channelId', label: 'Channel', type: 'select', options: c.channels.filter((x) => x.kind === 'text').map((x) => [x.id, '#' + x.name]) }], { ok: 'Create' }); if (!v) return;
          try { const w = await api('POST', `/communities/${c.id}/webhooks`, v); await ask('Webhook URL', [], { content: el('div', {}, el('p', { textContent: 'POST JSON {"content": "..."} to this URL. Shown once; treat it like a password.' }), el('code', { className: 'blk', textContent: location.origin + BASE + w.path }))}); } catch (e) { toast(e.message); }
        }));
      const { entries } = await api('GET', `/communities/${c.id}/audit`);
      box.append(section('Moderation log'), ...entries.slice(0, 15).map((e) => el('p', { className: 'fine', textContent: `${new Date(e.created_at).toLocaleString()} · ${S.names.get(e.actor_id) ?? 'someone'} · ${e.action}${e.target ? ' · ' + (S.names.get(e.target) ?? e.target.slice(0, 8)) : ''}` })));
      box.append(section('Community'), el('div', { className: 'row' }, btn('Rename / description', async () => { closeDlg(); const v = await ask('Edit community', [{ name: 'name', label: 'Name', value: c.name, max: 64 }, { name: 'description', label: 'Description (shown in Discover)', value: c.description ?? '', max: 300, required: false }], { ok: 'Save' }); if (v) { await api('PATCH', `/communities/${c.id}`, v).catch((e) => toast(e.message)); await refresh(); } }),
        btn('Export structure (JSON)', async () => { const r = await api('GET', `/communities/${c.id}/export`, undefined, true); download('converune-community.json', await r.text()); }),
        owner && !c.e2ee ? btn(c.public ? 'Make private' : 'List in Discover', async () => { await api('PATCH', `/communities/${c.id}`, { public: !c.public }).catch((e) => toast(e.message)); await refresh(); closeDlg(); }) : null));
    }
    box.append(section('Leave'), el('div', { className: 'row' }, !owner ? btn('Leave community', async () => { await api('POST', `/communities/${c.id}/leave`).catch((e) => toast(e.message)); closeDlg(); S.cur = null; S.chan = null; refresh(); }, 'danger') : null,
      owner ? btn('Transfer ownership', async () => { closeDlg(); const ms = (await fetchMembers(c.id)).filter((m) => m.id !== S.me.id && !m.bot); const v = await ask('Transfer ownership', [{ name: 'userId', label: 'New owner', type: 'select', options: ms.map((m) => [m.id, m.username]) }], { ok: 'Transfer' }); if (v) { await api('POST', `/communities/${c.id}/transfer`, v).catch((e) => toast(e.message)); refresh(); } }) : null,
      owner ? btn('Delete community', async () => { closeDlg(); const v = await ask('Delete community', [{ name: 'confirm', label: `Type "${c.name}" to confirm. This deletes every message and file permanently.`, max: 64 }], { ok: 'Delete forever' }); if (v?.confirm === c.name) { await api('DELETE', `/communities/${c.id}`).catch((e) => toast(e.message)); S.cur = null; S.chan = null; refresh(); } }, 'danger') : null));
  }
  await ask('Manage · ' + c.name, [], { content: box, onOpen: () => fill().catch((e) => toast(e.message)) });
};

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
function voiceSettings(sel, lab) {
  const mic = devSel('mic', 'micId', switchMic), spk = devSel('spk', 'speakerId', applySpeaker), cam = devSel('cam', 'camId', () => { if (S.voice?.local.camera) { stopLocal('camera'); toggleCamera(); } });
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
    lab('Input mode', mode), keyRow, window.__converuneDesktop ? el('p', { className: 'fine', textContent: 'Desktop app: the global push-to-talk hotkey ' + window.__converuneDesktop.pttHotkey + ' works even when Converune is in the background.' }) : null, chk('echo', 'Echo cancellation'), chk('noise', 'Noise suppression'), chk('agc', 'Automatic gain control')];
}
const keyName = (c) => ({ Backquote: '` (backtick)', Space: 'Space', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', ShiftRight: 'Right Shift', AltRight: 'Right Alt', CapsLock: 'Caps Lock' })[c] ?? String(c).replace(/^Key|^Digit/, '');
const ACCENTS = ['', '#2D5BFF', '#7CF2FF', '#3DDC97', '#FF6B8B', '#B58CFF', '#FFB347', '#FF8F5E'];
$('#settings').onclick = async () => {
  const box = el('div');
  const sel = (name, opts, cur) => el('select', { onchange: (e) => { prefs[name] = e.target.value; savePrefs(); } }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === cur })));
  const lab = (t, input) => el('label', {}, t, input);
  async function fill() {
    const [{ sessions }, { blocks }, { bots }, { user }] = await Promise.all([api('GET', '/sessions'), api('GET', '/blocks'), api('GET', '/bots'), api('GET', '/me')]);
    S.me = user;
    const quiet = (k) => el('input', { type: 'time', value: prefs[k], onchange: (e) => { prefs[k] = e.target.value; savePrefs(); } });
    const allChans = [...S.communities.flatMap((c) => c.channels.filter((x) => x.kind === 'text').map((x) => [x.id, `${c.name} › #${x.name}`])), ...S.dms.map((d) => [d.channelId, '✉ ' + dmName(d)])];
    box.replaceChildren(
      section('Appearance'),
      lab('Theme', sel('theme', [['auto', 'Match system'], ['light', 'Light'], ['dark', 'Dark'], ['contrast', 'High contrast']], prefs.theme)),
      el('div', {}, el('span', { className: 'fine', textContent: 'Accent colour' }), el('div', { className: 'swatches' }, ...ACCENTS.map((a) => el('button', { type: 'button', 'aria-label': a ? 'Accent ' + a : 'Default accent', 'aria-pressed': prefs.accent === a, style: `background:${a || '#5B86FF'}`, onclick: () => { prefs.accent = a; savePrefs(); fill(); } })))),
      lab('Density', sel('density', [['comfortable', 'Comfortable'], ['compact', 'Compact']], prefs.density)),
      lab('Font', sel('font', [['serif', 'Serif'], ['sans', 'Sans-serif'], ['mono', 'Monospace']], prefs.font)),
      lab('Motion', sel('motion', [['auto', 'Follow system'], ['reduce', 'Reduce motion']], prefs.motion)),
      ...voiceSettings(sel, lab),
      section('Notifications'),
      el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: !!prefs.linkPreviews, onchange: (e) => { prefs.linkPreviews = e.target.checked; savePrefs(); render(); } }), ' Show link previews. This sends the link to the Converune server, which fetches the page for you, even in encrypted chats. Off by default.'),
      btn('Turn on push notifications on this device', pushEnable), btn('Turn off push', pushDisable),
      el('p', { className: 'fine', textContent: 'Push notifications tell you something new happened while Converune is closed. They never include message text or names. They need a browser that supports Web Push and a push service chosen by your browser, which learns only that a notification was sent.' }),
      lab('Alert me for', sel('notify', [['all', 'Every message'], ['mentions', 'Mentions and direct messages only'], ['none', 'Nothing']], prefs.notify)),
      el('div', { className: 'row' }, lab('Quiet hours from', quiet('quietFrom')), lab('until', quiet('quietTo'))),
      btn('Enable desktop notifications', async () => toast(('Notification' in window ? await Notification.requestPermission() : 'unsupported') === 'granted' ? 'Enabled' : 'Not enabled')),
      el('details', {}, el('summary', { textContent: 'Muted channels' }), ...allChans.map(([id, name]) => el('label', {}, el('input', { type: 'checkbox', checked: prefs.muted.includes(id), onchange: (e) => { prefs.muted = e.target.checked ? [...prefs.muted, id] : prefs.muted.filter((x) => x !== id); savePrefs(); drawNav(); drawSidebar(); updateTitle(); } }), ' ' + name))),
      section('Account · ' + user.username),
      el('div', { className: 'row' }, lab('Presence', (() => { const sl = el('select', { onchange: async (e) => { try { await api('PUT', '/me/presence', { mode: e.target.value }); S.me.presence = e.target.value; drawMembers(); toast('Presence updated'); } catch (x) { toast(x.message); } } }, ...[['online', 'Online'], ['idle', 'Idle'], ['dnd', 'Do not disturb'], ['invisible', 'Invisible']].map(([v, t]) => el('option', { value: v, textContent: t, selected: (user.presence ?? 'online') === v }))); return sl; })()),
        btn('Edit bio', async () => { closeDlg(); const v = await ask('About you', [{ name: 'bio', label: 'Short bio (blank to clear)', value: user.bio ?? '', max: 300, required: false }], { ok: 'Save' }); if (v) { try { await api('PUT', '/me/profile', { bio: v.bio || null }); S.me.bio = v.bio || null; toast('Bio saved'); } catch (x) { toast(x.message); } } }),
        S.cur && S.mode === 'community' ? btn('Nickname here', async () => { closeDlg(); const cur = roster.list.find((m) => m.id === S.me.id)?.nickname ?? ''; const v = await ask('Nickname in ' + S.cur.name, [{ name: 'nickname', label: 'Nickname (blank to clear)', value: cur, max: 32, required: false }], { ok: 'Save' }); if (v) { try { await api('PUT', `/communities/${S.cur.id}/nickname`, { nickname: v.nickname || null }); toast('Nickname saved'); } catch (x) { toast(x.message); } } }) : null),
      el('div', { className: 'row' }, btn('Upload avatar', () => pickImage('avatar')), btn('Upload banner', () => pickImage('banner')), btn('Remove images', async () => { try { await api('DELETE', '/me/image?kind=avatar'); await api('DELETE', '/me/image?kind=banner'); avatars.delete(S.me.username); drawMe(); toast('Images removed'); } catch (e) { toast(e.message); } })),
      el('div', { className: 'row' }, btn('Set status', async () => { closeDlg(); const v = await ask('Status', [{ name: 'status', label: 'What are you up to? (blank to clear)', value: user.status ?? '', max: 80, required: false }], { ok: 'Save' }); if (v) await api('PUT', '/me/status', v).catch((e) => toast(e.message)); }),
        btn('Change password', async () => { closeDlg(); const v = await ask('Change password', [{ name: 'password', label: 'Current password', type: 'password' }, { name: 'newPassword', label: 'New password (10+ characters)', type: 'password' }], { ok: 'Change' }); if (v) api('POST', '/me/password', v).then(() => toast('Password changed. Other devices were signed out.'), (e) => toast(e.message)); }),
        user.totpEnabled ? btn('Turn off 2FA', async () => { closeDlg(); const v = await ask('Turn off two-factor', [{ name: 'password', label: 'Password', type: 'password' }, { name: 'code', label: 'Current 6-digit code', max: 6 }], { ok: 'Turn off' }); if (v) api('POST', '/me/totp/disable', v).then(() => toast('2FA is off'), (e) => toast(e.message)); })
          : btn('Turn on 2FA', async () => { closeDlg(); try { const s = await api('POST', '/me/totp/setup'); const v = await ask('Turn on two-factor', [{ name: 'code', label: 'Enter the 6-digit code from your authenticator app', max: 6 }], { ok: 'Confirm', content: el('div', {}, el('p', { textContent: 'In an authenticator app, add a time-based account with this key:' }), el('code', { className: 'blk', textContent: s.secret }), el('p', { className: 'fine', textContent: 'Or paste this URI where your app accepts one: ' + s.uri })) }); if (v) api('POST', '/me/totp/enable', v).then(() => toast('2FA is on'), (e) => toast(e.message)); } catch (e) { toast(e.message); } })),
      el('div', { className: 'row' }, btn('Erase encrypted data on this device', async () => { closeDlg(); const v = await ask('Erase encrypted data', [], { ok: 'Erase', content: el('p', { textContent: 'This removes the keys and decrypted messages stored in this browser. You will not be able to read your existing direct messages on this device again.' }) }); if (v) { indexedDB.deleteDatabase('concord-e2ee-' + S.me.id); toast('Erased. Reloading…'); setTimeout(() => location.reload(), 800); } }, 'danger'), btn('Download my data', async () => { const r = await api('GET', '/me/export', undefined, true); if (r.ok) download('converune-export.json', await r.text()); else toast('Export failed'); }),
        btn('Delete account', async () => { closeDlg(); const fields = [{ name: 'password', label: 'Password', type: 'password' }]; if (user.totpEnabled) fields.push({ name: 'totp', label: '2FA code', max: 6 }); const v = await ask('Delete account permanently', fields, { ok: 'Delete my account', content: el('p', { textContent: 'This signs you out everywhere, wipes your messages and uploads, and cannot be undone.' }) }); if (v) api('DELETE', '/me', v).then(() => signedOut(), (e) => toast(e.message)); }, 'danger')),
      section('Signed-in devices'),
      ...sessions.map((s) => item(el('span', { textContent: `${s.current ? 'This device · ' : ''}${(s.user_agent ?? 'unknown').slice(0, 60)} · ${new Date(s.created_at).toLocaleDateString()}` }), s.current ? null : btn('Sign out', async () => { await api('DELETE', '/sessions/' + s.id); fill(); }))),
      section('Blocked users'),
      ...(blocks.length ? blocks.map((b) => item(el('span', { textContent: b.username }), btn('Unblock', async () => { await api('DELETE', '/blocks/' + b.id); fill(); }))) : [el('p', { className: 'fine', textContent: 'No one blocked.' })]),
      btn('Block a user…', async () => { closeDlg(); const v = await ask('Block a user', [{ name: 'u', label: 'Username', max: 32 }], { ok: 'Block' }); if (v) { try { const u = await api('GET', '/users/' + encodeURIComponent(v.u)); await api('POST', '/blocks/' + u.id); toast('Blocked ' + u.username); } catch (er) { toast(er.message); } } }),
      section('Developers'),
      el('p', { className: 'fine', textContent: 'Bot accounts use the same REST API and WebSocket as people. See docs/API.md in the repository.' }),
      ...bots.map((b) => item(el('span', { textContent: b.username }), btn('New token', async () => { const t = await api('POST', `/bots/${b.id}/token`); closeDlg(); await ask('Bot token', [], { content: el('div', {}, el('p', { textContent: 'Shown once. The old token stopped working.' }), el('code', { className: 'blk', textContent: t.token })) }); }), btn('Delete', async () => { await api('DELETE', '/bots/' + b.id); fill(); }, 'danger'))),
      btn('Create bot account', async () => { closeDlg(); const v = await ask('New bot', [{ name: 'name', label: 'Bot username', max: 32 }], { ok: 'Create' }); if (!v) return; try { const b = await api('POST', '/bots', v); await ask('Bot token', [], { content: el('div', {}, el('p', { textContent: `Token for ${b.username}. Shown once. Keep it secret.` }), el('code', { className: 'blk', textContent: b.token })) }); } catch (e) { toast(e.message); } }),
      ...(user.isAdmin ? [section('Platform admin'), el('div', { className: 'row' },
        btn('Instance stats', async () => { closeDlg(); try { const t = await api('GET', '/admin/stats'); await ask('Instance stats', [], { content: el('div', {}, ...Object.entries(t).map(([k, v]) => el('p', { textContent: `${k}: ${v}` }))) }); } catch (e) { toast(e.message); } }),
        btn('Platform reports', async () => {
          closeDlg(); const box = el('div');
          const fillR = async () => { const { reports } = await api('GET', '/admin/reports'); box.replaceChildren(...(reports.length ? reports.map((r) => item(el('span', {}, el('b', { textContent: 'Reason: ' }), r.reason, el('div', { className: 'fine', textContent: 'Message: ' + r.snapshot.slice(0, 200) })), btn('Delete message', async () => { await api('POST', `/reports/${r.id}/resolve`, { action: 'delete' }).catch((e) => toast(e.message)); fillR(); }, 'danger'), btn('Dismiss', async () => { await api('POST', `/reports/${r.id}/resolve`, { action: 'dismiss' }).catch((e) => toast(e.message)); fillR(); }))) : [el('p', { textContent: 'No open reports.' })])); };
          await ask('Platform reports', [], { content: box, onOpen: () => fillR().catch((e) => toast(e.message)) });
        }),
        btn('Suspend / unsuspend user', async () => { closeDlg(); const v = await ask('Suspend or unsuspend', [{ name: 'u', label: 'Username', max: 32 }, { name: 'act', label: 'Action', type: 'select', options: [['suspend', 'Suspend (signs them out everywhere)'], ['unsuspend', 'Unsuspend']] }], { ok: 'Apply' }); if (v) api('POST', `/admin/users/${encodeURIComponent(v.u)}/suspend`, { suspended: v.act === 'suspend' }).then(() => toast('Done'), (e) => toast(e.message)); }))] : []),
      section('About'),
      el('p', { className: 'fine' }, el('a', { href: BASE + '/legal/terms', textContent: 'Terms', target: '_blank' }), ' · ', el('a', { href: BASE + '/legal/privacy', textContent: 'Privacy', target: '_blank' }), ' · ', el('a', { href: BASE + '/legal/guidelines', textContent: 'Guidelines', target: '_blank' }), ' · Public alpha. Direct messages are end-to-end encrypted (unaudited library); channel messages are not.'),
      el('div', { className: 'row' }, btn('Sign out', () => { api('POST', '/logout').finally(signedOut); }, '')));
  }
  await ask('Settings', [], { content: box, onOpen: () => fill().catch((e) => toast(e.message)) });
};

// ---------- notifications ----------
const isMuted = (chId) => prefs.muted.includes(chId);
function inQuietHours() {
  if (!prefs.quietFrom || !prefs.quietTo) return false;
  const d = new Date(), cur = d.getHours() * 60 + d.getMinutes(), p = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; }, a = p(prefs.quietFrom), b = p(prefs.quietTo);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}
function onIncoming(m) {
  if (m.authorId === S.me.id) return;
  const here = S.chan?.id === m.channelId && !document.hidden;
  if (here) { markRead(); return; }
  let list = S.dms.find((d) => d.channelId === m.channelId), isDm = !!list, ch = null;
  if (!list) for (const c of S.communities) { ch = c.channels.find((x) => x.id === m.channelId); if (ch) { list = ch; break; } }
  if (!list) return;
  const mention = new RegExp(`@(${S.me.username}|everyone)\\b`, 'i').test(m.content);
  list.unread += 1; if (mention) list.mentions += 1;
  drawNav(); drawSidebar(); updateTitle();
  if (isMuted(m.channelId) || prefs.notify === 'none' || inQuietHours() || (prefs.notify === 'mentions' && !mention && !isDm)) return;
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification(isDm ? m.author : `${m.author} in #${ch?.name ?? ''}`, { body: m.ciphertext ? 'New encrypted message' : m.content.slice(0, 140), tag: m.channelId, silent: true });
}

// ---------- realtime ----------
function connect() {
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  const ws = new WebSocket(proto + location.host + BASE + '/ws'); S.ws = ws;
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: S.token }));
  ws.onmessage = async (ev) => {
    const e = JSON.parse(ev.data);
    switch (e.type) {
      case 'ready':
        S.retry = 0; $('#conn').textContent = 'live'; $('#conn').className = 'on';
        if (S.chan) { const r = await api('GET', `/channels/${S.chan.id}/messages?since=${S.maxRev}`).catch(() => null); r?.messages.forEach(ingest); render(); }
        await refresh().catch(() => {});
        break;
      case 'message.create': case 'message.update': case 'message.delete':
        if (e.type === 'message.create') stopTyping(e.message.channelId, e.message.authorId);
        if (e.message.channelId === S.chan?.id) { ingest(e.message); render(); }
        if (e.type === 'message.create') onIncoming(e.message);
        break;
      case 'channel.update': {
        const c = S.communities.find((x) => x.id === e.communityId), ch = c?.channels.find((x) => x.id === e.channel.id);
        if (ch) { Object.assign(ch, e.channel); if (S.chan?.id === ch.id) { Object.assign(S.chan, e.channel); $('#chtitle').textContent = '# ' + ch.name; $('#chtopic').textContent = ch.topic ?? ''; } drawSidebar(); }
        break;
      }
      case 'avatar': refreshMembersSoon(true); break;
      case 'friends': if ($('#dlg').open && $('#friendsbox')) openFriends(); else toast('Your friends list changed'); break;
      case 'member.update': { const m = roster.list.find((x) => x.id === e.userId); if (m) { m.nickname = e.nickname; drawMembers(); } break; }
      case 'layout': refreshMembersSoon(true); // fall through to refresh the channel list too
      case 'channel.create': case 'channel.delete': case 'dm.create': case 'mls.pending': case 'mls.welcome': await refresh(); break;
      case 'community.removed': S.e2ee?.gone.add(e.communityId); if (S.cur?.id === e.communityId) { S.cur = null; S.chan = null; } if (S.voice && !S.communities.some((c) => c.channels.some((x) => x.id === S.voice.ch))) leaveVoice(); await refresh(); break;
      case 'typing': onTyping(e); break;
      case 'emoji': if (S.cur?.id === e.communityId) loadEmoji(); break;
      case 'presence': S.presence.set(e.userId, { online: e.online, status: e.status, mode: e.mode }); drawMembers(); break;
      case 'member.join': case 'member.leave': refreshMembersSoon(true); break;
      case 'stage.state': if (S.voice?.ch === e.channelId) { S.voice.speakers = new Set(e.speakers); S.voice.hands = new Set(e.hands); S.voice.hand = S.voice.hands.has(S.me.id); applyMic(); drawStageBar(); } break;
      case 'voice.sound': if (S.voice?.ch === e.channelId) playSound(e.soundId); break;
      case 'call.ring': if (!$('#dlg').open && !S.voice) { const d = S.dms.find((x) => x.id === e.dmId); const v = await ask('Incoming call', [], { ok: 'Join call', needsOk: true, cancel: 'Not now', content: el('p', { textContent: `${e.from.username} is calling you.` }) }); if (v && d) { S.mode = 'dm'; S.cur = null; openDm(d); joinVoice({ id: e.channelId, name: 'Call · ' + e.from.username }); } } else toast(`${e.from.username} is calling you`); break;
      case 'events': if ($('#dlg').open && $('#dlgTitle').textContent === 'Events') eventsDialog(); break;
      case 'voice.state': {
        for (const c of S.communities) for (const ch of c.channels) if (ch.id === e.channelId) { ch.voiceUsers = e.users; ch.voiceMedia = e.media ?? {}; }
        if (S.voice?.ch === e.channelId) for (const id of [...S.voice.peers.keys()]) if (!e.users.includes(id)) dropPeer(id);
        drawSidebar(); drawPeople(); break;
      }
      case 'voice.peers': if (S.voice?.ch === e.channelId) for (const id of e.peers) makePeer(id); break;
      case 'voice.signal': handleSignal(e.from, e.data); break;
      case 'error': toast(e.error); if (S.voice && !S.voice.joined) leaveVoice(true); break;
    }
  };
  ws.onclose = (ev) => {
    $('#conn').className = '';
    if (ev.code === 4401) { signedOut(); return; } // session revoked, expired or suspended
    $('#conn').textContent = 'reconnecting…'; setTimeout(connect, Math.min(15000, 500 * 2 ** S.retry++));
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
function setSink(a) { if (prefs.speakerId && a.setSinkId) a.setSinkId(prefs.speakerId).catch(() => {}); a.volume = Math.max(0, Math.min(1, prefs.volume / 100)); }
async function joinVoice(ch) {
  if (S.voice?.ch === ch.id) return;
  await leaveVoice();
  let stream;
  try { stream = await getMic(); } catch (e) { return toast('Microphone unavailable: ' + (e.message || e.name)); }
  S.voice = { stage: ch.kind === 'stage', speakers: new Set(), hands: new Set(), hand: false, ch: ch.id, name: ch.name, stream, peers: new Map(), joined: false, local: {}, tiles: new Map(), meters: new Map(), speaking: new Set(), pttDown: false, pttTimer: 0, ac: null, meterTimer: setInterval(tickMeters, 90) };
  $('#voicebar').hidden = false; $('#voicelabel').textContent = ch.name;
  $('#vscreen').hidden = !navigator.mediaDevices.getDisplayMedia; syncMediaButtons();
  watch(S.me.id, stream); applyMic();
  wsSend({ type: 'voice.join', channelId: ch.id }); announceMedia();
  S.voice.joined = true; drawSidebar(); drawStage(); drawPeople(); drawStageBar();
}
async function leaveVoice(silent) {
  const v = S.voice; if (!v) return;
  S.voice = null; clearInterval(v.meterTimer); clearTimeout(v.pttTimer);
  if (!silent) wsSend({ type: 'voice.leave' });
  for (const p of v.peers.values()) { p.pc.close(); p.audio.remove(); }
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
  const v = S.voice;
  if (v) {
    const open = !S.mic.muted && !S.mic.deaf && (!prefs.ptt || v.pttDown) && (!v.stage || v.speakers.has(S.me.id));
    v.stream.getAudioTracks().forEach((t) => { t.enabled = open; });
    for (const p of v.peers.values()) p.audio.muted = S.mic.deaf;
    for (const t of v.tiles.values()) if (!t.local) { const vid = t.el.querySelector('video'); if (vid) vid.muted = S.mic.deaf; }
  }
  updateMicUI();
}
function updateMicUI() {
  const v = S.voice, off = S.mic.muted || S.mic.deaf;
  const um = $('#umute'), ud = $('#udeaf');
  setIcon(um, off ? 'micoff' : 'mic', off ? 'Unmute microphone' : 'Mute microphone'); um.setAttribute('aria-pressed', String(off)); um.classList.toggle('on', off);
  setIcon(ud, S.mic.deaf ? 'headphonesoff' : 'headphones', S.mic.deaf ? 'Undeafen' : 'Deafen'); ud.setAttribute('aria-pressed', String(S.mic.deaf)); ud.classList.toggle('on', S.mic.deaf);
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
$('#umute').onclick = () => { S.mic.muted = !(S.mic.muted || S.mic.deaf); if (!S.mic.muted) S.mic.deaf = false; applyMic(); announceMedia(); };
$('#udeaf').onclick = () => { S.mic.deaf = !S.mic.deaf; applyMic(); announceMedia(); };
async function switchMic() {
  const v = S.voice; if (!v) return;
  let st; try { st = await getMic(); } catch (e) { return toast('Microphone unavailable: ' + (e.message || e.name)); }
  const t = st.getAudioTracks()[0];
  for (const p of v.peers.values()) for (const snd of p.micSenders) snd.replaceTrack(t).catch(() => {});
  v.stream.getTracks().forEach((x) => x.stop()); v.stream = st; unwatch(S.me.id); watch(S.me.id, st); applyMic();
}
function applySpeaker() { for (const p of S.voice?.peers.values() ?? []) setSink(p.audio); for (const t of S.voice?.tiles.values() ?? []) { const vid = t.el.querySelector('video'); if (vid && !t.local) setSink(vid); } }
// --- peer connections ---
const userVol = (id) => { const v = prefs.vol?.[id]; return typeof v === 'number' && v >= 0 && v <= 1 ? v : 1; };
async function volumeDialog(id) {
  const name = S.names.get(id) ?? 'someone';
  const slider = el('input', { type: 'range', min: '0', max: '100', value: String(Math.round(userVol(id) * 100)), 'aria-label': 'Volume for ' + name });
  const out = el('output', { textContent: slider.value + '%' });
  slider.oninput = () => { const v = Number(slider.value) / 100; prefs.vol = { ...prefs.vol, [id]: v }; savePrefs(); const p = S.voice?.peers.get(id); if (p) p.audio.volume = v; out.textContent = slider.value + '%'; };
  await ask('Volume: ' + name, [], { content: el('div', { className: 'vol' }, slider, out, el('p', { className: 'hint', textContent: 'Only changes what you hear, on this device. Maximum is 100%.' })) });
}
function makePeer(id) {
  const v = S.voice; if (!v) return null;
  if (v.peers.has(id)) return v.peers.get(id);
  const pc = new RTCPeerConnection({ iceServers: S.config.iceServers });
  const audio = el('audio', { autoplay: true }); audio.muted = S.mic.deaf; audio.volume = userVol(id); setSink(audio); $('#audio').append(audio);
  const peer = { pc, audio, queue: [], meta: new Map(), senders: new Map(), micSenders: [], making: false, ignore: false, polite: S.me.id < id };
  v.peers.set(id, peer);
  peer.micSenders = v.stream.getTracks().map((t) => pc.addTrack(t, v.stream));
  for (const [kind, st] of Object.entries(v.local)) sendStream(id, peer, kind, st);
  pc.onicecandidate = (e) => e.candidate && wsSend({ type: 'voice.signal', to: id, data: { candidate: e.candidate } });
  pc.onnegotiationneeded = async () => {
    try { peer.making = true; await pc.setLocalDescription(); wsSend({ type: 'voice.signal', to: id, data: { sdp: pc.localDescription } }); }
    catch (err) { console.warn('voice negotiation error', err?.name); } finally { peer.making = false; }
  };
  pc.ontrack = (e) => {
    const stream = e.streams[0]; if (!stream) return;
    const kind = peer.meta.get(stream.id);
    if (!kind) { audio.srcObject = stream; audio.play().catch(() => {}); watch(id, stream); return; } // the microphone
    addTile(id, S.names.get(id) ?? 'someone', kind, stream, false);
    stream.onremovetrack = () => { if (!stream.getTracks().length) removeTile(stream.id); };
  };
  return peer;
}
function dropPeer(id) { const v = S.voice, p = v?.peers.get(id); if (!p) return; p.pc.close(); p.audio.remove(); v.peers.delete(id); unwatch(id); for (const [sid, t] of [...v.tiles]) if (t.userId === id) removeTile(sid); }
async function handleSignal(from, data) {
  if (!S.voice) return;
  const peer = makePeer(from); if (!peer) return;
  const pc = peer.pc;
  try {
    if (data.meta) { if (typeof data.meta.id === 'string' && ['camera', 'screen'].includes(data.meta.kind)) peer.meta.set(data.meta.id, data.meta.kind); return; }
    if (data.gone) { peer.meta.delete(data.gone); removeTile(data.gone); return; }
    if (data.sdp) {
      const collision = data.sdp.type === 'offer' && (peer.making || pc.signalingState !== 'stable');
      peer.ignore = !peer.polite && collision; if (peer.ignore) return;
      await pc.setRemoteDescription(data.sdp);
      for (const c of peer.queue.splice(0)) await pc.addIceCandidate(c);
      if (data.sdp.type === 'offer') { await pc.setLocalDescription(); wsSend({ type: 'voice.signal', to: from, data: { sdp: pc.localDescription } }); }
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
      try { const p = sender.getParameters(); if (!p.encodings?.length) p.encodings = [{}]; p.encodings[0].maxBitrate = kind === 'screen' ? 2_500_000 : 1_000_000; p.degradationPreference = kind === 'screen' ? 'maintain-resolution' : 'balanced'; sender.setParameters(p).catch(() => {}); } catch { /* not supported */ }
    }
    return sender;
  }));
}
function startLocal(kind, stream) {
  const v = S.voice; if (!v) { stream.getTracks().forEach((t) => t.stop()); return; }
  v.local[kind] = stream;
  stream.getVideoTracks()[0]?.addEventListener('ended', () => stopLocal(kind, stream)); // the browser's own "Stop sharing" button
  addTile(S.me.id, S.me.username, kind, stream, true);
  for (const [id, peer] of v.peers) sendStream(id, peer, kind, stream);
  announceMedia();
}
function stopLocal(kind, only) {
  const v = S.voice; const stream = v?.local[kind]; if (!stream || (only && only !== stream)) return;
  delete v.local[kind];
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
  for (const [id, kind, on, off, ic] of [['#vcam', 'camera', 'Stop camera', 'Turn on camera', 'video'], ['#vscreen', 'screen', 'Stop sharing', 'Share your screen', 'screen']]) { const b = $(id), live = !!v?.local[kind]; setIcon(b, ic, live ? on : off); b.setAttribute('aria-pressed', String(live)); b.classList.toggle('on', live); }
}
async function toggleCamera() {
  const v = S.voice; if (!v) return;
  if (v.local.camera) return stopLocal('camera');
  const base = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }; let stream;
  try {
    if (prefs.camId) try { stream = await navigator.mediaDevices.getUserMedia({ video: { ...base, deviceId: { exact: prefs.camId } } }); } catch { /* that camera is gone */ }
    stream ??= await navigator.mediaDevices.getUserMedia({ video: base });
  } catch (e) { return toast(e.name === 'NotAllowedError' ? 'Camera blocked. Allow camera access for this site and try again.' : 'Camera unavailable: ' + (e.message || e.name)); }
  startLocal('camera', stream);
}
async function toggleScreen() {
  const v = S.voice; if (!v) return;
  if (v.local.screen) return stopLocal('screen');
  let stream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: true }); }
  catch (e) { if (e.name === 'NotAllowedError' || e.name === 'AbortError') return; return toast('Screen sharing unavailable: ' + (e.message || e.name)); }
  if (stream.getVideoTracks()[0]) stream.getVideoTracks()[0].contentHint = 'detail';
  startLocal('screen', stream);
}
// --- stage: who is in the call, and a tile per camera or screen. Click a tile to enlarge it. ---
function drawPeople() {
  const box = $('#voicepeople'), v = S.voice;
  if (!v) return box.replaceChildren();
  const ch = voiceChan(), ids = ch?.voiceUsers?.length ? ch.voiceUsers : [S.me.id];
  box.replaceChildren(...ids.map((id) => el('span', { className: 'chip' + (v.speaking.has(id) ? ' speaking' : ''), 'data-uid': id, ...(id !== S.me.id ? { tabIndex: 0, role: 'button', title: 'Adjust volume', onclick: () => volumeDialog(id), onkeydown: (e) => { if (e.key === 'Enter') volumeDialog(id); } } : {}) }, avatar(S.names.get(id) ?? S.me.username), el('span', { textContent: id === S.me.id ? 'You' : (S.names.get(id) ?? 'someone') }), ...mediaBadges(ch?.voiceMedia?.[id]))));
}
function addTile(userId, name, kind, stream, local) {
  const v = S.voice; if (!v || v.tiles.has(stream.id)) return;
  const video = el('video', { autoplay: true, playsInline: true, muted: local || S.mic.deaf }); video.srcObject = stream; video.play().catch(() => {}); if (!local) setSink(video);
  const label = (local ? 'You' : name) + (kind === 'screen' ? ' · screen' : '');
  const full = el('button', { className: 'ghost tfull', type: 'button', textContent: 'Full screen', 'aria-label': 'Full screen: ' + label, onclick: (ev) => { ev.stopPropagation(); fig.requestFullscreen?.().catch(() => {}); } });
  const fig = el('figure', { className: 'tile ' + kind + (v.speaking.has(userId) ? ' speaking' : ''), 'data-uid': userId, tabIndex: 0, 'aria-label': label + '. Press Enter to enlarge.' }, video, el('figcaption', { textContent: label }), full);
  const focus = () => { const on = !fig.classList.contains('focus'); for (const t of v.tiles.values()) t.el.classList.remove('focus'); fig.classList.toggle('focus', on); $('#stage .grid').classList.toggle('has-focus', on); };
  fig.onclick = focus; fig.onkeydown = (ev) => { if (ev.key === 'Enter' && ev.target === fig) focus(); };
  v.tiles.set(stream.id, { el: fig, userId, local });
  $('#stage .grid').append(fig); drawStage();
}
function removeTile(streamId) { const t = S.voice?.tiles.get(streamId); if (!t) return; t.el.remove(); S.voice.tiles.delete(streamId); $('#stage .grid').classList.toggle('has-focus', !!$('#stage .tile.focus')); drawStage(); }
function drawStage() { $('#stage').hidden = !S.voice; $('#stage .grid').hidden = !S.voice || S.voice.tiles.size === 0; }
$('#vcam').onclick = toggleCamera; $('#vscreen').onclick = toggleScreen;
$('#vleave').onclick = () => leaveVoice();
// Diagnostic hook used by the automated end-to-end test to prove real audio and video flow between browsers.
window.__converune = { async voiceStats() { const out = []; for (const [id, p] of S.voice?.peers ?? []) { let bytes = 0, videoBytes = 0, frames = 0; for (const r of (await p.pc.getStats()).values()) if (r.type === 'inbound-rtp') { if (r.kind === 'audio') bytes += r.bytesReceived; else if (r.kind === 'video') { videoBytes += r.bytesReceived; frames += r.framesDecoded ?? 0; } } out.push({ id, state: p.pc.connectionState, signaling: p.pc.signalingState, ice: p.pc.iceConnectionState, gathering: p.pc.iceGatheringState, remote: !!p.pc.remoteDescription, bytes, videoBytes, frames }); } return out; }, tiles() { return [...(S.voice?.tiles.values() ?? [])].map((t) => ({ kind: [...t.el.classList].find((c) => c === 'camera' || c === 'screen'), user: t.userId })); }, speaking() { return [...(S.voice?.speaking ?? [])]; }, micEnabled() { return S.voice?.stream.getAudioTracks()[0]?.enabled; } };

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); quickSwitch(); }
  else if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); showShortcuts(); }
  else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#search').focus(); }
  else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const list = S.mode === 'dm' ? S.dms.map((d) => () => openDm(d)) : (S.cur?.channels ?? []).filter((c) => c.kind === 'text').map((c) => () => open(c));
    const ids = S.mode === 'dm' ? S.dms.map((d) => d.channelId) : (S.cur?.channels ?? []).filter((c) => c.kind === 'text').map((c) => c.id);
    const i = ids.indexOf(S.chan?.id), n = i + (e.key === 'ArrowDown' ? 1 : -1);
    if (n >= 0 && n < list.length) { e.preventDefault(); list[n](); }
  } else if (e.key === '/' && !typing && !$('#dlg').open) { e.preventDefault(); $('#text').focus(); }
  else if (e.key === 'Escape') { $('#channels').classList.remove('open'); clearReply(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.chan) markRead(); });

// ---------- chrome set-up ----------
for (const [id, name, label] of [['#eventsbtn', 'cal', 'Events'], ['#callbtn', 'phone', 'Start a call'], ['#chanset', 'gear', 'Channel settings'], ['#pinsbtn', 'pin', 'Pinned messages'], ['#people', 'users', 'People and encryption codes'], ['#manage', 'sliders', 'Manage community'], ['#settings', 'gear', 'Settings'], ['#vleave', 'leave', 'Leave voice'], ['#togglemembers', 'users', 'Show or hide member list']]) setIcon($(id), name, label);
setIcon($('#newChannel'), 'plus', 'New channel'); updateMicUI(); syncMediaButtons();
const syncMembersToggle = () => { $('#app').classList.toggle('withmembers', prefs.members); $('#togglemembers').setAttribute('aria-pressed', String(prefs.members)); };
$('#togglemembers').onclick = () => { prefs.members = !prefs.members; savePrefs(); syncMembersToggle(); };
syncMembersToggle();
boot();
