// Which badges exist on the server's side, and who may hand them out. How they look and what they say is in public/assets/badges.js.
export const PHASES = ['early-alpha', 'alpha', 'beta'] as const;
/** Given by an admin. Staff follows from being an admin; the phase badges and OG come by themselves. */
export const GRANTABLE = ['verified', 'bughunter', 'contributor', 'og'] as const;
export const OG_PEOPLE = 1000;
export const withBadge = (list: string, badge: string, on = true) => { const s = new Set(list.split(',').filter(Boolean)); if (on) s.add(badge); else s.delete(badge); return [...s].join(','); };
