// Names nobody should have to read beside their messages: sexual violence, child abuse, and slurs or praise for people who murdered others.
// Short on purpose. Everything subtler is for reports and people, and ordinary words that merely contain one of these stay fine.
const FINE = /grape|drape|scrape|trape|crape|parapet|therap|rapeseed|serape|rapenjoy|torpedo|pedometer|snigger|niggl|niggard|nazi(?:m|r|ha|a|f|k|o)/g;
const NEVER = /rape|raping|rapist|(?<![a-z])pa?edo(?!l)|pa?edo(?:s?$|phil|bear)|nigg(?:a|er)|faggot|hitler|nazi|(?<![a-z])kikes?(?![a-z])|killj[e3]ws|gasthej|heilh|1488|childporn|loli(?:con|porn)/;
/** Whether a name is one of those, also when written with digits, accents, dots or repeated letters. */
export function crude(name: string): boolean {
  const plain = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const leet = plain.replace(/[013457@$!]/g, (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' })[c]!);
  const gap = '[\\s._\\-*|]', spelled = new RegExp(`(?<=(?:^|${gap})[a-z])${gap}+(?=[a-z](?:$|${gap}))`, 'g'); // r.a.p.e, but not "rap everything"
  return [plain, leet].some((x) => { const joined = x.replace(spelled, ''); return [joined, joined.replace(/(.)\1{2,}/g, '$1$1'), joined.replace(/(.)\1+/g, '$1')].some((v) => NEVER.test(v.replace(FINE, '~'))); });
}
