// The settings of a rune. Everybody sees the parts they may use. Loaded when somebody opens it.
export function createManage(k) {
  const { S, api, el, btn, section, ask, toast, closeDlg, navigate, item, hasPerm, isAdminRole, copyText, placeName, refresh, BASE, COMMUNITY_BADGES, communityPin, dayOf, download, emojiImg, inviteLink, loadCommands, loadEmoji, prepareFile, part } = k, fetchMembers = k.members, invitePeople = k.invite, $ = (q) => document.querySelector(q);
  async function changeArt(c,kind,remove=false) {
    const path = `/communities/${c.id}/art?kind=${kind}`;
    const update = async file => {
      try { await api(remove ? 'DELETE' : 'PUT',path,remove ? undefined : await prepareFile(file, kind === 'icon' ? 500_000 : 1_000_000, kind === 'icon' ? 640 : 1600)); closeDlg(); await refresh(); }
      catch(e) { toast(e.message); }
    };
    if (remove) return update();
    const file = el('input',{type:'file',accept:'image/png,image/jpeg,image/webp,image/gif'});
    file.onchange = () => { if (file.files[0]) update(file.files[0]); };
    file.click();
  }
  async function communityBadge(c, kept = {}) {
    let v; try { v = await api('GET', `/communities/${c.id}/badge`); } catch (e) { return toast(e.message); }
    if (v.request?.status === 'open') { if (await ask('Your application is waiting', [], { needsOk: true, ok: 'Withdraw it', cancel: 'Close', content: el('p', { textContent: `${c.name} applied on ${dayOf(v.request.at)} to ${v.request.kind === 'partner' ? 'become a partner' : 'be verified'}. Somebody reads every application, so it can take a few days.` }) })) { try { await api('DELETE', `/communities/${c.id}/badge`); toast('Withdrawn'); } catch (e) { toast(e.message); } } return; }
    const row = (id) => { const has = v.badge === id, needs = v.needs[id]; return el('li', { className: 'got' }, communityPin(id), el('span', {}, el('b', { textContent: COMMUNITY_BADGES[id][0] }), el('span', { textContent: COMMUNITY_BADGES[id][1] }),
      has ? el('small', { textContent: `${c.name} has this badge.` }) : needs.length ? el('small', {}, 'Before you can apply:', el('ul', {}, ...needs.map((t) => el('li', { textContent: t })))) : el('span', {}, btn(id === 'partner' ? 'Become a partner' : 'Get verified', () => { closeDlg(); apply(id); }, 'btn')))); };
    const apply = async (kind) => {
      const f = await ask(kind === 'partner' ? 'Become a partner' : 'Verify ' + c.name, [{ name: 'links', label: kind === 'partner' ? 'Links about you or the rune (optional, up to three)' : 'Your own page (one to three links, with a space between)', placeholder: 'https://', max: 920, required: kind !== 'partner', value: kept.links }, { name: 'body', label: kind === 'partner' ? 'What is your rune about, and how do you keep it friendly?' : 'Who or what is this the home of?', max: 600, value: kept.body }], { ok: 'Apply', content: el('div', {}, kind === 'partner' ? null : el('p', {}, el('b', { textContent: 'Prove it is yours: ' }), `put an invite to ${c.name} on one of those pages. You can remove it afterwards.`), el('p', { className: 'fine', textContent: 'Never send a photo of an ID, your address, your school or a password. Nobody at Converune will ask for them, or for money.' })) });
      if (!f) return; try { await api('POST', `/communities/${c.id}/badge`, { kind, about: f.body, links: (f.links ?? '').split(/\s+/).filter(Boolean) }); toast('Sent. Somebody will read it in the next few days.'); } catch (e) { toast(e.message); kept = f; return apply(kind); }
    };
    if (kept.kind) return apply(kept.kind);
    await ask('Rune badges', [], { content: el('div', {}, v.request?.status === 'declined' && v.request.note ? el('p', { className: 'fine', textContent: 'Last time: ' + v.request.note }) : null, el('ul', { className: 'badgelist' }, row('verified'), row('partner')),
      el('p', { className: 'fine', textContent: 'A rune has one badge at a time. Renaming it takes the badge off, and the badge goes when somebody else takes over.' }), v.badge && !c.official ? btn('Give up the badge', async () => { closeDlg(); if (await ask('Give up the badge?', [], { needsOk: true, ok: 'Give it up', content: el('p', { textContent: `${c.name} would have to apply again to get it back.` }) })) { try { await api('DELETE', `/communities/${c.id}/badge`); toast('The badge is gone'); await refresh(); } catch (e) { toast(e.message); } } }, 'danger') : null) });
  }
  /** Saving a rune's name and description. A badge was given to the old name, so a new one costs the badge, and only if the owner says so. */
  async function renameRune(c, v) {
    try { await api('PATCH', `/communities/${c.id}`, v); } catch (e) {
      if (!e.data?.badge || c.role !== 'owner' || c.official) return toast(e.message);
      if (!await ask('Rename and lose the badge?', [], { needsOk: true, ok: 'Rename', content: el('p', { textContent: 'The badge was given to the old name. Renaming takes it off, and you can apply for it again afterwards.' }) })) return;
      try { await api('PATCH', `/communities/${c.id}`, { ...v, dropBadge: true }); } catch (x) { toast(x.message); }
    }
  }
  function auditList(entries) {
    const search = el('input',{type:'search',placeholder:'Filter by action, person or date','aria-label':'Filter moderation log'});
    const rows = entries.map(e => el('p',{className:'fine',textContent:[new Date(e.created_at).toLocaleString(), e.actor ?? S.names.get(e.actor_id) ?? 'unknown',e.action,S.names.get(e.target) ?? e.target?.slice(0,8),e.detail].filter(Boolean).join(' · ')}));
    search.oninput = () => { for (const row of rows) row.hidden = !row.textContent.toLowerCase().includes(search.value.toLowerCase()); };
    return el('div',{},section('Moderation log'),search,el('div',{className:'auditList'},...rows));
  }
  async function show() {
    const c = S.cur; if (!c) return;
    const admin = isAdminRole(c.role), owner = c.role === 'owner';
    const box = el('div', { className: 'manage' }), first = ['Rune', 'Rune artwork', 'Invite people', 'Roles'];
    box.append = (...parts) => Element.prototype.append.apply(box, parts.filter((x) => x !== null && x !== undefined && x !== false)); // a part that is left out must not show up as the word "null"
    /** What an owner looks for first comes first, and buttons that belong together stand in a row. */
    function tidy() {
      const groups = []; for (const x of [...box.children]) { if (x.tagName === 'H3' || !groups.length) groups.push([]); groups.at(-1).push(x); }
      const rank = (g) => { const i = first.indexOf(g[0].textContent.replace(/ \(.*/, '')); return i < 0 ? first.length : i; };
      for (const g of groups.sort((a, b) => rank(a) - rank(b))) { let row = null; for (const x of g) { if (x.tagName !== 'BUTTON') { row = null; box.append(x); } else { if (!row) box.append(row = el('div', { className: 'row' })); row.append(x); } } }
    }
    async function fill() {
      box.replaceChildren();
      { const { emojis } = await api('GET', `/communities/${c.id}/emojis`).catch(() => ({ emojis: [] }));
        box.append(section(`Custom emoji (${emojis.filter((e) => !e.sticker).length}/200)`), el('p', { className: 'fine', textContent: 'Type :name: in a message to use one. Emoji are PNG, GIF or WebP up to 256 KB and are stored on the server, so everyone in the rune can see them even if messages are encrypted.' }),
          ...emojis.map((e) => item(el('span', { className: 'emorow' }, emojiImg(e.name, e.id), ' :' + e.name + ':'), hasPerm('manage_emoji') ? btn('Remove', async () => { try { await api('DELETE', `/emojis/${e.id}`); } catch (x) { toast(x.message); } fill(); }, 'danger') : null)),
          hasPerm('manage_emoji') ? btn('Add emoji', () => { const f = el('input', { type: 'file', accept: 'image/png,image/gif,image/webp' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const name = file.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32); const v = await ask('Emoji name', [{ name: 'name', label: 'Name (letters, numbers, underscores)', value: name, max: 32 }], { ok: 'Add' }); if (!v) return; const r = await api('POST', `/communities/${c.id}/emojis?name=${encodeURIComponent(v.name)}`, file).catch((x) => (toast(x.message), null)); if (r) { toast('Emoji added'); } $('#manage').click(); }; f.click(); }) : null); }
      if (!admin && hasPerm('manage_sounds')) {
        const { sounds } = await api('GET',`/communities/${c.id}/sounds`);
        box.append(section('Soundboard • stored on the server'),
            ...sounds.map((x) => item(el('span', { textContent: '🔊 ' + x.name }), btn('Remove', async () => { try { await api('DELETE', `/sounds/${x.id}`); fill(); } catch (e) { toast(e.message); } }, 'danger'))),
            btn('Add sound', () => { const f = el('input', { type: 'file', accept: 'audio/mpeg,audio/ogg,audio/wav,audio/webm,audio/mp4,audio/x-m4a' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const v = await ask('Sound name', [{ name: 'name', label: 'Name (letters, numbers, underscore)', max: 32 }], { ok: 'Add' }); if (!v) return; try { await api('POST', `/communities/${c.id}/sounds?name=${encodeURIComponent(v.name)}`, file); toast('Sound added'); } catch (e) { toast(e.message); } }; f.click(); })); }
      if (hasPerm('manage_roles')) box.append(...await (await part('roles')).manage(() => fill()));
      if (!admin && hasPerm('manage_invites')) box.append(section('Invite people'), btn('Create invite link', invitePeople, ''));
      if (hasPerm('handle_reports')) box.append(reportQueue(c, (await api('GET', `/communities/${c.id}/reports`)).reports, fill));
      if (hasPerm('ban')) {
        { const { appeals } = await api('GET', `/communities/${c.id}/appeals`).catch(() => ({ appeals: [] }));
          const decide = async (a, action) => {
            let note;
            if (action === 'deny') { closeDlg(); const v = await ask('Decline appeal', [{ name: 'note', label: 'Note to ' + a.username + ' (optional)', max: 500, required: false }], { ok: 'Decline' }); if (!v) return; note = v.note || undefined; }
            try { await api('POST', `/appeals/${a.id}/resolve`, { action, note }); toast(action === 'accept' ? a.username + ' is unbanned' : 'Appeal declined'); } catch (e) { toast(e.message); }
            if (action === 'accept') fill();
          };
          box.append(section(`Ban appeals (${appeals.length})`), ...(appeals.length ? appeals.map((a) => item(el('span', {}, el('b', { textContent: a.username }), a.banReason ? ' · banned for: ' + a.banReason : '', el('br'), a.message),
            btn('Accept', () => decide(a, 'accept')), btn('Decline', () => decide(a, 'deny'), 'danger'))) : [el('p', { className: 'fine', textContent: 'No appeals waiting.' })])); }
      }
      if (hasPerm('view_audit')) box.append(auditList((await api('GET', `/communities/${c.id}/audit`)).entries));
      if (admin) {
        const { roles } = await api('GET', `/communities/${c.id}/roles`).catch(() => ({ roles: [] }));
        box.append(section('Many at once'), el('p', { className: 'fine', textContent: 'Change many people or channels in one go. You see what will happen first, and most changes can be undone for a week.' }), ...[['People…', 'people'], ['Channels…', 'channels'], ['Recent changes', 'recent']].map(([t, f]) => btn(t, async () => { closeDlg(); (await part('bulk'))[f]().catch((e) => toast(e.message)); })));
        { const ob = await api('GET', `/communities/${c.id}/onboarding`).catch(() => ({})), am = await api('GET', `/communities/${c.id}/automod`).catch(() => ({ words: [], encrypted: false }));
          box.append(section('Rules and welcome'), el('p', { className: 'fine', textContent: 'When rules are required, people who join afterwards must agree before they can post. Existing members are not affected.' }),
            btn('Edit rules', async () => { closeDlg(); const v = await ask('Rules and welcome', [{ name: 'welcome', label: 'Welcome message (optional)', value: ob.welcome ?? '', max: 500, required: false }, { name: 'rules', label: 'Rules', value: ob.rules ?? '', max: 2000, required: false }, { name: 'required', label: 'Require agreement before posting', type: 'select', options: ob.required ? [['yes', 'Yes'], ['no', 'No']] : [['no', 'No'], ['yes', 'Yes']] }], { ok: 'Save' }); if (!v) return; try { await api('PUT', `/communities/${c.id}/onboarding`, { welcome: v.welcome || null, rules: v.rules || null, required: v.required === 'yes' }); toast('Saved'); } catch (e) { toast(e.message); } }),
            btn('Questions for new members', async () => {
              const pick = ob.pickRoles ?? [];
              if (!pick.length) return toast('First create a role and tick "Members can pick this role"');
              closeDlg();
              const v = await ask('Questions for new members', [{ name: 'body', label: 'One question per line: Question | Answer = Role | Answer = Role', max: 4000, required: false, value: (ob.questions ?? []).map((q) => [q.title, ...q.options.map((a) => a.label + ' = ' + (pick.find((x) => x.id === a.roleId)?.name ?? ''))].join(' | ')).join('\n') }],
                { ok: 'Save', content: el('p', { className: 'fine', textContent: 'Up to 5 questions with 10 answers each. Roles members can pick: ' + pick.map((x) => x.name).join(', ') + '.' }) });
              if (!v) return;
              try {
                const questions = v.body.split('\n').map((x) => x.trim()).filter(Boolean).map((line) => { const [title, ...opts] = line.split('|').map((x) => x.trim());
                  return { title, options: opts.map((o) => { const cut = o.lastIndexOf('='), name = o.slice(cut + 1).trim(), ro = pick.find((x) => x.name.toLowerCase() === name.toLowerCase()); if (cut < 1 || !ro) throw new Error(`No pickable role matches "${o}"`); return { label: o.slice(0, cut).trim(), roleId: ro.id }; }) }; });
                await api('PUT', `/communities/${c.id}/onboarding`, { welcome: ob.welcome, rules: ob.rules, required: ob.required, questions }); toast('Saved');
              } catch (e) { toast(e.message); }
            }),
            btn('Verification level', async () => { closeDlg(); const levels = [['0', 'None'], ['1', 'Account at least 5 minutes old'], ['2', 'Also a member here for 10 minutes']], cur = String(ob.verification ?? 0);
              const v = await ask('Who can post', [{ name: 'level', label: 'New people must wait. Admins, bots and anyone you gave a role are exempt.', type: 'select', options: [...levels].sort((a, b) => (b[0] === cur) - (a[0] === cur)) }], { ok: 'Save' }); if (!v) return;
              try { await api('PUT', `/communities/${c.id}/onboarding`, { welcome: ob.welcome, rules: ob.rules, required: ob.required, verification: Number(v.level) }); toast('Saved'); } catch (e) { toast(e.message); } }),
            section('Auto-moderation'), el('p', { className: 'fine', textContent: am.encrypted ? 'This rune is end-to-end encrypted, so the server cannot read messages and auto-moderation cannot run. It works in unencrypted runes only.' : 'Blocks messages from members (not admins) before they are stored. Each block is recorded in the audit log without the message text.' }),
            am.encrypted ? null : btn('Edit rules for blocking', async () => { closeDlg();
              const yes = (on) => (on ? [['yes', 'Yes'], ['no', 'No']] : [['no', 'No'], ['yes', 'Yes']]), mins = [['0', 'Only block the message'], ['5', 'Also time out for 5 minutes'], ['60', 'Also time out for 1 hour'], ['1440', 'Also time out for 1 day']], cur = String(am.timeoutMinutes ?? 0);
              const given = roles.filter((x) => !x.selfAssign);
              const v = await ask('Auto-moderation', [
                { name: 'words', label: 'Blocked words, comma separated. Use * as a wildcard: bad* or *bad*', value: (am.words ?? []).join(', '), max: 4000, required: false },
                { name: 'links', label: 'Block links', type: 'select', options: yes(am.blockLinks) }, { name: 'invites', label: 'Block invite links', type: 'select', options: yes(am.blockInvites) },
                { name: 'spam', label: 'Stop floods and repeated messages', type: 'select', options: yes(am.spam) },
                { name: 'mentions', label: 'Max mentions per message (0 = no limit)', value: String(am.maxMentions ?? 0), max: 2 }, { name: 'caps', label: 'Max share of capital letters, in % (0 = no limit)', value: String(am.maxCaps ?? 0), max: 3 },
                { name: 'timeout', label: 'When a rule is broken', type: 'select', options: [...mins].sort((a, b) => (b[0] === cur) - (a[0] === cur)) }],
                { ok: 'Save', content: given.length ? el('fieldset', {}, el('legend', { textContent: 'Roles these rules skip' }), ...given.map((x) => el('label', { className: 'chk' }, el('input', { type: 'checkbox', name: 'ex_' + x.id, checked: !!am.exemptRoles?.includes(x.id) }), ' ' + x.name))) : undefined });
              if (!v) return;
              try { await api('PUT', `/communities/${c.id}/automod`, { words: v.words.split(',').map((x) => x.trim()).filter(Boolean), blockLinks: v.links === 'yes', blockInvites: v.invites === 'yes', spam: v.spam === 'yes', maxMentions: Number(v.mentions) || 0, maxCaps: Number(v.caps) || 0, timeoutMinutes: Number(v.timeout), exemptRoles: given.filter((x) => v['ex_' + x.id] === 'on').map((x) => x.id) }); toast('Saved'); } catch (e) { toast(e.message); } }));
          const { sounds } = await api('GET', `/communities/${c.id}/sounds`).catch(() => ({ sounds: [] }));
          box.append(section(`Stickers and sounds`), el('p', { className: 'fine', textContent: 'Stickers are large emoji (PNG, GIF or WebP up to 512 KB, max 60). Sounds are short clips (MP3, OGG, WAV or WebM up to 200 KB, max 48) that play for everyone in your voice channel. Both are stored on the server, not end-to-end encrypted.' }),
            btn('Add sticker', () => { const f = el('input', { type: 'file', accept: 'image/png,image/gif,image/webp' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const v = await ask('Sticker name', [{ name: 'name', label: 'Name (letters, numbers, underscore)', max: 32 }], { ok: 'Add' }); if (!v) return; try { await api('POST', `/communities/${c.id}/emojis?name=${encodeURIComponent(v.name)}&sticker=1`, file); await loadEmoji(); toast('Sticker added'); } catch (e) { toast(e.message); } }; f.click(); }),
            ...sounds.map((x) => item(el('span', { textContent: '🔊 ' + x.name }), btn('Remove', async () => { try { await api('DELETE', `/sounds/${x.id}`); fill(); } catch (e) { toast(e.message); } }, 'danger'))),
            btn('Add sound', () => { const f = el('input', { type: 'file', accept: 'audio/mpeg,audio/ogg,audio/wav,audio/webm,audio/mp4,audio/x-m4a' }); f.onchange = async () => { const file = f.files[0]; if (!file) return; closeDlg(); const v = await ask('Sound name', [{ name: 'name', label: 'Name (letters, numbers, underscore)', max: 32 }], { ok: 'Add' }); if (!v) return; try { await api('POST', `/communities/${c.id}/sounds?name=${encodeURIComponent(v.name)}`, file); toast('Sound added'); } catch (e) { toast(e.message); } }; f.click(); })); }
        if (!c.e2ee && S.chan?.kind === 'text' && c.channels.some(ch => ch.id === S.chan.id)) {
          const channel = S.chan, path = '/channels/'+channel.id+'/apps';
          const {apps} = await api('GET',path);
          box.append(section('Command apps in #'+channel.name),
            el('p',{className:'fine',textContent:'Grant command access and private replies only. This does not grant membership or message history. Inviting a bot as a member separately gives it broader access.'}),
            ...apps.map(app => item(app.username,btn('Revoke',async () => {
              try { await api('DELETE',path,{username:app.username}); await loadCommands(); await fill(); }
              catch(e) { toast(e.message); }
            }))),
            btn('Authorize command app',async () => {
              closeDlg();
              const v = await ask('Authorize commands in #'+channel.name,[{name:'username',label:'Bot username',max:32}],
                {ok:'Authorize',content:el('p',{textContent:'When invoked the bot gets arguments, the calling username and ID, and channel and rune IDs. It can respond privately once.'})});
              if (v) try { await api('POST',path,v); await loadCommands(); toast('App authorized'); } catch(e) { toast(e.message); }
            }));
        }
        box.append(section('Join protection'),btn('Set join limits',async () => {
          try {
            const path = `/communities/${c.id}/join-policy`, policy = await api('GET',path);
            const v = await ask('Join protection',[
              {name:'perMinute',label:'New members per minute (0 disables limit)',type:'number',value:String(policy.rate)},
              {name:'pauseMinutes',label:'Apply to invites and public joins'+(policy.until>Date.now() ? ' · paused until '+new Date(policy.until).toLocaleString() : ''),type:'select',options:[['0','Allow joins'],['15','Pause 15 minutes'],['60','Pause 1 hour'],['1440','Pause 1 day']]}
            ],{ok:'Apply'});
            if (v) { await api('PUT',path,v); toast('Join policy saved'); }
          } catch(e) {toast(e.message);}
        }));
        box.append(section('Invite people'), btn('Create invite link', invitePeople, ''),
          section('Template'), el('p', { className: 'fine', textContent: 'Share this rune\'s layout: channel names, categories and roles. Messages, members and channel permissions are never included. Anyone with the link can see the layout.' }),
          (() => { const out = el('div'); const show = (code) => out.replaceChildren(...(code ? [el('code', { className: 'vlink', textContent: location.origin + BASE + '/app#/template/' + code }), el('div', { className: 'row' }, btn('Copy link', () => copyText(location.origin + BASE + '/app#/template/' + code, 'Template link copied'), ''), btn('Update from current layout', save), btn('Delete template', async () => { try { await api('DELETE', `/communities/${c.id}/template`); show(null); toast('Template deleted'); } catch (e) { toast(e.message); } }, 'danger'))] : [btn('Save as template', save, '')]));
            async function save() { try { const d = await api('POST', `/communities/${c.id}/template`); show(d.code); toast('Template saved'); } catch (e) { toast(e.message); } }
            api('GET', `/communities/${c.id}/template`).then((d) => show(d.code)).catch(() => out.replaceChildren()); return out; })(),
          c.role === 'owner' ? el('div', { className: 'vanity' }, el('p', { className: 'fine', textContent: 'Custom invite link: a permanent, public link that never expires. Anyone who has it can join, subject to your join settings and bans.' }),
            (() => { const inp = el('input', { 'aria-label': 'Custom invite name', maxLength: 32, placeholder: 'your-name', autocomplete: 'off' }); const shown = el('code', { className: 'vlink' });
              const show = (v) => { inp.value = v ?? ''; shown.textContent = v ? inviteLink(v) : 'No custom link set'; };
              api('GET', `/communities/${c.id}/vanity`).then((d) => show(d.vanity)).catch(() => show(null));
              return el('div', {}, el('div', { className: 'row' }, inp, btn('Save link', async () => { try { const d = await api('PUT', `/communities/${c.id}/vanity`, { code: inp.value.trim() || null }); show(d.vanity); toast(d.vanity ? 'Custom link saved' : 'Custom link removed'); } catch (e) { toast(e.message); } }, ''), btn('Copy', () => inp.value && copyText(inviteLink(inp.value.trim()), 'Invite link copied'))), shown); })()) : null);
        if (c.e2ee) { box.append(section('Encryption'), el('p', { className: 'fine', textContent: 'This rune is end-to-end encrypted. Webhooks, bots, public listing and server search are off because the server cannot read messages. Names, channels and who is a member stay visible to the server.' })); }
        const { webhooks } = c.e2ee ? { webhooks: [] } : await api('GET', `/communities/${c.id}/webhooks`);
        if (!c.e2ee) box.append(section('Webhooks'), ...webhooks.map((w) => item(el('span', { textContent: `${w.name} → #${c.channels.find((x) => x.id === w.channel_id)?.name ?? '?'}` }), btn('Delete', async () => { await api('DELETE', `/webhooks/${w.id}`); fill(); }, 'danger'))),
          btn('Create webhook', async () => {
            closeDlg(); const v = await ask('New webhook', [{ name: 'name', label: 'Name', max: 24 }, { name: 'channelId', label: 'Channel', type: 'select', options: c.channels.filter((x) => x.kind === 'text').map((x) => [x.id, '#' + x.name]) }], { ok: 'Create' }); if (!v) return;
            try { const w = await api('POST', `/communities/${c.id}/webhooks`, v); await ask('Webhook URL', [], { content: el('div', {}, el('p', { textContent: 'POST JSON {"content": "..."} to this URL. Shown once; treat it like a password.' }), el('code', { className: 'blk', textContent: location.origin + BASE + w.path }))}); } catch (e) { toast(e.message); }
          }));
        box.append(section('Rune artwork'),el('p',{className:'fine',textContent:'Members can see these images. Stored on this server without end-to-end encryption.'}),
          el('div',{className:'row'},...['icon','banner'].flatMap(kind => [btn('Upload '+kind,() => changeArt(c,kind)),c.art?.[kind] ? btn('Remove '+kind,() => changeArt(c,kind,true)) : null])));
        box.append(section('Rune'), el('div', { className: 'row' }, btn('Rename / description', async () => { closeDlg(); const v = await ask('Edit rune', [{ name: 'name', label: 'Name', value: c.name, max: 64 }, { name: 'description', label: 'Description (shown in Discover)', value: c.description ?? '', max: 300, required: false }], { ok: 'Save' }); if (v) { await renameRune(c, v); await refresh(); } }),
          btn('Export structure (JSON)', async () => { const r = await api('GET', `/communities/${c.id}/export`, undefined, true); download('converune-community.json', await r.text()); }),
          owner ? btn('Verified and partner badges', () => { closeDlg(); communityBadge(c); }) : null,
          owner && !c.e2ee ? btn(c.public ? 'Make private' : 'List in Discover', async () => { await api('PATCH', `/communities/${c.id}`, { public: !c.public }).catch((e) => toast(e.message)); await refresh(); closeDlg(); }) : null),
          owner ? el('p', { className: 'fine', textContent: c.e2ee ? 'Encrypted runes cannot be listed in Discover, and encryption cannot be turned off later. To be listed, make a new rune and choose "Not encrypted" under Privacy.' : c.public ? 'Listed in Discover. It shows there while the rune has at least 3 members.' : 'Once listed, it shows in Discover when the rune has at least 3 members.' }) : null);
      }
      box.append(section('Leave'), el('div', { className: 'row' }, !owner ? btn('Leave rune', async () => { await api('POST', `/communities/${c.id}/leave`).catch((e) => toast(e.message)); closeDlg(); S.cur = null; S.chan = null; refresh(); }, 'danger') : null,
        owner ? btn('Transfer ownership', async () => { closeDlg(); const ms = (await fetchMembers(c.id)).filter((m) => m.id !== S.me.id && !m.bot); const v = await ask('Transfer ownership', [{ name: 'userId', label: 'New owner', type: 'select', options: ms.map((m) => [m.id, m.username]) }], { ok: 'Transfer' }); if (v) { await api('POST', `/communities/${c.id}/transfer`, v).catch((e) => toast(e.message)); refresh(); } }) : null,
        owner ? btn('Delete rune', async () => { closeDlg(); const v = await ask('Delete rune', [{ name: 'confirm', label: `Type "${c.name}" to confirm. This deletes every message and file permanently.`, max: 64 }], { ok: 'Delete forever' }); if (v?.confirm === c.name) { await api('DELETE', `/communities/${c.id}`).catch((e) => toast(e.message)); S.cur = null; S.chan = null; refresh(); } }, 'danger') : null));
      tidy();
    }
    await ask('Manage · ' + c.name, [], { content: box, onOpen: () => fill().catch((e) => toast(e.message)) });
  }

  /** Open reports, one entry for each message however many people reported it. Who reported it is never shown. */
  function reportQueue(c, reports, again) {
    const cases = new Map(); for (const r of reports) { const x = cases.get(r.message_id) ?? cases.set(r.message_id, { ...r, ids: [], reasons: [] }).get(r.message_id); x.ids.push(r.id); if (!x.reasons.includes(r.reason)) x.reasons.push(r.reason); }
    const settle = (x, action, after) => async () => { try { await after?.(); for (const id of x.ids) await api('POST', `/reports/${id}/resolve`, { action }).catch((e) => { if (e.status !== 404) throw e; }); } catch (e) { toast(e.message); } again(); }; // 404: another moderator was quicker
    const card = (x) => { const quiet = x.timeout_until > Date.now(), who = x.author ?? 'a deleted account';
      return el('div', { className: 'case' }, el('p', {}, el('b', { textContent: who }), x.channel_id ? ' in ' + placeName(x.channel_id) : '', el('span', { className: 'fine', textContent: `, reported ${x.ids.length > 1 ? x.ids.length + ' times, first ' : ''}${new Date(x.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` })), el('blockquote', { textContent: x.snapshot.slice(0, 400) }), el('p', {}, el('b', { textContent: x.reasons.length > 1 ? 'Reasons: ' : 'Reason: ' }), x.reasons.join('; ')),
        el('p', { className: 'fine', textContent: [x.gone ? 'The message is already gone.' : '', x.before ? `${x.before} earlier message${x.before > 1 ? 's' : ''} from ${who} deleted after a report.` : '', quiet ? 'Timed out until ' + new Date(x.timeout_until).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + '.' : ''].filter(Boolean).join(' ') }),
        el('div', { className: 'row' }, x.gone ? null : btn('See it in the chat', () => { closeDlg(); navigate(x.channel_id, x.message_id); }), x.gone ? null : btn('Delete message', settle(x, 'delete'), 'danger'), x.author && !quiet ? btn(x.gone ? 'Time out for an hour' : 'Delete and time out for an hour', settle(x, x.gone ? 'dismiss' : 'delete', () => api('POST', `/communities/${c.id}/members/${x.author_id}/timeout`, { minutes: 60 })), 'danger') : null, btn('No action needed', settle(x, 'dismiss')))); };
    return el('div', {}, section(`Reports (${cases.size})`), ...(cases.size ? [...cases.values()].map(card) : [el('p', { className: 'fine', textContent: 'No open reports.' })]));
  }
  return { show };
}
