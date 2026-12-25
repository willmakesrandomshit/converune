// Your shelf: collections, notes, how Home looks and, if you want, unfinished messages. Locked in this browser before it is saved to your account.
// It is a list of small entries, each with the time it changed. When two devices change it at once, the newer entry wins and nothing else is lost.
const te = new TextEncoder(), td = new TextDecoder(), BLOCK = 4096, FORGET = 60 * 86400_000, DRAFTS = 14 * 86400_000;
export function merge(a, b) { const out = { ...a }; for (const [k, x] of Object.entries(b ?? {})) if (x && typeof x.t === 'number' && (!out[k] || x.t > out[k].t || (x.t === out[k].t && JSON.stringify(x.v) > JSON.stringify(out[k].v)))) out[k] = x; return out; }
/** What was removed is remembered for a while, so that a device that was away does not bring it back. */
export function tidy(doc, now = Date.now()) { return Object.fromEntries(Object.entries(doc).filter(([k, x]) => (x.v === null ? now - x.t < FORGET : !k.startsWith('draft:') || now - x.t < DRAFTS))); }
/** Its size says as little as possible: always whole blocks. */
export function pack(doc) { const s = JSON.stringify(doc), n = te.encode(s).length; return s + ' '.repeat((BLOCK - (n % BLOCK)) % BLOCK); }
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
export class Shelf {
  constructor({ api, vault, onChange = () => {}, wait = 1500, clock = Date.now }) { Object.assign(this, { api, vault, onChange, wait, clock, doc: {}, version: 0, timer: 0, dirty: false }); }
  get(key) { return this.doc[key]?.v ?? null; }
  list(prefix) { return Object.entries(this.doc).filter(([k, x]) => k.startsWith(prefix) && x.v !== null).map(([k, x]) => [k.slice(prefix.length), x.v, x.t]); }
  set(key, v = null) { if (JSON.stringify(this.get(key)) === JSON.stringify(v)) return; this.doc[key] = { t: Math.max(this.clock(), (this.doc[key]?.t ?? 0) + 1), v }; this.dirty = true; this.#keep(); clearTimeout(this.timer); this.timer = setTimeout(() => this.flush().catch(() => {}), this.wait); }
  /** On this device everything but unfinished messages, which are not left lying around on a disk. */
  #keep() { return this.vault.store.set('shelf', Object.fromEntries(Object.entries(this.doc).filter(([k]) => !k.startsWith('draft:')))).catch(() => {}); }
  async load() {
    this.doc = merge(this.doc, await this.vault.store.get('shelf').catch(() => null)); if (!this.vault.key) return this.onChange();
    const box = await this.#pull(); if (!same(tidy(this.doc), box)) { this.dirty = true; this.flush().catch(() => {}); } this.#keep(); this.onChange();
  }
  async #pull() { const r = await this.api('GET', '/me/shelf'); let box = {}; if (r.data) box = JSON.parse(td.decode(await this.vault.unseal('shelf', r.data))); this.version = r.version; this.doc = merge(this.doc, box); return box; }
  async changed(version) { if (version <= this.version || this.busy || !this.vault.key) return; await this.#pull(); this.#keep(); this.onChange(); }
  async flush() {
    if (!this.dirty || !this.vault.key) return; if (this.busy) { this.again = true; return; } this.busy = true; clearTimeout(this.timer); let pulled = false;
    try {
      for (let i = 0; i < 5; i++) { this.dirty = false; this.doc = tidy(this.doc);
        try { const next = this.version + 1; await this.api('PUT', '/me/shelf', { id: this.vault.id, version: this.version, data: await this.vault.seal('shelf', te.encode(pack(this.doc))) }); this.version = next; break; }
        catch (e) { this.dirty = true; if (e.data?.version === undefined) throw e; await this.#pull(); pulled = true; } } // another device was faster: take in what it wrote, then try again
    } finally { this.busy = false; } if (pulled) { this.#keep(); this.onChange(); } if (this.again) { this.again = false; if (this.dirty) return this.flush(); }
  }
}

export const PARTS = [['pins', 'Kept on Home'], ['foryou', 'For you'], ['unread', 'Unread'], ['threads', 'Threads you follow'], ['events', 'Coming up'], ['saved', 'Saved'], ['earlier', 'Earlier mentions']];
/** The chosen order, with anything new at the end of what they know. */
export function arrange(home) { const ids = PARTS.map(([id]) => id), order = (home?.order ?? []).filter((x, i, l) => ids.includes(x) && l.indexOf(x) === i); return [...order, ...ids.filter((x) => !order.includes(x))].map((id) => ({ id, name: PARTS.find(([x]) => x === id)[1], shown: !home?.hidden?.includes(id) })); }
export function createShelfView(k) {
  const { S, api, el, btn, ask, toast, closeDlg } = k, shelf = () => S.shelf;
  const collections = () => shelf().list('col:').map(([id, v]) => ({ id, name: v.name, has: new Set(shelf().list(`in:${id}:`).map(([m]) => m)) })).sort((a, b) => a.name.localeCompare(b.name));
  const note = (id) => shelf()?.get('note:' + id) ?? '';
  const where = () => (S.vault?.key ? 'Names, notes and what is in a collection are locked on your device before they are saved. The server cannot read them.' : 'Kept on this device only until you turn on your messages on every device.');
  /** Which collections a saved message is in, and a note about it. */
  async function organise(id) {
    const all = collections(), text = el('textarea', { rows: 3, maxLength: 500, value: note(id) }), fresh = el('input', { maxLength: 40, placeholder: 'Recipes' });
    const v = await ask('Collections', [], { needsOk: true, ok: 'Save', content: el('div', {}, ...all.map((c) => el('label', { className: 'check' }, el('input', { type: 'checkbox', name: 'c_' + c.id, checked: c.has.has(id) }), c.name)), el('label', {}, all.length ? 'Or a new collection' : 'New collection', fresh), el('label', {}, 'Note, only for you', text), el('p', { className: 'fine', textContent: where() })) });
    if (!v) return false; for (const c of all) shelf().set(`in:${c.id}:${id}`, v['c_' + c.id] === 'on' ? 1 : null); const name = fresh.value.trim();
    if (name) { const old = all.find((c) => c.name.toLowerCase() === name.toLowerCase()), cid = old?.id ?? crypto.randomUUID(); if (!old) shelf().set('col:' + cid, { name }); shelf().set(`in:${cid}:${id}`, 1); }
    shelf().set('note:' + id, text.value.trim() || null); return true;
  }
  /** Saves a message first when it is not saved yet. */
  async function collect(m) { if (!k.savedIds.has(m.id)) try { await api('POST', '/me/saved', { messageIds: [m.id] }); k.savedIds.add(m.id); } catch (e) { return toast(e.message); } if (await organise(m.id)) toast('Saved. Find it again in Home'); }
  function forget(id) { if (!shelf()) return; shelf().set('note:' + id); for (const c of collections()) shelf().set(`in:${c.id}:${id}`); }
  async function rename(c) { const v = await ask('Rename collection', [{ name: 'name', label: 'Name', max: 40, value: c.name }], { ok: 'Save' }); if (v) shelf().set('col:' + c.id, { name: v.name }); }
  async function remove(c) { closeDlg(); if (!await k.sure(`Delete ${c.name}?`, 'The messages stay saved.', 'Delete')) return false; shelf().set('col:' + c.id); for (const m of c.has) shelf().set(`in:${c.id}:${m}`); return true; }
  async function layout() {
    const rows = arrange(shelf().get('home')), box = el('ul', { className: 'arrange' }), drafts = el('input', { type: 'checkbox', checked: !!shelf().get('set:drafts'), disabled: !S.vault?.key });
    const draw = (focus) => { box.replaceChildren(...rows.map((r, i) => { const move = (by) => { rows.splice(i + by, 0, rows.splice(i, 1)[0]); draw([i + by, by]); }; return el('li', {}, el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: r.shown, onchange: (e) => { r.shown = e.target.checked; } }), r.name), el('span', { className: 'acts' }, el('button', { type: 'button', className: 'ghost', textContent: 'Up', 'aria-label': 'Move up: ' + r.name, disabled: !i, onclick: () => move(-1) }), el('button', { type: 'button', className: 'ghost', textContent: 'Down', 'aria-label': 'Move down: ' + r.name, disabled: i === rows.length - 1, onclick: () => move(1) }))); }));
      if (focus) { const b = box.children[focus[0]].querySelectorAll('button'); (focus[1] < 0 ? (b[0].disabled ? b[1] : b[0]) : b[1].disabled ? b[0] : b[1]).focus(); } };
    draw(); const ok = await ask('Arrange Home', [], { needsOk: true, ok: 'Save', content: el('div', {}, el('p', { className: 'fine', textContent: 'Messages that were not sent, and people waiting for an answer, always come first.' }), box, el('h3', { textContent: 'Unfinished messages' }), el('label', { className: 'check' }, drafts, 'Continue them on my other devices'), el('p', { className: 'fine', textContent: S.vault?.key ? 'Locked on your device first, so the server cannot read them. It can see that something changed. Attachments stay here.' : 'For this, first turn on your messages on every device.' })) }); if (!ok) return;
    shelf().set('home', { order: rows.map((r) => r.id), hidden: rows.filter((r) => !r.shown).map((r) => r.id) }); shelf().set('set:drafts', drafts.checked ? 1 : null); if (!drafts.checked) for (const [id] of shelf().list('draft:')) shelf().set('draft:' + id); else k.keepDrafts();
  }
  const pinned = (id) => !!shelf()?.get('pin:' + id), pin = (id) => { shelf().set('pin:' + id, pinned(id) ? null : { at: Date.now() }); toast(pinned(id) ? 'Kept on Home' : 'No longer kept on Home'); };
  return { collections, note, organise, collect, forget, rename, remove, layout, pinned, pin, pins: () => shelf().list('pin:').sort((a, b) => a[1].at - b[1].at).map(([id]) => id), order: () => arrange(shelf()?.get('home')) };
}
