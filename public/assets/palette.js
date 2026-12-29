// Ctrl/Cmd + K: one box for every place and every action, and the list of keyboard shortcuts, which people can change.
const TOUCH = () => matchMedia('(pointer:coarse)').matches;
const MAC = /Mac|iPhone|iPad/.test(navigator.platform), NAMES = { mod: MAC ? '⌘' : 'Ctrl', alt: MAC ? '⌥' : 'Alt', shift: MAC ? '⇧' : 'Shift', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', escape: 'Esc', ' ': 'Space' };
export const spoken = (combo) => (combo ? combo.split('+').map((x) => NAMES[x] ?? (x.length === 1 ? x.toUpperCase() : x[0].toUpperCase() + x.slice(1))).join(MAC ? ' ' : ' + ') : 'none');
/** How well a name fits what was typed: the start of the name, then the start of a word, then anywhere, then the letters in order. 0 is no fit. */
export function fit(text, q) {
  const t = text.toLowerCase(); if (!q) return 1; if (t === q) return 100; if (t.startsWith(q)) return 80; if (new RegExp('(^|[^\\p{L}\\p{N}])' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u').test(t)) return 60; if (t.includes(q)) return 40;
  if (q.length < 2) return 0; let at = -1, gaps = 0; for (const ch of q) { const i = t.indexOf(ch, at + 1); if (i < 0) return 0; if (at >= 0) gaps += i - at - 1; at = i; } return gaps > 2 * q.length ? 0 : Math.max(1, 25 - gaps);
}
const RESERVED = ['mod+w', 'mod+t', 'mod+n', 'mod+q', 'mod+r', 'mod+l', 'mod+c', 'mod+v', 'mod+x', 'mod+a', 'mod+z', 'mod+b', 'mod+i'], FIXED = [['Esc', 'Close, cancel a reply, or jump to the newest message'], ['Any letter', 'Start writing a message'], ['Ctrl/Cmd + B or I', 'Bold or italic'], ['Up', 'Edit your last message'], ['Shift + click', 'Pick several emoji']];

export function createPalette(k) {
  const { S, api, el, btn, ask, toast, closeDlg, prefs, savePrefs, keys } = k, press = (id) => () => document.getElementById(id).click(), here = () => S.mode === 'community' && !!S.cur, there = (id) => () => { const b = document.getElementById(id); return !!b && !b.hidden && !b.closest('[hidden]'); };
  const chats = () => (S.mode === 'dm' ? S.dms.map((d) => ({ id: d.channelId, unread: d.unread, go: () => k.openDm(d) })) : (S.cur?.channels ?? []).filter((c) => c.kind === 'text').map((c) => ({ id: c.id, unread: c.unread, go: () => k.enter(c) })));
  const step = (by, fresh) => () => { const l = chats(), n = l.length, i = l.findIndex((x) => x.id === S.chan?.id); for (let j = 1; j <= n; j++) { const at = i + by * j; if (!fresh && (at < 0 || at >= n || j > 1)) return; const x = l[((at % n) + n) % n]; if (!fresh || (x.unread && !k.isMuted(x.id))) return void x.go(); } if (fresh) toast('Nothing new here'); };
  const presence = (mode, name) => async () => { try { await api('PUT', '/me/presence', { mode }); S.me.presence = mode; k.drawMembers(); toast('You are now ' + name); } catch (e) { toast(e.message); } };
  const place = (id) => places().find((p) => p.id === id);
  /** id, name, what it does, other words to find it by, and when it is there. */
  const ACTIONS = [
    ['switch', 'Go to anything', () => open()], ['shortcuts', 'Keyboard shortcuts', () => shortcuts(), 'keys help'], ['search', 'Search messages', () => document.querySelector('#search').focus()],
    ['back', 'Back to the last chat', () => { const p = k.visited().filter((id) => id !== S.chan?.id).map(place).find(Boolean); p ? p.go() : toast('No other chat yet'); }, 'previous recent'],
    ['prev', 'Previous channel', step(-1)], ['next', 'Next channel', step(1)], ['prevUnread', 'Previous unread channel', step(-1, true)], ['nextUnread', 'Next unread channel', step(1, true)],
    ['home', 'Open Home', press('inbox'), 'inbox mentions saved'], ['events', 'Open events', press('eventsbtn'), 'calendar', there('eventsbtn')], ['library', 'Open the library', () => k.library(), 'files links pictures pinned media', () => here() || !!S.chan?.dmId], ['projects', 'Open projects', () => k.projects(), 'tasks board todo', here], ['guides', 'Open guides', press('guidesbtn'), 'wiki', there('guidesbtn')], ['friends', 'Friends', () => k.friends(), 'add people'], ['settings', 'Settings', press('settings'), 'preferences account notifications devices'],
    ['newrune', 'Create a rune', () => k.newRune(), 'server community'], ['invite', 'Invite people here', () => k.invite(), 'link', () => here() && k.hasPerm('manage_invites')], ['manage', 'Rune settings', press('manage'), 'roles moderation', here], ['newchannel', 'New channel or message', press('newChannel'), 'create', there('newChannel')], ['people', 'People and safety codes', press('people'), 'members devices', there('people')], ['pins', 'Pinned messages', press('pinsbtn'), '', there('pinsbtn')], ['channel', 'Channel settings', press('chanset'), 'permissions topic', there('chanset')],
    ['read', 'Mark this rune as read', async () => { try { for (const ch of S.cur.channels.filter((x) => x.unread)) await api('POST', `/channels/${ch.id}/read`, {}); await k.refresh(); } catch (e) { toast(e.message); } }, 'clear unread', here], ['members', 'Show or hide the member list', press('togglemembers'), '', there('togglemembers')],
    ['mute', 'Mute or unmute your microphone', press('umute'), 'mic voice call'], ['deafen', 'Deafen or undeafen', press('udeaf'), 'sound voice call'], ['leave', 'Leave the call', press('vleave'), 'hang up voice', () => !!S.voice],
    ['online', 'Set yourself online', presence('online', 'online'), 'status presence'], ['idle', 'Set yourself idle', presence('idle', 'idle'), 'status away'], ['dnd', 'Do not disturb', presence('dnd', 'on do not disturb'), 'status quiet'], ['invisible', 'Go invisible', presence('invisible', 'invisible'), 'status offline hide'],
    ...k.themes.map(([id, name]) => ['theme-' + id, 'Theme: ' + name, () => { prefs.theme = id; savePrefs(); }, 'colour color dark light look']),
  ].map(([id, name, run, words = '', when]) => ({ id, name, run, words, when }));
  const places = (sending) => [
    ...S.communities.flatMap((c) => c.channels.filter((ch) => (sending ? ch.kind !== 'voice' && ch.kind !== 'stage' && ch.kind !== 'forum' && ch.canSend !== false : true)).map((ch) => ({ id: ch.id, encrypted: c.e2ee, name: ch.name, label: (['voice', 'stage'].includes(ch.kind) ? '🔊 ' : '# ') + ch.name, sub: c.name, unread: k.isMuted(ch.id) ? 0 : ch.unread, loud: ch.mentions, go: () => (['voice', 'stage'].includes(ch.kind) || (S.cur?.id === c.id && S.mode === 'community') ? k.enter(ch) : k.pick(c.id, ch.id)) }))),
    ...(sending ? [] : S.communities).map((c) => ({ id: c.id, name: c.name, label: c.name, sub: 'Rune', go: () => k.pick(c.id) })),
    ...S.dms.map((d) => ({ id: d.channelId, encrypted: d.e2ee, name: k.dmName(d), label: (d.kind === 'group' ? '👥 ' : '@ ') + k.dmName(d), sub: 'Direct message', unread: d.unread, loud: d.unread, go: () => k.openDm(d) }))];

  function find(raw, all, acts) {
    const only = raw.startsWith('>'), q = raw.replace(/^>/, '').trim().toLowerCase(), last = new Map(k.visited().map((id, i) => [id, i]));
    const fresh = (p) => (p.loud ? 30 : p.unread ? 20 : 0) + (last.has(p.id) ? 10 - Math.min(9, last.get(p.id)) : 0);
    // "general lantern" finds #general in Lantern Club: every word has to fit the name or the rune
    const words = q.split(/\s+/).filter(Boolean), score = (name, more) => { const whole = fit(name, q); if (whole) return whole; let sum = 0; for (const w of words) { const s = Math.max(fit(name, w), fit(more, w) >= 40 ? 30 : 0); if (!s) return 0; sum += s; } return words.length ? Math.min(55, sum / words.length) : 0; };
    const spots = only ? [] : all.map((p) => [q ? score(p.name, p.sub) : p.id === S.chan?.id ? 0 : fresh(p), p]).filter(([s]) => s > 0).map(([s, p]) => [s + (q ? fresh(p) / 3 : 0), p]);
    const doing = acts.map((a) => [q ? score(a.label, a.words) * 0.9 : only ? 1 : 0, a]).filter(([s]) => s > 0); const out = [...spots, ...doing].sort((a, b) => b[0] - a[0]).map((x) => x[1]).slice(0, only ? 40 : 12);
    return out.length || q ? out : [...all.slice(0, 8), ...acts.slice(0, 4)];
  }
  async function open(opts = {}) {
    if (document.querySelector('#dlg').open || !S.me) return; const all = places(!!opts.onPick), acts = opts.onPick ? [] : ACTIONS.filter((a) => a.id !== 'switch' && !(a.id === 'shortcuts' && TOUCH()) && (a.when?.() ?? true)).map((a) => ({ label: a.name, words: a.words, sub: keys()[a.id] && !TOUCH() ? spoken(keys()[a.id]) : 'Action', go: a.run }));
    const list = el('div', { className: 'qs', id: 'qslist', role: 'listbox', 'aria-label': 'Results' }), input = el('input', { type: 'search', placeholder: opts.onPick ? 'Channel, rune or person' : 'Channel, rune, person or action', 'aria-label': 'Jump to', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'qslist', 'aria-autocomplete': 'list', maxlength: 60, autocomplete: 'off' }); let sel = 0, shown = [];
    const go = (t) => { closeDlg(); setTimeout(() => (opts.onPick ? opts.onPick(t) : t.go()), 0); };
    const mark = () => { for (const [i, b] of [...list.querySelectorAll('.qsi')].entries()) { b.classList.toggle('sel', i === sel); b.setAttribute('aria-selected', String(i === sel)); if (i === sel) { input.setAttribute('aria-activedescendant', b.id); b.scrollIntoView({ block: 'nearest' }); } } };
    const draw = () => { shown = find(input.value, all, acts); sel = Math.min(sel, Math.max(0, shown.length - 1)); list.replaceChildren(...(shown.length ? shown.map((t, i) => el('button', { type: 'button', className: 'qsi', id: 'qs' + i, role: 'option', tabIndex: -1, onclick: () => go(t) }, el('b', { textContent: t.label }), el('small', { textContent: t.unread ? `${t.sub}, ${t.unread} new` : t.sub }))) : [el('div', { role: 'option', 'aria-disabled': 'true', className: 'qsnone', textContent: 'Nothing matches. Try part of a name, or > for actions.' })])); if (shown.length) mark(); else input.removeAttribute('aria-activedescendant'); };
    input.oninput = () => { sel = 0; draw(); };
    input.onkeydown = (e) => { const n = shown.length; if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; mark(); } else if (e.key === 'Enter') { e.preventDefault(); if (shown[sel]) go(shown[sel]); } };
    draw(); ask(opts.title ?? 'Go to', [], { content: el('div', {}, input, list, opts.onPick ? null : el('p', { className: 'fine', textContent: 'Type > to see actions only.' })), onOpen: () => input.focus() });
  }

  // ---------- shortcuts ----------
  async function shortcuts(all = false) {
    if (document.querySelector('#dlg').open) closeDlg(); const box = el('div'), said = el('p', { role: 'status', className: 'fine' });
    const set = (id, combo) => { prefs.keys = { ...prefs.keys, [id]: combo }; savePrefs(); };
    const learn = (a) => (e) => { // press the new keys; Esc keeps the old ones, Backspace removes them
      const b = e.currentTarget; b.textContent = 'Press keys…'; said.textContent = `New keys for "${a.name}". Escape keeps the old ones, Backspace removes them.`;
      const done = (text) => { removeEventListener('keydown', hear, true); b.removeEventListener('blur', off); said.textContent = text; draw(); box.querySelector(`[data-key="${a.id}"]`)?.focus(); }, off = () => done('');
      const hear = (ev) => { ev.preventDefault(); ev.stopImmediatePropagation(); if (['Control', 'Meta', 'Alt', 'Shift'].includes(ev.key)) return; if (ev.key === 'Escape') return done('Kept as it was.'); if (ev.key === 'Backspace' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { set(a.id, ''); return done(`"${a.name}" has no keys now.`); }
        const c = k.comboOf(ev), taken = ACTIONS.find((x) => x.id !== a.id && keys()[x.id] === c); if (!/^(mod|alt)\+|^f\d+$/.test(c)) return void (said.textContent = `Use ${NAMES.mod}, ${NAMES.alt} or a function key, so that writing still works.`); if (RESERVED.includes(c)) return void (said.textContent = `${spoken(c)} belongs to the browser or to writing. Choose others.`);
        if (taken) set(taken.id, ''); set(a.id, c); done(`${spoken(c)} now does "${a.name}".` + (taken ? ` "${taken.name}" has no keys any more.` : '')); };
      addEventListener('keydown', hear, true); b.addEventListener('blur', off);
    };
    const draw = () => { const now = keys(), list = ACTIONS.filter((a) => all || now[a.id] || a.id in (prefs.keys ?? {}));
      box.replaceChildren(el('dl', { className: 'keys' }, ...list.flatMap((a) => [el('dt', {}, el('button', { type: 'button', className: 'ghost keyset', 'data-key': a.id, 'aria-label': `${now[a.id] ? spoken(now[a.id]) : 'Set keys'}: ${a.name}`, onclick: learn(a) }, now[a.id] ? el('kbd', { textContent: spoken(now[a.id]) }) : 'Set keys')), el('dd', { textContent: a.name })]), ...FIXED.flatMap(([c, d]) => [el('dt', {}, el('kbd', { textContent: c })), el('dd', { textContent: d })])),
        el('div', { className: 'row' }, all ? null : btn('Show all actions', () => { all = true; draw(); }), Object.keys(prefs.keys ?? {}).length ? btn('Back to the usual keys', () => { delete prefs.keys; savePrefs(); said.textContent = 'All shortcuts are as they were.'; draw(); }) : null)); };
    draw(); await ask('Keyboard shortcuts', [], { content: el('div', {}, el('p', { className: 'fine', textContent: 'Press a shortcut to change it. Your choice stays on this device.' }), said, box) });
  }
  return { open, shortcuts, run: (id) => ACTIONS.find((a) => a.id === id)?.run() };
}
