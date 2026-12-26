// Choosing what goes round your picture. Everything here is free, and it shows on your own picture straight away.
import { RELICS, BORDERS, DECORATIONS, looks, ring, swap } from './relics.js';
export function createLooks(k) {
  const { S, el, btn, ask, toast, closeDlg } = k;
  async function show() {
    const me = el('div', { className: 'lookme' }), tiles = new Map(), says = el('p', { className: 'fine', role: 'status' }); let busy = false;
    const name = (id) => (RELICS[id] ?? BORDERS[id] ?? DECORATIONS[id])[0];
    const draw = () => { const { round, on } = looks(S.me.relic); me.replaceChildren(k.avatar(S.me.username)); for (const [id, b] of tiles) b.setAttribute('aria-pressed', String(id === round || id === on)); says.textContent = round || on ? 'Wearing ' + [round, on].filter(Boolean).map(name).join(' and ') + '.' : 'Nothing on. Tap one to try it.'; };
    const tile = (id) => { const b = el('button', { type: 'button', onclick: async () => { if (busy) return; busy = true; try { await k.wear(swap(S.me.relic, id)); draw(); } catch (e) { toast(e.message); } busy = false; } }, el('span', { className: 'av', 'aria-hidden': 'true' }, ring(id)), el('span', { textContent: name(id) })); tiles.set(id, b); return b; };
    const group = (title, ids) => el('section', {}, el('h3', { textContent: title }), el('div', { className: 'looks', role: 'group', 'aria-label': title }, ...ids.map(tile)));
    /** What there still is to earn, moving, with how to get it. */
    const locked = () => { const left = Object.keys(RELICS).filter((id) => !(S.me.relics ?? []).some((r) => r.id === id) && !(id === 'frostfall' && Date.now() > Date.UTC(2027, 0, 1))); return left.length ? el('section', {}, el('h3', { textContent: 'Still to earn' }), el('ul', { className: 'toearn' }, ...left.map((id) => el('li', {}, el('span', { className: 'av', 'aria-hidden': 'true' }, ring(id)), el('span', {}, el('b', { textContent: name(id) }), el('small', { textContent: RELICS[id][2] })))))) : null; };
    const box = el('div', { className: 'lookbox' }, el('div', { className: 'looktop' }, me, el('div', {}, says, el('p', { className: 'fine', textContent: 'One border and one decoration at a time. Tap it again to take it off. Everybody sees it.' }))),
      group('Borders', [...(S.me.relics ?? []).map((r) => r.id).filter((id) => RELICS[id]), ...Object.keys(BORDERS)]), group('Decorations', Object.keys(DECORATIONS)), locked());
    draw();
    await ask('Borders and decorations', [], { cancel: 'Done', content: box });
  }
  return { show };
}
