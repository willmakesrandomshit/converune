// Coins: earned by using the app and spent on what you wear. They cannot be bought, sold, sent to anybody or won by chance.
// Every coin is a row that says what it was for, and a person can have each reason once, so looking twice never pays twice.
import { HttpError } from './lib.ts';
export const PRICES = { reactor: 50, seraph: 100 } as const;
export const DAY_COINS = 10, PICTURE_COINS = 10, RUNE_COINS = 50, RUNE_VOICES = 3;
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
    if (!had(uid, 'rune') && d.one(`SELECT 1 FROM communities c WHERE c.owner_id = ? AND c.kind = 'community' AND c.id != ? AND (SELECT COUNT(DISTINCT m.author_id) FROM messages m JOIN channels ch ON ch.id = m.channel_id JOIN users u ON u.id = m.author_id WHERE ch.community_id = c.id AND m.author_id != c.owner_id AND u.is_bot = 0 AND u.ephemeral = 0 AND u.deleted_at IS NULL) >= ?`, uid, d.official() ?? '', RUNE_VOICES)) add(uid, 'rune', RUNE_COINS);
  };
  const state = (uid: string) => { earn(uid); const open = d.open(uid); return { open, balance: balance(uid), prices: PRICES, ways: open ? [{ id: 'day', coins: DAY_COINS, done: had(uid, 'day:' + today()) }, { id: 'picture', coins: PICTURE_COINS, done: had(uid, 'picture') }, { id: 'rune', coins: RUNE_COINS, done: had(uid, 'rune') }] : [] }; };
  const buy = (uid: string, item: unknown) => {
    if (typeof item !== 'string' || !Object.hasOwn(PRICES, item)) throw new HttpError(400, 'that is not for sale');
    const id = item as Item; earn(uid); if (!d.open(uid)) throw new HttpError(403, 'coins are not open for you here');
    d.tx(() => {
      if (d.owned(uid).includes(id)) throw new HttpError(409, 'you have that one already');
      const short = PRICES[id] - balance(uid); if (short > 0) throw new HttpError(400, `you need ${short} more coins`);
      d.run('INSERT INTO coins (user_id, why, amount, at) VALUES (?,?,?,?)', uid, 'got:' + id, -PRICES[id], d.now());
      d.give(uid, id);
    });
  };
  return { earn, state, buy, log: (uid: string) => d.all('SELECT why, amount, at FROM coins WHERE user_id = ? ORDER BY at, rowid', uid), drop: (uid: string) => d.run('DELETE FROM coins WHERE user_id = ?', uid) };
}
