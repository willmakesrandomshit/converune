// Relics: rings worn around your picture, drawn here for Converune. They say you were there.
const NS = 'http://www.w3.org/2000/svg';
const node = (tag, a, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); n.append(...kids); return n; };
const flake = (x, y, r) => node('path', { d: `M${x} ${y - r}v${2 * r}M${x - r * .87} ${y - r / 2}l${r * 1.74} ${r}M${x - r * .87} ${y + r / 2}l${r * 1.74} ${-r}`, stroke: '#fff', 'stroke-width': '3.2', 'stroke-linecap': 'round', fill: 'none' });
const flame = (x, y, s) => node('path', { d: 'M0 -12C5 -6 8 -2 8 3a8 8 0 0 1-16 0C-8 -1 -5 -3 -4 -6C-2 -3 -1 -2 0 -2C1 -5 1 -8 0 -12z', fill: '#FFD36B', stroke: '#E0492F', 'stroke-width': '2', 'stroke-linejoin': 'round', transform: `translate(${x} ${y}) scale(${s})` });
// name, what it means, how people get it, two colours, and what sits on the ring
export const RELICS = {
  frostfall: ['Frostfall', 'Here for the first Christmas.', 'Open Converune before 1 January 2027. Then never again.', '#FFFFFF', '#38A9E8', () => [flake(27, 25, 13), flake(116, 110, 9), flake(114, 30, 5)]],
  'founders-ember': ["Founder's Ember", 'Built a rune that people came to.', 'Own a rune with 5 other people in it.', '#FFE28A', '#E0492F', () => [flame(70, 14, 1.25), flame(48, 20, .75), flame(92, 20, .75)]],
};
let count = 0;
/** The ring itself. Decoration only: whoever shows it also says its name. Its box is wider than the picture it goes round. */
export function ring(id) {
  const [, , , light, deep, extras] = RELICS[id], g = 'rlc' + ++count;
  return node('svg', { viewBox: '0 0 140 140', class: 'relic', 'data-relic': id, 'aria-hidden': 'true' },
    node('defs', {}, node('linearGradient', { id: g, x1: '0', y1: '0', x2: '1', y2: '1' }, node('stop', { offset: '0', 'stop-color': light }), node('stop', { offset: '1', 'stop-color': deep }))),
    node('rect', { x: '16', y: '16', width: '108', height: '108', rx: '38', fill: 'none', stroke: `url(#${g})`, 'stroke-width': '7' }), ...extras());
}
