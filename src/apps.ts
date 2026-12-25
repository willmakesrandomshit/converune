// Bots as apps: slash commands, buttons and menus, forms, suggestions while typing, and which channels an app may be used in.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpError, now } from './lib.ts';
import { UUID as ID, type Deps, type Reply } from './deps.ts';
interface More {
  requireRole(cid: string, uid: string, min: 'member' | 'admin' | 'owner'): void; assertCommunity(cid: string): void; role(cid: string, uid: string): string | undefined;
  commKind(cid: string): string | undefined; isE2eeCommunity(cid: string): boolean; notifyUser(uid: string, event: unknown): void; /** Has an open connection right now. */ online(uid: string): boolean;
}
export function createApps(d: Deps & More) {
  const { one, all, run, str, jbody, lim, channelFor, audit, requireRole, assertCommunity, role, commKind, isE2eeCommunity, notifyUser, online, announce: broadcast } = d;
  const chanAccess = (ch: { id: string; community_id: string }, uid: string, what: 'view' | 'send') => what === 'view' ? d.canSee(ch, uid) : d.canSend(ch, uid);
  interface FormField { id: string; label: string; long: boolean; required: boolean; max: number; value: string }
  const forms = new Map<string, { bot: string; recipient: string; channel: string; expires: number; customId: string; fields: FormField[] }>();
  const suggesting = new Map<string, { bot: string; done: (choices: string[]) => void }>();
  /** The one bot that offers this command in this channel, either as a member or through a channel grant. */
  function findCommand(ch: { id: string; community_id: string }, name: string, bot?: unknown): { bot_id: string; options: string } {
    const cands = all(`SELECT c.bot_id,c.options FROM commands c JOIN users u ON u.id=c.bot_id WHERE c.name=? AND u.suspended=0 AND u.deleted_at IS NULL AND
      (EXISTS (SELECT 1 FROM members WHERE user_id=c.bot_id AND community_id=?) OR EXISTS (SELECT 1 FROM command_grants WHERE bot_id=c.bot_id AND channel_id=?))`, name, ch.community_id, ch.id).filter((x) => !bot || one('SELECT 1 FROM users WHERE id = ? AND username = ? COLLATE NOCASE', x.bot_id, String(bot)));
    if (!cands.length) throw new HttpError(404, 'no bot here has that command');
    if (cands.length > 1) throw new HttpError(409, 'more than one bot has that command; say which with the bot field');
    if (!one('SELECT 1 FROM command_grants WHERE channel_id=? AND bot_id=?', ch.id, cands[0].bot_id)) channelFor(ch.id, cands[0].bot_id);
    return cands[0];
  }
  const interactions = new Map<string,{bot:string; recipient:string; channel:string; expires:number}>();
  function rememberInteraction(id:string,bot:string,recipient:string,channel:string) {
    for (const [k,v] of interactions) if (v.expires <= now()) interactions.delete(k);
    if (interactions.size >= 4096) throw new HttpError(429,'too many pending interactions');
    interactions.set(id,{bot,recipient,channel,expires:now()+30000});
  }
  return {
    async handle(req: IncomingMessage, method: string, path: string, user: { id: string; is_bot: number }): Promise<Reply> {
      let r = null as RegExpMatchArray | null;
      const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
      if (m(`/channels/${ID}/apps`) && ['GET','POST','DELETE'].includes(method)) {
        const b = method === 'GET' ? {} : await jbody(req);
        const ch = channelFor(r![1],user.id);
        assertCommunity(ch.community_id);
        requireRole(ch.community_id,user.id,'admin');
        if (user.is_bot || isE2eeCommunity(ch.community_id) || ch.kind !== 'text') throw new HttpError(403,'Apps require an open text channel');
        if (method === 'GET') return [200,{apps:all('SELECT u.id,u.username FROM command_grants g JOIN users u ON g.bot_id=u.id WHERE g.channel_id=?',ch.id)}];
        const bot = one('SELECT id,username FROM users WHERE username=? AND is_bot=1 AND owner_user_id IS NOT NULL AND deleted_at IS NULL AND suspended=0',String(b.username));
        if (!bot) throw new HttpError(404,'App unavailable');
        if (method === 'POST') {
          if (role(ch.community_id,bot.id)) throw new HttpError(409,'This bot already has rune membership');
          run('INSERT OR IGNORE INTO command_grants VALUES(?,?)',ch.id,bot.id);
        } else {
          run('DELETE FROM command_grants WHERE channel_id=? AND bot_id=?',ch.id,bot.id);
          for (const map of [interactions, forms]) for (const [id,e] of map) if (e.bot === bot.id && e.channel === ch.id) map.delete(id);
        }
        audit(ch.community_id,user.id,method === 'POST'?'app.authorize':'app.revoke',bot.id,ch.id);
        broadcast(ch.community_id,{type:'commands.changed',channelId:ch.id});
        return [200,{ok:true}];
      }
      // Private interactions are single-use, in memory, and delivered only to the initiating account.
      if (method === 'POST' && m(`/interactions/${ID}/reply`)) {
        const text = str((await jbody(req)).content,1,500,'reply');
        const entry = interactions.get(r![1]);
        if (!entry || entry.bot !== user.id || entry.expires <= now()) throw new HttpError(404,'interaction unavailable');
        if (!one('SELECT 1 FROM command_grants WHERE channel_id=? AND bot_id=?',entry.channel,user.id)) channelFor(entry.channel,user.id);
        channelFor(entry.channel,entry.recipient);
        interactions.delete(r![1]);
        notifyUser(entry.recipient,{type:'interaction.reply',id:r![1],channelId:entry.channel,bot:one('SELECT username FROM users WHERE id=?',user.id).username,content:text});
        return [200,{ok:true}];
      }
      // A bot can answer an interaction with a form. The answers go back to that bot only, as a new interaction it can reply to.
      if (method === 'POST' && m(`/interactions/${ID}/form`)) {
        const b = await jbody(req), entry = interactions.get(r![1]);
        if (!entry || entry.bot !== user.id || entry.expires <= now()) throw new HttpError(404, 'interaction unavailable');
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(b.id))) throw new HttpError(400, 'invalid form id');
        const title = str(b.title, 1, 60, 'title'), seen = new Set<string>();
        if (!Array.isArray(b.fields) || !b.fields.length || b.fields.length > 5) throw new HttpError(400, 'a form has 1 to 5 fields');
        const fields: FormField[] = b.fields.map((f: any) => {
          if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(f?.id)) || seen.has(f.id)) throw new HttpError(400, 'invalid field id'); seen.add(f.id);
          const max = f.max === undefined ? 1000 : Number(f.max); if (!Number.isInteger(max) || max < 1 || max > 2000) throw new HttpError(400, 'invalid field length');
          return { id: String(f.id), label: str(f.label, 1, 60, 'label'), long: f.long === true, required: f.required !== false, max, value: f.value === undefined ? '' : str(f.value, 0, max, 'value') };
        });
        channelFor(entry.channel, entry.recipient);
        interactions.delete(r![1]);
        for (const [k, v] of forms) if (v.expires <= now()) forms.delete(k);
        if (forms.size >= 4096) throw new HttpError(429, 'too many open forms');
        const id = randomUUID(); forms.set(id, { ...entry, expires: now() + 15 * 60_000, customId: String(b.id), fields });
        notifyUser(entry.recipient, { type: 'interaction.form', id, interactionId: r![1], channelId: entry.channel, bot: one('SELECT username FROM users WHERE id = ?', user.id).username, title, fields });
        return [200, { id }];
      }
      if (method === 'POST' && m(`/forms/${ID}`)) {
        const f = forms.get(r![1]); if (!f || f.recipient !== user.id || f.expires <= now()) throw new HttpError(404, 'that form has expired');
        const v = (await jbody(req)).values ?? {}, values: Record<string, string> = Object.create(null);
        for (const x of f.fields) { const t = typeof v[x.id] === 'string' ? v[x.id].trim() : ''; if (x.required && !t) throw new HttpError(400, 'fill in ' + x.label); if (t.length > x.max) throw new HttpError(400, x.label + ' is too long'); values[x.id] = t; }
        const ch = channelFor(f.channel, user.id); if (!chanAccess(ch, user.id, 'send')) throw new HttpError(403, 'cannot interact here');
        if (!one('SELECT 1 FROM command_grants WHERE channel_id = ? AND bot_id = ?', ch.id, f.bot)) channelFor(ch.id, f.bot);
        if (!online(f.bot)) throw new HttpError(503, 'that bot is not connected right now');
        if (!forms.delete(r![1])) throw new HttpError(404, 'that form has expired'); // one answer per form
        const id = randomUUID(); rememberInteraction(id, f.bot, user.id, ch.id);
        notifyUser(f.bot, { type: 'interaction', kind: 'form', id, customId: f.customId, values, channelId: ch.id, communityId: ch.community_id, user: { id: user.id, username: one('SELECT username FROM users WHERE id = ?', user.id).username } });
        return [202, { id }];
      }
      // Option autocomplete: the bot has two and a half seconds to suggest values while the person types.
      if (method === 'POST' && m(`/interactions/${ID}/suggest`)) {
        const w = suggesting.get(r![1]), b = await jbody(req); if (!w || w.bot !== user.id) throw new HttpError(404, 'interaction unavailable');
        if (!Array.isArray(b.choices) || b.choices.length > 25) throw new HttpError(400, 'up to 25 choices');
        w.done(b.choices.map((x: unknown) => str(x, 1, 100, 'choice'))); return [200, { ok: true }];
      }
      if (method === 'POST' && m(`/channels/${ID}/autocomplete`)) {
        const ch = channelFor(r![1], user.id), b = await jbody(req); lim(`sug:${user.id}`, 120, 60_000);
        if (!chanAccess(ch, user.id, 'send') || commKind(ch.community_id) !== 'community' || isE2eeCommunity(ch.community_id)) throw new HttpError(403, 'commands disabled here');
        const cmd = findCommand(ch, String(b.name ?? '').toLowerCase(), b.bot);
        const field = JSON.parse(cmd.options).find((f: any) => f.name === b.option && f.autocomplete); if (!field) throw new HttpError(400, 'that option has no suggestions');
        const value = typeof b.value === 'string' ? b.value.slice(0, 100) : '';
        if (suggesting.size >= 1000 || !online(cmd.bot_id)) return [200, { choices: [] }];
        const id = randomUUID();
        const choices = await new Promise<string[]>((resolve) => {
          const done = (c: string[]) => { clearTimeout(t); suggesting.delete(id); resolve(c); }, t = setTimeout(() => done([]), 2500);
          suggesting.set(id, { bot: cmd.bot_id, done });
          notifyUser(cmd.bot_id, { type: 'interaction', kind: 'autocomplete', id, command: b.name, option: field.name, value, channelId: ch.id, communityId: ch.community_id, user: { id: user.id, username: one('SELECT username FROM users WHERE id = ?', user.id).username } });
        });
        return [200, { choices }];
      }
      if ((method === 'GET' || method === 'DELETE') && m(`/bots/${ID}/commands(?:/([a-z0-9_-]{1,32}))?`)) {
        const bot = one('SELECT id FROM users WHERE id=? AND is_bot=1 AND owner_user_id=?',r![1],user.id);
        if (!bot) throw new HttpError(404,'bot unavailable');
        if (method === 'DELETE') {
          if (!r![2]) throw new HttpError(400,'command required');
          run('DELETE FROM commands WHERE bot_id=? AND name=?',bot.id,r![2]); return [200,{ok:true}];
        }
        return [200,{commands:all('SELECT name,description,options FROM commands WHERE bot_id=?',bot.id).map(c => ({...c,options:JSON.parse(c.options)}))}];
      }
      // ---- bot slash commands and buttons ----
      if (method === 'POST' && m(`/bots/${ID}/commands`)) {
        const bot = one('SELECT id FROM users WHERE id = ? AND is_bot = 1 AND owner_user_id = ?', r![1], user.id); if (!bot) throw new HttpError(404, 'not found');
        const b = await jbody(req), name = String(b.name ?? '').toLowerCase();
        if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new HttpError(400, 'command names are 1 to 32 lowercase letters, numbers, - or _');
        if (!one('SELECT 1 FROM commands WHERE bot_id = ? AND name = ?', bot.id, name) && one('SELECT COUNT(*) AS n FROM commands WHERE bot_id = ?', bot.id).n >= 25) throw new HttpError(400, 'at most 25 commands per bot');
        const options = b.options ?? [];
        if (!Array.isArray(options) || options.length > 8) throw new HttpError(400,'invalid command options');
        const names = new Set<string>();
        const fields = options.map((o:any) => {
          if (typeof o?.name !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(o.name) || names.has(o.name) ||
              !['string','integer','boolean'].includes(o.type)) throw new HttpError(400,'invalid command field');
          names.add(o.name);
          if (o.choices && (!Array.isArray(o.choices) || o.choices.length>15 || o.type!=='string')) throw new HttpError(400,'invalid choices');
          if (o.autocomplete && (o.type !== 'string' || o.choices?.length)) throw new HttpError(400, 'suggestions need a text option without fixed choices');
          return {name:o.name,type:o.type,required:!!o.required,autocomplete:o.autocomplete ? true : undefined,choices:o.choices?.map((x:unknown)=>str(x,1,60,'choice'))};
        });
        run('INSERT INTO commands (bot_id,name,description,options) VALUES (?,?,?,?) ON CONFLICT(bot_id,name) DO UPDATE SET description=excluded.description,options=excluded.options',bot.id,name,b.description ? str(b.description,1,100,'description') : '',JSON.stringify(fields));
        return [201, { name }];
      }
      if (method === 'GET' && m(`/communities/${ID}/commands`)) {
        requireRole(r![1], user.id, 'member'); assertCommunity(r![1]);
        const cid = r![1];
        const commands = all(`SELECT c.name,c.description,c.options,u.username AS bot,u.id AS botId FROM commands c
          JOIN users u ON u.id=c.bot_id JOIN members m ON m.user_id=c.bot_id
          WHERE m.community_id=? AND u.deleted_at IS NULL AND u.suspended=0 ORDER BY c.name`,cid);
        const scoped = all(`SELECT c.name,c.description,c.options,u.username AS bot,u.id AS botId,ch.id AS channelId FROM command_grants g
          JOIN users u ON u.id=g.bot_id JOIN commands c ON c.bot_id=u.id JOIN channels ch ON ch.id=g.channel_id
          WHERE ch.community_id=? AND u.deleted_at IS NULL AND u.suspended=0 ORDER BY c.name`,cid)
          .filter(row => chanAccess({id:row.channelId,community_id:cid},user.id,'view'));
        return [200,{commands:[...commands,...scoped].map(c => ({...c,options:JSON.parse(c.options)}))}];
      }
      if (method === 'POST' && m(`/channels/${ID}/commands`)) {
        const ch = channelFor(r![1], user.id); if (commKind(ch.community_id) !== 'community') throw new HttpError(400, 'commands work in runes'); lim(`cmd:${user.id}`, 30, 60_000);
        if (!chanAccess(ch, user.id, 'send')) throw new HttpError(403, 'you cannot send messages in this channel');
        const b = await jbody(req), name = String(b.name ?? '').toLowerCase(), args = typeof b.args === 'string' ? b.args.slice(0, 1000) : '';
        channelFor(ch.id,user.id);
        if (!chanAccess(ch,user.id,'send')) throw new HttpError(403,'Cannot send');
        const cmd = findCommand(ch, name, b.bot), botId = cmd.bot_id;
        if (isE2eeCommunity(ch.community_id)) throw new HttpError(403,'commands disabled here');
        const options:Record<string,unknown> = Object.create(null);
        for (const field of JSON.parse(cmd.options)) {
          const val = b.options?.[field.name];
          if (val == null || val === '') {
            if (field.required) throw new HttpError(400,'missing '+field.name);
            continue;
          }
          if (field.type === 'integer' ? !Number.isSafeInteger(val) : typeof val !== field.type ||
              (field.type === 'string' && (val.length>400 || (field.choices?.length && !field.choices.includes(val))))) throw new HttpError(400,'invalid '+field.name);
          options[field.name] = val;
        }
        if (!online(botId)) throw new HttpError(503, 'that bot is not connected right now');
        const id = randomUUID();
        rememberInteraction(id,botId,user.id,ch.id);
        notifyUser(botId, { type: 'interaction', kind: 'command', id, options, command: name, args, channelId: ch.id, communityId: ch.community_id, user: { id: user.id, username: one('SELECT username FROM users WHERE id = ?', user.id).username } });
        return [202, { id }];
      }
      if (method === 'POST' && m(`/messages/${ID}/components/([A-Za-z0-9_-]{1,40})`)) {
        const msg = one('SELECT * FROM messages WHERE id = ?', r![1]); if (!msg || msg.deleted || !msg.components) throw new HttpError(404, 'not found');
        const ch = channelFor(msg.channel_id, user.id); lim(`cmp:${user.id}`, 60, 60_000);
        const component = JSON.parse(msg.components).find((c:any) => c.id === r![2]);
        if (!component) throw new HttpError(404,'no such button');
        const value = component.choices ? (await jbody(req)).value : undefined;
        if (component.choices && !component.choices.includes(value)) throw new HttpError(400,'invalid choice');
        channelFor(ch.id,msg.author_id);
        if (!chanAccess(ch,user.id,'send')) throw new HttpError(403,'cannot interact here');
        if (!online(msg.author_id)) throw new HttpError(503, 'that bot is not connected right now');
        const id = randomUUID();
        rememberInteraction(id,msg.author_id,user.id,ch.id);
        notifyUser(msg.author_id, { type: 'interaction', kind: 'component', id, value, customId: r![2], messageId: msg.id, channelId: ch.id, communityId: ch.community_id, user: { id: user.id, username: one('SELECT username FROM users WHERE id = ?', user.id).username } });
        return [202, { id }];
      }
      return null;
    },
  };
}
