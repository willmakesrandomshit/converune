// What you can wear round your picture, all drawn here for Converune. Relics are earned and say you were there. Borders and decorations are for everybody.
const NS = 'http://www.w3.org/2000/svg';
const node = (tag, a, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); n.append(...kids); return n; };
const flake = (x, y, r) => node('path', { d: `M${x} ${y - r}v${2 * r}M${x - r * .87} ${y - r / 2}l${r * 1.74} ${r}M${x - r * .87} ${y + r / 2}l${r * 1.74} ${-r}`, stroke: '#fff', 'stroke-width': '3.2', 'stroke-linecap': 'round', fill: 'none' });
const flame = (x, y, s) => node('path', { d: 'M0 -12C5 -6 8 -2 8 3a8 8 0 0 1-16 0C-8 -1 -5 -3 -4 -6C-2 -3 -1 -2 0 -2C1 -5 1 -8 0 -12z', fill: '#FFD36B', stroke: '#E0492F', 'stroke-width': '2', 'stroke-linejoin': 'round', transform: `translate(${x} ${y}) scale(${s})` });
const shape = (d, fill, stroke, width = 3, more = {}) => node('path', { d, fill, stroke, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...more });
const dot = (x, y, r, fill, more = {}) => node('circle', { cx: x, cy: y, r, fill, ...more });
/** The line round the picture. Its length is close to 100 of its own units, so patterns meet where they began. */
const line = (stroke, width, more = {}) => node('rect', { x: '16', y: '16', width: '108', height: '108', rx: '38', fill: 'none', stroke, 'stroke-width': width, ...more });
const pattern = (stroke, width, dash, more = {}) => line(stroke, width, { pathLength: '96', 'stroke-dasharray': dash, ...more });
const both = (make) => [make(), node('g', { transform: 'translate(140 0) scale(-1 1)' }, make())];
const sparkle = (x, y, r) => shape(`M${x} ${y - r}Q${x + r * .18} ${y - r * .18} ${x + r} ${y}Q${x + r * .18} ${y + r * .18} ${x} ${y + r}Q${x - r * .18} ${y + r * .18} ${x - r} ${y}Q${x - r * .18} ${y - r * .18} ${x} ${y - r}z`, '#FFE27A', '#C98A12', 2);
/** A group that moves. The movement is in app.css and stops for whoever asks for less of it. */
const moving = (name, ...kids) => node('g', { class: 'mv ' + name }, ...kids);
const fade = (id, colours, more = {}) => node('linearGradient', { id, x1: '0', y1: '0', x2: '0', y2: '1', ...more }, ...colours.map((c, i) => node('stop', { offset: i / (colours.length - 1), 'stop-color': c })));
/** Dark metal with light running round it. */
const reactor = (g) => {
  const clamp = (turn) => node('g', { transform: `rotate(${turn} 70 70)` }, shape('M52 5L57 0H83L88 5L82 22H58z', `url(#${g}m)`, '#0C1013', 2.5), shape('M61 8H79', 'none', '#19F0E4', 3.4), shape('M64 15H76', 'none', '#7D8790', 2));
  return [node('defs', {}, fade(g + 'm', ['#6C757E', '#2A3036'])), line('#0C1013', 15), line(`url(#${g})`, 11.5), line('#8C98A3', 1.4, { x: '11.5', y: '11.5', width: '117', height: '117', rx: '42', 'stroke-opacity': '.75' }),
    pattern('#0C1013', 11.5, '.7 11.3', { 'stroke-dashoffset': '-6' }), line('#0B2E31', 4.4), moving('run', pattern('#19F0E4', 9, '9 23', { 'stroke-opacity': '.28', 'stroke-linecap': 'round' }), pattern('#19F0E4', 4.2, '9 23', { 'stroke-linecap': 'round' }), pattern('#E9FFFD', 1.5, '6 26', { 'stroke-linecap': 'round', 'stroke-dashoffset': '-1.5' })),
    clamp(0), clamp(120), clamp(240), moving('throb', ...[60, 180, 300].map((t) => node('g', { transform: `rotate(${t} 70 70)` }, dot(70, 12, 7.5, '#19F0E4', { 'fill-opacity': '.3' }), dot(70, 12, 3.8, '#D6FFFC', { stroke: '#19F0E4', 'stroke-width': '1.6' }))))];
};
/** Gold with wings of glass and a stone below. */
const seraph = (g) => {
  const feather = (x, y, turn, long, wide, fill) => node('g', { transform: `translate(${x} ${y}) rotate(${turn})` }, shape(`M0 0C${-wide} ${-long * .3} ${-wide * .9} ${-long * .72} 0 ${-long}C${wide * .75} ${-long * .66} ${wide * .7} ${-long * .25} 0 0z`, fill, '#3A3F86', 1.6), shape(`M0 ${-long * .12}L0 ${-long * .8}`, 'none', '#FFF', 1.1, { 'stroke-opacity': '.55' }));
  const ice = `url(#${g}w)`, deep = `url(#${g}d)`, gold = `url(#${g}g)`;
  const wing = () => node('g', {}, moving('beat', feather(23, 104, -44, 49, 8.5, ice), feather(24, 111, -64, 44, 8, ice), feather(31, 117, -86, 36, 7, deep), feather(36, 121, -106, 26, 6, deep), feather(18, 96, -26, 34, 6.5, deep), feather(22, 108, -55, 24, 6, '#8FA2F2'), feather(28, 115, -78, 20, 5, '#B7C3FF')),
    moving('lift', ...[[33, 28, -34, 31, 6], [27, 34, -50, 24, 5.5], [40, 23, -17, 23, 5]].map(([x, y, t, l, w]) => node('g', { transform: `translate(${x} ${y}) rotate(${t})` }, shape(`M0 0C${-w} ${-l * .3} ${-w} ${-l * .7} 0 ${-l}C${w * .7} ${-l * .6} ${w * .7} ${-l * .25} 0 0z`, gold, '#8A4A1C', 1.6)))));
  return [node('defs', {}, fade(g + 'w', ['#FFFFFF', '#F3B6FF', '#7FA6FF']), fade(g + 'd', ['#C9A6FF', '#5B6BD8']), fade(g + 'g', ['#FFF3D6', '#F0A868'])), ...both(wing), line('#8A4A1C', 10), line(`url(#${g})`, 7.4), line('#FFF6E0', 1.4, { x: '14.6', y: '14.6', width: '110.8', height: '110.8', rx: '39.4', 'stroke-opacity': '.8' }),
    shape('M57 20L70 5L83 20Q70 14 57 20z', gold, '#8A4A1C', 1.8), shape('M44 124Q58 122 70 138Q82 122 96 124Q82 130 70 147Q58 130 44 124z', gold, '#8A4A1C', 1.8),
    moving('throb', shape('M70 109L81 122L70 137L59 122z', '#FF8AF0', '#FF8AF0', 7, { 'fill-opacity': '.25', 'stroke-opacity': '.25' })), shape('M70 109L81 122L70 137L59 122z', '#E356D8', '#8A2C8E', 2), shape('M70 109L76 122L70 137L64 122z', '#FFC4F8', 'none'),
    moving('glint', sparkle(9, 22, 6), sparkle(131, 22, 6)), moving('glint late', sparkle(20, 5, 4), sparkle(120, 5, 4))];
};
// name, what it means, how people get it, two colours, and what sits on the ring
export const RELICS = {
  frostfall: ['Frostfall', 'Here for the first Christmas.', 'Open Converune before 1 January 2027. Then never again.', '#FFFFFF', '#38A9E8', () => [flake(27, 25, 13), flake(116, 110, 9), flake(114, 30, 5)]],
  'founders-ember': ["Founder's Ember", 'Built a rune that people came to.', 'Own a rune with 5 other people in it.', '#FFE28A', '#E0492F', () => [flame(70, 14, 1.25), flame(48, 20, .75), flame(92, 20, .75)]],
  reactor: ['Reactor', 'Keeps coming back.', 'Write on 5 different days. It moves.', '#59636D', '#232A30', reactor],
  seraph: ['Seraph', 'Runs a rune where people talk.', 'Own a rune where 3 other people have written. It moves.', '#FFE3A8', '#D9824A', seraph],
};
const flower = (x, y, r, petal) => node('g', {}, ...[0, 1, 2, 3, 4].map((i) => dot(x + r * .72 * Math.sin(i * 1.2566), y - r * .72 * Math.cos(i * 1.2566), r * .55, petal, { stroke: '#08211C', 'stroke-opacity': '.25', 'stroke-width': '1' })), dot(x, y, r * .42, '#FFD166'));
const leaf = (x, y, turn) => shape('M0 11C-9 4 -8 -7 0 -13C8 -7 9 4 0 11z', '#3FAE6A', '#1C6B41', 2, { transform: `translate(${x} ${y}) rotate(${turn})` });
// name, the colours that run across it, and how it is drawn with them
export const BORDERS = {
  sunset: ['Sunset', ['#FFC24B', '#FF5F7E', '#8A4DFF'], (c) => [line(c, 8)]],
  'northern-lights': ['Northern lights', ['#5CF2B8', '#2FB6E8', '#9A6BFF'], (c) => [line(c, 8)]],
  gold: ['Gold', ['#FFF0B0', '#D99A1C', '#FFE08A'], (c) => [line('#7A4E08', 11), line(c, 8), line('#7A4E08', 1.5)]],
  neon: ['Neon', ['#FF7AF0', '#FF3DB8', '#FF7AF0'], (c) => [line('#FF3DB8', 15, { 'stroke-opacity': '.22' }), line('#FF3DB8', 10, { 'stroke-opacity': '.4' }), line(c, 5), line('#FFF', 1.8)]],
  candy: ['Candy cane', ['#E5304B', '#E5304B', '#E5304B'], (c) => [line(c, 9), pattern('#FFF', 9, '3 3')]],
  beads: ['Beads', ['#3DDC97', '#38A9E8', '#FF6B8B'], (c) => [pattern(c, 11, '0 6', { 'stroke-linecap': 'round' }), pattern('#FFD166', 7, '0 6', { 'stroke-linecap': 'round', 'stroke-dashoffset': '3' })]],
  rope: ['Rope', ['#D9A866', '#B57E3E', '#D9A866'], (c) => [line('#6B4319', 10), pattern(c, 7.5, '3.2 .8')]],
  blocks: ['Blocks', ['#6FA0FF', '#7C5CFF', '#3DDC97'], (c) => [pattern(c, 10, '4 2'), pattern('#FFD166', 5, '2 4', { 'stroke-dashoffset': '-4' })]],
};
// name, and what sits on the picture. The picture runs from 20 to 120 both ways.
export const DECORATIONS = {
  'cat-ears': ['Cat ears', () => both(() => node('g', {}, shape('M23 46C18 28 19 10 25 1C38 5 52 13 60 23C44 23 31 31 23 46z', '#3B3550', '#1E1A2E'), shape('M28 32C25 22 26 14 28 9C36 12 43 16 48 21C40 22 33 26 28 32z', '#FF9DB5', 'none')))],
  'bunny-ears': ['Bunny ears', () => both(() => node('g', { transform: 'rotate(-10 48 26)' }, node('ellipse', { cx: '48', cy: '11', rx: '10', ry: '18', fill: '#FFF', stroke: '#B9AEC4', 'stroke-width': '3' }), node('ellipse', { cx: '48', cy: '13', rx: '4.5', ry: '11', fill: '#FFB3C7' })))],
  horns: ['Little horns', () => both(() => shape('M30 34C20 26 16 12 21 1C27 11 38 14 50 22C42 23 35 27 30 34z', '#E5304B', '#7E1024'))],
  crown: ['Crown', () => [shape('M42 29L36 3L54 14L70 -3L86 14L104 3L98 29Q70 22 42 29z', '#FFD166', '#9A6208'), dot(70, 16, 4.5, '#E5304B'), dot(52, 20, 3.2, '#38A9E8'), dot(88, 20, 3.2, '#38A9E8')]],
  'flower-crown': ['Flower crown', () => [shape('M22 42C30 18 110 18 118 42', 'none', '#3FAE6A', 5), flower(24, 38, 11, '#FF9DB5'), flower(44, 23, 12, '#FFF'), flower(70, 18, 14, '#FF6B8B'), flower(96, 23, 12, '#FFF'), flower(116, 38, 11, '#C9A6FF')]],
  laurel: ['Laurel', () => both(() => node('g', {}, leaf(18, 54, 8), leaf(15, 74, -6), leaf(19, 94, -24), leaf(31, 111, -48), leaf(50, 121, -74)))],
  headphones: ['Headphones', () => [shape('M17 66C12 -8 128 -8 123 66', 'none', '#1E2A3A', 10), shape('M17 66C12 -8 128 -8 123 66', 'none', '#5B86FF', 5), ...both(() => node('g', {}, node('rect', { x: '6', y: '54', width: '20', height: '38', rx: '9', fill: '#5B86FF', stroke: '#1E2A3A', 'stroke-width': '3' }), shape('M16 64v18', 'none', '#FFF', 3)))]],
  stars: ['Stars', () => [sparkle(26, 26, 17), sparkle(114, 112, 15), sparkle(117, 30, 9), sparkle(24, 112, 8), sparkle(48, 13, 6)]],
};
/** What somebody wears: one relic or border, one decoration, or both with a plus between them. Anything this version cannot draw is left out. */
export function looks(id) {
  const ids = String(id ?? '').split('+'), own = (o, x) => Object.hasOwn(o, x);
  return { round: ids.find((x) => own(RELICS, x) || own(BORDERS, x)) ?? null, on: ids.find((x) => own(DECORATIONS, x)) ?? null };
}
const joined = ({ round, on }) => [round, on].filter(Boolean).join('+') || null;
export const wearable = (id) => joined(looks(id));
/** Puts one thing on in its own place, or takes it off if it was there. */
export function swap(id, one) { const now = looks(id), place = Object.hasOwn(DECORATIONS, one) ? 'on' : 'round'; now[place] = now[place] === one ? null : one; return joined(now); }
let count = 0;
/** The drawing itself. For the eye only: whoever offers it also says its name. Its box is wider than the picture it goes round. */
export function ring(id) {
  const { round, on } = looks(id), g = 'rlc' + ++count, relic = RELICS[round], border = BORDERS[round], colours = relic ? [relic[3], relic[4]] : border?.[1] ?? [];
  return node('svg', { viewBox: '0 0 140 140', class: 'relic', 'data-relic': id, 'aria-hidden': 'true' },
    ...(colours.length ? [node('defs', {}, node('linearGradient', { id: g, x1: '0', y1: '0', x2: '1', y2: '1' }, ...colours.map((c, i) => node('stop', { offset: i / (colours.length - 1), 'stop-color': c }))))] : []),
    ...(relic ? [line(`url(#${g})`, 7), ...relic[5](g)] : border ? border[2](`url(#${g})`) : []), ...(on ? DECORATIONS[on][1]() : []));
}
