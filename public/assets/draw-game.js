// Draw and guess: what is on screen. A running round sits above the messages, so that guesses arriving never move what is being drawn or
// watched; in the messages it is one line, and when it is over, the picture and who got it.
import { ROUND_MS, WIDTH, HEIGHT, INKS, SIZES, WORDS, roundText, parseRound, newKey, judge, hintFor, pack, unpack, goodStroke, seal, unseal } from './draw-rules.js';

const INK_NAMES = ['Black', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Violet', 'White'];
const STORE = 'cc_draw'; // key of a round -> its word, on the artist's device only
const words = () => { try { return JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { return {}; } };
const remember = (k, word) => localStorage.setItem(STORE, JSON.stringify(Object.fromEntries([...Object.entries(words()), [k, word]].slice(-20))));

function paint(x, strokes) {
  x.fillStyle = '#FBFDF9'; x.fillRect(0, 0, WIDTH, HEIGHT); x.lineCap = x.lineJoin = 'round';
  for (const s of strokes) {
    if (!s || s.length < 4) continue;
    x.strokeStyle = x.fillStyle = INKS[s[0]]; x.lineWidth = SIZES[s[1]]; x.beginPath();
    if (s.length === 4) { x.arc(s[2], s[3], SIZES[s[1]] / 2, 0, 7); x.fill(); continue; }
    x.moveTo(s[2], s[3]); for (let i = 4; i < s.length - 2; i += 2) x.quadraticCurveTo(s[i], s[i + 1], (s[i] + s[i + 2]) / 2, (s[i + 1] + s[i + 3]) / 2);
    x.lineTo(s.at(-2), s.at(-1)); x.stroke();
  }
}

export function createDraw(k) {
  const { el, btn } = k, dock = document.querySelector('#drawdock'), states = new Map();
  let shown = null;

  const canvas = (label) => el('canvas', { width: WIDTH, height: HEIGHT, role: 'img', 'aria-label': label });
  const scores = (sc) => { const rows = Object.entries(sc).sort((a, b) => b[1] - a[1]); return rows.length ? el('ol', { className: 'drawscores' }, ...rows.map(([name, n]) => el('li', {}, el('span', { textContent: k.shownName(name) }), el('b', { textContent: n })))) : null; };

  /** The line in the messages. */
  function entry(m, round) {
    const mine = m.authorId === k.me().id, box = el('div', { className: 'drawn' });
    if (round.a === undefined) {
      const over = Date.now() - m.createdAt > ROUND_MS;
      box.append(el('b', { textContent: over ? 'Time is up' : mine ? 'Your drawing round' : `${k.shownName(m.author)} is drawing` }), el('span', { textContent: over ? 'Waiting for the artist to come back.' : mine ? 'Draw above. Others guess in the chat.' : 'Type your guess in the chat.' }));
      return box;
    }
    const cv = canvas('Drawing of ' + round.a); paint(cv.getContext('2d'), unpack(round.d));
    const winner = round.by === null ? 'Nobody got it' : `${round.by === k.me().username ? 'You' : k.shownName(round.by)} got it`;
    box.append(cv, el('b', { textContent: `It was “${round.a}”` }), el('span', { textContent: winner }), scores(round.sc) ?? '');
    const next = round.by ?? m.author;
    if (next === k.me().username && !k.hasNext(m.id) && k.canSend()) box.append(btn('Your turn to draw', () => start(round.sc, m), 'btn'));
    return box;
  }

  function open(m, round) {
    const mine = m.authorId === k.me().id;
    const s = { id: m.id, channel: m.channelId, m, round, mine, word: mine ? words()[round.k] : undefined, strokes: [], queue: [], sent: [], now: null, ink: 0, size: 1, hint: '', asked: 0, told: 0, done: false, heard: Promise.resolve() };
    const cv = s.cv = canvas(mine ? 'Your drawing' : `${m.author}'s drawing`);
    s.head = el('b', { className: 'drawword' }); s.clock = el('span', { className: 'drawclock', role: 'timer' });
    s.root = el('div', { className: 'drawbox' + (mine && s.word ? ' mine' : '') }, el('div', { className: 'drawtop' }, s.head, s.clock), cv);
    if (mine && s.word) tools(s);
    else if (mine) s.root.append(el('p', { textContent: 'This round was started on another device. Finish it there.' }));
    paint(cv.getContext('2d'), s.strokes);
        return s;
  }

  // Came in late, or the connection was not there yet: ask for what is already drawn until something arrives.
  function catchUp(s) { if (s.mine || s.got || Date.now() - s.asked < 2000) return; s.asked = Date.now(); k.send(s.channel, s.id, ''); }

  function redraw(s) { if (!s.frame) s.frame = requestAnimationFrame(() => { s.frame = 0; paint(s.cv.getContext('2d'), s.strokes); }); }

  function tools(s) {
    const cv = s.cv, at = (e) => { const r = cv.getBoundingClientRect(); return [Math.max(0, Math.min(WIDTH, Math.round((e.clientX - r.x) / r.width * WIDTH))), Math.max(0, Math.min(HEIGHT, Math.round((e.clientY - r.y) / r.height * HEIGHT)))]; };
    const room = () => s.strokes.length < 400 && s.strokes.reduce((n, x) => n + x.length, 0) < 40_000;
    cv.onpointerdown = (e) => { if (!e.isPrimary || s.done || !room()) return; e.preventDefault(); cv.setPointerCapture?.(e.pointerId); s.now = [s.ink, s.size, ...at(e)]; s.strokes.push(s.now); redraw(s); };
    cv.onpointermove = (e) => { if (!s.now || !e.isPrimary || !room()) return; for (const p of e.getCoalescedEvents?.() ?? [e]) { const [x, y] = at(p); if (x !== s.now.at(-2) || y !== s.now.at(-1)) s.now.push(x, y); } redraw(s); };
    cv.onpointerup = cv.onpointercancel = () => { s.now = null; };
    const press = (box, b) => { for (const o of box.children) o.setAttribute('aria-pressed', String(o === b)); };
    const inks = el('div', { className: 'inks' }, ...INKS.map((c, i) => { const b = el('button', { type: 'button', 'aria-label': INK_NAMES[i], 'aria-pressed': !i, onclick: () => { s.ink = i; press(inks, b); } }); b.style.setProperty('--ink-now', c); return b; }));
    const sizes = el('div', { className: 'sizes' }, ...SIZES.map((w, i) => { const b = el('button', { type: 'button', 'aria-label': 'Brush ' + w, 'aria-pressed': i === s.size, onclick: () => { s.size = i; press(sizes, b); } }, el('i')); b.style.setProperty('--dot', Math.max(5, w / 1.7) + 'px'); return b; }));
    const cut = (n) => { s.strokes.length = n; s.sent.length = Math.min(s.sent.length, n); s.queue.push({ t: 'n', n }); redraw(s); };
    s.root.append(el('div', { className: 'drawtools' }, inks, sizes, btn('Undo', () => cut(Math.max(0, s.strokes.length - 1))), btn('Clear', () => cut(0))));
  }

  /** One packet at most every 150 ms: what has been drawn since the last one, or the next piece of a catch-up. */
  async function flush(s) {
    if (!s.mine || !s.word) return;
    for (let i = 0; i < s.strokes.length; i++) {
      const stroke = s.strokes[i], from = s.sent[i] ?? 2;
      if (stroke.length <= from) continue;
      const to = Math.min(stroke.length, from + 1200);
      s.queue.push({ t: 'a', i, from, s: [stroke[0], stroke[1], ...stroke.slice(from, to)] }); s.sent[i] = to;
    }
    const packet = s.queue.shift(); if (packet) k.send(s.channel, s.id, await seal(s.round.k, s.id, packet));
  }

  async function live(e) {
    const s = states.get(e.messageId); if (!s || e.userId === k.me().id) return;
    if (e.data === '') { // somebody came in late
      if (!s.mine || !s.word || Date.now() - s.told < 1500) return; // whoever is left out asks again
      s.told = Date.now(); s.sent = []; s.queue = [{ t: 'n', n: 0 }, ...(s.hint ? [{ t: 'h', h: s.hint }] : [])]; return;
    }
    if (e.userId !== s.m.authorId) return;
    s.heard = s.heard.then(async () => {
      const p = await unseal(s.round.k, s.id, e.data); if (!p) return;
      if (p.t === 'n' && Number.isInteger(p.n) && p.n >= 0) { s.strokes.length = Math.min(p.n, s.strokes.length); s.got = true; }
      else if (p.t === 'h' && typeof p.h === 'string') { s.hint = p.h.slice(0, 40); tick(s); }
      else if (p.t === 'a' && Number.isInteger(p.i) && p.i >= 0 && p.i < 400 && goodStroke(p.s)) {
        const stroke = s.strokes[p.i] ?? [p.s[0], p.s[1]];
        if (p.from > stroke.length || (p.i > s.strokes.length)) { if (Date.now() - s.asked > 2000) { s.asked = Date.now(); k.send(s.channel, s.id, ''); } return; } // a piece went missing
        stroke.length = p.from; stroke.push(...p.s.slice(2)); s.strokes[p.i] = stroke; s.got = true;
      }
      redraw(s);
    });
  }

  function tick(s) {
    const elapsed = Math.max(0, Date.now() - s.m.createdAt), left = Math.max(0, Math.ceil((ROUND_MS - elapsed) / 1000));
    s.clock.textContent = left + 's'; s.clock.classList.toggle('soon', left <= 15);
    if (s.mine && s.word) {
      const hint = hintFor(s.word, elapsed); if (hint !== s.hint) { s.hint = hint; s.queue.push({ t: 'h', h: hint }); }
      s.head.textContent = 'Draw: ' + s.word;
    } else if (!s.mine) {
      s.head.textContent = s.hint || s.round.n.map((n) => '_'.repeat(n)).join(' '); s.head.classList.add('blank');
      s.head.setAttribute('aria-label', 'The word has ' + s.round.n.join(' and ') + ' letters');
    }
  }

  async function finish(s, result) {
    if (s.done) return;
    s.done = true; s.now = null;
    const sc = { ...s.round.sc };
    if (result) { sc[result.by] = (sc[result.by] ?? 0) + result.points; sc[s.m.author] = (sc[s.m.author] ?? 0) + 50; }
    const best = Object.fromEntries(Object.entries(sc).sort((a, b) => b[1] - a[1]).slice(0, 10));
    try { await k.edit(s.m, roundText({ ...s.round, sc: best, a: s.word, by: result?.by ?? null, d: pack(s.strokes) })); }
    catch (e) { s.done = false; k.toast(e.message); await new Promise((r) => setTimeout(r, 3000)); }
  }

  function close() { if (!shown) return; clearInterval(shown.timer); clearInterval(shown.pump); shown.timer = shown.pump = 0; shown = null; dock.replaceChildren(); dock.hidden = true; }

  /** Called whenever the messages are drawn: which round, if any, belongs above them, and has it been won? */
  function sync(channelId, messages) {
    let found = null;
    for (let i = messages.length - 1; i >= 0 && !found; i--) {
      const m = messages[i]; if (m.deleted || m.via || m.forward || k.isBlocked(m.author)) continue;
      const round = parseRound(m.content); if (!round || round.a !== undefined) continue;
      const mine = m.authorId === k.me().id;
      if (Date.now() - m.createdAt <= ROUND_MS || (mine && words()[round.k])) found = [m, round];
    }
    if (!found) return close();
    const [m, round] = found;
    let s = states.get(m.id); if (!s) { states.set(m.id, s = open(m, round)); if (states.size > 8) states.delete(states.keys().next().value); }
    s.m = m; s.round = round;
    if (shown !== s) {
      close(); shown = s; dock.replaceChildren(s.root); dock.hidden = false; tick(s); k.settle();
      s.pump = setInterval(() => flush(s), 150); catchUp(s);
      s.timer = setInterval(() => {
        if (k.channelId() !== channelId) return close();
        catchUp(s);
        tick(s);
        if (Date.now() - s.m.createdAt <= ROUND_MS) return;
        if (s.mine && s.word) finish(s, judge(s.m, s.word, k.messages())); else close();
      }, 500);
    }
    if (s.mine && s.word && !s.done) { const result = judge(m, s.word, messages); if (result) finish(s, result); }
  }

  /** Pick one of three words, then post the round. */
  async function start(sc = {}, reply) {
    if (!k.canSend()) return;
    const channelId = k.channelId(), pick = [...WORDS].sort(() => crypto.getRandomValues(new Uint32Array(1))[0] - 2 ** 31).slice(0, 3);
    let word = null;
    await k.ask('Pick a word to draw', [], { content: el('div', { className: 'drawpick' }, ...pick.map((w) => btn(w, () => { word = w; k.closeDlg(); }, 'btn')), el('p', { textContent: 'You have 90 seconds. Only you see the word.' })) });
    if (!word || k.channelId() !== channelId) return;
    const key = newKey(); remember(key, word);
    await k.post(roundText({ k: key, n: word.split(' ').map((w) => w.length), sc }), reply);
  }

  return { entry, sync, live, start, hasNext: k.hasNext };
}
