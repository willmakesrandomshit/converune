import type { DatabaseSync } from 'node:sqlite';
import { GUIDE_SCHEMA } from './guides.ts';
import { PAPER_SCHEMA } from './papers.ts';
import { FRONT_SCHEMA } from './front.ts';
import { SHELF_SCHEMA } from './shelf.ts';
import { ROOM_TABLES } from './rooms.ts';
import { BULK_TABLES } from './bulk.ts';
import { CATCHUP_SCHEMA } from './catchup.ts';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key BLOB NOT NULL, counter INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS passkeys_owner ON passkeys(user_id);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
INSERT OR IGNORE INTO meta (k, v) VALUES ('rev', 0);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pw_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
  status TEXT, is_bot INTEGER NOT NULL DEFAULT 0, owner_user_id TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0, suspended INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER,
  totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0, totp_last_step INTEGER NOT NULL DEFAULT 0,
  recovery_hash TEXT);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, expires_at INTEGER, user_agent TEXT);
CREATE TABLE IF NOT EXISTS communities (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'community',
  description TEXT, public INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS members (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','member')), joined_at INTEGER NOT NULL,
  timeout_until INTEGER,
  PRIMARY KEY (community_id, user_id));
CREATE TABLE IF NOT EXISTS bans (
  community_id TEXT NOT NULL, user_id TEXT NOT NULL, banned_by TEXT NOT NULL,
  reason TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (community_id, user_id));
CREATE TABLE IF NOT EXISTS appeals (
  id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', note TEXT, created_at INTEGER NOT NULL, resolved_by TEXT, resolved_at INTEGER);
CREATE INDEX IF NOT EXISTS appeals_by_community ON appeals (community_id, status);
CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL, created_at INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'text');
CREATE TABLE IF NOT EXISTS invites (
  code_hash TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL, expires_at INTEGER, max_uses INTEGER, uses INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id), content TEXT NOT NULL, nonce TEXT,
  created_at INTEGER NOT NULL, edited_at INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL, reply_to TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS messages_nonce ON messages(author_id, nonce) WHERE nonce IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_channel_seq ON messages(channel_id, seq);
CREATE INDEX IF NOT EXISTS messages_channel_rev ON messages(channel_id, rev);
CREATE INDEX IF NOT EXISTS messages_author ON messages(author_id);
CREATE TABLE IF NOT EXISTS pins (
  message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  pinned_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pins_channel ON pins(channel_id, created_at);
CREATE TABLE IF NOT EXISTS emojis (
  id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE, mime TEXT NOT NULL, data BLOB NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL, UNIQUE (community_id, name));
CREATE TABLE IF NOT EXISTS reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL, PRIMARY KEY (message_id, user_id, emoji));
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY, uploader_id TEXT NOT NULL REFERENCES users(id), channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES messages(id) ON DELETE CASCADE, name TEXT NOT NULL, mime TEXT NOT NULL,
  size INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS channel_reads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  last_seq INTEGER NOT NULL, PRIMARY KEY (user_id, channel_id));
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL, message_id TEXT NOT NULL, community_id TEXT NOT NULL,
  author_id TEXT NOT NULL, snapshot TEXT NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, resolved_by TEXT, resolution TEXT,
  UNIQUE (reporter_id, message_id));
CREATE TABLE IF NOT EXISTS webhooks (
  id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  bot_user_id TEXT NOT NULL, token_hash TEXT NOT NULL, name TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
CREATE TABLE IF NOT EXISTS oauth_apps (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, secret_hash TEXT NOT NULL,
  redirect_uris TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash TEXT PRIMARY KEY, app_id TEXT NOT NULL REFERENCES oauth_apps(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scopes TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS oauth_tokens_user ON oauth_tokens (user_id, app_id);
CREATE TABLE IF NOT EXISTS user_notes (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (owner_id, target_id));
CREATE TABLE IF NOT EXISTS scheduled_messages (
  id TEXT PRIMARY KEY, author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, content TEXT NOT NULL,
  send_at INTEGER NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', error TEXT);
CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled_messages (status, send_at);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, community_id TEXT, actor_id TEXT, action TEXT NOT NULL,
  target TEXT, detail TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS borrowed (
  item_id TEXT NOT NULL, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, PRIMARY KEY (item_id, community_id));
CREATE TABLE IF NOT EXISTS member_images (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, user_id TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (community_id, user_id));
CREATE TABLE IF NOT EXISTS relics (
  user_id TEXT NOT NULL, relic TEXT NOT NULL, no INTEGER NOT NULL, earned_at INTEGER NOT NULL, PRIMARY KEY (user_id, relic));
CREATE TABLE IF NOT EXISTS coins (
  user_id TEXT NOT NULL, why TEXT NOT NULL, amount INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, why));
`;

// Columns added after the first release; applied to older databases.
const COLUMNS: [string, string, string][] = [
  ['communities', 'kind', "TEXT NOT NULL DEFAULT 'community'"],
  ['communities', 'description', 'TEXT'],
  ['channels', 'created_by', 'TEXT'], ['channels', 'answer_id', 'TEXT'], ['channels', 'pinned_at', 'INTEGER'], // who started a thread, and the reply that answered it
  ['events', 'tz', "TEXT NOT NULL DEFAULT 'UTC'"], ['events', 'series_id', 'TEXT'], ['events', 'cancelled_at', 'INTEGER'], ['events', 'cancel_note', 'TEXT'], ['events', 'changes', 'INTEGER NOT NULL DEFAULT 0'], ['events', 'updated_at', 'INTEGER NOT NULL DEFAULT 0'],
  ['event_rsvps', 'state', "TEXT NOT NULL DEFAULT 'going'"], ['event_rsvps', 'answered', 'INTEGER NOT NULL DEFAULT 0'], ['event_rsvps', 'remind', 'INTEGER NOT NULL DEFAULT 10'], ['event_rsvps', 'told', 'INTEGER NOT NULL DEFAULT 0'],
  ['events', 'places', 'INTEGER'], ['events', 'names', "TEXT NOT NULL DEFAULT 'count'"], ['events', 'hosts', "TEXT NOT NULL DEFAULT ''"],
  ['communities', 'public', 'INTEGER NOT NULL DEFAULT 0'],
  ['push_subs', 'session', 'TEXT'], // the sign-in it belongs to: a device that was signed out hears nothing any more
  ['sessions', 'name', 'TEXT'], ['sessions', 'seen_on', 'INTEGER'], // what its owner calls the device, and the day (not the time) it was last used
  ['push_subs', 'wants', 'TEXT'], // what that device's owner has muted
  ['communities', 'vanity', 'TEXT'], ['communities', 'badge', 'TEXT'], // verified or partner, given by an admin
  ['roles', 'self_assign', 'INTEGER NOT NULL DEFAULT 0'],
  ['communities', 'questions', "TEXT NOT NULL DEFAULT '[]'"], ['communities', 'verification', 'INTEGER NOT NULL DEFAULT 0'],
  ['messages', 'via', 'TEXT'], ['channels', 'expire_hours', 'INTEGER NOT NULL DEFAULT 0'], ['messages', 'quiet', 'INTEGER NOT NULL DEFAULT 0'], ['devices', 'last_seen', 'INTEGER NOT NULL DEFAULT 0'],
  ['messages', 'forward', 'TEXT'], ['channels', 'auto_archive_days', 'INTEGER NOT NULL DEFAULT 0'], ['channels', 'reopened_at', 'INTEGER'],
  ['messages', 'crosspost', 'TEXT'],
  ['channels', 'kind', "TEXT NOT NULL DEFAULT 'text'"],
  ['members', 'timeout_until', 'INTEGER'],
  ['messages', 'reply_to', 'TEXT'],
  ['sessions', 'expires_at', 'INTEGER'],
  ['users', 'status', 'TEXT'], ['users', 'is_bot', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'owner_user_id', 'TEXT'],
  ['users', 'is_admin', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'badges', "TEXT NOT NULL DEFAULT ''"], ['users', 'suspended', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'deleted_at', 'INTEGER'],
  ['communities','paused_until','INTEGER'], ['communities','join_limit','INTEGER NOT NULL DEFAULT 0'],
  ['channels','archived','INTEGER NOT NULL DEFAULT 0'], ['channels','tags',"TEXT NOT NULL DEFAULT '[]'"],
  ['messages','poll','TEXT'], ['commands','options',"TEXT NOT NULL DEFAULT '[]'"],
  ['channels', 'topic', 'TEXT'], ['channels', 'slowmode', 'INTEGER NOT NULL DEFAULT 0'], ['channels', 'nsfw', 'INTEGER NOT NULL DEFAULT 0'],
  ['channels', 'category_id', 'TEXT'], ['channels', 'position', 'INTEGER NOT NULL DEFAULT 0'],
  ['communities', 'rules', 'TEXT'], ['communities', 'rules_required_at', 'INTEGER'], ['communities', 'welcome', 'TEXT'], ['communities', 'automod', 'TEXT'], ['members', 'rules_accepted_at', 'INTEGER'],
  ['messages', 'components', 'TEXT'], ['emojis', 'sticker', 'INTEGER NOT NULL DEFAULT 0'], ['channels', 'parent_channel_id', 'TEXT'], ['channels', 'parent_message_id', 'TEXT'],
  // minor_until: NULL = not asked yet, 0 = adult, otherwise when they turn 18 (nothing more exact than a month is ever stored). held: may not start new chats until an admin has looked.
  ['users', 'minor_until', 'INTEGER'], ['users', 'held', 'INTEGER NOT NULL DEFAULT 0'], ['friendships', 'hidden', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'og_no', 'INTEGER'], // which of the first 1,000 they are: given once, never reused
  ['users', 'relic_worn', 'TEXT'], ['users', 'colors', 'TEXT'], ['users', 'card_theme', 'TEXT'], ['users', 'join_sound', 'TEXT'], ['reactions', 'super', 'INTEGER NOT NULL DEFAULT 0'], ['roles', 'icon', "TEXT NOT NULL DEFAULT ''"], // NULL: never had one; '': has taken it off
  ['member_roles', 'until', 'INTEGER'], ['reports', 'kind', "TEXT NOT NULL DEFAULT 'other'"], ['reports', 'author_name', 'TEXT'],
  ['users', 'pw_unset', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'email', 'TEXT'], ['users', 'screen_dms', 'INTEGER NOT NULL DEFAULT 0'], ['members', 'request_state', 'TEXT'],
  ['users', 'display_name', 'TEXT'], ['users', 'pronouns', 'TEXT'], ['users', 'bio', 'TEXT'], ['users', 'presence', "TEXT NOT NULL DEFAULT 'online'"], ['members', 'nickname', 'TEXT'],
  ['users', 'totp_secret', 'TEXT'], ['users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'totp_last_step', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'recovery_hash', 'TEXT'],
  ['key_packages', 'created_at', 'INTEGER NOT NULL DEFAULT 0'], ['attachments','backend',"TEXT NOT NULL DEFAULT 'disk'"], ['attachments', 'w', 'INTEGER'], ['attachments', 'h', 'INTEGER'],
  ['device_requests','reviewer','TEXT'],
  ['mls_commits','device_change','TEXT'], ['messages', 'room', 'TEXT'], // the hidden channel whose own keys it was sealed with
  ['members','dm_join_epoch','INTEGER NOT NULL DEFAULT 1'], ['welcomes','dm_epoch','INTEGER NOT NULL DEFAULT 1'],
  ['communities', 'e2ee', 'INTEGER NOT NULL DEFAULT 0'], ['communities', 'mls_ready', 'INTEGER NOT NULL DEFAULT 0'], ['messages', 'ciphertext', 'BLOB'], ['communities', 'mls_epoch', 'INTEGER NOT NULL DEFAULT 0'], ['messages', 'epoch', 'INTEGER'], ['users', 'ephemeral', 'INTEGER NOT NULL DEFAULT 0'],
];

// End-to-end encryption delivery service: the server stores only opaque blobs (key packages, welcomes, ciphertext).
const E2EE_SCHEMA = `
CREATE TABLE IF NOT EXISTS roles (id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '', perms TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS member_roles (community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, user_id TEXT NOT NULL, role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE, PRIMARY KEY (user_id, role_id));
CREATE INDEX IF NOT EXISTS member_roles_comm ON member_roles(community_id, user_id);
CREATE TABLE IF NOT EXISTS community_art (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (community_id,kind));
CREATE TABLE IF NOT EXISTS command_grants (
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  bot_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(channel_id,bot_id)
);
CREATE TABLE IF NOT EXISTS channel_overrides (channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, role_id TEXT NOT NULL, view INTEGER NOT NULL DEFAULT 0, send INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (channel_id, role_id));
CREATE TRIGGER IF NOT EXISTS clear_member_access_v2 AFTER DELETE ON members
BEGIN
  DELETE FROM member_roles WHERE user_id=OLD.user_id AND community_id=OLD.community_id;
  DELETE FROM channel_overrides WHERE role_id = 'user:' || OLD.user_id
    AND channel_id IN (SELECT id FROM channels WHERE community_id = OLD.community_id);
END;
CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT, starts_at INTEGER NOT NULL, ends_at INTEGER, channel_id TEXT, created_by TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS event_rsvps (event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id TEXT NOT NULL, PRIMARY KEY (event_id, user_id));
CREATE TABLE IF NOT EXISTS sounds (id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, name TEXT NOT NULL COLLATE NOCASE, mime TEXT NOT NULL, data BLOB NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(community_id, name));
CREATE TABLE IF NOT EXISTS commands (bot_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', PRIMARY KEY (bot_id, name));
CREATE TABLE IF NOT EXISTS community_requests (id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('verified','partner')), about TEXT NOT NULL, links TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','declined')), note TEXT, created_at INTEGER NOT NULL, decided_at INTEGER, decided_by TEXT);
CREATE TABLE IF NOT EXISTS verify_requests (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, about TEXT NOT NULL, links TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','declined')), note TEXT, created_at INTEGER NOT NULL, decided_at INTEGER, decided_by TEXT);
CREATE TABLE IF NOT EXISTS push_subs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, endpoint TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS categories (id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS friendships (user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, requester TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending','accepted')), created_at INTEGER NOT NULL, PRIMARY KEY (user_a, user_b));
CREATE TABLE IF NOT EXISTS user_images (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('avatar','banner')), mime TEXT NOT NULL, data BLOB NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, kind));
CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS key_packages (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE, user_id TEXT NOT NULL, data BLOB NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS kp_dev ON key_packages(device_id, used);
CREATE TABLE IF NOT EXISTS device_requests (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL, PRIMARY KEY(community_id,user_id)
);
CREATE TRIGGER IF NOT EXISTS clear_device_request AFTER DELETE ON members BEGIN
  DELETE FROM device_requests WHERE community_id=OLD.community_id AND user_id=OLD.user_id;
END;
CREATE TABLE IF NOT EXISTS bridges (id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, channel_id TEXT NOT NULL UNIQUE REFERENCES channels(id) ON DELETE CASCADE, discord_channel TEXT NOT NULL UNIQUE, guild_name TEXT NOT NULL, discord_name TEXT NOT NULL, bot_user_id TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE, at INTEGER NOT NULL, told INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS reminders_due ON reminders(told, at);
CREATE TABLE IF NOT EXISTS identities (provider TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (provider, subject), UNIQUE (user_id, provider));
CREATE TABLE IF NOT EXISTS mail_codes (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, email TEXT NOT NULL, kind TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS vaults (user_id TEXT PRIMARY KEY, id TEXT NOT NULL, wraps TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS vault_items (user_id TEXT NOT NULL, message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE, data BLOB NOT NULL, PRIMARY KEY (user_id, message_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS vault_items_message ON vault_items(message_id);
CREATE TRIGGER IF NOT EXISTS vault_deleted AFTER UPDATE ON messages WHEN NEW.deleted = 1 AND OLD.deleted = 0 BEGIN DELETE FROM vault_items WHERE message_id = NEW.id; END;
CREATE TABLE IF NOT EXISTS mls_info (community_id TEXT PRIMARY KEY REFERENCES communities(id) ON DELETE CASCADE, epoch INTEGER NOT NULL, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS mls_commits (id INTEGER PRIMARY KEY AUTOINCREMENT, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, epoch INTEGER NOT NULL, author_id TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL, UNIQUE(community_id, epoch));
CREATE TABLE IF NOT EXISTS mls_roster (community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, user_id TEXT NOT NULL, PRIMARY KEY (community_id, user_id));
CREATE TABLE IF NOT EXISTS mls_pending (community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, user_id TEXT NOT NULL, PRIMARY KEY (community_id, user_id));
CREATE TABLE IF NOT EXISTS mls_removed (community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, user_id TEXT NOT NULL, PRIMARY KEY (community_id, user_id));
CREATE TABLE IF NOT EXISTS welcomes (id INTEGER PRIMARY KEY AUTOINCREMENT, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE, data BLOB NOT NULL, created_at INTEGER NOT NULL);
`;

export function initDb(db: DatabaseSync) {
  db.exec(SCHEMA);
  db.exec(E2EE_SCHEMA);
  db.exec(GUIDE_SCHEMA); db.exec(PAPER_SCHEMA); db.exec(FRONT_SCHEMA); db.exec(SHELF_SCHEMA); db.exec(CATCHUP_SCHEMA); db.exec(ROOM_TABLES); db.exec(BULK_TABLES);
  for (const [t, c, def] of COLUMNS) {
    if (!(db.prepare(`PRAGMA table_info(${t})`).all() as any[]).some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
  }
  db.exec('CREATE TABLE IF NOT EXISTS channel_follows (source_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, target_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (source_id, target_id))');
  db.exec('CREATE TABLE IF NOT EXISTS saved_templates (code TEXT PRIMARY KEY, community_id TEXT NOT NULL UNIQUE REFERENCES communities(id) ON DELETE CASCADE, name TEXT NOT NULL, data TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL)');
  db.exec('CREATE INDEX IF NOT EXISTS channels_community ON channels(community_id, kind)'); db.exec('CREATE INDEX IF NOT EXISTS channels_parent ON channels(parent_channel_id) WHERE parent_channel_id IS NOT NULL');
  db.exec('CREATE INDEX IF NOT EXISTS messages_room ON messages(room, epoch, seq) WHERE room IS NOT NULL');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email) WHERE email IS NOT NULL');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS communities_vanity ON communities(vanity) WHERE vanity IS NOT NULL');
  db.exec(`CREATE TABLE IF NOT EXISTS attachment_cleanup(id TEXT PRIMARY KEY);
    CREATE TRIGGER IF NOT EXISTS queue_postgres_delete AFTER DELETE ON attachments WHEN OLD.backend='postgres'
    BEGIN INSERT OR IGNORE INTO attachment_cleanup VALUES(OLD.id); END;`);
}
