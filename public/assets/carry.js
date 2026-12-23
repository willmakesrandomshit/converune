// Converune moved to its own address. Browsers keep sign-ins and message keys per address, so the first visit here asks
// the old address (in a hidden frame that only talks to this one) for what this browser saved there. Nothing goes to a server.
const from = document.querySelector('meta[name=moved-from]')?.content, DAY = 86400_000;
const mark = (v) => localStorage.setItem('cc_carried', String(v));

function talk(wait = 6000) {
  const origin = new URL(from).origin, f = document.createElement('iframe'); f.hidden = true; f.title = 'Moving your sign-in'; f.src = from + '/carry';
  let answer, timer; const said = () => new Promise((ok, no) => { answer = (d) => (d.carry === 'failed' ? no(new Error('it could not be read')) : ok(d)); clearTimeout(timer); timer = setTimeout(() => no(new Error('the old address did not answer')), wait); });
  const hear = (e) => { if (e.origin === origin && e.source === f.contentWindow && e.data?.carry) { clearTimeout(timer); answer?.(e.data); } };
  addEventListener('message', hear); const ready = said(); document.body.append(f);
  return { ready, ask: (carry) => { const p = said(); f.contentWindow.postMessage({ carry }, origin); return p; }, end: () => { clearTimeout(timer); removeEventListener('message', hear); f.remove(); } };
}
const settled = (t) => new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
/** Only into an empty store: keys already in use here are never replaced by older ones. */
async function putStore({ name, rows }) {
  const db = await new Promise((ok, no) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  try { const t = db.transaction('kv', 'readwrite'), s = t.objectStore('kv'), n = s.count(); n.onsuccess = () => { if (!n.result) for (const [k, v] of rows) s.put(v, k); }; await settled(t); } finally { db.close(); }
}
function putSettings(saved) {
  for (const [k, v] of Object.entries(saved)) if (k !== 'cc_token' && k !== 'cc_accounts' && localStorage.getItem(k) === null) localStorage.setItem(k, v);
  const list = (t) => { try { const a = JSON.parse(t || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }, here = list(localStorage.getItem('cc_accounts')), more = list(saved.cc_accounts).filter((a) => !here.some((b) => b.id === a.id));
  if (more.length) localStorage.setItem('cc_accounts', JSON.stringify([...here, ...more].slice(0, 5)));
  if (saved.cc_token && !localStorage.getItem('cc_token')) { localStorage.setItem('cc_token', saved.cc_token); return true; } // last, so a sign-in never arrives without its keys
  return false;
}
/** True when this browser was just signed in by it. Never throws: without it, people can still sign in. */
export async function carry() {
  if (!from) return false;
  const run = async () => {
    const was = localStorage.getItem('cc_carried'); if (was === 'done') return false;
    if (was) { if (Date.now() - was > DAY) forgetOld(); return false; }
    const tries = Number(localStorage.getItem('cc_carry_tries') || 0) + 1; if (tries > 3) return false;
    const old = talk();
    try {
      await old.ready; const got = await old.ask('give');
      for (const s of got.stores ?? []) await putStore(s);
      const signedIn = putSettings(got.saved ?? {}); mark(Date.now()); localStorage.removeItem('cc_carry_tries');
      await old.ask('taken').catch(() => {}); return signedIn;
    } catch (e) { console.warn('could not bring over this browser from the old address:', e.message); localStorage.setItem('cc_carry_tries', tries); return false; } finally { old.end(); }
  };
  try { return await (navigator.locks ? navigator.locks.request('cc-carry', run) : run()); } catch { return false; }
}
/** Removes the copy left at the old address: a day after moving, or when someone erases their data here. */
export async function forgetOld() {
  if (!from || !Number(localStorage.getItem('cc_carried'))) return;
  const old = talk(); try { await old.ready; await old.ask('forget'); mark('done'); } catch { /* tried again next time */ } finally { old.end(); }
}
