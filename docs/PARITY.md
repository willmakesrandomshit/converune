# Converune vs Discord: feature matrix

Status key: **Yes** = built and covered by a test or the browser E2E. **Partial** = works with stated limits. **No** = not built.
This working matrix includes the local parity branch. Browser tests use Chromium with synthetic media. Discord's feature set changes; this list is from the author's knowledge, not an official Discord inventory, so treat it as a working checklist.

## Accounts and identity
| Feature | Status | Notes |
|---|---|---|
| Register / log in / log out | Yes | Username + password (scrypt), or just a name. Optional: email links, Google, Discord, passkeys. |
| Guests | Yes | A name is enough. No password until they set one, two communities at a time besides the official one. The account is lost if they sign out without a password. |
| Sign in on another device by code | Yes | A QR code or link, one use, two minutes. |
| Two-factor authentication (TOTP) + recovery code | Yes | Recovery code rotation and single-use recovery. |
| Passkeys | Partial | Explicit server origin and browser support required. Registration and login tested with a virtual authenticator. |
| Active sessions list + revoke | Yes | |
| Change password, export data, delete account | Yes | |
| Platform admin + badges (verified, OG) | Yes | Granted by operator CLI only. |
| Presence: online, idle, do-not-disturb, invisible + custom status text | Yes | Manual idle. Do not disturb silences local message alerts, the incoming call dialog and offline activity push. |
| Profile bio | Yes | Profile card, global display name, optional pronouns and a 300-character bio. |
| Avatar / banner images | Yes | PNG/JPEG/GIF/WebP, 512 KB avatar, 1 MB banner. Stored on the server (not E2EE), visible only to people who share a community or friendship with you. Profile card shows banner, bio and badges. |
| Per-server nickname | Yes | Shown in member lists and message headers. |
| Pronouns, connections, linked accounts | Partial | Pronouns supported. No external account connections. |
| Phone / email verification | Partial | Email is optional and confirmed by a link; used for sign-in and password resets. No phone numbers. |
| Account switching | Yes | Up to five accounts stay signed in on one device (their session tokens are kept in the browser's local storage, as the single session token already was). Switch from Settings or the sign-in screen; signing out removes only the current account. Encryption keys are stored per account. |

## Servers (communities)
| Feature | Status | Notes |
|---|---|---|
| Create / rename / delete / leave / transfer ownership | Yes | |
| Invites (expiry, max uses, hashed) | Yes | Links show the community name and member count in other chat apps. New people can join with only a name and set a password later. Accounts without a password are lost on sign-out. |
| Discord bridge | Yes | One text channel here and one on Discord, through a bot the operator runs beside the server (`src/bridge.ts`, `node src/cli.ts bridge-secret`). Messages, files, replies, edits and deletions. Unencrypted communities only. Reactions do not cross. |
| Copy a Discord server | Yes | From its public template link: categories, channels, topics, slowmode, roles and view/send permissions for roles. Not messages, members, emoji or pictures, which Discord leaves out. Voice channels people could see but not enter are hidden instead. |
| Public discovery | Yes | Search by word, topic and language, with an introduction to read first. |
| Server icon / banner | Yes | Member-only artwork, server-readable. Folders and ordering stay on the device. |
| Roles: owner / admin / member | Yes | |
| Projects: shared boards of tasks | Yes | For everybody who can open a channel; sealed and signed in encrypted runes. |
| Custom roles with colours and per-permission toggles | Yes | Pin, delete messages, timeout, kick, manage channels, manage events, manage sounds, post announcements and view audit log. Role order affects kicks and timeouts. |
| Channel permission overrides / private channels | Partial | View and send for everyone, roles and individual members. In encrypted runes a hidden channel has encryption keys of its own. |
| Kick / ban / timeout | Yes | |
| Audit log | Yes | |
| Reports + moderation queue | Yes | One entry for each message however many reported it, with earlier deletions, delete, and a one-hour timeout. Reporters are not named. |
| Auto-moderation rules, raid protection | Partial | Blocked words with `*` wildcards (look-alike and invisible characters are folded), links, invite links, mention and capital-letter limits, floods and repeats, optional timeout, exempt roles. Applies to edits too. Unencrypted communities only (the server cannot read encrypted ones). Each block is audited without the text. Join rate limits and temporary pauses are available. |
| Onboarding / rules screening / membership screening | Partial | A front page read before joining, with up to six first steps. A welcome message plus rules that new members must accept before posting. Admins can mark roles as pickable; members who joined in the last hour are offered them once, and anyone can change them from the community menu. Pickable roles cannot grant permissions (channel overrides can still open channels to them). Up to 5 questions whose answers give pickable roles. Verification levels: account 5 minutes old, or also 10 minutes in the community (no email or phone checks; self-picked roles are not an exemption). |
| Server boosts, premium tiers | No | Out of scope (no payments). |
| Server templates | Yes | Four built-in starting layouts, which can be changed before use, and admins can save their own community as a template link (channel names, kinds, categories and roles with their permissions). Messages, members and channel permission overrides are never included. Saving again updates the same link; deleting it stops the link working. |
| Community export | Yes | |
| Scheduled events | Yes | Going, maybe or no; changed and called-off events are announced; repeats keep their local time over clock changes; calendar files. In-app reminders. |
| Vanity URLs | Yes | Owners set a permanent custom invite link (3 to 32 lowercase letters, digits or hyphens; unique). Join settings and bans still apply. Invite codes are now shared as links that open a join prompt. |

## Channels
| Feature | Status | Notes |
|---|---|---|
| Text and voice channels | Yes | |
| Create / delete channel | Yes | |
| Rename channel, topic, slowmode | Yes | Admins only; members are throttled, admins exempt. |
| NSFW flag | Partial | Warning before entering a flagged chat. No identity or age verification. |
| Categories and drag-reorder | Partial | Reorder by drag and drop. Collapse by category, with unread and active channel exceptions. |
| Threads | Yes | Start from any message in a text or announcement channel. Inherit the parent channel's permissions. Manual archive and reopen, or automatic after 1, 3 or 7 quiet days (off by default, set per thread). |
| Forum channels | Partial | Title and tag filters with sorting, an accepted answer, and filters for answered and unanswered. |
| Stage channels | Partial | Speakers and audience with raise-hand. The optional SFU enforces speaker status. Mesh clients cooperate. Media has transport encryption. |
| Announcement channels | Partial | Only admins and authorized roles can post. Following: a manager of another community can copy new posts into one of their text channels, labelled with the source. Text only: edits, deletions and attachments are not copied, and encrypted communities can neither follow nor be followed (the server cannot read them). |
| Voice channel text chat | Yes | Open the envelope beside a voice channel to chat without using the mic. |

## Messaging
| Feature | Status | Notes |
|---|---|---|
| Send, edit, delete | Yes | |
| Replies | Yes | |
| Reactions (unicode) | Yes | |
| Reactions with custom emoji | Yes | Works in plain and encrypted channels. |
| Markdown: bold, italic, strike, inline code | Yes | |
| Code blocks, block quotes, headings, bullet lists, underline, spoilers | Yes | Rendered with DOM APIs, not innerHTML. Code blocks take a language tag, get approximate syntax highlighting from a small built-in tokenizer, and have a Copy button. |
| Mentions (@user, @everyone, @here) with unread badge | Yes | Detected on the client, so it also works for encrypted channels. `@here` alerts people who are connected when it is sent and is not counted as an unread mention later. Start a message with `@silent` to send it without alerts. |
| Role mentions, channel links | Yes | Type @ to pick a role; holders are alerted and see it highlighted, and unread mention counts include it in unencrypted communities (in encrypted ones the mention is detected on your device). Any member can mention a role; there is no per-role "mentionable" switch yet, and auto-moderation's mention limit counts role mentions. Channel autocomplete and links for simple names. |
| Pins | Yes | |
| Message reminders | Yes | From a message's menu, 20 minutes to a week. Works in encrypted chats: only the message ID is stored. |
| Drawings | Yes | A small sketch pad behind the plus button. Sent as a picture. |
| Disappearing messages | Yes | 1 hour to 30 days, per channel or direct chat. Rows and files are deleted on the server every minute, and open apps drop them. Backups keep them until rotated. Not in Discord. |
| Typing indicators | Yes | |
| Attachments / images (E2EE) | Yes | Up to four supported images, audio clips, videos or documents (PDF, text, Office; saved, never opened in the app). Encrypted in DMs and encrypted communities. JPEG photos and MP4, MOV and M4A recordings lose their location, time and device details on your device before sending, and photos over the limit are made smaller. Other files, including PNG, WebP and WebM, are sent as they are. |
| Image previews inline | Yes | |
| Link previews / embeds | Partial | Off by default and opt-in per device. The Converune server fetches the page (SSRF protections: public http/https only, ports 80/443, no credentials, redirects re-checked), so it learns the link even in encrypted chats. Title, description and one picture (2 MB, relayed by the server so the site never sees the reader). No video embeds. |
| Custom emoji | Yes | Stored server-side, not E2EE. |
| Stickers | Yes | Large custom images (512 KB, 30 per community). Stored server-side, not end-to-end encrypted. No built-in sticker packs. |
| GIF picker | Partial | Off until the operator adds a GIPHY key (`GIPHY_API_KEY` or the admin page). Searches and pictures go through the server, and a chosen GIF is sent as an ordinary (encrypted where applicable) attachment. Checked against the real GIPHY service; automated tests use a stand-in. |
| Emoji picker / `:name:` autocomplete | Yes | About 1,500 Unicode emoji searchable by name, country flags, six skin tones (remembered on the device) and the community's custom ones. Joined sequences such as families and professions are not listed. |
| Polls | Partial | `/poll Question \| option \| option` (up to 10). Votes are visible. Open channels support deadlines and manual closure. Encrypted polls use reactions. |
| Scheduled messages | Partial | Clock button in a text or announcement channel header (up to 30 days ahead, 25 pending per person). Plaintext communities only: the server cannot encrypt for you, so encrypted communities and DMs refuse it. Sent by the server as you through the normal posting path, so permissions, timeouts, slowmode and auto-moderation are re-checked at send time; a removed member's message is marked failed. Delivery sweeps every 10 s. Attachments are not supported. |
| Ban appeals | Yes | A banned person who tries an invite or public join is offered an appeal (10 to 1,000 characters, one waiting at a time, 7 day wait after a decline). Admins review in Manage → Ban appeals and accept (lifts the ban) or decline with an optional note the person can read. Submissions and decisions are in the moderation log. Works for unencrypted and encrypted communities (the appeal text is not end-to-end encrypted). |
| Message forwarding | Yes | Text and attachments, with an optional comment. Between unencrypted channels the server copies the text and names the original author, and the forward cannot be edited. To or from an encrypted conversation your device re-encrypts it and it is only labelled "Forwarded", because nobody can verify the source. |
| Bookmarks, drafts | Partial | Saved messages follow the account; older ones on a device move there with a button. Draft text per conversation survives a reload in the same tab (session storage, cleared when the tab closes or you sign out); attachments in a draft do not. The app reopens the community and channel you were last in. |
| Search (unencrypted channels) | Yes | |
| Search in encrypted channels | Partial | Runs on your device over messages it has decrypted; pages back through history first. Opt-in local encrypted snapshots of up to 1,050 messages. |
| Message history paging | Yes | |
| Read state / unread badges | Yes | |
| Slash commands / interactions / components | Partial | Bots register commands; `/name args` goes to the connected bot as an interaction, and bots can attach up to 5 buttons. Unencrypted communities only, and the bot must be online. Bots are exempt from the rules gate. Bots can answer with a form (up to 5 text fields) and suggest option values while you type. |
| Voice messages | Partial | WebM, MP4 (Safari) or Ogg recording, preview, discard and attach. Browser support varies. |

## Direct messages
| Feature | Status | Notes |
|---|---|---|
| 1:1 DMs, group DMs (E2EE) | Yes | Link a device or add a friend to a group as creator. New participants only decrypt future traffic. |
| Encrypted messages on several devices | Yes | Sign in with your password anywhere and conversations open with everything your account could read, with all other devices off. Saved to the account locked with a key made from the password. |
| Block users | Yes | |
| Friends list / friend requests | Yes | Request, accept, decline, cancel, remove. Blocked users look like missing users. Friends are not required to message anyone. |
| Private notes about people | Yes | On the profile card, up to 500 characters. Only you can read them in the app; stored on the server without end-to-end encryption. |
| Message requests | Partial | Opt in under Settings → Privacy. New DMs and groups from non-friends can be accepted or hidden. This filters delivery and alerts, not membership. |

## Voice, video, streaming
| Feature | Status | Notes |
|---|---|---|
| Voice channels (WebRTC mesh, up to 8) | Yes | Unverified at larger sizes or on strict NATs. |
| Video, screen share | Yes | |
| Speaking indicators, mute, deafen | Yes | |
| Push-to-talk, device picker | Yes | |
| Per-user volume | Yes | 0 to 100% on your device (no boost above 100%). Click a person in the call. |
| Noise suppression toggle | Yes | Browser audio constraint, dependent on device support. |
| Soundboard, voice effects | Partial | Short clips (200 KB, 20 per community) played for everyone in your voice channel. No voice effects. Stored server-side. |
| Go Live / stream to many viewers (SFU) | Partial | Optional forwarding, up to 25 Stage participants. Loopback only tested. |
| Direct voice/video calls in DMs | Partial | Call button rings the other person and opens a voice channel in the DM. WebRTC transport encryption. Server forwarding is optional. |
| Calls on blocked networks | Yes | Voice falls back to an encrypted relay on the server's own connection after three seconds; video needs a TURN key (Cloudflare, on the admin page, or `ICE_SERVERS`). Tested with WebRTC blocked in Chromium; validation on real mobile networks pending. |
| Calls survive a dropped connection | Yes | Direct audio keeps running, and a place in the call is held for 20 seconds. Forwarded calls join again by themselves. |
| Call quality and device switching | Yes | Per person: loss, delay, reason and advice, measured in the browser only. Follows headsets. Tested with simulated devices. |
| Move a call to another device | Yes | "Move here" on the second device; the first one leaves. |

## Notifications and UX
| Feature | Status | Notes |
|---|---|---|
| Desktop notifications, quiet hours, mute channel | Yes | Per-channel level (every message or mentions only) on this device. Push while closed does not follow it. |
| Ctrl+K search | Yes | Ctrl/Cmd+Shift+F opens search. Ctrl/Cmd+K opens the switcher. |
| Quick switcher (Ctrl/Cmd+K), shortcut list (Ctrl/Cmd+/) | Yes | Also finds actions, and shortcuts can be changed. Search is Ctrl/Cmd+Shift+F. |
| Themes / accent colour | Yes | Nine themes, including high contrast. |
| Compact mode / font scaling | Yes | Three densities, text size, channel sidebar width and Midnight theme. |
| Mobile app | Partial | PWA, Android debug and iOS simulator shells. No physical phone tests or store releases. |
| Push notifications when closed | Partial | Web Push with no content in the notification (VAPID, no payload), for offline members. Delivery to real devices not yet verified. |
| Desktop app | Partial | Rust/Tauri shell builds and launches; unsigned, no installers. |
| Accessibility audit | Partial | Automated axe scans of four Chromium views. Independent testing with assistive technology pending. |

## Developer platform
| Feature | Status | Notes |
|---|---|---|
| Bots with tokens | Yes | |
| Incoming webhooks | Yes | |
| Outgoing webhooks / gateway for bots | Partial | Bots use the same REST + WebSocket as users. |
| Slash commands, OAuth2 apps, embeds | Partial | Typed commands, buttons, selects, private replies, scoped app grants and packaged SDKs available. App logins use OAuth 2 authorization code with S256 PKCE and a client secret; scopes are `identify` and `communities`, tokens last 7 days with no refresh tokens. No app directory. |
| Public API docs | Yes | |

## Security and privacy (where Converune differs on purpose)
End-to-end encryption by default using an **unaudited** MLS implementation. Voice/video use DTLS-SRTP, not MLS. Custom emoji images are server-readable.
