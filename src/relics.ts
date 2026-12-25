// Which relics exist and who has earned one. How they look and what they say is in public/assets/relics.js.
export const RELICS = ['frostfall', 'founders-ember'] as const;
export const FROSTFALL_ENDS = Date.UTC(2027, 0, 1);
/** People besides the owner that a rune needs for its owner to earn the ember. */
export const EMBER_FRIENDS = 5;
