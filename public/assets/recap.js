// Your 2026: counted on this device from what it can read. The server is only asked for the messages it already keeps, never told what they
// add up to. The picture to share holds numbers only: no channel names and nobody's words.
export const FROM = () => new Date(2026, 0, 1).getTime(), TO = () => new Date(2027, 0, 1).getTime();
const GAME = /^(🔴 Connect Four|🟡 I'm in!|🎨 Guess my drawing|🎁 Sealed until)/, EMOJI = /(\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*)/gu;
const most = (map) => [...map].sort((a, b) => b[1] - a[1])[0] ?? null;
const add = (map, key, n = 1) => map.set(key, (map.get(key) ?? 0) + n);
export function yearStats(messages, me) {
  const days = new Map(), hours = new Map(), emoji = new Map(), places = new Map(); let count = 0, words = 0, pictures = 0, games = 0;
  for (const m of messages) {
    if (m.authorId !== me || m.deleted || m.lost || m.via || m.createdAt < FROM() || m.createdAt >= TO()) continue;
    count++; const at = new Date(m.createdAt), text = m.content ?? '';
    add(days, new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()); add(hours, at.getHours()); add(places, m.channelId);
    pictures += (m.attachments ?? []).filter((a) => a.mime?.startsWith('image/')).length;
    if (GAME.test(text)) { games++; continue; }
    const said = text.replace(/```[\s\S]*?```/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/<s?:\w+:[0-9a-f-]{36}>/g, ' ');
    words += said.match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu)?.length ?? 0;
    for (const [e] of said.matchAll(EMOJI)) if (!/^[©®™]$/.test(e)) add(emoji, e);
  }
  let streak = 0, run = 0, last = null;
  for (const day of [...days.keys()].sort((a, b) => a - b)) { run = last !== null && Math.round((day - last) / 86_400_000) === 1 ? run + 1 : 1; streak = Math.max(streak, run); last = day; }
  return { count, words, pictures, games, emoji: most(emoji), day: most(days), hour: most(hours), place: most(places), days: days.size, streak };
}
export const hourName = (h) => (h < 5 ? 'Night owl' : h < 12 ? 'Early bird' : h < 17 ? 'Afternoon regular' : h < 22 ? 'Evening person' : 'Night owl');
const dayName = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

export function createRecap(k) {
  const { S, api, el, btn, ask, toast } = k;

  /** Every message of one open channel from this year, newest page first. */
  async function open(channelId, say) {
    const out = [];
    for (let before = Number.MAX_SAFE_INTEGER >>> 1, page = 0; page < 200; page++) {
      let got; try { got = await api('GET', `/channels/${channelId}/messages?before=${before}&limit=100`); } catch (e) { if (e.status === 429) { await new Promise((r) => setTimeout(r, 3000)); continue; } if (e.status === 403 || e.status === 404) break; throw e; }
      const rows = got.messages ?? got; if (!rows.length) break;
      out.push(...rows); say(out.length); before = Math.min(...rows.map((m) => m.seq));
      if (rows.length < 100 || rows.every((m) => m.createdAt < FROM())) break;
    }
    return out;
  }
  async function everything(say) {
    const all = [], names = new Map(); let sealed = 0;
    for (const c of S.communities) {
      for (const ch of c.channels) names.set(ch.id, '#' + ch.name);
      if (c.e2ee) { const h = await k.gather(c.id).catch(() => null); if (h) { all.push(...h.list); sealed += h.unread; } }
      else for (const ch of c.channels) all.push(...await open(ch.id, (n) => say(all.length + n)));
      say(all.length);
    }
    for (const d of S.dms) { const h = await k.gather(d.id).catch(() => null); if (h) { all.push(...h.list.map((m) => { names.set(m.channelId, k.dmName(d)); return m; })); sealed += h.unread; say(all.length); } }
    return { all, names, sealed };
  }

  /** The picture to keep or post, 1080 by 1350. */
  async function card(s) {
    await Promise.all(['900 100px Anybody', '600 40px Familjen'].map((f) => document.fonts.load(f))).catch(() => {});
    const cv = el('canvas', { width: 1080, height: 1350, role: 'img', 'aria-label': `Your 2026: ${s.count} messages` }), x = cv.getContext('2d');
    x.fillStyle = '#06130F'; x.fillRect(0, 0, 1080, 1350);
    for (const [cx, cy, r, colour] of [[60, 80, 800, '#1FBF8F'], [1050, 260, 700, '#4F6BFF'], [760, 1350, 800, '#9B4FD0']]) { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, colour + 'AA'); g.addColorStop(1, colour + '00'); x.fillStyle = g; x.fillRect(0, 0, 1080, 1350); }
    const say = (text, px, y, { size = 40, weight = 600, font = 'Familjen', colour = '#EAF6EF', most = 1080 - 2 * px } = {}) => { x.fillStyle = colour; do { x.font = `${weight} ${size}px ${font}, system-ui, sans-serif`; } while (x.measureText(text).width > most && (size -= 4) > 16); x.fillText(text, px, y); };
    say('My 2026', 80, 170, { size: 130, weight: 900, font: 'Anybody' });
    say(S.me.username, 84, 232, { size: 40, colour: '#A9D8C6' });
    say(s.count.toLocaleString(), 76, 500, { size: 250, weight: 900, font: 'Anybody', colour: '#7CF5C4' });
    say(s.count === 1 ? 'message sent' : 'messages sent', 84, 565, { size: 46 });
    const facts = [['Words typed', s.words.toLocaleString()], ['Days I showed up', String(s.days)], ['Longest streak', s.streak === 1 ? '1 day' : `${s.streak} days`], ['Busiest day', s.day ? dayName(s.day[0]) : 'none'], ['Top emoji', s.emoji ? s.emoji[0] : 'none'], ['My hours', s.hour ? hourName(s.hour[0]) : 'A mystery']];
    facts.forEach(([label, value], i) => { const px = 80 + (i % 2) * 480, y = 690 + Math.floor(i / 2) * 180; x.fillStyle = '#FFFFFF14'; x.beginPath(); x.roundRect(px, y, 440, 150, 28); x.fill(); say(label, px + 30, y + 52, { size: 32, colour: '#A9D8C6', most: 380 }); say(value, px + 30, y + 118, { size: 58, weight: 850, font: 'Anybody', most: 380 }); });
    say('converune', 80, 1285, { size: 52, weight: 900, font: 'Anybody' });
    x.textAlign = 'right'; say('Counted on my own device', 1000, 1282, { size: 28, colour: '#A9D8C6', most: 520 });
    return cv;
  }

  async function show() {
    const status = el('p', { role: 'status', textContent: 'Counting your year on this device…' }), box = el('div', { className: 'recap' }, status);
    let closed = false; const done = ask('Your 2026', [], { cancel: 'Close', content: box }).then(() => { closed = true; });
    try {
      const { all, names, sealed } = await everything((n) => { status.textContent = `Counting your year on this device… ${n.toLocaleString()} messages read`; });
      if (closed) return;
      const s = yearStats(all, S.me.id);
      if (!s.count) status.textContent = 'There is nothing from 2026 that this device can read yet. Say something and come back.';
      else {
        const cv = await card(s), place = s.place && names.get(s.place[0]);
        const save = btn('Save the picture', () => cv.toBlob((blob) => { const url = URL.createObjectURL(blob), link = el('a', { href: url, download: 'my-2026-on-converune.png' }); document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000); }, 'image/png'), 'btn');
        box.replaceChildren(cv, save, ...[place ? `You talked most in ${place}. That is not on the picture.` : '', s.games ? `${s.games === 1 ? 'One game' : s.games + ' games'} started or joined.` : '', `Counted from what this device can read.${sealed ? ` ${sealed} messages cannot be read here.` : ''}`].filter(Boolean).map((t) => el('p', { className: 'fine', textContent: t })));
      }
    } catch (e) { toast(e.message); status.textContent = 'Could not count your year. Close this and try again.'; }
    await done;
  }
  return { show };
}
