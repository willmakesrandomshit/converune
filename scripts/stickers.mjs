// Draws Converune's own stickers: Pip, a little rune stone with arms, feet and a face. Run `node scripts/stickers.mjs` after changing one.
// Everything moves with CSS inside the picture, so they play anywhere an image does and hold still where less movement is asked for.
import { writeFileSync } from 'node:fs';
const INK = '#2a1b3d';
const SKINS = { mint: ['#b8ffe0', '#38cf9b', '#0f6b52'], sun: ['#fff0a6', '#ffbe2e', '#9a5b00'], rose: ['#ffd3e2', '#ff7fae', '#a81e5c'], grape: ['#ded2ff', '#8f6dff', '#3f228f'], sky: ['#c8ecff', '#4fb4ff', '#0f558f'], ice: ['#dbe6fb', '#88a6e0', '#34497f'], flame: ['#ffc7a6', '#ff5c3d', '#8f1d0c'], moon: ['#e6e3f5', '#a59ccd', '#453c75'], leaf: ['#d8ffb3', '#63d050', '#1f6b18'], peach: ['#ffe4c4', '#ffab5e', '#8f4a0c'] };
const BODY = 'M120 48c47 0 76 36 76 83 0 40-27 62-76 62s-76-22-76-62c0-47 29-83 76-83z';
const path = (d, stroke, w, fill = 'none', more = '') => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
/** A limb: an outlined tube with a mitten on the end. `cls` turns it about its shoulder. */
const arm = (s, [x, y], [cx, cy], [hx, hy], cls = '') => `<g class="${cls}" style="transform-origin:${x}px ${y}px">${path(`M${x} ${y}Q${cx} ${cy} ${hx} ${hy}`, s[2], 21)}${path(`M${x} ${y}Q${cx} ${cy} ${hx} ${hy}`, s[1], 12)}<circle cx="${hx}" cy="${hy}" r="13" fill="${s[0]}" stroke="${s[2]}" stroke-width="5"/></g>`;
const eyeOpen = (x, y = 118, look = 0) => `<g class="blink" style="transform-origin:${x}px ${y}px"><ellipse cx="${x}" cy="${y}" rx="12.5" ry="16" fill="${INK}"/><circle cx="${x + 4 + look}" cy="${y - 6}" r="5.5" fill="#fff"/><circle cx="${x - 4 + look}" cy="${y + 7}" r="2.8" fill="#fff" opacity=".85"/></g>`;
const E = {
  open: eyeOpen(93) + eyeOpen(147),
  glad: path('M80 122q13-20 26 0', INK, 8) + path('M134 122q13-20 26 0', INK, 8),
  squeeze: path('M80 108l22 11-22 11', INK, 8) + path('M160 108l-22 11 22 11', INK, 8),
  shut: path('M80 118q13 12 26 0', INK, 7) + path('M134 118q13 12 26 0', INK, 7),
  side: eyeOpen(93, 118, -3) + eyeOpen(147, 118, -3) + path('M78 106h30M132 106h30', INK, 7),
};
const M = {
  smile: path('M102 148q18 18 36 0', INK, 7),
  grin: `<g class="mouth" style="transform-origin:120px 144px">${path('M94 144h52q-4 36-26 36t-26-36z', INK, 6, '#4a1030')}<path d="M104 170q16-15 32 0q-16 13-32 0z" fill="#ff6f8d"/><path d="M99 147h42l-2 7H101z" fill="#fff"/></g>`,
  sad: path('M103 164q17-17 34 0', INK, 7),
  grit: path('M98 152h44v18H98z', INK, 6, '#fff') + path('M112 152v18M128 152v18M98 161h44', INK, 3),
  snore: `<ellipse class="mouth" style="transform-origin:120px 158px" cx="120" cy="158" rx="11" ry="13" fill="#4a1030" stroke="${INK}" stroke-width="5"/>`,
  flat: path('M104 158h32', INK, 7),
};
const heart = (x, y, k, cls = '', fill = '#ff3d78') => `<g transform="translate(${x} ${y}) scale(${k})"><g class="${cls}"><path d="M0 16C-22 0-20-18-8-18C-3-18 0-14 0-10C0-14 3-18 8-18C20-18 22 0 0 16z" fill="${fill}" stroke="#fff" stroke-width="4" paint-order="stroke"/><ellipse cx="-8" cy="-10" rx="4" ry="3" fill="#fff" opacity=".8"/></g></g>`;
const star = (x, y, k, cls = '', fill = '#ffcf33') => `<g transform="translate(${x} ${y}) scale(${k})"><g class="${cls}"><path d="M0-16C2-5 5-2 16 0C5 2 2 5 0 16C-2 5-5 2-16 0C-5-2-2-5 0-16z" fill="${fill}" stroke="#fff" stroke-width="3" paint-order="stroke"/></g></g>`;
// Lettering drawn as strokes, so it looks the same on every device.
const GLYPH = { h: [20, 'M2 0V30M2 17Q4 10 10 11Q18 11 18 19V30'], i: [8, 'M4 12V30M4 1V3'], '!': [8, 'M4 0V19M4 28V30'], L: [18, 'M2 0V30H17'], O: [24, 'M12 0C-4 0-4 30 12 30C28 30 28 0 12 0Z'], G: [23, 'M21 5C8-6-2 4 1 17C4 33 21 33 21 19V17H12'], y: [20, 'M2 11L10 28M18 11L7 39'], a: [20, 'M17 15C12 8 2 11 2 21C2 32 14 33 17 25M18 11V30'], b: [20, 'M2 0V30M2 16C8 8 19 12 18 21C17 32 7 33 2 25'], r: [15, 'M3 11V30M3 19Q6 10 14 12'], t: [16, 'M6 3V24Q6 32 15 29M1 12H13'], Z: [20, 'M2 2H18L2 28H18'] };
const word = (text, fill, dark, y = 190, k = 1.25) => {
  const chars = [...text], width = chars.reduce((n, c) => n + GLYPH[c][0] + 11, -11) * k; let x = 120 - width / 2;
  return chars.map((c, i) => { const at = x; x += (GLYPH[c][0] + 11) * k; return `<g transform="translate(${at} ${y}) scale(${k})"><g class="letter" style="animation-delay:${i * .09}s">${path(GLYPH[c][1], '#fff', 17)}${path(GLYPH[c][1], dark, 11.5)}${path(GLYPH[c][1], fill, 6)}</g></g>`; }).join('');
};
const BASE = `
*{transform-box:view-box}
.body{animation:breathe 2s ease-in-out infinite;transform-origin:120px 196px}
.shadow{animation:shadow 2s ease-in-out infinite;transform-origin:120px 206px}
.blink{animation:blink 4s infinite}
.letter{animation:letter 2s ease-in-out infinite}
@keyframes breathe{0%,100%{transform:scale(1,1)}50%{transform:scale(1.025,.965)}}
@keyframes shadow{50%{transform:scaleX(1.04)}}
@keyframes blink{0%,44%,50%,100%{transform:scaleY(1)}47%{transform:scaleY(.08)}}
@keyframes letter{0%,30%,100%{transform:translateY(0)}12%{transform:translateY(-9px)}}
@keyframes hop{0%,100%{transform:translateY(0) scale(1.1,.88)}12%{transform:translateY(-4px) scale(.93,1.1)}42%{transform:translateY(-30px) scale(1,1)}72%{transform:translateY(-4px) scale(.94,1.08)}86%{transform:translateY(0) scale(1.1,.88)}}
@keyframes shrink{0%,100%{transform:scale(1.05)}42%{transform:scale(.62)}}
@keyframes tw{0%,100%{transform:scale(.25) rotate(0);opacity:.3}50%{transform:scale(1.15) rotate(45deg);opacity:1}}`;
function sticker(skin, { eyes, mouth, arms = '', behind = '', front = '', over = '', css = '', cheeks = true, sayY }) {
  const s = SKINS[skin];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="320" height="320"><style>${BASE}${css}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>
<defs><radialGradient id="g" cx=".36" cy=".28" r=".82"><stop offset="0" stop-color="${s[0]}"/><stop offset=".62" stop-color="${s[1]}"/><stop offset="1" stop-color="${s[2]}"/></radialGradient></defs>
<g class="shadow"><ellipse cx="120" cy="206" rx="60" ry="9" fill="#000" opacity=".16"/></g>
<g class="all">${behind}<g class="body">
${path(BODY, '#fff', 17, '#fff')}
<ellipse cx="90" cy="196" rx="19" ry="11" fill="${s[1]}" stroke="${s[2]}" stroke-width="5"/><ellipse cx="150" cy="196" rx="19" ry="11" fill="${s[1]}" stroke="${s[2]}" stroke-width="5"/>
${path(BODY, s[2], 6, 'url(#g)')}
<path d="M70 98C74 76 90 64 108 61" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round" opacity=".65"/><circle cx="66" cy="117" r="4.5" fill="#fff" opacity=".65"/>
${path('M121 64v26M121 68l13 8-13 9', s[2], 10)}${path('M121 64v26M121 68l13 8-13 9', '#fff', 4.5)}
${cheeks ? '<ellipse cx="74" cy="145" rx="13" ry="8" fill="#ff4f86" opacity=".38"/><ellipse cx="166" cy="145" rx="13" ry="8" fill="#ff4f86" opacity=".38"/>' : ''}
${eyes}${mouth}${front}${arms}</g></g>${over}</svg>`;
}
const down = (s) => arm(SKINS[s], [52, 146], [34, 156], [36, 176]) + arm(SKINS[s], [188, 146], [206, 156], [204, 176]);
export const STICKERS = {
  hi: sticker('mint', { eyes: E.open, mouth: M.grin, arms: arm(SKINS.mint, [52, 146], [34, 156], [36, 176]) + arm(SKINS.mint, [186, 134], [216, 126], [214, 88], 'wave'),
    over: `<g class="lines">${path('M222 62q8 6 9 16M208 52q12 0 19 6', '#0f6b52', 5)}</g>` + word('hi!', '#38cf9b', '#0f6b52', 186),
    css: '.wave{animation:wave 1s ease-in-out infinite}@keyframes wave{0%,100%{transform:rotate(-16deg)}50%{transform:rotate(24deg)}}.all{animation:sway 2s ease-in-out infinite;transform-origin:120px 200px}@keyframes sway{25%{transform:rotate(-4deg)}75%{transform:rotate(4deg)}}.lines{animation:flash 1s steps(1) infinite}@keyframes flash{50%{opacity:.15}}' }),
  lol: sticker('sun', { eyes: E.squeeze, mouth: M.grin, arms: arm(SKINS.sun, [54, 150], [46, 184], [88, 180], 'slap') + arm(SKINS.sun, [186, 150], [194, 184], [152, 180], 'slap'),
    over: ['tl', 'tr'].map((c, i) => `<g class="${c}"><path d="M${i ? 174 : 66} 118q${i ? 20 : -20} 8 ${i ? 24 : -24} 24q${i ? -20 : 20} 6 ${i ? -24 : 24}-24z" fill="#7ad0ff" stroke="#1d74b8" stroke-width="4" stroke-linejoin="round"/></g>`).join('') + word('LOL', '#ffbe2e', '#9a5b00', 188),
    css: '.all{animation:laugh .4s ease-in-out infinite;transform-origin:120px 200px}@keyframes laugh{0%,100%{transform:rotate(-7deg) translateY(0)}50%{transform:rotate(7deg) translateY(-7px)}}.mouth{animation:ha .2s infinite alternate}@keyframes ha{to{transform:scaleY(.82)}}.slap{animation:ha .4s infinite alternate}.tl{animation:tl .8s ease-in infinite}.tr{animation:tr .8s ease-in infinite}@keyframes tl{0%{transform:translate(6px,-4px);opacity:0}30%{opacity:1}100%{transform:translate(-30px,18px);opacity:0}}@keyframes tr{0%{transform:translate(-6px,-4px);opacity:0}30%{opacity:1}100%{transform:translate(30px,18px);opacity:0}}' }),
  love: sticker('rose', { eyes: heart(93, 118, 1.05, 'beat') + heart(147, 118, 1.05, 'beat'), mouth: M.smile, arms: arm(SKINS.rose, [54, 150], [52, 186], [96, 174], 'hug') + arm(SKINS.rose, [186, 150], [188, 186], [144, 174], 'hug'),
    front: heart(120, 187, 1.15, 'beat'), over: heart(38, 78, .9, 'f1') + heart(204, 66, 1.15, 'f2') + heart(184, 30, .65, 'f3') + heart(56, 34, .7, 'f4'),
    css: '.beat{animation:beat 1s ease-in-out infinite}@keyframes beat{0%,40%,100%{transform:scale(1)}15%{transform:scale(1.28)}28%{transform:scale(.95)}}.all{animation:sway 2s ease-in-out infinite;transform-origin:120px 200px}@keyframes sway{25%{transform:rotate(-6deg)}75%{transform:rotate(6deg)}}.f1,.f2,.f3,.f4{animation:float 2s ease-out infinite}.f2{animation-delay:-.5s}.f3{animation-delay:-1s}.f4{animation-delay:-1.5s}@keyframes float{0%{transform:translateY(34px) scale(.2);opacity:0}25%{opacity:1}100%{transform:translateY(-30px) scale(1.1);opacity:0}}' }),
  gg: sticker('grape', { eyes: E.glad, mouth: M.grin, arms: arm(SKINS.grape, [52, 146], [26, 150], [30, 120], 'pump') + arm(SKINS.grape, [188, 140], [214, 126], [204, 92], 'lift'),
    over: `<g class="all"><g class="lift" style="transform-origin:188px 140px">${path('M188 58h36v12q0 20-18 22q-18-2-18-22z', '#9a5b00', 5, '#ffcf33')}${path('M188 63q-13 0-10 10t12 8M224 63q13 0 10 10t-12 8M206 92v8M194 102h24', '#9a5b00', 5)}<path d="M196 64v10q1 8 6 11" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" opacity=".85"/></g></g>` + star(30, 62, 1, 's1') + star(214, 34, 1.2, 's2') + star(66, 32, .7, 's3') + word('GG', '#8f6dff', '#3f228f', 186, 1.45),
    css: '.all{animation:hop 1.2s ease-in-out infinite;transform-origin:120px 200px}.shadow{animation:shrink 1.2s ease-in-out infinite}.lift{animation:lift 1.2s ease-in-out infinite}@keyframes lift{40%{transform:translateY(-10px) rotate(-8deg)}}.pump{animation:pump .6s ease-in-out infinite}@keyframes pump{50%{transform:rotate(22deg)}}.s1,.s2,.s3{animation:tw 1.2s ease-in-out infinite}.s2{animation-delay:-.4s}.s3{animation-delay:-.8s}' }),
  party: sticker('sky', { eyes: E.glad, mouth: M.grin, arms: arm(SKINS.sky, [52, 140], [24, 130], [30, 96], 'al') + arm(SKINS.sky, [188, 140], [216, 130], [210, 96], 'ar'),
    front: `<g class="hat" style="transform-origin:142px 62px">${path('M112 62l48-48 14 62q-32 4-62-14z', '#a81e5c', 6, '#ff5fa2')}<path d="M130 45l33 9M121 55l49 15" stroke="#ffe066" stroke-width="6" stroke-linecap="round"/><circle cx="160" cy="14" r="10" fill="#ffe066" stroke="#9a5b00" stroke-width="4"/></g>`,
    over: Array.from({ length: 16 }, (_, i) => { const x = 20 + (i * 67) % 205, c = ['#ff5fa2', '#ffcf33', '#38cf9b', '#8f6dff', '#ff8a3d'][i % 5]; return `<g transform="translate(${x} 0)"><g class="c" style="animation-delay:${-(i * .37) % 2}s"><rect x="-4" y="-7" width="8" height="14" rx="2" fill="${c}"/></g></g>`; }).join('') + word('yay!', '#ff5fa2', '#a81e5c', 184),
    css: '.all{animation:hop 1s ease-in-out infinite;transform-origin:120px 200px}.shadow{animation:shrink 1s ease-in-out infinite}.al{animation:al .5s ease-in-out infinite alternate}.ar{animation:ar .5s ease-in-out infinite alternate}@keyframes al{to{transform:rotate(30deg)}}@keyframes ar{to{transform:rotate(-30deg)}}.hat{animation:hat 1s ease-in-out infinite}@keyframes hat{50%{transform:rotate(9deg) translateY(-4px)}}.c{animation:fall 2s linear infinite}@keyframes fall{0%{transform:translateY(-10px) rotate(0);opacity:0}10%{opacity:1}85%{opacity:1}100%{transform:translateY(215px) rotate(540deg);opacity:0}}' }),
  yes: sticker('leaf', { eyes: E.glad, mouth: M.smile, arms: arm(SKINS.leaf, [52, 146], [34, 156], [36, 176]) + `<g transform="translate(-9 0)"><g class="thumb" style="transform-origin:184px 152px">${path('M184 152Q206 160 210 144', '#1f6b18', 21)}${path('M184 152Q206 160 210 144', '#63d050', 12)}${path('M203 122V104q0-10 9-9t6 14l-2 10h9q12 2 9 13q6 7-1 14q3 9-7 12q-2 8-13 6l-16-3q-8-2-8-12v-17q1-8 14-10z', '#1f6b18', 5, '#d8ffb3')}${path('M216 132h10M216 146h9', '#1f6b18', 3.5)}</g></g>`,
    over: `<g class="tick"><circle cx="44" cy="68" r="27" fill="#1fae52" stroke="#fff" stroke-width="7"/>${path('M32 68l9 10 17-19', '#fff', 8, 'none', 'class="draw" pathLength="1"')}</g>` + star(214, 66, .8, 's1') + star(190, 40, .55, 's2'),
    css: '.all{animation:nod 1s ease-in-out infinite;transform-origin:120px 200px}@keyframes nod{30%{transform:translateY(8px) scale(1.07,.92)}55%{transform:translateY(-8px) scale(.96,1.05)}}.thumb{animation:thumb 1s cubic-bezier(.3,1.8,.5,1) infinite}@keyframes thumb{0%,100%{transform:rotate(12deg)}35%{transform:rotate(-14deg) scale(1.12)}}.tick{animation:pop 2s cubic-bezier(.3,1.7,.5,1) infinite;transform-origin:44px 68px}@keyframes pop{0%{transform:scale(0)}18%,88%{transform:scale(1)}100%{transform:scale(0)}}.draw{stroke-dasharray:1;animation:draw 2s ease-out infinite}@keyframes draw{0%,14%{stroke-dashoffset:1}32%,100%{stroke-dashoffset:0}}.s1,.s2{animation:tw 1s ease-in-out infinite}.s2{animation-delay:-.5s}' }),
  no: sticker('flame', { eyes: E.side, mouth: M.flat, cheeks: false, arms: arm(SKINS.flame, [52, 150], [86, 200], [164, 166]) + arm(SKINS.flame, [188, 150], [154, 204], [76, 170]),
    over: `<g class="cross"><circle cx="196" cy="62" r="29" fill="#e0243f" stroke="#fff" stroke-width="7"/>${path('M184 50l24 24M208 50l-24 24', '#fff', 9)}</g>`,
    css: '.all{animation:no 1.6s ease-in-out infinite;transform-origin:120px 200px}@keyframes no{0%,55%,100%{transform:rotate(0)}8%{transform:translateX(-12px) rotate(-6deg)}20%{transform:translateX(12px) rotate(6deg)}32%{transform:translateX(-10px) rotate(-5deg)}44%{transform:translateX(8px) rotate(4deg)}}.cross{animation:stamp 1.6s cubic-bezier(.3,1.6,.5,1) infinite;transform-origin:196px 62px}@keyframes stamp{0%{transform:scale(2.1) rotate(-30deg);opacity:0}16%,90%{transform:scale(1) rotate(0);opacity:1}100%{opacity:0}}' }),
  thanks: sticker('peach', { eyes: E.glad, mouth: M.smile, arms: arm(SKINS.peach, [56, 156], [64, 188], [110, 172], 'pray') + arm(SKINS.peach, [184, 156], [176, 188], [130, 172], 'pray'),
    over: star(34, 80, .9, 's1', '#ff5fa2') + star(208, 70, 1.1, 's2') + star(186, 30, .65, 's3', '#38cf9b') + heart(52, 38, .75, 'f') + word('ty!', '#ffab5e', '#8f4a0c', 188),
    css: '.all{animation:bow 2s ease-in-out infinite;transform-origin:120px 204px}@keyframes bow{0%,100%{transform:none}30%,55%{transform:translateY(12px) scale(1.08,.87)}75%{transform:translateY(-9px) scale(.95,1.07)}}.s1,.s2,.s3{animation:tw 1.2s ease-in-out infinite}.s2{animation-delay:-.4s}.s3{animation-delay:-.8s}.f{animation:float 2s ease-out infinite}@keyframes float{0%{transform:translateY(26px) scale(.2);opacity:0}30%{opacity:1}100%{transform:translateY(-22px);opacity:0}}' }),
  sad: sticker('ice', { eyes: E.open, mouth: M.sad, cheeks: false, arms: down('ice'),
    front: path('M76 100l28-10M164 100l-28-10', INK, 6) + ['wl', 'wr'].map((c, i) => `<g class="drop ${c}"><path d="M${i ? 156 : 84} 134q10 16 0 22q-10-6 0-22z" fill="#8fd8ff" stroke="#1d74b8" stroke-width="3.5"/></g>`).join(''),
    over: `<g transform="translate(0 8)"><g class="cloud">${path('M84 40q-20 0-19-16q2-14 18-12q6-14 26-12q22 0 24 16q22-2 22 12q0 13-18 12z', '#5a6a94', 5, '#c3cde8')}${[92, 116, 140].map((x, i) => `<path class="rain" style="animation-delay:${i * .27}s" d="M${x} 46l-4 12" stroke="#4fb4ff" stroke-width="6" stroke-linecap="round"/>`).join('')}</g></g>`,
    css: '.all{animation:sniff 2s ease-in-out infinite;transform-origin:120px 200px}@keyframes sniff{0%,100%{transform:scale(1.03,.95)}45%{transform:scale(1.03,.95)}55%{transform:scale(.98,1.02)}65%{transform:scale(1.03,.95)}}.cloud{animation:drift 2s ease-in-out infinite}@keyframes drift{50%{transform:translateX(8px)}}.rain{animation:rain .8s linear infinite}@keyframes rain{0%{transform:translateY(-4px);opacity:0}30%{opacity:1}100%{transform:translateY(14px);opacity:0}}.drop{animation:drop 2s ease-in infinite}.wr{animation-delay:-1s}@keyframes drop{0%{transform:translateY(-4px) scale(.3);transform-origin:120px 140px;opacity:0}20%{opacity:1}80%{opacity:1}100%{transform:translateY(46px);opacity:0}}' }),
  angry: sticker('flame', { eyes: E.open, mouth: M.grit, cheeks: false, arms: arm(SKINS.flame, [52, 146], [24, 140], [36, 118], 'fl') + arm(SKINS.flame, [188, 146], [216, 140], [204, 118], 'fr'),
    front: path('M72 90l38 18M168 90l-38 18', '#5a0d05', 11),
    over: `<g class="vein">${path('M188 48q12 2 12-12M214 36q-2 12 12 12M188 62q12-2 12 12M214 74q-2-12 12-12', '#fff', 11)}${path('M188 48q12 2 12-12M214 36q-2 12 12 12M188 62q12-2 12 12M214 74q-2-12 12-12', '#e0243f', 6)}</g>` + ['p1', 'p2'].map((c, i) => `<g class="puff ${c}">${path(`M${i ? 190 : 50} 44q${i ? 2 : -2}-18 ${i ? 18 : -18}-14q${i ? 4 : -4}-14 ${i ? 18 : -18}-4q${i ? 12 : -12} 6 0 16q${i ? -8 : 8} 14 ${i ? -36 : 36} 2z`, '#8a8fa8', 4, '#f1f2f8')}</g>`).join(''),
    css: '.all{animation:rage .12s linear infinite}@keyframes rage{25%{transform:translate(-3px,1px)}75%{transform:translate(3px,-1px)}}.body{animation:swell 1.2s ease-in infinite}@keyframes swell{0%{transform:scale(1)}70%{transform:scale(1.08,1.04)}78%{transform:scale(.96,.97)}}.fl{animation:sh .3s infinite alternate}.fr{animation:sh .3s infinite alternate-reverse}@keyframes sh{to{transform:rotate(14deg)}}.vein{animation:throb .6s ease-in-out infinite;transform-origin:207px 55px}@keyframes throb{50%{transform:scale(1.3)}}.puff{animation:puff 1.2s ease-out infinite}.p2{animation-delay:-.6s}@keyframes puff{0%{transform:translateY(22px) scale(.4);transform-origin:120px 60px;opacity:0}25%{opacity:1}100%{transform:translateY(-14px);opacity:0}}' }),
  sleep: sticker('moon', { eyes: E.shut, mouth: M.snore, arms: arm(SKINS.moon, [56, 160], [50, 190], [92, 186]) + arm(SKINS.moon, [184, 160], [190, 190], [148, 186]),
    front: `<g class="cap" style="transform-origin:110px 62px">${path('M76 74Q88 30 140 40Q186 46 196 98Q166 68 156 70Q120 52 76 74z', '#2c2470', 6, '#5a4fd1')}${path('M78 74q38-24 80-5', '#fff', 12)}<circle cx="197" cy="102" r="12" fill="#fff" stroke="#2c2470" stroke-width="4"/></g>`,
    over: `<g class="bubble"><circle cx="146" cy="152" r="17" fill="#bfe9ff" fill-opacity=".75" stroke="#3b93d0" stroke-width="3"/><circle cx="140" cy="146" r="4" fill="#fff"/></g>` + [0, 1, 2].map((i) => `<g transform="translate(${26 + i * 14} ${58 - i * 20}) scale(${.55 + i * .18})"><g class="z" style="animation-delay:${-2 + i * .66}s">${path(GLYPH.Z[1], '#fff', 15)}${path(GLYPH.Z[1], '#453c75', 7)}</g></g>`).join(''),
    css: '.body{animation:snooze 3s ease-in-out infinite}@keyframes snooze{50%{transform:scale(1.07,.93)}}.mouth{animation:o 3s ease-in-out infinite}@keyframes o{50%{transform:scale(.55)}}.bubble{animation:bub 3s ease-in-out infinite;transform-origin:132px 156px}@keyframes bub{0%,100%{transform:scale(.25)}55%{transform:scale(1.25)}60%{transform:scale(0)}}.z{animation:z 2s ease-out infinite}@keyframes z{0%{transform:translate(20px,22px) scale(.4);opacity:0}25%{opacity:1}100%{transform:translate(-8px,-14px) rotate(-14deg);opacity:0}}.cap{animation:cap 3s ease-in-out infinite}@keyframes cap{50%{transform:rotate(5deg) translateY(4px)}}' }),
  brb: sticker('mint', { eyes: E.open, mouth: M.smile, arms: arm(SKINS.mint, [52, 146], [30, 160], [44, 184], 'run1') + arm(SKINS.mint, [188, 146], [210, 130], [204, 110], 'run2'),
    behind: `<g class="speed">${path('M8 96h34M2 126h44M12 156h30', '#38cf9b', 8)}</g>`,
    over: word('brb', '#38cf9b', '#0f6b52', 188),
    css: '.all{animation:dash 2s cubic-bezier(.6,0,.3,1) infinite;transform-origin:120px 200px}@keyframes dash{0%{transform:translateX(0) rotate(0)}30%{transform:translateX(-14px) rotate(-8deg)}45%{transform:translateX(8px) rotate(12deg)}68%{transform:translateX(260px) rotate(18deg)}69%{transform:translateX(-260px) rotate(12deg)}90%{transform:translateX(6px) rotate(-6deg)}}.run1,.run2{animation:run .25s infinite alternate}.run2{animation-direction:alternate-reverse}@keyframes run{to{transform:rotate(34deg)}}.speed{animation:sp 2s infinite}@keyframes sp{0%,30%,85%,100%{opacity:0}50%,70%{opacity:1}}' }),
};
// Pip on its own, for the app: saying hello, and dozing where there is nothing to see yet.
const MASCOT = {
  pip: sticker('mint', { eyes: E.open, mouth: M.smile, arms: arm(SKINS.mint, [52, 146], [34, 156], [36, 176]) + arm(SKINS.mint, [186, 134], [216, 126], [214, 90], 'wave'),
    css: '.wave{animation:wave 4s ease-in-out infinite}@keyframes wave{0%,55%,100%{transform:rotate(0)}64%,82%{transform:rotate(24deg)}73%,91%{transform:rotate(-14deg)}}' }),
  'pip-doze': sticker('mint', { eyes: E.shut, mouth: M.flat, arms: down('mint'),
    over: [0, 1, 2].map((i) => `<g transform="translate(${178 + i * 14} ${66 - i * 20}) scale(${.55 + i * .18})"><g class="z" style="animation-delay:${-2 + i * .66}s">${path(GLYPH.Z[1], '#fff', 15)}${path(GLYPH.Z[1], '#0f6b52', 7)}</g></g>`).join(''),
    css: '.body{animation:snooze 4s ease-in-out infinite}@keyframes snooze{50%{transform:scale(1.05,.95)}}.z{animation:z 2s ease-out infinite}@keyframes z{0%{transform:translate(-10px,18px) scale(.4);opacity:0}25%{opacity:1}100%{transform:translate(8px,-14px);opacity:0}}' }),
};
for (const [name, svg] of Object.entries({ ...STICKERS, ...MASCOT })) writeFileSync(new URL(`../public/assets/stickers/${name}.svg`, import.meta.url), svg);
console.log(Object.keys(STICKERS).join(' '));
