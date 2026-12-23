// Consent screen for app logins. All text from the server is inserted with textContent.
const BASE = document.querySelector('meta[name=base]').content, $ = (s) => document.querySelector(s);
import { carry } from './carry.js';
await carry();
const token = localStorage.getItem('cc_token'), params = Object.fromEntries(new URLSearchParams(location.search));
async function api(method, path, body) {
  const r = await fetch(BASE + '/api' + path, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || r.statusText), { status: r.status }); return d;
}
async function answer(allow) {
  $('#allow').disabled = $('#deny').disabled = true;
  try { location.assign((await api('POST', '/oauth/authorize', { ...params, allow })).redirect); }
  catch (e) { $('#msg').textContent = e.message; $('#allow').disabled = $('#deny').disabled = false; }
}
(async () => {
  if (!token) { $('#signin').hidden = false; return; }
  try {
    const q = await api('GET', '/oauth/authorize?' + new URLSearchParams(params));
    $('#ask').textContent = `Let “${q.app}” know who you are?`; $('#owner').textContent = q.owner; $('#who').textContent = q.username; $('#host').textContent = q.host;
    $('#scopes').append(...q.scopes.map((s) => Object.assign(document.createElement('li'), { textContent: '• ' + s.text })));
    $('#allow').onclick = () => answer(true); $('#deny').onclick = () => answer(false); $('#consent').hidden = false;
  } catch (e) { if (e.status === 401) $('#signin').hidden = false; else { $('#why').textContent = e.message; $('#bad').hidden = false; } }
})();
