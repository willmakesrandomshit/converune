// Draw and guess: the rules. A round is one ordinary message; guesses are ordinary messages that the artist's own app judges, so the word
// stays on the artist's device until the round is over. Live strokes are sealed with a key carried in the round message.
export const ROUND_MS = 90_000, WIDTH = 900, HEIGHT = 700;
export const INKS = ['#08211C', '#C2406A', '#FF8A4C', '#FFD166', '#12A777', '#2F8FD0', '#7257D1', '#FFFFFF'];
export const SIZES = [4, 8, 18, 40];
export const WORDS = ['apple', 'anchor', 'angel', 'ant', 'arrow', 'balloon', 'banana', 'barn', 'basket', 'bat', 'beach', 'bear', 'bed', 'bee', 'bell', 'bicycle', 'bird', 'boat', 'bone', 'book', 'boot', 'bottle', 'bowl', 'bread', 'bridge', 'broom', 'bucket', 'bus', 'butterfly', 'button', 'cactus', 'cake', 'camel', 'camera', 'candle', 'car', 'carrot', 'castle', 'cat', 'chair', 'cheese', 'cherry', 'chess', 'church', 'clock', 'cloud', 'clown', 'coat', 'comb', 'compass', 'cookie', 'corn', 'cow', 'crab', 'crown', 'cup', 'dice', 'dinosaur', 'doctor', 'dog', 'dolphin', 'door', 'dragon', 'drum', 'duck', 'eagle', 'ear', 'egg', 'elephant', 'envelope', 'eye', 'feather', 'fence', 'fire', 'fireworks', 'fish', 'flag', 'flower', 'fork', 'fountain', 'fox', 'frog', 'ghost', 'giraffe', 'glasses', 'glove', 'goat', 'grapes', 'guitar', 'hammer', 'hand', 'harp', 'hat', 'heart', 'helicopter', 'horse', 'hospital', 'house', 'ice cream', 'igloo', 'island', 'jellyfish', 'kangaroo', 'key', 'kite', 'knife', 'koala', 'ladder', 'ladybird', 'lamp', 'leaf', 'lemon', 'lighthouse', 'lightning', 'lion', 'lizard', 'lock', 'lollipop', 'magnet', 'map', 'mermaid', 'monkey', 'moon', 'mountain', 'mouse', 'mushroom', 'nest', 'nose', 'octopus', 'onion', 'orange', 'owl', 'paintbrush', 'palm tree', 'panda', 'parachute', 'parrot', 'peanut', 'pear', 'pencil', 'penguin', 'piano', 'pig', 'pillow', 'pineapple', 'pirate', 'pizza', 'planet', 'popcorn', 'potato', 'present', 'pumpkin', 'pyramid', 'rabbit', 'rainbow', 'ring', 'river', 'robot', 'rocket', 'roof', 'rose', 'ruler', 'sandwich', 'saw', 'scarf', 'scissors', 'shark', 'sheep', 'shell', 'ship', 'shoe', 'skateboard', 'skull', 'sled', 'snail', 'snake', 'snowman', 'sock', 'spider', 'spoon', 'star', 'strawberry', 'submarine', 'suitcase', 'sun', 'swan', 'swing', 'sword', 'table', 'teapot', 'telescope', 'tent', 'tiger', 'toast', 'tooth', 'torch', 'tractor', 'train', 'treasure', 'tree', 'trophy', 'truck', 'trumpet', 'turtle', 'umbrella', 'unicorn', 'violin', 'volcano', 'waffle', 'wagon', 'watch', 'waterfall', 'watermelon', 'whale', 'wheel', 'whistle', 'window', 'windmill', 'wizard', 'worm', 'yo-yo', 'zebra'];
const HEAD = '🎨 Guess my drawing\n';
const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const newKey = () => b64(crypto.getRandomValues(new Uint8Array(16)));

export const roundText = (round) => HEAD + JSON.stringify(round);
const isName = (s) => typeof s === 'string' && /^[^\s<>"]{1,40}$/.test(s);
export function parseRound(text) {
  if (typeof text !== 'string' || !text.startsWith(HEAD)) return null;
  let r; try { r = JSON.parse(text.slice(HEAD.length)); } catch { return null; }
  if (!r || !/^[\w-]{22}$/.test(r.k) || !Array.isArray(r.n) || !r.n.length || r.n.length > 4 || !r.n.every((x) => Number.isInteger(x) && x > 0 && x <= 20)) return null;
  if (!r.sc || typeof r.sc !== 'object' || Object.entries(r.sc).some(([name, v]) => !isName(name) || !Number.isInteger(v))) return null;
  if (r.a !== undefined && (typeof r.a !== 'string' || r.a.length > 40 || !(r.by === null || isName(r.by)) || typeof r.d !== 'string')) return null;
  return r;
}

const plain = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
export const isGuess = (said, word) => plain(said) === plain(word);
/** The first right answer sent after the round began and inside its time, from somebody other than the artist. */
export function judge(start, word, messages) {
  const hit = messages.filter((m) => m.seq > start.seq && m.authorId !== start.authorId && !m.deleted && m.createdAt - start.createdAt <= ROUND_MS && isGuess(m.content, word)).sort((a, b) => a.seq - b.seq)[0];
  return hit ? { by: hit.author, points: Math.max(20, 100 - Math.floor((hit.createdAt - start.createdAt) / 1000)) } : null;
}
/** Blanks for every letter; past half time a letter or two, never more than half of them. */
export function hintFor(word, elapsed) {
  const letters = [...word].map((c, i) => /[\p{L}\p{N}]/u.test(c) ? i : -1).filter((i) => i >= 0);
  const want = Math.min(elapsed > ROUND_MS * 0.75 ? 2 : elapsed > ROUND_MS * 0.5 ? 1 : 0, Math.floor((letters.length - 1) / 2));
  const shown = new Set(); for (let i = 0; shown.size < want; i++) shown.add(letters[(word.length * 7 + i * 3) % letters.length]);
  return [...word].map((c, i) => letters.includes(i) && !shown.has(i) ? '_' : c).join('');
}

// A stroke is [ink, size, x, y, x, y, …]. Kept drawings are thinned until they fit in the round's message.
const one = (s) => s.map((n) => n.toString(36)).join('.');
function thin(s, gap) {
  const out = s.slice(0, 4);
  for (let i = 4; i < s.length; i += 2) if (i === s.length - 2 || Math.hypot(s[i] - out.at(-2), s[i + 1] - out.at(-1)) >= gap) out.push(s[i], s[i + 1]);
  return out;
}
export function pack(strokes, most = 3000) {
  for (let gap = 4; gap < 1400; gap *= 2) { const d = strokes.map((s) => one(thin(s, gap))).join(';'); if (d.length <= most) return d; }
  let d = ''; for (const s of strokes) { const next = (d && d + ';') + one(thin(s, 1400)); if (next.length > most) break; d = next; }
  return d;
}
export const goodStroke = (s) => Array.isArray(s) && s.length >= 4 && s.length % 2 === 0 && INKS[s[0]] !== undefined && SIZES[s[1]] !== undefined && s.every((n) => Number.isInteger(n) && n >= -50 && n <= 950);
export const unpack = (d) => String(d).split(';').map((part) => part.split('.').map((n) => parseInt(n, 36))).filter(goodStroke);

const aes = (k, use) => crypto.subtle.importKey('raw', unb64(k), 'AES-GCM', false, [use]);
export async function seal(k, round, packet) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), text = new TextEncoder();
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: text.encode(round) }, await aes(k, 'encrypt'), text.encode(JSON.stringify(packet))));
  const out = new Uint8Array(12 + body.length); out.set(iv); out.set(body, 12);
  let s = ''; for (let i = 0; i < out.length; i += 3000) s += b64(out.subarray(i, i + 3000)); // 3000 is a multiple of three, so the pieces join cleanly
  return s;
}
export async function unseal(k, round, box) {
  try {
    const bytes = unb64(box), open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: new TextEncoder().encode(round) }, await aes(k, 'decrypt'), bytes.subarray(12));
    return JSON.parse(new TextDecoder().decode(open));
  } catch { return null; }
}
