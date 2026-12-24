// Who can open what, and why. The server works it out with the rule it enforces; this only puts it into words.
export function createAccess(k) {
  const { S, api, el, btn, section, ask, toast, closeDlg } = k;
  const via = (a) => (a.via ? ` (from #${a.via})` : ''), REASON = { admin: () => 'admins and the owner always can', open: () => 'open to everybody here', everyone: (a) => (a.ok ? 'allowed for @everyone' : 'denied for @everyone'), role: (a) => (a.ok ? `allowed by the role ${a.role}` : `denied by the role ${a.role}`), member: (a) => (a.ok ? 'allowed for them personally' : 'denied for them personally'), archived: () => 'archived', announce: () => 'only people who may post announcements', outside: () => 'not a member' };
  const say = (a) => (REASON[a.why]?.(a) ?? a.why) + via(a), sign = (a, yes, no) => el('span', { className: 'can ' + (a.ok ? 'yes' : 'no'), textContent: a.ok ? yes : no });
  const line = (name, x, age) => el('li', {}, el('b', { textContent: name }), sign(x.view, 'Can open', 'Cannot open'), x.view.ok ? sign(x.send, 'Can write', 'Cannot write') : null, el('small', { className: 'fine', textContent: [say(x.view), x.view.ok && x.send.why !== x.view.why ? 'writing: ' + say(x.send) : null, age ? 'age-restricted: people under 18 never can, whatever this says' : null].filter(Boolean).join('; ') }));
  const PERM = { manage_threads: 'look after threads', pin: 'pin messages', delete_messages: 'delete messages', timeout: 'time people out', kick: 'remove people', manage_channels: 'manage channels', manage_events: 'manage events', view_audit: 'see the audit log', manage_sounds: 'manage sounds', post_announcements: 'post announcements', manage_guides: 'manage guides' };
  const SEALED = 'This rune is encrypted, and a hidden channel has keys of its own: only the devices of people who can open it get them. Somebody who is let in later reads what is sent from then on. Messages from before the channel had its own keys stay under the keys of the rune, held back by the server.';

  /** The whole rune through the eyes of a role or a member. Nothing is done in their name; it only lists. */
  async function viewAs() {
    const c = S.cur, [{ roles }, members] = await Promise.all([api('GET', `/communities/${c.id}/roles`), k.members(c.id)]), out = el('div', { 'aria-live': 'polite' });
    const who = el('select', { 'aria-label': 'View as', onchange: () => fill() }, el('option', { value: 'roles=', textContent: 'A new member without roles' }), el('optgroup', { label: 'Somebody with the role' }, ...roles.map((r) => el('option', { value: 'roles=' + r.id, textContent: r.name }))), el('optgroup', { label: 'A member' }, ...members.map((m) => el('option', { value: 'member=' + m.id, textContent: m.username }))));
    async function fill() { let d; const at = who.value; try { d = await api('GET', `/communities/${c.id}/access?${at}`); } catch (e) { return toast(e.message); } if (at !== who.value) return;
      const open = d.channels.filter((x) => x.view.ok), shut = d.channels.filter((x) => !x.view.ok), list = (l) => el('ul', { className: 'access' }, ...l.map((x) => line('#' + x.name, x, x.ageRestricted)));
      out.replaceChildren(el('p', {}, d.rank === 'member' ? (d.roles.length ? 'Roles: ' + d.roles.map((r) => r.name).join(', ') + '. ' : 'No roles. ') : `This is the ${d.rank}: every channel and every permission. `, d.perms.length ? 'May ' + d.perms.map((p) => PERM[p] ?? p).join(', ') + '.' : 'No special permissions.'), section(`Can open (${open.length})`), list(open), ...(shut.length ? [section(`Cannot open (${shut.length})`), list(shut)] : []), d.encrypted ? el('p', { className: 'fine', textContent: SEALED }) : ''); }
    await ask('View as', [], { content: el('div', {}, el('p', { className: 'fine', textContent: 'See which channels somebody can open, and which role or rule decides it. You stay yourself: nothing is opened or sent in their name.' }), who, out), onOpen: fill });
  }
  async function whoCan(ch) {
    let d; try { d = await api('GET', `/channels/${ch.id}/access`); } catch (e) { return toast(e.message); }
    await ask('Who can open #' + ch.name, [], { content: el('div', {}, el('p', { textContent: `${d.canView} of ${d.total} members can open it, ${d.canSend} can write.${d.checked < d.total ? ` Only the first ${d.checked} were checked.` : ''}` }), d.ageRestricted ? el('p', { textContent: 'It is age-restricted: people under 18 never can. You are not told who they are.' }) : null, el('ul', { className: 'access' }, ...d.people.map((p) => line(p.username, p))), d.canView > d.people.length ? el('p', { className: 'fine', textContent: `and ${d.canView - d.people.length} more` }) : null, d.encrypted ? el('p', { className: 'fine', textContent: SEALED }) : null) });
  }
  /** Says what a change will do before it is saved. True when it may go ahead. */
  async function confirmChange(ch, overrides) {
    const d = await api('POST', `/channels/${ch.id}/access/preview`, { overrides }), names = (x) => x.names.join(', ') + (x.count > x.names.length ? ` and ${x.count - x.names.length} more` : ''), rows = [['loseView', 'can no longer open it'], ['gainView', S.cur?.e2ee ? 'can now open it and read what is sent from now on' : 'can now open it, older messages included'], ['loseSend', 'can no longer write'], ['gainSend', 'can now write']].filter(([key]) => d[key].count);
    if (!rows.length) return true;
    return !!await ask('Change who can use #' + ch.name + '?', [], { ok: 'Change it', needsOk: true, cancel: 'Go back', content: el('div', {}, el('ul', {}, ...rows.map(([key, text]) => el('li', {}, el('b', { textContent: `${d[key].count} ${d[key].count === 1 ? 'person' : 'people'} ${text}: ` }), names(d[key])))), el('p', { className: 'fine', textContent: `Afterwards ${d.canView} ${d.canView === 1 ? 'person' : 'people'} can open it.` })) });
  }
  return { viewAs, whoCan, confirmChange };
}
