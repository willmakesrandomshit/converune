// A rune's front page and the first steps of somebody new, and changing a template before a rune is made from it.
export const langName = (code) => { try { return new Intl.DisplayNames([navigator.language], { type: 'language' }).of(code); } catch { return code; } };
const LANGS = ['ar', 'cs', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'he', 'hi', 'hu', 'id', 'it', 'ja', 'ko', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sv', 'th', 'tr', 'uk', 'vi', 'zh'];
export function createFront(k) {
  const { S, api, el, btn, section, ask, toast, closeDlg } = k;
  const facts = (f) => (f.topics?.length || f.language ? el('div', { className: 'gtags facts' }, ...(f.topics ?? []).map((t) => el('span', { className: 'tagchip', textContent: t })), f.language ? el('span', { className: 'tagchip', textContent: langName(f.language) }) : null) : null);
  /** What somebody sees before they join. */
  const about = (f) => el('div', { className: 'frontcard' }, f.intro ? el('div', { className: 'gbody' }, ...k.sections(f.intro)) : null, facts(f));
  const say = { channel: (s) => 'Open #' + s.name, guide: (s) => `Read “${s.name}”`, roles: () => 'Pick your roles' };
  async function show(id = S.cur?.id, first = false) {
    let f; try { f = await api('GET', `/communities/${id}/front`); } catch (e) { return first ? null : toast(e.message); } const c = S.communities.find((x) => x.id === id); if (!c || (first && S.cur?.id !== id)) return;
    const list = el('ol', { className: 'frontsteps' }), note = el('p', { className: 'fine', role: 'status' });
    const mark = async (s, done) => { try { f = await api('PUT', `/communities/${id}/front/done`, { step: s.id, done }); draw(); } catch (e) { toast(e.message); draw(); } };
    const go = async (s) => { if (!s.done) await mark(s, true); closeDlg(); if (s.kind === 'channel') k.navigate(s.target); else if (s.kind === 'guide') k.guide(s.target); else k.pickRoles(id); };
    function draw() {
      const left = f.steps.filter((s) => !s.done).length; note.textContent = !f.steps.length ? '' : left ? `${f.steps.length - left} of ${f.steps.length} done` : 'All done. Enjoy your stay.';
      list.replaceChildren(...f.steps.map((s) => el('li', { className: s.done ? 'done' : '' }, el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: s.done, onchange: (e) => mark(s, e.target.checked) }), el('span', { textContent: s.text })), s.kind === 'do' ? null : btn(say[s.kind](s), () => go(s)), f.progress ? el('small', { className: 'fine', textContent: `${f.progress.steps[s.id] ?? 0} of ${f.progress.joined} who joined in the last 30 days did this` }) : null)));
    }
    draw(); const empty = !f.intro && !f.steps.length;
    await ask(first ? 'Welcome to ' + c.name : c.name, [], { cancel: first ? 'Start looking around' : 'Close', content: el('div', {}, about(f), empty ? el('p', { textContent: f.canEdit ? 'There is no front page yet. It tells people what this rune is about before they join, and shows newcomers what to do first.' : 'This rune has no front page yet.' }) : null, f.steps.length ? section('First steps') : null, list, note, f.hidden ? el('p', { className: 'fine', textContent: `${f.hidden} more ${f.hidden === 1 ? 'step is' : 'steps are'} not shown to you, because there is nothing you could open or pick there.` }) : null,
      first ? el('p', { className: 'fine', textContent: 'Press the name of the rune to find this again, under Front page.' }) : null, f.canEdit ? el('div', { className: 'row' }, btn(empty ? 'Make a front page' : 'Change it', () => { closeDlg(); edit(id, f); }, empty ? 'btn' : 'ghost')) : null) });
  }
  async function edit(id, f) {
    const c = S.communities.find((x) => x.id === id), channels = c.channels.filter((x) => x.kind !== 'thread'); let guides = []; if (!c.e2ee) try { guides = (await api('GET', `/communities/${id}/guides?`)).guides.filter((g) => g.published); } catch { /* then none can be chosen */ }
    const intro = el('textarea', { rows: 7, maxLength: 2000, value: f.intro }), topics = el('input', { maxLength: 130, value: f.topics.join(', ') }), lang = el('select', {}, el('option', { value: '', textContent: 'Not said' }), ...LANGS.map((x) => [x, langName(x)]).sort((a, b) => a[1].localeCompare(b[1])).map(([v, t]) => el('option', { value: v, textContent: t, selected: v === f.language })));
    const rows = f.steps.map((s) => ({ ...s })), box = el('div', { className: 'stepedit' }), kinds = [['do', 'Something to do'], ['channel', 'Open a channel'], ...(guides.length || rows.some((s) => s.kind === 'guide') ? [['guide', 'Read a guide']] : []), ['roles', 'Pick roles']];
    const hint = { do: 'Say hello and tell us what brings you here', channel: 'See what is new', guide: 'How things work here', roles: 'Choose what you want to see' };
    const choose = (label, options, value, on) => el('select', { 'aria-label': label, onchange: (e) => on(e.target.value) }, ...options.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === value })));
    function draw(focus) {
      box.replaceChildren(...rows.map((s, i) => { const at = `Step ${i + 1}`, move = (by) => { rows.splice(i + by, 0, rows.splice(i, 1)[0]); draw(i + by); };
        return el('fieldset', {}, el('legend', { textContent: at }), choose(at + ': kind', kinds, s.kind, (v) => { s.kind = v; s.target = v === 'channel' ? channels[0]?.id : v === 'guide' ? guides[0]?.id : null; draw(i); }),
          s.kind === 'channel' ? choose(at + ': channel', channels.map((x) => [x.id, '#' + x.name]), s.target, (v) => { s.target = v; }) : s.kind === 'guide' ? choose(at + ': guide', guides.map((g) => [g.id, g.title]), s.target, (v) => { s.target = v; }) : null,
          el('input', { 'aria-label': at + ': what it says', maxLength: 120, value: s.text, placeholder: hint[s.kind], oninput: (e) => { s.text = e.target.value; } }), el('div', { className: 'row' }, i ? btn('Up', () => move(-1)) : null, i < rows.length - 1 ? btn('Down', () => move(1)) : null, btn('Remove', () => { rows.splice(i, 1); draw(); }))); }), rows.length < 6 ? btn('Add a step', () => { rows.push({ kind: 'do', text: '', target: null }); draw(rows.length - 1); }) : '');
      if (focus !== undefined) box.children[focus]?.querySelector('input,select')?.focus();
    }
    draw(); const field = (text, x) => el('label', {}, text, x);
    for (let problem = ''; ;) {
      const ok = await ask('Front page', [], { needsOk: true, ok: 'Save', content: el('div', {}, problem ? el('p', { className: 'problem', role: 'alert', textContent: problem }) : null, field('What is this rune about? (Markdown)', intro), field('Topics, separated by commas (up to five)', topics), field('Main language', lang),
        el('p', { className: 'fine', textContent: `Anyone with an invite can read these three${c.public ? ', and everybody in Discover' : ''}.${c.e2ee ? ' They are stored readable on the server. Messages stay encrypted.' : ''}` }), section('First steps for new members'), el('p', { className: 'fine', textContent: 'Only members see them. A step is left out for somebody who cannot open its channel or guide.' }), box) });
      if (!ok) return show(id);
      try { await api('PUT', `/communities/${id}/front`, { version: f.version, intro: intro.value.trim(), topics: topics.value.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 5), language: lang.value || null, steps: rows.map((s) => ({ id: s.id, kind: s.kind, target: s.target, text: s.text.trim() || hint[s.kind] })) }); toast('Saved'); return show(id); }
      catch (e) { if (e.status === 409) { problem = 'Somebody else changed the front page a moment ago. Your text is still here; saving again replaces theirs.'; f.version = e.data.version; } else problem = e.message; }
    }
  }
  /** Lets somebody leave channels out, rename them and add their own before a rune is made. Returns the layout, or null. */
  async function layout(t) {
    const rows = t.sections.map((s, i) => ({ category: s.category, channels: s.channels.map((c, j) => ({ name: c[0], kind: c[1], from: `${i}.${j}`, keep: true })) })), box = el('div', { className: 'layedit' }), kinds = [['text', 'Text'], ['voice', 'Voice'], ['announce', 'News'], ['forum', 'Forum'], ['stage', 'Stage']];
    const draw = () => box.replaceChildren(...rows.map((s, i) => el('fieldset', {}, el('legend', { textContent: s.category ?? 'Without a category' }), ...s.channels.map((c, j) => el('div', { className: 'layrow' }, el('input', { type: 'checkbox', checked: c.keep, 'aria-label': 'Keep ' + c.name, onchange: (e) => { c.keep = e.target.checked; } }), el('input', { value: c.name, maxLength: 64, 'aria-label': 'Channel name', oninput: (e) => { c.name = e.target.value; } }), el('select', { 'aria-label': `Type of ${c.name || 'the new channel'}`, disabled: !!c.from, onchange: (e) => { c.kind = e.target.value; } }, ...kinds.map(([v, x]) => el('option', { value: v, textContent: x, selected: v === c.kind }))))), btn('Add a channel', () => { s.channels.push({ name: '', kind: 'text', keep: true }); draw(); box.children[i].querySelector('.layrow:last-of-type input:not([type])')?.focus(); }))));
    draw(); if (!await ask('Change the layout', [], { needsOk: true, ok: 'Create the rune', content: el('div', {}, el('p', { className: 'fine', textContent: 'Untick what you do not need, or rename it. You can change all of this later.' }), box) })) return null;
    return { sections: rows.map((s) => ({ category: s.category, channels: s.channels.filter((c) => c.keep && c.name.trim()).map(({ name, kind, from }) => ({ name: name.trim(), kind, from })) })).filter((s) => s.channels.length) };
  }
  return { show, edit, about, facts, layout };
}
