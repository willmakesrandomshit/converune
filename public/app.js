const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let token = localStorage.getItem('cc_token'), me = null, communities = [], dms = [], cur = null, mode = 'community', chan = null, ws = null, retry = 0;
const msgs = new Map(); // id -> message; keyed by id so reconnect resync can never duplicate
let maxRev = 0;

async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || r.statusText), { status: r.status });
  return d;
}
let toastTimer;
function toast(t) { const n = $('#toast'); n.textContent = t; n.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => n.classList.remove('show'), 3500); }

// Accessible modal dialog (native <dialog>: focus trap, Esc to close). Resolves to {name: value} or null.
function ask(title, fields = [], { ok = 'OK', content, onOpen } = {}) {
  return new Promise((resolve) => {
    const d = $('#dlg'), body = $('#dlgBody');
    $('#dlgTitle').textContent = title; $('#dlgOk').textContent = ok; $('#dlgOk').hidden = !fields.length;
    body.replaceChildren(...fields.map((f) => el('label', {}, f.label, el('input', { name: f.name, required: true, maxlength: f.max ?? 100, placeholder: f.placeholder ?? '', autocomplete: 'off' }))));
    if (content) body.append(content);
    const done = () => { d.removeEventListener('close', done); const v = d.returnValue === 'ok' ? Object.fromEntries(new FormData($('#dlgForm'))) : null; resolve(v); };
    d.addEventListener('close', done); d.returnValue = '';
    d.showModal(); onOpen?.(); (body.querySelector('input') ?? $('#dlgForm button.ghost')).focus();
  });
}

$('#authForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target), m = ev.submitter.value;
  try {
    const d = await api('POST', '/api/' + m, { username: f.get('username'), password: f.get('password') });
    token = d.token; localStorage.setItem('cc_token', token); boot();
  } catch (e) { $('#authErr').textContent = e.message; }
});
async function signOut() { await api('POST', '/api/logout').catch(() => {}); localStorage.removeItem('cc_token'); location.reload(); }

async function boot() {
  if (!token) { $('#auth').hidden = false; return; }
  try { me = (await api('GET', '/api/me')).user; } catch { token = null; localStorage.removeItem('cc_token'); $('#auth').hidden = false; $('#app').hidden = true; return; }
  $('#auth').hidden = true; $('#app').hidden = false;
  await refresh(); connect();
}
async function refresh() {
  [communities, dms] = await Promise.all([api('GET', '/api/communities').then((r) => r.communities), api('GET', '/api/dms').then((r) => r.dms)]);
  drawNav(); drawSidebar();
  if (!chan) { if (mode === 'community' && communities[0]) pick(communities[0].id); else if (mode === 'dm' && dms[0]) openDm(dms[0]); }
}
function drawNav() {
  const nav = $('#communities'); nav.replaceChildren();
  nav.append(el('button', { title: 'Direct messages', textContent: '✉', 'aria-current': mode === 'dm', onclick: () => { mode = 'dm'; chan = null; drawNav(); drawSidebar(); if (dms[0]) openDm(dms[0]); else clearChat('No conversations yet'); } }), el('div', { className: 'sep' }));
  for (const c of communities) nav.append(el('button', { title: c.name, textContent: c.name.slice(0, 2).toUpperCase(), 'aria-current': mode === 'community' && cur?.id === c.id, onclick: () => { mode = 'community'; pick(c.id); } }));
  nav.append(el('button', { title: 'Create community', textContent: '+', onclick: createCommunity }), el('button', { title: 'Join with invite code', textContent: '→', onclick: joinCommunity }));
}
function dmName(d) { const o = d.members.filter((m) => m.id !== me.id).map((m) => m.username); return o.length ? o.join(', ') : 'just you'; }
function drawSidebar() {
  const ul = $('#clist'); ul.replaceChildren();
  $('#newChannel').textContent = mode === 'dm' ? '+ message' : '+ channel'; $('#invite').hidden = mode === 'dm';
  if (mode === 'dm') {
    $('#cname').textContent = 'Direct messages';
    for (const d of dms) ul.append(el('li', {}, el('button', { textContent: (d.kind === 'group' ? '👥 ' : '@ ') + dmName(d), 'aria-current': chan?.id === d.channelId, onclick: () => openDm(d) })));
  } else if (cur) {
    $('#cname').textContent = cur.name;
    for (const ch of cur.channels) ul.append(el('li', {}, el('button', { textContent: '# ' + ch.name, 'aria-current': chan?.id === ch.id, onclick: () => open(ch) })));
  } else $('#cname').textContent = '';
}
function pick(id) { cur = communities.find((c) => c.id === id); if (!cur) return; drawNav(); chan = null; drawSidebar(); open(cur.channels[0]); }
function openDm(d) { open({ id: d.channelId, name: dmName(d) }, (d.kind === 'group' ? '👥 ' : '@ ') + dmName(d)); }
function clearChat(t) { $('#chtitle').textContent = t; msgs.clear(); render(); }
async function open(ch, title) {
  chan = ch; msgs.clear(); maxRev = 0; $('#chtitle').textContent = title ?? '# ' + ch.name; drawSidebar();
  const { messages } = await api('GET', `/api/channels/${ch.id}/messages`);
  messages.forEach(ingest); render();
}
function ingest(m) { if (m.channelId !== chan?.id) return; const old = msgs.get(m.id); if (!old || m.rev >= old.rev) msgs.set(m.id, m); maxRev = Math.max(maxRev, m.rev); }
function render() {
  const ol = $('#msgs'), stick = ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 40;
  ol.replaceChildren(...[...msgs.values()].sort((a, b) => a.seq - b.seq).map((m) =>
    el('li', {}, m.deleted ? el('span', { className: 'del', textContent: 'message deleted' }) : el('span', {}, el('span', { className: 'who', textContent: m.author }), el('span', { textContent: m.content }), el('time', { textContent: new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }), m.editedAt ? el('span', { className: 'ed', textContent: '(edited)' }) : ''))));
  if (stick) ol.scrollTop = ol.scrollHeight;
}

const side = $('#channels');
$('#menu').onclick = () => { const o = side.classList.toggle('open'); $('#menu').setAttribute('aria-expanded', o); };
side.addEventListener('click', (e) => { if (e.target.closest('#clist button, .tools button')) { side.classList.remove('open'); $('#menu').setAttribute('aria-expanded', false); } });
$('#composer').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const t = $('#text').value.trim(); if (!t || !chan) return;
  $('#text').value = '';
  const nonce = crypto.randomUUID();
  for (let i = 0; i < 4; i++) { // retry is safe: the server dedupes by nonce
    try { const m = await api('POST', `/api/channels/${chan.id}/messages`, { content: t, nonce }); ingest(m); render(); return; }
    catch (e) { if (e.status && e.status < 500 && e.status !== 429) { toast(e.message); return; } await new Promise((r) => setTimeout(r, 500 * 2 ** i)); }
  }
  toast('Could not send. Check your connection.');
});

async function createCommunity() { const v = await ask('Create a community', [{ name: 'name', label: 'Community name', max: 64 }], { ok: 'Create' }); if (!v) return; try { const c = await api('POST', '/api/communities', v); mode = 'community'; cur = null; await refresh(); pick(c.id); } catch (e) { toast(e.message); } }
async function joinCommunity() { const v = await ask('Join a community', [{ name: 'code', label: 'Invite code', max: 64 }], { ok: 'Join' }); if (!v) return; try { const c = await api('POST', `/api/invites/${encodeURIComponent(v.code.trim())}/join`); mode = 'community'; await refresh(); pick(c.id); } catch (e) { toast(e.message); } }
$('#newChannel').onclick = async () => {
  if (mode === 'dm') {
    const v = await ask('New message', [{ name: 'names', label: 'Username (separate several with commas for a group)', max: 300 }], { ok: 'Start' }); if (!v) return;
    try { const d = await api('POST', '/api/dms', { usernames: v.names.split(',').map((s) => s.trim()).filter(Boolean) }); await refresh(); openDm(dms.find((x) => x.id === d.id)); } catch (e) { toast(e.message); }
  } else {
    const v = await ask('New channel', [{ name: 'name', label: 'Channel name', max: 64 }], { ok: 'Create' }); if (!v) return;
    try { await api('POST', `/api/communities/${cur.id}/channels`, v); } catch (e) { toast(e.message); }
  }
};
$('#invite').onclick = async () => {
  try { const { code } = await api('POST', `/api/communities/${cur.id}/invites`, {}); await ask('Invite code', [], { content: el('div', {}, el('p', { textContent: 'Share this code. It is shown once and expires in 7 days.' }), el('code', { textContent: code })) }); }
  catch (e) { toast(e.message); }
};
$('#settings').onclick = async () => {
  const box = el('div');
  async function fill() {
    const [{ sessions }, { blocks }] = await Promise.all([api('GET', '/api/sessions'), api('GET', '/api/blocks')]);
    box.replaceChildren(el('h3', { textContent: 'Signed-in devices' }),
      ...sessions.map((s) => el('div', { className: 'item' }, el('span', { textContent: `${s.current ? 'This device · ' : ''}${(s.user_agent ?? 'unknown').slice(0, 60)} · ${new Date(s.created_at).toLocaleDateString()}` }),
        s.current ? '' : el('button', { className: 'ghost', textContent: 'Sign out', onclick: async (e) => { e.preventDefault(); await api('DELETE', '/api/sessions/' + s.id); fill(); } }))),
      el('h3', { textContent: 'Blocked users' }),
      ...(blocks.length ? blocks.map((b) => el('div', { className: 'item' }, el('span', { textContent: b.username }), el('button', { className: 'ghost', textContent: 'Unblock', onclick: async (e) => { e.preventDefault(); await api('DELETE', '/api/blocks/' + b.id); fill(); } }))) : [el('p', { textContent: 'No one blocked.' })]),
      el('div', { className: 'row' }, el('button', { className: 'ghost', textContent: 'Block a user…', onclick: async (e) => { e.preventDefault(); $('#dlg').close(); const v = await ask('Block a user', [{ name: 'u', label: 'Username', max: 32 }], { ok: 'Block' }); if (v) { try { const u = await api('GET', '/api/users/' + encodeURIComponent(v.u)); await api('POST', '/api/blocks/' + u.id); toast('Blocked ' + u.username); } catch (er) { toast(er.message); } } } }),
        el('button', { textContent: 'Sign out', onclick: (e) => { e.preventDefault(); signOut(); } })));
  }
  await ask('Settings · ' + me.username, [], { content: box, onOpen: fill });
};

function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
  ws.onmessage = async (ev) => {
    const e = JSON.parse(ev.data);
    if (e.type === 'ready') { retry = 0; $('#conn').textContent = 'live'; $('#conn').className = 'on'; if (chan) { const r = await api('GET', `/api/channels/${chan.id}/messages?since=${maxRev}`).catch(() => null); r?.messages.forEach(ingest); render(); } }
    else if (e.type.startsWith('message.')) { ingest(e.message); render(); }
    else if (['channel.create', 'dm.create', 'community.removed'].includes(e.type)) { if (e.type === 'community.removed' && cur?.id === e.communityId) { cur = null; chan = null; } await refresh(); }
  };
  ws.onclose = (ev) => {
    $('#conn').className = '';
    if (ev.code === 4401) { localStorage.removeItem('cc_token'); location.reload(); return; } // session revoked elsewhere
    $('#conn').textContent = 'reconnecting…'; setTimeout(connect, Math.min(15000, 500 * 2 ** retry++));
  };
}
boot();
