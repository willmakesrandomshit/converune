// Turns a public Discord server template into a starting layout. Discord publishes a template's channel names, categories,
// roles and channel permissions to anyone who has its link. It never contains messages, members, pictures or emoji.
export type Override = [role: number | 'everyone', view: number, send: number]; // -1 deny, 0 no opinion, 1 allow
export interface ChannelExtra { topic?: string; slowmode?: number; nsfw?: boolean; overrides?: Override[] }
export type LayoutChannel = [name: string, kind: 'text' | 'voice' | 'announce' | 'stage' | 'forum', extra?: ChannelExtra];
export interface Layout { name: string; sections: { category: string | null; channels: LayoutChannel[] }[]; roles: { name: string; color: string; perms: string; selfAssign: boolean }[]; skipped: number }

/** The code in a template link, or a reason a person can act on. */
export function templateCode(link: string): { code: string } | { error: string } {
  const t = link.trim();
  if (/discord\.gg\/|discord(?:app)?\.com\/invite\//i.test(t)) return { error: 'That is an invite link. In Discord open Server Settings, then Server Template, and copy the link from there' };
  const code = t.match(/^(?:(?:https?:\/\/)?(?:www\.)?(?:discord\.new|discord(?:app)?\.com\/template)\/)?([A-Za-z0-9]{6,32})\/?$/)?.[1];
  return code ? { code } : { error: 'That does not look like a Discord template link. It starts with https://discord.new/' };
}

const KINDS: Record<number, LayoutChannel[1]> = { 0: 'text', 2: 'voice', 5: 'announce', 13: 'stage', 15: 'forum', 16: 'forum' };
const bit = (n: number) => 1n << BigInt(n);
const ADMIN = bit(3), VIEW = bit(10), SEND = bit(11), CONNECT = bit(20);
const GRANTS: [bigint, string][] = [[bit(1), 'kick'], [bit(2), 'ban'], [bit(4), 'manage_channels'], [bit(28), 'manage_roles'], [bit(7), 'view_audit'], [bit(13), 'delete_messages'], [bit(13), 'pin'], [bit(51), 'pin'], [bit(30), 'manage_sounds'], [bit(30), 'manage_emoji'], [bit(33), 'manage_events'], [bit(34), 'manage_threads'], [bit(40), 'timeout']];
const bits = (v: unknown) => { try { return BigInt(String(v ?? 0)); } catch { return 0n; } };
const text = (v: unknown, max: number) => [...String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()].slice(0, max).join('').trim();
const MAX_CHANNELS = 250, MAX_ROLES = 100;

export function layoutFrom(guild: any, allPerms: string[]): Layout {
  const list = (v: unknown): any[] => Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [];
  const everyone = bits(list(guild?.roles).find((r) => Number(r.id) === 0)?.permissions);
  // Discord lists the lowest role first; here the first role is the highest.
  const source = list(guild?.roles).filter((r) => Number(r.id) !== 0).reverse().slice(0, MAX_ROLES);
  const roles = source.map((r) => {
    const p = bits(r.permissions), color = Number(r.color);
    return { name: text(r.name, 32) || 'role', color: Number.isInteger(color) && color > 0 && color <= 0xffffff ? '#' + color.toString(16).padStart(6, '0') : '',
      perms: (p & ADMIN ? allPerms : [...new Set(GRANTS.filter(([b]) => p & b).map(([, name]) => name))].filter((x) => allPerms.includes(x))).join(','), selfAssign: false };
  });
  const access = (c: any, kind: LayoutChannel[1]): Override[] => {
    const rules = new Map(list(c.permission_overwrites).filter((o) => Number(o.type) === 0).map((o) => [Number(o.id), { allow: bits(o.allow), deny: bits(o.deny) }]));
    const all = rules.get(0) ?? { allow: 0n, deny: 0n };
    // A voice channel people may see but not enter has no equal here, so it is hidden from them: never more open than it was.
    const view = kind === 'voice' || kind === 'stage' ? [VIEW, CONNECT] : [VIEW];
    const decide = (need: bigint[], role: any | null): number => {
      const mine = role && rules.get(Number(role.id)), has = role ? bits(role.permissions) : 0n;
      if (role && has & ADMIN) return 1;
      const each = need.map((b) => {
        if (mine && mine.allow & b) return 1; if (mine && mine.deny & b) return -1;
        if (!role) return all.allow & b ? 1 : (all.deny & b) || !(everyone & b) ? -1 : 0;
        return !(all.allow & b) && !(all.deny & b) && !(everyone & b) && has & b ? 1 : 0; // the role itself opens what is closed for everyone else
      });
      if (each.includes(-1)) return -1;
      // Allowing only half of "see and enter" is not enough to get in.
      return each.every((x, i) => x === 1 || (role ? decide([need[i]], null) >= 0 : x === 0)) && each.includes(1) ? 1 : 0;
    };
    const base: Override = ['everyone', Math.min(0, decide(view, null)), Math.min(0, decide([SEND], null))];
    const out: Override[] = base[1] || base[2] ? [base] : [];
    source.forEach((r, i) => {
      let v = decide(view, r), s = decide([SEND], r);
      if (v === 1 && base[1] === 0) v = 0; if (s === 1 && base[2] === 0) s = 0; // already open to everyone
      if (v || s) out.push([i, v, s]);
    });
    return out;
  };
  const byPosition = (a: any, b: any) => (Number(a.position) || 0) - (Number(b.position) || 0);
  const channels = list(guild?.channels), usable = channels.filter((c) => KINDS[Number(c.type)]).sort((a, b) => Number(['voice', 'stage'].includes(KINDS[a.type])) - Number(['voice', 'stage'].includes(KINDS[b.type])) || byPosition(a, b));
  const cats = channels.filter((c) => Number(c.type) === 4).sort(byPosition).slice(0, 50);
  let left = MAX_CHANNELS;
  const inside = (id: unknown) => usable.filter((c) => (cats.some((k) => k.id === c.parent_id) ? c.parent_id : null) === id).slice(0, Math.min(left, 100)).map((c): LayoutChannel => {
    left--;
    const kind = KINDS[Number(c.type)], topic = text(c.topic, 256), slow = Number(c.rate_limit_per_user), overrides = access(c, kind);
    return [text(c.name, 64) || 'channel', kind, { ...(topic ? { topic } : {}), ...(Number.isInteger(slow) && slow > 0 ? { slowmode: Math.min(slow, 21600) } : {}), ...(c.nsfw ? { nsfw: true } : {}), ...(overrides.length ? { overrides } : {}) }];
  });
  const sections = [{ category: null as string | null, channels: inside(null) }, ...cats.map((k) => ({ category: text(k.name, 64) || 'category', channels: inside(k.id) }))].filter((s) => s.category || s.channels.length);
  if (left === MAX_CHANNELS) sections.unshift({ category: null, channels: [['general', 'text']] });
  return { name: text(guild?.name, 64) || 'My rune', sections, roles, skipped: usable.length - (MAX_CHANNELS - left) };
}

/** Only ever talks to Discord's public template address, without cookies or a login. */
export async function fetchTemplate(code: string, base = 'https://discord.com'): Promise<any> {
  const res = await fetch(`${base}/api/v10/guilds/templates/${code}`, { redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'ConveruneImport/1', accept: 'application/json' } });
  if (res.status === 404) { await res.body?.cancel(); throw new Error('gone'); }
  if (!res.ok || !res.body) { await res.body?.cancel(); throw new Error('unavailable'); }
  const parts: Uint8Array[] = []; let size = 0;
  for await (const p of res.body) { size += p.length; if (size > 4_000_000) throw new Error('unavailable'); parts.push(p); }
  return JSON.parse(Buffer.concat(parts).toString('utf8')).serialized_source_guild;
}
