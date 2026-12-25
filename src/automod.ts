// Auto-moderation rules. Pure functions over plaintext: encrypted communities never reach this code.
export interface AutomodConfig { words: string[]; blockLinks: boolean; blockInvites: boolean; maxMentions: number; maxCaps: number; spam: boolean; timeoutMinutes: number; exemptRoles: string[] }
export function readAutomod(raw: string | null | undefined): AutomodConfig {
  let a: any = {}; try { a = JSON.parse(raw ?? '{}') ?? {}; } catch { /* treat as off */ }
  return { words: a.words ?? [], blockLinks: !!a.blockLinks, blockInvites: !!a.blockInvites, maxMentions: a.maxMentions ?? 0, maxCaps: a.maxCaps ?? 0, spam: !!a.spam, timeoutMinutes: a.timeoutMinutes ?? 0, exemptRoles: a.exemptRoles ?? [] };
}
/** Compatibility forms (fullwidth, styled letters) and invisible characters are a common way around word lists. */
export const normalise = (s: string) => s.normalize('NFKC').replace(/[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF]/g, '').toLowerCase();
/** `*` matches any run of characters. Greedy two-pointer matching: no regular expression, so no pattern can make it hang. */
export function glob(pattern: string, text: string): boolean {
  let p = 0, t = 0, star = -1, mark = 0;
  while (t < text.length) {
    if (pattern[p] === '*') { star = p++; mark = t; }
    else if (p < pattern.length && pattern[p] === text[t]) { p++; t++; }
    else if (star >= 0) { p = star + 1; t = ++mark; }
    else return false;
  }
  while (pattern[p] === '*') p++;
  return p === pattern.length;
}
const INVITE = /#\/invite\/|converune\/i\/|:\/\/[^/\s]+\/i\/[\w-]{3,64}(?![\w/.-])|discord(?:app)?\.com\/invite|discord\.gg\//i;
export const LINK = /(https?:\/\/|www\.)\S+/i;
/** Returns why a message is refused, or an empty string. */
export function violation(a: AutomodConfig, content: string): string {
  const low = normalise(content);
  const tokens = a.words.some((w) => w.includes('*')) ? low.split(/\s+/).flatMap((t) => { const bare = t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); return bare === t ? [t] : [t, bare]; }) : [];
  for (const raw of a.words) { const w = normalise(raw); if (w && (w.includes('*') ? tokens.some((t) => glob(w, t)) : low.includes(w))) return 'blocked word'; }
  if (a.blockInvites && INVITE.test(low)) return 'invite links are not allowed here';
  if (a.blockLinks && LINK.test(low)) return 'links are not allowed here';
  if (a.maxMentions > 0 && (content.match(/<@&[\w-]{1,40}>|@[A-Za-z0-9_]{3,32}/g)?.length ?? 0) > a.maxMentions) return 'too many mentions';
  if (a.maxCaps > 0) {
    const upper = content.match(/\p{Lu}/gu)?.length ?? 0, letters = upper + (content.match(/\p{Ll}/gu)?.length ?? 0);
    if (letters >= 12 && (upper / letters) * 100 > a.maxCaps) return 'too many capital letters';
  }
  return '';
}
