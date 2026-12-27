// Which relics exist and who has earned one. How they look and what they say is in public/assets/relics.js.
export const RELICS = ['frostfall', 'founders-ember', 'reactor', 'seraph', 'storm', 'arcade', 'tide', 'blossom', 'orbit', 'dragon', 'midnight'] as const;
export const FROSTFALL_ENDS = Date.UTC(2027, 0, 1);
/** A message written in here earns Midnight. Wide enough that 31 December and 1 January count wherever somebody is. */
export const MIDNIGHT_FROM = Date.UTC(2026, 11, 30, 10), MIDNIGHT_UNTIL = Date.UTC(2027, 0, 2, 12);
/** People besides the owner that a rune needs for its owner to earn the ember. */
export const EMBER_FRIENDS = 5;
/** For everybody, nothing to earn. */
export const BORDERS = ['sunset', 'northern-lights', 'gold', 'neon', 'candy', 'beads', 'rope', 'blocks'] as const;
export const DECORATIONS = ['cat-ears', 'bunny-ears', 'horns', 'crown', 'flower-crown', 'laurel', 'headphones', 'stars'] as const;
/** Decorations that are got with coins. Owned like a relic, worn like a decoration. */
export const EXTRAS = ['halo', 'propeller', 'ghost', 'wizard-hat', 'butterflies'] as const;
/** What may be worn: one relic you have or one border, one decoration, or both as "border+decoration". Returns null for anything else. */
export function look(want: unknown, owned: string[]): string | null {
  if (typeof want !== 'string' || want.length > 80) return null;
  const ids = want.split('+'), extra = (x: string) => (EXTRAS as readonly string[]).includes(x), on = ids.filter((x) => (DECORATIONS as readonly string[]).includes(x) || (extra(x) && owned.includes(x))), round = ids.filter((x) => (owned.includes(x) && !extra(x)) || (BORDERS as readonly string[]).includes(x));
  return on.length < 2 && round.length < 2 && on.length + round.length === ids.length ? [...round, ...on].join('+') : null;
}
