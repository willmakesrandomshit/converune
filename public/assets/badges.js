// Badges: small enamel pins. Every shape and colour is drawn here for Converune; gradients carry the metal, one line of light the enamel.
const NS = 'http://www.w3.org/2000/svg';
const HEX = 'M12 1.6 20.6 6.3v11.4L12 22.4 3.4 17.7V6.3z', SHIELD = 'M12 1.7 20.7 4.6v7.1c0 5.2-3.4 8.7-8.7 10.7-5.3-2-8.7-5.5-8.7-10.7V4.6z', ROUND = 'M12 1.8a10.2 10.2 0 1 1 0 20.4 10.2 10.2 0 0 1 0-20.4z';
const SEAL = 'M12 1.3l2.7 2.1 3.4-.2 1 3.2 2.9 1.8-1.2 3.2L22 14.6l-2.7 2.1-.8 3.3-3.4.1-2.6 2.2L12 22.6l-.5-.3-2.6-2.2-3.4-.1-.8-3.3L2 14.6l1.2-3.2L2 8.2l2.9-1.8 1-3.2 3.4.2z', GEM = 'M6.6 2.6h10.8L22.3 9 12 22.3 1.7 9z';
// name, what it means, how people get it, the pin, two metals, the picture on it (stroke or filled), and whether it also shows beside a name
// Our own mark for staff: nothing upright between the two arms, or it turns into a rune that hate groups use.
export const BADGES = {
  staff: ['Converune staff', 'Helps run Converune.', 'Only for the people who run this server.', SHIELD, '#7CF5C4', '#0A8F6B', 'M12 12.500V18M12 12.500 7.600 7.400M12 12.500l4.400-3.300', 0, 1],
  verified: ['Verified', 'Converune checked that this account belongs to who it says.', 'Apply in Settings, under Badges.', SEAL, '#6FC0FF', '#1B63E8', 'M7.600 12.300l3 3 5.800-6.400', 0, 1],
  bughunter: ['Bug hunter', 'Found a real bug and helped fix it.', 'Report a bug nobody knew about.', ROUND, '#C6F26B', '#4C9A1E', 'M12 9.200c2 0 3.200 1.500 3.200 3.800S14 17.300 12 17.300 8.800 15.300 8.800 13 10 9.200 12 9.200zM12 9.200v8M10 9.200 8.800 7M14 9.200 15.200 7M8.800 12.200H6.200M15.200 12.200h2.600M9.200 15.200l-2.300 1.500M14.800 15.200l2.300 1.500', 0],
  contributor: ['Contributor', 'Helped build Converune.', 'Have a change accepted on GitHub, or help with design, words or testing.', ROUND, '#D9B8FF', '#7A3FE0', 'M9.600 8.600 6.200 12l3.400 3.400M14.400 8.600 17.800 12l-3.400 3.400', 0],
  og: ['OG', 'One of the first 1,000 people on Converune.', 'Given to everyone until there are 1,000 people. Then never again.', GEM, '#FFE28A', '#E08A00', 'M7.400 14V7.600l3 2.700L12 6.600l1.600 3.700 3-2.700V14z', 0],
  'early-alpha': ['Early alpha', 'Here in the early alpha, when almost nothing worked yet.', 'Use Converune during the early alpha.', HEX, '#FFC48A', '#E0492F', 'M12 17.600v-6M12 12.600c0-2.900-1.900-4.500-5-4.500 0 3 1.900 4.600 5 4.500M12 11.200c0-2.500 1.700-3.900 4.700-3.900 0 2.700-1.700 4.100-4.700 3.900', 0],
  alpha: ['Alpha', 'Here during the alpha.', 'Use Converune during the alpha.', HEX, '#8CF0E6', '#0E8FA3', 'M16.600 8c-1.600 4.600-3.600 8-6 8-1.800 0-2.900-1.600-2.900-3.900S8.800 8.200 10.600 8.200c2.600 0 3.600 4 5.900 7.800', 0],
  beta: ['Beta', 'Here during the beta.', 'Use Converune during the beta.', HEX, '#FFB3D9', '#C92C82', 'M9.300 18.200V9.300c0-1.700 1-2.700 2.600-2.700s2.500.9 2.500 2.200-.9 2.200-2.300 2.200c1.900 0 3 1 3 2.600s-1.200 2.700-3 2.700c-1.200 0-2.100-.4-2.800-1.100', 0],
};
/** For whole communities. The same seal as a verified person, in colours of their own. */
export const COMMUNITY_BADGES = {
  verified: ['Verified community', 'Converune checked that this is the real home of who it says.', 'The owner applies under Manage.', SEAL, '#8DF5B0', '#0E8F4F', 'M7.600 12.300l3 3 5.800-6.400'],
  partner: ['Converune partner', 'An active, well-run community that Converune recommends.', 'The owner applies under Manage. Partners come first in Discover.', SEAL, '#D9B4FF', '#6D35E8', 'M10.700 13.300a2.700 2.700 0 0 0 3.900.200l2-2a2.700 2.700 0 0 0-3.800-3.800l-.700.700M13.300 11.700a2.700 2.700 0 0 0-3.900-.200l-2 2a2.700 2.700 0 0 0 3.800 3.800l.700-.700'],
};
const ORDER = Object.keys(BADGES); let count = 0;
const node = (tag, a, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); n.append(...kids); return n; };
/** The pin itself. Decoration only: whoever shows it also says its name. */
export const communityPin = (id) => pin(id, COMMUNITY_BADGES);
export function pin(id, from = BADGES) {
  const [, , , shape, light, deep, mark] = from[id], g = 'bdg' + ++count;
  return node('svg', { viewBox: '0 0 24 24', class: 'pin', 'aria-hidden': 'true' },
    node('defs', {}, node('linearGradient', { id: g, x1: '0', y1: '0', x2: '.6', y2: '1' }, node('stop', { offset: '0', 'stop-color': light }), node('stop', { offset: '1', 'stop-color': deep })), node('clipPath', { id: g + 'c' }, node('path', { d: shape }))),
    node('path', { d: shape, fill: `url(#${g})` }), node('path', { d: 'M-2 -2H26V8.500C18 12.500 8 12.500 -2 8.500z', fill: '#fff', 'fill-opacity': '.2', 'clip-path': `url(#${g}c)` }),
    node('path', { d: mark, fill: 'none', stroke: '#1B1030', 'stroke-opacity': '.28', 'stroke-width': '2.3', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', transform: 'translate(0 .8)' }), node('path', { d: mark, fill: 'none', stroke: '#fff', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
    node('path', { d: shape, fill: 'none', stroke: deep, 'stroke-width': '1', 'stroke-linejoin': 'round' }));
}
export const known = (list) => ORDER.filter((id) => list?.includes(id));
/** Beside a name only the two that say who somebody is; the rest are on the profile. */
export const besideName = (list) => known(list).filter((id) => BADGES[id][8]);
