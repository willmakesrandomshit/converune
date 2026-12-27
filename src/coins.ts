// Coins: earned by using the app and spent on what you wear. They cannot be bought, sold, sent to anybody or won by chance.
// Every coin is a row that says what it was for, and a person can have each reason once, so looking twice never pays twice.
import { HttpError } from './lib.ts';
export const PRICES = { halo: 30, propeller: 40, ghost: 40, 'wizard-hat': 40, reactor: 50, butterflies: 50, storm: 60, arcade: 60, tide: 80, blossom: 80, seraph: 100, orbit: 120, dragon: 200,
  'card-snow': 40, 'card-aurora': 60, 'card-deep': 60, 'card-fireworks': 80, 'card-galaxy': 100 } as const;
/** Profile themes: how your card looks to whoever opens it. Owning one is the row that says it was paid for; nothing else is needed. */
export const THEMES = Object.keys(PRICES).filter((id) => id.startsWith('card-'));
export const DAY_COINS = 10, PICTURE_COINS = 10, BANNER_COINS = 10, REACT_COINS = 10, REACT_PEOPLE = 3, PLACES_COINS = 20, PLACES = 3, RUNE_COINS = 50, RUNE_VOICES = 3;
type Item = keyof typeof PRICES;
type Deps = { all: (q: string, ...p: any[]) => any[]; one: (q: string, ...p: any[]) => any; run: (q: string, ...p: any[]) => unknown; now: () => number; tx: <T>(f: () => T) => T; open: (uid: string) => boolean; official: () => string | null | undefined; owned: (uid: string) => string[]; give: (uid: string, item: Item) => void };
export function createCoins(d: Deps) {
  const today = () => Math.floor(d.now() / 86400_000), balance = (uid: string): number => d.one('SELECT COALESCE(SUM(amount), 0) AS n FROM coins WHERE user_id = ?', uid).n;
  const add = (uid: string, why: string, amount: number) => d.run('INSERT OR IGNORE INTO coins (user_id, why, amount, at) VALUES (?,?,?,?)', uid, why, amount, d.now());
  const had = (uid: string, why: string) => !!d.one('SELECT 1 FROM coins WHERE user_id = ? AND why = ?', uid, why);
  /** Pays what has been earned since last time. */
  const earn = (uid: string) => {
    if (!d.open(uid)) return;
    d.run("INSERT OR IGNORE INTO coins (user_id, why, amount, at) SELECT DISTINCT author_id, 'day:' || (created_at / 86400000), ?, ? FROM messages WHERE author_id = ?", DAY_COINS, d.now(), uid);
    if (!had(uid, 'picture') && d.one("SELECT 1 FROM user_images WHERE user_id = ? AND kind = 'avatar'", uid)) add(uid, 'picture', PICTURE_COINS);
    if (!had(uid, 'banner') && d.one("SELECT 1 FROM user_images WHERE user_id = ? AND kind = 'banner'", uid)) add(uid, 'banner', BANNER_COINS);
    if (!had(uid, 'react') && d.one('SELECT COUNT(DISTINCT m.author_id) AS n FROM reactions r JOIN messages m ON m.id = r.message_id WHERE r.user_id = ? AND m.author_id != ?', uid, uid).n >= REACT_PEOPLE) add(uid, 'react', REACT_COINS);
    if (!had(uid, 'places') && d.one("SELECT COUNT(DISTINCT ch.community_id) AS n FROM messages m JOIN channels ch ON ch.id = m.channel_id JOIN communities c ON c.id = ch.community_id WHERE m.author_id = ? AND c.kind = 'community'", uid).n >= PLACES) add(uid, 'places', PLACES_COINS);
    if (!had(uid, 'rune') && d.one(`SELECT 1 FROM communities c WHERE c.owner_id = ? AND c.kind = 'community' AND c.id != ? AND (SELECT COUNT(DISTINCT m.author_id) FROM messages m JOIN channels ch ON ch.id = m.channel_id JOIN users u ON u.id = m.author_id WHERE ch.community_id = c.id AND m.author_id != c.owner_id AND u.is_bot = 0 AND u.ephemeral = 0 AND u.deleted_at IS NULL) >= ?`, uid, d.official() ?? '', RUNE_VOICES)) add(uid, 'rune', RUNE_COINS);
  };
  const themes = (uid: string): string[] => THEMES.filter((id) => had(uid, 'got:' + id));
  const state = (uid: string) => { earn(uid); const open = d.open(uid); return { open, balance: balance(uid), prices: PRICES, themes: themes(uid), ways: open ? [{ id: 'day', coins: DAY_COINS, done: had(uid, 'day:' + today()) }, ...([['picture', PICTURE_COINS], ['banner', BANNER_COINS], ['react', REACT_COINS], ['places', PLACES_COINS], ['rune', RUNE_COINS]] as const).map(([id, coins]) => ({ id, coins, done: had(uid, id) }))] : [] }; };
  const buy = (uid: string, item: unknown) => {
    if (typeof item !== 'string' || !Object.hasOwn(PRICES, item)) throw new HttpError(400, 'that is not for sale');
    const id = item as Item; earn(uid); if (!d.open(uid)) throw new HttpError(403, 'coins are not open for you here');
    d.tx(() => {
      if (d.owned(uid).includes(id) || had(uid, 'got:' + id)) throw new HttpError(409, 'you have that one already');
      const short = PRICES[id] - balance(uid); if (short > 0) throw new HttpError(400, `you need ${short} more coins`);
      d.run('INSERT INTO coins (user_id, why, amount, at) VALUES (?,?,?,?)', uid, 'got:' + id, -PRICES[id], d.now());
      if (!THEMES.includes(id)) d.give(uid, id);
    });
  };
  return { earn, state, buy, themes, log: (uid: string) => d.all('SELECT why, amount, at FROM coins WHERE user_id = ? ORDER BY at, rowid', uid), drop: (uid: string) => d.run('DELETE FROM coins WHERE user_id = ?', uid) };
}
