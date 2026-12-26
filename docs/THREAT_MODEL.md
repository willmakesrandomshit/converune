# Threat model (alpha; **no independent audit**)

**Assets:** accounts, message content, uploads, availability. **Not protected:** message confidentiality from the server operator or host. Encrypted communities (default), DMs and group chats are E2EE (MLS via the unaudited `ts-mls`, images AES-256-GCM, see ADR 0003) with visible metadata; communities created with encryption off are plaintext; TLS (via Cloudflare) protects transit only.

## Controls in place (most are exercised by tests in `test/`; WS frame-size, quota and heartbeat limits are implemented but not specifically tested)
| Threat | Control |
|---|---|
| Credential stuffing / brute force | scrypt hashes; per-IP and per-username lockout; constant-time verify incl. unknown users |
| Stolen DB | sessions, invites, recovery codes, bot tokens, webhook tokens stored as SHA-256 hashes of 256-bit random values; TOTP secret is stored plain (needed to verify) so DB access exposes 2FA seeds |
| Optional sign-in (email, Google, Discord) | links and tickets are random, hashed, short-lived and used once; links are built from an address an admin saved, never from the Host header; a provider answer needs a secret held by the browser that began it; accounts are never merged by address; two-factor still applies; provider and mail secrets sit in `signin.json` (mode 600), outside the database and its backups |
| Session theft/lingering | ends 30 days after the last visit (a year for guests, who have no other way in), device list, remote revoke closes live sockets (code 4401); password change revokes others |
| 2FA replay | accepted TOTP step recorded; reuse rejected |
| Broken access control | role + membership re-checked on every REST call and every WS delivery; DMs have no admin role; file download checks membership each time |
| XSS | no `innerHTML` with user data; Markdown built with DOM nodes; links `noopener nofollow`, http(s) only; strict CSP (`script-src 'self'`) |
| Malicious uploads | magic-byte sniff, allowlist PNG/JPEG/GIF/WebP, no SVG, size and per-user quota, served `nosniff` with sandbox CSP behind auth |
| Spam / abuse | registration and message rate limits, global signup cap, timeouts, bans, reports with snapshots |
| Proxy spoofing | forwarded-IP headers trusted only when enabled **and** the TCP peer is loopback |
| WS abuse | 64 KB frames, 200 msgs/10 s, per-IP socket cap, 5 s auth deadline, heartbeat |
| Data loss | `VACUUM INTO` backups every 6 h (last 14) |

## Known gaps / residual risk
- Operator can read all content; hosted instance is a single personal machine (availability, physical security, no failover).
- Calls hide IP addresses by default. Without a TURN relay no `RTCPeerConnection` is opened at all: voice goes through the server, encrypted per listener, and camera and screen go the same way on a second socket (`src/pictures.ts`), with separate keys and counters. The server checks on every piece that both people are still in that call, that a stage sender is a speaker, and that an under-18 (or unknown age) is a friend of the other person; it keeps a monthly data cap (`PICTURE_CAP_GB`, default 100, 0 turns it off) and stores nothing. It sees sizes and timing. It also passes the public keys, so a server that was actively hostile could put itself in the middle. With one, only relay candidates are gathered, sent and used. People who choose "Visible" in Settings **do show their address**, also to hidden people in the same call. Keys are agreed through the server's signalling and are not verified, so a malicious server could place itself in the middle. Mesh limits rooms to 8.
- When two people cannot connect directly, their speech (not video) goes through the server's WebSocket, sealed with AES-GCM keys from an ephemeral ECDH exchange between the two browsers. The server sees who is speaking to whom, when and how much. As with direct calls, the exchange itself passes through the server, so a server that actively swaps keys could listen; one that only watches cannot.
- With a Cloudflare TURN key set, blocked calls (video too) go through Cloudflare, still under WebRTC encryption. Browsers get sign-ins for it that last six hours.
- In-memory rate limits reset on restart. No CAPTCHA or proof-of-work: determined spam bots could still register slowly.
- No audit log tamper-proofing; no automated content scanning (e.g. CSAM hash matching). Moderation is manual.
- Dependencies are few but unaudited; CI runs `npm audit`.

## Contact from strangers, and young people

- With `safety` on (always, in `src/main.ts`), a direct message from a non-friend is a request: three short messages, no files or calls, until accepted. Guests can only reach friends.
- Everyone is asked for month and year of birth once, when they first write, call, react or start something. Before that they can look around, and the server refuses everything that would reach other people (`src/first.ts` lists what stays open). The server keeps "adult" or the month somebody turns 18. Under 18, or not answered yet: requests from strangers are kept back, friend requests show only from people in a shared private community, and age-restricted channels do not exist. The sender gets the same answers as for anyone else, so none of this tells them someone is young.
- Limits: ages are self-declared, and encrypted messages are only seen when someone reports them. Three encrypted messages can still carry a link to somewhere else.
- Child safety reports go to platform admins only (a community's own admins may be who the report is about), block the person for the reporter, and email the operator without names or content. Two reports from established accounts stop someone from starting new conversations until an admin closes them.

**Leaving a group chat:** the server stops handing over messages at once, but the group's keys are not renewed at that moment, so somebody who left and also got hold of the server's stored ciphertext could still read messages until the keys next change. Encrypted communities do renew their keys when somebody leaves. A group chat's name is visible to the server.

**Waiting keys:** a device's one-time key packages last 115 days and are renewed every 30 days it is used. If a person's have run out, a new conversation starts without their device, which then joins by itself (an external commit) when it is next opened.

## Who can open a channel, saved messages and guides

- **One decision.** `decide` in `src/access.ts` answers every "may this person see or write here", and the inspector, the "View as" page and the preview of a change use that same function. "View as" lists what a member could open; it never signs anybody in as them, shows nobody's messages, and only people who may manage channels can ask.
- **Hidden channels in encrypted runes have keys of their own.** A channel that not everybody may see is its own MLS group (`src/rooms.ts`). Who belongs is worked out from the same access rule on every request; there is no second list that can fall behind. While somebody who lost access still holds keys, the server refuses new messages there, and the next sender's device takes them out first. Threads use the group of their channel. A channel keeps its own group when it is opened to everybody later. A device that has seen a channel with its own keys refuses to write there with the keys of the rune, whatever the server says. What remains: messages sent before a channel was hidden, or before this existed, are sealed with the keys of the rune, so a server that breaks its own rules together with a member outside could reveal those. The server decides who may see a channel, so a server that lies about that could have somebody let in; the safety codes in People show whose keys are whose. Channel names and who may open them are visible to the server.
- **Saved messages** used to be a list on one device. New ones go to the account, so the server knows which message ids somebody saved. It learns nothing about the content of encrypted ones. Older ones move only when the person presses the button. Losing access to a channel hides what was saved from it.
- **Projects, and guides in encrypted runes,** are sealed on the device ([ADR 0005](adr/0005-encrypted-guides.md)). The server sees that there is one, its channel, size, versions, editors and times, and which messages a guide quotes; not titles, tasks, who a task is for, or text.
- **Alert words** stay on the device. Mentions in encrypted runes are found there too; the server does not learn that somebody was mentioned.
- **Guides in open runes** are readable by the server, like the messages there. A guide has the audience of its channel, checked on every request, also for search and export. Only people who manage guides can move one to another channel or show a quote from a closed channel to those who cannot open it, and both need a separate confirmation. A quote is a link to the message: when the message is deleted, the quote is gone from the guide and from its history. The text of a guide itself belongs to the rune and stays when its writer leaves.
- **Snoozing** is per device. With notifications on, the server stores until when a chat is snoozed on that device, otherwise nothing.
- **Messages waiting to be sent** stay in the browser's storage under the account they belong to until they are sent, thrown away, or the person signs out. In encrypted chats they wait there as readable text, like drafts do.
- **Backups** made with `ops.ts backup` are not encrypted. They hold what the server holds, apart from the private key files of other services.
- `/readyz` is public and names only `database`, `uploads` or `stopping`. `/admin/capabilities` is for platform admins and has states and counts, no keys, addresses or paths.

## Front pages
The introduction, topics and language of a rune are readable by anyone with an invite and by the server, also when the rune is encrypted. The editor says so. First steps go to members only; a step that leads to a channel or guide somebody cannot open is left out for them, without saying so. Which steps a member ticked is stored on the server, shown to nobody else, deleted when they leave, and counted for admins only as totals once at least five people joined within 30 days.

## The shelf
Collections, notes, the layout of Home and (only if chosen) unfinished messages are one JSON document, encrypted in the browser with the vault key and bound to the account. The server sees when it changes and its size in steps of 4 kB. It already knew which messages somebody saved; it does not learn how they are sorted. Unfinished messages are never written to the local disk by this feature and are dropped after 14 days. A server that returned an older box could not undo newer entries on a device that still has them, but could show a new device an old state. When two devices edit the same unfinished message at the same moment, the later one wins.

## Search and the library in encrypted places
The device asks for a list of who wrote where and when, for everything the person may open, and does the rest itself. The server learns that somebody opened search or the library, not what they looked for or found. It knew the list already. Messages missing on the device may be fetched from the locked copy on the account; all missing ones are asked for, not only matches. What was gathered stays in memory for up to five minutes. Opening a picture or file in the library fetches that file, which the server sees, as it does in the chat.
