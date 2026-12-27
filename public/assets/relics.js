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
const flower = (x, y, r, petal) => node('g', {}, ...[0, 1, 2, 3, 4].map((i) => dot(x + r * .72 * Math.sin(i * 1.2566), y - r * .72 * Math.cos(i * 1.2566), r * .55, petal, { stroke: '#08211C', 'stroke-opacity': '.25', 'stroke-width': '1' })), dot(x, y, r * .42, '#FFD166'));
const leaf = (x, y, turn) => shape('M0 11C-9 4 -8 -7 0 -13C8 -7 9 4 0 11z', '#3FAE6A', '#1C6B41', 2, { transform: `translate(${x} ${y}) rotate(${turn})` });
const at = (x, y, turn, size, ...kids) => node('g', { transform: `translate(${x} ${y}) rotate(${turn}) scale(${size})` }, ...kids);
/** Clouds, and lightning that strikes now and then. */
const storm = (g) => {
  const cloud = (x, y, s, c = '#5A6785') => at(x, y, 0, s, shape('M-17 8A8 8 0 0 1 -15 -7A11 11 0 0 1 5 -12A9 9 0 0 1 17 -3A7 7 0 0 1 14 8z', c, '#1B2136', 2.6), shape('M-10 -5A8 8 0 0 1 1 -9', 'none', '#B9C6E6', 2, { 'stroke-opacity': '.8' }));
  const bolt = (x, y, s, t) => at(x, y, t, s, shape('M3 -15L-7 2H0L-4 16L9 -4H2L8 -15z', '#FFE45C', '#A8660A', 2));
  return [line('#1B2136', 12), line(`url(#${g})`, 8), moving('run slow', pattern('#8FA3D6', 2.4, '5 11', { 'stroke-linecap': 'round' }), pattern('#DCE6FF', 1.4, '2 30', { 'stroke-linecap': 'round', 'stroke-dashoffset': '-9' })),
    moving('strike', bolt(21, 55, 1.05, 8)), moving('strike late', bolt(119, 98, 1.05, -6)), moving('drift', cloud(34, 21, 1.15), cloud(60, 14, .8, '#75839F')), moving('drift back', cloud(108, 117, 1.15), cloud(82, 125, .8, '#75839F'))];
};
/** Bulbs that take turns, like the front of an old arcade. */
const arcade = (g) => {
  const heart = (x, y, s) => at(x, y, 0, s, node('path', { d: 'M-9 -8h6v3h6v-3h6v3h3v6h-3v3h-3v3h-3v3h-6v-3h-3v-3h-3v-3h-3v-6h3z', fill: '#FF4D6D', stroke: '#4A0D2C', 'stroke-width': '2.4', transform: 'translate(0 1)' }), node('rect', { x: '-6', y: '-4', width: '3', height: '3', fill: '#FFF' }));
  return [line('#2A0F4F', 15), line(`url(#${g})`, 11), line('#2A0F4F', 6.5), moving('blink', pattern('#FFE45C', 5, '0 8', { 'stroke-linecap': 'round' })), moving('blink late', pattern('#4DF3FF', 5, '0 8', { 'stroke-linecap': 'round', 'stroke-dashoffset': '-4' })),
    heart(48, 15, 1.05), moving('throb', heart(70, 13, 1.35)), heart(92, 15, 1.05)];
};
/** Water that runs, and two fish in it. */
const tide = (g) => {
  const fish = (x, y, t, a, b) => at(x, y, t, 1.05, shape('M-11 0L-21 -8Q-18 0 -21 8z', b, '#08304A', 2), shape('M-13 0Q-2 -12 14 0Q-2 12 -13 0z', a, '#08304A', 2.2), shape('M-3 -6Q1 0 -3 6', 'none', '#FFF', 2.6), dot(7, -1.5, 1.9, '#08304A')), bubble = (x, y, r) => dot(x, y, r, '#D9FBFF', { 'fill-opacity': '.35', stroke: '#D9FBFF', 'stroke-width': '1.6' });
  return [line('#08304A', 14), line(`url(#${g})`, 11), moving('run slow', pattern('#9BF1FF', 3, '4 8', { 'stroke-linecap': 'round' }), pattern('#FFF', 1.8, '2 14', { 'stroke-linecap': 'round', 'stroke-dashoffset': '-7' })),
    shape('M8 104Q14 94 22 100Q30 90 38 102Q42 116 54 122Q30 134 14 122Q4 114 8 104z', '#38C6F0', '#08304A', 2.4), shape('M13 109Q18 101 24 107Q31 99 36 109', 'none', '#FFF', 2.6), moving('bob', fish(110, 119, -24, '#FF9F45', '#FF6B3D')), moving('bob late', fish(28, 22, 152, '#FFD84D', '#FFB02E')), moving('rise', bubble(122, 82, 3.4), bubble(127, 66, 2.4)), moving('rise late', bubble(17, 74, 3), bubble(13, 60, 2))];
};
/** A branch in flower, and petals that come down. */
const blossom = (g) => {
  const petal = (x, y, t, s) => at(x, y, t, s, shape('M0 -6C5 -3 4 4 0 6C-4 4 -5 -3 0 -6z', '#FFC2D6', '#D0608A', 1.4)), bloom = (x, y, r, c = '#FFB3CB') => flower(x, y, r, c);
  return [line('#4A2A1C', 9), line(`url(#${g})`, 5.5), pattern('#4A2A1C', 5.5, '.6 7.4'), shape('M20 44Q8 34 6 18M112 20Q124 14 130 4M24 104Q12 112 8 124', 'none', '#6B3F2A', 4), leaf(9, 38, -50), leaf(126, 22, 60), leaf(40, 126, -100), leaf(126, 92, 150),
    bloom(26, 25, 14), bloom(46, 15, 10, '#FFD9E6'), bloom(10, 16, 8, '#FFD9E6'), bloom(17, 50, 9), bloom(114, 22, 11, '#FFD9E6'), bloom(130, 8, 7), bloom(112, 116, 14), bloom(92, 125, 9, '#FFD9E6'), bloom(124, 98, 9), bloom(20, 112, 10, '#FFD9E6'),
    moving('fall', petal(60, 22, 30, 1), petal(121, 48, -20, .9)), moving('fall late', petal(20, 62, 60, 1), petal(100, 20, 10, .8)), moving('fall last', petal(132, 60, 40, .9), petal(8, 70, -30, .8))];
};
/** A comet that goes all the way round, past a planet and a moon. */
const orbit = (g) => [line('#120B33', 13), line(`url(#${g})`, 9.5), moving('blink', pattern('#FFF', 1.6, '0 7.4', { 'stroke-linecap': 'round' })), moving('blink late', pattern('#C9B8FF', 2.2, '0 13.7', { 'stroke-linecap': 'round', 'stroke-dashoffset': '-3' })),
  moving('run', pattern('#6FE7FF', 5, '20 76', { 'stroke-opacity': '.25', 'stroke-linecap': 'round', 'stroke-dashoffset': '18' }), pattern('#6FE7FF', 5, '11 85', { 'stroke-opacity': '.5', 'stroke-linecap': 'round', 'stroke-dashoffset': '10' }), pattern('#6FE7FF', 12, '0 96', { 'stroke-linecap': 'round' }), pattern('#FFF', 7, '0 96', { 'stroke-linecap': 'round' })),
  moving('bob', at(112, 27, -18, 1, node('path', { d: 'M-23 3A23 7 0 0 1 23 -3', fill: 'none', stroke: '#FFE3A8', 'stroke-width': '4' }), dot(0, 0, 14, '#FF9F6B', { stroke: '#120B33', 'stroke-width': '2.4' }), shape('M-12 -4Q0 1 12 -5M-11 6Q0 10 10 6', 'none', '#FFD0A8', 3), node('path', { d: 'M-23 3A23 7 0 0 0 23 -3', fill: 'none', stroke: '#120B33', 'stroke-width': '7' }), node('path', { d: 'M-23 3A23 7 0 0 0 23 -3', fill: 'none', stroke: '#FFE3A8', 'stroke-width': '4' }))),
  moving('bob late', at(26, 114, 0, 1, dot(0, 0, 9.5, '#D7DBEE', { stroke: '#120B33', 'stroke-width': '2.4' }), dot(-3, -2, 2.4, '#A9AECB'), dot(3.5, 3, 1.8, '#A9AECB'), dot(3, -4, 1.2, '#A9AECB')))];
/** Curled round the picture with its head at the top, breathing a little fire. */
const dragon = (g) => {
  const wing = at(-9, 0, 0, 1, moving('beat', shape('M21 92Q2 84 -8 60Q2 64 6 61Q4 50 -2 42Q12 48 16 56Q18 48 15 40Q28 56 25 80z', '#C93A4B', '#3B0A18', 2.6), shape('M21 90Q6 78 -5 62M22 86Q12 66 0 45M23 82Q21 60 16 44', 'none', '#3B0A18', 1.6)));
  return [wing, node('g', { transform: 'translate(140 0) scale(-1 1)' }, wing.cloneNode(true)), line('#0D3320', 15), line(`url(#${g})`, 11.5), pattern('#0D3320', 11.5, '.5 2.5', { 'stroke-opacity': '.5' }), line('#C8F08A', 2.6, { x: '20', y: '20', width: '100', height: '100', rx: '34' }),
    ...[[40, 124, 186], [58, 126, 180], [76, 126, 180], [94, 125, 174]].map(([x, y, t]) => at(x, y, t, 1, shape('M-6 2L0 -9L6 2z', '#FFC94D', '#0D3320', 1.8))), shape('M108 119Q124 120 132 132Q136 126 139 124Q140 134 135 141Q128 141 121 138Q126 136 127 134Q118 128 104 126z', '#3FAE5A', '#0D3320', 2.2),
    moving('puff', at(20, 30, -128, 1.3, node('path', { d: 'M0 -20C8 -10 11 -3 9 5a9 9 0 0 1-18 0C-11 -3 -5 -9 0 -20z', fill: '#FF8A2B', stroke: '#C5301A', 'stroke-width': '2' }), node('path', { d: 'M0 -9C4 -4 5 0 4 4a4 4 0 0 1-8 0C-5 0 -3 -4 0 -9z', fill: '#FFE45C' }))),
    moving('nod', shape('M68 1Q82 -10 92 -7Q84 0 82 9z', '#FFC94D', '#0D3320', 2.2), shape('M60 0Q70 -13 80 -12Q74 -4 74 6z', '#FFC94D', '#0D3320', 2.2), shape('M92 14Q86 1 68 1Q56 0 46 9Q36 11 29 19Q27 25 33 27L48 28Q58 32 70 30Q86 29 92 14z', '#4CC46A', '#0D3320', 2.8), shape('M31 23Q42 24 52 21', 'none', '#0D3320', 2.2), shape('M38 23.5L40 28L43 23z', '#FFF', '#0D3320', 1), dot(35, 17, 1.6, '#0D3320'), dot(60, 12, 5, '#FFE45C', { stroke: '#0D3320', 'stroke-width': '2' }), shape('M60.500 8.500V15.500', 'none', '#0D3320', 2.4), shape('M52 5Q60 3 67 9', 'none', '#0D3320', 2.8))];
};
/** Fireworks over a night sky, for whoever was here when the year turned. */
const midnight = (g) => {
  const burst = (x, y, r, c) => node('g', {}, ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const dx = Math.sin(i * .7854), dy = -Math.cos(i * .7854); return shape(`M${x + dx * r * .35} ${y + dy * r * .35}L${x + dx * r} ${y + dy * r}`, 'none', c, 2.6); }), ...[0, 1, 2, 3].map((i) => dot(x + r * 1.25 * Math.sin(i * 1.5708 + .39), y - r * 1.25 * Math.cos(i * 1.5708 + .39), 1.6, c)), dot(x, y, 2.4, '#FFF'));
  return [line('#0B0F2E', 13), line(`url(#${g})`, 9), moving('blink', pattern('#FFF', 1.8, '0 6', { 'stroke-linecap': 'round' })), moving('blink late', pattern('#FFD166', 2.4, '0 12', { 'stroke-linecap': 'round', 'stroke-dashoffset': '-3' })),
    moving('throb', burst(25, 24, 15, '#FF5FA2')), moving('glint', burst(117, 32, 12, '#5CF2B8')), moving('glint late', burst(112, 116, 15, '#FFD166'), burst(22, 108, 9, '#7FB4FF'))];
};
// name, what it means, how people get it, two colours, and what sits on the ring
export const RELICS = {
  frostfall: ['Frostfall', 'Here for the first Christmas.', 'Open Converune before 1 January 2027. Then never again.', '#FFFFFF', '#38A9E8', () => [flake(27, 25, 13), flake(116, 110, 9), flake(114, 30, 5)]],
  'founders-ember': ["Founder's Ember", 'Built a rune that people came to.', 'Own a rune with 5 other people in it.', '#FFE28A', '#E0492F', () => [flame(70, 14, 1.25), flame(48, 20, .75), flame(92, 20, .75)]],
  midnight: ['Midnight', 'Here when 2027 began.', 'Send a message on 31 December or 1 January. Then never again.', '#4A3FB0', '#141A4A', midnight],
  reactor: ['Reactor', 'Dark metal and light, got with coins.', 'Costs 50 coins. It moves.', '#59636D', '#232A30', reactor],
  seraph: ['Seraph', 'Gold and crystal wings, got with coins.', 'Costs 100 coins. It moves.', '#FFE3A8', '#D9824A', seraph],
  storm: ['Storm', 'Clouds with lightning in them, got with coins.', 'Costs 60 coins. It moves.', '#7C8BB5', '#39456B', storm],
  arcade: ['Arcade', 'Bulbs that take turns, got with coins.', 'Costs 60 coins. It moves.', '#FF3DB8', '#6A5BFF', arcade],
  tide: ['Tide', 'Running water and two fish, got with coins.', 'Costs 80 coins. It moves.', '#3FD0F5', '#1769C9', tide],
  blossom: ['Blossom', 'A branch in flower, got with coins.', 'Costs 80 coins. It moves.', '#9A6242', '#6B3F2A', blossom],
  orbit: ['Orbit', 'A comet that goes all the way round, got with coins.', 'Costs 120 coins. It moves.', '#4B2FA8', '#1D1457', orbit],
  dragon: ['Dragon', 'It guards you, got with coins.', 'Costs 200 coins. It moves.', '#6BDD7E', '#1F8A4C', dragon],
};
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
/** Decorations that are got with coins. All of them move. */
export const EXTRAS = {
  halo: ['Halo', () => [moving('bob', node('ellipse', { cx: '70', cy: '4', rx: '31', ry: '9', fill: 'none', stroke: '#FFE45C', 'stroke-width': '13', 'stroke-opacity': '.28' }), node('ellipse', { cx: '70', cy: '4', rx: '31', ry: '9', fill: 'none', stroke: '#B97A0C', 'stroke-width': '8' }), node('ellipse', { cx: '70', cy: '4', rx: '31', ry: '9', fill: 'none', stroke: '#FFD84D', 'stroke-width': '5' }), shape('M46 -1Q56 -5 68 -5', 'none', '#FFF', 2.2))]],
  propeller: ['Propeller cap', () => [shape('M34 28C34 4 106 4 106 28z', '#38A9E8', '#14304A', 3), shape('M58 27C57 14 62 9 70 9.500C78 9 83 14 82 27z', '#FFD166', '#14304A', 2.4), shape('M34 28C34 16 46 10.500 62 10C56 14 54 20 54 28z', '#E5304B', '#14304A', 2.4), shape('M106 28C106 16 94 10.500 78 10C84 14 86 20 86 28z', '#3DDC97', '#14304A', 2.4), shape('M28 28Q70 20 112 28Q114 34 108 34Q70 26 32 34Q26 34 28 28z', '#14304A', '#14304A', 2), shape('M70 9V-1', 'none', '#14304A', 4), at(70, -3, 0, 1, moving('whirl', shape('M0 0C-8 -8 -26 -7 -28 0C-26 6 -8 5 0 0z', '#E5304B', '#14304A', 2.2), shape('M0 0C8 -8 26 -7 28 0C26 6 8 5 0 0z', '#FFD166', '#14304A', 2.2))), dot(70, -3, 4, '#FFF', { stroke: '#14304A', 'stroke-width': '2.2' })]],
  ghost: ['Little ghost', () => [moving('bob', at(112, 22, 10, 1.1, shape('M-17 19V-3C-17 -26 17 -26 17 -3V19L11 14L6 20L0 14L-6 20L-11 14z', '#F6F3FF', '#5B5478', 2.8), node('ellipse', { cx: '-6', cy: '-5', rx: '2.8', ry: '4.200', fill: '#2B2540' }), node('ellipse', { cx: '6', cy: '-5', rx: '2.8', ry: '4.200', fill: '#2B2540' }), node('ellipse', { cx: '0', cy: '4', rx: '3', ry: '3.6', fill: '#2B2540' }), dot(-11, 2, 2.6, '#FFB3C7'), dot(11, 2, 2.6, '#FFB3C7')))]],
  'wizard-hat': ['Wizard hat', () => [at(70, 22, -8, 1, shape('M-26 4C-18 -14 -12 -26 6 -38C12 -40 20 -36 22 -30C14 -31 12 -28 14 -22C18 -12 22 -4 26 4z', '#5B3FD6', '#1D1250', 3), shape('M-43 7C-30 -2 30 -2 43 7C30 16 -30 16 -43 7z', '#6F52EE', '#1D1250', 3), shape('M-25 1C-12 -4 12 -4 25 1L23 -6C10 -11 -12 -11 -22 -6z', '#FFD166', '#1D1250', 2)), moving('glint', sparkle(62, 3, 6), sparkle(100, 6, 5)), moving('glint late', sparkle(78, -7, 5), sparkle(38, 8, 5))]],
  butterflies: ['Butterflies', () => { const fly = (x, y, t, s, a, b, late) => at(x, y, t, s, moving('flap' + late, ...[-1, 1].map((k) => node('g', { transform: `scale(${k} 1)` }, shape('M1 -1C4 -16 20 -18 20 -8C20 -1 10 2 1 1z', a, '#2B1B4D', 2), shape('M1 1C10 1 16 6 13 12C9 17 2 10 1 3z', b, '#2B1B4D', 2), dot(13, -9, 2.2, '#FFF')))), shape('M0 -7V9', 'none', '#2B1B4D', 3.4), shape('M0 -7Q-3 -13 -6 -14M0 -7Q3 -13 6 -14', 'none', '#2B1B4D', 1.5)); return [fly(28, 22, -24, 1.05, '#FF8AD0', '#C46BFF', ''), fly(118, 40, 28, .8, '#5CC8FF', '#6F7BFF', ' late'), fly(108, 118, 14, .95, '#FFC24B', '#FF7A4D', ' last')]; }],
};
/** The relics that are got with coins, so they are offered in the shop and not listed as something to earn. */
export const SOLD = Object.keys(RELICS).filter((id) => RELICS[id][2].startsWith('Costs '));
export const nameOf = (id) => (RELICS[id] ?? BORDERS[id] ?? DECORATIONS[id] ?? EXTRAS[id])?.[0] ?? null;
/** What somebody wears: one relic or border, one decoration, or both with a plus between them. Anything this version cannot draw is left out. */
export function looks(id) {
  const ids = String(id ?? '').split('+'), own = (o, x) => Object.hasOwn(o, x);
  return { round: ids.find((x) => own(RELICS, x) || own(BORDERS, x)) ?? null, on: ids.find((x) => own(DECORATIONS, x) || own(EXTRAS, x)) ?? null };
}
const joined = ({ round, on }) => [round, on].filter(Boolean).join('+') || null;
export const wearable = (id) => joined(looks(id));
/** Puts one thing on in its own place, or takes it off if it was there. */
export function swap(id, one) { const now = looks(id), place = Object.hasOwn(DECORATIONS, one) || Object.hasOwn(EXTRAS, one) ? 'on' : 'round'; now[place] = now[place] === one ? null : one; return joined(now); }
let count = 0;
/** The drawing itself. For the eye only: whoever offers it also says its name. Its box is wider than the picture it goes round. */
export function ring(id) {
  const { round, on } = looks(id), g = 'rlc' + ++count, relic = RELICS[round], border = BORDERS[round], colours = relic ? [relic[3], relic[4]] : border?.[1] ?? [];
  return node('svg', { viewBox: '0 0 140 140', class: 'relic', 'data-relic': id, 'aria-hidden': 'true' },
    ...(colours.length ? [node('defs', {}, node('linearGradient', { id: g, x1: '0', y1: '0', x2: '1', y2: '1' }, ...colours.map((c, i) => node('stop', { offset: i / (colours.length - 1), 'stop-color': c }))))] : []),
    ...(relic ? [line(`url(#${g})`, 7), ...relic[5](g)] : border ? border[2](`url(#${g})`) : []), ...(on ? (DECORATIONS[on] ?? EXTRAS[on])[1]() : []));
}
