// Choosing what goes round your picture, and getting the two that cost coins. It shows on your own picture straight away.
import { RELICS, BORDERS, DECORATIONS, looks, ring, swap } from './relics.js';
const WAYS = { day: ['Write something today', 'Once a day'], picture: ['Add a profile picture', 'Once'], rune: ['Own a rune where 3 other people have written', 'Once'] };
export function createLooks(k) {
  const { S, el, ask, toast } = k;
  const coin = (n) => el('span', { className: 'coins' }, el('i', { 'aria-hidden': 'true' }), String(n), el('span', { className: 'visuallyHidden', textContent: n === 1 ? ' coin' : ' coins' }));
  async function show() {
    let bank = await k.api('GET', '/me/coins').catch(() => null), busy = false;
    const me = el('div', { className: 'lookme' }), tiles = new Map(), says = el('p', { className: 'fine', role: 'status' }), purse = el('p', {}), rest = el('div', { className: 'lookbox' });
    const name = (id) => (RELICS[id] ?? BORDERS[id] ?? DECORATIONS[id])[0], once = async (f) => { if (busy) return; busy = true; try { await f(); } catch (e) { toast(e.message); } busy = false; };
    const draw = () => { const { round, on } = looks(S.me.relic); me.replaceChildren(k.avatar(S.me.username)); for (const [id, b] of tiles) b.setAttribute('aria-pressed', String(id === round || id === on)); says.textContent = round || on ? 'Wearing ' + [round, on].filter(Boolean).map(name).join(' and ') + '.' : 'Nothing on. Tap one to try it.'; };
    const face = (id) => el('span', { className: 'av', 'aria-hidden': 'true' }, ring(id));
    const tile = (id) => { const b = el('button', { type: 'button', onclick: () => once(async () => { await k.wear(swap(S.me.relic, id)); draw(); }) }, face(id), el('span', { textContent: name(id) })); tiles.set(id, b); return b; };
    const group = (title, ids) => el('section', {}, el('h3', { textContent: title }), el('div', { className: 'looks', role: 'group', 'aria-label': title }, ...ids.map(tile)));
    const has = (id) => (S.me.relics ?? []).some((r) => r.id === id);
    const get = (id) => once(async () => {
      bank = await k.api('POST', '/me/coins', { item: id }); S.me.relics = bank.relics; k.remember('relics', 'seen', bank.relics.map((r) => r.id).join(',')); // said here, so not said again next time
      if (looks(S.me.relic).round !== id) await k.wear(swap(S.me.relic, id)); build(); toast(`${name(id)} is yours, and you are wearing it.`); tiles.get(id)?.focus();
    });
    const priced = (id) => { const short = bank.prices[id] - bank.balance, b = el('button', { type: 'button', disabled: short > 0, 'aria-label': `Get ${name(id)} for ${bank.prices[id]} coins`, onclick: () => get(id) }, 'Get'); return el('li', {}, face(id), el('span', {}, el('b', { textContent: name(id) }), coin(bank.prices[id]), short > 0 ? el('small', { textContent: `${short} more to go` }) : null), b); };
    const shop = () => {
      if (!bank?.open) return null; const left = Object.keys(bank.prices).filter((id) => RELICS[id] && !has(id));
      return el('section', {}, el('h3', { textContent: 'Get with coins' }), left.length ? el('ul', { className: 'toearn' }, ...left.map(priced)) : el('p', { className: 'fine', textContent: 'You have them all. Your coins are kept for the next ones.' }),
        el('h3', { textContent: 'How to get coins' }), el('ul', { className: 'ways' }, ...bank.ways.filter((w) => WAYS[w.id]).map((w) => el('li', { className: w.done ? 'done' : '' }, el('span', {}, el('b', { textContent: WAYS[w.id][0] }), el('small', { textContent: w.done ? (w.id === 'day' ? 'Done for today' : 'Done') : WAYS[w.id][1] })), coin('+' + w.coins)))),
        el('p', { className: 'fine', textContent: 'Coins are only for looks. They cannot be bought with money or sent to anybody.' }));
    };
    /** What is earned without coins. */
    const earned = () => { const left = Object.keys(RELICS).filter((id) => !has(id) && !Object.hasOwn(bank?.prices ?? { reactor: 1, seraph: 1 }, id) && !(id === 'frostfall' && Date.now() > Date.UTC(2027, 0, 1))); return left.length ? el('section', {}, el('h3', { textContent: 'Still to earn' }), el('ul', { className: 'toearn' }, ...left.map((id) => el('li', {}, face(id), el('span', {}, el('b', { textContent: name(id) }), el('small', { textContent: RELICS[id][2] })))))) : null; };
    const build = () => { tiles.clear(); purse.replaceChildren(...(bank?.open ? [coin(bank.balance)] : [])); purse.hidden = !bank?.open; rest.replaceChildren(...[shop(), group('Borders', [...(S.me.relics ?? []).map((r) => r.id).filter((id) => RELICS[id]), ...Object.keys(BORDERS)]), group('Decorations', Object.keys(DECORATIONS)), earned()].filter(Boolean)); draw(); };
    build();
    await ask('Borders and decorations', [], { cancel: 'Done', content: el('div', {}, el('div', { className: 'looktop' }, me, el('div', {}, purse, says, el('p', { className: 'fine', textContent: 'One border and one decoration at a time. Everybody sees it.' }))), rest) });
  }
  return { show };
}
