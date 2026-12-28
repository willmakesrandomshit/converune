// Platform admin console. Uses the signed-in session token from the app and the existing /admin and /reports APIs.
// All server text is inserted with textContent, never as HTML.
const BASE = document.querySelector('meta[name=base]').content;
const $ = (s) => document.querySelector(s);
import { carry } from './carry.js';
await carry();
const token = localStorage.getItem('cc_token');
const say = (t) => { $('#msg').textContent = t; };

async function api(method, path, body) {
  const r = await fetch(BASE + '/api' + path, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d;
}
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const when = (t) => t ? new Date(t).toLocaleDateString() : '';

async function loadStats() {
  const s = await api('GET', '/admin/stats'); const dl = $('#stats'); dl.replaceChildren();
  for (const [k, v] of [['Users', s.users], ['Runes', s.communities], ['Messages', s.messages], ['Online', s.online], ['Sockets', s.sockets]])
    dl.append(el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: String(v) })));
}
const size = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB';
async function loadServer() {
  const s = await api('GET', '/admin/capabilities'), WORD = { on: 'On', off: 'Off', warn: 'Look at this' };
  $('#canstate').textContent = (s.ready.length ? 'Not working: ' + s.ready.join(', ') + '. ' : 'Everything works. ') + `${s.storage.files} uploaded files, ${size(s.storage.bytes)}.` + (s.storage.free === null ? '' : ` ${size(s.storage.free)} free.`);
  $('#can').replaceChildren(...s.items.map((x) => el('li', { className: 'can ' + x.state }, el('b', { textContent: x.name }), el('span', { className: 'state', textContent: WORD[x.state] }), el('span', { className: 'meta', textContent: x.about }))));
}
async function loadReports() {
  const { reports } = await api('GET', '/admin/reports'); const ul = $('#reports'); ul.replaceChildren();
  $('#noreports').hidden = reports.length > 0; $('#childhelp').hidden = !reports.some((r) => r.kind === 'child');
  for (const r of reports) {
    const act = async (action) => { try { await api('POST', `/reports/${r.id}/resolve`, { action }); say(action === 'delete' ? 'Message deleted, report resolved.' : 'Report dismissed.'); loadReports(); } catch (e) { say(e.message); } };
    const child = r.kind === 'child', person = r.message_id.startsWith('user:');
    ul.append(el('li', { className: 'report' + (child ? ' child' : '') },
      el('div', { className: 'meta', textContent: `${child ? 'CHILD SAFETY. ' : ''}About ${r.author ?? 'a deleted account'}${r.suspended ? ' (suspended)' : r.held ? ' (cannot start new chats)' : ''}. Reported ${when(r.created_at)}: ${r.reason}` }),
      el('div', { className: 'snap', textContent: person ? 'About the person, not one message.' : r.snapshot || '(no text)' }),
      el('div', { className: 'row' }, ...(r.author && !r.suspended ? [el('button', { className: 'danger', textContent: 'Suspend ' + r.author, onclick: async () => { if (!confirm(`Suspend ${r.author}? They are signed out everywhere.`)) return; try { await api('POST', `/admin/users/${encodeURIComponent(r.author)}/suspend`, { suspended: true }); say(r.author + ' suspended.'); loadReports(); } catch (e) { say(e.message); } } })] : []), ...(person ? [] : [el('button', { className: 'danger', textContent: 'Delete message', onclick: () => { if (!child || confirm('Have you told the police or a hotline? Deleting removes the message and its files for good.')) act('delete'); } })]), el('button', { className: 'ghost', textContent: child ? 'Close report' : 'Dismiss', onclick: () => { if (!child || confirm('Close this child safety report? Only do this once it has been dealt with.')) act('dismiss'); } }))));
  }
}
async function loadUsers(q = '') {
  const { users } = await api('GET', '/admin/users?q=' + encodeURIComponent(q)); const tb = $('#users tbody'); tb.replaceChildren();
  for (const u of users) {
    const btn = u.isAdmin ? el('span', { className: 'meta', textContent: 'admin' }) : el('button', { className: u.suspended ? 'ghost' : 'danger', textContent: u.suspended ? 'Unsuspend' : 'Suspend',
      onclick: async () => {
        if (!u.suspended && !confirm(`Suspend ${u.username}? They are signed out everywhere.`)) return;
        try { await api('POST', `/admin/users/${encodeURIComponent(u.username)}/suspend`, { suspended: !u.suspended }); say(`${u.username} ${u.suspended ? 'unsuspended' : 'suspended'}.`); loadUsers(q); } catch (e) { say(e.message); } } });
    tb.append(el('tr', {}, el('td', { textContent: u.username + (u.badges.length ? ' [' + u.badges.join(', ') + ']' : '') }), el('td', { textContent: when(u.createdAt) }), el('td', { textContent: u.suspended ? 'suspended' : 'active' }), el('td', {}, btn, ' ', el('button', { className: 'ghost', textContent: 'Badges', onclick: async () => { const b = (prompt(`Give ${u.username} a badge: verified, bughunter, contributor, og or staff. Put a minus in front to take it away.`) || '').trim().toLowerCase(); if (!b) return; try { await api('POST', `/admin/users/${encodeURIComponent(u.username)}/badges`, { badge: b.replace(/^-/, ''), on: b[0] !== '-' }); say(`${u.username}: saved.`); loadUsers(q); } catch (e) { say(e.message); } } }), ' ', el('button', { className: 'ghost', textContent: 'Ask age again', onclick: async () => { try { await api('POST', `/admin/users/${encodeURIComponent(u.username)}/ask-age`); say(`${u.username} will be asked for their age again.`); } catch (e) { say(e.message); } } }))));
  }
  if (!users.length) tb.append(el('tr', {}, el('td', { colSpan: 4, textContent: 'No matching users.' })));
}
async function loadBackup() {
  const { set, status: s } = await api('GET', '/admin/backup-password'), at = (t) => new Date(t).toLocaleString();
  const good = s?.lastGood ? 'Last good backup: ' + at(s.lastGood) + (s.ok ? ` (${s.message}, ${(s.bytes / 1e6).toFixed(1)} MB).` : '.') : 'No backup has been made yet.';
  $('#bkstate').textContent = !set ? 'Off. Choose a password to start daily backups.' : good + (s && !s.ok && set && s.message !== 'no backup password set yet' ? ` The last try failed on ${at(s.at)}: ${s.message}` : '');
  $('#bkform button').textContent = set ? 'Change password' : 'Save password';
}
$('#bkform').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target.elements, button = e.target.querySelector('button');
  if (f.a.value !== f.b.value) { $('#bkmsg').textContent = 'The two passwords are different.'; return; }
  button.disabled = true;
  try { await api('PUT', '/admin/backup-password', { password: f.a.value }); e.target.reset(); $('#bkmsg').textContent = 'Saved. The first backup with it starts within a minute; reload this page to check.'; await loadBackup(); } catch (x) { $('#bkmsg').textContent = x.message; }
  button.disabled = false;
});
async function loadWays() {
  const w = await api('GET', '/admin/signin'), off = (part, on) => { $(`[data-off=${part}]`).hidden = !on; };
  $('#mailstate').textContent = w.mail ? `On. Sends from ${w.mail.from} through ${w.mail.host}.` : 'Off. Nobody can reset a password by email yet.'; off('mail', !!w.mail);
  for (const p of ['google', 'discord']) { $(`#${p}state`).textContent = w[p] ? 'On.' : 'Off.'; $(`#${p}cb`).textContent = w.callbacks?.[p] ?? `${location.origin}${BASE}/api/auth/${p}/callback`; off(p, w[p]); }
}
for (const part of ['mail', 'google', 'discord']) {
  // The answer goes right under the button that was pressed: on a phone the end of the section is off the screen.
  const tell = (text, bad = false) => { const m = $(`#${part}msg`); m.textContent = text; m.classList.toggle('bad', bad); m.scrollIntoView({ block: 'nearest' }); };
  $(`#${part}form`).addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target, button = f.querySelector('button');
    const wrong = [...f.elements].find((x) => x.name && !x.checkValidity());
    if (wrong) { wrong.focus(); return tell(`${wrong.value ? 'Check' : 'Fill in'} "${wrong.labels[0].textContent.trim()}" first.`, true); }
    button.disabled = true; tell(part === 'mail' ? 'Sending a test message. This can take up to 30 seconds…' : 'Checking…');
    try { await api('PUT', '/admin/signin/' + part, { ...Object.fromEntries(new FormData(f)), origin: location.origin }); f.reset(); await loadWays(); tell(part === 'mail' ? 'Saved. The test message is on its way.' : 'Saved. It is on the sign-in screen now.'); } catch (x) { tell(x.message, true); }
    button.disabled = false;
  });
  $(`[data-off=${part}]`).addEventListener('click', async () => { if (!confirm('Turn this off? People who only use it to sign in will not get in until it is back.')) return; try { await api('DELETE', '/admin/signin/' + part); await loadWays(); tell('Turned off.'); } catch (x) { tell(x.message, true); } });
}
async function loadGif() {
  const g = await api('GET', '/admin/gif-key');
  $('#gifstate').textContent = g.set ? 'GIFs are on.' + (g.fixed ? ' The key is set in the server settings.' : '') : 'GIFs are off. Paste a GIPHY key to turn them on.';
  $('#gifform').hidden = g.fixed; $('#gifoff').hidden = !g.set || g.fixed;
}
$('#gifform').addEventListener('submit', async (e) => {
  e.preventDefault(); const input = e.target.elements.key, key = input.value.trim(), button = e.target.querySelector('button'); input.value = ''; button.disabled = true; $('#gifmsg').textContent = 'Checking with GIPHY…';
  try { await api('PUT', '/admin/gif-key', { key }); $('#gifmsg').textContent = 'Saved. GIFs are on; reload the app to see them.'; await loadGif(); } catch (x) { $('#gifmsg').textContent = x.message; }
  button.disabled = false;
});
$('#gifoff').addEventListener('click', async () => { try { await api('DELETE', '/admin/gif-key'); $('#gifmsg').textContent = 'Key removed.'; await loadGif(); } catch (x) { $('#gifmsg').textContent = x.message; } });
async function loadRunes() {
  const { requests, badged } = await api('GET', '/admin/community-badges'), say = (t) => { $('#runemsg').textContent = t; }; $('#norunes').hidden = requests.length > 0;
  $('#runes').replaceChildren(...requests.map((r) => { const what = r.kind === 'partner' ? 'become a partner' : 'be verified', note = el('input', { maxLength: 300, placeholder: 'A few words to them (optional)', ariaLabel: 'Note to the owner of ' + r.name });
    const decide = async (approve) => { if (approve && r.kind === 'verified' && !confirm(`Verify ${r.name}? Only if you found an invite to it on their own page.`)) return; try { await api('POST', '/admin/community-badges/requests/' + r.id, { approve, note: note.value }); say(`${r.name}: ${approve ? 'approved' : 'declined'}.`); loadRunes(); } catch (e) { say(e.message); } };
    return el('li', { className: 'report' }, el('div', {}, el('b', { textContent: r.name }), ` wants to ${what}`), el('div', { className: 'meta', textContent: `Owner ${r.owner}${r.ownerVerified ? ' (verified)' : ''}. ${r.members} members, made ${when(r.since)}, applied ${when(r.at)}.${r.encrypted ? ' End-to-end encrypted.' : ''}` }), r.description ? el('div', { className: 'meta', textContent: r.description }) : '',
      r.reports ? el('div', { className: 'warnline', textContent: `${r.reports} report${r.reports === 1 ? '' : 's'} from there. Look at that first.` }) : '', r.teen ? el('div', { className: 'warnline', textContent: 'The owner is under 18. Do not ask for anything personal.' }) : '',
      el('div', { className: 'snap', textContent: r.about }), el('ul', { className: 'links' }, ...r.links.map((l) => el('li', {}, el('a', { href: /^https:\/\//.test(l) ? l : '#', target: '_blank', rel: 'noopener noreferrer nofollow', textContent: l })))), note,
      el('div', { className: 'row' }, el('button', { textContent: 'Approve', onclick: () => decide(true) }), el('button', { className: 'ghost', textContent: 'Decline', onclick: () => decide(false) }))); }));
  $('#badged').replaceChildren(...badged.map((b) => el('li', {}, el('b', { textContent: b.name }), ` · ${b.badge === 'partner' ? 'Partner' : 'Verified'} · ${b.members} members · owner ${b.owner} `, el('button', { className: 'ghost', textContent: 'Take away', ariaLabel: 'Take the badge from ' + b.name, onclick: async () => { if (!confirm(`Take the badge from ${b.name}?`)) return; try { await api('POST', '/admin/community-badges', { communityId: b.id, badge: null }); say(`${b.name}: badge taken away.`); loadRunes(); } catch (e) { say(e.message); } } }))));
}
$('#runeform').addEventListener('submit', async (e) => { e.preventDefault(); const f = e.target; try { const d = await api('POST', '/admin/community-badges', Object.fromEntries(new FormData(f))); f.reset(); $('#runemsg').textContent = `${d.name} has its badge.`; loadRunes(); } catch (x) { $('#runemsg').textContent = x.message; } });
const KINDS = { creator: 'Makes videos, streams, music or art', community: 'Runs a rune', project: 'Project, team or business', known: 'People pretend to be them' };
async function loadVerify() {
  const { requests } = await api('GET', '/admin/verification'), ul = $('#verify'); ul.replaceChildren(); $('#noverify').hidden = requests.length > 0;
  for (const r of requests) {
    const note = el('input', { maxLength: 300, placeholder: 'A few words to them (optional)', ariaLabel: 'Note to ' + r.username }), decide = async (approve) => { if (approve && !confirm(`Verify ${r.username}? Only if you found their Converune name on their own page.`)) return; try { await api('POST', '/admin/verification/' + r.id, { approve, note: note.value }); $('#verifymsg').textContent = `${r.username} was ${approve ? 'verified' : 'declined'}.`; loadVerify(); loadUsers(); } catch (e) { $('#verifymsg').textContent = e.message; } };
    ul.append(el('li', { className: 'report' }, el('div', {}, el('b', { textContent: r.username }), r.displayName ? ` (shown as ${r.displayName})` : ''), el('div', { className: 'meta', textContent: `${KINDS[r.kind]}. Joined ${when(r.since)}, applied ${when(r.at)}.${r.linked ? ' Signed in with ' + r.linked + '.' : ''}` }),
      r.reports ? el('div', { className: 'warnline', textContent: `Reported ${r.reports} time${r.reports === 1 ? '' : 's'}. Look at that first.` }) : '', r.teen ? el('div', { className: 'warnline', textContent: 'Under 18. Do not ask for anything personal.' }) : '',
      el('div', { className: 'snap', textContent: r.about }), el('ul', { className: 'links' }, ...r.links.map((l) => el('li', {}, el('a', { href: /^https:\/\//.test(l) ? l : '#', target: '_blank', rel: 'noopener noreferrer nofollow', textContent: l })))), note,
      el('div', { className: 'row' }, el('button', { textContent: 'Verify', onclick: () => decide(true) }), el('button', { className: 'ghost', textContent: 'Decline', onclick: () => decide(false) }))));
  }
}
const PHASE = { 'early-alpha': 'early alpha', alpha: 'alpha', beta: 'beta' };
async function loadPhase() { const p = await api('GET', '/admin/phase'); $('#phasestate').textContent = p.phase ? `Now: ${PHASE[p.phase]}. OG is ${p.og ? 'still being given out' : 'finished'}.` : 'Off. Choose a phase to start giving out badges; everyone who is already here gets theirs at once.'; if (p.phase) $('#phaseform').elements.phase.value = p.phase; }
$('#phaseform').addEventListener('submit', async (e) => { e.preventDefault(); const phase = e.target.elements.phase.value; if (!confirm(`Start the ${PHASE[phase]}? Everyone who opens Converune from now on gets its badge.`)) return; try { await api('PUT', '/admin/phase', { phase }); await loadPhase(); $('#phasemsg').textContent = 'Saved.'; loadUsers(); } catch (x) { $('#phasemsg').textContent = x.message; } });
async function loadTurn() { const t = await api('GET', '/admin/turn'); $('#turnstate').textContent = t.set ? 'On. Calls go through Cloudflare, encrypted between the people in them, and hide everybody\u2019s IP address. ' + (t.usedGb >= t.capGb ? `It is resting until next month, because this month\u2019s ${t.capGb} GB are used. Calls are voice only until then.` : `This month: at most ${t.usedGb} of ${t.capGb} GB. You are never charged below 1,000 GB.`) : 'Off. Calls hide everybody\u2019s IP address, but only voice works.'; $('#turnoff').hidden = !t.set; }
$('#turnform').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target, button = f.querySelector('button'), tell = (t, bad) => { const m = $('#turnmsg'); m.textContent = t; m.classList.toggle('bad', !!bad); m.scrollIntoView({ block: 'nearest' }); }; button.disabled = true; tell('Checking with Cloudflare…');
  try { await api('PUT', '/admin/turn', Object.fromEntries(new FormData(f))); f.reset(); await loadTurn(); tell('Saved. New calls use it.'); } catch (x) { tell(x.message, true); }
  button.disabled = false;
});
$('#turnoff').addEventListener('click', async () => { try { await api('DELETE', '/admin/turn'); $('#turnmsg').textContent = 'Turned off.'; await loadTurn(); } catch (x) { $('#turnmsg').textContent = x.message; } });
$('#search').addEventListener('submit', (e) => { e.preventDefault(); loadUsers(new FormData(e.target).get('q') || ''); });
(async () => {
  try { await loadStats(); } catch { $('#denied').hidden = false; return; }
  loadServer().catch((e) => { $('#canstate').textContent = 'Could not load: ' + e.message; });
  $('#panel').hidden = false; await Promise.all([loadReports(), loadUsers(), loadGif(), loadBackup(), loadWays(), loadTurn(), loadVerify(), loadRunes(), loadPhase()]);
})();
