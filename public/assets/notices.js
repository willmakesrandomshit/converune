// Notifications in one place (what may alert you, rune by rune and channel by channel) and the devices that are signed in.
export function createNotices(k) {
  const { S, api, el, btn, section, ask, toast, closeDlg, prefs, savePrefs, item } = k, LEVELS = [['', 'Use my default'], ['all', 'Every message'], ['mentions', 'Mentions only'], ['none', 'Nothing']];
  /** "Chrome on Windows" instead of the whole line a browser sends. */
  function device(ua = '') {
    const has = (re) => re.test(ua), app = has(/Edg\//) ? 'Edge' : has(/OPR\//) ? 'Opera' : has(/Firefox\/|FxiOS/) ? 'Firefox' : has(/Chrome\/|CriOS/) ? 'Chrome' : has(/Safari\//) ? 'Safari' : '', on = has(/iPhone/) ? 'iPhone' : has(/iPad/) ? 'iPad' : has(/Android/) ? 'Android' : has(/Windows/) ? 'Windows' : has(/Macintosh|Mac OS/) ? 'Mac' : has(/CrOS/) ? 'Chromebook' : has(/Linux/) ? 'Linux' : '';
    return app && on ? `${app} on ${on}` : app || on || ua.slice(0, 60) || 'Unknown device';
  }
  const arrived = (ua) => toast(`Your account was just opened on another device: ${device(ua)}. If that was not you, sign it out in Settings and change your password`, 15_000);
  /** Fills `box` with the devices that are signed in. */
  async function devices(box) {
    let sessions; try { ({ sessions } = await api('GET', '/sessions')); } catch (e) { return void box.replaceChildren(el('p', { className: 'fine', textContent: e.message })); } const again = () => devices(box), day = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
    box.replaceChildren(...sessions.sort((a, b) => b.current - a.current || (b.seen_on ?? b.created_at) - (a.seen_on ?? a.created_at)).map((s) => item(el('span', {}, el('b', { textContent: s.name ?? device(s.user_agent ?? '') }), el('small', { className: 'fine', textContent: ' ' + [s.current ? 'this device' : '', s.name ? device(s.user_agent ?? '') : '', 'signed in ' + day(s.created_at), s.seen_on ? 'last used ' + day(s.seen_on) : '', s.push ? 'gets push notifications' : ''].filter(Boolean).join(', ') })),
      btn('Rename', async (e) => { const b = e.currentTarget, field = el('input', { 'aria-label': 'Name of this device', value: s.name ?? '', maxLength: 40, placeholder: 'Kitchen tablet' }), save = async () => { try { await api('PATCH', '/sessions/' + s.id, { name: field.value }); again(); } catch (x) { toast(x.message); } }; field.onkeydown = (x) => { if (x.key === 'Enter') { x.preventDefault(); save(); } }; b.replaceWith(field, btn('Save', save)); field.focus(); }),
      s.current ? null : btn('Sign out', async () => { try { await api('DELETE', '/sessions/' + s.id); } catch (e) { toast(e.message); } again(); }))),
    ...(sessions.length > 1 ? [btn('Sign out every other device', async (e) => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = `Really sign out ${sessions.length - 1}? Press again`; return; } try { const r = await api('DELETE', '/sessions'); toast(`Signed out ${r.signedOut}`); } catch (x) { toast(x.message); } again(); }, 'danger')] : []),
      el('p', { className: 'fine', textContent: 'Only the day a device was last used is kept, never the time, the place or an IP address.' }));
  }
  async function test() {
    if ('Notification' in window && Notification.permission === 'denied') return toast('This browser blocks notifications from Converune. Allow them in its site settings first', 7000);
    try { await api('POST', '/push/test'); toast('Sent. It should arrive within a few seconds. Nothing? Check that this device allows notifications from your browser', 8000); } catch (e) { toast(e.message[0].toUpperCase() + e.message.slice(1), 7000); }
  }
  const setIn = (key, id, value) => { prefs[key] = { ...prefs[key] }; if (value) prefs[key][id] = value; else delete prefs[key][id]; savePrefs(); k.redraw(); };
  const pickLevel = (label, value, change) => { const s = el('select', { 'aria-label': label, onchange: (e) => change(e.target.value) }, ...LEVELS.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = value ?? ''; return s; };
  /** Everything that differs from the default. With `only`, for one rune. */
  async function show(only) {
    const box = el('div', {});
    const draw = () => {
      const runes = S.communities.filter((c) => !only || c.id === only), chans = [...runes.flatMap((c) => c.channels.map((ch) => [ch.id, (only ? '' : c.name + ', ') + '#' + ch.name])), ...(only ? [] : S.dms.map((d) => [d.channelId, k.dmName(d)]))], odd = chans.filter(([id]) => prefs.chanNotify?.[id] || prefs.muted.includes(id) || k.isSnoozed(id));
      box.replaceChildren(
        ...(only ? [] : [el('label', {}, 'Tell me about these words too, separated by commas', el('input', { value: prefs.words ?? '', maxLength: 500, placeholder: 'fern, night walk', onchange: (e) => { prefs.words = e.target.value; savePrefs(); toast('Saved on this device'); } })), el('p', { className: 'fine', textContent: 'A message with one of these counts as a mention while Converune is open. The words stay on this device, so this also works in encrypted chats, but not when the app is closed.' }), section('Runes')]),
        ...runes.map((c) => el('fieldset', { className: 'roleedit' }, el('legend', { textContent: c.name }), el('label', {}, 'Alert me for', pickLevel('Alert me in ' + c.name + ' for', prefs.runeNotify?.[c.id], (v) => setIn('runeNotify', c.id, v))),
          el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: !!prefs.calm?.includes(c.id), onchange: (e) => { prefs.calm = e.target.checked ? [...prefs.calm ?? [], c.id] : prefs.calm.filter((x) => x !== c.id); savePrefs(); } }), ' @everyone and @here are not for me'),
          el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: !!k.recalled('muted', c.id), onchange: (e) => { k.setMuted(c.id, e.target.checked); k.redraw(); } }), ' Mute this rune'))),
        section('Channels and people with a setting of their own'),
        ...(odd.length ? odd.map(([id, name]) => item(el('span', {}, el('b', { textContent: name }), el('small', { className: 'fine', textContent: ' ' + [prefs.muted.includes(id) ? 'muted' : '', k.isSnoozed(id) ? 'quiet until ' + new Date(prefs.snoozed[id]).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : '', LEVELS.find(([v]) => v && v === prefs.chanNotify?.[id])?.[1].toLowerCase()].filter(Boolean).join(', ') })), btn('Clear', () => { prefs.muted = prefs.muted.filter((x) => x !== id); prefs.snoozed = { ...prefs.snoozed }; delete prefs.snoozed[id]; setIn('chanNotify', id, ''); draw(); }))) : [el('p', { className: 'fine', textContent: 'None. Press and hold a channel, or right-click it, to mute or snooze it.' })]),
        el('p', { className: 'fine', textContent: 'These choices are kept on this device. If push is on, the server also keeps them for this device, so that it knows when to stay quiet.' }));
    };
    draw(); await ask(only ? 'Notifications in ' + (S.communities.find((c) => c.id === only)?.name ?? 'this rune') : 'Notifications', [], { content: box });
  }
  return { arrived, devices, test, show, device };
}
