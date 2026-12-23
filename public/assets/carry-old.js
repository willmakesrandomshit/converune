// Runs only at the old address, in a hidden frame inside the new one. It answers the new address and nobody else.
const to = document.querySelector('meta[name=moved-to]').content;
const ours = (k) => /^(cc_|cv:)/.test(k) && !/^(cc_cache_|cc_moved$|cc_carr)/.test(k); // this address is shared with other pages: only Converune's own entries
const settled = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => no(r.error ?? new Error('busy')); });
async function names() {
  if (indexedDB.databases) return (await indexedDB.databases()).map((d) => d.name).filter((n) => n?.startsWith('concord-e2ee-'));
  try { return JSON.parse(localStorage.getItem('cc_accounts') || '[]').map((a) => 'concord-e2ee-' + a.id); } catch { return []; }
}
async function read(name) {
  const r = indexedDB.open(name); let empty = false; r.onupgradeneeded = () => { empty = true; r.transaction.abort(); };
  const db = await settled(r).catch((e) => { if (empty) return null; throw e; }); if (!db) return null;
  try { const s = db.transaction('kv').objectStore('kv'), [keys, values] = await Promise.all([settled(s.getAllKeys()), settled(s.getAll())]); return { name, rows: keys.map((k, i) => [k, values[i]]) }; } finally { db.close(); }
}
const jobs = {
  // Handed over once. A second copy of the same sending keys must never start running somewhere else.
  async give() { return localStorage.getItem('cc_moved') ? {} : { saved: Object.fromEntries(Object.entries({ ...localStorage }).filter(([k]) => ours(k))), stores: (await Promise.all((await names()).map(read))).filter(Boolean) }; },
  taken() { localStorage.setItem('cc_moved', Date.now()); },
  async forget() {
    if (!localStorage.getItem('cc_moved')) return;
    for (const n of await names()) await settled(indexedDB.deleteDatabase(n));
    for (const k of Object.keys(localStorage)) if (ours(k) || k.startsWith('cc_cache_')) localStorage.removeItem(k);
  },
};
addEventListener('message', async (e) => {
  if (e.origin !== to || e.source !== parent || !Object.hasOwn(jobs, e.data?.carry)) return;
  try { parent.postMessage({ carry: 'ok', ...await jobs[e.data.carry]() }, to); } catch (x) { console.error('could not hand over:', x?.message); parent.postMessage({ carry: 'failed' }, to); }
});
if (parent !== window) parent.postMessage({ carry: 'ready' }, to);
