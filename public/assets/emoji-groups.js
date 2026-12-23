// Sorts emoji into the groups people know from their phone, by where Unicode put them, and adds the flags of the world.
const IN = (cp, ...ranges) => ranges.some(([a, b = a]) => cp >= a && cp <= b);
export const GROUPS = [['people', 'Smileys and people', '😀'], ['nature', 'Animals and nature', '🐻'], ['food', 'Food and drink', '🍔'], ['play', 'Activities', '⚽'], ['travel', 'Travel and places', '🚗'], ['things', 'Objects', '💡'], ['signs', 'Hearts and symbols', '❤️'], ['flags', 'Flags', '🏳️']];
export function groupOf(glyph) {
  const c = glyph.codePointAt(0);
  if (IN(c, [0x1F3F3, 0x1F3F4], [0x1F6A9], [0x1F38C], [0x1F3C1], [0x1F1E6, 0x1F1FF])) return 'flags';
  if (IN(c, [0x2764], [0x2763], [0x2665], [0x1F48B, 0x1F48C], [0x1F493, 0x1F49F], [0x1F4A2], [0x1F4AF], [0x1F5A4], [0x1F90D, 0x1F90E], [0x1F9E1], [0x1FA75, 0x1FA77])) return 'signs';
  if (IN(c, [0x1F600, 0x1F64F], [0x1F910, 0x1F92F], [0x1F970, 0x1F97A], [0x1F9D0, 0x1F9DF], [0x1FAE0, 0x1FAF8], [0x1F440, 0x1F450], [0x1F464, 0x1F487], [0x1F90C], [0x1F90F], [0x1F930, 0x1F939], [0x1F9B4, 0x1F9BF], [0x1F4A9, 0x1F4AA], [0x1F574, 0x1F575], [0x1F57A], [0x1F590], [0x1F595, 0x1F596], [0x1F5E3], [0x1F9CD, 0x1F9CF], [0x261D], [0x2639, 0x263A], [0x270A, 0x270D], [0x1FAC2, 0x1FAC6], [0x1F47A, 0x1F47F], [0x1F383], [0x1F385])) return 'people';
  if (IN(c, [0x1F32D, 0x1F32F], [0x1F336], [0x1F345, 0x1F37F], [0x1F950, 0x1F96F], [0x1F9C0, 0x1F9CB], [0x1FAD0, 0x1FADF], [0x2615], [0x1F382], [0x1F52A])) return 'food';
  if (IN(c, [0x1F300, 0x1F344], [0x1F400, 0x1F43F], [0x1F980, 0x1F9AE], [0x1F490], [0x1F4A5, 0x1F4A7], [0x1F4AB], [0x1F525], [0x1FAB0, 0x1FABF], [0x1FACE, 0x1FACF], [0x1F31F], [0x2600, 0x2604], [0x2614], [0x2618], [0x26A1], [0x26C4, 0x26C8], [0x2728], [0x2744], [0x2B50], [0x1F54A], [0x1F577, 0x1F578])) return 'nature';
  if (IN(c, [0x1F380, 0x1F393], [0x1F396, 0x1F397], [0x1F39F, 0x1F3D3], [0x1F3F8, 0x1F3FA], [0x1F93A, 0x1F94F], [0x1F9E9], [0x1F52E], [0x1F579], [0x1F0CF], [0x1F004], [0x26BD, 0x26BE], [0x26F3], [0x26F7, 0x26F9], [0x2660, 0x2666], [0x265F], [0x1FA80, 0x1FA85], [0x1F6F7], [0x1F9FF], [0x1F5BC])) return 'play';
  if (IN(c, [0x1F680, 0x1F6A8], [0x1F6E3, 0x1F6FF], [0x1F3D4, 0x1F3F0], [0x1F5FA, 0x1F5FF], [0x1F54B, 0x1F54D], [0x1F6D5, 0x1F6DF], [0x2708], [0x26EA], [0x26F0, 0x26F5], [0x26FA], [0x26FD], [0x2693], [0x1F9ED], [0x231A, 0x231B], [0x23F0, 0x23F3], [0x1F550, 0x1F567], [0x1F488], [0x1F9F3])) return 'travel';
  if (IN(c, [0x1F451, 0x1F462], [0x1F484], [0x1F489, 0x1F48A], [0x1F48D, 0x1F48E], [0x1F4A0, 0x1F4FF], [0x1F507, 0x1F518], [0x1F526, 0x1F52D], [0x1F56F, 0x1F570], [0x1F576], [0x1F587, 0x1F58D], [0x1F5A5, 0x1F5DE], [0x1F5E1], [0x1F5F3], [0x1F6AA, 0x1F6D2], [0x1F6E0, 0x1F6E1], [0x1F97B, 0x1F97F], [0x1F9E2, 0x1F9FE], [0x1FA70, 0x1FA7C], [0x1FA86, 0x1FAAF], [0x2328], [0x260E], [0x2692], [0x2694, 0x2697], [0x2699], [0x26B0, 0x26B1], [0x26CF], [0x26D1], [0x26D3], [0x2702], [0x2709], [0x270F], [0x2712], [0x1F399, 0x1F39E], [0x1F4A3, 0x1F4A4]) && !IN(c, [0x1F500, 0x1F506], [0x1F4F2, 0x1F4F6], [0x1F6AB], [0x1F6AD, 0x1F6B1], [0x1F6B3], [0x1F6B7, 0x1F6BC], [0x1F6C2, 0x1F6C5])) return 'things';
  return 'signs';
}
const REGIONS = 'AC AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET EU FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU IC ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TA TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM UN US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'.split(' ');
const slug = (t) => t.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const tag = (region) => '\u{1F3F4}' + [...region].map((c) => String.fromCodePoint(0xE0000 + c.charCodeAt(0))).join('') + '\u{E007F}';
export function flags() {
  let names; try { names = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return []; }
  const out = [['flag_england', tag('gbeng')], ['flag_scotland', tag('gbsct')], ['flag_wales', tag('gbwls')]];
  for (const r of REGIONS) out.push(['flag_' + slug(names.of(r) ?? r), String.fromCodePoint(...[...r].map((c) => 0x1F1E6 + c.charCodeAt(0) - 65))]);
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
