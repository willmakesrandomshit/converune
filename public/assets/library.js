// Search in encrypted chats, and the library of files, links and pinned messages. For encrypted places the server gives only who wrote where and when;
// the words come from this device, and what somebody looks for never leaves it.
const KINDS = [['pictures', 'Pictures and video'], ['files', 'Files'], ['links', 'Links'], ['pinned', 'Pinned']], isPicture = (a) => /^(image|video)\//.test(a.mime), IDLE = 5 * 60_000;
/** Addresses in a message, each once, without the punctuation that ends a sentence. */
export const linksIn = (text) => [...new Set((text.match(/https?:\/\/[^\s<>"']+/gi) ?? []).map((u) => { u = u.replace(/[.,;:!?*_~|]+$/, ''); while (u.endsWith(')') && u.split(')').length > u.split('(').length) u = u.slice(0, -1); return u; }).filter((u) => URL.canParse(u) && new URL(u).hostname))];
const read = (s) => s.replace('\u200b', '').replace(/<s?(:\w{2,32}:)[0-9a-f-]{36}>/g, '$1'); // an emoji from another rune in plain words
export const keeps = (kind, m) => (kind === 'pictures' ? m.attachments.some(isPicture) : kind === 'files' ? m.attachments.some((a) => !isPicture(a)) : kind === 'links' ? !!linksIn(m.content).length : !!m.pinned);
const day = (v) => (/^\d{4}-\d\d-\d\d$/.test(v) ? Date.parse(v) : NaN);
/** The same words the server understands in open runes. */
export function matcher(q, channelName) {
  const tests = q.toLowerCase().split(/\s+/).filter(Boolean).map((term) => { const i = term.indexOf(':'), key = i > 0 ? term.slice(0, i) : '', val = i > 0 ? term.slice(i + 1) : '';
    if (val && key === 'from') return (m) => m.author?.toLowerCase() === val.replace(/^@/, ''); if (val && key === 'in') return (m) => channelName(m.channelId)?.toLowerCase() === val.replace(/^#/, ''); if (val && key === 'mentions') return (m) => m.content.toLowerCase().includes('@' + val.replace(/^@/, ''));
    if (key === 'has' && ['image', 'audio', 'video', 'file'].includes(val)) return (m) => m.attachments.some((a) => val === 'file' || a.mime.startsWith(val + '/')); if (term === 'has:link') return (m) => /https?:\/\//i.test(m.content);
    if (key === 'pinned' && /^(true|false)$/.test(val)) return (m) => String(!!m.pinned) === val; if (key === 'before' && !Number.isNaN(day(val))) return (m) => m.createdAt < day(val); if (key === 'after' && !Number.isNaN(day(val))) return (m) => m.createdAt >= day(val);
    return (m) => read(m.content).toLowerCase().includes(term); });
  return (m) => tests.every((t) => t(m));
}
export function createLibrary(k) {
  const { S, api, el, btn, ask, toast, closeDlg } = k; let held = null, timer; const threads = new Map(), name = (d) => { for (const [id, n] of Object.entries(d.threads ?? {})) threads.set(id, n); return d; };
  const forget = () => { held = null; clearTimeout(timer); };
  /** Everything this device can read in one encrypted place, newest first. Kept in memory for a few minutes, never written down again. */
  async function gather(gid) {
    clearTimeout(timer); timer = setTimeout(forget, IDLE); const old = held?.gid === gid && held.stamp === k.stamp() ? held : null, stamp = k.stamp();
    if (S.communities.some((c) => c.id === gid)) await k.sync(gid).catch(() => {}); // read what arrived in channels nobody has opened yet
    const d = name(await api('GET', `/communities/${gid}/ledger${old ? '?after=' + old.rev : ''}`)), rows = old?.rows ?? new Map(), pinned = new Set(d.pinned);
    for (const [id, seq, channelId, authorId, createdAt, epoch, deleted, quiet] of d.messages) if (deleted) rows.delete(id); else rows.set(id, { id, seq, channelId, authorId, author: d.people[authorId], createdAt, epoch, quiet, ciphertext: '-', deleted: false });
    const raw = [...rows.values()], store = S.e2ee.store, had = new Set(); for (let i = 0; i < raw.length; i += 2000) for (const [key, p] of await store.getMany(raw.slice(i, i + 2000).map((m) => 'pt:' + m.id))) if (p && p.t !== 'lost') had.add(key.slice(3));
    await k.recall(raw.filter((m) => !had.has(m.id))); // some may be saved to the account
    const view = await S.e2ee.view(gid, raw, { community: true }), list = view.filter((m) => !m.lost).map((m) => ({ ...m, pinned: pinned.has(m.id) })).reverse();
    held = { gid, stamp, rows, rev: d.rev, more: old?.more || d.more, list, unread: view.reduce((n, m) => n + (m.lost ? m.more || 1 : 0), 0) }; return held;
  }
  const where = (id) => k.channelName(id) ?? threads.get(id) ?? null, shown = (m) => m.via || !S.blocked.has(m.authorId), jump = (m) => () => { closeDlg(); k.navigate(m.channelId, m.id); }, when = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const honest = (h) => el('p', { className: 'fine', textContent: 'Searched on this device only. The server does not see what you look for.' + (h.unread ? ` ${h.unread === 1 ? 'One message' : h.unread + ' messages'} here cannot be read on this device.` : '') + (h.more ? ' Only the newest 20,000 messages are covered.' : '') });
  async function search(gid, q) {
    const h = await gather(gid), fits = matcher(q, where), hits = h.list.filter((m) => shown(m) && fits(m)), box = el('div', {}, honest(h)), list = el('div'); let at = 0;
    const more = btn('Older results', () => page()), page = () => { list.append(...hits.slice(at, at += 50).map((m) => k.item(el('span', {}, el('b', { textContent: m.author + (where(m.channelId) ? ' in #' + where(m.channelId) : '') + ': ' }), read(m.content).slice(0, 160) || m.attachments.map((a) => a.name).join(', ')), btn('Jump', jump(m))))); more.hidden = at >= hits.length; };
    box.append(list, more); if (hits.length) page(); else { more.hidden = true; list.textContent = 'Nothing found.'; } return box;
  }
  /** `place`: { id, name, locked }. */
  async function show(place) {
    let kind = 'pictures', turn = 0, all = [], next = null; const grid = el('div', { className: 'shelfgrid' }), status = el('p', { className: 'fine', role: 'status' }), note = el('div'), more = btn('Show older', () => older());
    const find = el('input', { type: 'search', placeholder: 'Filter by name, person or channel', 'aria-label': 'Filter the library', oninput: () => draw() }), tabs = el('div', { className: 'row', role: 'group', 'aria-label': 'Kind' }, ...KINDS.map(([id, name]) => el('button', { type: 'button', className: 'ghost', textContent: name, 'data-kind': id, 'aria-pressed': String(id === kind), onclick: (e) => { kind = id; for (const b of tabs.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); load(); } })));
    const line = (m, main, about) => el('div', { className: 'libline' }, main, el('small', { textContent: [about, m.author, where(m.channelId) && '#' + where(m.channelId), when(m.createdAt)].filter(Boolean).join(', ') }), btn('Jump', jump(m)));
    const cards = (m) => (kind === 'pictures' ? m.attachments.filter(isPicture).map((a) => { const still = a.mime.startsWith('image/'), b = el('button', { type: 'button', className: 'libpic', title: a.name, 'aria-label': `${still ? 'Picture' : 'Video'} ${a.name} from ${m.author}, ${when(m.createdAt)}. Go to the message`, onclick: jump(m) }, el('span', { textContent: still ? '' : a.name })); if (still) seen.observe(Object.assign(b, { load: () => k.imageUrl(a.id, a.key, a.mime).then((src) => b.replaceChildren(el('img', { src, alt: '' })), () => { b.textContent = 'Not available'; }) })); return b; })
      : kind === 'files' ? m.attachments.filter((a) => !isPicture(a)).map((a) => line(m, k.fileCard(a)))
      : kind === 'links' ? linksIn(m.content).map((u) => line(m, el('a', { href: u, target: '_blank', rel: 'noopener noreferrer nofollow', textContent: u.length > 90 ? u.slice(0, 90) + '…' : u, title: u }), new URL(u).hostname.replace(/^www\./, '')))
      : [line(m, el('p', { textContent: read(m.content).slice(0, 300) || m.attachments.map((a) => a.name).join(', ') }))]);
    const seen = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) { seen.unobserve(x.target); x.target.load(); } }, { rootMargin: '200px' }); // pictures are fetched when they come into view
    let limit = 60;
    function draw() {
      const q = find.value.trim().toLowerCase(), hits = all.filter((m) => shown(m) && keeps(kind, m) && (!q || [m.author, where(m.channelId), m.content, ...m.attachments.map((a) => a.name)].join(' ').toLowerCase().includes(q)));
      grid.className = kind === 'pictures' ? 'shelfgrid pics' : 'shelfgrid'; grid.replaceChildren(...hits.slice(0, limit).flatMap(cards)); more.hidden = !(next || hits.length > limit); status.textContent = hits.length ? '' : next ? 'Nothing in the newest ones. Older ones may match.' : q ? 'Nothing matches.' : { pictures: 'No pictures yet.', files: 'No files yet.', links: 'No links yet.', pinned: 'Nothing pinned yet. Pin a message from its actions menu to keep it here.' }[kind];
    }
    async function fetchPage() { const d = name(await api('GET', `/communities/${place.id}/library?kind=${kind}${next ? '&before=' + next : ''}`)); next = d.next; return d.messages; }
    async function older() { limit += 60; if (place.locked || !next) return draw(); const t = turn; more.disabled = true; try { const got = await fetchPage(); if (t === turn) { all.push(...got); draw(); } } catch (e) { toast(e.message); } more.disabled = false; }
    async function load() { const t = ++turn; limit = 60; next = null; all = []; grid.replaceChildren(); more.hidden = true; status.textContent = 'Looking…';
      try { if (place.locked) { const h = await gather(place.id); if (t !== turn) return; all = h.list; note.replaceChildren(el('p', { className: 'fine', textContent: 'Made on this device from what it can read.' + (h.unread ? ` ${h.unread === 1 ? 'One message' : h.unread + ' messages'} cannot be read here.` : '') + (h.more ? ' Only the newest 20,000 messages are covered.' : '') })); } else { const got = await fetchPage(); if (t !== turn) return; all = got; } draw(); }
      catch (e) { if (t === turn) status.textContent = e.message; } }
    load(); await ask('Library', [], { content: el('div', { className: 'library' }, el('p', { className: 'fine', textContent: place.name }), tabs, find, status, grid, more, note) }); turn++; seen.disconnect();
  }
  return { search, show, forget, gather };
}
