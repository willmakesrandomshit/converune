// Home: what you missed, what you kept, what is coming up, and what did not get sent.
// Open chats are worked out by the server; encrypted ones here, because only this device can read them.
const WHY = { reply: 'replied to you', mention: 'mentioned you', role: 'mentioned a role you have', everyone: 'told everyone', request: 'wrote to you' };
export function createHome(k) {
  const { S, api, el, btn, section, ask, menu, toast, closeDlg, navigate } = k;
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }); };
  const go = (channelId, messageId) => () => { closeDlg(); navigate(channelId, messageId); };
  const row = (title, text, meta, ...acts) => el('div', { className: 'hrow' }, el('div', { className: 'htext' }, el('b', { textContent: title }), text ? el('p', { textContent: text }) : null, meta ? el('small', { className: 'fine', textContent: meta }) : null), el('span', { className: 'acts' }, ...acts));
  const part = (title, rows, empty, extra) => (rows.length || empty ? el('section', { className: 'hpart' }, section(title + (rows.length > 1 ? ` (${rows.length})` : '')), extra ?? null, ...(rows.length ? rows : [el('p', { className: 'fine', textContent: empty })])) : null);

  /** Mentions and replies in encrypted conversations with something new. Read here, told to nobody. */
  async function sealed(saved) {
    if (!S.e2ee) return []; const wanted = new Set(saved.filter((s) => s.encrypted).map((s) => s.channelId)), me = new RegExp(`@(${S.me.username}|everyone)(?![A-Za-z0-9_])`, 'i'), out = [], synced = new Set();
    const places = [...S.dms.filter((d) => d.e2ee).map((d) => ({ id: d.channelId, gid: d.id, lastRead: d.lastRead, unread: d.unread, dm: true })), ...S.communities.filter((c) => c.e2ee).flatMap((c) => c.channels.map((ch) => ({ id: ch.id, gid: c.id, lastRead: ch.lastRead, unread: ch.unread, roles: c.roleIds ?? [] })))]
      .filter((p) => (p.unread && !k.isMuted(p.id)) || wanted.has(p.id)).slice(0, 12);
    for (const p of places) try {
      if (!(await S.e2ee.hasGroup(p.gid))) continue; if (!p.dm && !synced.has(p.gid)) { synced.add(p.gid); await S.e2ee.syncCommunity(p.gid); } // a rune that is not open is behind on its keys
      const { messages } = await api('GET', `/channels/${p.id}/messages`); await k.recall(messages);
      const list = await S.e2ee.view(p.gid, messages, { community: !p.dm }), mine = new Set(list.filter((m) => m.authorId === S.me.id).map((m) => m.id)); let left = p.unread;
      for (const s of saved) { const m = s.encrypted && list.find((x) => x.id === s.messageId); if (m && !m.lost) s.text = m.deleted ? '' : m.content.replace(/<s?(:\w{2,32}:)[0-9a-f-]{36}>/g, '$1').slice(0, 200); }
      for (const m of [...list].sort((a, b) => b.seq - a.seq)) { if (left <= 0) break; if (m.authorId === S.me.id || m.deleted || m.lost || m.quiet || S.blocked.has(m.authorId)) continue; left--;
        const why = mine.has(m.replyTo?.id) ? 'reply' : me.test(m.content) || p.roles?.some((r) => m.content.includes(`<@&${r}>`)) ? 'mention' : null; if (why && !p.dm) out.push({ messageId: m.id, channelId: p.id, author: m.author, at: m.createdAt, text: m.content.replace(/<s?(:\w{2,32}:)[0-9a-f-]{36}>/g, '$1').slice(0, 200), why, isNew: true, encrypted: true }); }
    } catch (e) { console.warn('home: could not read an encrypted chat', e); }
    return out;
  }
  async function moveSaved(local) {
    try { const { saved } = await api('POST', '/me/saved', { messageIds: local.map((x) => x.id) }); for (const x of local) k.remember('saved', x.id, null); await k.loadSaved(); toast(saved === local.length ? 'Now on all your devices' : `${saved} of ${local.length} moved; the others are gone`); show(); } catch (e) { toast(e.message); }
  }
  async function fill(box) {
    let d; try { d = await api('GET', '/home'); } catch (e) { return void box.replaceChildren(el('p', { role: 'alert', textContent: 'Could not load: ' + e.message }), btn('Try again', () => fill(box))); }
    d.shelf = S.shelf ? await k.shelf() : null; if (!box.isConnected) return; draw(box, d); const more = await sealed(d.saved); if (box.isConnected && (more.length || d.saved.some((s) => s.encrypted && s.text))) { d.mentions = [...more, ...d.mentions].sort((a, b) => b.at - a.at); draw(box, d); }
  }
  let only = null;
  const chooser = (cols, chosen, box, d) => el('div', { className: 'row' }, el('select', { 'aria-label': 'Collection', onchange: (e) => { only = e.target.value || null; draw(box, d); box.querySelector('select')?.focus(); } }, el('option', { value: '', textContent: 'Everything saved' }), ...cols.map((c) => el('option', { value: c.id, selected: c === chosen, textContent: `${c.name} (${d.saved.filter((s) => c.has.has(s.messageId)).length})` }))),
    chosen ? btn('Rename', async () => { closeDlg(); await d.shelf.rename(chosen); show(); }) : null, chosen ? btn('Delete collection', async () => { if (await d.shelf.remove(chosen)) only = null; show(); }) : null);
  function draw(box, d) {
    const shelf = d.shelf, cols = shelf?.collections() ?? [], chosen = cols.find((c) => c.id === only), pins = shelf ? shelf.pins().filter((id) => k.known(id)) : [];
    const place = k.placeName, chats = [...S.dms.map((x) => ({ id: x.channelId, unread: x.unread, mentions: x.mentions, dm: true })), ...S.communities.flatMap((c) => c.channels)].filter((c) => c.unread && !k.isMuted(c.id) && !d.threads.some((t) => t.channelId === c.id)).sort((a, b) => (b.dm ? 1 : 0) - (a.dm ? 1 : 0) || b.mentions - a.mentions || b.unread - a.unread);
    const fresh = d.mentions.filter((m) => m.isNew && !k.isMuted(m.channelId)), older = d.mentions.filter((m) => !m.isNew).slice(0, 10), asks = S.requests.filter((x) => x.requestState === 'pending'), unsent = k.outbox.unsent();
    const local = k.localSaved(), mention = (m) => row(`${m.author} ${WHY[m.why]}`, m.text || (m.files ? 'Sent a file' : ''), `${place(m.channelId)}, ${ago(m.at)}`, btn('Jump', go(m.channelId, m.messageId)));
    const coming = (e) => { const c = S.communities.find((x) => x.id === e.communityId); return row(e.title + (e.cancelled ? ': called off' : ''), e.cancelled ? e.cancelNote : '', `${new Date(e.startsAt).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, ${c?.name ?? 'a rune'}${e.mine === 'going' ? ', you are going' : e.mine === 'maybe' ? ', maybe' : ''}`, btn('Show', async () => { closeDlg(); await k.pick(e.communityId); k.events(); })); };
    const top = [
      part('Not sent', unsent.map((p) => row(p.content || '(file)', p.error, place(p.chan), btn('Try again', () => { k.outbox.send(p); draw(box, d); }), btn('Copy', () => k.copyText(p.content)), btn('Discard', () => { k.outbox.discard(p); draw(box, d); }, 'danger')))),
      asks.length || S.asks ? part('Waiting for you', [asks.length ? row(`${asks.length} message request${asks.length > 1 ? 's' : ''}`, '', 'They cannot see whether you looked', btn('Look', () => { closeDlg(); k.requests(); })) : null, S.asks ? row(`${S.asks} friend request${S.asks > 1 ? 's' : ''}`, '', '', btn('Look', () => { closeDlg(); k.friends(); })) : null].filter(Boolean)) : null,
    ], parts = {
      foryou: part('For you', fresh.map(mention)),
      pins: part('Kept on Home', pins.map((id) => { const c = chats.find((x) => x.id === id); return row(place(id), '', c ? `${c.unread} new${c.mentions ? `, ${c.mentions} for you` : ''}` : 'nothing new', btn('Open', go(id)), btn('Remove', () => { shelf.pin(id); draw(box, d); })); })),
      unread: part('Unread', chats.slice(0, 20).map((c) => row(place(c.id), '', `${c.unread} new${c.mentions ? `, ${c.mentions} for you` : ''}`, btn('Open', go(c.id)), btn('Mark as read', async () => { try { await api('POST', `/channels/${c.id}/read`, {}); await k.refresh(); draw(box, d); } catch (e) { toast(e.message); } }))), 'All caught up.'),
      threads: part('Threads you follow', d.threads.filter((t) => t.unread || Date.now() - (t.lastAt ?? 0) < 7 * 86400000).slice(0, 15).map((t) => row(t.name, '', [t.unread ? t.unread + ' new' : 'nothing new', t.lastBy && `last from ${t.lastBy}, ${ago(t.lastAt)}`].filter(Boolean).join(', '), btn('Open', go(t.channelId)), btn('Unfollow', async () => { try { await api('DELETE', `/threads/${t.channelId}/follow`); d.threads = d.threads.filter((x) => x !== t); draw(box, d); } catch (e) { toast(e.message); } })))),
      events: part('Coming up', d.events.map(coming)),
      saved: el('div', {}, part('Saved', [...d.saved.filter((s) => !chosen || chosen.has.has(s.messageId)).map((s) => (s.available ? row(s.author, s.text || (s.encrypted ? 'Encrypted message' : s.files ? 'A file' : ''), [shelf?.note(s.messageId) && `Your note: ${shelf.note(s.messageId)}`, `${place(s.channelId)}, saved ${ago(s.savedAt)}`].filter(Boolean).join('\n'), btn('Jump', go(s.channelId, s.messageId)), shelf ? btn('Collection…', async () => { closeDlg(); await shelf.organise(s.messageId); show(); }) : null, btn('Remove', () => drop(s))) : row('Not available any more', '', 'It was deleted, or you can no longer open its channel', btn('Remove', () => drop(s))))),
        ...(chosen ? [] : local).map((x) => row('Saved on this device', '', x.channelId ? place(x.channelId) : 'Unavailable', x.channelId ? btn('Jump', go(x.channelId, x.id)) : null, btn('Remove', () => { k.remember('saved', x.id, null); draw(box, d); })))], chosen ? 'Nothing in this collection yet.' : 'Save a message from its actions menu to find it again here.', cols.length ? chooser(cols, chosen, box, d) : null),
      local.length ? el('div', { className: 'row' }, btn(`Keep ${local.length === 1 ? 'it' : 'them'} on all my devices`, () => moveSaved(local)), el('span', { className: 'fine', textContent: 'The server then knows which messages you saved.' })) : null),
      earlier: older.length ? el('details', {}, el('summary', { textContent: 'Earlier mentions' }), ...older.map(mention)) : null };
    const drop = async (s) => { try { await api('DELETE', `/me/saved/${s.messageId}`); d.saved = d.saved.filter((x) => x !== s); shelf?.forget(s.messageId); k.savedIds.delete(s.messageId); draw(box, d); } catch (e) { toast(e.message); } };
    const order = shelf?.order() ?? Object.keys(parts).map((id) => ({ id, shown: true }));
    box.replaceChildren(...[...top, ...order.map((x) => (x.shown ? parts[x.id] : null)), el('div', { className: 'row' }, shelf ? btn('Arrange Home', async () => { closeDlg(); await shelf.layout(); show(); }) : null, btn('Import a transcript', k.importTranscript))].filter(Boolean));
  }
  function show() { const box = el('div', { className: 'home', 'aria-busy': 'false' }, el('p', { className: 'fine', textContent: 'Looking…' })); return ask('Home', [], { content: box, onOpen: () => fill(box) }); }
  return { show };
}
