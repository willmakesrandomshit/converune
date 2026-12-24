// Who may see and write in a channel. One policy, used both to enforce access and to explain it, so the explanation cannot drift from the rule.
export interface Override { role_id: string; view: number; send: number }
export type What = 'view' | 'send';
export type Source = 'open' | 'everyone' | 'role' | 'member';
export interface Ruling { ok: boolean; source: Source; roleId?: string }

/** One channel's own rules, for somebody who is an ordinary member. A rule for this person beats their roles; among roles any "allow" beats any "deny"; roles beat @everyone. */
function rule(rules: Override[], uid: string | null, roleIds: Set<string>, what: What): Ruling {
  const own = uid ? rules.find((o) => o.role_id === 'user:' + uid) : undefined;
  if (own?.[what]) return { ok: own[what] === 1, source: 'member' };
  const mine = rules.filter((o) => roleIds.has(o.role_id)), hit = mine.find((o) => o[what] === 1) ?? mine.find((o) => o[what] === -1);
  if (hit) return { ok: hit[what] === 1, source: 'role', roleId: hit.role_id };
  const all = rules.find((o) => o.role_id === 'everyone');
  return all?.[what] ? { ok: all[what] === 1, source: 'everyone' } : { ok: true, source: 'open' };
}
/** Writing needs seeing: somebody who may not see a channel may not write in it, whatever its send rule says. */
export function decide(rules: Override[], uid: string | null, roleIds: Set<string>, what: What): Ruling {
  const view = rule(rules, uid, roleIds, 'view');
  return what === 'view' || !view.ok ? view : rule(rules, uid, roleIds, 'send');
}
