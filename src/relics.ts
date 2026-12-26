// Which relics exist and who has earned one. How they look and what they say is in public/assets/relics.js.
export const RELICS = ['frostfall', 'founders-ember', 'reactor', 'seraph'] as const;
export const FROSTFALL_ENDS = Date.UTC(2027, 0, 1);
/** People besides the owner that a rune needs for its owner to earn the ember. */
export const EMBER_FRIENDS = 5;
/** Different days somebody has to have written on for the reactor. */
export const REACTOR_DAYS = 5;
/** People besides the owner who have to have written in a rune for its owner to earn the seraph. */
export const SERAPH_VOICES = 3;
/** For everybody, nothing to earn. */
export const BORDERS = ['sunset', 'northern-lights', 'gold', 'neon', 'candy', 'beads', 'rope', 'blocks'] as const;
export const DECORATIONS = ['cat-ears', 'bunny-ears', 'horns', 'crown', 'flower-crown', 'laurel', 'headphones', 'stars'] as const;
/** What may be worn: one relic you have or one border, one decoration, or both as "border+decoration". Returns null for anything else. */
export function look(want: unknown, owned: string[]): string | null {
  if (typeof want !== 'string' || want.length > 80) return null;
  const ids = want.split('+'), on = ids.filter((x) => (DECORATIONS as readonly string[]).includes(x)), round = ids.filter((x) => owned.includes(x) || (BORDERS as readonly string[]).includes(x));
  return on.length < 2 && round.length < 2 && on.length + round.length === ids.length ? [...round, ...on].join('+') : null;
}
