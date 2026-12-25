// The list of posts in a forum: who asked, how it begins, how many replied and when. While a title is typed, posts that may already answer it are shown.
const COMMON = new Set('is it in on of to my me we or an at as be by do go if no so up us am he the and for are was were you your with what when where which why how who does did not this that there have has had can could should would from into about any some anyone somebody get got its our out use using need help please best'.split(' '));
export const words = (s) => [...new Set((s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => !COMMON.has(w)).map((w) => (w.length > 3 ? w.replace(/(ing|es|s|e)$/, '') : w)))];
/** Posts that share enough words with a title, best first. */
export function similar(title, posts, most = 3) {
  const want = words(title); if (!want.length) return [];
  return posts.map((p) => { const has = new Set(words([p.title, ...(p.tags ?? [])].join(' '))), n = want.filter((w) => has.has(w)).length; return { p, score: n / Math.min(want.length, 4) + (p.answered ? 0.1 : 0), n }; }).filter((x) => x.n && x.score >= 0.5).sort((a, b) => b.score - a.score).slice(0, most).map((x) => x.p);
}
// an emoji from another rune is written <:name:id>, and the server may have cut it short
export const plain = (s) => s.replace(/<s?(:\w{2,32}:)[0-9a-f-]{36}>/g, '$1').replace(/<s?:\w{0,32}(:[0-9a-f-]{0,36})?$/, '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[#>\-*\s]+/gm, '').replace(/[*_~`|]{1,3}/g, '').replace(/\s+/g, ' ').trim();
const STATUS = { Active: (c) => !c.archived, Unanswered: (c) => !c.archived && !c.answerId, Answered: (c) => !!c.answerId, Archived: (c) => c.archived, 'All posts': () => true };
const SORT = ['Recent activity', 'Newest', 'Oldest', 'Most replies', 'Title', 'Unread'];
export function createForum(k) {
  const { S, api, el, btn, ask, toast } = k, view = { id: null }, known = new Map(); let turn = 0;
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: Date.now() - t > 300 * 86400_000 ? 'numeric' : undefined }); };
  const about = (c) => known.get(c.id) ?? {}, blocked = (p) => !!p && S.blocked.has(p.id);
  async function load(id, q = '') {
    const { posts, total } = await api('GET', `/channels/${id}/posts${q ? '?q=' + encodeURIComponent(q) : ''}`), locked = posts.filter((p) => p.locked);
    if (locked.length && S.e2ee) { const have = await S.e2ee.store.getMany(locked.map((p) => 'pt:' + p.first)).catch(() => new Map()); for (const p of locked) { const m = have.get('pt:' + p.first); if (m?.t === 'm' && typeof m.text === 'string') p.text = m.text.slice(0, 240); } } // only what this device can already read
    for (const p of posts) known.set(p.id, { ...p, forum: id }); if (!q) view.total = total; return posts;
  }
  function draw() {
    const ch = S.chan; if (!ch || ch.kind !== 'forum') return; if (view.id !== ch.id) Object.assign(view, { id: ch.id, q: '', tag: '', status: 'Active', sort: SORT[0] }); // what somebody filtered by survives a new post coming in
    // what the rune lists, and older posts this forum told us about
    const all = () => { const near = S.cur.channels.filter((c) => c.parentChannelId === ch.id), have = new Set(near.map((c) => c.id)); return [...near, ...[...known.values()].filter((p) => p.forum === ch.id && !have.has(p.id))]; }, tags = [...new Set(all().flatMap((c) => c.tags ?? []))].sort(), list = el('ul', { className: 'posts' }); if (!tags.includes(view.tag)) view.tag = '';
    const choose = (label, key, options) => el('select', { 'aria-label': label, onchange: (e) => { view[key] = e.target.value; rows(); } }, ...options.map(([value, text]) => el('option', { value, textContent: text ?? value, selected: view[key] === value })));
    const line = (c) => { const p = about(c), text = p.text && !blocked(p.startedBy) ? plain(p.text) : '', n = p.replies ?? 0;
      return el('li', {}, el('button', { type: 'button', className: c.unread ? 'new' : '', onclick: () => k.openThread(c.id) },
        el('span', { className: 'ptitle' }, el('b', { textContent: c.name }), c.pinned ? el('span', { className: 'tagchip', textContent: 'Kept at the top' }) : null, c.answerId ? el('span', { className: 'answered', textContent: '✓ Answered' }) : null, c.unread ? el('span', { className: 'pill', textContent: `${c.unread > 99 ? '99+' : c.unread} new` }) : null),
        text ? el('span', { className: 'postline', textContent: text }) : null,
        el('span', { className: 'pmeta' }, ...(c.tags ?? []).map((t) => el('span', { className: 'tagchip', textContent: t })), el('small', { textContent: [p.startedBy && !blocked(p.startedBy) && p.startedBy.name, p.createdAt && (n ? `${n} ${n === 1 ? 'reply' : 'replies'}` : 'no replies yet'), p.lastAt && (n ? 'last ' : '') + ago(p.lastAt)].filter(Boolean).join(', ') })))); };
    function rows() {
      const q = view.q.toLowerCase(), at = (c) => about(c).lastAt ?? 0, made = (c) => about(c).createdAt ?? 0, by = { 'Recent activity': (a, b) => at(b) - at(a), Newest: (a, b) => made(b) - made(a), Oldest: (a, b) => made(a) - made(b), 'Most replies': (a, b) => (about(b).replies ?? 0) - (about(a).replies ?? 0), Title: (a, b) => a.name.localeCompare(b.name), Unread: (a, b) => !!b.unread - !!a.unread }[view.sort], posts = all();
      const show = posts.reverse().filter((c) => STATUS[view.status](c) && (!view.tag || c.tags?.includes(view.tag)) && [c.name, ...(c.tags ?? []), about(c).text ?? ''].join(' ').toLowerCase().includes(q)).sort((a, b) => !!b.pinned - !!a.pinned || by(a, b));
      list.replaceChildren(...(show.length ? show.map(line) : [el('li', { className: 'fine', textContent: posts.length ? 'No posts match.' : 'No posts yet. Start the first one.' })]), ...(view.total > posts.length ? [el('li', { className: 'fine', textContent: `Showing the ${posts.length} posts with the newest activity, of ${view.total}. Filter by a word to look through all of them.` })] : []));
    }
    // posts too old to be listed here are looked for on the server, again when the forum is drawn again in the meantime
    const look = (wait) => { const mine = ++turn, q = view.q.trim(); if (view.total > all().length && q.length > 1) setTimeout(() => { if (mine === turn && list.isConnected) load(ch.id, q).then(() => { if (mine === turn && list.isConnected) rows(); }).catch(() => {}); }, wait); };
    const typing = document.activeElement?.matches?.('#forum input[type=search]'), at = document.activeElement?.closest?.('#forum select')?.getAttribute('aria-label'), filter = el('input', { type: 'search', placeholder: 'Filter posts', 'aria-label': 'Filter posts', value: view.q, oninput: () => { view.q = filter.value; rows(); look(300); } }), box = document.querySelector('#forum');
    box.replaceChildren(el('div', { className: 'fhead' }, filter, ch.canSend === false ? null : btn('New post', () => write(ch, all()), 'btn'), tags.length ? choose('Filter by tag', 'tag', [['', 'All tags'], ...tags.map((t) => [t])]) : null, choose('Post status', 'status', Object.keys(STATUS).map((x) => [x])), choose('Sort posts', 'sort', SORT.map((x) => [x]))), list); rows(); look(0);
    if (typing) { filter.focus(); filter.setSelectionRange(view.q.length, view.q.length); } else if (at) box.querySelector(`select[aria-label="${at}"]`)?.focus();
    load(ch.id).then(() => { if (S.chan?.id === ch.id && list.isConnected) { const on = [...list.querySelectorAll('button')].indexOf(document.activeElement); rows(); if (on >= 0) list.querySelectorAll('button')[on]?.focus(); } }).catch((e) => { if (list.isConnected) toast(e.message); });
  }
  async function write(ch, posts) {
    const maybe = el('div', { className: 'similar', role: 'status' }), had = posts.map((c) => ({ id: c.id, title: c.name, tags: c.tags, answered: !!c.answerId })), used = [...new Set(posts.flatMap((c) => c.tags ?? []))].sort().slice(0, 12);
    const title = el('input', { name: 'title', maxLength: 100, required: true, autocomplete: 'off', oninput: () => { const near = similar(title.value, had); maybe.replaceChildren(...(near.length ? [el('b', { textContent: 'Maybe already here' }), ...near.map((p) => el('button', { type: 'button', className: 'ghost', textContent: (p.answered ? '✓ ' : '') + p.title, onclick: () => { k.closeDlg(); k.openThread(p.id); } }))] : [])); } }), tags = el('input', { name: 'tags', maxLength: 124, autocomplete: 'off' });
    const add = (t) => { const now = tags.value.split(',').map((x) => x.trim()).filter(Boolean); tags.value = (now.includes(t) ? now.filter((x) => x !== t) : [...now, t].slice(0, 5)).join(', '); };
    const f = await ask('New post', [], { needsOk: true, ok: 'Post', content: el('div', {}, el('label', {}, 'Title', title), maybe, el('label', {}, 'What do you want to discuss?', el('textarea', { name: 'body', maxLength: 2000, rows: 5, required: true })), el('label', {}, 'Tags, up to five, separated by commas', tags), used.length ? el('div', { className: 'row' }, ...used.map((t) => el('button', { type: 'button', className: 'ghost', textContent: t, 'aria-label': 'Tag: ' + t, onclick: () => add(t) }))) : null, el('p', { className: 'fine', textContent: S.cur.e2ee ? 'The post itself is encrypted. The server can see the title and tags.' : 'Everybody who can open this forum sees it.' })) }); if (!f) return;
    try { const t = await api('POST', `/channels/${ch.id}/posts`, { title: f.title.trim(), tags: f.tags.split(',').map((x) => x.trim()).filter(Boolean) }); await k.refresh(); await k.openThread(t.id); if (S.chan?.id !== t.id) return; k.say(f.body); } catch (e) { toast(e.message); }
  }
  return { draw };
}
