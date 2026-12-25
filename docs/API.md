# Converune API (alpha: may change without notice)

Base: `<origin><basePath>/api` (hosted alpha: `https://converune.wilbot.link/api`). JSON in and out. Authenticate with `Authorization: Bearer <token>`. Tokens come from `POST /login`, `POST /register`, `POST /recover`, or a bot token (Settings → Developers). Errors are `{"error": "..."}` with a meaningful HTTP status; `429` means rate-limited. This list is derived from `src/server.ts`; that file is the source of truth.

## Account
| Method & path | Notes |
|---|---|
| `GET /config` | public; ICE servers, limits, registration state |
| `POST /register` `{username,password}` | returns `token` and a one-time `recoveryCode`; password 10–200 chars. `{quick:true, name, invite}` makes an account with only a name, given a valid invite; the first `POST /me/password` `{newPassword}` returns its recovery code |
| `POST /me/device-links`, `GET|POST /device-links/:code` | one-time sign-in on another device, valid for two minutes |
| `POST /messages/:id/reminder` `{minutes}`, `GET /reminders`, `DELETE /reminders/:id` | personal reminders; a `reminder` event arrives when one is due |
| `GET /people` | no sign-in: how many people have an account. Bots, demo accounts and deleted accounts are left out |
| `GET /invites/:code` | no sign-in: community name, description, member count and whether it is encrypted |
| `POST /login` `{username,password,totp?}` | `403 {totp:true}` if a 2FA code is needed |
| `POST /recover` `{username,recoveryCode,newPassword}` | issues a new recovery code |
| `POST /email/start` `{email,kind:"signin"\|"reset"}` | always `202`, whether or not the address has an account |
| `POST /email/look`, `POST /email/use` `{token,newPassword?,totp?}` | what a mailed link is for, then using it (once, within 30 minutes) |
| `POST /auth/{google,discord}/start` `{challenge,link?}` | `challenge` is the base64url SHA-256 of a secret the browser keeps; returns the `url` to visit |
| `POST /auth/finish` `{ticket,secret,username?,keepEmail?,totp?}` | returns a token, `{linked}`, or `{fresh:true}` when a username must be chosen |
| `PUT/DELETE /me/email`, `DELETE /me/linked/{google,discord}` | need the password when the account has one |
| `POST /logout`, `GET /me`, `PUT /me/status` | |
| `GET /sessions`, `DELETE /sessions/:id` | revoking closes that device's socket |
| `POST /me/totp/setup`, `/enable`, `/disable`; `POST /me/password` | |
| `GET /me/export` | full JSON export of your data |
| `DELETE /me` `{password,totp?}` | anonymises and wipes content |
| `GET /badges`, `GET|POST|DELETE /me/verification` | badge phase; apply with `{kind, about, links}` |
| `GET /voice/ice` | ICE servers for the next call, with short-lived relay sign-ins when a relay is set up |
| `GET /users/:name`, `GET /blocks`, `POST|DELETE /blocks/:id` | a profile has `createdAt`; `?community=ID` adds `joined` `{name, at}` when you are both members |

## Communities, channels, DMs
`GET|POST /communities` (`discordTemplate` copies a Discord template), `POST /discord-template` `{link}` (preview), `POST /communities/import`, `GET /discover`, `PATCH|DELETE /communities/:id`, `POST /communities/:id/{join,leave,transfer,channels,invites,webhooks}`, `POST /invites/:code/join`, `GET /communities/:id/{members,audit,reports,webhooks,export,search?q=}`, `DELETE /channels/:id`, `GET|POST /dms`.
Moderation: `DELETE /communities/:id/members/:uid` (kick), `POST …/members/:uid/ban`, `POST …/members/:uid/role`, `POST …/members/:uid/timeout {minutes}`.

## Messages
- `GET /channels/:id/messages?since=<rev>|before=<seq>&limit=` (`since` gives everything changed after a revision: use it to resync)
- `POST /channels/:id/messages {content, nonce, replyTo?, attachmentIds?}`: retry-safe: the same `nonce` returns the original message
- `PATCH|DELETE /messages/:id`, `PUT|DELETE /messages/:id/reactions/:emoji`, `POST /messages/:id/report {reason}`
- `POST /channels/:id/read`, `POST /channels/:id/attachments?name=` (supported images, audio or videos up to 25 MB each, opaque bytes for encrypted media), `GET /files/:id` (authenticated)

## Bots and webhooks
`GET|POST /bots`, `POST /bots/:id/token`, `DELETE /bots/:id` (max 5 per account). Incoming webhook: `POST /webhooks/:id/:token {content}` (no auth header; the URL is the secret).

## Platform admin (users with `is_admin`, set only via the server CLI)
`GET /admin/reports`, `GET /admin/stats`, `POST /admin/users/:name/suspend {"suspended": true|false}` (suspending also revokes sessions and closes sockets). There is no admin UI yet: use the API, e.g. with curl and your admin token.

## WebSocket: `<basePath>/ws`
1. Send `{"type":"auth","token":"…"}` within 5 s → `{"type":"ready"}`.
2. Server pushes `message.create|update|delete`, `channel.create|delete`, `dm.create`, `community.removed`, `presence`, `voice.state`, `voice.peers`, `voice.signal`.
3. Client may send `voice.join {channelId}`, `voice.leave`, `voice.signal {to, data}` (WebRTC offer/answer/candidate relay). Joining on a second device takes the call over; the first gets `voice.left {channelId, moved: true}`.
4. Close codes: `4401` unauthorised/revoked/expired, `4408` no `auth` message within 20 seconds (just reconnect), `4429` rate-limited. Reconnect, then call `GET …/messages?since=` to fill gaps.
Membership is rechecked for every event delivered.

## End-to-end encryption delivery service
The server stores and orders opaque blobs; it never sees keys or plaintext. All routes need a signed-in user.
- `PUT /api/e2ee/devices/:deviceId/keypackages` `{ keyPackages: [base64] }` publish single-use MLS key packages for a device (≤10 devices per account).
- `GET /api/e2ee/devices/:deviceId/keypackages` → `{ registered, unused }`.
- `GET /api/e2ee/users/:username/keypackages` → one unused key package per device of that user (consumes them).
- `POST /api/dms/:id/mls` `{ welcome, devices }` creator publishes the Welcome for a new DM/group chat.
- `GET /api/e2ee/welcomes?deviceId=` / `DELETE /api/e2ee/welcomes/:id` pending Welcomes for a device.
- Encrypted communities: `POST /api/communities` accepts `encrypted:false` to opt out; `POST /communities/:id/mls/init`, `GET /communities/:id/mls` (epoch, pending adds, pending removals, roster), `POST /communities/:id/mls/commit` `{ baseEpoch, commit, welcome?, devices?, addedUsers?, removedUsers? }` (409 `stale epoch` if another commit won), `GET /communities/:id/mls/log?epoch=&after=` (messages of that epoch plus the commit that ends it).
- Hidden channels of encrypted communities have a group of their own, named after the channel. `GET /communities/:id/mls` lists the ones you may see as `rooms: [{ id, channels, epoch, ready, seq }]` (`?todo` adds how many people wait to be let in or taken out). `GET /rooms/:channelId`, `/rooms/:channelId/log?epoch=&after=`, `/info`; `POST /rooms/:channelId/init` `{ epoch, info }`, `/commit` `{ epoch, commit, info, welcome?, devices?, addedUsers?, removedUsers? }`, `/join` `{ epoch, commit, info, device }`; `GET /rooms/welcomes?deviceId=`, `DELETE /rooms/welcomes/:id`. A message there needs `room: channelId` and that group's `epoch`; 409 with `renew: true` means somebody has to be taken out first.
- Messages in encrypted conversations: `POST /channels/:id/messages` `{ ciphertext, nonce, epoch?, attachmentIds? }` (`epoch` required in communities; 409 `stale epoch` means re-encrypt after syncing). Plaintext `content`, server edits and server reactions are refused. Uploads in encrypted conversations are opaque client-encrypted blobs (≤ 5 MB + 1 KB, name stored as `encrypted`).


## Workspace additions

- PUT /me/profile accepts partial changes to bio, displayName and pronouns. Use an empty string to clear a field.
- PUT /me/dm-settings accepts a boolean screenDms. New non-friend conversations then have a pending requestState for the recipient. PUT /dms/:id/request supports action values accept, hide and restore.
- GET /communities/:id/art?kind=icon or kind=banner returns a member-only image. PUT accepts image bytes from administrators and DELETE clears the artwork.
- GET /channels/:id/messages?around=messageId returns up to 30 messages either side of a target. POST /channels/:id/read accepts a sequence number in seq.
- GET /communities/:id/search accepts space-separated terms in q, including from:, in:, mentions:, before:, after:, pinned: and has: with image, video, file, audio or link. Dates use UTC. Pass next as beforeSeq to retrieve older matches. Encrypted search stays in the browser.
- Channel overrides accept user:<member ID> in roleId. Individual decisions override role and everyone decisions. A thread cannot grant access denied by the parent. Removing a member clears their individual overrides.
- Additional role permissions are manage_events, manage_sounds, view_audit and post_announcements.

## Community controls

- `PATCH /threads/:id` accepts `{"archived":true}` or `false` in the archived field. Archived threads reject new posts. A forum post can include a `tags` array.
- Event creation accepts `count` (1–26) and `everyDays` (1, 7, 14 or 28). Occurrences have separate IDs, RSVPs and fixed UTC intervals.
- `PUT /communities/:id/join-policy` accepts `perMinute` (0–1000) and `pauseMinutes` (0, 15, 60 or 1440). Zero disables that restriction. `PUT /communities/:id/role-order` takes every role ID once in the `ids` array.
- `POST /messages/:id/close-poll` closes an open-channel poll. The composer supports `/poll --multi --hours=24 Question | One | Two`. Voters are visible.
- `GET /channels/:id/revision` checks access and returns the maximum message revision.

## Bot helpers

Use [JavaScript](../sdk/javascript/converune.mjs) or [Python](../sdk/python/converune.py) with a caller-supplied REST transport taking method, path and JSON body. Register commands through the bot owner's transport. Use the bot's own transport for dispatch and feed it parsed WebSocket events. A private reply is single-use within 30 seconds and is sent to the initiating account's connected clients. `send` posts publicly to the channel.

```js
const commands = new ConveruneBot(ownerRequest);
await commands.register(botId, {name:'ping', description:'Check availability'});
const bot = new ConveruneBot(botRequest);
bot.on('command', 'ping', ({reply}) => reply('Online'));
await bot.dispatch(event);
```

```python
bot = ConveruneBot(bot_request)

@bot.on("command", "ping")
def ping(event, reply, send):
    reply("Online")

bot.dispatch(event)
```

Commands accept up to eight named `options` with `type` set to `string`, `integer` or `boolean`. A string option may include `choices`. For a button or select, register a `component` handler by custom ID and read the selected `value` from the event.

## Channel command grants

An administrator can `GET /channels/:id/apps` or `POST` and `DELETE` at that path with `{"username":"clockwork"}`. Only unencrypted community text channels support grants. A scoped command returned by the community command list includes `channelId`. The bot receives the caller's username and ID, community ID, channel ID, command, arguments and submitted options. The grant permits a single private response for 30 seconds and does not provide message history or channel posting. Revoking it cancels pending replies. Remove any independent membership separately.

The GitHub Actions `sdk` job builds, installs and checks the JavaScript tarball and Python wheel. Download the `converune-sdks` artifact from a successful run. Use `npm install ./converune-bot-0.0.1.tgz` or `python -m pip install ./converune_bot-0.0.1-py3-none-any.whl` after extraction. The respective imports are `import {ConveruneBot} from 'converune-bot'` and `from converune import ConveruneBot`.


## Scheduled messages
`POST /api/channels/:id/scheduled` `{content, sendAt}` (ms epoch, 30 s to 30 days ahead; plaintext communities only) · `GET /api/scheduled` (your pending items and those from the last 24 h, with `status` pending|sent|failed and `error`) · `DELETE /api/scheduled/:id` (cancel a pending one).

## Ban appeals
`POST /api/communities/:id/appeals` `{message}` (banned people only) · `GET /api/appeals` (your own, with `status` and the admin's `note`) · `GET /api/communities/:id/appeals` (admins: waiting appeals) · `POST /api/appeals/:id/resolve` `{action: accept|deny, note?}` (admins; accept lifts the ban). A refused join returns `403 banned` with `communityId` so a client can offer an appeal.

## Onboarding, notes and thread auto-archive
`PUT /api/communities/:id/onboarding` also takes `verification` (0, 1, 2) and `questions` `[{title, options:[{label, roleId}]}]` (admins; roles must be pickable) · `GET|PUT /api/users/:id/note` `{note}` (private to you) · `PATCH /api/threads/:id` `{autoArchiveDays: 0|1|3|7}`.

## Forwarding, forms and suggestions
`POST /api/channels/:id/messages` `{forwardOf}` copies a message you can read (plaintext only). Bots: `POST /api/interactions/:id/form` `{id, title, fields: [{id, label, long, required, max, value}]}` answers a command or button with a form (1 to 5 fields, open for 15 minutes); the answers arrive as an interaction with `kind: "form"`, `customId` and `values`. A text option registered with `autocomplete: true` sends `kind: "autocomplete"` with `option` and `value`; answer within 2.5 seconds with `POST /api/interactions/:id/suggest` `{choices}`.

## App logins (OAuth 2)
Create an app under Settings → Developers. Send people to `<server>/authorize?response_type=code&client_id=…&redirect_uri=…&scope=identify%20communities&state=…&code_challenge=…&code_challenge_method=S256`. PKCE is required and the redirect address must match a registered one exactly. Then, from your server: `POST /api/oauth/token` (form or JSON) with `grant_type=authorization_code, code, redirect_uri, client_id, client_secret, code_verifier`. Codes last 2 minutes and work once. With the returned Bearer token: `GET /api/oauth/me` and `GET /api/oauth/communities`. App tokens work nowhere else. `POST /api/oauth/revoke` `{token, client_id, client_secret}` ends one.

## What bots can do, by kind of rune
Two examples that run as they are: [JavaScript](../examples/bot.mjs) and [Python](../examples/bot.py). Both show a refused request.

| | Open rune | Encrypted rune or DM |
|---|---|---|
| Bots, commands, buttons, forms | Yes | No: the server refuses them, because it cannot read or write there |
| Webhooks | Yes | No |
| Server search, scheduled messages, forwarding by id | Yes | No; search runs on the device |
| Guides | Yes | No |
| Channels, roles, events, reports, access inspector | Yes | Yes: names and settings are visible to the server |

`400` the request is wrong · `401` the token no longer works · `403` not allowed, do not repeat it · `404` not there, or not visible to you (the two look alike on purpose) · `409` changed meanwhile or already done · `429` wait `Retry-After` seconds. Send a `nonce` with every message: the same nonce in the same channel returns the first message instead of a second one.

## Home and saved messages
`GET /api/home` replies and mentions in open runes, followed threads with news, saved messages, coming events · `GET /api/me/saved` → `{ids}` · `POST /api/me/saved` `{messageIds}` · `DELETE /api/me/saved/:messageId` · `PUT|DELETE /api/threads/:id/follow` · `PUT|DELETE /api/threads/:id/answer` `{messageId}` (whoever asked, or a moderator).

## Guides (open runes)
`GET /api/communities/:id/guides?q=&tag=` · `POST /api/channels/:id/guides` `{title, body, tags, quotes: [{messageId}]}` makes a draft · `GET|PATCH|DELETE /api/guides/:id` (`PATCH` takes the version you started from and answers `409` when somebody else saved in between; `published: true` shows it to everybody who can open the channel) · `PUT /api/guides/:id/keepers` · `GET /api/guides/:id/versions[/:n]`. The role permission is `manage_guides`.

## Who can open what
For people who may manage channels. `GET /api/communities/:id/access?member=` or `?roles=` lists every channel with `view`, `send` and why · `GET /api/channels/:id/access` lists everybody for one channel · `POST /api/channels/:id/access/preview` `{overrides}` says who would gain or lose access and changes nothing.

## Events
`PATCH /api/events/:id` · `POST /api/events/:id/cancel` `{note?}` keeps the event and marks it called off · `PUT /api/events/:id/rsvp` `{state: going|maybe|no}` (without a state: going) · `GET /api/events/:id.ics` and `GET /api/communities/:id/events.ics`. Repeating events keep their local time over a clock change when created with a time zone. Sockets get `event.changed` and `event.cancelled`.

## Health
`GET /healthz` the process answers · `GET /readyz` `200 {ready: true}` or `503 {ready: false, failing: [...]}` · `GET /api/admin/capabilities` (platform admins).

## Many at once

- `GET /communities/:id/bulk/people` everybody with rank, roles, joining date and whether they ever wrote. `POST /communities/:id/bulk/preview` and `POST /communities/:id/bulk` take `{ do, ids, ... }` with up to 500 ids. For people: `role.add` and `role.remove` (`role`), `timeout` (`minutes`, 0 lifts it), `kick`. For channels: `category` (`category` or null), `slowmode` (`seconds`), `permissions` (`from`, the channel to copy). Every target needs what the single change needs; the others come back in `skipped` with a reason. The preview adds `effect`: channels people may get into or lose.
- `GET /communities/:id/bulk` changes of the last 7 days, `POST /communities/:id/bulk/:change/undo` puts back what is still as the change left it and lists the rest in `left`. Removing people cannot be undone.

## Front pages
- `GET /communities/:id/front`: `{intro, topics, language, version, steps: [{id, kind, text, target, name, done}], canEdit}`. Admins also get `hidden` and `progress`.
- `PUT /communities/:id/front {version?, intro?, topics?, language?, steps?}`: owner and admins. 409 when `version` is old.
- `PUT /communities/:id/front/done {step, done}`
- `GET /invites/:code` and `GET /discover` include `intro`, `topics` and `language`. `GET /discover?q=&topic=&language=` narrows the list.
- `POST /communities` takes `layout: {sections: [{category, channels: [{name, kind?, from?}]}]}` with a template. `from` is the place in the template, like `"0.1"`.

## Shelf
`GET /me/shelf` gives `{version, data}`; `PUT /me/shelf {id, version, data}` replaces it. `id` is the vault's, `data` is opaque base64 up to 700,000 characters. 409 with `version` when another device was faster. Other devices get `shelf.changed {version}`.

## Forum lists
`GET /channels/:id/posts` gives each post's `startedBy`, `text` (the first 240 characters, `null` when encrypted or deleted), `replies`, `lastAt`, `lastBy`, `pinned`, `first` (id of the first message) and `locked`. `PUT|DELETE /threads/:id/pin` keeps a post at the top (up to five a forum; needs `manage_threads` or `manage_channels`).

## Library
`GET /communities/:id/library?kind=pictures|files|links|pinned&before=` for open runes: 60 messages a page, only from channels you may open. `GET /communities/:id/ledger?after=` for encrypted runes, direct messages and groups: `{rev, more, messages: [[id, seq, channelId, authorId, createdAt, epoch, deleted, quiet]], people, pinned}`, the newest 20,000, or with `after` only what changed since that `rev`.
