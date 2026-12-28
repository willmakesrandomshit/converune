// Which badges exist on the server's side, and who may hand them out. How they look and what they say is in public/assets/badges.js.
export const PHASES = ['early-alpha', 'alpha', 'beta'] as const;
/** Given by an admin. Staff also comes free with admin; the phase badges and OG come by themselves. */
export const GRANTABLE = ['verified', 'bughunter', 'contributor', 'og', 'staff'] as const;
export const OG_PEOPLE = 1000;
/** For a whole community, given by an admin: the real home of somebody people know, or one that Converune recommends. */
export const COMMUNITY_BADGES = ['verified', 'partner'] as const;
/** What a community needs before its owner can ask to become a partner. */
export const PARTNER = { members: 10, days: 7, active: 5 };
export const withBadge = (list: string, badge: string, on = true) => { const s = new Set(list.split(',').filter(Boolean)); if (on) s.add(badge); else s.delete(badge); return [...s].join(','); };
