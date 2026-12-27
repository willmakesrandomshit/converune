// The settings screen: how Converune looks, sounds and behaves on this device, and your account. Loaded when it is opened.
const $ = (q) => document.querySelector(q);
const ACCENTS = ['', '#5B86FF', '#7CF2FF', '#3DDC97', '#FF6B8B', '#B58CFF', '#FFB347', '#FF8F5E'];
/** `a`: what the settings use of the app itself. */
export function createSettings(a) {
  const { BASE, MAX_ACCOUNTS, S, addAccount, allBadges, api, applyMic, applySpeaker, ask, btn, closeDlg, devicePickers, dmName, download, drawMembers, drawNav, drawSidebar, editProfile, el, eraseLocalData, getMic, getVerified, historyBackup, installApp, installed, item, keepAccount, keyName, loadBlocks, loadCommands, manageKey, myFiles, needsPassword, openOnPhone, part, prefs, pushDisable, pushEnable, render, roster, safetyLink, savePrefs, savedAccounts, section, sendPassword, showPasskeys, showProfile, showSecret, signedOut, snowSeason, splitPassword, switchAccount, switchMic, themePicker, toast, tooShort, updateTitle, waysSection } = a;
async function micTest(bar, button) {
  if (bar.dataset.on) return; let st; try { st = await getMic(); } catch (e) { return toast('Microphone unavailable: ' + (e.message || e.name)); }
  bar.dataset.on = '1'; button.textContent = 'Listening… speak now';
  const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC(), an = ctx.createAnalyser(), src = ctx.createMediaStreamSource(st), buf = new Uint8Array(an.fftSize); src.connect(an);
  const t0 = performance.now();
  const timer = setInterval(() => {
    an.getByteTimeDomainData(buf); let sum = 0; for (const x of buf) { const d = (x - 128) / 128; sum += d * d; }
    bar.style.setProperty('--lv', Math.min(1, Math.sqrt(sum / buf.length) * 4));
    if (performance.now() - t0 > 10000 || !bar.isConnected) { clearInterval(timer); st.getTracks().forEach((t) => t.stop()); ctx.close(); delete bar.dataset.on; bar.style.setProperty('--lv', 0); button.textContent = 'Test microphone'; }
  }, 60);
}
function voiceSettings(sel, lab) {
  const { mic, spk, cam } = devicePickers();
  const bar = el('div', { className: 'meter', role: 'img', 'aria-label': 'Microphone level' }, el('i')); bar.style.setProperty('--lv', 0);
  const test = el('button', { type: 'button', className: 'ghost', textContent: 'Test microphone' }); test.onclick = async () => { await micTest(bar, test); mic.refill(); spk.refill(); cam.refill(); };
  const mode = el('select', { 'aria-label': 'Input mode', onchange: (e) => { prefs.ptt = e.target.value === 'ptt'; savePrefs(); if (S.voice) { S.voice.pttDown = false; applyMic(); } keyRow.hidden = !prefs.ptt; } }, el('option', { value: 'vad', textContent: 'Voice activity', selected: !prefs.ptt }), el('option', { value: 'ptt', textContent: 'Push to talk', selected: prefs.ptt }));
  const keyBtn = el('button', { type: 'button', className: 'ghost', textContent: keyName(prefs.pttKey) });
  keyBtn.onclick = () => { keyBtn.textContent = 'Press a key…'; const h = (e) => { e.preventDefault(); e.stopPropagation(); if (e.code !== 'Escape') { prefs.pttKey = e.code; savePrefs(); } keyBtn.textContent = keyName(prefs.pttKey); removeEventListener('keydown', h, true); }; addEventListener('keydown', h, true); };
  const keyRow = el('div', {}, lab('Push-to-talk key', keyBtn), el('p', { className: 'fine', textContent: 'Works while this tab is focused; browsers cannot listen globally. Letters are ignored while you type in a text box, so pick a key like ` or a function key. You can also hold the “Hold to talk” button in the call card.' }));
  keyRow.hidden = !prefs.ptt;
  const chk = (key, text) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: prefs[key], onchange: (e) => { prefs[key] = e.target.checked; savePrefs(); if (S.voice) switchMic(); } }), text);
  const vol = el('input', { type: 'range', min: 0, max: 100, value: prefs.volume, 'aria-label': 'Output volume', oninput: (e) => { prefs.volume = +e.target.value; savePrefs(); applySpeaker(); } });
  return [el('h3', { textContent: 'Voice & video' }), lab('Microphone', mic), lab('Camera', cam), ...(HTMLMediaElement.prototype.setSinkId ? [lab('Speaker', spk)] : []), lab('Output volume', vol),
    el('div', { className: 'testrow' }, test, bar), el('p', { className: 'fine', textContent: 'Device names appear after you allow microphone access (run the test once).' }),
    lab('Camera quality',sel('camQuality',[['720','720p'],['1080','1080p']],prefs.camQuality ?? '720')),
    lab('Screen resolution',sel('resolution',[['720','720p'],['1080','1080p'],['1440','1440p']],prefs.resolution ?? '1080')),
    lab('Screen frame rate',sel('fps',[['15','15 fps'],['30','30 fps'],['60','60 fps']],prefs.fps ?? '30')),
    lab('Screen audio',sel('shareAudio',[['yes','Include if supported'],['no','Off']],prefs.shareAudio ?? 'yes')),
    ...(S.me.teen ? [] : [lab('Your IP address in calls',sel('route',[['hidden','Hidden from everyone (recommended)'],['direct','Visible: connect directly to the others']],prefs.route === 'direct' ? 'direct' : 'hidden'))]),
    lab('Input mode', mode), keyRow, window.__converuneDesktop ? el('p', { className: 'fine', textContent: 'Desktop app: the global push-to-talk hotkey ' + window.__converuneDesktop.pttHotkey + ' works even when Converune is in the background.' }) : null, chk('echo', 'Echo cancellation'), chk('noise', 'Noise suppression'), chk('agc', 'Automatic gain control')];
}
async function show() {
  const box = el('div'); box.replaceChildren = (...parts) => Element.prototype.replaceChildren.apply(box, parts.filter((x) => x !== null && x !== undefined && x !== false)); // a part that is left out must not show up as the word "null"
  const sel = (name, opts, cur) => el('select', { onchange: (e) => { prefs[name] = e.target.value; savePrefs(); } }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === cur })));
  const lab = (t, input) => el('label', {}, t, input);
  async function fill() {
    const [notices, { blocks }, { bots }, { user }, { apps, connected }] = await Promise.all([part('notices'), api('GET', '/blocks'), api('GET', '/bots'), api('GET', '/me'), api('GET', '/oauth/apps')]);
    S.me = user;
    const quiet = (k) => el('input', { type: 'time', value: prefs[k], onchange: (e) => { prefs[k] = e.target.value; savePrefs(); } });
    const allChans = [...S.communities.flatMap((c) => c.channels.filter((x) => x.kind === 'text').map((x) => [x.id, `${c.name} › #${x.name}`])), ...S.dms.map((d) => [d.channelId, '✉ ' + dmName(d)])];
    box.replaceChildren(
      section('Appearance'),
      el('div', {}, el('span', { className: 'fine', textContent: 'Theme' }), themePicker()),
      el('div', {}, el('span', { className: 'fine', textContent: 'Accent colour' }), el('div', { className: 'swatches' }, ...ACCENTS.map((a) => el('button', { type: 'button', 'aria-label': a ? 'Accent ' + a : 'Default accent', 'aria-pressed': prefs.accent === a, style: `background:${a || '#12A777'}`, onclick: () => { prefs.accent = a; savePrefs(); fill(); } })))),
      lab('Density', sel('density', [['comfortable', 'Comfortable'], ['compact', 'Compact'], ['spacious', 'Spacious']], prefs.density)),
      lab('Text size', sel('scale', ['85','100','110','125','150'].map(n => [n,n+'%']), prefs.scale)),
      lab('Channel sidebar', sel('sidebar', ['212','252','292','332'].map(n => [n,n+' px']), prefs.sidebar)),
      lab('Font', sel('font', [['serif', 'Serif'], ['sans', 'Sans-serif'], ['mono', 'Monospace']], prefs.font)),
      lab('Motion', sel('motion', [['auto', 'Follow system'], ['reduce', 'Reduce motion']], prefs.motion)),
      ...(snowSeason() ? [el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: prefs.snow, onchange: (e) => { prefs.snow = e.target.checked; savePrefs(); } }), ' Snow and a Christmas hat, until New Year')] : []),
      ...voiceSettings(sel, lab),
      section('Privacy'),
      user.teen ? el('p',{textContent:'Only your friends can message you or call you.'}) : el('label',{},'Who can message you',el('select',{'aria-label':'Who can message you',onchange:async e => {
        try { const result = await api('PUT','/me/dm-settings',{friendsOnly:e.target.value === 'friends'}); S.me.friendsOnly = result.friendsOnly; toast('Saved'); } catch(error) { toast(error.message); }
      }},el('option',{value:'ask',textContent:'Friends, and others as a request',selected:!user.friendsOnly}),el('option',{value:'friends',textContent:'Only friends',selected:!!user.friendsOnly}))),
      el('p',{},safetyLink('Staying safe and getting help')),
      section('Notifications'),
      el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: !!prefs.linkPreviews, onchange: (e) => { prefs.linkPreviews = e.target.checked; savePrefs(); render(); } }), ' Show link previews. This sends the link to the Converune server, which fetches the page for you, even in encrypted chats. Off by default.'),
      btn('Turn on push notifications on this device', pushEnable), btn('Turn off push', pushDisable),
      el('p', { className: 'fine', textContent: 'Push notifications tell you something new happened while Converune is closed. They never include message text or names. They need a browser that supports Web Push and a push service chosen by your browser, which learns only that a notification was sent.' }),
      lab('Alert me for', sel('notify', [['all', 'Every message'], ['mentions', 'Mentions and direct messages only'], ['none', 'Nothing']], prefs.notify)),
      el('div', { className: 'row' }, lab('Quiet hours from', quiet('quietFrom')), lab('until', quiet('quietTo'))),
      el('div', { className: 'row' }, btn('Runes, channels and words', () => { closeDlg(); notices.show(); }), btn('Send me a test', () => notices.test())),
      btn('Open on my phone or another device', openOnPhone),
      installed() ? null : btn('Install Converune on this device', installApp),
      btn('Enable desktop notifications', async () => toast(('Notification' in window ? await Notification.requestPermission() : 'unsupported') === 'granted' ? 'Enabled' : 'Not enabled')),
      el('details', {}, el('summary', { textContent: 'Muted channels' }), ...allChans.map(([id, name]) => el('label', {}, el('input', { type: 'checkbox', checked: prefs.muted.includes(id), onchange: (e) => { prefs.muted = e.target.checked ? [...prefs.muted, id] : prefs.muted.filter((x) => x !== id); savePrefs(); drawNav(); drawSidebar(); updateTitle(); } }), ' ' + name))),
      el('p', { className: 'fine', textContent: `Converune ${S.config.version}, early alpha` }),
      section('Account · ' + user.username),
      el('div', { className: 'row' }, lab('Presence', (() => { const sl = el('select', { onchange: async (e) => { try { await api('PUT', '/me/presence', { mode: e.target.value }); S.me.presence = e.target.value; drawMembers(); toast('Presence updated'); } catch (x) { toast(x.message); } } }, ...[['online', 'Online'], ['idle', 'Idle'], ['dnd', 'Do not disturb'], ['invisible', 'Invisible']].map(([v, t]) => el('option', { value: v, textContent: t, selected: (user.presence ?? 'online') === v }))); return sl; })()),
        btn('Badges', () => { closeDlg(); allBadges(); }), S.me.badges.includes('verified') ? null : btn('Get verified', () => { closeDlg(); getVerified(); }),
        btn('Edit profile', () => { closeDlg(); editProfile(); }), btn('Your files', myFiles), btn('View my profile', () => { closeDlg(); showProfile(S.me.username); }),
        S.cur && S.mode === 'community' ? btn('Nickname here', async () => { closeDlg(); const cur = roster.list.find((m) => m.id === S.me.id)?.nickname ?? ''; const v = await ask('Nickname in ' + S.cur.name, [{ name: 'nickname', label: 'Nickname (blank to clear)', value: cur, max: 32, required: false }], { ok: 'Save' }); if (v) { try { await api('PUT', `/communities/${S.cur.id}/nickname`, { nickname: v.nickname || null }); toast('Nickname saved'); } catch (x) { toast(x.message); } } }) : null),
      el('div', { className: 'row' }, btn('Set status', async () => { closeDlg(); const v = await ask('Status', [{ name: 'status', label: 'What are you up to? (blank to clear)', value: user.status ?? '', max: 80, required: false }], { ok: 'Save' }); if (v) await api('PUT', '/me/status', v).catch((e) => toast(e.message)); }),
        S.e2ee ? btn('Back up history',() => historyBackup(false)) : null,
        S.e2ee ? btn('Restore history',() => historyBackup(true)) : null,
        S.e2ee ? btn('Encryption device ID',() => ask('Encryption device ID',[],{content:el('div',{},el('p',{textContent:'On a device already in your encrypted DM, open People and select Link my other device. Only use IDs from your own devices.'}),el('code',{className:'blk',textContent:S.e2ee.deviceId}))})) : null,
        S.config.passkeys ? btn('Passkeys',showPasskeys) : null,
        btn('Replace recovery code',() => manageKey('Replace recovery code')),
        user.passwordSet === false ? btn('Set a password', keepAccount, '') : btn('Change password', async () => { closeDlg(); const v = await ask('Change password', [{ name: 'password', label: 'Current password', type: 'password' }, { name: 'newPassword', label: 'New password (10+ characters)', min: 10, type: 'password' }], { ok: 'Change' }); if (!v || tooShort(v.newPassword)) return; try { const next = await splitPassword(S.me.username, v.newPassword); await sendPassword('POST', '/me/password', { ...v, newPassword: next.auth }); await S.vault?.relock({ password: next.key }).catch(() => {}); toast('Password changed. Other devices were signed out.'); } catch (e) { toast(e.message); } }),
        user.totpEnabled ? btn('Turn off 2FA', async () => { closeDlg(); const v = await ask('Turn off two-factor', [{ name: 'password', label: 'Password', type: 'password' }, { name: 'code', label: 'Current 6-digit code', max: 6 }], { ok: 'Turn off' }); if (v) sendPassword('POST', '/me/totp/disable', v).then(() => toast('2FA is off'), (e) => toast(e.message)); })
          : btn('Turn on 2FA', async () => { closeDlg(); try { const s = await api('POST', '/me/totp/setup'); const v = await ask('Turn on two-factor', [{ name: 'code', label: 'Enter the 6-digit code from your authenticator app', max: 6 }], { ok: 'Confirm', content: el('div', {}, el('p', { textContent: 'In an authenticator app, add a time-based account with this key:' }), el('code', { className: 'blk', textContent: s.secret }), el('p', { className: 'fine', textContent: 'Or paste this URI where your app accepts one: ' + s.uri })) }); if (v) api('POST', '/me/totp/enable', v).then(() => toast('2FA is on'), (e) => toast(e.message)); } catch (e) { toast(e.message); } })),
      el('div', { className: 'row' }, btn('Erase encrypted data on this device', eraseLocalData, 'danger'), btn('Download my data', async () => { const r = await api('GET', '/me/export', undefined, true); if (!r.ok) return toast('Export failed'); const data = await r.json(); data.collectionsAndNotes = S.shelf?.vault.key || !data.lockedShelf ? Object.fromEntries(Object.entries(S.shelf?.doc ?? {}).filter(([, x]) => x.v !== null).map(([key, x]) => [key, x.v])) : 'locked: turn on your messages on every device, then download again'; delete data.lockedShelf; download('converune-export.json', JSON.stringify(data, null, 2)); /* only this browser can read them */ }),
        btn('Delete account', async () => { closeDlg(); if (needsPassword()) return; const fields = [{ name: 'password', label: 'Password', type: 'password' }]; if (user.totpEnabled) fields.push({ name: 'totp', label: '2FA code', max: 6 }); const v = await ask('Delete account permanently', fields, { ok: 'Delete my account', content: el('p', { textContent: 'This signs you out everywhere, wipes your messages and uploads, and cannot be undone.' }) }); if (v) sendPassword('DELETE', '/me', v).then(() => signedOut(), (e) => toast(e.message)); }, 'danger')),
      ...waysSection(user),
      section('Signed-in devices'),
      (() => { const box = el('div', {}); notices.devices(box); return box; })(),
      section('Blocked users'),
      ...(blocks.length ? blocks.map((b) => item(el('span', { textContent: b.username }), btn('Unblock', async () => { await api('DELETE', '/blocks/' + b.id); await loadBlocks(); fill(); }))) : [el('p', { className: 'fine', textContent: 'No one blocked.' })]),
      btn('Block a user…', async () => { closeDlg(); const v = await ask('Block a user', [{ name: 'u', label: 'Username', max: 32 }], { ok: 'Block' }); if (v) { try { const u = await api('GET', '/users/' + encodeURIComponent(v.u)); await api('POST', '/blocks/' + u.id); await loadBlocks(); toast('Blocked ' + u.username); } catch (er) { toast(er.message); } } }),
      section('Connected apps'),
      ...(connected.length ? connected.map((a) => item(el('span', { textContent: `${a.name} · since ${new Date(a.createdAt).toLocaleDateString()}` }), btn('Disconnect', async () => { try { await api('DELETE', `/oauth/apps/${a.id}/connection`); toast('Disconnected'); } catch (e) { toast(e.message); } fill(); }, 'danger'))) : [el('p', { className: 'fine', textContent: 'Apps you log in to with Converune appear here.' })]),
      section('Developers'),
      el('p', { className: 'fine', textContent: 'Bot accounts use the same REST API and WebSocket as people. See docs/API.md in the repository.' }),
      ...bots.map((b) => item(el('span', { textContent: b.username }), btn('Commands',async () => {
        closeDlg();
        const path = '/bots/'+b.id+'/commands';
        try {
          const {commands} = await api('GET',path);
          const content = el('div',{},...commands.map(c => item('/'+c.name+' · '+c.description,btn('Remove',async () => {
            try {await api('DELETE',path+'/'+c.name);closeDlg();await loadCommands();toast('Command removed');}catch(e){toast(e.message);}
          }))),btn('Register command',async () => {
            const v = await ask('New command',[{name:'name',label:'Name',max:32},{name:'description',label:'Description',max:100}],{ok:'Register'});
            if (v) try { await api('POST',path,v); await loadCommands();toast('Registered /'+v.name); } catch(e){toast(e.message);}
          }));
          await ask('Commands · '+b.username,[],{content});
        } catch(e) {toast(e.message);}
      }),btn('New token', async () => { const t = await api('POST', `/bots/${b.id}/token`); closeDlg(); await ask('Bot token', [], { content: el('div', {}, el('p', { textContent: 'Shown once. The old token stopped working.' }), el('code', { className: 'blk', textContent: t.token })) }); }), btn('Delete', async () => { await api('DELETE', '/bots/' + b.id); fill(); }, 'danger'))),
      btn('Create bot account', async () => { closeDlg(); const v = await ask('New bot', [{ name: 'name', label: 'Bot username', max: 32 }], { ok: 'Create' }); if (!v) return; try { const b = await api('POST', '/bots', v); await ask('Bot token', [], { content: el('div', {}, el('p', { textContent: `Token for ${b.username}. Shown once. Keep it secret.` }), el('code', { className: 'blk', textContent: b.token })) }); } catch (e) { toast(e.message); } }),
      el('p', { className: 'fine', textContent: 'App logins let people sign in to your website with Converune (OAuth 2 with PKCE).' }),
      ...apps.map((a) => item(el('span', {}, el('b', { textContent: a.name }), el('br'), el('small', { textContent: 'Client ID ' + a.id })), btn('New secret', async () => { try { const r = await api('POST', `/oauth/apps/${a.id}/secret`); closeDlg(); await showSecret(a.id, r.secret); } catch (e) { toast(e.message); } }), btn('Delete', async () => { try { await api('DELETE', '/oauth/apps/' + a.id); } catch (e) { toast(e.message); } fill(); }, 'danger'))),
      btn('Create app login', async () => { closeDlg(); const v = await ask('New app login', [{ name: 'name', label: 'App name', max: 40 }, { name: 'body', label: 'Redirect addresses, one per line (https, or http on localhost)', max: 1600 }], { ok: 'Create' }); if (!v) return;
        try { const a = await api('POST', '/oauth/apps', { name: v.name, redirectUris: v.body.split('\n').map((x) => x.trim()).filter(Boolean) }); await showSecret(a.id, a.secret); } catch (e) { toast(e.message); } }),
      ...(user.isAdmin ? [section('Platform admin'), el('div', { className: 'row' },
        btn('Instance stats', async () => { closeDlg(); try { const t = await api('GET', '/admin/stats'); await ask('Instance stats', [], { content: el('div', {}, ...Object.entries(t).map(([k, v]) => el('p', { textContent: `${k}: ${v}` }))) }); } catch (e) { toast(e.message); } }),
        btn('Platform reports', async () => {
          closeDlg(); const box = el('div');
          const fillR = async () => { const { reports } = await api('GET', '/admin/reports'); box.replaceChildren(...(reports.length ? reports.map((r) => item(el('span', {}, el('b', { textContent: 'Reason: ' }), r.reason, el('div', { className: 'fine', textContent: 'Message: ' + r.snapshot.slice(0, 200) })), btn('Delete message', async () => { await api('POST', `/reports/${r.id}/resolve`, { action: 'delete' }).catch((e) => toast(e.message)); fillR(); }, 'danger'), btn('Dismiss', async () => { await api('POST', `/reports/${r.id}/resolve`, { action: 'dismiss' }).catch((e) => toast(e.message)); fillR(); }))) : [el('p', { textContent: 'No open reports.' })])); };
          await ask('Platform reports', [], { content: box, onOpen: () => fillR().catch((e) => toast(e.message)) });
        }),
        btn('Suspend / unsuspend user', async () => { closeDlg(); const v = await ask('Suspend or unsuspend', [{ name: 'u', label: 'Username', max: 32 }, { name: 'act', label: 'Action', type: 'select', options: [['suspend', 'Suspend (signs them out everywhere)'], ['unsuspend', 'Unsuspend']] }], { ok: 'Apply' }); if (v) api('POST', `/admin/users/${encodeURIComponent(v.u)}/suspend`, { suspended: v.act === 'suspend' }).then(() => toast('Done'), (e) => toast(e.message)); }))] : []),
      section('About'),
      el('p', { className: 'fine' }, el('a', { href: BASE + '/legal/terms', textContent: 'Terms', target: '_blank' }), ' · ', el('a', { href: BASE + '/legal/privacy', textContent: 'Privacy', target: '_blank' }), ' · ', el('a', { href: BASE + '/legal/guidelines', textContent: 'Guidelines', target: '_blank' }), ' · Public alpha. Direct messages and encrypted runes use end-to-end encryption (unaudited library). Open runes are server-readable.'),
      section('Switch accounts'),
      ...savedAccounts().filter((a) => a.id !== S.me.id).map((a) => item(el('span', { textContent: a.username }), btn('Switch', () => switchAccount(a)))),
      el('p', { className: 'fine', textContent: savedAccounts().length >= MAX_ACCOUNTS ? `Up to ${MAX_ACCOUNTS} accounts can stay signed in on this device.` : 'Accounts you add stay signed in on this device so you can switch without your password. Signing out removes only the current one.' }),
      el('div', { className: 'row' }, savedAccounts().length < MAX_ACCOUNTS ? btn('Add another account', addAccount) : null, btn('Sign out', async () => { if (S.me.guest) { closeDlg(); if (!await ask('Sign out and lose this account?', [], { needsOk: true, ok: 'Sign out anyway', content: el('p', { textContent: 'You have not set a password, so you could never sign in to it again.' }) })) return; } api('POST', '/logout').finally(signedOut); }, '')));
    settingsLayout(box);
  }
  const d = $('#dlg'); d.classList.add('settingsDlg');
  d.addEventListener('close', () => d.classList.remove('settingsDlg'), { once: true });
  box.append(el('p', { className: 'fine', textContent: 'Loading settings…' }));
  await ask('Settings', [], { content: box, onOpen: () => fill().catch((e) => toast(e.message)) });
};
// Two-pane settings: a section list that jumps to and tracks the section in view; every control stays in one scrolling pane.
function settingsLayout(box) {
  const pane = el('div', { className: 'setpane' }), panels = []; let panel = null;
  for (const node of [...box.childNodes]) {
    if (node.nodeType === 1 && node.tagName === 'H3') { panel = el('section', { className: 'setpanel' }); panels.push([node.textContent.replace(/ · .*/, ''), panel]); pane.append(panel); }
    (panel ?? pane).append(node);
  }
  let chosen = -1; // the last sections are too short to reach the top, so the one that was pressed counts there
  const links = panels.map(([t, p], i) => el('button', { type: 'button', className: 'navitem', textContent: t, onclick: () => { chosen = i; mark(); pane.scrollTo({ top: p.offsetTop - pane.offsetTop - 4, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } }));
  const mark = () => { const top = pane.scrollTop + 40; let cur = 0; panels.forEach(([, p], i) => { if (p.offsetTop - pane.offsetTop <= top) cur = i; }); if (pane.scrollHeight > pane.clientHeight + 4 && pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 4) cur = chosen > cur ? chosen : chosen < 0 ? panels.length - 1 : cur; links.forEach((l, i) => { const was = l.getAttribute('aria-current') === 'true'; l.setAttribute('aria-current', String(i === cur)); if (i === cur && !was && innerWidth <= 700) l.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }); };
  pane.addEventListener('scroll', mark, { passive: true }); for (const e of ['pointerdown', 'wheel']) pane.addEventListener(e, () => { chosen = -1; }, { passive: true });
  box.replaceChildren(el('nav', { className: 'setnav', 'aria-label': 'Settings sections' }, ...links), pane);
  box.classList.add('settings'); mark();
}

  return { show };
}
