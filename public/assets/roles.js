// Roles in words: what each permission lets somebody do, the editor, and who has which role until when.
export const PERMISSIONS = [
  ['People', { timeout: ['Time people out', 'They cannot write or talk for a while'], kick: ['Remove people', 'They can come back with an invite'], ban: ['Ban people', 'And decide about appeals'], handle_reports: ['Handle reports', 'Sees reported messages and can delete them'], manage_invites: ['Invite people', 'Makes invite links'] }],
  ['Conversations', { delete_messages: ['Delete messages', 'Of other people, everywhere they can open'], pin: ['Pin messages', 'Keeps a message easy to find'], manage_threads: ['Look after threads', 'Archives them, keeps posts at the top, marks answers'], post_announcements: ['Post announcements', 'Writes in announcement channels'] }],
  ['The rune', { manage_channels: ['Manage channels', 'Makes and deletes them, and decides who can open them'], manage_events: ['Manage events', 'Plans, changes and calls them off'], manage_projects: ['Manage projects', 'Makes projects and looks after everybody\'s tasks'], manage_guides: ['Manage guides', 'Writes and changes every guide'], manage_emoji: ['Manage emoji', 'Adds and removes emoji and stickers'], manage_sounds: ['Manage sounds', 'Adds and removes sounds'] }],
  ['Trust', { view_audit: ['See the moderation log', 'Who did what, and when'], manage_roles: ['Give and change roles', 'Only below their own role, and only with permissions they have themselves'] }],
];
const WORDS = Object.assign({}, ...PERMISSIONS.map(([, x]) => x));
export const permission = (p) => WORDS[p]?.[0] ?? p.replaceAll('_', ' ');
const LONG = [[3600_000, 'For an hour'], [86_400_000, 'For a day'], [7 * 86_400_000, 'For a week'], [30 * 86_400_000, 'For 30 days'], [90 * 86_400_000, 'For 90 days']];
export function createRolesView(k) {
  const { S, api, el, btn, section, ask, toast, closeDlg, item } = k;
  const day = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), path = (id) => `/communities/${S.cur.id}/members/${id}/roles`;
  /** Makes or changes one role. `mayGrant`: the permissions this person can hand out. */
  async function edit(ro, mayGrant) {
    closeDlg(); const had = new Set(ro?.perms ?? []), checks = [];
    const box = (p, [name, about]) => { const input = el('input', { type: 'checkbox', name: 'perm_' + p, checked: had.has(p), disabled: !mayGrant.includes(p) && !had.has(p) }); checks.push([p, input]); return el('label', { className: 'chk' }, input, el('span', {}, el('b', { textContent: name }), el('small', { textContent: input.disabled ? 'You do not have this permission yourself' : about }))); };
    const pick = el('input', { type: 'checkbox', name: 'selfAssign', checked: !!ro?.selfAssign, onchange: () => sync() }), sets = PERMISSIONS.map(([title, list]) => el('fieldset', {}, el('legend', { textContent: title }), ...Object.entries(list).map(([p, x]) => box(p, x))));
    const sync = () => { for (const f of sets) f.disabled = pick.checked; };
    const v = await ask(ro ? 'Edit role' : 'New role', [{ name: 'name', label: 'Name', value: ro?.name ?? '', max: 32 }, { name: 'color', label: 'Colour', type: 'color', value: ro?.color || '#5b86ff' }, { name: 'icon', label: 'Icon (one emoji, shown by their name)', value: ro?.icon ?? '', max: 16, required: false }], { ok: 'Save', onOpen: sync, content: el('div', { className: 'roleedit' },
      el('label', { className: 'chk' }, pick, el('span', {}, el('b', { textContent: 'Members can pick this role themselves' }), el('small', { textContent: 'When they join, or later from the menu of the rune. Such a role cannot allow anything.' }))), el('p', { className: 'fine', textContent: 'What people with this role may do. Owners and admins may always do everything.' }), ...sets) });
    if (!v) return false; const self = pick.checked;
    try { const body = { name: v.name, color: v.color, icon: v.icon.trim(), selfAssign: self, perms: self ? [] : checks.filter(([, x]) => x.checked).map(([p]) => p) }; await (ro ? api('PATCH', `/roles/${ro.id}`, body) : api('POST', `/communities/${S.cur.id}/roles`, body)); toast('Saved'); } catch (e) { toast(e.message); } return true;
  }
  /** The part of the rune settings about roles. */
  async function manage(again) {
    const c = S.cur, { roles, mayGrant } = await api('GET', `/communities/${c.id}/roles`), redo = (f) => async () => { try { await f(); } catch (e) { toast(e.message); } again(); };
    const move = (i, step) => redo(async () => { const ids = roles.map((r) => r.id), [x] = ids.splice(i, 1); ids.splice(i + step, 0, x); await api('PUT', `/communities/${c.id}/role-order`, { ids }); });
    return [section(`Roles (${roles.length}/25)`), el('p', { className: 'fine', textContent: 'From highest to lowest. People can only act on those whose highest role is below their own. Give roles from somebody\'s profile.' }),
      ...roles.map((ro, i) => { const dot = el('i', { className: 'roledot' }); if (ro.color) dot.style.setProperty('background', ro.color); return item(el('span', {}, dot, ' ' + (ro.icon ? ro.icon + ' ' : '') + ro.name, ro.selfAssign ? el('span', { className: 'rtag', textContent: 'members pick' }) : null, ro.perms.length ? el('small', { className: 'roleperms', textContent: ro.perms.map(permission).join(', ') }) : null),
        ro.mayChange && i > 0 && roles[i - 1].mayChange && btn('Move up', move(i, -1)), ro.mayChange && i < roles.length - 1 && btn('Move down', move(i, 1)), ro.mayChange && btn('Edit', () => edit(ro, mayGrant)), ro.mayChange && btn('Delete', async () => { closeDlg(); if (await ask(`Delete the role ${ro.name}?`, [], { needsOk: true, ok: 'Delete role', cancel: 'Keep it', content: el('p', { textContent: 'Everybody who has it loses what it allows, and channels only it could open.' }) })) try { await api('DELETE', `/roles/${ro.id}`); toast('Role deleted'); } catch (e) { toast(e.message); } }, 'danger')); }),
      btn('New role', () => edit(null, mayGrant)), k.hasPerm('manage_channels') ? btn('View as…', () => { closeDlg(); k.access('viewAs').catch((e) => toast(e.message)); }) : null];
  }
  /** Gives and takes roles of one person, for good or until a time. */
  async function give(u) {
    let roles, has; try { [{ roles }, { roles: has }] = await Promise.all([api('GET', `/communities/${S.cur.id}/roles`), api('GET', path(u.id))]); } catch (e) { return toast(e.message); }
    if (!roles.length) return toast('Make a role first, in the rune settings'); const now = new Map(has.map((x) => [x.id, x.until])), rows = [];
    const row = (ro) => { const until = now.get(ro.id), locked = !(now.has(ro.id) ? ro.mayChange : ro.mayGive), on = el('input', { type: 'checkbox', name: 'r_' + ro.id, checked: now.has(ro.id), disabled: locked, onchange: () => { how.hidden = !on.checked; } });
      const how = el('select', { 'aria-label': 'How long: ' + ro.name, hidden: !on.checked, disabled: locked || !ro.mayGive }, ...(until ? [el('option', { value: 'keep', textContent: 'Until ' + day(until) })] : []), el('option', { value: '', textContent: 'Until somebody takes it away' }), ...LONG.map(([ms, text]) => el('option', { value: String(ms), textContent: text }))); rows.push({ ro, on, how });
      return el('div', { className: 'giverole' }, el('label', { className: 'chk' }, on, el('span', {}, el('b', { textContent: (ro.icon ? ro.icon + ' ' : '') + ro.name }), locked ? el('small', { textContent: 'Above your own role, or allows more than you may' }) : null)), how); };
    const v = await ask('Roles: ' + u.username, [], { ok: 'Save', needsOk: true, content: el('fieldset', { className: 'roleedit' }, el('legend', { className: 'sr', textContent: 'Roles' }), ...roles.map(row)) }); if (!v) return;
    const chosen = rows.filter((x) => x.on.checked), until = Object.fromEntries(chosen.filter((x) => x.how.value !== 'keep' && !x.how.disabled).map((x) => [x.ro.id, x.how.value ? Date.now() + Number(x.how.value) : null]));
    try { await api('PUT', path(u.id), { roles: chosen.map((x) => x.ro.id), until }); k.refreshMembers(); toast('Roles updated'); } catch (e) { toast(e.message); }
  }
  return { edit, manage, give };
}
