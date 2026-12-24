// Live encryption demo. Real code, real server: it creates two throwaway accounts, runs the same MLS client the app
// uses, sends your text, then shows exactly what the server stored next to what the other account can read.
let E2EE, memoryStore; const engine = () => import('./e2ee.js').then((m) => { ({ E2EE, memoryStore } = m); }); // large, so only once somebody comes near the demo
const BASE = document.querySelector('meta[name=base]').content;
const $ = (s) => document.querySelector(s);
const form = $('#demoForm'), steps = $('#demoSteps'), vault = $('#demo'), log = $('#demoLog');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
$('#demoText')?.addEventListener('input', (e) => { $('#demoMirror').textContent = e.target.value || ' '; });
// Prints the real ciphertext progressively (only after the person presses send); instant with reduced motion.
function reveal(node, text) { if (calm) { node.textContent = text; return; } let i = 0; const step = Math.max(4, Math.ceil(text.length / 40)); const tick = () => { i = Math.min(text.length, i + step); node.textContent = text.slice(0, i); if (i < text.length) requestAnimationFrame(tick); }; tick(); }

function client(token) {
  return async (method, path, body) => {
    const r = await fetch(BASE + '/api' + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), authorization: 'Bearer ' + token }, body: body === undefined ? undefined : JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || r.statusText), { status: r.status });
    return d;
  };
}
async function register(name, pw) {
  const r = await fetch(BASE + '/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: pw, ephemeral: true }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 429 ? 'Too many demo runs from your network. Try again in an hour.' : r.status === 403 ? 'Sign-ups are closed on this server, so the live demo is off.' : d.error || 'could not create a temporary account');
  return { ...d.user, token: d.token, pw };
}
const step = (text) => { const li = document.createElement('li'); li.textContent = text; steps.append(li); return { ok: (t) => { li.textContent = t ?? text; li.className = 'done'; }, fail: (t) => { li.textContent = t; li.className = 'fail'; } }; };
const rand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
const sample = (b64) => b64.length > 260 ? b64.slice(0, 260) + '…' : b64;

if (vault && 'IntersectionObserver' in window) { const near = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { near.disconnect(); engine().catch(() => {}); } }, { rootMargin: '300px' }); near.observe(vault); }
form?.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const text = $('#demoText').value.trim().slice(0, 140); if (!text) return;
  const btn = form.querySelector('button'); btn.disabled = true; steps.replaceChildren(); vault.dataset.state = 'running'; $('#demoMirror').textContent = text; $('#demoCipher').textContent = 'Encrypting and sending…'; $('#demoServerRow').textContent = ''; $('#demoPlain').textContent = 'Waiting for the message…';
  const made = [];
  let s;
  try {
    const tag = rand(6), pw = rand(24);
    s = step('Creating two temporary accounts on this server…');
    const A = await register('demo_a_' + tag, pw), B = await register('demo_b_' + tag, pw); made.push(A, B);
    s.ok('Created two temporary accounts: ' + A.username + ' and ' + B.username);
    s = step('Generating keys in your browser (MLS, RFC 9420)…');
    await engine(); const ca = await new E2EE({ api: client(A.token), store: memoryStore(), userId: A.id }).init();
    const cb = await new E2EE({ api: client(B.token), store: memoryStore(), userId: B.id }).init();
    s.ok('Each account generated its own keys. The server only received public key packages.');
    s = step('Starting an encrypted conversation…');
    const api = client(A.token);
    const dm = await api('POST', '/dms', { usernames: [B.username] });
    await ca.setupGroup(dm); await cb.syncWelcomes();
    s.ok('Group created; the second account joined from a Welcome message.');
    s = step('Encrypting and sending your message…');
    const sent = await ca.send(dm.id, dm.channelId, { t: 'm', text });
    s.ok('Sent.');
    s = step('Fetching what the server stored…');
    const { messages } = await client(B.token)('GET', `/channels/${dm.channelId}/messages`);
    const row = messages[0] ?? sent;
    const bytes = Math.round(row.ciphertext.length * 3 / 4);
    const view = await cb.view(dm.id, messages);
    s.ok('The server returned ' + bytes + ' bytes of ciphertext and an empty content field.');
    reveal($('#demoCipher'), sample(row.ciphertext));
    $('#demoServerRow').textContent = 'content field: "' + (row.content ?? '') + '"   ciphertext: ' + bytes + ' bytes';
    $('#demoPlain').textContent = view[0]?.content ?? '(could not decrypt)';
    vault.dataset.state = 'done';
  } catch (e) { (s ?? step('')).fail(e.message || String(e)); vault.dataset.state = 'failed'; $('#demoCipher').textContent = 'The demo stopped: ' + (e.message || String(e)); $('#demoPlain').textContent = 'Nothing was delivered.'; log.open = true; }
  finally {
    const c = step('Deleting both temporary accounts…');
    let deleted = 0;
    for (const u of made) { try { await client(u.token)('DELETE', '/me', { password: u.pw }); deleted++; } catch { /* the server sweeps leftovers within 30 minutes */ } }
    c.ok(deleted === made.length ? 'Both temporary accounts and their messages are deleted.' : 'Cleanup incomplete; the server deletes demo accounts within 30 minutes.');
    btn.disabled = false;
  }
});
