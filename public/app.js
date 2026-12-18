const $ = (s) => document.querySelector(s);
let token = localStorage.getItem('hl_token'), me = null, communities = [], cur = null, chan = null, ws = null, retry = 0;
const msgs = new Map(); // id -> message (dedupe by id; survives reconnect resync)
let maxRev = 0;

async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || r.statusText), { status: r.status });
  return d;
}
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

$('#authForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target), mode = ev.submitter.value;
  try {
    const d = await api('POST', '/api/' + mode, { username: f.get('username'), password: f.get('password') });
    token = d.token; localStorage.setItem('hl_token', token); boot();
  } catch (e) { $('#authErr').textContent = e.message; }
});
$('#logout').onclick = async () => { await api('POST', '/api/logout').catch(() => {}); localStorage.removeItem('hl_token'); location.reload(); };

async function boot() {
  if (!token) { $("#auth").hidden = false; return; }
  try { me = (await api('GET', '/api/me')).user; } catch { token = null; $('#auth').hidden = false; $('#app').hidden = true; return; }
  $('#auth').hidden = true; $('#app').hidden = false;
  await loadCommunities(); connect();
}
async function loadCommunities() {
  communities = (await api('GET', '/api/communities')).communities;
  const nav = $('#communities'); nav.replaceChildren();
  for (const c of communities) nav.append(el('button', { title: c.name, textContent: c.name.slice(0, 2).toUpperCase(), onclick: () => pick(c.id) }));
  nav.append(el('button', { title: 'Create community', textContent: '+', onclick: async () => { const n = prompt('Community name'); if (n) { const c = await api('POST', '/api/communities', { name: n }); await loadCommunities(); pick(c.id); } } }));
  nav.append(el('button', { title: 'Join with invite code', textContent: '→', onclick: async () => { const n = prompt('Invite code'); if (n) { try { const c = await api('POST', `/api/invites/${encodeURIComponent(n.trim())}/join`); await loadCommunities(); pick(c.id); } catch (e) { alert(e.message); } } } }));
  if (communities.length) pick(cur && communities.find((c) => c.id === cur.id) ? cur.id : communities[0].id);
}
function pick(id) {
  cur = communities.find((c) => c.id === id); if (!cur) return;
  document.querySelectorAll('#communities button').forEach((b) => b.setAttribute('aria-current', b.title === cur.name));
  $('#cname').textContent = cur.name;
  const ul = $('#clist'); ul.replaceChildren();
  for (const ch of cur.channels) ul.append(el('li', {}, el('button', { textContent: '# ' + ch.name, 'aria-current': chan?.id === ch.id, onclick: () => open(ch) })));
  if (!chan || !cur.channels.find((c) => c.id === chan.id)) open(cur.channels[0]);
}
async function open(ch) {
  chan = ch; msgs.clear(); maxRev = 0; $('#chtitle').textContent = '# ' + ch.name;
  document.querySelectorAll('#clist button').forEach((b) => b.setAttribute('aria-current', b.textContent === '# ' + ch.name));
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
$('#composer').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const t = $('#text').value.trim(); if (!t || !chan) return;
  $('#text').value = '';
  const nonce = crypto.randomUUID();
  for (let i = 0; i < 4; i++) { // retry is safe: server dedupes by nonce
    try { const m = await api('POST', `/api/channels/${chan.id}/messages`, { content: t, nonce }); ingest(m); render(); return; }
    catch (e) { if (e.status && e.status < 500 && e.status !== 429) { alert(e.message); return; } await new Promise((r) => setTimeout(r, 500 * 2 ** i)); }
  }
  alert('Could not send. Check your connection.');
});
$('#newChannel').onclick = async () => { const n = prompt('Channel name'); if (n) { try { await api('POST', `/api/communities/${cur.id}/channels`, { name: n }); } catch (e) { alert(e.message); } } };
$('#invite').onclick = async () => { try { const { code } = await api('POST', `/api/communities/${cur.id}/invites`, {}); prompt('Share this invite code (shown once):', code); } catch (e) { alert(e.message); } };

function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
  ws.onmessage = async (ev) => {
    const e = JSON.parse(ev.data);
    if (e.type === 'ready') { retry = 0; $('#conn').textContent = 'live'; $('#conn').className = 'on'; if (chan) { const r = await api('GET', `/api/channels/${chan.id}/messages?since=${maxRev}`); r.messages.forEach(ingest); render(); } }
    else if (e.type.startsWith('message.')) { ingest(e.message); render(); }
    else if (e.type === 'channel.create' || e.type === 'community.removed') { if (e.type === 'community.removed') cur = null; await loadCommunities(); }
  };
  ws.onclose = () => { $('#conn').textContent = 'reconnecting…'; $('#conn').className = ''; setTimeout(connect, Math.min(15000, 500 * 2 ** retry++)); };
}
boot();
