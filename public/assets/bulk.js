// Changing many people or channels at once: choose, look at what will happen, do it, and undo it if it was wrong.
export function createBulk(k) {
  const { S, api, el, btn, ask, toast } = k, n = (x, one, many) => `${x} ${x === 1 ? one : many}`, names = (l, count) => l.join(', ') + (count > l.length ? ` and ${count - l.length} more` : '');
  const select = (label, options, on) => el('select', { 'aria-label': label, onchange: on }, ...options.map(([v, t]) => el('option', { value: v, textContent: t }))), HOUR = 3600_000, SHOWN = 200;

  /** The part both share: a filtered list with tick boxes, a change, and a button that shows the outcome first. */
  async function choose(what, list, filters, changes, line) {
    const cid = S.cur.id, chosen = new Set(), box = el('div', { className: 'bulklist', role: 'group', 'aria-label': 'Choose ' + what }), count = el('p', { role: 'status' }), search = el('input', { type: 'search', placeholder: 'Find by name', 'aria-label': 'Find by name', autocomplete: 'off', oninput: () => draw() });
    const filter = select('Show', filters.map(([v, t]) => [v, t]), () => { chosen.clear(); draw(); }), extra = el('span', { className: 'row' }), change = select('Change', changes.map(([v, t]) => [v, t]), () => fields()); let value = () => ({}), shown = [];
    const fields = () => { const c = changes.find((x) => x[0] === change.value), f = c[2]?.(); extra.replaceChildren(...(f ? [f] : [])); value = () => c[3]?.(f?.value) ?? {}; };
    const tell = () => { count.textContent = chosen.size ? `${n(chosen.size, 'chosen', 'chosen')}` : `${shown.length} in this list`; };
    const all = btn('Choose all in this list', () => { const add = shown.some((x) => !chosen.has(x.id)); for (const x of shown) add ? chosen.add(x.id) : chosen.delete(x.id); draw(); }, 'ghost');
    function draw() {
      const q = search.value.trim().toLowerCase(), f = filters.find((x) => x[0] === filter.value)[2]; shown = list.filter((x) => f(x) && (!q || x.name.toLowerCase().includes(q)));
      all.textContent = shown.length && shown.every((x) => chosen.has(x.id)) ? 'Choose none' : 'Choose all in this list'; all.disabled = !shown.length;
      box.replaceChildren(...(shown.length ? shown.slice(0, SHOWN).map((x) => el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: chosen.has(x.id), onchange: (e) => { e.target.checked ? chosen.add(x.id) : chosen.delete(x.id); tell(); } }), el('span', {}, el('b', { textContent: x.name }), el('small', { textContent: line(x) })))) : [el('p', { textContent: 'Nobody and nothing fits. Choose another list above.' })]), ...(shown.length > SHOWN ? [el('p', { className: 'fine', textContent: `Showing ${SHOWN} of ${shown.length}. "Choose all" means all ${shown.length}.` })] : [])); tell();
    }
    fields(); draw();
    const go = () => { if (!chosen.size) return toast('Choose somebody or something first'); confirm(cid, { do: change.value.split(':')[0], ids: [...chosen], ...value() }, () => (what === 'people' ? people() : channels())).catch((e) => toast(e.message)); };
    await ask(what === 'people' ? 'Change many people' : 'Change many channels', [], { content: el('div', { className: 'bulk' }, el('div', { className: 'row' }, filter, search), box, el('div', { className: 'row' }, count, all), el('div', { className: 'row' }, change, extra, btn('See what happens', go, ''))), focus: filter });
  }
  async function confirm(cid, body, back) {
    const p = await api('POST', `/communities/${cid}/bulk/preview`, body);
    const why = new Map(); for (const s of p.skipped) why.set(s.why, [...(why.get(s.why) ?? []), s.name]);
    const ok = await ask(`${p.label}?`, [], { ok: p.count ? `Change ${p.count}` : 'Close', needsOk: !!p.count, cancel: 'Go back', content: el('div', {}, el('p', { textContent: p.count ? `This changes ${p.count}: ${names(p.names, p.count)}.` : 'This would change nothing.' }),
      p.effect.length ? el('div', {}, el('p', { textContent: 'It also decides who can open these channels:' }), el('ul', {}, ...p.effect.map((x) => el('li', {}, el('b', { textContent: '#' + x.channel }), ': ' + [x.gain ? n(x.gain, 'person', 'people') + ' may get in' : '', x.lose ? n(x.lose, 'person', 'people') + ' may lose it' : ''].filter(Boolean).join(', ') + (x.names?.length ? ` (${names(x.names, x.gain + x.lose)})` : ''))))) : null,
      why.size ? el('div', {}, el('p', { textContent: 'Left as they are:' }), el('ul', {}, ...[...why].map(([w, l]) => el('li', { textContent: `${w}: ${names(l.slice(0, 5), l.length)}` })))) : null, p.count ? el('p', { className: 'fine', textContent: p.canUndo ? 'You can undo this for a week under Recent changes.' : 'This cannot be undone. People who are removed can come back with an invite.' }) : null) });
    if (!ok) return back(); const r = await api('POST', `/communities/${cid}/bulk`, body); toast(`Changed ${r.done}` + (r.canUndo ? '. Undo it under Recent changes' : '')); await recent();
  }
  async function people() {
    const c = S.cur, [{ people: list }, { roles }] = await Promise.all([api('GET', `/communities/${c.id}/bulk/people`), api('GET', `/communities/${c.id}/roles`)]), t = Date.now(), all = list.map((x) => ({ ...x, name: x.username })), admin = c.role !== 'member';
    const role = new Map(roles.map((r) => [r.id, r.name])), pick = () => select('Role', roles.map((r) => [r.id, r.name])), mins = () => select('How long', [[10, '10 minutes'], [60, '1 hour'], [1440, '1 day'], [10080, '1 week']]);
    const changes = [...(admin && roles.length ? [['role.add', 'Give a role', pick, (v) => ({ role: v })], ['role.remove', 'Take a role away', pick, (v) => ({ role: v })]] : []), ...(k.hasPerm('timeout') ? [['timeout', 'Time out', mins, (v) => ({ minutes: Number(v) })], ['timeout:0', 'Lift timeouts', null, () => ({ minutes: 0 })]] : []), ...(k.hasPerm('kick') ? [['kick', 'Remove from the rune']] : [])];
    if (!changes.length) return toast('You may not change people here');
    return choose('people', all, [['all', 'Everybody', () => true], ['h', 'Joined in the last hour', (x) => t - x.joinedAt < HOUR], ['d', 'Joined in the last day', (x) => t - x.joinedAt < 24 * HOUR], ['w', 'Joined in the last week', (x) => t - x.joinedAt < 168 * HOUR], ['new', 'Account younger than a week', (x) => t - x.createdAt < 168 * HOUR], ['quiet', 'Never wrote anything', (x) => !x.wrote], ['none', 'Without a role', (x) => !x.roles.length], ['out', 'Timed out now', (x) => x.timedOut], ...roles.map((r) => [r.id, 'With the role ' + r.name, (x) => x.roles.includes(r.id)])], changes,
      (x) => [x.rank !== 'member' ? x.rank : '', `joined ${new Date(x.joinedAt).toLocaleDateString()}`, x.wrote ? '' : 'never wrote', x.timedOut ? 'timed out' : '', x.roles.map((r) => role.get(r)).filter(Boolean).join(', ')].filter(Boolean).join(', '));
  }
  async function channels() {
    const c = S.cur, list = c.channels.filter((x) => x.kind !== 'thread'), cats = c.categories ?? [], cat = new Map(cats.map((x) => [x.id, x.name]));
    return choose('channels', list, [['all', 'All channels', () => true], ['open', 'Open to everybody', (x) => !x.private], ['private', 'Hidden', (x) => x.private], ['loose', 'Without a category', (x) => !x.categoryId], ...cats.map((x) => [x.id, 'In ' + x.name, (y) => y.categoryId === x.id])],
      [['permissions', 'Same permissions as', () => select('Channel', list.map((x) => [x.id, '#' + x.name])), (v) => ({ from: v })], ['category', 'Move to a category', () => select('Category', [['', 'No category'], ...cats.map((x) => [x.id, x.name])]), (v) => ({ category: v || null })], ['slowmode', 'Slow mode', () => select('How slow', [[0, 'Off'], [5, '5 seconds'], [30, '30 seconds'], [60, '1 minute'], [600, '10 minutes'], [3600, '1 hour']]), (v) => ({ seconds: Number(v) })]],
      (x) => [cat.get(x.categoryId), x.private ? 'hidden' : '', x.slowmode ? `slow mode ${x.slowmode} s` : ''].filter(Boolean).join(', '));
  }
  async function recent() {
    const cid = S.cur.id, { changes } = await api('GET', `/communities/${cid}/bulk`);
    const undo = (x) => async () => { try { const r = await api('POST', `/communities/${cid}/bulk/${x.id}/undo`); toast(r.left.length ? `${r.done} put back. Left alone: ${names(r.left.slice(0, 3).map((y) => `${y.name} (${y.why})`), r.left.length)}` : `${r.done} put back`); } catch (e) { toast(e.message); } recent(); };
    await ask('Recent changes', [], { content: el('div', {}, el('p', { className: 'fine', textContent: 'Changes to many people or channels from the last 7 days. Undo leaves alone what somebody has changed since.' }), ...(changes.length ? changes.map((x) => el('div', { className: 'hrow' }, el('div', { className: 'htext' }, el('b', { textContent: x.label }), el('p', { textContent: names(x.names, x.count) }), el('small', { className: 'fine', textContent: `${x.by}, ${new Date(x.at).toLocaleString()}${x.undone ? ', undone' : ''}` })), x.canUndo ? btn('Undo', undo(x)) : null)) : [el('p', { textContent: 'Nothing yet.' })])) });
  }
  return { people, channels, recent };
}
