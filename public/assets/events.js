// The events of a rune: planning, answering, changing, calling off, and taking them along to a calendar.
export function createEventsView(k) {
  const { S, api, el, btn, ask, toast, closeDlg } = k, zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const local = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16), when = (t, tz) => new Date(t).toLocaleString([], { dateStyle: 'full', timeStyle: 'short', ...(tz ? { timeZone: tz } : {}) });
  const offsetNow = (t, tz) => { try { return new Date(t).toLocaleString('sv', { timeZone: tz }) !== new Date(t).toLocaleString('sv'); } catch { return false; } };
  const places = (c) => [['', 'Anywhere'], ...c.channels.filter((x) => x.kind !== 'thread').map((x) => [x.id, x.name])], act = (fn) => async () => { try { await fn(); await show(true); } catch (e) { toast(e.message); } };
  const calendar = async (path, name) => { try { const r = await api('GET', path, undefined, true); if (!r.ok) throw new Error('Could not make the calendar file'); k.saveFile(name, await r.blob()); } catch (e) { toast(e.message); } };
  const fields = (c, e) => [{ name: 'title', label: 'Title', max: 100, value: e?.title }, { name: 'description', label: 'Details (optional)', max: 500, required: false, value: e?.description ?? '' }, { name: 'when', label: 'Starts (your time)', type: 'datetime-local', value: e && local(e.startsAt) }, { name: 'until', label: 'Ends (optional)', type: 'datetime-local', required: false, value: e?.endsAt ? local(e.endsAt) : '' }];
  const read = (v) => { const startsAt = new Date(v.when).getTime(), endsAt = v.until ? new Date(v.until).getTime() : null; if (!Number.isFinite(startsAt)) throw new Error('Pick a date and time'); return { title: v.title, description: v.description || null, startsAt, endsAt, channelId: v.channelId || null }; };
  const scope = (e) => (e.seriesId ? [{ name: 'scope', label: 'Which ones?', type: 'select', options: [['one', 'Only this one'], ['following', 'This and all later ones']] }] : []);

  async function plan(c) {
    closeDlg(); const v = await ask('New event', [...fields(c), { name: 'count', label: 'How many times (1 to 26)', type: 'number', value: '1' }, { name: 'everyDays', label: `Repeats, always at the same time of day in ${zone.replace(/_/g, ' ')}`, type: 'select', options: [['7', 'Weekly'], ['1', 'Daily'], ['14', 'Every two weeks'], ['28', 'Every four weeks']] }, { name: 'channelId', label: 'Where', type: 'select', options: places(c) }], { ok: 'Schedule' }); if (!v) return show();
    try { await api('POST', `/communities/${c.id}/events`, { ...read(v), count: Number(v.count), everyDays: Number(v.everyDays), timeZone: zone }); } catch (x) { toast(x.message); } show();
  }
  async function change(c, e) {
    closeDlg(); const v = await ask('Change event', [...fields(c, e), { name: 'channelId', label: 'Where', type: 'select', value: e.channelId ?? '', options: places(c) }, ...scope(e)], { ok: 'Save', content: el('p', { className: 'fine', textContent: 'People who are coming, or maybe, are told when the time or place changes.' }) }); if (!v) return show();
    try { const r = await api('PATCH', `/events/${e.id}`, { ...read(v), scope: v.scope }); toast(r.changed > 1 ? `${r.changed} events changed` : 'Event changed'); } catch (x) { toast(x.message); } show();
  }
  async function callOff(e) {
    closeDlg(); const v = await ask('Call off ' + e.title + '?', [...scope(e), { name: 'note', label: 'Why? (optional, everybody can read it)', max: 200, required: false }], { ok: 'Call it off', cancel: 'Keep it', content: el('p', { className: 'fine', textContent: 'It stays on the list, crossed out, and people who are coming are told.' }) }); if (!v) return show();
    try { await api('POST', `/events/${e.id}/cancel`, { note: v.note, scope: v.scope }); toast('Called off'); } catch (x) { toast(x.message); } show();
  }
  const card = (c, e, admin) => { const answer = (state, label) => { const on = e.mine === state, b = btn(on ? label[1] : label[0], act(() => api(on ? 'DELETE' : 'PUT', `/events/${e.id}/rsvp`, on ? undefined : { state })), on ? 'btn' : 'ghost'); b.setAttribute('aria-pressed', on); return b; }, ch = e.channelId && c.channels.find((x) => x.id === e.channelId), far = e.timeZone !== 'UTC' && offsetNow(e.startsAt, e.timeZone);
    return el('div', { className: 'event' + (e.cancelled ? ' off' : '') }, el('b', { textContent: e.title }), e.cancelled ? el('strong', { className: 'calledoff', textContent: 'Called off' + (e.cancelNote ? ': ' + e.cancelNote : '') }) : null, el('time', { textContent: when(e.startsAt) }), far ? el('small', { className: 'fine', textContent: `${when(e.startsAt, e.timeZone)} in ${e.timeZone.replace(/_/g, ' ')}` }) : null, e.description ? el('p', { textContent: e.description }) : null,
      e.cancelled ? null : el('div', { className: 'row' }, answer('going', ['I am going', 'Going ✓']), answer('maybe', ['Maybe', 'Maybe ✓']), answer('no', ['Not going', 'Not going ✓']), el('span', { className: 'fine', textContent: `${e.count} going${e.maybe ? `, ${e.maybe} maybe` : ''}` })),
      el('div', { className: 'row' }, ch && !e.cancelled ? btn('Open channel', () => { closeDlg(); k.enter(ch); }) : null, btn('Add to calendar', () => calendar(`/events/${e.id}.ics`, 'event.ics')), admin && !e.cancelled ? btn('Change', () => change(c, e)) : null, admin && !e.cancelled ? btn('Call off', () => callOff(e)) : null,
        admin ? btn('Delete', act(async () => { if (await k.sure('Delete ' + e.title + '?', 'It disappears without telling anybody. To let people know, call it off instead.', 'Delete')) await api('DELETE', `/events/${e.id}`); else await show(); }), 'danger') : null)); };
  async function show(again = false) {
    const old = again === true ? document.querySelector('#eventsbox') : null, dlg = document.querySelector('#dlg'), busy = dlg.open; if (again === 'live' && !document.querySelector('#eventsbox')?.isConnected) return; if (again === 'live') return dlg.open ? show(true) : undefined;
    if (again === true && !(busy && old)) return; const c = S.cur; if (!c) return;
    let events; try { ({ events } = await api('GET', `/communities/${c.id}/events`)); } catch (e) { return toast(e.message); }
    if (S.cur?.id !== c.id || (old ? !dlg.open || !old.isConnected : !busy && dlg.open)) return; // closed, or something else was opened meanwhile
    const admin = k.hasPerm('manage_events'), box = el('div', { id: 'eventsbox' }, ...(events.length ? events.map((e) => card(c, e, admin)) : [el('p', { textContent: 'No upcoming events.' })]), el('div', { className: 'row' }, admin ? btn('New event', () => plan(c), 'btn') : null, events.length ? btn('All to calendar', () => calendar(`/communities/${c.id}/events.ics`, 'events.ics')) : null));
    if (old) return old.replaceWith(box); await ask('Events', [], { content: box });
  }
  return { show };
}
