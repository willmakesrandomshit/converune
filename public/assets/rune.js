// Every name has its own rune: the same few carved strokes, always the same for the same name. Used on the website and in the app.
const NS = 'http://www.w3.org/2000/svg';
const X = [18, 32, 46], Y = [8, 20, 32, 44, 56];
function seeded(name) { // FNV-1a, then xorshift: small, and the same in every browser
  let h = 0x811c9dc5;
  for (const c of new TextEncoder().encode(String(name).trim().toLowerCase())) h = Math.imul(h ^ c, 0x01000193);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) || 1;
  return (n) => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) % n; };
}
/** The strokes as [x1, y1, x2, y2] on a 64 by 64 stone, and the point where they meet. */
export function runeStrokes(name) {
  const pick = seeded(name), s = new Set(), line = (a, b, c, d) => s.add([X[a], Y[b], X[c], Y[d]].join());
  let node = [1, 2];
  if (pick(4)) { // one stave with branches
    // Real runes that hate groups took over (the arrow, the upright and upside-down fork, the hooked stave) are all either a mirrored
    // pair of branches or the same shape turned upside down. Neither is ever drawn: a branch has no twin, and half turns are redrawn.
    let twigs;
    do {
      twigs = new Map(); const want = 2 + pick(3); // "from-to" -> side
      for (let tries = 0; twigs.size < want && tries < 20; tries++) { const y = pick(5), to = y + (y < 1 ? 1 : y > 3 ? -1 : pick(2) ? 1 : -1), key = y + '' + to, side = pick(2) * 2;
        // nor a pair that only just misses being mirrored
        if (!twigs.has(key) && [-1, 1].every((n) => (twigs.get(`${y + n}${to + n}`) ?? side) === side)) twigs.set(key, side); }
    } while ([...twigs].every(([k, side]) => twigs.get(`${4 - k[0]}${4 - k[1]}`) === 2 - side));
    line(1, 0, 1, 4);
    for (const [k, side] of twigs) line(1, +k[0], side, +k[1]);
    node = [1, +[...twigs.keys()][0][0]];
  } else { // two staves that cross or meet
    line(0, 0, 0, 4); line(2, 0, 2, 4);
    const y = 1 + pick(2); node = [1, y];
    if (pick(2)) { line(0, y - 1, 1, y); line(2, y - 1, 1, y); if (pick(2)) { line(1, y, 0, y + 1); line(1, y, 2, y + 1); } }
    else { line(0, y + 1, 1, y); line(1, y, 2, y - 1); if (pick(2)) line(1, y, 1, y + 2); }
  }
  return { strokes: [...s].map((x) => x.split(',').map(Number)), node: [X[node[0]], Y[node[1]]] };
}
export function runeSvg(name) {
  const { strokes, node } = runeStrokes(name), svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'rune');
  strokes.forEach(([a, b, c, d]) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', `M${a} ${b}L${c} ${d}`); p.setAttribute('pathLength', '1'); svg.append(p); });
  const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('cx', node[0]); dot.setAttribute('cy', node[1]); dot.setAttribute('r', '4.6'); svg.append(dot);
  return svg;
}
