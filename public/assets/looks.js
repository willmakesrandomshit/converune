// Choosing what goes round your picture, and getting the two that cost coins. It shows on your own picture straight away.
import { RELICS, SOLD, BORDERS, DECORATIONS, EXTRAS, nameOf as name, looks, ring, swap } from './relics.js';
const CARD_THEMES = [['card-snow', 'Snowfall'], ['card-aurora', 'Northern lights'], ['card-deep', 'Deep sea'], ['card-fireworks', 'Fireworks'], ['card-galaxy', 'Galaxy']];
const WAYS = { day: ['Write something today', 'Once a day'], picture: ['Add a profile picture', 'Once'], banner: ['Add a profile banner', 'Once'], react: ['React to messages by 3 different people', 'Once'], places: ['Write in 3 different runes', 'Once'], rune: ['Own a rune where 3 other people have written', 'Once'] };
export function createLooks(k) {
  const { S, el, ask, toast } = k;
  const coin = (n, more = '') => el('span', { className: 'coins ' + more }, el('i', { 'aria-hidden': 'true' }), String(n), el('span', { className: 'visuallyHidden', textContent: n === 1 ? ' coin' : ' coins' }));
  async function show() {
    let bank = await k.api('GET', '/me/coins').catch(() => null), busy = false, trying = null;
    const me = el('div', { className: 'lookme' }), tiles = new Map(), says = el('p', { className: 'fine', role: 'status' }), purse = el('p', {}), offer = el('p', { className: 'trybar', hidden: true }), rule = el('p', { className: 'fine', textContent: 'One border and one decoration at a time.' }), rest = el('div', { className: 'lookbox' });
    const once = async (f) => { if (busy) return; busy = true; try { await f(); } catch (e) { toast(e.message); } busy = false; };
    const draw = () => {
      const { round, on } = looks(S.me.relic), pic = k.avatar(S.me.username); for (const [id, b] of tiles) b.setAttribute('aria-pressed', String(trying ? id === trying : id === round || id === on));
      if (trying) { pic.querySelector('.relic')?.remove(); pic.append(ring(swap(S.me.relic, trying))); } me.replaceChildren(pic); offer.replaceChildren(); offer.hidden = !trying; rule.hidden = !!trying;
      if (!trying) { says.textContent = round || on ? 'Wearing ' + [round, on].filter(Boolean).map(name).join(' and ') + '.' : 'Nothing on. Tap one to try it.'; return; }
      const id = trying, short = bank.prices[id] - bank.balance; says.textContent = `Trying ${name(id)}. ${short > 0 ? `You need ${short} more coins.` : 'Only you see it until you get it.'}`;
      if (short <= 0) offer.append(el('button', { type: 'button', textContent: `Get it for ${bank.prices[id]} coins`, onclick: () => get(id) }));
    };
    const face = (id) => el('span', { className: 'av', 'aria-hidden': 'true' }, ring(id));
    const tile = (id) => { const b = el('button', { type: 'button', onclick: () => once(async () => { trying = null; await k.wear(swap(S.me.relic, id)); draw(); }) }, face(id), el('span', { textContent: name(id) })); tiles.set(id, b); return b; };
    const group = (title, ids) => el('section', {}, el('h3', { textContent: title }), el('div', { className: 'looks', role: 'group', 'aria-label': title }, ...ids.map(tile)));
    const has = (id) => (S.me.relics ?? []).some((r) => r.id === id);
    const get = (id) => once(async () => {
      bank = await k.api('POST', '/me/coins', { item: id }); S.me.relics = bank.relics; trying = null; k.remember('relics', 'seen', bank.relics.map((r) => r.id).join(',')); // said here, so not said again next time
      if (!String(S.me.relic ?? '').split('+').includes(id)) await k.wear(swap(S.me.relic, id)); build(); toast(`${name(id)} is yours, and you are wearing it.`); tiles.get(id)?.focus();
    });
    const priced = (id) => { const short = bank.prices[id] > bank.balance, b = el('button', { type: 'button', onclick: () => { trying = trying === id ? null : id; draw(); } }, face(id), el('span', { textContent: name(id) }), coin(bank.prices[id], short ? 'short' : '')); tiles.set(id, b); return b; };
    const shop = () => {
      if (!bank?.open) return null; const left = Object.keys(bank.prices).filter((id) => name(id) && !has(id));
      return el('section', {}, el('h3', { textContent: 'Get with coins' }), left.length ? el('div', { className: 'looks shopgrid', role: 'group', 'aria-label': 'Get with coins' }, ...left.map(priced)) : el('p', { className: 'fine', textContent: 'You have them all. Your coins are kept for the next ones.' }),
        el('h3', { textContent: 'How to get coins' }), el('ul', { className: 'ways' }, ...bank.ways.filter((w) => WAYS[w.id]).map((w) => el('li', { className: w.done ? 'done' : '' }, el('span', {}, el('b', { textContent: WAYS[w.id][0] }), el('small', { textContent: w.done ? (w.id === 'day' ? 'Done for today' : 'Done') : WAYS[w.id][1] })), coin('+' + w.coins)))),
        el('p', { className: 'fine', textContent: 'Coins are only for looks. They cannot be bought with money or sent to anybody.' }));
    };
    /** What is earned without coins. */
    const earned = () => { const left = Object.keys(RELICS).filter((id) => !has(id) && !SOLD.includes(id) && !(id === 'frostfall' && Date.now() > Date.UTC(2027, 0, 1))); return left.length ? el('section', {}, el('h3', { textContent: 'Still to earn' }), el('ul', { className: 'toearn' }, ...left.map((id) => el('li', {}, face(id), el('span', {}, el('b', { textContent: name(id) }), el('small', { textContent: RELICS[id][2] })))))) : null; };
    // Profile themes: how the card looks to whoever opens it.
    let wornTheme = (await k.api('GET', '/users/' + encodeURIComponent(S.me.username)).catch(() => null))?.cardTheme ?? null, wanted = null;
    const themes = () => {
      if (!bank?.open) return null;
      const tile = ([id, label]) => {
        const mine = bank.themes.includes(id), price = bank.prices[id], sample = el('span', { className: 'cardsample', 'aria-hidden': 'true' }); sample.dataset.card = id;
        return el('button', { type: 'button', 'data-theme-card': id, 'aria-pressed': String(wornTheme === id), onclick: () => once(async () => {
          if (mine) { wornTheme = (await k.api('PUT', '/me/card-theme', { theme: wornTheme === id ? null : id })).theme; wanted = null; return build(); }
          if (bank.balance < price) return toast(`You need ${price - bank.balance} more coins`);
          wanted = wanted === id ? null : id; build();
        }) }, sample, el('span', { textContent: label }), mine ? el('small', { textContent: wornTheme === id ? 'On your profile' : 'Yours' }) : coin(price));
      };
      const get = wanted ? el('button', { type: 'button', className: 'btn', textContent: `Get ${CARD_THEMES.find(([id]) => id === wanted)[1]} for ${bank.prices[wanted]} coins`, onclick: () => once(async () => {
        bank = await k.api('POST', '/me/coins', { item: wanted }); wornTheme = (await k.api('PUT', '/me/card-theme', { theme: wanted })).theme; toast('It is on your profile now.'); wanted = null; build();
      }) }) : null;
      return el('section', {}, el('h3', { textContent: 'Profile themes' }), el('div', { className: 'looks cardthemes', role: 'group', 'aria-label': 'Profile themes' }, ...CARD_THEMES.map(tile)), get ?? '');
    };
    const build = () => { tiles.clear(); purse.replaceChildren(...(bank?.open ? [coin(bank.balance, 'big')] : [])); purse.hidden = !bank?.open; rest.replaceChildren(...[themes(), shop(), group('Borders', [...(S.me.relics ?? []).map((r) => r.id).filter((id) => RELICS[id]), ...Object.keys(BORDERS)]), group('Decorations', [...(S.me.relics ?? []).map((r) => r.id).filter((id) => EXTRAS[id]), ...Object.keys(DECORATIONS)]), earned()].filter(Boolean)); draw(); };
    build();
    await ask('Borders and decorations', [], { cancel: 'Done', content: el('div', {}, el('div', { className: 'looktop' }, me, el('div', {}, purse, says, rule, offer)), rest) });
  }
  return { show };
}
