// Midnight capsules: something written before the new year that stays wrapped until it starts, by the clock on each device. It is a surprise,
// not a secret: the words are an ordinary message (encrypted where the chat is), so moderation, reports and search treat them like any other.
const HEAD = '🎁 Sealed until 2027\n';
export const opensAt = () => new Date(2027, 0, 1).getTime();
export const capsuleText = (words) => HEAD + words.trim();
export const parseCapsule = (text) => (typeof text === 'string' && text.startsWith(HEAD) && text.length > HEAD.length ? text.slice(HEAD.length) : null);
/** What to show where a message is only quoted: in replies and notifications a wrapped one stays wrapped. */
export const veil = (text, now = Date.now()) => (typeof text !== 'string' ? text : now < opensAt() && text.startsWith(HEAD.trim()) ? '🎁 Sealed until midnight' : text.replace(/^:cv\.([a-z]+):$/, 'Sticker: $1'));
export function until(now = Date.now()) {
  const minutes = Math.max(1, Math.ceil((opensAt() - now) / 60_000)), days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24;
  const say = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  return days ? `${say(days, 'day')} ${say(hours, 'hour')}` : hours ? `${say(hours, 'hour')} ${say(minutes % 60, 'minute')}` : say(minutes, 'minute');
}
/** The card in the messages. `body` draws the words the way any message is drawn; only the writer can look early. */
export function capsuleEl(k, words, mine) {
  const { el } = k, box = el('div', { className: 'capsule' });
  if (Date.now() >= opensAt()) { box.classList.add('open'); box.append(el('b', { textContent: '🎁 Opened at midnight' }), el('div', { className: 'body', dir: 'auto' }, k.body(words))); return box; }
  box.append(el('span', { className: 'gift', 'aria-hidden': 'true', textContent: '🎁' }), el('b', { textContent: 'Sealed until midnight on New Year’s Eve' }), el('span', { textContent: `Opens in ${until()}` }));
  if (mine) { const peek = el('button', { type: 'button', className: 'ghost', textContent: 'Peek (only you)', onclick: () => { peek.replaceWith(el('div', { className: 'body', dir: 'auto' }, k.body(words))); } }); box.append(peek); }
  return box;
}
